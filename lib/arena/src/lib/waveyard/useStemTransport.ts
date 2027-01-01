import {exactOrdinaryRecoveryBank,ordinaryRecoveryBankKey,type OrdinaryRecoveryBank} from "./native-poisoned-bank-recovery";
"use client";

import { mediaPitchProperties, applyMediaPlaybackRate } from "./media-playback-settings";

import { NativeBankCorrectionRouter, nativeCorrectionBankMap, type NativeCorrectionBank } from "./native-bank-correction";
import { NativePcmBankClock } from "./native-pcm-bank-clock";
import {RecoveredPcmLaneClock} from "./recovered-pcm-lane-clock";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import liveStemWorkletUrl from "./live-stem-worklet.ts?worker&url";
import { RESUME_TIMEOUT_MS, resumeWithin } from "./audio-context-resume";
import { awaitPausedBankReopen, awaitStemPreroll, canStartPreparedLayers, seekMediaForStart, startMediaWithin, StemPlayReadiness, type MediaStartOutcome } from "./media-play-start";
import { NativeStartOriginGuard } from "./native-start-origin-guard";
import { AdvancingBankClockGuard, PausedChannelRecovery, CHANNEL_RECOVERY_TIMEOUT_MS, selectRunningChannelAnchor, selectPrematureEndRecoveryAnchor, selectRecoveryPeerAnchor, selectRetainedPeerClock, RecoveredPeerClockGuard, RunningChannelDriftGuard } from "./paused-channel-recovery";
import outputPeakWorkletUrl from "./output-peak-worklet.ts?worker&url";
import { acquireSessionOutput } from "./session-output";
import { connectOriginalPitchRoute, attachOriginalPitchProcessor, detachOriginalPitchProcessor } from "./library/source-pitch-route";
import {
  LIVE_STEM_SWITCH_TIMEOUT_MS,
  createStemTransportClosedGate,
  ensureLiveStemWorklet,
  LiveStemLayers,
  type LiveRecipientClock,
  normalizeSessionPlaybackRate,
} from "./live-stem-layers";
import type { SessionAudioAssetPool } from "./session-audio-asset-pool";
export { SessionAudioAssetPool } from "./session-audio-asset-pool";
export type { SessionAudioMediaLease } from "./session-audio-asset-pool";
export {
  SESSION_PLAYBACK_RATE_MAX,
  SESSION_PLAYBACK_RATE_MIN,
  normalizeSessionPlaybackRate,
} from "./live-stem-layers";
export { LiveStemSwitchTimeoutError } from "./live-stem-layers";

export type MixerValues = {
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  /** Polarity inversion (negative gain — real phase flip). */
  phaseInvert?: boolean;
  /** Mono monitoring (explicit downmix to 1 channel, then back up). */
  monoMonitor?: boolean;
};
type AudioGraph = {
  source: MediaElementAudioSourceNode;
  mediaGate: GainNode;
  nativeBus: GainNode;
  recipientClock: LiveRecipientClock;
  inputGain: GainNode;
  gain: GainNode;
  pan: StereoPannerNode | null;
  /** Explicit-channel-count downmix node: 1 = mono monitor, 2 = stereo. */
  mono: GainNode;
  analyser: AnalyserNode;
  /** Pre-fader tap so source-layer health is not confused by user mix controls. */
  sourceAnalyser: AnalyserNode;
  sourceMonitorSilence: GainNode;
  /** Live insert subgraph between pan and mono; rebuilt on chain change. */
  inserts: InsertSubgraph | null;
  /** The tail node feeding mono (pan or gain). */
  tail: AudioNode;
  /** Dry/wet split applies deck pitch to the native source only, before its swap fader. */
  keyShiftDry: GainNode;
  keyShiftWet: GainNode;
  keyShiftNode: AudioWorkletNode | null;
  /** Serial role gates are present ONLY on the hidden correction source. */
  correctionNodes: GainNode[];
  correctionNativeIds: readonly string[] | null;
};

function disconnectGraph(graph: AudioGraph) {
  graph.source.mediaElement.pause();
  graph.source.disconnect();
  graph.mediaGate.disconnect();
  graph.nativeBus.disconnect();
  graph.sourceAnalyser.disconnect();
  graph.sourceMonitorSilence.disconnect();
  graph.inputGain.disconnect();
  for (const gate of graph.correctionNodes) gate.disconnect();
  graph.gain.disconnect();
  graph.pan?.disconnect();
  graph.keyShiftDry.disconnect();
  graph.keyShiftWet.disconnect();
  graph.keyShiftNode?.port.postMessage({ type: "dispose" });
  graph.keyShiftNode?.port.close();
  graph.keyShiftNode?.disconnect();
  graph.mono.disconnect();
  graph.analyser.disconnect();
  graph.inserts?.input.disconnect();
  graph.inserts?.output.disconnect();
}

export type ChannelMeter = { peak: number; rms: number; clipped: boolean };

// ---------------------------------------------------------------------------
// Live insert chains — every processor maps to REAL Web Audio nodes.
// gate has no native node and is honestly excluded from live monitoring
// (it applies on cleanup previews/renders — the render path).
// ---------------------------------------------------------------------------

type InsertChain = Array<{
  id: string;
  processor: string;
  enabled: boolean;
  wet: number;
  params: Record<string, number>;
}>;

type InsertSubgraph = { input: AudioNode; output: AudioNode };

function dbToGainLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function tanhCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(n);
  const norm = 1 / Math.tanh(drive);
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = norm * Math.tanh(drive * x);
  }
  return curve;
}

function softClipCurve(ceiling: number): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(n);
  const knee = ceiling * 0.85;
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1; // -1..1 input domain
    const scaled = x * ceiling;      // compare in ceiling domain
    const absScaled = Math.abs(scaled);
    const sign = scaled < 0 ? -1 : 1;
    const y =
      absScaled <= knee
        ? scaled
        : sign * (knee + (ceiling - knee) * Math.tanh((absScaled - knee) / Math.max(1e-9, ceiling - knee)));
    curve[i] = Math.max(-1, Math.min(1, y / ceiling)); // back to -1..1
  }
  return curve;
}

function buildInsertNodes(ctx: AudioContext, insert: InsertChain[number]): InsertSubgraph | null {
  const p = insert.params;
  switch (insert.processor) {
    case "gain": {
      const g = ctx.createGain();
      g.gain.value = dbToGainLinear(p.gainDb);
      return { input: g, output: g };
    }
    case "highpass":
    case "lowpass":
    case "notch":
    case "eq-band": {
      const f = ctx.createBiquadFilter();
      f.type =
        insert.processor === "eq-band" ? "peaking"
        : insert.processor === "notch" ? "notch"
        : insert.processor;
      f.frequency.value = p.freqHz ?? p.cutoffHz;
      if (p.q !== undefined) f.Q.value = p.q;
      if (p.gainDb !== undefined) f.gain.value = p.gainDb;
      return { input: f, output: f };
    }
    case "compressor": {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = p.thresholdDb;
      c.ratio.value = p.ratio;
      c.attack.value = p.attackMs / 1000;
      c.release.value = p.releaseMs / 1000;
      c.knee.value = 6;
      const makeup = ctx.createGain();
      makeup.gain.value = dbToGainLinear(p.makeupDb);
      c.connect(makeup);
      return { input: c, output: makeup };
    }
    case "saturator": {
      const shaper = ctx.createWaveShaper();
      shaper.curve = tanhCurve(p.drive);
      shaper.oversample = "2x";
      return { input: shaper, output: shaper };
    }
    case "softclip": {
      const shaper = ctx.createWaveShaper();
      shaper.curve = softClipCurve(dbToGainLinear(p.ceilingDb));
      shaper.oversample = "2x";
      return { input: shaper, output: shaper };
    }
    case "width": {
      // Real mid/side matrix from native nodes.
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const midL = ctx.createGain(); midL.gain.value = 0.5;
      const midR = ctx.createGain(); midR.gain.value = 0.5;
      const sideL = ctx.createGain(); sideL.gain.value = 0.5;
      const sideR = ctx.createGain(); sideR.gain.value = -0.5;
      const mid = ctx.createGain();
      const side = ctx.createGain(); side.gain.value = p.width;
      const outLpos = ctx.createGain(); outLpos.gain.value = 1;
      const outRpos = ctx.createGain(); outRpos.gain.value = 1;
      const outRneg = ctx.createGain(); outRneg.gain.value = -1;
      splitter.connect(midL, 0); splitter.connect(midR, 1);
      splitter.connect(sideL, 0); splitter.connect(sideR, 1);
      midL.connect(mid); midR.connect(mid);
      sideL.connect(side); sideR.connect(side);
      mid.connect(outLpos); side.connect(outLpos);
      mid.connect(outRpos); side.connect(outRneg);
      outLpos.connect(merger, 0, 0);
      outRpos.connect(merger, 0, 1);
      outRneg.connect(merger, 0, 1);
      return { input: splitter, output: merger };
    }
    case "delay": {
      const input = ctx.createGain();
      const output = ctx.createGain();
      const dry = ctx.createGain(); dry.gain.value = 1 - p.mix;
      const wet = ctx.createGain(); wet.gain.value = p.mix;
      const delay = ctx.createDelay(2.0);
      delay.delayTime.value = p.delayMs / 1000;
      const feedback = ctx.createGain(); feedback.gain.value = p.feedback;
      input.connect(dry); dry.connect(output);
      input.connect(delay); delay.connect(wet); wet.connect(output);
      delay.connect(feedback); feedback.connect(delay);
      return { input, output };
    }
    default:
      return null; // gate and anything unknown: not live-monitorable
  }
}

function buildChainSubgraph(ctx: AudioContext, chain: InsertChain): InsertSubgraph {
  const input = ctx.createGain();
  const output = ctx.createGain();
  let cursor: AudioNode = input;
  for (const insert of chain) {
    if (!insert.enabled) continue;
    const nodes = buildInsertNodes(ctx, insert);
    if (nodes === null) continue;
    // Per-insert dry/wet (real parallel paths).
    const merge = ctx.createGain();
    const dry = ctx.createGain(); dry.gain.value = 1 - insert.wet;
    const wet = ctx.createGain(); wet.gain.value = insert.wet;
    cursor.connect(dry); dry.connect(merge);
    cursor.connect(nodes.input); nodes.output.connect(wet); wet.connect(merge);
    cursor = merge;
  }
  cursor.connect(output);
  return { input, output };
}
export type MeterSnapshot = {
  channels: Record<string, ChannelMeter>;
  master: ChannelMeter & { left: number; right: number; correlation: number | null };
};

const CLIP_LEVEL = 0.997;

export function isEffectivelyMuted(
  values: Pick<MixerValues, "muted" | "solo">,
  anySolo: boolean,
) {
  return values.muted || (anySolo && !values.solo);
}

const DEFAULT_MIXER_VALUES: MixerValues = {
  volume: 1,
  pan: 0,
  muted: false,
  solo: false,
};


export function supportsLiveKeyMatching() {
  if (typeof window === "undefined") return false;
  const AudioContextConstructor = window.AudioContext;
  return Boolean(
    window.isSecureContext
    && typeof AudioWorkletNode !== "undefined"
    && AudioContextConstructor
    && "audioWorklet" in AudioContextConstructor.prototype
    && liveStemWorkletUrl,
  );
}


export function supportsSessionPitchModes() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  const AudioContextConstructor = window.AudioContext;
  if (
    !window.isSecureContext
    || typeof AudioWorkletNode === "undefined"
    || !AudioContextConstructor
    || !("audioWorklet" in AudioContextConstructor.prototype)
    || !liveStemWorkletUrl
  ) return false;

  const testElement = document.createElement("audio");
  const capabilities = testElement as unknown as Record<string, unknown>;
  const property = mediaPitchProperties.find((candidate) => candidate in capabilities);
  if (!property) return false;
  const previous = capabilities[property];
  try {
    capabilities[property] = true;
    const canEnable = capabilities[property] === true;
    capabilities[property] = false;
    const canDisable = capabilities[property] === false;
    capabilities[property] = previous;
    return canEnable && canDisable;
  } catch {
    try { capabilities[property] = previous; } catch { /* keep capability probing isolated */ }
    return false;
  }
}


