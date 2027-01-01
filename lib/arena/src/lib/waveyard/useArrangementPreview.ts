"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { clipFadeShapeOrLinear, fadeCurveSamples, fadeGainAt } from "./fades";
import { clearArrangementPreviewGraph } from "./arrangement-preview-graph";
import { selectArrangementPreviewTracks } from "./arrangement-preview-selection";
import {
  ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES,
  ARRANGEMENT_PREVIEW_MAX_STREAM_ASSET_BYTES,
  arrangementPreviewBufferBytes,
  estimateArrangementPreviewMemory,
  estimateArrangementPreviewSegmentMemory,
  estimateArrangementPreviewStreamingMemory,
  formatArrangementPreviewMiB,
  releaseInactiveArrangementPreviewBuffers,
  type ArrangementPreviewAssetMetadata,
} from "./arrangement-preview-memory";
import {
  arrangementPreviewClipBounds,
  parseHttpContentRange,
  parsePcm16WavHeader,
  pcm16WavSegmentRange,
  type Pcm16WavHeader,
} from "./arrangement-preview-segments";
import {
  makeLocalTempoMapWindow,
  renderLocalTempoMapRange,
} from "./studio/local-tempo-map";
import { preparedRangeSourceBinding } from "./studio/prepared-range-binding";
import { pitchShiftPreviewStereoPcm } from "./arrangement-preview-audio";
import type { ArrangementPreviewClip, ArrangementPreviewTrack } from "./arrangement-preview-key-sync";
import {instantMixGainAt,parseInstantMixContract,type InstantMixContract} from "./studio/instant-mix-contract";
import outputPeakWorkletUrl from "./output-peak-worklet.ts?worker&url";
import {ensureArrangementPeakWorklet,createArrangementPeakOutput,arrangementPeakDelayMs,arrangementAudiblePositionMs,createArrangementStaticGain,connectArrangementStaticStereoPan} from "./arrangement-preview-peak";
import {parseSessionPeakMixContract,sessionPeakMixSupport,sessionPeakInitialFrameExtent} from "./studio/session-peak-mix-contract";
import type {InsertChain} from "./mixer/inserts";
import type {RemixAutomationLane} from "./types";

type PreviewClip = ArrangementPreviewClip;
type PreviewTrack = ArrangementPreviewTrack;
type PreviewState = {
  masterVolume: number;
  loopStartMs: number;
  loopEndMs: number | null;
  tracks: PreviewTrack[];
  instantMixContract?: InstantMixContract;
  sessionPeakMixContract?: unknown;
  masterInserts?: InsertChain;
  automation?: RemixAutomationLane[];
  previewAssets?: ArrangementPreviewAssetMetadata[];
  preparedPreviewExpectedVersion?: number;
};

/** The original whole-source clip has a frame-bound extent, not a rounded
 * milliseconds estimate. Edited clips retain the normal Studio geometry. */
function previewClipBounds(state: PreviewState, track: PreviewTrack, clip: PreviewClip) {
  if (state.sessionPeakMixContract !== undefined) {
    const contract = parseSessionPeakMixContract(state.sessionPeakMixContract);
    const exact = contract && sessionPeakInitialFrameExtent(contract,track,clip);
    if (exact) return {startMs: exact.timelineStartFrame/44.1,endMs:(exact.timelineStartFrame+exact.clipFrames)/44.1};
    const start=Math.round(clip.timelineStartMs*44.1),count=Math.round(clip.durationMs*44.1);
    return {startMs:start/44.1,endMs:(start+count)/44.1};
  }
  return arrangementPreviewClipBounds(clip);
}
function previewEndMs(state:PreviewState) {
  return Math.max(0,...state.tracks.flatMap(track=>track.clips.map(clip=>previewClipBounds(state,track,clip).endMs)));
}
function previewLoopEndMs(state:PreviewState) {
  return state.loopEndMs===null?null:state.sessionPeakMixContract!==undefined?Math.round(state.loopEndMs*44.1)/44.1:state.loopEndMs;
}

const EMPTY_PREVIEW_ASSETS: ArrangementPreviewAssetMetadata[] = [];
const PREVIEW_SEGMENT_MS = 5_000;
const PREVIEW_LOOKAHEAD_SEGMENTS = 3;
// Prepare the whole graph before choosing one future audio-clock origin.
// Even a few ms of per-lane scheduling drift changes the phase of a
// source-minus-stems residual, and can cancel real source content.
const synchronizedStartLead = (count: number) => Math.max(0.04, Math.min(0.25, count * 0.0015));
type ScheduledSource = {
  source?: AudioBufferSourceNode;
  media?: HTMLAudioElement;
  mediaSource?: MediaElementAudioSourceNode;
  gain: GainNode;
  panner?: StereoPannerNode | null;
  startTimer?: number | null;
  stopTimer?: number | null;
  cleanup?: () => void;
};
type PlannedSegment = {
  key: string;
  assetId: string;
  clip: PreviewClip;
  track: PreviewTrack;
  timelineStartMs: number;
  durationMs: number;
  sourceOffsetMs: number;
  clipElapsedMs: number;
  /** Exact 44.1k source geometry for the protected raw-range path. */
  sourceFrames?: {start:number;count:number};
};
type ReadySegment = PlannedSegment & { buffer: AudioBuffer };

function clipLevelAt(clip: PreviewClip, offsetMs: number) {
  const shape = clipFadeShapeOrLinear(clip.fadeShape);
  if (clip.fadeInMs > 0 && offsetMs < clip.fadeInMs) return fadeGainAt(shape, offsetMs / clip.fadeInMs);
  const fadeOutStart = clip.durationMs - clip.fadeOutMs;
  if (clip.fadeOutMs > 0 && offsetMs > fadeOutStart) return fadeGainAt(shape, (clip.durationMs - offsetMs) / clip.fadeOutMs);
  return 1;
}

/** For new Instant sessions use the same saved gain envelope and volume
 * points in the browser. Keep legacy preview behavior unchanged. Curve
 * samples are on the arrangement clock (including seek/segment offsets). */
const instantGainCache=new WeakMap<InstantMixContract, NonNullable<ReturnType<typeof parseInstantMixContract>>>();
function instantClipGainCurve(state: PreviewState,track: PreviewTrack,clip: PreviewClip,
  elapsedMs:number,durationMs:number): Float32Array | null {
  if (!state.instantMixContract || durationMs <= 0) return null;
  const parsed=instantGainCache.get(state.instantMixContract)??parseInstantMixContract(state.instantMixContract);
  if(!parsed)throw new Error("The saved Instant Mashup mix automation is invalid.");
  instantGainCache.set(state.instantMixContract,parsed);
  const duck=parsed.contract.backingTrackIds.includes(track.id);
  const points=[...(state.automation?.find(l=>l.remixTrackId===track.id&&l.parameter==="volume")?.points??[])]
    .sort((a,b)=>a.timelineMs-b.timelineMs);
  const samples=Math.max(2,Math.ceil(durationMs)+1);
  const curve=new Float32Array(samples);
  let p=0;
  for(let i=0;i<samples;i++){
    const offset=elapsedMs+durationMs*i/(samples-1), t=(clip.localTempoMap?.preparedRole?clip.localTempoMap.preparedRole.timelineStartFrame/44.1:clip.timelineStartMs)+offset;
    while(p+1<points.length&&points[p+1]!.timelineMs<=t)p++;
    const left=points[p],right=points[p+1];
    const gain=!left?track.volume:!right||t<=left.timelineMs?left.value:
      left.value+(right.value-left.value)*(t-left.timelineMs)/(right.timelineMs-left.timelineMs);
    curve[i]=clip.gain*gain*clipLevelAt(clip,offset)*(duck?instantMixGainAt(parsed,t,1000):1);
  }
  return curve;
}

function previewMimeTypeForCodec(codec: string) {
  const value = codec.trim().toLowerCase();
  if (/mp3|mpeg/.test(value)) return "audio/mpeg";
  if (/aac|mp4a/.test(value)) return "audio/mp4";
  if (/flac/.test(value)) return "audio/flac";
  if (/opus|vorbis/.test(value)) return "audio/ogg";
  if (/pcm|wav/.test(value)) return "audio/wav";
  return null;
}

