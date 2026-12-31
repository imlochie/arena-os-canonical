"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { buildSrt, buildVtt } from "@workspace/arena/lib/creative/captions";
import {makeProtectedVocalTiming,makeAcousticContinuityProtection,type ProtectedVocalIdentity} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing";
import { buildVocalFormContext } from "@workspace/arena/lib/waveyard/studio/vocal-form-context";
import { parseLocalSubtitleContext } from "@workspace/arena/lib/waveyard/studio/local-subtitle-context";
import {
  buildAnnotatedTimingNotes,
  buildAnnotatedTranscriptText,
  formatAnnotatedTime,
} from "@workspace/arena/lib/waveyard/transcription/timed-notes";
import type { Source, SourceSection, Stem } from "./types";

const LOCAL_MODEL = "whisper-tiny_timestamped" as const;
const ENGINE_VERSION = "browser-whisper@2.0.0";
const MODEL_BYTES_ESTIMATE = 44_000_000;
const CACHE_VERSION = 1;

type LocalTranscriptSegment = {
  start: number;
  end: number;
  text: string;
  words?: Array<{ text: string; start: number; end: number }>;
};

type LocalTranscriptCache = {
  version: typeof CACHE_VERSION;
  model: typeof LOCAL_MODEL;
  engineVersion: typeof ENGINE_VERSION;
  sourceChecksumSha256: string;
  stemChecksumSha256: string;
  savedAt: string;
  origin?: "local-asr" | "user-subtitle";
  segments: LocalTranscriptSegment[];
};

function cacheKey(source: Source, stem: Stem) {
  return `waveyard:local-vocal-transcript:v1:${ENGINE_VERSION}:${source.checksumSha256}:${stem.checksumSha256}`;
}

function safeCachedTranscript(raw: string | null, source: Source, stem: Stem): {segments: LocalTranscriptSegment[]; origin:"local-asr"|"user-subtitle"} {
  const empty={segments:[] as LocalTranscriptSegment[],origin:"local-asr" as const}; if (!raw) return empty;
  try {
    const cache = JSON.parse(raw) as Partial<LocalTranscriptCache>;
    if (cache.version !== CACHE_VERSION
      || cache.model !== LOCAL_MODEL
      || cache.engineVersion !== ENGINE_VERSION
      || cache.sourceChecksumSha256 !== source.checksumSha256
      || cache.stemChecksumSha256 !== stem.checksumSha256
      || !Array.isArray(cache.segments)) return empty;
    const segments=cache.segments.flatMap((segment) => {
      if (!segment
        || !Number.isFinite(segment.start)
        || !Number.isFinite(segment.end)
        || segment.start < 0
        || segment.end <= segment.start
        || typeof segment.text !== "string"
        || !segment.text.trim()) return [];
      const words = Array.isArray(segment.words)
        ? segment.words.filter((word) => word
          && Number.isFinite(word.start)
          && Number.isFinite(word.end)
          && word.start >= 0
          && word.end > word.start
          && typeof word.text === "string"
          && word.text.trim())
        : undefined;
      return [{ ...segment, words:cache.origin==="user-subtitle"?undefined:words }];
    });
    return {segments,origin:cache.origin==="user-subtitle"?"user-subtitle":"local-asr"};
  } catch {
    return empty;
  }
}

/** Only invoked by an explicit local-protection choice. Text never leaves
 * this browser; the returned payload contains only anonymous ranges. */