/** Resolve mixer intent only for the currently loaded audio channels. */
export function resolveActiveMixerState(
  ids: readonly string[],
  values: Readonly<Record<string, MixerValues>>,
) {
  const controls = Object.fromEntries(
    ids.map((id) => [id, values[id] ?? DEFAULT_MIXER_VALUES]),
  ) as Record<string, MixerValues>;
  return {
    controls,
    anySolo: ids.some((id) => controls[id].solo),
  };
}

export function useStemTransport(
  assetIds: string[],
  duration: number,
  playbackAssetIds: string[] = assetIds,
  outputGroup?: string,
  assetPool?: SessionAudioAssetPool,
  nativeCorrectionBanks: readonly NativeCorrectionBank[] = [],
  preferNativePcm = false,
  ordinaryRecoveryBanks:readonly OrdinaryRecoveryBank[] = [],
  preferOrdinaryInitialPcm = false,
  allowOrdinaryFaultRecovery = false,
) {
  // Polling may construct a fresh array for identical assets. Treat equal IDs
  // as the same deck so renders do not restart its audio clock or effects.
  const idsKey = JSON.stringify(assetIds);
  const ids = useMemo<string[]>(() => JSON.parse(idsKey), [idsKey]);
  const playbackIdsKey = JSON.stringify(playbackAssetIds);
  const playbackIds = useMemo<string[]>(() => JSON.parse(playbackIdsKey), [playbackIdsKey]);
  const correctionRouter = useRef<NativeBankCorrectionRouter | null>(null);
  if (!correctionRouter.current) correctionRouter.current = new NativeBankCorrectionRouter();
  const bankKey = JSON.stringify(nativeCorrectionBanks);
  const bankDescriptors = useMemo(() => nativeCorrectionBankMap(JSON.parse(bankKey) as NativeCorrectionBank[]), [bankKey]);
  const bankDescriptorsRef = useRef(bankDescriptors);
  bankDescriptorsRef.current = bankDescriptors;
  const preferNativePcmRef = useRef(preferNativePcm);
  preferNativePcmRef.current = preferNativePcm;
  const ordinaryBanksRef=useRef(ordinaryRecoveryBanks);ordinaryBanksRef.current=ordinaryRecoveryBanks;
  const ordinaryInitialPreference=useRef(preferOrdinaryInitialPcm);ordinaryInitialPreference.current=preferOrdinaryInitialPcm;
  const ordinaryFaultRecoveryAllowed=useRef(allowOrdinaryFaultRecovery);ordinaryFaultRecoveryAllowed.current=allowOrdinaryFaultRecovery;
  // A real native authority failure may use at most one automatic retry per
  // exact immutable local cohort. This does not mutate first-play preference.
  const attemptedOrdinaryFaultRecoveries=useRef(new Set<string>());
  const automaticFaultRecovery=useRef<string|null>(null);
  const poisonedOrdinaryBanks=useRef(new Map<string,OrdinaryRecoveryBank|null>());
  // A first-play admitted local bank remains source-bound for subsequent unity
  // starts. This is not poison: explicit tempo/key transforms may still use
  // the ordinary native route if no real decoder fault has occurred.
  const admittedOrdinaryBanks=useRef(new Map<string,OrdinaryRecoveryBank>());
  const rememberPoisonedOrdinaryBank=useCallback((ids:readonly string[])=>{
    if(ids.length!==4&&ids.length!==6)return;
    const key=JSON.stringify([...ids].sort());
    if(poisonedOrdinaryBanks.current.has(key))return;
    const bank=exactOrdinaryRecoveryBank(ordinaryBanksRef.current,ids);
    poisonedOrdinaryBanks.current.set(key,bank?structuredClone(bank):null);
  },[]);
  const nativePcm = useRef<{ clock: NativePcmBankClock; ids: readonly string[];ordinaryRecovery?:true } | null>(null);
  const nativeSeekRestart = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poisonedMedia=useRef(new WeakSet<HTMLMediaElement>());
  const recoveredLanes=useRef(new Map<string,{clock:RecoveredPcmLaneClock;graph:AudioGraph;element:HTMLAudioElement;gate:number;bank:readonly string[]}>());
  const stopRecoveredLanes=useCallback(()=>{
    for(const lane of recoveredLanes.current.values()){
      lane.clock.stop();lane.element.pause();lane.graph.mediaGate.gain.value=lane.gate;
      delete lane.element.dataset.waveyardRecovery;delete lane.element.dataset.waveyardRecoveryFrame;delete lane.element.dataset.waveyardRecoveryRate;delete lane.element.dataset.waveyardRecoveryContextStart;
    }
    recoveredLanes.current.clear();
  },[]);
  const replayCurrent = useRef<() => Promise<void>>(async () => undefined);
  const exactNativePcmBank = useCallback((channelIds: readonly string[]) => {
    const selected = new Set(channelIds);
    if (!preferNativePcmRef.current || selected.size !== channelIds.length) return false;
    return [...bankDescriptorsRef.current].some(([correctionId, nativeIds]) =>
      (nativeIds.length === 4 || nativeIds.length === 6) && selected.has(correctionId)
      && selected.size === nativeIds.length + 1 && nativeIds.every(id => selected.has(id)));
  }, []);
  const currentIds = useRef(ids);
  currentIds.current = ids;
  const currentPlaybackIds = useRef(playbackIds);
  currentPlaybackIds.current = playbackIds;
  const previousIds = useRef(ids);
  const transportClosed = useRef<ReturnType<typeof createStemTransportClosedGate> | null>(null);
  if (!transportClosed.current) transportClosed.current = createStemTransportClosedGate();
  const media = useRef<Record<string, HTMLAudioElement | null>>({});
  const graphs = useRef<Record<string, AudioGraph>>({});
  const context = useRef<AudioContext | null>(null);
  const sessionOutput = useRef<ReturnType<typeof acquireSessionOutput> | null>(null);
  const outputGroupRef = useRef(outputGroup);
  const contextStateHandler = useRef<(() => void) | null>(null);
  const masterGain = useRef<GainNode | null>(null);
  const masterAnalyser = useRef<AnalyserNode | null>(null);
  const insertChains = useRef<Record<string, InsertChain>>({});
  const masterChain = useRef<InsertChain>([]);
  const masterInsertsSubgraph = useRef<InsertSubgraph | null>(null);
  const masterLeft = useRef<AnalyserNode | null>(null);
  const masterRight = useRef<AnalyserNode | null>(null);
  const clipHold = useRef<Record<string, number>>({});
  const mixValues = useRef<Record<string, MixerValues>>({});
  const playbackRate = useRef(1);
  const pitchPreserving = useRef(false);
  const keyShiftSemitones = useRef(0);
  const keyShiftRequest = useRef(0);
  const masterTap = useRef<MediaStreamAudioDestinationNode | null>(null);
  const clockId = useRef<number | null>(null);
  const lastUiUpdate = useRef(0);
  const playRequest = useRef(0);
  const laneRecoveryGeneration=useRef(0);
  const nativeStartOriginTimer=useRef<ReturnType<typeof setInterval>|null>(null);
  const cancelNativeStartOrigin=useCallback(()=>{
    if(nativeStartOriginTimer.current!==null)clearInterval(nativeStartOriginTimer.current);
    nativeStartOriginTimer.current=null;
  },[]);
  // React can restart the animation effect on a position update. Keep
  // evidence and recovery budgets for the actual play/seek epoch, not the
  // lifetime of an individual render's callback.
  const runningRecoveryGuards=useRef<{
    request:number;generation:number;bank:readonly string[];
    channel:PausedChannelRecovery;peer:RecoveredPeerClockGuard;drift:RunningChannelDriftGuard;lastAuthorityCue:number|null;
  }|null>(null);
  const [playReadiness] = useState(() => new StemPlayReadiness());
  const wantsPlayback = useRef(false);
  const recoveryInFlight = useRef(false);
  const wasBackgrounded = useRef(false);
  const recoverAudioContext = useRef<() => void>(() => undefined);
  const [playing, setPlaying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [position, setPosition] = useState(0);
  // Commands such as seek(0); play() run in one event/effect. React state
  // has not rerendered between them, so playback must use a synchronous clock.
  const positionRef = useRef(0);
  const bankClockAuthority=useRef<{request:number;generation:number;bank:readonly string[];guard:AdvancingBankClockGuard<HTMLAudioElement>}|null>(null);
  const forcedPauseCue=useRef<number|null>(null);
  // One witness shared by the visual RAF, independent decoder drift timer,
  // explicit pause/currentPosition and target-only recoveries. Never grant a
  // frozen equal-clock cluster authority through a second read path.
  const observeNativeBankClock=useCallback((now:number,exclude?:string)=>{
    const bank=currentPlaybackIds.current;
    const nativeIds=bank.filter(id=>graphs.current[id]?.correctionNativeIds===null);
    const retained=nativeIds.filter(id=>id!==exclude&&!recoveredLanes.current.has(id)).map(id=>media.current[id]);
    if(nativeIds.length<3){
      const anchor=retained.length===1?selectRunningChannelAnchor(retained):selectRetainedPeerClock(retained);
      return {anchor,status:"clear" as const,cue:anchor?.currentTime??positionRef.current,strict:false};
    }
    let state=bankClockAuthority.current;
    if(!state||state.request!==playRequest.current||state.generation!==laneRecoveryGeneration.current||state.bank!==bank){
      state={request:playRequest.current,generation:laneRecoveryGeneration.current,bank,guard:new AdvancingBankClockGuard(positionRef.current)};
      bankClockAuthority.current=state;
    }
    return {...state.guard.observe(now,retained,playbackRate.current,exclude===undefined&&recoveredLanes.current.size===0),strict:true};
  },[]);

  const [masterVolume, setMasterVolumeState] = useState(1);
  const masterVolumeRef = useRef(1);
  const [loop, setLoop] = useState({ enabled: false, start: 0, end: 0 });
  const [error, setError] = useState<string | null>(null);
  const [nativePcmStatus, setNativePcmStatus] = useState<"idle" | "preparing" | "shared" | "fallback">("idle");
  const [nativePcmNotice, setNativePcmNotice] = useState<string | null>(null);
  const [nativePcmEndCount, setNativePcmEndCount] = useState(0);
  const stopNativePcm = useCallback((keepPosition: boolean) => {
    const session = nativePcm.current;
    if (!session) return;
    const seconds = session.clock.active ? session.clock.positionSeconds() : positionRef.current;
    nativePcm.current = null;
    session.clock.stop();
    for (const id of session.ids) {
      const graph = graphs.current[id];
      if (graph) graph.mediaGate.gain.value = preferNativePcmRef.current && graph.correctionNativeIds !== null ? 0 : 1;
      const element = media.current[id];
      if (keepPosition && element && !session.ordinaryRecovery) element.currentTime = seconds;
    }
    if (keepPosition) { positionRef.current = seconds; setPosition(seconds); }
  }, []);

  const applyMasterVolumeRealtime = useCallback((volume: number) => {
    const audioContext = context.current;
    const gain = masterGain.current?.gain;
    if (!audioContext || !gain || !Number.isFinite(volume)) return;
    gain.setValueAtTime(Math.min(2, Math.max(0, volume)), audioContext.currentTime);
  }, []);
  const setMasterVolume = useCallback((volume: number) => {
    if (!Number.isFinite(volume)) return;
    const value = Math.min(2, Math.max(0, volume));
    masterVolumeRef.current = value;
    applyMasterVolumeRealtime(value);
    setMasterVolumeState(value);
  }, [applyMasterVolumeRealtime]);

  const ensureGraph = useCallback((id: string) => {
    if (transportClosed.current!.isClosed()) return null;
    const element = media.current[id];
    if (!element) return null;
    if (!context.current) {
      if (outputGroupRef.current) {
        sessionOutput.current = acquireSessionOutput(outputGroupRef.current, outputPeakWorkletUrl);
        context.current = sessionOutput.current.context;
      } else context.current = new AudioContext();
      contextStateHandler.current = () => recoverAudioContext.current();
      context.current.addEventListener("statechange", contextStateHandler.current);
      masterGain.current = context.current.createGain();
      const ctx = context.current;
      masterAnalyser.current = ctx.createAnalyser();
      masterAnalyser.current.fftSize = 2048;
      const splitter = ctx.createChannelSplitter(2);
      masterLeft.current = ctx.createAnalyser();
      masterRight.current = ctx.createAnalyser();
      masterLeft.current.fftSize = 2048;
      masterRight.current.fftSize = 2048;
      masterGain.current.connect(masterAnalyser.current);
      masterGain.current.connect(splitter);
      splitter.connect(masterLeft.current, 0);
      splitter.connect(masterRight.current, 1);
      masterGain.current.connect(sessionOutput.current?.input ?? ctx.destination);
    }
    if (!graphs.current[id]) {
      const ctx = context.current;
      const source = ctx.createMediaElementSource(element);
      const gain = ctx.createGain();
      const pan =
        "createStereoPanner" in ctx ? ctx.createStereoPanner() : null;
      const mono = ctx.createGain();
      mono.channelCount = 2;
      mono.channelCountMode = "explicit";
      mono.channelInterpretation = "speakers";
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      const sourceAnalyser = ctx.createAnalyser();
      sourceAnalyser.fftSize = 2048;
      const sourceMonitorSilence = ctx.createGain();
      sourceMonitorSilence.gain.value = 0;
      const inputGain = ctx.createGain();
      // Native media and sample-locked PCM share the original pitch path.
      // A separate media gate never touches the donor or the channel fader.
      const mediaGate = ctx.createGain(), nativeBus = ctx.createGain();
      source.connect(mediaGate);
      mediaGate.connect(nativeBus);
      const keyShiftDry = ctx.createGain();
      const keyShiftWet = ctx.createGain();
      keyShiftDry.gain.value = 1;
      keyShiftWet.gain.value = 0;
      const correctionNativeIds = bankDescriptorsRef.current.get(id) ?? null;
      mediaGate.gain.value = preferNativePcmRef.current && correctionNativeIds !== null ? 0 : 1;
      const activeClock = () => {
        const session = nativePcm.current;
        return session?.ids.includes(id) ? session.clock : recoveredLanes.current.get(id)?.clock ?? null;
      };
      const recipientClock: LiveRecipientClock = {
        get currentTime() { const clock = activeClock(); return clock ? clock.active ? clock.positionSeconds() : positionRef.current : element.currentTime; },
        get paused() { const clock = activeClock(); return clock ? !clock.active : element.paused; },
        get ended() { const clock = activeClock(); return clock?.active ? clock.currentFrame() >= (clock.totalFrames ?? Infinity) : element.ended; },
        get playbackRate() { return activeClock() ? 1 : element.playbackRate; },
        get startContextTime() { return activeClock()?.contextStartTime ?? null; },
        get positionAtContextTime() { const clock = activeClock(); return clock?.active ? (time: number) => clock.positionAtContextTime(time) : undefined; },
        get contextTimeAtPosition() { const clock = activeClock(); return clock?.active ? (seconds: number) => clock.contextTimeAtPosition(seconds) : undefined; },
      };
      const correctionNodes: GainNode[] = correctionNativeIds === null ? [] : Array.from(
        { length: correctionNativeIds.length || 1 }, () => {
          const gate = ctx.createGain();
          gate.gain.value = 0; // fail closed until the exact native role graphs exist
          return gate;
        },
      );
      correctionNodes.forEach((gate, index) => gate.connect(correctionNodes[index + 1] ?? gain));
      connectOriginalPitchRoute({ source: nativeBus, dry: keyShiftDry, wet: keyShiftWet, originalInput: inputGain, mixGain: correctionNodes[0] ?? gain });
      nativeBus.connect(sourceAnalyser);
      sourceAnalyser.connect(sourceMonitorSilence);
      sourceMonitorSilence.connect(masterGain.current!);
      const tail: AudioNode = pan ?? gain;
      if (pan) gain.connect(pan);
      let insertSubgraph: InsertSubgraph | null = null;
      const chain = insertChains.current[id];
      if (chain !== undefined && chain.length > 0) {
        insertSubgraph = buildChainSubgraph(ctx, chain);
        tail.connect(insertSubgraph.input);
        insertSubgraph.output.connect(mono);
      } else {
        tail.connect(mono);
      }
      mono.connect(analyser);
      analyser.connect(masterGain.current!);
      graphs.current[id] = {
        source, mediaGate, nativeBus, recipientClock, inputGain, gain, pan, mono, analyser, sourceAnalyser, sourceMonitorSilence, inserts: insertSubgraph, tail,
        keyShiftDry, keyShiftWet, keyShiftNode: null, correctionNodes, correctionNativeIds,
      };
      if (correctionNativeIds !== null) correctionRouter.current!.registerCorrection(id, correctionNativeIds, correctionNodes.map(node => node.gain), ctx.currentTime);
      else correctionRouter.current!.registerNative(id, inputGain, ctx.currentTime);
    }
    return graphs.current[id];
  }, []);

  const liveLayers = useRef<LiveStemLayers | null>(null);
  if (!liveLayers.current) {
    liveLayers.current = new LiveStemLayers(
      () => {
        if (!context.current) throw new Error("Load a stem channel before swapping.");
        return context.current;
      },
      (id) => ensureGraph(id),
      undefined,
      (timing) => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("waveyard:live-stem-timing", { detail: timing }));
        }
      },
      liveStemWorkletUrl,
      assetPool,
    );
    if (pitchPreserving.current) {
      void liveLayers.current.setPitchPreserving(true).catch(() => undefined);
    }
  }
  liveLayers.current.nativeCorrectionRouter = correctionRouter.current;
  liveLayers.current.setAssetPool(assetPool);
  const detachCorrectionGraph = useCallback((id: string, graph: AudioGraph) => {
    const now = graph.inputGain.context.currentTime;
    correctionRouter.current!.unregisterCorrection(id, now);
    correctionRouter.current!.removeNative(id, graph.inputGain, now);
  }, []);
  useEffect(() => {
    // An existing correction asset is bound to an immutable bank identity. If
    // a stale deck describes it differently, keep it closed, never repurpose.
    for (const [id, graph] of Object.entries(graphs.current)) {
      const expected = bankDescriptors.get(id);
      const now = graph.inputGain.context.currentTime;
      if (graph.correctionNativeIds === null) {
        if (expected) {
          // No ordinary audio graph may become a residual graph in place.
          graph.inputGain.gain.cancelScheduledValues(now);
          graph.inputGain.gain.setValueAtTime(0, now);
        }
        continue;
      }
      if (JSON.stringify(expected) !== JSON.stringify(graph.correctionNativeIds)) {
        correctionRouter.current!.unregisterCorrection(id, now);
        for (const gate of graph.correctionNodes) {
          gate.gain.cancelScheduledValues(now);
          gate.gain.setValueAtTime(0, now);
        }
      } else if (!correctionRouter.current!.hasCorrection(id) && expected?.length) {
        correctionRouter.current!.registerCorrection(id, expected, graph.correctionNodes.map(node => node.gain), now);
      }
    }
  }, [bankDescriptors]);
  const replaceStem = useCallback((
    id: string,
    url: string | null,
    tempoStretchRatio = 1,
    selectedAt?: number,
    beatOffsetSeconds = 0,
    keyShiftSemitones = 0,
    options?: Parameters<LiveStemLayers["replace"]>[6],
  ) => {
    return transportClosed.current!.run<ReturnType<LiveStemLayers["replace"]>>(
      Promise.resolve(false),
      () => {
        if (bankDescriptorsRef.current.has(id)) return Promise.resolve(false);
        if (url) ensureGraph(id);
        return liveLayers.current!.replace(id, url, tempoStretchRatio, selectedAt, beatOffsetSeconds, keyShiftSemitones, options);
      },
    );
  }, [ensureGraph]);
  const preloadStem = useCallback((id: string, url: string, tempoStretchRatio = 1, selectedAt?: number, warmPitch = false, fittedBass = false) => {
    return transportClosed.current!.run(Promise.resolve(), () => {
      if (!ensureGraph(id)) throw new Error("A stem audio channel could not be prepared.");
      // Load the pitch processor alongside the time-stretched buffer. Waiting
      // until after the save can miss the remaining vocal rest on a cold tab.
      // Only cache the module here. Installation still checks key readiness.
      if (warmPitch && context.current && liveStemWorkletUrl) {
        void ensureLiveStemWorklet(context.current, liveStemWorkletUrl).catch(() => undefined);
      }
      return liveLayers.current!.preload(url, tempoStretchRatio, selectedAt, fittedBass, id);
    });
  }, [ensureGraph]);
  const preloadStemAsset = useCallback((url: string) => {
    return transportClosed.current!.run(Promise.resolve(), () => liveLayers.current!.preloadAsset(url));
  }, []);
  const exitNativePcmForTransform = useCallback(() => {
    if (!nativePcm.current&&!recoveredLanes.current.size) return;
    stopNativePcm(true);stopRecoveredLanes();
    liveLayers.current?.pause();
    if (!wantsPlayback.current) return;
    const request = ++playRequest.current;
    setPlaying(false); setStarting(true);
    queueMicrotask(() => { if (request === playRequest.current && wantsPlayback.current) void replayCurrent.current(); });
  }, [stopNativePcm,stopRecoveredLanes]);
  const setPlaybackRate = useCallback((value: number) => {
    const rate = normalizeSessionPlaybackRate(value);
    playbackRate.current = rate;
    for (const element of Object.values(media.current)) {
      if (element) applyMediaPlaybackRate(element, rate, pitchPreserving.current);
    }
    liveLayers.current?.setPlaybackRate(rate);
    if (Math.abs(rate - 1) > 1e-6) exitNativePcmForTransform();
  }, [exitNativePcmForTransform]);
  const setPitchPreserving = useCallback(async (enabled: boolean) => {
    if (enabled === pitchPreserving.current) return;
    const elements = Object.values(media.current).filter((element): element is HTMLAudioElement => element !== null);
    if (enabled) {
      if (!supportsSessionPitchModes()) {
        throw new Error("Pitch lock requires native media pitch control and AudioWorklet support.");
      }
      const changed: HTMLAudioElement[] = [];
      try {
        for (const element of elements) {
          applyMediaPlaybackRate(element, playbackRate.current, true);
          changed.push(element);
        }
        await liveLayers.current?.setPitchPreserving(true);
      } catch (error) {
        for (const element of changed) applyMediaPlaybackRate(element, playbackRate.current, false);
        throw error;
      }
      pitchPreserving.current = true;
      return;
    }
    await liveLayers.current?.setPitchPreserving(false);
    pitchPreserving.current = false;
    for (const element of elements) {
      applyMediaPlaybackRate(element, playbackRate.current, false);
    }
  }, []);
  const setKeyShiftSemitones = useCallback(async (value: number) => {
    if (!Number.isInteger(value) || value < -11 || value > 11) {
      throw new Error("Live key shift must be an integer from -11 to +11 semitones.");
    }
    const request = ++keyShiftRequest.current;
    const audioContext = context.current;
    if (!audioContext) {
      keyShiftSemitones.current = value;
      return;
    }
    const graphsToUpdate = Object.values(graphs.current);
    if (value === 0) {
      keyShiftSemitones.current = 0;
      const now = audioContext.currentTime;
      for (const graph of graphsToUpdate) {
        graph.keyShiftDry.gain.cancelScheduledValues(now);
        graph.keyShiftWet.gain.cancelScheduledValues(now);
        graph.keyShiftDry.gain.setValueAtTime(graph.keyShiftDry.gain.value, now);
        graph.keyShiftWet.gain.setValueAtTime(graph.keyShiftWet.gain.value, now);
        graph.keyShiftDry.gain.linearRampToValueAtTime(1, now + 0.04);
        graph.keyShiftWet.gain.linearRampToValueAtTime(0, now + 0.04);
      }
      window.setTimeout(() => {
        if (
          keyShiftRequest.current !== request
          || keyShiftSemitones.current !== 0
          || context.current !== audioContext
        ) return;
        for (const graph of graphsToUpdate) {
          if (!graph.keyShiftNode || !Object.values(graphs.current).includes(graph)) continue;
          detachOriginalPitchProcessor({ source: graph.nativeBus, dry: graph.keyShiftDry, wet: graph.keyShiftWet, originalInput: graph.inputGain, mixGain: graph.gain }, graph.keyShiftNode);
          graph.keyShiftNode.port.postMessage({ type: "dispose" });
          graph.keyShiftNode.port.close();
          graph.keyShiftNode.disconnect();
          graph.keyShiftNode = null;
        }
      }, 80);
      return;
    }

    if (!audioContext.audioWorklet || typeof AudioWorkletNode === "undefined" || !liveStemWorkletUrl) {
      throw new Error("Live key matching needs AudioWorklet support in a secure browser context.");
    }
    await ensureLiveStemWorklet(audioContext, liveStemWorkletUrl);
    if (keyShiftRequest.current !== request || context.current !== audioContext) return;

    const pendingNodes: Array<{ graph: AudioGraph; node: AudioWorkletNode }> = [];
    try {
      for (const graph of graphsToUpdate) {
        if (graph.keyShiftNode) continue;
        const node = new AudioWorkletNode(audioContext, "waveyard-key-shift", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 2,
          channelCountMode: "explicit",
          outputChannelCount: [2],
        });
        try {
          await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => finish(new Error("Live key matching did not start in time.")), 5_000);
            const finish = (error?: Error) => {
              window.clearTimeout(timeout);
              node.port.onmessage = null;
              if (error) reject(error);
              else resolve();
            };
            node.port.onmessage = (event: MessageEvent<{ type?: string; message?: string }>) => {
              if (event.data.type === "key-ready") finish();
              else if (event.data.type === "error") finish(new Error(event.data.message ?? "Live key matching failed."));
            };
          });
          pendingNodes.push({ graph, node });
        } catch (error) {
          node.port.postMessage({ type: "dispose" });
          node.port.close();
          node.disconnect();
          throw error;
        }
      }
    } catch (error) {
      for (const { node } of pendingNodes) {
        node.port.postMessage({ type: "dispose" });
        node.port.close();
        node.disconnect();
      }
      throw error;
    }
    if (keyShiftRequest.current !== request || context.current !== audioContext) {
      for (const { node } of pendingNodes) {
        node.port.postMessage({ type: "dispose" });
        node.port.close();
        node.disconnect();
      }
      return;
    }

    for (const { graph, node } of pendingNodes) {
      attachOriginalPitchProcessor({ source: graph.nativeBus, dry: graph.keyShiftDry, wet: graph.keyShiftWet, originalInput: graph.inputGain, mixGain: graph.gain }, node);
      graph.keyShiftNode = node;
    }
    for (const graph of graphsToUpdate) {
      graph.keyShiftNode?.port.postMessage({ type: "key-shift", semitones: value });
    }
    keyShiftSemitones.current = value;
    const now = audioContext.currentTime;
    for (const graph of graphsToUpdate) {
      graph.keyShiftDry.gain.cancelScheduledValues(now);
      graph.keyShiftWet.gain.cancelScheduledValues(now);
      graph.keyShiftDry.gain.setValueAtTime(graph.keyShiftDry.gain.value, now);
      graph.keyShiftWet.gain.setValueAtTime(graph.keyShiftWet.gain.value, now);
      graph.keyShiftDry.gain.linearRampToValueAtTime(0, now + 0.04);
      graph.keyShiftWet.gain.linearRampToValueAtTime(1, now + 0.04);
    }
    exitNativePcmForTransform();
  }, [exitNativePcmForTransform]);
  const cancelPendingStem = useCallback((id: string) => liveLayers.current!.cancelPending(id), []);
  const prepareChannels = useCallback((channelIds: string[]) => {
    for (const id of channelIds) {
      if (!ensureGraph(id)) throw new Error("A stem audio channel could not be prepared.");
    }
  }, [ensureGraph]);
  const playChannels = useCallback(async (channelIds: string[], at: number) => {
    prepareChannels(channelIds);
    await Promise.all(channelIds.map(async (id) => {
      const element = media.current[id];
      if (!element) throw new Error("A prepared stem audio element is no longer available.");
      applyMediaPlaybackRate(element, playbackRate.current, pitchPreserving.current);
      element.currentTime = Math.max(0, Math.min(at, Number.isFinite(element.duration) ? element.duration - 0.01 : at));
      await element.play();
    }));
  }, [prepareChannels]);

  const register = useCallback(
    (id: string, element: HTMLAudioElement | null) => {
      const graph = graphs.current[id];
      if(element&&recoveredLanes.current.has(id)&&recoveredLanes.current.get(id)?.element!==element)stopRecoveredLanes();
      if (element && graph && graph.source.mediaElement !== element) {
        if (nativePcm.current?.ids.includes(id)) {
          stopNativePcm(true);
          liveLayers.current?.pause();
          setPlaying(false);
          setStarting(false);
          wantsPlayback.current = false;
          playRequest.current++;
        }
        // Returning to a track creates new media elements. A source node
        // belongs to its original element, not merely to its asset id.
        liveLayers.current?.remove(id);
        detachCorrectionGraph(id, graph);
        disconnectGraph(graph);
        delete graphs.current[id];
      }
      media.current[id] = element;
      if (element) applyMediaPlaybackRate(element, playbackRate.current, pitchPreserving.current);
    },
    [detachCorrectionGraph, stopNativePcm,stopRecoveredLanes],
  );
  const seek = useCallback(
    (seconds: number) => {
      if (!Number.isFinite(seconds)) return;
      cancelNativeStartOrigin();
      laneRecoveryGeneration.current+=1;
      const hadRecovered=recoveredLanes.current.size>0;
      const sampleRecovery=nativePcm.current?.ordinaryRecovery===true;
      if(hadRecovered)stopRecoveredLanes();
      const next = Math.min(
        duration || Number.MAX_SAFE_INTEGER,
        Math.max(0, seconds),
      );
      if (wantsPlayback.current && (hadRecovered||nativePcm.current || nativeSeekRestart.current !== null)) {
        if (nativeSeekRestart.current !== null) clearTimeout(nativeSeekRestart.current);
        stopNativePcm(false);
        liveLayers.current?.pause();
        const request = ++playRequest.current;
        positionRef.current = next; setPosition(next);
        for (const id of ids) { const element = media.current[id]; if (element&&!sampleRecovery) element.currentTime = next; }
        setPlaying(false); setStarting(true);
        nativeSeekRestart.current = setTimeout(() => {
          nativeSeekRestart.current = null;
          if (request === playRequest.current && wantsPlayback.current) void replayCurrent.current();
        }, 35);
        return;
      }
      positionRef.current = next;
      for (const id of ids) {
        const element = media.current[id];
        if (element && !poisonedOrdinaryBanks.current.has(JSON.stringify([...currentPlaybackIds.current].sort())) && !(admittedOrdinaryBanks.current.has(JSON.stringify([...currentPlaybackIds.current].sort()))&&Math.abs(playbackRate.current-1)<=1e-6&&keyShiftSemitones.current===0) && Math.abs(element.currentTime - next) > 0.015)
          element.currentTime = next;
      }
      setPosition(next);
      liveLayers.current?.sync(ids);
    },
    [duration, ids, stopNativePcm,stopRecoveredLanes,cancelNativeStartOrigin],
  );

  const currentPosition = useCallback(() => {
    // All decoders may retain a quantized/stale clock after pause,
    // particularly a retired decoder at EOF. The accepted frozen playhead
    // is authoritative until a new Play or explicit Seek.
    if(!wantsPlayback.current)return positionRef.current;
    const pcm = nativePcm.current?.clock;
    if (pcm) return pcm.active ? pcm.positionSeconds() : positionRef.current;
    const authority=observeNativeBankClock(performance.now());
    const recovered=[...recoveredLanes.current.values()].find(lane=>lane.clock.active)?.clock;
    const current = recovered?.positionSeconds()??(authority.strict?authority.cue:authority.anchor?.currentTime??(recoveredLanes.current.size?authority.cue:media.current[playbackIds[0]]?.currentTime));
    if (typeof current === "number" && Number.isFinite(current)) {
      positionRef.current = current;
      return current;
    }
    return positionRef.current;
  }, [playbackIds,observeNativeBankClock]);

  const contextTimeAtPosition = useCallback((targetPosition: number) => {
    const ctx = context.current;
    const pcm = nativePcm.current?.clock;
    if (pcm) return pcm.contextTimeAtPosition(targetPosition);
    const anchor=observeNativeBankClock(performance.now()).anchor;
    const recovered=[...recoveredLanes.current.values()].find(lane=>lane.clock.active)?.clock;
    if(recovered)return recovered.contextTimeAtPosition(targetPosition);
    if (
      !ctx
      || ctx.state !== "running"
      || !anchor
      || !Number.isFinite(targetPosition)
      || targetPosition < anchor.currentTime
    ) return null;
    const rate = Number.isFinite(anchor.playbackRate) && anchor.playbackRate > 0
      ? anchor.playbackRate
      : 1;
    return ctx.currentTime + (targetPosition - anchor.currentTime) / rate;
  }, [observeNativeBankClock]);

  /** Apply insert chains (live): rebuilds the subgraph of every playing graph. */
  const applyInserts = useCallback(
    (chains: Record<string, InsertChain>, master: InsertChain) => {
      insertChains.current = chains;
      masterChain.current = master;
      for (const [id, graph] of Object.entries(graphs.current)) {
        const chain = chains[id];
        const previous = graph.inserts;
        const next = chain !== undefined && chain.length > 0
          ? buildChainSubgraph(context.current!, chain)
          : null;
        if (previous === null && next === null) continue;
        const previousInput = previous?.input ?? graph.mono;
        const nextInput = next?.input ?? graph.mono;
        // Pitch is now local to the original source. Both original and donor
        // still share the same fader, pan, inserts, mono monitor and analyser.
        graph.tail.disconnect(previousInput);
        try {
          graph.tail.connect(nextInput);
          next?.output.connect(graph.mono);
        } catch (error) {
          try { graph.tail.disconnect(nextInput); } catch {}
          try { next?.input.disconnect(); next?.output.disconnect(); } catch {}
          graph.tail.connect(previousInput);
          throw error;
        }
        if (previous !== null) {
          try { previous.input.disconnect(); previous.output.disconnect(); } catch {}
        }
        graph.inserts = next;
      }
      // Master chain sits between masterGain and its analyser/splitter/destination.
      if (context.current && masterGain.current && masterAnalyser.current) {
        try { masterGain.current.disconnect(); } catch {}
        if (masterInsertsSubgraph.current) {
          try { masterInsertsSubgraph.current.input.disconnect(); } catch {}
          try { masterInsertsSubgraph.current.output.disconnect(); } catch {}
          masterInsertsSubgraph.current = null;
        }
        let head: AudioNode = masterGain.current;
        if (master.length > 0) {
          const sub = buildChainSubgraph(context.current, master);
          head.connect(sub.input);
          head = sub.output;
          masterInsertsSubgraph.current = sub;
        } else {
          masterInsertsSubgraph.current = null;
        }
        head.connect(masterAnalyser.current);
        head.connect(sessionOutput.current?.input ?? context.current.destination);
        // The L/R splitter taps re-attach after the chain so correlation
        // reflects the processed master.
        const splitter = context.current.createChannelSplitter(2);
        head.connect(splitter);
        splitter.connect(masterLeft.current!, 0);
        splitter.connect(masterRight.current!, 1);
      }
    },
    [],
  );

  // Recording mixer intent is safe before a user gesture. We intentionally do
  // not construct an AudioContext here; play() creates graphs lazily.
  const applyMix = useCallback(
    (values: Record<string, MixerValues>) => {
      const { controls, anySolo } = resolveActiveMixerState(ids, values);
      mixValues.current = controls;
      for (const id of ids) {
        const graph = graphs.current[id];
        const control = controls[id];
        if (!graph) continue;
        // Phase inversion is a real polarity flip (negative gain), not a flag.
        const magnitude = isEffectivelyMuted(control, anySolo) ? 0 : control.volume;
        graph.gain.gain.value = control.phaseInvert ? -magnitude : magnitude;
        if (graph.pan) graph.pan.pan.value = control.pan;
        // Mono monitoring: explicit 1-channel downmix (speakers interpretation
        // sums L+R correctly), then the analyser output upmixes back to stereo.
        graph.mono.channelCount = control.monoMonitor ? 1 : 2;
      }
    },
    [ids],
  );

  useEffect(() => {
    if (masterGain.current) masterGain.current.gain.value = masterVolume;
  }, [masterVolume]);
  const stopClock = useCallback(() => {
    if (clockId.current) cancelAnimationFrame(clockId.current);
    clockId.current = null;
  }, []);
  const pause = useCallback(() => {
    cancelNativeStartOrigin();
    automaticFaultRecovery.current=null;
    if (nativeSeekRestart.current !== null) clearTimeout(nativeSeekRestart.current);
    nativeSeekRestart.current = null;
    const recovered=recoveredLanes.current.size>0;
    const authority=wantsPlayback.current?observeNativeBankClock(performance.now()):null;
    const pcm=nativePcm.current?.clock;
    const explicit=forcedPauseCue.current;forcedPauseCue.current=null;
    const stoppedAt=explicit??(pcm?.active?pcm.positionSeconds():[...recoveredLanes.current.values()].find(lane=>lane.clock.active)?.clock.positionSeconds()
      ??(authority?.strict?authority.cue:authority?.anchor?.currentTime??positionRef.current));
    playRequest.current += 1;
    wantsPlayback.current = false;
    stopNativePcm(true);
    setNativePcmStatus("idle");
    setStarting(false);
    for (const element of Object.values(media.current)) element?.pause();
    stopRecoveredLanes();
    // Commit the exact position synchronously for save and later Resume,
    // not the display's half-second slider or the last animation frame.
    positionRef.current=stoppedAt;setPosition(stoppedAt);
    if(recovered&&masterGain.current)masterGain.current.gain.value=0;
    liveLayers.current?.pause();
    stopClock();
    setPlaying(false);
  }, [stopClock, stopNativePcm,stopRecoveredLanes,observeNativeBankClock,cancelNativeStartOrigin]);

  useEffect(() => {
    const previous = previousIds.current;
    const replacedDeck =
      previous.length > 0 && !previous.some((id) => ids.includes(id));
    previousIds.current = ids;
    const activePcm = nativePcm.current;
    if (activePcm && (activePcm.ids.some(id => !ids.includes(id)) || activePcm.ids.some(id => !playbackIds.includes(id)))) {
      stopNativePcm(false);
      setNativePcmStatus("fallback");
      setNativePcmNotice("Source correction awaits a shared-clock restart after the bank handoff.");
    }
    if([...recoveredLanes.current.values()].some(lane=>lane.bank!==playbackIds))stopRecoveredLanes();
    if (replacedDeck) {
      pause();
      positionRef.current = 0;
      setPosition(0);
    }
    for (const [id, graph] of Object.entries(graphs.current)) {
      if (ids.includes(id)) continue;
      liveLayers.current?.remove(id);
      detachCorrectionGraph(id, graph);
      disconnectGraph(graph);
      delete graphs.current[id];
      delete media.current[id];
    }
  }, [ids, playbackIds, pause, detachCorrectionGraph, stopNativePcm,stopRecoveredLanes]);
  const stop = useCallback(() => {
    pause();
    seek(0);
  }, [pause, seek]);

  /**
   * Resolve the state of a play() that lost the race to a newer request.
   *
   * Two outcomes, and picking the wrong one is what left WebKit stuck:
   *   - playback was cancelled (pause() ran): the elements are paused and the
   *     caller's own pause() has already cleared `starting`.
   *   - playback was superseded but still wanted (another play()/recover()
   *     superseded this one): audio is starting, so the control must stop
   *     saying "starting" and reflect that it is playing. Returning silently
   *     left `starting === true` forever, because only a later complete play()
   *     or pause() clears it.
   */
  const settleSupersededRequest = useCallback((elements: HTMLAudioElement[]) => {
    if (!wantsPlayback.current) {
      elements.forEach((element) => element.pause());
      return;
    }
    setStarting(false);
    setPlaying(elements.some((element) => !element.paused));
  }, []);

  // Both an impossible absolute startup origin and unresolved relative
  // native clocks use the same fail-closed, source-bound recovery path.
  const stopUntrustedOrdinaryBank=useCallback((cue:number,expectedRequest:number,expectedEpoch:number,bankIds:readonly string[],originFault=false)=>{
    if(!wantsPlayback.current||expectedRequest!==playRequest.current||expectedEpoch!==laneRecoveryGeneration.current||bankIds!==currentPlaybackIds.current)return;
      // The existing authority guard, not an extra looser threshold, has
      // declared this native bank untrustworthy. Preserve its exact accepted
      // cue and stop every decoder. A complete verified local original may
      // retry once on a shared sample clock without changing default-native
      // preference, guessing a decoder offset, or reopening a partial bank.
      const bank=exactOrdinaryRecoveryBank(ordinaryBanksRef.current,bankIds);
      const key=bank?.localRangeAvailable===true?ordinaryRecoveryBankKey(bank):null;
      const automatic=key!==null&&ordinaryFaultRecoveryAllowed.current&&wantsPlayback.current
        &&!recoveryInFlight.current&&!nativePcm.current&&!recoveredLanes.current.size
        &&context.current?.state==="running"
        &&document.visibilityState==="visible"&&Math.abs(playbackRate.current-1)<=1e-6&&keyShiftSemitones.current===0
        &&Number.isFinite(cue)&&cue>=0&&cue<duration-.5&&!attemptedOrdinaryFaultRecoveries.current.has(key);
      rememberPoisonedOrdinaryBank(bankIds);
      for(const id of bankIds){const element=media.current[id];if(element)poisonedMedia.current.add(element);}
      forcedPauseCue.current=cue;
      positionRef.current=cue;
      setError(originFault?"The stem clocks no longer agree with the requested opening. Playback stopped at the requested source position. Activate Play stems to retry.":"The stem clocks no longer agree. Playback stopped at the last verified position. Activate Play stems to retry.");
      pause();
      if(automatic){
        attemptedOrdinaryFaultRecoveries.current.add(key);
        automaticFaultRecovery.current=key;
        recoveryInFlight.current=true;
        setNativePcmStatus("preparing");
        setNativePcmNotice("Native stem clocks disagreed. Preparing verified local source recovery at the last accepted cue.");
        void replayCurrent.current().finally(()=>{
          if(automaticFaultRecovery.current===key)automaticFaultRecovery.current=null;
          recoveryInFlight.current=false;
        });
      }
  },[duration,pause,rememberPoisonedOrdinaryBank]);

  const play = useCallback(async () => {
    cancelNativeStartOrigin();
    if (nativeSeekRestart.current !== null) clearTimeout(nativeSeekRestart.current);
    nativeSeekRestart.current = null;
    if (nativePcm.current) { stopNativePcm(true); liveLayers.current?.pause(); }
    stopRecoveredLanes();
    const request = ++playRequest.current;
    wantsPlayback.current = true;
    setStarting(true);
    try {
      setError(null);
      if (playbackIds.length === 0) {
        throw new Error("No audio is ready. Import audio or wait for processing to finish.");
      }
      const bankKey=JSON.stringify([...playbackIds].sort());
      const poisoned=poisonedOrdinaryBanks.current.has(bankKey)||playbackIds.some(id=>{const e=media.current[id];return !!e&&poisonedMedia.current.has(e);});
      const correction=exactNativePcmBank(playbackIds);
      const ordinaryPoisonRequired=poisoned&&!correction&&(playbackIds.length===4||playbackIds.length===6);
      if(ordinaryPoisonRequired)rememberPoisonedOrdinaryBank(playbackIds);
      const currentRecovery=!correction?exactOrdinaryRecoveryBank(ordinaryBanksRef.current,playbackIds):null;
      const unity=Math.abs(playbackRate.current-1)<=1e-6&&keyShiftSemitones.current===0;
      const admitted=admittedOrdinaryBanks.current.get(bankKey);
      const initialExactRequired=!ordinaryPoisonRequired&&!correction&&ordinaryInitialPreference.current&&unity&&(!!admitted||currentRecovery?.localRangeAvailable===true);
      if(initialExactRequired&&!admitted&&currentRecovery)admittedOrdinaryBanks.current.set(bankKey,structuredClone(currentRecovery));
      const ordinaryRequired=ordinaryPoisonRequired||initialExactRequired;
      const pinned=ordinaryPoisonRequired?poisonedOrdinaryBanks.current.get(bankKey):initialExactRequired?admittedOrdinaryBanks.current.get(bankKey):null;
      const ordinaryRecovery=pinned&&currentRecovery&&(!initialExactRequired||currentRecovery.localRangeAvailable===true)
        &&ordinaryRecoveryBankKey(pinned)===ordinaryRecoveryBankKey(currentRecovery)?pinned:null;
      const faultRetry=automaticFaultRecovery.current!==null&&ordinaryPoisonRequired&&ordinaryRecovery?.localRangeAvailable===true
        &&automaticFaultRecovery.current===ordinaryRecoveryBankKey(ordinaryRecovery);
      // A pending automatic retry must not become an unqualified native or
      // transformed start if selection/source identity changes during setup.
      if(automaticFaultRecovery.current!==null&&(!faultRetry||!ordinaryFaultRecoveryAllowed.current||!unity))
        throw Error("Verified local stem recovery is no longer available. Activate Play stems to retry.");
      const elements = playbackIds.map((id) => {
        const element = media.current[id];
        if (!element) throw new Error(`Stem ${id} is not loaded. Reopen this track and retry.`);
        // The eligible exact-current bank leaves its HTML anchor without a
        // source. Only an intentional native route should attach original
        // media bytes, otherwise the decoder competes with exact range reads.
        if(!ordinaryRequired&&currentRecovery?.localRangeAvailable===true&&!element.getAttribute("src")){element.preload="auto";element.src="/api/assets/"+encodeURIComponent(id);}
        if (element.error&&!ordinaryRequired) throw new Error(`Stem ${id} could not be loaded. Check its source file and retry.`);
        applyMediaPlaybackRate(element, playbackRate.current, pitchPreserving.current);
        return element;
      });
      for (const id of playbackIds) ensureGraph(id);
      if (masterGain.current) masterGain.current.gain.value = masterVolumeRef.current;
      applyMix(mixValues.current);
      // Saved insert intent may have been restored before any audio graph
      // existed. Build it now, inside the first user-initiated play action.
      applyInserts(insertChains.current, masterChain.current);
      if (context.current && context.current.state !== "running") {
        // Never await this unbounded. A browser with no usable audio output
        // leaves a suspended AudioContext's resume() promise pending forever:
        // it does not resolve and does not reject. Awaiting that parked Play
        // permanently -- no playback, no error, and the Playing control simply
        // never engaged, which is indistinguishable from a dead button.
        // Confirmed in the Firefox CI leg: resume() on the app's own context and
        // on a brand-new AudioContext both stayed pending past 3 s while
        // AudioWorklet module loading on that same context completed in 35 ms.
        const resuming = context.current;
        await resumeWithin(resuming, RESUME_TIMEOUT_MS);
        // Typed as a string on purpose: TypeScript narrowed the ref to
        // non-"running" above and cannot know resume() changes it.
        const stateAfterResume: string = resuming.state;
        if (stateAfterResume !== "running")
          throw new Error(
            "Audio playback was interrupted. Activate Play stems to resume. "
            + "If this persists, check that this device has a working audio output.",
          );
      }
      if (keyShiftSemitones.current !== 0) {
        await setKeyShiftSemitones(keyShiftSemitones.current);
      }
      // Resume inside the user's activation before waiting on module I/O
      // (important on mobile). There is no destination bypass while loading.
      await sessionOutput.current?.ready;
      // A superseded request must never leave the control stuck in "starting".
      // WebKit fires this path: `play()` is awaited while another call (the
      // playback-control handler) bumps `playRequest`, and the early return
      // below then returns without clearing `starting`, so the button stays
      // aria-busy "Cancel playback start" indefinitely with every stem audibly
      // playing. `pause()` clears it, but nothing here called pause.
      if (request !== playRequest.current) {
        settleSupersededRequest(elements);
        return;
      }
      if (playbackIds.some((id) => !currentPlaybackIds.current.includes(id))) {
        settleSupersededRequest(elements);
        return;
      }
      // An isolated PCM repair never disturbs retained playing peers. On an
      // explicit subsequent restart, however, WebKit can retain a stale
      // decoder clock in *other* paused lanes. A real hosted replay resumed
      // with one lane at EOF and another 464ms adrift. Reopen the entire
      // already-paused bank as one bounded transaction, then seek all lanes
      // to the last accepted playhead after they are ready. This is not an
      // in-flight correction and must not change any accepted source IDs.
      if(ordinaryRequired){
        stopClock();setPlaying(false);
        for(const element of elements){element.pause();if(ordinaryPoisonRequired)poisonedMedia.current.add(element);}
        if(!ordinaryRecovery||Math.abs(playbackRate.current-1)>1e-6||keyShiftSemitones.current!==0||!context.current){
          forcedPauseCue.current=positionRef.current;
          throw Error(ordinaryPoisonRequired?"The retained stem bank cannot safely recover at this rate/key or with unverified source bytes. Restore original tempo/key and retry.":"The exact original stem bank is unavailable or changed. Activate Play stems to retry.");
        }
      }else if(poisoned){
        stopClock();setPlaying(false);
        const marker="native-reopen:"+request;
        for(const element of elements){
          element.pause();element.preload="auto";
          element.dataset.waveyardRecovery=marker;
          // If the transaction is superseded or fails, retry the entire
          // unresolved bank rather than accidentally trusting half of it.
          poisonedMedia.current.add(element);
        }
        try{
          for(const element of elements)element.load();
          const outcome=await awaitPausedBankReopen(elements,()=>request===playRequest.current);
          if(outcome==="cancelled"||request!==playRequest.current){settleSupersededRequest(elements);return;}
          if(outcome!=="ready")throw new Error("The paused stem bank could not reopen its decoders.");
        }finally{
          for(const element of elements)if(element.dataset.waveyardRecovery===marker)delete element.dataset.waveyardRecovery;
        }
      }
      // Keep the lead paused during donor preparation. Seek and preroll
      // afterwards so buffered media do not go idle during a long decode.
      const paused = elements.every((element) => element.paused);
      if (paused) {
        await playReadiness.wait(LIVE_STEM_SWITCH_TIMEOUT_MS);
        if (request !== playRequest.current || playbackIds.some((id) => !currentPlaybackIds.current.includes(id))) {
          settleSupersededRequest(elements);
          return;
        }
      }
      const start = duration > 0 && positionRef.current >= duration - 0.01 ? 0 : positionRef.current;
      positionRef.current = start;
      setPosition(start);
      if ((ordinaryRecovery||exactNativePcmBank(playbackIds)) && Math.abs(playbackRate.current - 1) <= 1e-6 && keyShiftSemitones.current === 0 && context.current) {
        setNativePcmStatus("preparing"); setNativePcmNotice(faultRetry?"Native stem clocks disagreed. Preparing verified local source recovery at the last accepted cue.":null);
        for (const element of elements) { element.pause(); if(!ordinaryRecovery)element.currentTime = start; }
        await liveLayers.current?.preparePausedStart(playbackIds);
        if (request !== playRequest.current) return;
        const faultBankStillCurrent=()=>{const b=exactOrdinaryRecoveryBank(ordinaryBanksRef.current,playbackIds);return !faultRetry||(ordinaryFaultRecoveryAllowed.current&&Math.abs(playbackRate.current-1)<=1e-6&&keyShiftSemitones.current===0&&b?.localRangeAvailable===true&&ordinaryRecoveryBankKey(b)===automaticFaultRecovery.current);};
        if(!faultBankStillCurrent())throw Error("Verified local stem recovery is no longer available. Activate Play stems to retry.");
        const audio = context.current;
        const settlePcm = (error: unknown | null, frame: number) => {
          if (nativePcm.current?.clock !== clock) return;
          const seconds = frame / 44100;
          stopNativePcm(false);
          positionRef.current = seconds; setPosition(seconds);
          for (const element of elements) if(!ordinaryRecovery)element.currentTime = seconds;
          if(ordinaryRecovery)forcedPauseCue.current=seconds;
          if (error) setError(error instanceof Error ? error.message : "Native PCM playback stalled. Retry from the last complete window.");
          else setNativePcmEndCount(count => count + 1);
          pause();
        };
        const clock = new NativePcmBankClock(audio, (error, frame) => settlePcm(error, frame), () => settlePcm(null, clock.currentFrame()));
        nativePcm.current = { clock, ids: [...playbackIds],...(ordinaryRecovery?{ordinaryRecovery:true as const}:{}) };
        const lanes = playbackIds.map(id => {
          const graph = graphs.current[id]!;
          graph.mediaGate.gain.value = 0;
          return { id, url: "/api/assets/" + encodeURIComponent(id), input: graph.nativeBus };
        });
        try {
          await clock.start(lanes, start,ordinaryRecovery??undefined);
          if (request !== playRequest.current || nativePcm.current?.clock !== clock) { clock.stop(); return; }
          if(!faultBankStillCurrent())throw Error("Verified local stem recovery is no longer available. Activate Play stems to retry.");
          liveLayers.current?.sync(playbackIds);
          if(!ordinaryRecovery)for(const element of elements)poisonedMedia.current.delete(element);
          setNativePcmStatus("shared");
          if(faultRetry)setNativePcmNotice("Recovered from native stem clock disagreement using verified local samples. Original clock preference unchanged.");
          setStarting(false); setPlaying(true);
          return;
        } catch (cause) {
          if (request !== playRequest.current || nativePcm.current?.clock !== clock) return;
          stopNativePcm(false);
          if(ordinaryRecovery){forcedPauseCue.current=start;throw Error((ordinaryPoisonRequired?"Exact original stem recovery failed. Activate Play stems to retry. ":"Exact original stem clock could not be prepared. Activate Play stems to retry. ")+(cause instanceof Error?cause.message:""));}
          setNativePcmStatus("fallback");
          setNativePcmNotice(cause instanceof Error ? "Source correction disabled: " + cause.message : "Source correction disabled: shared PCM clock unavailable.");
        }
      } else if (exactNativePcmBank(playbackIds)) {
        setNativePcmStatus("fallback"); setNativePcmNotice("Source correction needs a native-speed, unpitched shared clock.");
      } else if (preferNativePcmRef.current && playbackIds.some(id => bankDescriptorsRef.current.has(id))) {
        setNativePcmStatus("fallback"); setNativePcmNotice("Source correction disabled: the complete PCM bank is unverified.");
      } else { setNativePcmStatus("idle"); setNativePcmNotice(null); }
      for (const element of elements) {
        if (sessionOutput.current && elements.length > 1 && element.paused) element.preload = "auto";
        seekMediaForStart(element,start);
      }
      if (sessionOutput.current && elements.length > 1) {
        await awaitStemPreroll(elements);
        // A new choice during the seek owns this start, too.
        if (paused && playReadiness.hasSelection && request === playRequest.current) {
          await playReadiness.wait(LIVE_STEM_SWITCH_TIMEOUT_MS);
          if (request === playRequest.current) await liveLayers.current?.preparePausedStart(playbackIds);
        }
        if (request !== playRequest.current || playbackIds.some((id) => !currentPlaybackIds.current.includes(id))) {
          settleSupersededRequest(elements);
          return;
        }
      }
      if(poisoned&&elements.some(element=>element.error||element.ended||element.seeking
        ||element.readyState<2||Math.abs(element.currentTime-start)>.075)){
        throw new Error("The reopened stem bank could not verify its saved start position. Activate Play stems to retry.");
      }
      // Start every stem through a bounded helper. WebKit is allowed to leave
      // element.play() pending forever even though the media started: the
      // promise never settles, never rejects, and the audio is already
      // audible, which parked the control in "starting" with no error. The
      // bound decides from observable media state instead (see
      // media-play-start.ts). Elements are also started independently so one
      // wedged stem cannot hold up the others.
      bankClockAuthority.current=null;
      // Relative agreement cannot establish an absolute opening. A native
      // decoder bank can unanimously jump ahead of the requested cue before
      // its play promises settle. Observe the actual dispatch's elapsed
      // upper bound; never infer PCM from DOM consensus or guess an offset.
      const startupContext=context.current;
      const startupEpoch=laneRecoveryGeneration.current;
      const watchNativeOrigin=paused&&!!sessionOutput.current&&startupContext?.state==="running"
        &&document.visibilityState==="visible"&&Math.abs(playbackRate.current-1)<=1e-6&&keyShiftSemitones.current===0
        &&(playbackIds.length===4||playbackIds.length===6)&&playbackIds.every(id=>graphs.current[id]?.correctionNativeIds===null);
      const originGuard=watchNativeOrigin&&startupContext
        ?new NativeStartOriginGuard(start,performance.now(),startupContext.currentTime,playbackIds.length):null;
      const starts = elements.map((element) => startMediaWithin(element));
      let failedNativeOrigin=false;
      if(originGuard&&startupContext){
        let ownTimer:ReturnType<typeof setInterval>|null=null;
        const stopOwn=()=>{
          if(ownTimer!==null)clearInterval(ownTimer);
          if(nativeStartOriginTimer.current===ownTimer)nativeStartOriginTimer.current=null;
        };
        const inspectOrigin=()=>{
          const status=originGuard.observe({
            current:request===playRequest.current&&startupEpoch===laneRecoveryGeneration.current
              &&playbackIds===currentPlaybackIds.current&&wantsPlayback.current&&context.current===startupContext
              &&elements.every((e,i)=>media.current[playbackIds[i]!]===e)&&!nativePcm.current&&!recoveredLanes.current.size,
            visible:document.visibilityState==="visible",running:startupContext.state==="running",
            unity:Math.abs(playbackRate.current-1)<=1e-6&&keyShiftSemitones.current===0,
            nowMs:performance.now(),contextSeconds:startupContext.currentTime,lanes:elements,
          });
          if(status==="stop"){
            failedNativeOrigin=true;
            stopOwn();
            // No native opening was established at the requested source
            // coordinate. Retire the whole bank at that exact intended cue.
            stopUntrustedOrdinaryBank(start,request,startupEpoch,playbackIds,true);
          }else if(status==="done")stopOwn();
        };
        ownTimer=setInterval(inspectOrigin,12);
        nativeStartOriginTimer.current=ownTimer;
        inspectOrigin();
      }
      // Dispatch the prepared buffers with the primed lead. "playing" can
      // arrive after the opening attack. Still validate every outcome below.
      const startedTogether = !failedNativeOrigin&&paused && playReadiness.hasSelection && canStartPreparedLayers(elements);
      if (startedTogether) liveLayers.current?.sync(playbackIds);
      const results = await Promise.all(starts);
      // Automatic startup recovery already owns the new play request. The
      // retired native start must not reset its preparing/playing controls.
      if(failedNativeOrigin)return;
      if (request !== playRequest.current) {
        settleSupersededRequest(elements);
        return;
      }
      if (playbackIds.some((id) => !currentPlaybackIds.current.includes(id))) {
        settleSupersededRequest(elements);
        return;
      }
      const stalled = results.some((result) => result.status === "stalled");
      const blocked = results.find(
        (result): result is Extract<MediaStartOutcome, { status: "blocked" }> =>
          result.status === "blocked" &&
          typeof result.reason === "object" &&
          result.reason !== null &&
          "name" in result.reason &&
          result.reason.name === "NotAllowedError",
      );
      if (blocked) throw new Error("Audio playback was interrupted. Activate Play stems to resume.");
      if (results.some((result) => result.status === "blocked") || stalled) {
        throw new Error(
          stalled
            ? "One or more stems did not start playing. Check the audio files and retry."
            : "One or more stems could not play. Check the audio files and retry.",
        );
      }
      if (!startedTogether) liveLayers.current?.sync(playbackIds);
      if(poisoned)for(const element of elements)poisonedMedia.current.delete(element);
      setStarting(false);
      setPlaying(true);
    } catch (cause) {
      if (request !== playRequest.current) return;
      const blocked = typeof cause === "object" && cause !== null && "name" in cause && cause.name === "NotAllowedError";
      setError(
        blocked
          ? "Audio playback was interrupted. Activate Play stems to resume."
          : cause instanceof Error ? cause.message : "Audio playback failed. Activate Play stems to retry.",
      );
      pause();
    }
  }, [applyInserts, applyMix, ensureGraph, playbackIds, masterVolume, pause, duration, setKeyShiftSemitones, settleSupersededRequest, playReadiness, exactNativePcmBank, stopNativePcm,stopRecoveredLanes,stopClock,rememberPoisonedOrdinaryBank,cancelNativeStartOrigin,stopUntrustedOrdinaryBank]);
  replayCurrent.current = play;

  useEffect(() => {
    const recover = () => {
      if (document.visibilityState !== "visible") {
        wasBackgrounded.current = true;
        return;
      }
      const returnedFromBackground = wasBackgrounded.current;
      wasBackgrounded.current = false;
      if (!wantsPlayback.current || recoveryInFlight.current) return;
      const elements = currentPlaybackIds.current.map((id) => media.current[id]);
      const interrupted = context.current?.state !== "running";
      const needsRecovery =
        returnedFromBackground ||
        interrupted ||
        (!nativePcm.current?.clock.active && elements.some((element,index) => !recoveredLanes.current.has(currentPlaybackIds.current[index]!)&&(!element || element.paused)));
      if (!needsRecovery) return;
      const current = currentPosition();
      positionRef.current = current;
      setPosition(current);
      if (interrupted) {
        elements.forEach((element) => element?.pause());
        setPlaying(false);
      }
      recoveryInFlight.current = true;
      void play().finally(() => { recoveryInFlight.current = false; });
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
  }, [currentPosition, play]);

  useEffect(() => {
    if (!playing) return;
    let closed=false;
    const resetGuard=()=>{
      let state=runningRecoveryGuards.current;
      if(!state||state.request!==playRequest.current||state.generation!==laneRecoveryGeneration.current||state.bank!==playbackIds){
        state={request:playRequest.current,generation:laneRecoveryGeneration.current,bank:playbackIds,channel:new PausedChannelRecovery(),peer:new RecoveredPeerClockGuard(),drift:new RunningChannelDriftGuard(),lastAuthorityCue:null};
        runningRecoveryGuards.current=state;
      }
      return state;
    };
    const recoverNativeLane=(id:string,reason:"eof"|"drift")=>{
      if(closed||recoveredLanes.current.has(id)||!wantsPlayback.current||nativePcm.current?.clock.active||recoveryInFlight.current
        ||context.current?.state!=="running"||document.visibilityState!=="visible"||playbackIds!==currentPlaybackIds.current)return;
      const {channel:channelRecovery}=resetGuard();
      const element=media.current[id],graph=graphs.current[id];
      // Never open the deliberately disabled hidden source-correction
      // lane through a separate recovery route.
      if(!element||!graph||graph.correctionNativeIds!==null||graph.mediaGate.gain.value===0)return;
      const duration=element.duration;
      const peerIds=playbackIds.filter(peer=>graphs.current[peer]?.correctionNativeIds===null);
      const bank=peerIds.map(peer=>media.current[peer]);
      if(reason==="eof"?!selectPrematureEndRecoveryAnchor(element,bank):!selectRecoveryPeerAnchor(element,bank,duration))return;
      const authority=observeNativeBankClock(performance.now(),id);
      if(authority.strict&&(!authority.anchor||authority.anchor===element))return;
      const guard=channelRecovery,decision=guard.beginPrematureEnd(id);
      if(decision==="none")return;
      if(decision==="fail"){setError("A stem repeatedly stopped during playback. Activate Play stems to retry.");pause();return;}
      const request=playRequest.current,epoch=laneRecoveryGeneration.current;
      const isCurrent=()=>request===playRequest.current&&epoch===laneRecoveryGeneration.current&&media.current[id]===element
        &&wantsPlayback.current&&playbackIds===currentPlaybackIds.current&&!nativePcm.current?.clock.active;
      const peerTime=()=>{
        const q=observeNativeBankClock(performance.now(),id);
        const anchor=q.strict?q.anchor:selectRecoveryPeerAnchor(element,peerIds.map(peer=>media.current[peer]),duration);
        return anchor&&anchor!==element&&anchor.currentTime<Math.min(duration,anchor.duration)-.5?anchor.currentTime:undefined;
      };
      if(Math.abs(playbackRate.current-1)>1e-6){
        setError("A stem stopped at a non-native playback rate. Activate Play stems to retry.");pause();return;
      }
      if(recoveredLanes.current.size){setError("More than one stem stopped during playback. Activate Play stems to retry.");pause();return;}
      const oldGate=graph.mediaGate.gain.value;
      poisonedMedia.current.add(element);
      rememberPoisonedOrdinaryBank(playbackIds);
      graph.mediaGate.gain.value=0;
      // Stop only the divergent decoder; the peer clocks and faders remain
      // live. The exact source frames reopen on the shared context.
      if(reason==="drift")element.pause();
      element.dataset.waveyardRecovery="native-eof";
      const clock=new RecoveredPcmLaneClock(graph.nativeBus.context as AudioContext,graph.nativeBus,
        ()=>{if(isCurrent()){setError("A recovered stem could not keep its verified PCM clock. Activate Play stems to retry.");pause();}},
        ()=>{if(isCurrent())element.dispatchEvent(new Event("ended"));});
      const lane={clock,element,graph,gate:oldGate,bank:playbackIds};recoveredLanes.current.set(id,lane);
      void clock.start("/api/assets/"+encodeURIComponent(id),peerTime,duration,CHANNEL_RECOVERY_TIMEOUT_MS).then(origin=>{
        guard.settled(id);
        if(!isCurrent()||recoveredLanes.current.get(id)!==lane){clock.stop();return;}
        element.dataset.waveyardRecovery="pcm";
        element.dataset.waveyardRecoveryFrame=String(origin.frame);
        element.dataset.waveyardRecoveryRate=String(origin.rate);
        element.dataset.waveyardRecoveryContextStart=String(origin.at);
        liveLayers.current?.sync([id]);
      }).catch(cause=>{
        guard.settled(id);
        if(!isCurrent()||recoveredLanes.current.get(id)!==lane){clock.stop();return;}
        setError("A required stem could not rejoin the retained playing clock. "+(cause instanceof Error?cause.message+" ":"")+"Activate Play stems to retry.");pause();
      });
    };
    const stopUntrustedBank=(cue:number)=>{
      if(!closed)stopUntrustedOrdinaryBank(cue,playRequest.current,laneRecoveryGeneration.current,playbackIds);
    };
    const endedListeners=playbackIds.flatMap(id=>{
      const element=media.current[id];if(!element)return [];
      const listener=()=>recoverNativeLane(id,"eof");
      element.addEventListener("ended",listener);return [{element,listener}];
    });
    const tick = (now: number) => {
      // A handoff can replace the active channel set while the previous
      // animation frame is already queued. Do not validate removed elements
      // against that stale closure during the commit before effect cleanup.
      if (playbackIds !== currentPlaybackIds.current) return;
      const pcm = nativePcm.current?.clock;
      if (pcm?.active) {
        const current = pcm.positionSeconds(); positionRef.current = current;
        if (loop.enabled && loop.end > loop.start && current >= loop.end) { seek(loop.start); return; }
        liveLayers.current?.updateRecipientDrumRests();
        if (now - lastUiUpdate.current > 100) { lastUiUpdate.current = now; setPosition(current); }
        clockId.current = requestAnimationFrame(tick);
        return;
      }
      if (playbackIds.some((id) => !recoveredLanes.current.has(id)&&(!media.current[id] || media.current[id]?.error))) {
        setError("A required stem became unavailable during playback. Reopen the track and retry.");
        pause();
        return;
      }
      const recovering=recoveredLanes.current.size>0;
      const retained=playbackIds.filter(id=>!recoveredLanes.current.has(id)&&graphs.current[id]?.correctionNativeIds===null).map(id=>media.current[id]);
      const authority=observeNativeBankClock(performance.now());
      if(!recovering&&authority.status==="fail"){stopUntrustedBank(authority.cue);return;}
      const recoveredClock=[...recoveredLanes.current.values()].find(lane=>lane.clock.active)?.clock;
      const anchor=authority.anchor??(authority.strict||recovering?undefined:media.current[playbackIds[0]]);
      if (!anchor&&!recoveredClock&&!recovering&&!authority.strict) {
        pause();
        return;
      }
      let current = recoveredClock?.positionSeconds()??(authority.strict?authority.cue:anchor?.currentTime??positionRef.current);
      const {channel:channelRecovery,peer:peerClockGuard}=resetGuard();
      if(recoveredClock&&current<duration-.5&&peerClockGuard.observe(now,current,retained.map(e=>e&&!e.paused&&!e.ended&&!e.seeking?e.currentTime:undefined))==="fail"){
        setError("The retained stem clocks no longer agree with the recovered source. Activate Play stems to retry.");pause();return;
      }
      positionRef.current = current;
      if (loop.enabled && loop.end > loop.start && current >= loop.end) {
        seek(loop.start);
        current = loop.start;
        if (playbackIds.some((id) => media.current[id]?.paused)) void play();
      } else if (playbackIds.every((id) => recoveredLanes.current.get(id)?.clock.ended??media.current[id]?.ended)) {
        current=duration>0?duration:current;
        forcedPauseCue.current=current;
        positionRef.current = current;
        setPosition(current);
        pause();
        return;
      }
      for (const id of playbackIds) {
        if(recoveredLanes.current.has(id))continue;
        const element = media.current[id];
        if(element&&wantsPlayback.current&&!recoveryInFlight.current
          &&document.visibilityState==="visible"&&context.current?.state==="running"){
          const guard=channelRecovery;
          // An isolated browser EOF is not an ended bank. Only recover a
          // full-length ended lane when a corroborated peer clock is still
          // within its real playable duration; ordinary endings stay ended.
          if(element.ended){recoverNativeLane(id,"eof");continue;}
          if(guard.isPending(id)||authority.strict&&!anchor)continue;
          const decision=guard.observe(id,now,element);
          if(decision==="fail"){
            setError("A stem repeatedly stopped during playback. Activate Play stems to retry.");
            pause();return;
          }
          if(decision==="resume"){
            if(recoveredLanes.current.size){setError("Another retained stem stopped during isolated recovery. Activate Play stems to retry.");pause();return;}
            const request=playRequest.current;
            // Never repeatedly reset an outstanding seek; the paused
            // channel gets a single bounded resume, while healthy lanes
            // and their actual playback clocks remain untouched.
            const at=current;
            if(!element.seeking&&Math.abs(element.currentTime-at)>.075){bankClockAuthority.current?.guard.invalidate(element);element.currentTime=at;}
            void startMediaWithin(element,CHANNEL_RECOVERY_TIMEOUT_MS).then(outcome=>{
              guard.settled(id);
              if(request!==playRequest.current||media.current[id]!==element){
                // A late completion must never undo an explicit pause.
                if(!wantsPlayback.current)element.pause();
                return;
              }
              if(!wantsPlayback.current){element.pause();return;}
              if(outcome.status!=="started"||element.paused||element.ended||element.error){
                setError("A required stem stopped during playback. Activate Play stems to retry.");
                pause();return;
              }
              liveLayers.current?.sync([id]);
            });
          }
        }
      }
      liveLayers.current?.updateRecipientDrumRests();
      if (now - lastUiUpdate.current > 100) {
        lastUiUpdate.current = now;
        setPosition(current);
      }
      clockId.current = requestAnimationFrame(tick);
    };
    // Rendering cadence is not an audio clock. Under WebKit a busy frame
    // can be delayed for hundreds of milliseconds even while media and
    // ordinary timers advance. Observe native decoder agreement separately
    // from the visual playhead, with the same bounded recovery budget.
    const driftTimer=setInterval(()=>{
      if(closed||playbackIds!==currentPlaybackIds.current||!wantsPlayback.current||
        nativePcm.current?.clock.active||recoveredLanes.current.size||recoveryInFlight.current||
        document.visibilityState!=="visible"||context.current?.state!=="running")return;
      const ids=playbackIds.filter(id=>graphs.current[id]?.correctionNativeIds===null);
      const state=resetGuard(),{channel,drift}=state;
      const now=performance.now(),resyncedIds:string[]=[];
      const authority=observeNativeBankClock(now);
      const anchor=authority.strict?authority.anchor:selectRetainedPeerClock(ids.map(id=>media.current[id]));
      if(authority.status==="fail"){stopUntrustedBank(authority.cue);return;}
      // Observe discrepancy through decoder steps, but execute only when the
      // same shared bank witness has actually advanced since this timer last
      // saw it. A held majority must not mature an old correction.
      const canAct=!authority.strict||!!anchor&&state.lastAuthorityCue!==null&&authority.cue-state.lastAuthorityCue>=.015*Math.min(1,playbackRate.current);
      if(authority.strict&&anchor)state.lastAuthorityCue=authority.cue;
      for(const id of ids){
        const element=media.current[id];
        const delta=element&&anchor&&!channel.isPending(id)&&!element.paused&&!element.seeking&&!element.ended
          ?element.currentTime-anchor.currentTime:null;
        const action=drift.observe(id,now,delta,canAct);
        if(action==="recover"){
          if(Math.abs(playbackRate.current-1)<=1e-6){recoverNativeLane(id,"drift");return;}
          setError("A retained stem clock diverged at a non-native playback rate. Activate Play stems to retry.");pause();return;
        }
        if(action==="seek"&&element&&anchor){
          bankClockAuthority.current?.guard.invalidate(element);
          element.currentTime=anchor.currentTime;resyncedIds.push(id);
        }
      }
      if(resyncedIds.length)liveLayers.current?.sync(resyncedIds);
    },50);
    clockId.current = requestAnimationFrame(tick);
    return ()=>{closed=true;clearInterval(driftTimer);for(const {element,listener} of endedListeners)element.removeEventListener("ended",listener);stopClock();};
  }, [playbackIds, loop, pause, play, playing, seek, stopClock,duration,observeNativeBankClock,stopUntrustedOrdinaryBank]);

  useEffect(
    () => () => {
      transportClosed.current!.close();
      cancelNativeStartOrigin();
      if (nativeSeekRestart.current !== null) clearTimeout(nativeSeekRestart.current);
      nativeSeekRestart.current = null;
      stopNativePcm(false);stopRecoveredLanes();
      // Track changes replace ids/pause callbacks, but must NOT close this
      // physical deck's AudioContext. Close only when the deck unmounts.
      playRequest.current += 1;
      wantsPlayback.current = false;
      for (const element of Object.values(media.current)) element?.pause();
      liveLayers.current?.dispose();
      stopClock();
      if (contextStateHandler.current)
        context.current?.removeEventListener("statechange", contextStateHandler.current);
      for (const [id, graph] of Object.entries(graphs.current)) {
        detachCorrectionGraph(id, graph);
        disconnectGraph(graph);
      }
      masterGain.current?.disconnect();
      masterAnalyser.current?.disconnect();
      masterInsertsSubgraph.current?.output.disconnect();
      if (sessionOutput.current) sessionOutput.current.release();
      else context.current?.close().catch(() => undefined);
      sessionOutput.current = null;
      context.current = null;
      graphs.current = {};
    },
    [stopClock, detachCorrectionGraph, stopNativePcm,stopRecoveredLanes,cancelNativeStartOrigin],
  );
  /**
   * Frequency-domain tap for one stem (post gain/pan/inserts — the signal
   * you actually hear). Returns null before the graph exists. The caller
   * owns the returned array.
   */
  const readSpectrum = useCallback((id: string): Uint8Array | null => {
    const graph = graphs.current[id];
    if (!graph) return null;
    const bins = new Uint8Array(graph.analyser.frequencyBinCount);
    graph.analyser.getByteFrequencyData(bins);
    return bins;
  }, []);

  /** Frequency-domain tap of the master bus (the summed mix you hear). */
  const readMasterSpectrum = useCallback((): Uint8Array | null => {
    const analyser = masterAnalyser.current;
    if (!analyser) return null;
    const bins = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(bins);
    return bins;
  }, []);

  /** A recording tap of the master bus (post gain, pan, inserts, master
   *  chain — exactly what you hear). Creates the destination lazily; the
   *  same stream is reused for every recording. Null before the first play
   *  (no audio graph exists yet). */
  const masterTapStream = useCallback((): MediaStream | null => {
    if (sessionOutput.current) return sessionOutput.current.stream();
    const analyser = masterAnalyser.current;
    const ctx = context.current;
    if (!analyser || !ctx) return null;
    if (masterTap.current === null) {
      masterTap.current = ctx.createMediaStreamDestination();
      analyser.connect(masterTap.current);
    }
    return masterTap.current.stream;
  }, []);

  /** Time-domain tap for one stem (the actual oscillating wave, [-1, 1]).
   *  Returns null before the graph exists. The caller owns the array. */
  const readWaveform = useCallback((id: string): Float32Array | null => {
    const graph = graphs.current[id];
    if (!graph) return null;
    const samples = new Float32Array(graph.analyser.fftSize);
    graph.analyser.getFloatTimeDomainData(samples);
    return samples;
  }, []);

  /**
   * Real meter readings from the audio graph's AnalyserNode taps.
   * Returns zeros when the graph does not exist yet (before first play).
   */
  const readMeters = useCallback((): MeterSnapshot => {
    const scratch = new Float32Array(2048);
    const readChannel = (analyser: AnalyserNode | null | undefined): ChannelMeter => {
      if (!analyser) return { peak: 0, rms: 0, clipped: false };
      analyser.getFloatTimeDomainData(scratch);
      let peak = 0;
      let sum = 0;
      for (let i = 0; i < scratch.length; i += 1) {
        const magnitude = Math.abs(scratch[i]);
        if (magnitude > peak) peak = magnitude;
        sum += scratch[i] * scratch[i];
      }
      return { peak, rms: Math.sqrt(sum / scratch.length), clipped: peak >= CLIP_LEVEL };
    };
    const channels: Record<string, ChannelMeter> = {};
    for (const [id, graph] of Object.entries(graphs.current)) {
      const meter = readChannel(graph.analyser);
      if (meter.clipped) clipHold.current[id] = Date.now();
      const held = clipHold.current[id] ?? 0;
      channels[id] = { ...meter, clipped: meter.clipped || Date.now() - held < 900 };
    }
    const master = readChannel(masterAnalyser.current);
    let left = 0;
    let right = 0;
    let correlation: number | null = null;
    if (masterLeft.current && masterRight.current) {
      const l = new Float32Array(2048);
      const r = new Float32Array(2048);
      masterLeft.current.getFloatTimeDomainData(l);
      masterRight.current.getFloatTimeDomainData(r);
      let sumL = 0, sumR = 0, sumLR = 0, sumLL = 0, sumRR = 0;
      for (let i = 0; i < l.length; i += 1) {
        left = Math.max(left, Math.abs(l[i]));
        right = Math.max(right, Math.abs(r[i]));
        sumL += l[i]; sumR += r[i];
        sumLR += l[i] * r[i]; sumLL += l[i] * l[i]; sumRR += r[i] * r[i];
      }
      const n = l.length;
      const cov = sumLR - (sumL * sumR) / n;
      const denom = Math.sqrt((sumLL - (sumL * sumL) / n) * (sumRR - (sumR * sumR) / n));
      correlation = denom > 0 ? cov / denom : null;
    }
    if (master.clipped) clipHold.current["__master"] = Date.now();
    const masterHeld = clipHold.current["__master"] ?? 0;
    return {
      channels,
      master: {
        ...master,
        clipped: master.clipped || Date.now() - masterHeld < 900,
        left,
        right,
        correlation,
      },
    };
  }, []);

  /** Source-level RMS before faders, isolation, inserts, or live donor layers. */
  const readSourceMeters = useCallback((): Record<string, ChannelMeter> => {
    const channels: Record<string, ChannelMeter> = {};
    for (const [id, graph] of Object.entries(graphs.current)) {
      const samples = new Float32Array(graph.sourceAnalyser.fftSize);
      graph.sourceAnalyser.getFloatTimeDomainData(samples);
      let peak = 0;
      let sumSquares = 0;
      for (const sample of samples) {
        const magnitude = Math.abs(sample);
        if (magnitude > peak) peak = magnitude;
        sumSquares += sample * sample;
      }
      channels[id] = {
        peak,
        rms: Math.sqrt(sumSquares / Math.max(1, samples.length)),
        clipped: peak >= CLIP_LEVEL,
      };
    }
    return channels;
  }, []);

  return {
    register,
    playReadiness,
    replaceStem,
    preloadStem,
    preloadStemAsset,
    cancelPendingStem,
    prepareChannels,
    playChannels,
    readSpectrum,
    readMasterSpectrum,
    readWaveform,
    masterTapStream,
    /** The audio context's actual rate (bin→Hz math for spectrum consumers). */
    contextSampleRate: () => context.current?.sampleRate ?? 44_100,
    readMeters,
    readSourceMeters,
    applyInserts,
    playing,
    starting,
    nativePcmStatus,
    // Picker-only observation: a live lease is invalidated by any start,
    // explicit seek/pause or lane recovery even if readiness later returns.
    readChoiceAuthority: () => ({instance:transportClosed.current,play:playRequest.current,lane:laneRecoveryGeneration.current,closed:transportClosed.current!.isClosed(),recovering:recoveryInFlight.current}),
    nativePcmNotice,
    nativePcmEndCount,
    /** A terminal HTML element is not an ended audio lane while verified
     * PCM windows still own its output. */
    recoveredLanePlaying:(id:string)=>{const lane=recoveredLanes.current.get(id);return !!lane&&!lane.clock.ended;},
    position,
    currentPosition,
    contextTimeAtPosition,
    duration,
    masterVolume,
    setMasterVolume,
    applyMasterVolumeRealtime,
    setPlaybackRate,
    setPitchPreserving,
    setKeyShiftSemitones,
    loop,
    setLoop,
    error,
    seek,
    play,
    pause,
    stop,
    applyMix,
  };
}