function waitForMediaMetadata(media: HTMLAudioElement, signal: AbortSignal) {
  if (media.readyState >= HTMLMediaElement.HAVE_METADATA) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      media.removeEventListener("loadedmetadata", onLoaded);
      media.removeEventListener("error", onError);
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onLoaded = () => finish();
    const onError = () => finish(new Error("The browser couldn't read this encoded audio file."));
    const onAbort = () => finish(new DOMException("Preview loading was cancelled.", "AbortError"));
    const timeout = window.setTimeout(
      () => finish(new Error("Studio timed out loading the encoded audio preview.")),
      15_000,
    );
    media.addEventListener("loadedmetadata", onLoaded, { once: true });
    media.addEventListener("error", onError, { once: true });
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function seekMediaElement(media: HTMLAudioElement, seconds: number, signal: AbortSignal) {
  if (seconds <= 0.02 || Math.abs(media.currentTime - seconds) <= 0.02) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      media.removeEventListener("seeked", onSeeked);
      media.removeEventListener("error", onError);
      signal.removeEventListener("abort", onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onSeeked = () => finish();
    const onError = () => finish(new Error("Studio couldn't seek within the encoded audio preview."));
    const onAbort = () => finish(new DOMException("Preview loading was cancelled.", "AbortError"));
    const timeout = window.setTimeout(
      () => finish(new Error("Studio timed out seeking within the encoded audio preview.")),
      15_000,
    );
    media.addEventListener("seeked", onSeeked, { once: true });
    media.addEventListener("error", onError, { once: true });
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      media.currentTime = seconds;
    } catch (error) {
      finish(error instanceof Error ? error : new Error("Studio couldn't seek within the encoded audio preview."));
    }
  });
}

/**
 * A deliberately browser-only audition graph. It reads the same private asset
 * route as the stem inspector but never writes audio or becomes an export
 * source; persisted clips and the worker snapshot remain authoritative.
 */