export function localProtectedVocalContext(source:Source,stem:Stem,identity:ProtectedVocalIdentity,read:(key:string)=>string|null){
 const a=stem.vocalAnalysis;
 if(source.id!==identity.sourceId||stem.id!==identity.stemAssetId||stem.sourceAssetId!==source.id||stem.stemType!=="vocals"||
   source.checksumSha256!==identity.sourceChecksumSha256||stem.checksumSha256!==identity.stemChecksumSha256||
   a?.status!=="complete"||a.sourceAssetId!==source.id||a.stemAssetId!==stem.id||a.sourceChecksumSha256!==source.checksumSha256||a.stemChecksumSha256!==stem.checksumSha256)return null;
 const phrases=stem.vocalPhrases??[];
 const key=cacheKey(source,stem);
 try{
  const local=safeCachedTranscript(read(key),source,stem);
  const transcript=local.segments.length?local:safeCachedTranscript(read(key+":subtitle"),source,stem);
  if(transcript.segments.length){
   const sha={sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:identity.stemChecksumSha256};
   const form=buildVocalFormContext({identity:sha,durationMs:identity.sourceFrames/44.1,acoustic:{...sha,phrases},
    transcript:{...sha,segments:transcript.segments,origin:transcript.origin},sections:source.sections??[]});
   const protectedTiming=makeProtectedVocalTiming(identity,form);
   if(protectedTiming)return protectedTiming;
  }
 }catch{/* No transcript inference from unavailable local storage. */}
 // The current completed stem's pitch-continuity phrases are separate
 // acoustic evidence; this never claims local words were found.
 return makeAcousticContinuityProtection(identity,phrases);
}
function downloadText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function LocalVocalTranscript({
  source,
  stem,
  sections,
}: {
  source: Source;
  stem: Stem | null;
  sections: SourceSection[];
}) {
  const [transcript, setTranscript] = useState<LocalTranscriptSegment[]>([]);
  const [transcriptKey, setTranscriptKey] = useState<string | null>(null);
  const [transcriptOrigin,setTranscriptOrigin]=useState<"local-asr"|"user-subtitle">("local-asr");
  const [progress, setProgress] = useState<{ stage: string; fraction: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [clearingModel, setClearingModel] = useState(false);
  const [webGpuAvailable, setWebGpuAvailable] = useState<boolean | null>(null);
  const streamRef = useRef<{ cancel: () => void } | null>(null);
  const engineRef = useRef<{ dispose: () => void } | null>(null);
  const runIdRef = useRef(0);
  const storageKey = useMemo(() => stem ? cacheKey(source, stem) : null, [
    source.checksumSha256,
    stem?.checksumSha256,
  ]);

  useEffect(() => {
    runIdRef.current += 1;
    streamRef.current?.cancel();
    streamRef.current = null;
    engineRef.current?.dispose();
    engineRef.current = null;
    setRunning(false);
    setError(null);
    setProgress(null);
    try {
      setTranscriptKey(stem && storageKey ? storageKey : null);
      const cached=stem&&storageKey?safeCachedTranscript(window.localStorage.getItem(storageKey),source,stem):{segments:[],origin:"local-asr" as const};
      const alternate=stem&&storageKey&&!cached.segments.length?safeCachedTranscript(window.localStorage.getItem(storageKey+":subtitle"),source,stem):cached;
      setTranscript(alternate.segments);
      setTranscriptOrigin(alternate.origin);
    } catch {
      setTranscript([]);
    }
  }, [source.checksumSha256, stem?.checksumSha256, storageKey]);

  useEffect(() => () => {
    runIdRef.current += 1;
    streamRef.current?.cancel();
    engineRef.current?.dispose();
  }, []);

  useEffect(() => {
    let current = true;
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown | null> } }).gpu;
    if (!gpu) {
      setWebGpuAvailable(false);
      return () => { current = false; };
    }
    void gpu.requestAdapter().then((adapter) => {
      if (current) setWebGpuAvailable(Boolean(adapter));
    }).catch(() => {
      if (current) setWebGpuAvailable(false);
    });
    return () => { current = false; };
  }, []);

  const durationMs = Math.max(1, Math.round(source.durationSeconds * 1000));
  const vocalPhrases = stem?.vocalPhrases ?? [];
  // A source change may render before the effect reads its matching cache.
  // Never carry lyrics or timing evidence over from the previous stem.
  const currentTranscript = transcriptKey === storageKey ? transcript : [];
  const vocalForm = useMemo(() => {
    const a=stem?.vocalAnalysis;
    if(!stem||stem.sourceAssetId!==source.id||stem.stemType!=="vocals"||a?.status!=="complete"||
       a.sourceAssetId!==source.id||a.stemAssetId!==stem.id||a.sourceChecksumSha256!==source.checksumSha256||a.stemChecksumSha256!==stem.checksumSha256)return null;
    const identity={sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256};
    return buildVocalFormContext({identity,durationMs,acoustic:{...identity,phrases:vocalPhrases},
      transcript:currentTranscript.length?{...identity,segments:currentTranscript,origin:transcriptOrigin}:undefined,sections});
  },[stem,source.id,source.checksumSha256,durationMs,vocalPhrases,currentTranscript,transcriptOrigin,sections]);
  const analysisStatus = source.analysis?.status;
  const beatGridMs = source.analysis?.beatGrid;
  const beatConfidence = source.analysis?.beatConfidence;
  const timingNotes = useMemo(() => buildAnnotatedTimingNotes({
    durationMs,
    transcript: currentTranscript,
    sections,
    vocalPhrases,
    analysisStatus,
    beatGridMs,
    beatConfidence,
  }), [
    durationMs,
    currentTranscript,
    sections,
    vocalPhrases,
    analysisStatus,
    beatGridMs,
    beatConfidence,
  ]);
  const transcribe = async () => {
    if (!stem || running) return;
    const runId = ++runIdRef.current;
    setRunning(true);
    setError(null);
    setProgress({ stage: "Loading the local model", fraction: 0 });
    streamRef.current = null;
    try {
      const response = await fetch(`/api/assets/${encodeURIComponent(stem.id)}`);
      if (!response.ok) throw new Error(`Could not load the current vocal stem (HTTP ${response.status}).`);
      if (response.headers.get("content-type")?.includes("text/html")) {
        throw new Error("The asset route returned a sign-in or error page instead of the vocal stem.");
      }
      const audio = await response.blob();
      if (!audio.size) throw new Error("The vocal stem is empty.");
      if(!globalThis.crypto?.subtle)throw new Error("Local checksum verification is unavailable in this browser.");
      const digest=await crypto.subtle.digest("SHA-256",await audio.arrayBuffer());
      const actual=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
      if(actual!==stem.checksumSha256.toLowerCase())throw new Error("The returned vocal asset does not match the current stem checksum.");
      if(runId!==runIdRef.current)return;
      const file = new File([audio], `vocals-${source.checksumSha256.slice(0, 12)}.wav`, {
        type: stem.format.toLowerCase().includes("wav") ? "audio/wav" : "application/octet-stream",
      });
      const { BrowserWhisper } = await import("browser-whisper");
      const engine = new BrowserWhisper({
        model: LOCAL_MODEL,
        quantization: "q8",
      });
      if (runId !== runIdRef.current) {
        engine.dispose();
        return;
      }
      engineRef.current = engine;
      const stream = engine.transcribe(file, {
        onProgress: (event) => {
          if (runId === runIdRef.current) setProgress({ stage: event.stage, fraction: event.progress });
        },
      });
      streamRef.current = stream;
      const segments = await stream.collect();
      if (runId !== runIdRef.current) return;
      engine.dispose();
      engineRef.current = null;
      streamRef.current = null;
      const validSegments = segments.filter((segment) =>
        Number.isFinite(segment.start) && Number.isFinite(segment.end)
        && segment.start >= 0 && segment.end > segment.start
        && segment.text.trim(),
      );
      if (!validSegments.length) throw new Error("The local model returned no timestamped words. Check whether the vocal stem contains audible lyrics.");
      const cache: LocalTranscriptCache = {
        version: CACHE_VERSION,
        model: LOCAL_MODEL,
        engineVersion: ENGINE_VERSION,
        sourceChecksumSha256: source.checksumSha256,
        stemChecksumSha256: stem.checksumSha256,
        savedAt: new Date().toISOString(),
        segments: validSegments,
      };
      try {
        window.localStorage.setItem(cacheKey(source, stem), JSON.stringify(cache));
      } catch {
        // A completed transcript remains usable in memory even when browser
        // storage is full or unavailable. Never upload it as a fallback.
      }
      setTranscriptKey(cacheKey(source, stem));
      setTranscriptOrigin("local-asr");
      setTranscript(validSegments);
      setProgress({ stage: "Done", fraction: 1 });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      if (runId !== runIdRef.current) return;
      setError(message.includes("cross-origin isolated")
        ? "This browser blocks the local model’s threaded runtime. Try the desktop app or a browser with local WebGPU support."
        : `Local transcription failed: ${message}`);
      setProgress(null);
    } finally {
      if (runId === runIdRef.current) {
        streamRef.current = null;
        engineRef.current?.dispose();
        engineRef.current = null;
        setRunning(false);
      }
    }
  };

  const importSubtitles=async (file:File)=>{
    if(!stem||!storageKey||running||stem.sourceAssetId!==source.id||stem.stemType!=="vocals")return;
    if(file.size>1_000_000){setError("Subtitle file is too large (1 MB limit).");return;}
    const runId=++runIdRef.current;
    try{
      const parsed=parseLocalSubtitleContext(await file.text(),durationMs);
      if(runId!==runIdRef.current)return;
      if(!parsed.ok){setError(parsed.reason);return;}
      const cache:LocalTranscriptCache={version:CACHE_VERSION,model:LOCAL_MODEL,engineVersion:ENGINE_VERSION,
        sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256,
        savedAt:new Date().toISOString(),origin:"user-subtitle",segments:parsed.segments};
      try{window.localStorage.setItem(storageKey+":subtitle",JSON.stringify(cache));}catch{}
      setTranscriptKey(storageKey);
      setTranscriptOrigin("user-subtitle");
      setTranscript(parsed.segments);
      setError(null);
    }catch(caught){if(runId===runIdRef.current)setError(caught instanceof Error?caught.message:"Could not read the subtitle file.");}
  };

  const switchTranscript=()=>{
    if(!stem||!storageKey||running)return;
    try{
      const key=transcriptOrigin==="user-subtitle"?storageKey:storageKey+":subtitle";
      const cached=safeCachedTranscript(window.localStorage.getItem(key),source,stem);
      if(!cached.segments.length){setError("No other saved transcript for this source.");return;}
      setTranscriptKey(storageKey);setTranscriptOrigin(cached.origin);setTranscript(cached.segments);setError(null);
    }catch{setError("Could not read the other local transcript.");}
  };

  const cancel = () => {
    runIdRef.current += 1;
    streamRef.current?.cancel();
    streamRef.current = null;
    engineRef.current?.dispose();
    engineRef.current = null;
    setRunning(false);
    setProgress(null);
  };

  const clearTranscript = () => {
    let message: string | null = null;
    try {
      if (storageKey) window.localStorage.removeItem(transcriptOrigin==="user-subtitle"?storageKey+":subtitle":storageKey);
    } catch {
      message = "Transcript cleared for this page, but browser storage prevented deleting its saved copy.";
    }
    setTranscript([]);
    setError(message);
  };

  const clearModel = async () => {
    setClearingModel(true);
    setError(null);
    try {
      const { BrowserWhisper } = await import("browser-whisper");
      await BrowserWhisper.deleteModel(LOCAL_MODEL);
      setError("The cached local speech model was removed. Your transcript was kept.");
    } catch (caught) {
      setError(`Could not clear the local model cache: ${caught instanceof Error ? caught.message : String(caught)}`);
    } finally {
      setClearingModel(false);
    }
  };

  const downloadAnnotatedTranscript = () => {
    const text = buildAnnotatedTranscriptText(timingNotes, {
      sourceName: source.originalFilename,
      sourceChecksumSha256: source.checksumSha256,
      stemChecksumSha256: stem?.checksumSha256 ?? "not-available",
    });
    downloadText("waveyard-annotated-transcript.txt", text, "text/plain;charset=utf-8");
  };

  return <section className="local-vocal-transcript" aria-label="Local vocal transcript" data-testid={`local-vocal-transcript-${source.id}`}>
    <div className="local-vocal-transcript-heading">
      <div><span className="eyebrow">On-device evidence</span><h4>Timestamped vocal transcript</h4></div>
      <span>{currentTranscript.length ? `${currentTranscript.length} cues` : "local model"}</span>
    </div>
    <p>Runs on this device against the separated vocal stem. First use downloads about {Math.round(MODEL_BYTES_ESTIMATE / 1_000_000)} MB of Q8 model files from Hugging Face; the audio is not sent to an external speech service. The draft and timestamps stay in this browser. Singing can be misheard, so check lyrics before relying on them.</p>
    {!stem ? <p className="notice">Separate the vocals first; transcription never falls back to the full mix.</p> : <>
      <div className="local-vocal-transcript-actions">
        <label className="button secondary" title="Import your own timed SRT/VTT for this exact source. Captions stay local and remain coarse timing context.">
          Import local SRT/VTT <input type="file" accept=".srt,.vtt" disabled={running} data-testid="input-local-vocal-subtitle" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void importSubtitles(file);}}/>
        </label>
        <button type="button" className="button secondary" disabled={running} onClick={switchTranscript}>{transcriptOrigin==="user-subtitle"?"Use saved local transcription":"Use saved subtitles"}</button>
        {!running
          ? <button type="button" className="button" data-testid="button-transcribe-vocals-locally" disabled={webGpuAvailable !== true} onClick={() => void transcribe()}>{currentTranscript.length ? "Transcribe again" : "Transcribe locally"}</button>
          : <button type="button" className="button secondary" data-testid="button-cancel-local-transcription" onClick={cancel}>Cancel</button>}
        {currentTranscript.length > 0 && <>
          <button type="button" className="button secondary" data-testid="button-download-vocal-transcript-srt" onClick={() => downloadText("waveyard-vocals.srt", buildSrt(currentTranscript), "application/x-subrip;charset=utf-8")}>Download SRT</button>
          <button type="button" className="button secondary" data-testid="button-download-vocal-transcript-vtt" onClick={() => downloadText("waveyard-vocals.vtt", buildVtt(currentTranscript), "text/vtt;charset=utf-8")}>Download VTT</button>
          <button type="button" className="button secondary" data-testid="button-clear-local-vocal-transcript" onClick={clearTranscript}>Clear transcript</button>
        </>}
        {timingNotes.length > 0 && <button type="button" className="button secondary" data-testid="button-download-annotated-transcript" onClick={downloadAnnotatedTranscript}>{currentTranscript.length ? "Download transcript + timing notes" : "Download structure timing notes"}</button>}
        <button type="button" className="button subtle" data-testid="button-remove-local-speech-model" disabled={clearingModel || running} onClick={() => void clearModel()}>{clearingModel ? "Clearing…" : "Remove speech model"}</button>
      </div>
      {webGpuAvailable === false && <p className="notice" role="status" data-testid="status-local-asr-acceleration">This device does not expose WebGPU here. We tested the CPU fallback: even a 20-second vocal excerpt did not finish in three minutes, so full-song transcription is blocked rather than leaving the page stuck. Use a WebGPU-enabled local browser/device; this check has not started a transcription.</p>}
      {webGpuAvailable === null && <p className="local-vocal-transcript-progress" role="status">Checking local acceleration…</p>}
      {currentTranscript.length>0&&transcriptOrigin==="user-subtitle"&&<p className="notice">Imported subtitles: user-supplied timing only. The text stays on this device and is not proof of word timing or song form.</p>}
      {progress && <p className="local-vocal-transcript-progress" role="status" data-testid="status-local-transcription-progress">{progress.stage} · {Math.round(progress.fraction * 100)}%</p>}
      {error && <p className="notice" role="status" data-testid="status-local-transcription-message">{error}</p>}
      {vocalForm?.status==="measured"&&<details className="local-transcript-cues" data-testid="panel-vocal-placement-evidence">
        <summary>Vocal placement evidence ({vocalForm.phrases.length} source phrases)</summary>
        <p>Source phrase boundaries and breathing room are preserved. Word times are shown as corroborated only when they agree with the current isolated vocal. Repeated hooks are candidates only when lyrics and repeated audio structure agree.</p>
        <ol>{vocalForm.phrases.map(p=><li key={p.index} className="local-timing-note">
          <time>{formatAnnotatedTime(p.startMs)}–{formatAnnotatedTime(p.endMs)}</time>
          <span className="local-timing-note-body"><b>{p.form==="recurring-hook-candidate"?"Recurring hook candidate":p.coarseRepeatCandidateIds.length?"Coarse repeated cue candidate":"Source vocal phrase"}</b>
            <small>{p.timingResolution==="word-corroborated"?"Corroborated word timing":p.timingResolution==="segment-context"?"Coarse transcript context":"Acoustic timing only"}
             {p.pauseAfterMs!==null?"; next phrase after "+(p.pauseAfterMs/1000).toFixed(2)+"s gap":""}</small>
          </span>
        </li>)}</ol>
        <button type="button" className="button secondary" onClick={()=>downloadText("waveyard-vocal-placement-evidence.json",JSON.stringify({sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem?.checksumSha256,...vocalForm},null,2),"application/json;charset=utf-8")}>Download timing-only evidence</button>
      </details>}
      {timingNotes.length > 0 && <details className="local-transcript-cues" data-testid="panel-annotated-transcript">
        <summary data-testid="toggle-review-local-transcript">Review time-ordered transcript + structure notes ({timingNotes.length})</summary>
        <p>Section markers are detector output; form candidates are unverified. Voiced phrase estimates come from pitch continuity, not word boundaries. Lyric repeats are candidates, not chorus proof.</p>
        <ol data-testid="list-annotated-transcript-notes">{timingNotes.map((note) => <li className={`local-timing-note local-timing-note-${note.kind}`} key={note.id} data-testid={`item-timed-note-${note.id}`}>
          <time>{formatAnnotatedTime(note.atMs)}{note.endMs !== undefined && note.endMs > note.atMs ? `–${formatAnnotatedTime(note.endMs)}` : ""}</time>
          <span className="local-timing-note-body"><b>{note.label}</b><span>{note.text}</span>
            {note.timingResolution === "segment" && <small>Coarse segment timing; word-level timing is unavailable.</small>}
            {note.beatContext && <small>{note.beatContext}</small>}
          </span>
        </li>)}</ol>
      </details>}
    </>}
  </section>;
}