export function useArrangementPreview(
  onPosition: (milliseconds: number) => void,
  supplementalAssets: ArrangementPreviewAssetMetadata[] = EMPTY_PREVIEW_ASSETS,
) {
  const context = useRef<AudioContext | null>(null);
  const buffers = useRef(new Map<string, AudioBuffer>());
  const decodeQueue = useRef<Promise<void>>(Promise.resolve());
  const wavHeaders = useRef(new Map<string, Pcm16WavHeader>());
  const scheduled = useRef<ScheduledSource[]>([]);
  const mediaElements = useRef(new Set<HTMLAudioElement>());
  const mediaAbort = useRef<AbortController | null>(null);
  const graphNodes = useRef(new Set<AudioNode>());
  const masterGain = useRef<GainNode | null>(null);
  const peakDelayMs = useRef(0);
  const peakEndMs = useRef(Infinity);
  const nextBufferKey = useRef(0);
  const scheduledUntilMs = useRef(0);
  const segmentedMode = useRef(false);
  const segmentPreparationInFlight = useRef(false);
  const raf = useRef<number | null>(null);
  const origin = useRef({ contextTime: 0, positionMs: 0 });
  const currentState = useRef<PreviewState | null>(null);
  const playbackGeneration = useRef(0);
  const pendingStartMs = useRef<number | null>(null);
  const recoveryInFlight = useRef(false);
  const wasBackgrounded = useRef(false);
  const recoverAudioContext = useRef<() => void>(() => undefined);
  const [playing, setPlaying] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clear = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    mediaAbort.current?.abort();
    mediaAbort.current = null;
    for (const item of [...scheduled.current]) {
      if (item.startTimer !== undefined && item.startTimer !== null) clearTimeout(item.startTimer);
      if (item.stopTimer !== undefined && item.stopTimer !== null) clearTimeout(item.stopTimer);
      if (item.cleanup) item.cleanup();
      if (item.source) {
        try { item.source.stop(); } catch { /* already finished */ }
        try { item.source.buffer = null; } catch { /* already released */ }
      }
      if (item.media) item.media.pause();
    }
    for (const media of mediaElements.current) {
      try {
        media.pause();
        media.removeAttribute("src");
        media.load();
      } catch {
        // A detached media element may already be releasing its decoder.
      }
    }
    mediaElements.current.clear();
    clearArrangementPreviewGraph(graphNodes.current);
    scheduled.current = [];
    masterGain.current = null;
    peakDelayMs.current = 0;
    peakEndMs.current = Infinity;
  }, []);

  const connectMaster = useCallback((state: PreviewState, audio: AudioContext, generation: number) => {
    const marked=state.sessionPeakMixContract!==undefined;
    const master = marked?createArrangementStaticGain(audio,state.masterVolume,2):audio.createGain();
    if(!marked)master.gain.value = state.masterVolume;
    if (marked) {
      const output = createArrangementPeakOutput(audio, master, () => {
        if (generation !== playbackGeneration.current || masterGain.current !== master) return;
        playbackGeneration.current += 1;
        pendingStartMs.current = null;
        currentState.current = null;
        clear();
        buffers.current.clear();
        setPending(false);
        setPlaying(false);
        setError("Protected Studio output failed. Playback stopped; retry Preview arrangement.");
      });
      graphNodes.current.add(output);
      peakDelayMs.current = arrangementPeakDelayMs(audio.sampleRate);
      const naturalEndMs = previewEndMs(state),loopEnd=previewLoopEndMs(state);
      peakEndMs.current = loopEnd !== null && loopEnd > state.loopStartMs ? Math.min(naturalEndMs,loopEnd) : naturalEndMs;
    } else master.connect(audio.destination);
    graphNodes.current.add(master);
    masterGain.current = master;
    return master;
  }, [clear]);

  const ensureContext = useCallback(() => {
    if (!context.current) {
      context.current = new AudioContext();
      context.current.addEventListener("statechange", () => recoverAudioContext.current());
    }
    return context.current;
  }, []);
  const ensureBuffer = useCallback((assetId: string, generation: number) => {
    const existing = buffers.current.get(assetId);
    if (existing) return Promise.resolve(existing);
    const pending = decodeQueue.current.then(async () => {
      if (generation !== playbackGeneration.current) return null;
      const cached = buffers.current.get(assetId);
      if (cached) return cached;
      const response = await fetch(`/api/assets/${assetId}`);
      if (!response.ok) throw new Error("A stem could not be loaded for arrangement preview.");
      const data = await response.arrayBuffer();
      const decoded = await ensureContext().decodeAudioData(data);
      if (generation !== playbackGeneration.current) return null;
      buffers.current.set(assetId, decoded);
      return decoded;
    });
    // Keep a rejected decode from poisoning the queue, and serialize future
    // decodes so fast arrangement switches cannot decode two large files at once.
    decodeQueue.current = pending.then(() => undefined, () => undefined);
    return pending;
  }, [ensureContext]);

  const ensurePcmWavHeader = useCallback(async (assetId: string, generation: number) => {
    const cached = wavHeaders.current.get(assetId);
    if (cached) return cached;
    const response = await fetch(`/api/assets/${assetId}`, {
      headers: { Range: "bytes=0-43" },
      cache: "no-store",
    });
    if (response.status !== 206) {
      throw new Error("Studio couldn't read a bounded PCM preview range for this stem.");
    }
    const contentRange = parseHttpContentRange(response.headers.get("content-range"));
    if (!contentRange || contentRange.start !== 0 || contentRange.end !== 43) {
      throw new Error("Studio received invalid byte-range metadata for this stem.");
    }
    const bytes = await response.arrayBuffer();
    const header = parsePcm16WavHeader(bytes, contentRange.total);
    if (!header) {
      throw new Error("This long source is not a supported PCM16 WAV stem. Separate it to a Waveyard stem before previewing.");
    }
    if (generation !== playbackGeneration.current) return null;
    wavHeaders.current.set(assetId, header);
    return header;
  }, []);

  const loadPcmWavSegment = useCallback(async (
    audio: AudioContext,
    segment: PlannedSegment,
    generation: number,
  ): Promise<ReadySegment | null> => {
    if (generation !== playbackGeneration.current) return null;
    const hasExplicitPitchShift = segment.clip.pitchShiftSemitones !== undefined
      && segment.clip.pitchShiftSemitones !== null;
    const keyShift = hasExplicitPitchShift
      ? segment.clip.pitchShiftSemitones
      : segment.clip.keySyncEnabled
        ? segment.clip.previewKeyShiftSemitones
        : 0;
    if (!hasExplicitPitchShift && segment.clip.keySyncEnabled
      && (keyShift === null || keyShift === undefined || !Number.isInteger(keyShift) || Math.abs(keyShift) > 11)) {
      throw new Error("Studio cannot preview key sync until this clip has current source-key analysis and a target key.");
    }
    const header = await ensurePcmWavHeader(segment.assetId, generation);
    if (!header || generation !== playbackGeneration.current) return null;
    if (currentState.current?.sessionPeakMixContract !== undefined) {
      const contract = parseSessionPeakMixContract(currentState.current.sessionPeakMixContract)!;
      const original = contract.initialRoles.find(role=>role.stemAssetId===segment.assetId);
      if (header.channels!==2 || header.sampleRate!==44100 || (original && header.dataBytes!==original.sourceFrames*4)) {
        throw new Error("Protected Session preview received inconsistent PCM source geometry.");
      }
    }
    if (keyShift && header.channels !== 2) {
      throw new Error("Studio pitch-shift preview requires a stereo PCM16 WAV stem. Re-separate this stem before previewing.");
    }
    const localMap = segment.clip.tempoSyncEnabled ? segment.clip.localTempoMap : undefined;
    if (localMap) {
      if (header.channels !== 2) {
        throw new Error("Studio cannot apply this saved tempo map because the stem is not stereo PCM WAV.");
      }
      const window = makeLocalTempoMapWindow(
        localMap,
        header.sampleRate,
        segment.clipElapsedMs,
        segment.durationMs,
      );
      if (!window) throw new Error("Studio couldn't construct this clip's saved tempo-map preview window.");
      if(window.preparedRole){
        if(!segment.clip.id)throw new Error("Saved prepared role clip identity is missing.");
        const from=window.cropStartFrame,to=window.cropEndFrame;
        const binding=preparedRangeSourceBinding(localMap);
        if(!binding)throw new Error("Saved prepared source identity is invalid.");
        const expectedVersion=currentState.current?.preparedPreviewExpectedVersion;
        const response=await fetch("/api/assets/"+segment.assetId+"?nativeClip="+encodeURIComponent(segment.clip.id)
          +"&fromFrame="+from+"&toFrame="+to+"&preparedBinding="+encodeURIComponent(binding)
          +(expectedVersion===undefined?"":"&expectedVersion="+expectedVersion),{cache:"no-store"});
        if(generation!==playbackGeneration.current){await response.body?.cancel();return null;}
        if(!response.ok||response.headers.get("x-waveyard-prepared-frames")!==String(to-from)
          ||response.headers.get("x-waveyard-sample-rate")!=="44100"){
          await response.body?.cancel();throw new Error("Studio couldn't load this saved prepared role. Regenerate its fit or retry.");
        }
        const encoded=await response.arrayBuffer();
        if(encoded.byteLength!==(to-from)*8)throw new Error("Prepared role preview response is incomplete.");
        if(generation!==playbackGeneration.current)return null;
        const frames=to-from,view=new DataView(encoded),buffer=audio.createBuffer(2,frames,44100);
        for(let ch=0;ch<2;ch++){const target=buffer.getChannelData(ch);
          for(let i=0;i<frames;i++)target[i]=view.getFloat32((i*2+ch)*4,true);}
        const key="segment:"+generation+":"+nextBufferKey.current++;
        buffers.current.set(key,buffer);
        return {...segment,key,buffer,sourceOffsetMs:0,timelineStartMs:(window.preparedRole.timelineStartFrame+from)/44.1,
          clipElapsedMs:from/44.1,durationMs:frames/44.1};
      }
      const sourceOffsetFrame = Math.round(segment.clip.sourceOffsetMs * header.sampleRate / 1_000)
        + window.inputStartFrame;
      const inputFrames = window.inputEndFrame - window.inputStartFrame;
      const range = pcm16WavSegmentRange(
        header,
        sourceOffsetFrame * 1_000 / header.sampleRate,
        inputFrames * 1_000 / header.sampleRate,
      );
      if (!range || range.frameCount !== inputFrames) {
        throw new Error("Studio couldn't read the exact source range required by this saved tempo map.");
      }
      const response = await fetch(`/api/assets/${segment.assetId}`, {
        headers: { Range: `bytes=${range.byteStart}-${range.byteEnd}` },
        cache: "no-store",
      });
      if (generation !== playbackGeneration.current) {
        await response.body?.cancel();
        return null;
      }
      if (response.status !== 206) {
        await response.body?.cancel();
        throw new Error("Studio couldn't load the exact source range required by this saved tempo map.");
      }
      const contentRange = parseHttpContentRange(response.headers.get("content-range"));
      if (contentRange?.start !== range.byteStart || contentRange.end !== range.byteEnd) {
        await response.body?.cancel();
        throw new Error("Studio received a source range that does not match this saved tempo map.");
      }
      const encoded = await response.arrayBuffer();
      if (encoded.byteLength !== inputFrames * header.blockAlign) {
        throw new Error("Studio received an incomplete source range for this saved tempo map.");
      }
      if (generation !== playbackGeneration.current) return null;
      const source = new Float32Array(inputFrames * 2);
      const view = new DataView(encoded);
      for (let frame = 0; frame < inputFrames; frame += 1) {
        source[frame * 2] = view.getInt16(frame * header.blockAlign, true) / 32768;
        source[frame * 2 + 1] = view.getInt16(frame * header.blockAlign + 2, true) / 32768;
      }
      const rendered = renderLocalTempoMapRange(source, header.sampleRate, window,window.preparedRole?keyShift??0:0);
      if (!rendered) throw new Error("Studio couldn't render this clip's saved tempo map.");
      const pitchAdjusted = keyShift && !window.preparedRole
        ? pitchShiftPreviewStereoPcm(rendered, keyShift, header.sampleRate)
        : rendered;
      const frames = pitchAdjusted.length / 2;
      const buffer = audio.createBuffer(2, frames, header.sampleRate);
      const left = buffer.getChannelData(0);
      const right = buffer.getChannelData(1);
      for (let frame = 0; frame < frames; frame += 1) {
        left[frame] = pitchAdjusted[frame * 2]!;
        right[frame] = pitchAdjusted[frame * 2 + 1]!;
      }
      const key = `segment:${generation}:${nextBufferKey.current++}`;
      buffers.current.set(key, buffer);
      return { ...segment, key, buffer, sourceOffsetMs: 0,
        ...(localMap.preparedRole?{timelineStartMs:(localMap.preparedRole.timelineStartFrame+window.outputStartFrame)/44.1}:{}),
        durationMs: frames * 1_000 / header.sampleRate };
    }
    const exactRange=segment.sourceFrames;
    if(exactRange && (exactRange.start<0||exactRange.count<=0||exactRange.start+exactRange.count>header.dataBytes/header.blockAlign)) {
      throw new Error("Protected Session preview clip extends outside its exact source asset. Adjust the clip bounds and retry.");
    }
    const range = exactRange ? {
      byteStart:header.dataOffsetBytes+exactRange.start*header.blockAlign,
      byteEnd:header.dataOffsetBytes+(exactRange.start+exactRange.count)*header.blockAlign-1,
      frameCount:exactRange.count,
      sourceOffsetMs:exactRange.start*1000/header.sampleRate,
      durationMs:exactRange.count*1000/header.sampleRate,
    } : pcm16WavSegmentRange(header, segment.sourceOffsetMs, segment.durationMs);
    if (!range) return null;
    const response = await fetch(`/api/assets/${segment.assetId}`, {
      headers: { Range: `bytes=${range.byteStart}-${range.byteEnd}` },
      cache: "no-store",
    });
    if (response.status !== 206) {
      throw new Error("Studio couldn't load a bounded audio segment. Check the asset storage range support and try again.");
    }
    const contentRange = parseHttpContentRange(response.headers.get("content-range"));
    if (!contentRange || contentRange.start !== range.byteStart || contentRange.end !== range.byteEnd) {
      throw new Error("Studio received an audio range that does not match the requested clip position.");
    }
    const encoded = await response.arrayBuffer();
    if (encoded.byteLength !== range.frameCount * header.blockAlign) {
      throw new Error("Studio received an incomplete PCM preview segment.");
    }
    if (generation !== playbackGeneration.current) return null;

    const view = new DataView(encoded);
    let pitchAdjusted: Float32Array | null = null;
    if (keyShift) {
      const interleaved = new Float32Array(range.frameCount * 2);
      for (let frame = 0; frame < range.frameCount; frame += 1) {
        interleaved[frame * 2] = view.getInt16(frame * header.blockAlign, true) / 32768;
        interleaved[frame * 2 + 1] = view.getInt16(frame * header.blockAlign + 2, true) / 32768;
      }
      pitchAdjusted = pitchShiftPreviewStereoPcm(interleaved, keyShift, header.sampleRate);
    }
    const buffer = audio.createBuffer(header.channels, range.frameCount, header.sampleRate);
    for (let channel = 0; channel < header.channels; channel += 1) {
      const output = buffer.getChannelData(channel);
      for (let frame = 0; frame < range.frameCount; frame += 1) {
        output[frame] = pitchAdjusted
          ? pitchAdjusted[frame * 2 + channel]!
          : view.getInt16(frame * header.blockAlign + channel * 2, true) / 32768;
      }
    }
    const key = `segment:${generation}:${nextBufferKey.current++}`;
    buffers.current.set(key, buffer);
    return {
      ...segment,
      key,
      buffer,
      sourceOffsetMs: range.sourceOffsetMs,
      durationMs: range.durationMs,
    };
  }, [ensurePcmWavHeader]);

  const planSegmentWindow = useCallback((
    state: PreviewState,
    tracks: PreviewTrack[],
    windowStartMs: number,
    windowEndMs: number,
    scheduleFromMs: number,
  ): PlannedSegment[] => {
    const plans: PlannedSegment[] = [];
    for (const track of tracks) {
      for (const clip of track.clips) {
        const extent=previewClipBounds(state,track,clip);
        if(state.sessionPeakMixContract!==undefined){
          const clipStart=Math.round(extent.startMs*44.1);
          const start=Math.max(Math.round(windowStartMs*44.1),Math.round(scheduleFromMs*44.1),clipStart);
          const end=Math.min(Math.round(windowEndMs*44.1),Math.round(extent.endMs*44.1));
          if(end<=start)continue;
          const sourceStart=Math.round(clip.sourceOffsetMs*44.1)+start-clipStart;
          plans.push({key:`plan:${nextBufferKey.current++}`,assetId:clip.stemAssetId,clip,track,
            timelineStartMs:start/44.1,durationMs:(end-start)/44.1,sourceOffsetMs:sourceStart/44.1,
            clipElapsedMs:(start-clipStart)/44.1,sourceFrames:{start:sourceStart,count:end-start}});
          continue;
        }
        const timelineStartMs = Math.max(windowStartMs, scheduleFromMs, extent.startMs);
        const timelineEndMs = Math.min(windowEndMs, extent.endMs);
        if (timelineEndMs <= timelineStartMs) continue;
        plans.push({
          key: `plan:${nextBufferKey.current++}`,
          assetId: clip.stemAssetId,
          clip,
          track,
          timelineStartMs,
          durationMs: timelineEndMs - timelineStartMs,
          sourceOffsetMs: clip.sourceOffsetMs + timelineStartMs - extent.startMs,
          clipElapsedMs: timelineStartMs - extent.startMs,
        });
      }
    }
    return plans;
  }, []);

  const checkSegmentMemory = useCallback((
    plans: PlannedSegment[],
    metadataById: Map<string, ArrangementPreviewAssetMetadata>,
    audio: AudioContext,
  ) => {
    const requests = plans.map((plan) => {
      const asset = metadataById.get(plan.assetId);
      if (!asset) return { assetId: plan.assetId, durationMs: plan.durationMs, encodedBytes: 0 };
      const localWindow = plan.clip.localTempoMap
        ? makeLocalTempoMapWindow(
            plan.clip.localTempoMap,
            asset.sampleRate,
            plan.clipElapsedMs,
            plan.durationMs,
          )
        : null;
      const keyShift = plan.clip.pitchShiftSemitones !== undefined && plan.clip.pitchShiftSemitones !== null
        ? plan.clip.pitchShiftSemitones
        : plan.clip.keySyncEnabled ? plan.clip.previewKeyShiftSemitones ?? 0 : 0;
      if(localWindow?.preparedRole)return {assetId:plan.assetId,durationMs:plan.durationMs,encodedBytes:(localWindow.cropEndFrame-localWindow.cropStartFrame)*8,processingScratchBytes:0};
      const outputFloatBytes = Math.ceil(
        plan.durationMs / 1_000 * Math.max(audio.sampleRate, asset.sampleRate)
          * asset.channels * Float32Array.BYTES_PER_ELEMENT,
      );
      const inputFloatBytes = localWindow
        ? Math.ceil((localWindow.inputEndFrame - localWindow.inputStartFrame)
          * asset.channels * Float32Array.BYTES_PER_ELEMENT)
        : outputFloatBytes;
      // pitchShift currently keeps WSOLA windows, Float64 channel workspaces,
      // sinc-resampling outputs and the final AudioBuffer live in one segment.
      // Reserve a conservative scratch peak for that transform before decoding.
      const processingScratchBytes = (localWindow && !plan.clip.localTempoMap?.preparedRole) || keyShift !== 0
        ? Math.max(inputFloatBytes, outputFloatBytes) * 32
        : 0;
      if (localWindow) {
        return {
          assetId: plan.assetId,
          durationMs: plan.durationMs,
          encodedBytes: (localWindow.inputEndFrame - localWindow.inputStartFrame) * asset.channels * 2,
          processingScratchBytes,
        };
      }
      const frames = Math.ceil(plan.durationMs * asset.sampleRate / 1_000);
      return {
        assetId: plan.assetId,
        durationMs: plan.durationMs,
        encodedBytes: frames * asset.channels * 2,
        processingScratchBytes,
      };
    });
    const estimate = estimateArrangementPreviewSegmentMemory(
      requests,
      [...metadataById.values()],
      audio.sampleRate,
      arrangementPreviewBufferBytes(buffers.current),
    );
    if (!estimate.ok) {
      throw new Error(
        "Studio can't safely estimate this preview window. Reopen the session to refresh its stem details, then try again.",
      );
    }
    if (estimate.estimatedPeakBytes > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES) {
      throw new Error(
        `This preview window is estimated to need ${formatArrangementPreviewMiB(estimate.estimatedPeakBytes)} MiB, above Studio's ${formatArrangementPreviewMiB(ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES)} MiB safety limit. Mute or solo fewer stems, or reduce overlapping clips.`,
      );
    }
  }, []);

  const loadSegmentPlans = useCallback(async (
    plans: PlannedSegment[],
    audio: AudioContext,
    generation: number,
  ) => {
    const ready: ReadySegment[] = [];
    for (const plan of plans) {
      if (generation !== playbackGeneration.current) return null;
      const segment = await loadPcmWavSegment(audio, plan, generation);
      if (generation !== playbackGeneration.current) return null;
      if (segment) ready.push(segment);
      if (arrangementPreviewBufferBytes(buffers.current) > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES) {
        throw new Error(
          `Decoded preview windows exceeded Studio's ${formatArrangementPreviewMiB(ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES)} MiB memory ceiling.`,
        );
      }
    }
    return ready;
  }, [loadPcmWavSegment]);

  const scheduleReadySegments = useCallback((
    ready: ReadySegment[],
    state: PreviewState,
    audio: AudioContext,
    generation: number,
    initialPositionMs?: number,
  ) => {
    let master = masterGain.current;
    if (!master) {
      master = connectMaster(state, audio, generation);
    }
    const marked=state.sessionPeakMixContract!==undefined;
    const nodes: Array<{segment:ReadySegment;source:AudioBufferSourceNode;gain:GainNode;release:()=>void}> = [];
    for(const segment of ready){
      if(generation!==playbackGeneration.current)return;
      const source=audio.createBufferSource();
      const gain=marked?createArrangementStaticGain(audio,segment.track.volume*segment.clip.gain,2):audio.createGain();
      const panner=!marked&&"createStereoPanner" in audio ? audio.createStereoPanner() : null;
      graphNodes.current.add(source);graphNodes.current.add(gain);if(panner)graphNodes.current.add(panner);
      source.buffer=segment.buffer;
      // Marked clips are verified static raw stereo: initialize the entire
      // channel matrix before connecting the source. Never ask a platform
      // StereoPanner to transition its AudioParam at the first source sample.
      const staticNodes=marked?connectArrangementStaticStereoPan(audio,gain,master,segment.track.pan):[];
      for(const node of staticNodes)graphNodes.current.add(node);
      source.connect(gain);
      if(!marked){if(panner){gain.connect(panner);panner.pan.value=segment.track.pan;panner.connect(master);}else gain.connect(master);}
      const release=()=>{source.disconnect();source.buffer=null;gain.disconnect();panner?.disconnect();graphNodes.current.delete(source);graphNodes.current.delete(gain);if(panner)graphNodes.current.delete(panner);for(const node of staticNodes){node.disconnect();graphNodes.current.delete(node);}if(buffers.current.get(segment.key)===segment.buffer)buffers.current.delete(segment.key);scheduled.current=scheduled.current.filter(item=>item.source!==source);};
      source.onended=release;scheduled.current.push({source,gain});nodes.push({segment,source,gain,release});
    }
    // Build every sample-domain gain curve before choosing the initial clock.
    // Instant Mix curves can be expensive on a full arrangement; measuring
    // wall time first would consume the scheduling lead while still preparing.
    const starts=nodes.flatMap<{segment:ReadySegment;source:AudioBufferSourceNode;gain:GainNode;durationSeconds:number;curve:Float32Array|null}>(({segment,source,gain,release})=>{
      const durationSeconds=Math.min(segment.durationMs/1000,segment.buffer.duration);
      if(durationSeconds<=0){release();return [];}
      if(marked)return [{segment,source,gain,durationSeconds,curve:null}];
      const baseGain=segment.track.volume*segment.clip.gain;
      const instantCurve=instantClipGainCurve(state,segment.track,segment.clip,segment.clipElapsedMs,durationSeconds*1000);
      const curve=instantCurve??new Float32Array(33);
      if(!instantCurve)for(let index=0;index<curve.length;index++)curve[index]=baseGain*clipLevelAt(segment.clip,segment.clipElapsedMs+segment.durationMs*index/(curve.length-1));
      return [{segment,source,gain,durationSeconds,curve}];
    });
    const deadlineError=()=>new Error("Studio could not schedule the complete preview window on one clock. Try playback again.");
    const positionMs=initialPositionMs??origin.current.positionMs;
    const baseLead=synchronizedStartLead(starts.length);
    let lead=baseLead;
    // Initial automation may be re-armed before ANY source has begun. Future
    // windows must retain the established origin: never catch up by dropping
    // source frames, even if a slow preparation misses its deadline.
    for(let attempt=0;attempt<3;attempt++){
      const contextTime=initialPositionMs===undefined?origin.current.contextTime:audio.currentTime+lead;
      const timed=starts.map(item=>({...item,startAt:contextTime+(item.segment.timelineStartMs-positionMs)/1000}));
      const before=audio.currentTime;
      if(timed.some(item=>item.startAt<=before))throw deadlineError();
      for(const item of timed)if(item.curve)item.gain.gain.setValueCurveAtTime(item.curve,item.startAt,item.durationSeconds);
      const after=audio.currentTime;
      if(timed.some(item=>item.startAt<=after+0.005)){
        if(initialPositionMs===undefined || attempt===2)throw deadlineError();
        for(const item of timed)if(item.curve)item.gain.gain.cancelScheduledValues(0);
        lead=Math.min(1,Math.max(lead*2,after-before+baseLead));
        continue;
      }
      for(const item of timed)item.source.start(item.startAt,0,item.durationSeconds);
      if(timed.some(item=>item.startAt<=audio.currentTime))throw deadlineError();
      if(initialPositionMs!==undefined)origin.current={contextTime,positionMs};
      return;
    }
  }, [connectMaster]);
  const prepareSegmentWindow = useCallback(async (
    state: PreviewState,
    windowStartMs: number,
    windowEndMs: number,
    scheduleFromMs: number,
    generation: number,
    audio: AudioContext,
    metadataById: Map<string, ArrangementPreviewAssetMetadata>,
  ) => {
    const { audibleTracks } = selectArrangementPreviewTracks(state.tracks, [...metadataById.values()], state.automation);
    if(scheduleFromMs>windowStartMs)throw new Error("Studio preview preparation missed its next window; playback stopped rather than skipping music.");
    const plans = planSegmentWindow(state,audibleTracks, windowStartMs, windowEndMs, windowStartMs);
    checkSegmentMemory(plans, metadataById, audio);
    const ready = await loadSegmentPlans(plans, audio, generation);
    if (!ready || generation !== playbackGeneration.current) return false;
    scheduleReadySegments(ready, state, audio, generation);
    return true;
  }, [checkSegmentMemory, loadSegmentPlans, planSegmentWindow, scheduleReadySegments]);

  const scheduleMediaPlans = useCallback(async (
    plans: PlannedSegment[],
    state: PreviewState,
    startMs: number,
    audio: AudioContext,
    generation: number,
  ) => {
    const aborter = new AbortController();
    mediaAbort.current = aborter;
    let master = masterGain.current;
    if (!master) {
      master = connectMaster(state, audio, generation);
    }

    const release = (item: ScheduledSource) => {
      if (item.startTimer !== undefined && item.startTimer !== null) clearTimeout(item.startTimer);
      if (item.stopTimer !== undefined && item.stopTimer !== null) clearTimeout(item.stopTimer);
      item.startTimer = null;
      item.stopTimer = null;
      if (item.media) {
        item.media.pause();
        item.media.removeAttribute("src");
        try { item.media.load(); } catch { /* decoder may already be detached */ }
        mediaElements.current.delete(item.media);
      }
      for (const node of [item.mediaSource, item.gain, item.panner]) {
        if (!node) continue;
        try { node.disconnect(); } catch { /* already detached */ }
        graphNodes.current.delete(node);
      }
      scheduled.current = scheduled.current.filter((candidate) => candidate !== item);
    };
    const failDelayedPlay = (cause: unknown) => {
      if (generation !== playbackGeneration.current) return;
      pendingStartMs.current = null;
      currentState.current = null;
      clear();
      setPending(false);
      setPlaying(false);
      setError(cause instanceof Error ? cause.message : "Encoded arrangement preview could not start.");
    };

    const ready: Array<{
      plan: PlannedSegment;
      item: ScheduledSource;
      playDurationMs: number;
    }> = [];
    try {
      for (const plan of plans) {
        if (generation !== playbackGeneration.current) return null;
        const asset = [...(state.previewAssets ?? []), ...supplementalAssets]
          .find((candidate) => candidate.id === plan.assetId);
        const mimeType = asset?.codec ? previewMimeTypeForCodec(asset.codec) : null;
        if (!mimeType) {
          throw new Error("Studio can't safely stream this audio format. Convert it to PCM WAV or refresh its audio details.");
        }
        const media = document.createElement("audio");
        media.preload = "metadata";
        if (!media.canPlayType(mimeType)) {
          throw new Error(`This browser can't preview ${asset?.codec ?? "this encoded audio format"}.`);
        }
        media.src = `/api/assets/${encodeURIComponent(plan.assetId)}`;
        mediaElements.current.add(media);
        media.load();
        await waitForMediaMetadata(media, aborter.signal);
        if (generation !== playbackGeneration.current) return null;
        if (!Number.isFinite(media.duration) || media.duration <= 0) {
          throw new Error("The encoded audio file has no readable duration.");
        }
        const sourceOffsetSeconds = plan.sourceOffsetMs / 1_000;
        if (sourceOffsetSeconds >= media.duration) continue;
        await seekMediaElement(media, sourceOffsetSeconds, aborter.signal);
        if (generation !== playbackGeneration.current) return null;
        const source = audio.createMediaElementSource(media);
        const gain = audio.createGain();
        const panner = "createStereoPanner" in audio ? audio.createStereoPanner() : null;
        graphNodes.current.add(source);
        graphNodes.current.add(gain);
        if (panner) graphNodes.current.add(panner);
        source.connect(gain);
        if (panner) {
          gain.connect(panner);
          panner.pan.value = plan.track.pan;
          panner.connect(master);
        } else gain.connect(master);

        const item: ScheduledSource = {
          media,
          mediaSource: source,
          gain,
          panner,
          startTimer: null,
          stopTimer: null,
        };
        item.cleanup = () => release(item);
        scheduled.current.push(item);
        const remainingMediaMs = Math.max(0, (media.duration * 1_000) - plan.sourceOffsetMs);
        ready.push({
          plan,
          item,
          playDurationMs: Math.min(plan.durationMs, remainingMediaMs),
        });
      }

      if (generation !== playbackGeneration.current) return null;
      const startContextTime = audio.currentTime + 0.03;
      const immediatePlay: Promise<void>[] = [];
      for (const { plan, item, playDurationMs } of ready) {
        const media = item.media!;
        const delayMs = Math.max(0, plan.timelineStartMs - startMs);
        const startAt = startContextTime + delayMs / 1_000;
        const remainingMs = playDurationMs;
        const clipElapsedMs = plan.clipElapsedMs;
        const baseGain = plan.track.volume * plan.clip.gain;
        const initialGain = baseGain * clipLevelAt(plan.clip, clipElapsedMs);
        item.gain.gain.setValueAtTime(0, audio.currentTime);
        const instantCurve=instantClipGainCurve(state,plan.track,plan.clip,clipElapsedMs,remainingMs);
        if(instantCurve) item.gain.gain.setValueCurveAtTime(instantCurve,startAt,remainingMs/1000);
        else {
        item.gain.gain.setValueAtTime(initialGain, startAt);
        const fadeShape = clipFadeShapeOrLinear(plan.clip.fadeShape);
        const fadeOutStart = plan.clip.durationMs - plan.clip.fadeOutMs;
        if (fadeShape === "linear") {
          if (plan.clip.fadeInMs > clipElapsedMs) {
            item.gain.gain.linearRampToValueAtTime(
              baseGain,
              startAt + (plan.clip.fadeInMs - clipElapsedMs) / 1_000,
            );
          }
          if (plan.clip.fadeOutMs > 0) {
            const untilFadeMs = fadeOutStart - clipElapsedMs;
            const endAt = startAt + remainingMs / 1_000;
            if (untilFadeMs > 0) {
              item.gain.gain.setValueAtTime(baseGain, startAt + untilFadeMs / 1_000);
            }
            item.gain.gain.linearRampToValueAtTime(0, endAt);
          }
        } else {
          if (plan.clip.fadeInMs > clipElapsedMs) {
            const curve = fadeCurveSamples(fadeShape, clipElapsedMs / plan.clip.fadeInMs, 1, 65);
            for (let index = 0; index < curve.length; index += 1) curve[index] *= baseGain;
            item.gain.gain.setValueCurveAtTime(
              curve,
              startAt,
              (plan.clip.fadeInMs - clipElapsedMs) / 1_000,
            );
          }
          if (plan.clip.fadeOutMs > 0 && fadeOutStart > clipElapsedMs) {
            const curve = fadeCurveSamples(fadeShape, 1, 0, 65);
            for (let index = 0; index < curve.length; index += 1) curve[index] *= baseGain;
            item.gain.gain.setValueCurveAtTime(
              curve,
              startAt + (fadeOutStart - clipElapsedMs) / 1_000,
              plan.clip.fadeOutMs / 1_000,
            );
          } else if (plan.clip.fadeOutMs > 0) {
            const curve = fadeCurveSamples(fadeShape, remainingMs / plan.clip.fadeOutMs, 0, 65);
            for (let index = 0; index < curve.length; index += 1) curve[index] *= baseGain;
            item.gain.gain.setValueCurveAtTime(curve, startAt, remainingMs / 1_000);
          }
        }

        }
        item.stopTimer = window.setTimeout(() => release(item), delayMs + playDurationMs);
        if (delayMs === 0) {
          immediatePlay.push(media.play());
        } else {
          item.startTimer = window.setTimeout(() => {
            item.startTimer = null;
            void media.play().catch(failDelayedPlay);
          }, delayMs);
        }
      }
      await Promise.all(immediatePlay);
      if (generation !== playbackGeneration.current) return null;
      origin.current = { contextTime: startContextTime, positionMs: startMs };
      return startContextTime;
    } catch (cause) {
      if (generation === playbackGeneration.current) {
        for (const item of [...scheduled.current]) item.cleanup?.();
        for (const media of mediaElements.current) {
          media.pause();
          media.removeAttribute("src");
          try { media.load(); } catch { /* decoder may already be detached */ }
        }
        mediaElements.current.clear();
        clearArrangementPreviewGraph(graphNodes.current);
        scheduled.current = [];
        masterGain.current = null;
      }
      throw cause;
    }
  }, [clear, connectMaster, supplementalAssets]);

  const schedule = useCallback(async (state: PreviewState, startMs: number, generation: number) => {
    if (generation !== playbackGeneration.current) return false;
    if(state.sessionPeakMixContract!==undefined)startMs=Math.round(Math.max(0,startMs)*44.1)/44.1;
    pendingStartMs.current = startMs;
    setPending(true);
    segmentPreparationInFlight.current = false;
    const audio = ensureContext();
    const { audibleTracks, assetIds } = selectArrangementPreviewTracks(state.tracks, [...supplementalAssets, ...(state.previewAssets ?? [])], state.automation);
    const activeAssetIds = new Set(assetIds);
    clear();
    await decodeQueue.current;
    if (generation !== playbackGeneration.current) return false;
    if (state.sessionPeakMixContract !== undefined) {
      const contract = parseSessionPeakMixContract(state.sessionPeakMixContract);
      if (!contract || state.instantMixContract !== undefined) throw new Error("The saved protected Session mix contract is invalid. Reopen Studio before playing.");
      const support = sessionPeakMixSupport(contract,state);
      if (!support.supported) throw new Error("Protected Session preview cannot play these edits: "+(support.reason??"unsupported arrangement")+". Undo the unsupported edit or keep editing.");
      await ensureArrangementPeakWorklet(audio, outputPeakWorkletUrl);
      if (generation !== playbackGeneration.current) return false;
    }

    const metadataById = new Map(
      [...supplementalAssets, ...(state.previewAssets ?? [])].map((asset) => [asset.id, asset]),
    );
    const metadata = [...metadataById.values()];
    if (state.sessionPeakMixContract !== undefined) {
      const contract = parseSessionPeakMixContract(state.sessionPeakMixContract)!;
      for (const assetId of assetIds) {
        const asset = metadataById.get(assetId), original = contract.initialRoles.find(role => role.stemAssetId === assetId);
        if (!asset || asset.channels !== 2 || asset.sampleRate !== 44100 || !asset.codec || !/^pcm_s16le$|^wav$/i.test(asset.codec)
          || (original && (asset.checksumSha256 !== original.stemChecksumSha256 || asset.sourceAssetId !== contract.sourceAssetId || asset.separationJobId !== contract.separationJobId || asset.stemType !== original.role || asset.fileSizeBytes!==44+original.sourceFrames*4))) {
          throw new Error("Protected Session preview requires the exact selected stereo PCM source assets. Reopen Studio and retry.");
        }
      }
    }
    const pitchShiftClips = audibleTracks.flatMap((track) => track.clips)
      .filter((clip) => clip.pitchShiftSemitones !== undefined && clip.pitchShiftSemitones !== null || clip.keySyncEnabled);
    for (const clip of pitchShiftClips) {
      const hasExplicitPitchShift = clip.pitchShiftSemitones !== undefined && clip.pitchShiftSemitones !== null;
      const shift = hasExplicitPitchShift ? clip.pitchShiftSemitones : clip.previewKeyShiftSemitones;
      if (!hasExplicitPitchShift && (shift === null || shift === undefined || !Number.isInteger(shift) || Math.abs(shift) > 11)) {
        throw new Error("Studio cannot preview key sync until each enabled clip has current source-key analysis and a target key.");
      }
    }
    const hasPreviewPitchShift = pitchShiftClips.some((clip) =>
      (clip.pitchShiftSemitones ?? clip.previewKeyShiftSemitones) !== 0,
    );
    if (hasPreviewPitchShift) {
      for (const clip of pitchShiftClips) {
        if ((clip.pitchShiftSemitones ?? clip.previewKeyShiftSemitones) === 0) continue;
        const asset = metadataById.get(clip.stemAssetId);
        if (asset && (asset.channels !== 2 || !asset.codec || !/(pcm|wav)/i.test(asset.codec.trim()))) {
          throw new Error("Studio pitch-shift preview requires stereo PCM16 WAV stems. Re-separate this stem before previewing.");
        }
      }
    }
    const hasLocalTempoMap = audibleTracks.some((track) =>
      track.clips.some((clip) => clip.tempoSyncEnabled && clip.localTempoMap),
    );
    const estimate = estimateArrangementPreviewMemory(assetIds, metadata, audio.sampleRate);
    if (!estimate.ok) {
      buffers.current.clear();
      throw new Error(
        "Studio can't safely estimate the memory needed for this arrangement. Reopen the session to refresh its audio details, then try again.",
      );
    }

    if (estimate.estimatedPeakBytes > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES) {
      const hasEncodedCodec = assetIds.some((assetId) => {
        const codec = metadataById.get(assetId)?.codec;
        return Boolean(codec && !/^(pcm|wav)/i.test(codec.trim()));
      });
      const mediaCodecsKnown = assetIds.every((assetId) => {
        const codec = metadataById.get(assetId)?.codec;
        return typeof codec === "string" && Boolean(previewMimeTypeForCodec(codec));
      });
      if (state.sessionPeakMixContract === undefined && !hasLocalTempoMap && !hasPreviewPitchShift && hasEncodedCodec && mediaCodecsKnown) {
        const endMs = previewEndMs(state);
        const streamEndMs = Math.min(
          endMs,
          state.loopEndMs !== null && state.loopEndMs > startMs ? state.loopEndMs : Infinity,
        );
        const mediaPlans = planSegmentWindow(state,audibleTracks, startMs, streamEndMs, startMs);
        const streamEstimate = estimateArrangementPreviewStreamingMemory(
          mediaPlans.map((plan) => plan.assetId),
          metadata,
          audio.sampleRate,
        );
        if (!streamEstimate.ok) {
          buffers.current.clear();
          if (streamEstimate.reason === "asset-too-large") {
            throw new Error(
              `This encoded file is larger than Studio's safe ${formatArrangementPreviewMiB(ARRANGEMENT_PREVIEW_MAX_STREAM_ASSET_BYTES)} MiB streaming limit.`,
            );
          }
          throw new Error("Studio can't safely estimate the memory needed to stream this arrangement. Refresh its audio details and try again.");
        }
        if (streamEstimate.estimatedPeakBytes > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES) {
          buffers.current.clear();
          throw new Error(
            `This arrangement exceeds Studio's ${formatArrangementPreviewMiB(ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES)} MiB streaming preview budget.`,
          );
        }
        buffers.current.clear();
        segmentedMode.current = false;
        scheduledUntilMs.current = 0;
        const streamStart = await scheduleMediaPlans(mediaPlans, state, startMs, audio, generation);
        if (streamStart === null || generation !== playbackGeneration.current) return false;
        pendingStartMs.current = null;
        setPending(false);
        return true;
      }

    }

    if (state.sessionPeakMixContract !== undefined || estimate.estimatedPeakBytes > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES || hasLocalTempoMap || hasPreviewPitchShift) {
      segmentedMode.current = true;
      buffers.current.clear();
      const endMs = previewEndMs(state);
      const loopEnd=previewLoopEndMs(state);
      const segmentEndMs = Math.min(
        endMs,
        loopEnd !== null && loopEnd > startMs ? loopEnd : Infinity,
      );
      const initialEndMs = Math.min(
        segmentEndMs,
        startMs + PREVIEW_SEGMENT_MS * PREVIEW_LOOKAHEAD_SEGMENTS,
      );
      const plans: PlannedSegment[] = [];
      for (let windowStartMs = startMs; windowStartMs < initialEndMs; windowStartMs += PREVIEW_SEGMENT_MS) {
        plans.push(...planSegmentWindow(
          state,
          audibleTracks,
          windowStartMs,
          Math.min(initialEndMs, windowStartMs + PREVIEW_SEGMENT_MS),
          startMs,
        ));
      }
      checkSegmentMemory(plans, metadataById, audio);
      const ready = await loadSegmentPlans(plans, audio, generation);
      if (!ready || generation !== playbackGeneration.current) return false;
      scheduledUntilMs.current = initialEndMs;
      scheduleReadySegments(ready, state, audio, generation, startMs);
      pendingStartMs.current = null;
      setPending(false);
      return true;
    }

    segmentedMode.current = false;
    scheduledUntilMs.current = 0;
    releaseInactiveArrangementPreviewBuffers(buffers.current, activeAssetIds);
    if (estimate.estimatedPeakBytes > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES) {
      buffers.current.clear();
      throw new Error(
        `This arrangement needs more than Studio's ${formatArrangementPreviewMiB(ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES)} MiB browser preview budget.`,
      );
    }
    for (const assetId of assetIds) {
      if (generation !== playbackGeneration.current) return false;
      const buffer = await ensureBuffer(assetId, generation);
      if (generation !== playbackGeneration.current || !buffer) return false;
      if (arrangementPreviewBufferBytes(buffers.current) > ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES) {
        buffers.current.clear();
        throw new Error(
          `The decoded audio exceeded Studio's ${formatArrangementPreviewMiB(ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES)} MiB preview safety limit.`,
        );
      }
    }
    if (generation !== playbackGeneration.current) return false;
    const master = connectMaster(state, audio, generation);
    const readyStarts: Array<{source:AudioBufferSourceNode;delaySeconds:number;offsetSeconds:number;durationSeconds:number;scheduleGain:(at:number)=>void}> = [];
    for (const track of audibleTracks) {
      for (const clip of track.clips) {
        const clipDurationMs = state.sessionPeakMixContract !== undefined
          ? previewClipBounds(state,track,clip).endMs-clip.timelineStartMs
          : clip.durationMs;
        const elapsedMs = Math.max(0, startMs - clip.timelineStartMs);
        if (elapsedMs >= clipDurationMs) continue;
        const buffer = buffers.current.get(clip.stemAssetId);
        if (!buffer) continue;
        const source = audio.createBufferSource();
        const gain = audio.createGain();
        const panner = "createStereoPanner" in audio ? audio.createStereoPanner() : null;
        graphNodes.current.add(source);
        graphNodes.current.add(gain);
        if (panner) graphNodes.current.add(panner);
        source.buffer = buffer;
        source.connect(gain);
        if (panner) { gain.connect(panner); panner.pan.value = track.pan; panner.connect(master); }
        else gain.connect(master);
        const baseGain = track.volume * clip.gain;
        const delaySeconds = Math.max(0, (clip.timelineStartMs - startMs) / 1000);
        const remainingMs = state.sessionPeakMixContract !== undefined
          ? Math.min(clipDurationMs - elapsedMs, peakEndMs.current - Math.max(startMs,clip.timelineStartMs))
          : clip.durationMs - elapsedMs;
        if (remainingMs <= 0) { source.disconnect(); source.buffer=null; gain.disconnect(); panner?.disconnect(); graphNodes.current.delete(source); graphNodes.current.delete(gain); if(panner)graphNodes.current.delete(panner); continue; }
        const level = baseGain * clipLevelAt(clip, elapsedMs);
        const instantCurve=instantClipGainCurve(state,track,clip,elapsedMs,remainingMs);
        const scheduleGain=(startAt:number)=>{
        if(instantCurve) gain.gain.setValueCurveAtTime(instantCurve,startAt,remainingMs/1000);
        else {
        gain.gain.setValueAtTime(level, startAt);
        const fadeShape = clipFadeShapeOrLinear(clip.fadeShape);
        const fadeOutStart = clip.durationMs - clip.fadeOutMs;
        if (fadeShape === "linear") {
          if (clip.fadeInMs > elapsedMs)
            gain.gain.linearRampToValueAtTime(baseGain, startAt + (clip.fadeInMs - elapsedMs) / 1000);
          if (clip.fadeOutMs > 0) {
            const untilFadeMs = fadeOutStart - elapsedMs;
            const endAt = startAt + remainingMs / 1000;
            if (untilFadeMs > 0) {
              gain.gain.setValueAtTime(baseGain, startAt + untilFadeMs / 1000);
              gain.gain.linearRampToValueAtTime(0, endAt);
            } else gain.gain.linearRampToValueAtTime(0, endAt);
          }
        } else {
          if (clip.fadeInMs > elapsedMs) {
            const curve = fadeCurveSamples(fadeShape, elapsedMs / clip.fadeInMs, 1, 65);
            for (let i = 0; i < curve.length; i += 1) curve[i] *= baseGain;
            gain.gain.setValueCurveAtTime(curve, startAt, (clip.fadeInMs - elapsedMs) / 1000);
          }
          if (clip.fadeOutMs > 0 && fadeOutStart > elapsedMs) {
            const curve = fadeCurveSamples(fadeShape, 1, 0, 65);
            for (let i = 0; i < curve.length; i += 1) curve[i] *= baseGain;
            gain.gain.setValueCurveAtTime(curve, startAt + (fadeOutStart - elapsedMs) / 1000, clip.fadeOutMs / 1000);
          } else if (clip.fadeOutMs > 0) {
            const curve = fadeCurveSamples(fadeShape, remainingMs / clip.fadeOutMs, 0, 65);
            for (let i = 0; i < curve.length; i += 1) curve[i] *= baseGain;
            gain.gain.setValueCurveAtTime(curve, startAt, remainingMs / 1000);
          }
        }
        }
        };
        readyStarts.push({source,delaySeconds,offsetSeconds:(clip.sourceOffsetMs+elapsedMs)/1000,durationSeconds:remainingMs/1000,scheduleGain});
        source.onended = () => {
          source.disconnect();
          source.buffer = null;
          gain.disconnect();
          panner?.disconnect();
          graphNodes.current.delete(source);
          graphNodes.current.delete(gain);
          if (panner) graphNodes.current.delete(panner);
          scheduled.current = scheduled.current.filter((item) => item.source !== source);
        };
        scheduled.current.push({ source, gain });
      }
    }
    const contextTime=audio.currentTime+synchronizedStartLead(readyStarts.length);
    for(const item of readyStarts)item.scheduleGain(contextTime+item.delaySeconds);
    if(audio.currentTime>=contextTime)throw new Error("Studio could not schedule the complete arrangement on one clock. Try playback again.");
    for(const item of readyStarts)item.source.start(contextTime+item.delaySeconds,item.offsetSeconds,item.durationSeconds);
    if(audio.currentTime>=contextTime)throw new Error("Studio could not schedule the complete arrangement on one clock. Try playback again.");
    origin.current = { contextTime, positionMs: startMs };
    pendingStartMs.current = null;
    setPending(false);
    return true;
  }, [
    checkSegmentMemory,
    clear,
    connectMaster,
    ensureBuffer,
    ensureContext,
    loadSegmentPlans,
    planSegmentWindow,
    scheduleMediaPlans,
    scheduleReadySegments,
    supplementalAssets,
  ]);

  const failPreview = useCallback((cause: unknown, generation: number) => {
    if (generation !== playbackGeneration.current) return;
    // Any late bounded range from a failed marked graph must not open a new
    // processor or continue playing after the fail-closed teardown.
    if(currentState.current?.sessionPeakMixContract!==undefined)playbackGeneration.current+=1;
    pendingStartMs.current = null;
    currentState.current = null;
    clear();
    buffers.current.clear();
    segmentedMode.current = false;
    scheduledUntilMs.current = 0;
    segmentPreparationInFlight.current = false;
    setPending(false);
    setPlaying(false);
    setError(cause instanceof Error ? cause.message : "Arrangement preview could not start.");
  }, [clear]);

  const pause = useCallback(() => {
    if (!context.current && pendingStartMs.current === null) return;
    const next = pendingStartMs.current ?? (
      arrangementAudiblePositionMs(origin.current.positionMs, ((context.current?.currentTime ?? origin.current.contextTime) - origin.current.contextTime) * 1000, peakDelayMs.current, peakEndMs.current)
    );
    playbackGeneration.current += 1;
    pendingStartMs.current = null;
    currentState.current = null;
    clear();
    if (segmentedMode.current) buffers.current.clear();
    segmentedMode.current = false;
    scheduledUntilMs.current = 0;
    segmentPreparationInFlight.current = false;
    origin.current = { contextTime: context.current?.currentTime ?? 0, positionMs: next };
    onPosition(next);
    setPending(false);
    setPlaying(false);
  }, [clear, onPosition]);

  const pauseForProtectedEdit = useCallback(() => {
    pause();
    setError("Preview paused because the protected Session arrangement changed. Press Play to hear the updated mix.");
  }, [pause]);

  const startClock = useCallback((generation: number) => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    const tick = () => {
      if (generation !== playbackGeneration.current) return;
      const active = currentState.current;
      const audio = context.current;
      if (!active || !audio) return;
      const rawPositionMs = origin.current.positionMs + Math.max(0,audio.currentTime - origin.current.contextTime) * 1000;
      const positionMs = arrangementAudiblePositionMs(origin.current.positionMs,(audio.currentTime-origin.current.contextTime)*1000,peakDelayMs.current,peakEndMs.current);
      const loopEnd=previewLoopEndMs(active);
      if (loopEnd !== null && loopEnd > active.loopStartMs && positionMs >= loopEnd) {
        const nextGeneration=active.sessionPeakMixContract!==undefined?++playbackGeneration.current:generation;
        void schedule(active, active.loopStartMs, nextGeneration)
          .then((loopScheduled) => {
            if (loopScheduled && nextGeneration === playbackGeneration.current) startClock(nextGeneration);
          })
          .catch((cause) => failPreview(cause, nextGeneration));
        return;
      }
      const naturalEndMs = previewEndMs(active);
      const endMs = loopEnd !== null && loopEnd > active.loopStartMs
        ? Math.min(naturalEndMs, loopEnd)
        : naturalEndMs;
      if (positionMs >= endMs) { pause(); return; }
      onPosition(positionMs);
      if (
        segmentedMode.current &&
        !segmentPreparationInFlight.current &&
        scheduledUntilMs.current < endMs &&
        scheduledUntilMs.current - rawPositionMs <= PREVIEW_SEGMENT_MS * 2
      ) {
        const windowStartMs = scheduledUntilMs.current;
        const windowEndMs = Math.min(endMs, windowStartMs + PREVIEW_SEGMENT_MS);
        scheduledUntilMs.current = windowEndMs;
        segmentPreparationInFlight.current = true;
        const metadataById = new Map(
          [...supplementalAssets, ...(active.previewAssets ?? [])].map((asset) => [asset.id, asset]),
        );
        void prepareSegmentWindow(
          active,
          windowStartMs,
          windowEndMs,
          rawPositionMs,
          generation,
          audio,
          metadataById,
        )
          .catch((cause) => failPreview(cause, generation))
          .finally(() => {
            if (generation === playbackGeneration.current) segmentPreparationInFlight.current = false;
          });
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }, [failPreview, onPosition, pause, prepareSegmentWindow, schedule, supplementalAssets]);

  const play = useCallback(async (state: PreviewState, fromMs: number, onScheduled?:()=>void) => {
    const generation = ++playbackGeneration.current;
    pendingStartMs.current = fromMs;
    currentState.current = state;
    setPending(true);
    try {
      setError(null);
      const audio = ensureContext();
      if (audio.state === "suspended") await audio.resume();
      if (audio.state !== "running")
        throw new Error("Audio playback was interrupted. Activate Preview arrangement to resume.");
      if (generation !== playbackGeneration.current) return;
      const didSchedule = await schedule(state, fromMs, generation);
      if (!didSchedule || generation !== playbackGeneration.current) return;
      setPlaying(true);
      startClock(generation);
      onScheduled?.();
    } catch (cause) {
      const blocked = typeof cause === "object" && cause !== null && "name" in cause && cause.name === "NotAllowedError";
      failPreview(
        blocked ? new Error("Audio playback was interrupted. Activate Preview arrangement to resume.") : cause,
        generation,
      );
    }
  }, [ensureContext, failPreview, schedule, startClock]);

  const seek = useCallback((positionMs: number) => {
    const active = currentState.current;
    if (!active || (!playing && !pending)) return;
    void play(active, Math.max(0, positionMs));
  }, [pending, play, playing]);

  useEffect(() => {
    const recover = () => {
      if (document.visibilityState !== "visible") {
        wasBackgrounded.current = true;
        return;
      }
      const returnedFromBackground = wasBackgrounded.current;
      wasBackgrounded.current = false;
      if (recoveryInFlight.current || pendingStartMs.current !== null) return;
      const active = currentState.current;
      const audio = context.current;
      if (!active || !audio || (!returnedFromBackground && audio.state === "running")) return;

      const generation = active.sessionPeakMixContract!==undefined?++playbackGeneration.current:playbackGeneration.current;
      const resumeAt =
        arrangementAudiblePositionMs(origin.current.positionMs,(audio.currentTime-origin.current.contextTime)*1000,peakDelayMs.current,peakEndMs.current);
      setPlaying(false);
      recoveryInFlight.current = true;
      void (async () => {
        try {
          if (audio.state !== "running") await audio.resume();
          if (audio.state !== "running")
            throw new Error("Audio did not resume after the app returned.");
          if (generation !== playbackGeneration.current || currentState.current !== active) return;
          const didSchedule = await schedule(active, resumeAt, generation);
          if (didSchedule && generation === playbackGeneration.current) {
            setPlaying(true);
            startClock(generation);
          }
        } catch {
          failPreview(
            new Error("Audio couldn't resume automatically. Activate Preview arrangement to try again."),
            generation,
          );
        } finally {
          recoveryInFlight.current = false;
        }
      })();
    };
    recoverAudioContext.current = recover;
    document.addEventListener("visibilitychange", recover);
    window.addEventListener("pageshow", recover);
    window.addEventListener("focus", recover);
    const mediaDevices = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    mediaDevices?.addEventListener("devicechange", recover);
    return () => {
      document.removeEventListener("visibilitychange", recover);
      window.removeEventListener("pageshow", recover);
      window.removeEventListener("focus", recover);
      mediaDevices?.removeEventListener("devicechange", recover);
      recoverAudioContext.current = () => undefined;
    };
  }, [failPreview, schedule, startClock]);

  const stop = useCallback(() => {
    playbackGeneration.current += 1;
    pendingStartMs.current = null;
    currentState.current = null;
    clear();
    buffers.current.clear();
    segmentedMode.current = false;
    scheduledUntilMs.current = 0;
    segmentPreparationInFlight.current = false;
    origin.current = { contextTime: 0, positionMs: 0 };
    onPosition(0);
    setPending(false);
    setPlaying(false);
  }, [clear, onPosition]);
  useEffect(() => () => {
    playbackGeneration.current += 1;
    pendingStartMs.current = null;
    clear();
    void context.current?.close();
  }, [clear]);
  return { playing, pending, error, play, pause, pauseForProtectedEdit, seek, stop };
}
