import type { NativeBankCorrectionRouter } from "./native-bank-correction";
import { isInRecipientDrumRest, type RecipientDrumRest } from "./library/recipient-drum-rests";
import type { TimeStretchMapPoint } from "./elastic";
import type { SessionAudioAssetPool } from "./session-audio-asset-pool";
import { openPcm16WavRangeReader } from "./pcm16-wav-range-reader";

export const LIVE_STEM_SWITCH_TIMEOUT_MS = 15_000;
export const LIVE_STEM_MIN_DONOR_RMS_DBFS = -55;
export const LIVE_STEM_RECIPIENT_VOCAL_QUIET_RMS = 0.001;
export const LIVE_STEM_RECIPIENT_BED_ACTIVE_RMS = 0.01;
export const LIVE_DRUM_REST_HOLD_SECONDS = 0.45;
export const LIVE_DRUM_REST_MIN_RMS = 0.001;
export const LIVE_DRUM_REST_RELATIVE_RMS = 0.08;
export const SESSION_PLAYBACK_RATE_MIN = 0.8;
export const SESSION_PLAYBACK_RATE_MAX = 1.2;

export type RecipientVocalLayerEnergyCheck =
  | { state: "quiet-over-active-bed"; vocalRms: number; bedRms: number }
  | { state: "no-vocal-activity"; vocalRms: number; bedRms: number }
  | { state: "audible"; vocalRms: number; bedRms: number }
  | { state: "unavailable"; vocalRms: null; bedRms: null };

/**
 * A live meter can identify a quiet recipient vocal stem, but cannot prove
 * voice leakage or semantic vocal presence. Keep low-vocal/active-bed readings
 * as a warning, not a rejection; sparse or instrumental moments remain
 * explicitly inconclusive.
 */
export function assessRecipientVocalLayerEnergy(
  vocalRms: number | null | undefined,
  bedRms: number | null | undefined,
): RecipientVocalLayerEnergyCheck {
  if (
    typeof vocalRms !== "number" || !Number.isFinite(vocalRms) || vocalRms < 0
    || typeof bedRms !== "number" || !Number.isFinite(bedRms) || bedRms < 0
  ) {
    return { state: "unavailable", vocalRms: null, bedRms: null };
  }
  if (vocalRms < LIVE_STEM_RECIPIENT_VOCAL_QUIET_RMS) {
    return bedRms >= LIVE_STEM_RECIPIENT_BED_ACTIVE_RMS
      ? { state: "quiet-over-active-bed", vocalRms, bedRms }
      : { state: "no-vocal-activity", vocalRms, bedRms };
  }
  return { state: "audible", vocalRms, bedRms };
}

export function recipientVocalLayerEnergyMessage(check: RecipientVocalLayerEnergyCheck) {
  switch (check.state) {
    case "quiet-over-active-bed":
      return "Vocal stem is very quiet under active backing; the original voice may remain in other stems beneath a donor.";
    case "no-vocal-activity":
      return "No vocal energy at this playhead; this may be sparse or instrumental, so voice leakage cannot be assessed.";
    case "audible":
      return "Vocal signal is present, but this check cannot prove other stems are clean; vocals may still double.";
    case "unavailable":
      return "Vocal isolation could not be checked; clean replacement is not assured.";
  }
}

function measureAudioBufferRmsDbfs(buffer: {
  numberOfChannels: number;
  getChannelData?: (channel: number) => Float32Array;
}): number | null {
  if (!Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels < 1) return null;
  if (typeof buffer.getChannelData !== "function") return null;
  const maximumSamplesPerChannel = 48_000;
  let sumSquares = 0;
  let sampleCount = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const samples = buffer.getChannelData(channel);
    const stride = Math.max(1, Math.floor(samples.length / maximumSamplesPerChannel));
    for (let index = 0; index < samples.length; index += stride) {
      const sample = samples[index]!;
      if (!Number.isFinite(sample)) return null;
      sumSquares += sample * sample;
      sampleCount += 1;
    }
  }
  if (sampleCount === 0) return Number.NEGATIVE_INFINITY;
  const rms = Math.sqrt(sumSquares / sampleCount);
  return rms > 0 ? 20 * Math.log10(rms) : Number.NEGATIVE_INFINITY;
}
export const LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES = 512 * 1024 * 1024;
export const LIVE_STEM_MAX_DOWNLOAD_BYTES = 128 * 1024 * 1024;

const MEBIBYTE = 1024 * 1024;

/**
 * Inspects a RIFF/WAVE header without allocating decoded audio so oversized
 * uncompressed donors can be rejected against the live pitch-lock budget before
 * `decodeAudioData` spikes browser RAM. Returns null for non-WAV or malformed inputs.
 */
export function estimateDecodedWavPcmBytes(
  bytes: ArrayBuffer,
  targetSampleRate?: number,
  tempoStretchRatio = 1,
): number | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes);
  // "RIFF" and "WAVE"
  if (view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57415645) {
    return null;
  }
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataBytes = 0;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = view.getUint32(offset, false);
    const chunkSize = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (chunkId === 0x666d7420 && chunkSize >= 16 && body + 16 <= bytes.byteLength) {
      // "fmt "
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
    } else if (chunkId === 0x64617461) {
      // "data"
      dataBytes = chunkSize;
    }
    if (channels > 0 && sampleRate > 0 && bitsPerSample > 0 && dataBytes > 0) break;
    const step = 8 + chunkSize + (chunkSize & 1);
    if (step <= 8) break;
    offset += step;
  }
  if (channels < 1 || channels > 8 || sampleRate < 8_000 || bitsPerSample < 8 || dataBytes <= 0) {
    return null;
  }
  const bytesPerFrame = channels * (bitsPerSample / 8);
  if (!(bytesPerFrame > 0)) return null;
  const sourceFrames = dataBytes / bytesPerFrame;
  const rateScale = targetSampleRate && targetSampleRate > 0 ? targetSampleRate / sampleRate : 1;
  const stretchScale = Number.isFinite(tempoStretchRatio) && tempoStretchRatio > 0
    ? Math.max(1, tempoStretchRatio)
    : 1;
  return Math.ceil(sourceFrames * rateScale * stretchScale) * channels * Float32Array.BYTES_PER_ELEMENT;
}

export function estimateLiveStemPitchLockMemory(pcmBytes: number[]) {
  const retainedBytes = pcmBytes.reduce((total, bytes) => total + Math.max(0, bytes), 0);
  const migrationCopyBytes = Math.max(0, ...pcmBytes);
  return {
    retainedBytes,
    // Budget both the active transfer copy and one decoded donor whose backing
    // store has not been reclaimed yet by the browser.
    peakBytes: retainedBytes + migrationCopyBytes * 2,
  };
}

function audioBufferPcmBytes(buffer: AudioBuffer) {
  return buffer.length * buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
}

export function normalizeSessionPlaybackRate(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(SESSION_PLAYBACK_RATE_MAX, Math.max(SESSION_PLAYBACK_RATE_MIN, value));
}

export function copyPcmChannelsForWorklet(
  buffer: Pick<AudioBuffer, "numberOfChannels" | "getChannelData">,
) {
  const left = Float32Array.from(buffer.getChannelData(0));
  return buffer.numberOfChannels > 1
    ? [left, Float32Array.from(buffer.getChannelData(1))]
    : [left];
}

export class LiveStemSwitchTimeoutError extends Error {
  constructor() {
    super("The stem switch timed out after 15 seconds. The previous audio continues; try again.");
    this.name = "LiveStemSwitchTimeoutError";
  }
}

export class LiveStemPitchMemoryBudgetError extends Error {
  constructor(estimatedBytes: number) {
    super(
      `Pitch lock needs about ${(estimatedBytes / MEBIBYTE).toFixed(1)} MiB for this mix, above the ${LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES / MEBIBYTE} MiB session limit. The current mix is unchanged; shorten or remove donor stems, then try again.`,
    );
    this.name = "LiveStemPitchMemoryBudgetError";
  }
}

export type LiveRecipientClock = Pick<HTMLMediaElement, "currentTime" | "paused" | "ended" | "playbackRate"> & {
  readonly startContextTime?: number | null;
  positionAtContextTime?: (contextTime: number) => number;
  contextTimeAtPosition?: (seconds: number) => number | null;
};
type Channel = {
  source: MediaElementAudioSourceNode;
  inputGain: GainNode;
  gain: GainNode;
  sourceAnalyser?: AnalyserNode;
  recipientClock?: LiveRecipientClock;
};
function recipientClock(channel: Channel | null | undefined): LiveRecipientClock | undefined {
  return channel?.recipientClock ?? channel?.source.mediaElement;
}
type Layer = {
  channelId: string;
  savedPassageStartSeconds?: number;
  url: string;
  tempoStretchRatio: number;
  beatOffsetSeconds: number;
  keyShiftSemitones: number;
  keyShiftNode: AudioWorkletNode | null;
  renderedPitch: boolean;
  donorGrid?: readonly number[] | null;
  recipientGrid?: readonly number[] | null;
  buffer: AudioBuffer | null;
  pcmBytes: number;
  duration: number;
  sampleRate: number;
  input: GainNode;
  fittedGain: number;
  activityGate: GainNode | null;
  activityGateTarget: 0 | 1;
  preserveRecipientDrumRests: boolean;
  recipientDrumRests: readonly RecipientDrumRest[] | null;
  quietSince: number | null;
  referenceRms: number;
  lastActivityTime: number | null;
  lastRecipientPosition: number | null;
  activityScratch: Float32Array<ArrayBuffer>;
  source: AudioBufferSourceNode | AudioWorkletNode | MediaElementAudioSourceNode | null;
  sourceMode: "buffer" | "worklet" | "media" | null;
  mediaElement: HTMLAudioElement | null;
  timing: PreparedAudio | StreamTiming | null;
};

type PreparedAudio = {
  buffer: AudioBuffer;
  selectedAt: number;
  downloadMs: number;
  decodeMs: number;
  tempoMatchMs: number;
  transferBytes: number;
  reusedPreparedBuffer: boolean;
};

type StreamTiming = {
  selectedAt: number;
  source: "stream";
};

type StreamCandidate = {
  element: HTMLAudioElement;
  duration: number;
  sampleRate: number;
};

export type LiveStemTiming = {
  fittedGain?: number;
  assetUrl: string;
  selectionToAudibleMs: number;
  /** Stream timing intentionally does not claim whole-file transfer/decode work. */
  source?: "buffer" | "stream";
  /** Preparation work may have completed during candidate hover, before selection. */
  downloadMs: number | null;
  decodeMs: number | null;
  tempoMatchMs: number | null;
  tempoStretchRatio: number;
  reusedPreparedBuffer: boolean;
  /** Offset used to align the donor against the receiving layer's playback clock. */
  beatOffsetSeconds: number;
  transferBytes: number | null;
};

export type LiveStemSwapResult = {
  installed: true;
  snap: "scheduled" | "missed" | "unavailable" | "paused";
};

export type LiveStemSwapOptions = {
  /** True only when the user has snap enabled and the receiving deck is playing. */
  snapRequested?: boolean;
  /** Absolute AudioContext time for the measured receiving-track boundary. */
  activationTime?: number | null;
  /**
   * Computes the next verified boundary AFTER preparation finishes and again if
   * the user seeks or changes speed while waiting for activation.
   */
  resolveActivationTime?: () => number | null;
  /** The persisted edit point on the lead, stable before and after it passes. */
  savedPassageStartSeconds?: number;
  /** Follow sustained breaks in the exact receiving drum stem when it is replaced. */
  preserveRecipientDrumRests?: boolean;
  recipientDrumRests?: readonly RecipientDrumRest[] | null;
  /** Measured donor beat grid (ms) for beat-locked local WSOLA when paired with recipientBeatGridMs. */
  donorBeatGridMs?: readonly number[] | null;
  /** Measured active rhythm-clock beat grid (ms) for beat-locked local WSOLA. */
  recipientBeatGridMs?: readonly number[] | null;
  /** Explicitly opt into HTML media streaming for exact native-tempo, uncorrected donors. */
  progressiveLiveDonor?: boolean;
  /** Render a stable low fundamental instead of cycling short delay taps. */
  fitBassPitch?: boolean;
  /** Only a paused A/B comparison can borrow a matching deck's PCM. */
  compareLead?: boolean;
  /** Measured same-role trim, separate from the user level fader. */
  fittedGain?: number;
};

/**
 * Builds a monotonic, outlier-guarded local WSOLA beat map aligning donor beats
 * directly onto recipient beats so live human drummers stay locked instead of
 * drifting under a single constant global BPM ratio. Returns null when either
 * grid lacks enough monotonic beats or too few valid interior anchors survive.
 */
export function buildLiveStemBeatTimeMap(params: {
  donorBeatGridMs?: readonly number[] | null;
  recipientBeatGridMs?: readonly number[] | null;
  donorFrames: number;
  sampleRate: number;
  nominalRatio: number;
  beatOffsetSeconds?: number;
}): TimeStretchMapPoint[] | null {
  const { donorBeatGridMs, recipientBeatGridMs, donorFrames, sampleRate, nominalRatio } = params;
  if (!donorBeatGridMs || !recipientBeatGridMs) return null;
  if (donorBeatGridMs.length < 4 || recipientBeatGridMs.length < 4) return null;
  if (!(donorFrames > 0) || !(sampleRate > 0) || !(nominalRatio >= 0.5 && nominalRatio <= 2)) return null;

  const outFrames = Math.round(donorFrames * nominalRatio);
  if (outFrames <= 0) return null;

  const cleanGrid = (grid: readonly number[]) => {
    const out: number[] = [];
    let prev = -Infinity;
    for (const ms of grid) {
      if (Number.isFinite(ms) && ms > prev + 100) {
        out.push(ms);
        prev = ms;
      }
    }
    return out;
  };
  const donorMs = cleanGrid(donorBeatGridMs);
  const recipientMs = cleanGrid(recipientBeatGridMs);
  if (donorMs.length < 4 || recipientMs.length < 4) return null;

  const minSegRatio = Math.max(0.5, nominalRatio * 0.75);
  const maxSegRatio = Math.min(2.0, nominalRatio * 1.33);
  const donorBaseMs = donorMs[0]!;
  const recipientBaseMs = recipientMs[0]!;
  const count = Math.min(donorMs.length, recipientMs.length);
  const points: TimeStretchMapPoint[] = [{ outputFrame: 0, inputFrame: 0 }];

  for (let i = 1; i < count; i += 1) {
    const inFrame = Math.round((donorMs[i]! / 1000) * sampleRate);
    // Preserve donor lead-in phase scaled by nominalRatio, then track beat-to-beat deltas.
    const expectedOutMs = donorBaseMs * nominalRatio + (recipientMs[i]! - recipientBaseMs);
    const outFrame = Math.round((expectedOutMs / 1000) * sampleRate);
    const prev = points[points.length - 1]!;
    const inDelta = inFrame - prev.inputFrame;
    const outDelta = outFrame - prev.outputFrame;
    if (inDelta < 64 || outDelta < 64) continue;
    if (inFrame >= donorFrames - 64 || outFrame >= outFrames - 64) break;
    const segRatio = outDelta / inDelta;
    if (segRatio < minSegRatio || segRatio > maxSegRatio) continue;
    points.push({ outputFrame: outFrame, inputFrame: inFrame });
  }

  if (points.length < 3) return null; // need at least 2 interior beat anchors
  const last = points[points.length - 1]!;
  const tailIn = donorFrames - last.inputFrame;
  const tailOut = outFrames - last.outputFrame;
  if (tailIn <= 0 || tailOut <= 0) return null;
  const tailRatio = tailOut / tailIn;
  if (tailRatio < 0.5 || tailRatio > 2.0) return null;
  points.push({ outputFrame: outFrames, inputFrame: donorFrames });
  return points;
}

type PreparedStem = {
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  promise: Promise<PreparedAudio>;
};

type RecentStem = {
  buffer: AudioBuffer;
  bytes: number;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
};

type PrefetchedAsset = {
  controller: AbortController;
  promise: Promise<ArrayBuffer>;
  timer: ReturnType<typeof setTimeout>;
  byteLength: number;
};

type InFlightAsset = {
  controller: AbortController;
  promise: Promise<ArrayBuffer>;
  consumers: number;
  shared: boolean;
  settled: boolean;
};

type PendingSwap = {
  controller: AbortController;
  key: string;
  activationTime?: number;
  reschedule?: () => void;
  preparedPassage?: Layer;
  promise: Promise<void | false | LiveStemSwapResult>;
};

type BufferStretcher = (
  context: AudioContext,
  buffer: AudioBuffer,
  ratio: number,
  signal: AbortSignal,
  timeMap?: readonly TimeStretchMapPoint[],
  fittedBass?: boolean,
) => Promise<AudioBuffer>;

const PREPARED_STEM_TTL_MS = 30_000;

/** The fitted bass render stretches once, then resamples back to the requested duration. */
export function fittedBassPreparationRatio(tempoRatio: number, semitones: number): number {
  return tempoRatio * 2 ** (semitones / 12);
}
const MAX_PREPARED_STEMS = 2;
const RECENT_STEM_TTL_MS = 30_000;
const MAX_RECENT_STEMS = 2;
const MAX_RECENT_STEM_BYTES = 64 * 1024 * 1024;
const PREFETCHED_ASSET_TTL_MS = 30_000;
const MAX_PREFETCHED_ASSETS = 2;
const MAX_PREFETCHED_ASSET_BYTES = 8 * 1024 * 1024;
const WORKLET_READY_TIMEOUT_MS = 5_000;
const STREAM_READY_TIMEOUT_MS = 5_000;

export function createStemTransportClosedGate() {
  let closed = false;
  return {
    close() {
      closed = true;
    },
    isClosed() {
      return closed;
    },
    run<T>(closedValue: T, operation: () => T): T {
      return closed ? closedValue : operation();
    },
  };
}

const workletModules = new WeakMap<AudioContext, Promise<void>>();
function sameBeatGrid(a?: readonly number[] | null, b?: readonly number[] | null): boolean {
  // Reopening the picker or saving a fit can deserialize the same analysis again.
  if (a == null || b == null) return a == null && b == null;
  return a === b || (a.length === b.length && a.every((beat, i) => beat === b[i]));
}

const pitchLockBudgetOwners = new WeakMap<AudioContext, Set<LiveStemLayers>>();

function awaitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException("Live stem operation was cancelled.", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(new DOMException("Live stem operation was cancelled.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) reject(new DOMException("Live stem operation was cancelled.", "AbortError"));
        else resolve(value);
      },
      error => {
        signal.removeEventListener("abort", abort);
        reject(signal.aborted ? new DOMException("Live stem operation was cancelled.", "AbortError") : error);
      },
    );
  });
}

export function ensureLiveStemWorklet(context: AudioContext, workletUrl: string) {
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined") {
    return Promise.reject(new Error("Pitch lock is unavailable in this browser."));
  }
  if (!workletUrl) {
    return Promise.reject(new Error("Pitch lock is unavailable in this playback surface."));
  }
  let loading = workletModules.get(context);
  if (!loading) {
    loading = context.audioWorklet.addModule(workletUrl).catch((error) => {
      workletModules.delete(context);
      throw error;
    });
    workletModules.set(context, loading);
  }
  return loading;
}

const stretchBufferInWorker: BufferStretcher = (context, buffer, ratio, signal, timeMap, fittedBass) => {
  if (typeof Worker === "undefined") {
    return Promise.reject(new Error("This browser cannot prepare a tempo-matched live stem."));
  }
  const worker = new Worker(new URL("./live-stem-tempo.worker.ts", import.meta.url), { type: "module" });
  return new Promise<AudioBuffer>((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      worker.terminate();
    };
    const abort = () => {
      cleanup();
      reject(new DOMException("Live stem preparation was cancelled.", "AbortError"));
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "Live tempo matching failed."));
    };
    worker.onmessage = (event: MessageEvent<{ left?: ArrayBuffer; right?: ArrayBuffer; error?: string }>) => {
      cleanup();
      if (event.data.error) {
        reject(new Error(event.data.error));
        return;
      }
      if (!event.data.left || !event.data.right) {
        reject(new Error("Live tempo matching returned incomplete audio."));
        return;
      }
      const left = new Float32Array(event.data.left);
      const right = new Float32Array(event.data.right);
      if (left.length === 0 || left.length !== right.length) {
        reject(new Error("Live tempo matching returned invalid audio."));
        return;
      }
      const stretched = context.createBuffer(2, left.length, buffer.sampleRate);
      stretched.getChannelData(0).set(left);
      stretched.getChannelData(1).set(right);
      resolve(stretched);
    };
    try {
      const left = Float32Array.from(buffer.getChannelData(0));
      const right = buffer.numberOfChannels > 1
        ? Float32Array.from(buffer.getChannelData(1))
        : null;
      worker.postMessage(
        {
          left: left.buffer,
          ...(right ? { right: right.buffer } : {}),
          ratio,
          sampleRate: buffer.sampleRate,
          ...(timeMap ? { timeMap } : {}),
          ...(fittedBass ? { fittedBass } : {}),
        },
        right ? [left.buffer, right.buffer] : [left.buffer],
      );
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
};

/**
 * Donor audio never replaces the transport's media element. The original
 * element remains the deck clock, silently, even if every layer is swapped.
 */
export class LiveStemLayers {
  private layers = new Map<string, Layer>();
  private pending = new Map<string, PendingSwap>();
  private prepared = new Map<string, PreparedStem>();
  private recent = new Map<string, RecentStem>();
  private recentBytes = 0;
  private prefetchedAssets = new Map<string, PrefetchedAsset>();
  private prefetchedAssetBytes = 0;
  private inFlightAssets = new Map<string, InFlightAsset>();
  private retired = new Set<Layer>();
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private pendingEngineCleanups = new Set<() => void>();
  private playbackRate = 1;
  private pitchPreserving = false;
  private disposed = false;
  private pitchBudgetContext: AudioContext | null = null;

  constructor(
    private context: () => AudioContext,
    private channel: (id: string) => Channel | null,
    private stretchBuffer: BufferStretcher = stretchBufferInWorker,
    private onTiming?: (timing: LiveStemTiming) => void,
    private workletUrl = "",
    private assetPool?: SessionAudioAssetPool,
  ) {}

  setAssetPool(assetPool?: SessionAudioAssetPool) {
    this.assetPool = assetPool;
  }

  setPlaybackRate(value: number) {
    if (this.disposed) return;
    const before = this.playbackRate;
    this.playbackRate = normalizeSessionPlaybackRate(value);
    const layers = [...this.layers.values(), ...this.retired];
    if (layers.some((layer) => layer.source !== null)) {
      const now = this.context().currentTime;
      for (const layer of layers) {
        if (layer.sourceMode === "buffer" && layer.source) {
          (layer.source as AudioBufferSourceNode).playbackRate.setValueAtTime(this.playbackRate, now);
        } else if (layer.sourceMode === "worklet" && layer.source) {
          (layer.source as AudioWorkletNode).port.postMessage({ type: "rate", value: this.playbackRate });
        } else if (layer.sourceMode === "media" && layer.mediaElement) {
          layer.mediaElement.playbackRate = this.playbackRate;
        }
      }
    }
    this.reschedulePending([...this.pending.keys()]);
    if (before !== this.playbackRate) {
      for (const [id, layer] of this.layers) {
        if (layer.savedPassageStartSeconds === undefined || this.pending.has(id)) continue;
        const media = recipientClock(this.channel(id));
        if (media && !media.paused && media.currentTime < layer.savedPassageStartSeconds) {
          this.sync([id]);
        }
      }
    }
  }

  private reschedulePending(ids: readonly string[]) {
    if (this.disposed || this.pending.size === 0) return;
    const now = this.context().currentTime;
    for (const id of ids) {
      const operation = this.pending.get(id);
      if (!operation?.reschedule) continue;
      if (operation.activationTime !== undefined && now >= operation.activationTime) continue;
      operation.reschedule();
    }
  }

  /**
   * A muted recipient drum stem remains connected to a pre-fader analyser.
   * If it is genuinely quiet for a sustained interval, duck the donor while
   * preserving ordinary short gaps between hits. This is deliberately a
   * coarse rest-following control, not semantic section recognition.
   */
  updateRecipientDrumRests() {
    if (this.disposed) return;
    const now = this.context().currentTime;
    for (const [id, layer] of this.layers) {
      if (!layer.preserveRecipientDrumRests) continue;
      const channel = this.channel(id);
      const media = recipientClock(channel);
      const analyser = channel?.sourceAnalyser;
      if (!media || media.paused || media.ended) {
        layer.quietSince = null;
        layer.lastActivityTime = null;
        layer.lastRecipientPosition = null;
        layer.referenceRms = 0;
        this.setActivityGate(layer, 1);
        continue;
      }

      if (layer.recipientDrumRests !== null) {
        this.setActivityGate(layer, isInRecipientDrumRest(layer.recipientDrumRests, media.currentTime * 1000) ? 0 : 1);
        continue;
      }
      if (!analyser) {
        this.setActivityGate(layer, 1);
        continue;
      }

      const elapsed = layer.lastActivityTime === null ? 0 : Math.max(0, now - layer.lastActivityTime);
      const expectedPosition = layer.lastRecipientPosition === null
        ? media.currentTime
        : layer.lastRecipientPosition + elapsed * Math.max(0.01, media.playbackRate || this.playbackRate);
      if (Math.abs(media.currentTime - expectedPosition) > 0.2 || elapsed > 0.5) {
        layer.quietSince = null;
        this.setActivityGate(layer, 1);
      }
      layer.lastActivityTime = now;
      layer.lastRecipientPosition = media.currentTime;

      analyser.getFloatTimeDomainData(layer.activityScratch);
      let sumSquares = 0;
      for (const sample of layer.activityScratch) sumSquares += sample * sample;
      const rms = Math.sqrt(sumSquares / Math.max(1, layer.activityScratch.length));
      layer.referenceRms = Math.max(rms, layer.referenceRms * Math.exp(-elapsed / 12));
      const quietThreshold = Math.max(LIVE_DRUM_REST_MIN_RMS, layer.referenceRms * LIVE_DRUM_REST_RELATIVE_RMS);
      if (rms < quietThreshold) {
        layer.quietSince ??= now;
        if (now - layer.quietSince >= LIVE_DRUM_REST_HOLD_SECONDS) this.setActivityGate(layer, 0);
      } else {
        layer.quietSince = null;
        if (rms >= quietThreshold * 1.5) this.setActivityGate(layer, 1);
      }
    }
  }

  private setActivityGate(layer: Layer, value: 0 | 1) {
    if (!layer.activityGate || layer.activityGateTarget === value) return;
    const now = layer.activityGate.context.currentTime;
    const gain = layer.activityGate.gain;
    if (typeof gain.cancelAndHoldAtTime === "function") {
      gain.cancelAndHoldAtTime(now);
    } else {
      gain.cancelScheduledValues(now);
      // AudioParam.value reports its intrinsic value, not necessarily the
      // value of an active automation ramp. Track the last target ourselves.
      gain.setValueAtTime(layer.activityGateTarget, now);
    }
    gain.linearRampToValueAtTime(value, now + 0.04);
    layer.activityGateTarget = value;
  }

  async setPitchPreserving(enabled: boolean) {
    if (this.disposed) return;
    if (this.pitchPreserving === enabled) return;
    if (!enabled) {
      this.pitchPreserving = false;
      for (const layer of this.layers.values()) {
        if (layer.sourceMode === "worklet" && layer.source) {
          (layer.source as AudioWorkletNode).port.postMessage({ type: "pitch", enabled: false });
        }
      }
      return;
    }

    if (this.layers.size === 0) {
      this.pitchPreserving = true;
      return;
    }
    if ([...this.layers.values()].some(layer => layer.sourceMode === "media")) {
      throw new Error("Pitch lock cannot be enabled while a progressive live donor is active. Replace it with a buffered donor first.");
    }
    this.assertPitchLockMemoryBudget();
    const context = this.context();
    await ensureLiveStemWorklet(context, this.workletUrl);
    if (this.disposed) return;
    this.assertPitchLockMemoryBudget();
    const migrated: Array<{ layer: Layer; source: AudioWorkletNode }> = [];
    for (const [id, layer] of this.layers) {
      if (layer.sourceMode === "worklet" && layer.source) {
        migrated.push({ layer, source: layer.source as AudioWorkletNode });
        continue;
      }
      const channel = this.channel(id);
      if (!channel || !layer.buffer) continue;
      try {
        this.assertPitchLockMemoryBudget();
      } catch (error) {
        for (const item of migrated) item.source.port.postMessage({ type: "pitch", enabled: false });
        throw error;
      }
      const media = recipientClock(channel)!;
      const offset = layer.duration > 0
        ? this.alignedOffset(layer, media.currentTime) * layer.sampleRate
        : 0;
      const nextInput = context.createGain();
      nextInput.gain.value = 0;
      nextInput.connect(layer.keyShiftNode ?? layer.activityGate ?? channel.gain);
      let nextSource: AudioWorkletNode;
      try {
        nextSource = await this.createWorkletSource(
          layer.buffer,
          nextInput,
          offset,
          !media.paused && !media.ended,
          true,
        );
      } catch (error) {
        nextInput.disconnect();
        if (this.disposed) return;
        for (const item of migrated) item.source.port.postMessage({ type: "pitch", enabled: false });
        throw error;
      }
      if (this.disposed || this.layers.get(id) !== layer) {
        this.stopEngine(nextSource, "worklet");
        nextInput.disconnect();
        if (this.disposed) return;
        continue;
      }

      const currentOffset = layer.duration > 0 ? this.alignedOffset(layer, media.currentTime) : media.currentTime;
      nextSource.port.postMessage({ type: "rate", value: this.playbackRate });
      nextSource.port.postMessage({ type: "seek", frame: Math.floor(currentOffset * layer.sampleRate) });
      nextSource.port.postMessage({ type: media.paused || media.ended ? "pause" : "play" });
      const previousSource = layer.source;
      const previousMode = layer.sourceMode;
      const previousInput = layer.input;
      const now = context.currentTime;
      this.ramp(nextInput, layer.fittedGain);
      this.ramp(previousInput, 0);
      layer.input = nextInput;
      layer.source = nextSource;
      layer.sourceMode = "worklet";
      migrated.push({ layer, source: nextSource });
      let timer!: ReturnType<typeof setTimeout>;
      const cleanup = () => {
        this.stopEngine(previousSource, previousMode);
        previousInput.disconnect();
        this.pendingEngineCleanups.delete(cleanup);
        this.timers.delete(timer);
      };
      timer = setTimeout(cleanup, 80);
      this.timers.add(timer);
      this.pendingEngineCleanups.add(cleanup);
      // Let the first replacement become audible before transferring the next
      // donor, keeping the temporary PCM copy bounded to one stem at a time.
      await new Promise((resolve) => setTimeout(resolve, 45));
      if (this.disposed) return;
      if (!layer.buffer) continue;
      this.discardRecent(this.preparedKey(layer.url, layer.tempoStretchRatio));
      layer.buffer = null;
    }

    if (this.disposed) return;
    this.pitchPreserving = true;
    for (const item of migrated) item.source.port.postMessage({ type: "pitch", enabled: true });
  }

  private assertPitchLockMemoryBudget(additionalPcmBytes = 0) {
    const context = this.context();
    this.registerPitchBudgetOwner(context);
    const owners = pitchLockBudgetOwners.get(context) ?? new Set([this]);
    const retainedPcmBytes: number[] = [];
    const migrationPcmBytes: number[] = [];
    for (const owner of owners) {
      for (const layer of [...owner.layers.values(), ...owner.retired]) {
        retainedPcmBytes.push(owner.layerPcmBytes(layer));
      }
      if (owner === this) {
        migrationPcmBytes.push(...[...owner.layers.values()]
          .filter((layer) => layer.sourceMode !== "worklet" && layer.buffer)
          .map((layer) => owner.layerPcmBytes(layer)));
      }
    }
    if (additionalPcmBytes > 0) retainedPcmBytes.push(additionalPcmBytes);
    const retainedEstimate = estimateLiveStemPitchLockMemory(retainedPcmBytes);
    const peakBytes = retainedEstimate.retainedBytes
      + Math.max(additionalPcmBytes, 0, ...migrationPcmBytes) * 2;
    if (peakBytes > LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES) {
      throw new LiveStemPitchMemoryBudgetError(peakBytes);
    }
  }

  private layerPcmBytes(layer: Layer) {
    return layer.pcmBytes || (layer.buffer ? audioBufferPcmBytes(layer.buffer) : 0);
  }

  private registerPitchBudgetOwner(context: AudioContext) {
    if (this.pitchBudgetContext === context) return;
    if (this.pitchBudgetContext) {
      pitchLockBudgetOwners.get(this.pitchBudgetContext)?.delete(this);
    }
    let owners = pitchLockBudgetOwners.get(context);
    if (!owners) {
      owners = new Set();
      pitchLockBudgetOwners.set(context, owners);
    }
    owners.add(this);
    this.pitchBudgetContext = context;
  }

  private unregisterPitchBudgetOwner() {
    if (!this.pitchBudgetContext) return;
    pitchLockBudgetOwners.get(this.pitchBudgetContext)?.delete(this);
    this.pitchBudgetContext = null;
  }

  private readonly fadeEnds = new WeakMap<GainNode, number>();
  private readonly nativeRampOwners = new WeakMap<GainNode, object>();
  nativeCorrectionRouter: NativeBankCorrectionRouter | null = null;

  private rampNativeAt(id: string, gain: GainNode, value: 0 | 1, time: number, owner: object) {
    const edge = this.rampAt(gain, value, time);
    this.nativeRampOwners.set(gain, owner);
    this.nativeCorrectionRouter?.rampNative(id, gain, value, edge.startAt, edge.endAt, edge.now);
  }

  private cancelNative(id: string, gain: GainNode, time: number, value?: 0 | 1, owner?: object) {
    // A superseded same-bank operation must not cancel the newer native fade.
    if (owner && this.nativeRampOwners.get(gain) !== owner) return;
    this.nativeRampOwners.delete(gain);
    this.cancelFutureRamp(gain, time, value);
    this.nativeCorrectionRouter?.cancelNative(id, gain, time, value);
  }

  private ramp(gain: GainNode, value: number) {
    this.rampAt(gain, value, gain.context.currentTime);
  }

  private rampAt(gain: GainNode, value: number, time: number) {
    const now = gain.context.currentTime;
    const startAt = Math.max(now, time);
    if (typeof gain.gain.cancelAndHoldAtTime === "function") {
      const current = gain.gain.value;
      gain.gain.cancelAndHoldAtTime(startAt);
      // On a settled AudioParam, cancelAndHold can leave the previous ramp
      // endpoint as the last event. Anchor an immediate fade here or a long
      // hold can turn the first render quantum of Restore into a gain step.
      // Leave new inputs and in-flight crossfades alone. An interrupted
      // ramp needs the interpolated value held by the browser.
      const previousEnd = this.fadeEnds.get(gain);
      // Chromium can interpolate from the last event to a future ramp even
      // after cancelAndHold if there was no upcoming event to hold. Explicitly
      // pin a settled gain at the cue; leave live envelopes to the browser.
      const futureFromSettled = startAt > now && (previousEnd === undefined || previousEnd <= now);
      if (futureFromSettled || (previousEnd !== undefined && previousEnd <= now && startAt === now)) {
        gain.gain.setValueAtTime(current, startAt);
      }
    } else {
      gain.gain.cancelScheduledValues(startAt);
      gain.gain.setValueAtTime(gain.gain.value, startAt);
    }
    gain.gain.linearRampToValueAtTime(value, startAt + 0.04);
    this.fadeEnds.set(gain, startAt + 0.04);
    return { now, startAt, endAt: startAt + 0.04 };
  }

  private cancelFutureRamp(gain: GainNode, time: number, value?: number) {
    this.fadeEnds.delete(gain);
    if (typeof gain.gain.cancelAndHoldAtTime === "function") {
      gain.gain.cancelAndHoldAtTime(time);
    } else {
      gain.gain.cancelScheduledValues(time);
      gain.gain.setValueAtTime(gain.gain.value, time);
    }
    if (value !== undefined) gain.gain.setValueAtTime(value, time);
  }

  private waitForAudioTime(
    context: AudioContext,
    target: number,
    signal: AbortSignal,
    onRescheduleReady?: (trigger: () => void) => void,
  ): Promise<"reached" | "reschedule"> {
    return new Promise<"reached" | "reschedule">((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const finish = (outcome: "reached" | "reschedule" | Error) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        if (outcome instanceof Error) reject(outcome);
        else resolve(outcome);
      };
      const abort = () => finish(new DOMException("Live stem activation was cancelled.", "AbortError"));
      onRescheduleReady?.(() => finish("reschedule"));
      const check = () => {
        if (signal.aborted) return abort();
        if (context.state === "closed") return finish(new Error("Audio stopped before the snapped stem could activate."));
        if (context.currentTime >= target) return finish("reached");
        timer = setTimeout(check, 12);
      };
      signal.addEventListener("abort", abort, { once: true });
      check();
    });
  }

  private stopEngine(
    source: AudioBufferSourceNode | AudioWorkletNode | MediaElementAudioSourceNode | null,
    mode: "buffer" | "worklet" | "media" | null,
  ) {
    if (!source) return;
    if (mode === "buffer") {
      try { (source as AudioBufferSourceNode).stop(); } catch { /* already stopped */ }
    } else if (mode === "worklet") {
      const worklet = source as AudioWorkletNode;
      worklet.port.postMessage({ type: "dispose" });
      worklet.port.close();
    } else if (mode === "media") {
      // Stopping a donor also releases its network-backed media pipeline.
      // Pause is handled separately and retains the node for a later resume.
    }
    source.disconnect();
  }

  private stop(layer: Layer) {
    if (layer.sourceMode === "media" && layer.mediaElement) {
      layer.mediaElement.pause();
      layer.mediaElement.removeAttribute("src");
      layer.mediaElement.load();
    }
    this.stopEngine(layer.source, layer.sourceMode);
    layer.source = null;
    layer.sourceMode = null;
    layer.mediaElement = null;
  }

  private pauseLayer(layer: Layer) {
    if (!layer.source) return;
    if (layer.sourceMode === "worklet") {
      (layer.source as AudioWorkletNode).port.postMessage({ type: "pause" });
      return;
    }
    if (layer.sourceMode === "media" && layer.mediaElement) {
      layer.mediaElement.pause();
      return;
    }
    this.stop(layer);
  }

  private async createWorkletSource(
    buffer: AudioBuffer,
    destination: GainNode,
    startFrame: number,
    playing: boolean,
    pitchPreserving: boolean,
    additionalPcmBytes = 0,
    activationTime?: number,
  ) {
    const context = this.context();
    await ensureLiveStemWorklet(context, this.workletUrl);
    if (this.disposed) throw new DOMException("Live stem session was closed.", "AbortError");
    if (additionalPcmBytes > 0) this.assertPitchLockMemoryBudget(additionalPcmBytes);
    const node = new AudioWorkletNode(context, "waveyard-live-stem", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    try {
      node.connect(destination);
      const channels = copyPcmChannelsForWorklet(buffer);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error("Pitch lock did not start in time.")), WORKLET_READY_TIMEOUT_MS);
        const finish = (error?: Error) => {
          clearTimeout(timer);
          node.port.onmessage = null;
          if (error) reject(error);
          else resolve();
        };
        node.port.onmessage = (event: MessageEvent<{ type?: string; message?: string }>) => {
          if (event.data.type === "ready") finish();
          else if (event.data.type === "error") finish(new Error(event.data.message ?? "The live pitch processor failed."));
        };
        node.port.postMessage({
          type: "load",
          channels: channels.map((channel) => channel.buffer),
          startFrame,
          rate: this.playbackRate,
          pitchPreserving,
          playing,
          activationFrame: activationTime === undefined
            ? undefined
            : Math.round(activationTime * context.sampleRate),
        }, channels.map((channel) => channel.buffer));
      });
      return node;
    } catch (error) {
      node.port.postMessage({ type: "dispose" });
      node.port.close();
      node.disconnect();
      throw error;
    }
  }

  private disconnectLayer(layer: Layer) {
    layer.input.disconnect();
    layer.activityGate?.disconnect();
    if (layer.keyShiftNode) {
      layer.keyShiftNode.port.postMessage({ type: "dispose" });
      layer.keyShiftNode.port.close();
      layer.keyShiftNode.disconnect();
      layer.keyShiftNode = null;
    }
  }

  private async createKeyShiftNode(semitones: number, signal: AbortSignal) {
    const context = this.context();
    await ensureLiveStemWorklet(context, this.workletUrl);
    if (this.disposed || signal.aborted) throw new DOMException("Stem correction cancelled.", "AbortError");
    const node = new AudioWorkletNode(context, "waveyard-key-shift", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
          node.port.onmessage = null;
          if (error) reject(error);
          else resolve();
        };
        const abort = () => finish(new DOMException("Stem correction cancelled.", "AbortError"));
        const timer = setTimeout(() => finish(new Error("The donor key processor did not become ready.")), WORKLET_READY_TIMEOUT_MS);
        signal.addEventListener("abort", abort, { once: true });
        node.port.onmessage = (event: MessageEvent<{ type?: string; message?: string }>) => {
          if (event.data.type === "key-ready") finish();
          else if (event.data.type === "error") finish(new Error(event.data.message ?? "Donor key matching failed."));
        };
      });
      node.port.postMessage({ type: "key-shift", semitones });
      return node;
    } catch (error) {
      node.port.postMessage({ type: "dispose" });
      node.port.close();
      node.disconnect();
      throw error;
    }
  }

  private retire(layer: Layer, alreadyFaded = false) {
    this.rememberRecent(layer);
    if (!alreadyFaded) this.ramp(layer.input, 0);
    this.retired.add(layer);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.retired.has(layer)) return;
      this.stop(layer);
      this.disconnectLayer(layer);
      this.retired.delete(layer);
    }, 80);
    this.timers.add(timer);
  }

  private alignedOffset(layer: Layer, position: number) {
    return ((position + layer.beatOffsetSeconds) % layer.duration + layer.duration) % layer.duration;
  }

  private async start(
    layer: Layer,
    channel: Channel,
    activationTime?: number,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (this.disposed) return false;
    const context = this.context();
    const media = recipientClock(channel)!;
    const effectiveRate = Number.isFinite(media.playbackRate) && media.playbackRate > 0
      ? media.playbackRate
      : this.playbackRate;
    const desiredAt = activationTime === undefined ? media.startContextTime ?? undefined
      : Math.max(activationTime, media.startContextTime ?? activationTime);
    const scheduledAt = desiredAt !== undefined && desiredAt > context.currentTime + 0.01 ? desiredAt : undefined;
    const positionAt = (time: number) => media.positionAtContextTime?.(time)
      ?? media.currentTime + (time - context.currentTime) * Math.max(0.01, effectiveRate);
    if (layer.sourceMode === "media" && layer.source && layer.mediaElement) {
      layer.mediaElement.playbackRate = this.playbackRate;
      // Unlike AudioBufferSourceNode, a media element cannot be started at a
      // future AudioContext time. Run it silently from the current recipient
      // position so its clock reaches the snapped position when the gain opens.
      layer.mediaElement.currentTime = this.alignedOffset(layer, media.currentTime);
      if (media.paused || media.ended) {
        layer.mediaElement.pause();
        return false;
      }
      await awaitWithSignal(Promise.resolve(layer.mediaElement.play()), signal);
      return scheduledAt !== undefined;
    }
    if (layer.sourceMode === "worklet" && layer.source) {
      const worklet = layer.source as AudioWorkletNode;
      if (scheduledAt !== undefined && !media.paused && !media.ended) {
        const futurePosition = positionAt(scheduledAt);
        worklet.port.postMessage({
          type: "schedule",
          frame: layer.duration > 0 ? this.alignedOffset(layer, futurePosition) * layer.sampleRate : 0,
          activationFrame: Math.round(scheduledAt * context.sampleRate),
          rate: this.playbackRate,
        });
        return true;
      }
      worklet.port.postMessage({ type: "rate", value: this.playbackRate });
      worklet.port.postMessage({
        type: "seek",
        frame: layer.duration > 0 ? this.alignedOffset(layer, media.currentTime) * layer.sampleRate : 0,
      });
      worklet.port.postMessage({ type: media.paused || media.ended ? "pause" : "play" });
      return false;
    }
    this.stop(layer);
    if (media.paused || media.ended) return false;
    if (!layer.buffer) throw new Error("The prepared live stem audio is no longer available.");
    if (this.pitchPreserving) {
      const pcmBytes = audioBufferPcmBytes(layer.buffer);
      const additionalPcmBytes = [...this.layers.values()].includes(layer) ? 0 : pcmBytes;
      this.assertPitchLockMemoryBudget(additionalPcmBytes);
      const futurePosition = scheduledAt === undefined
        ? media.currentTime
        : positionAt(scheduledAt);
      const offset = layer.duration > 0
        ? this.alignedOffset(layer, futurePosition) * layer.sampleRate
        : 0;
      const source = await this.createWorkletSource(
        layer.buffer, layer.input, offset, scheduledAt === undefined, true, additionalPcmBytes, scheduledAt,
      );
      if (this.disposed) {
        this.stopEngine(source, "worklet");
        return false;
      }
      layer.source = source;
      layer.sourceMode = "worklet";
      layer.pcmBytes = audioBufferPcmBytes(layer.buffer);
      this.discardRecent(this.preparedKey(layer.url, layer.tempoStretchRatio));
      layer.buffer = null;
      if (scheduledAt !== undefined && context.currentTime < scheduledAt) return true;
      if (activationTime !== undefined) {
        const currentOffset = layer.duration > 0
          ? this.alignedOffset(layer, media.currentTime) * layer.sampleRate
          : 0;
        source.port.postMessage({ type: "seek", frame: currentOffset });
        source.port.postMessage({ type: media.paused || media.ended ? "pause" : "play" });
      }
      return false;
    }
    const source = context.createBufferSource();
    source.buffer = layer.buffer;
    source.playbackRate.setValueAtTime(this.playbackRate, context.currentTime);
    // Short donors repeat without ending or resetting the recipient's clock.
    source.loop = true;
    source.connect(layer.input);
    const futurePosition = scheduledAt === undefined
      ? media.currentTime
      : positionAt(scheduledAt);
    source.start(scheduledAt ?? 0, this.alignedOffset(layer, futurePosition));
    layer.source = source;
    layer.sourceMode = "buffer";
    return scheduledAt !== undefined;
  }

  private reportAudible(layer: Layer) {
    const timing = layer.timing;
    if (!timing) return;
    if (!("source" in timing)) {
      this.onTiming?.({
        assetUrl: layer.url,
        ...(layer.fittedGain === 1 ? {} : { fittedGain: layer.fittedGain }),
        selectionToAudibleMs: Math.max(0, performance.now() - timing.selectedAt),
        source: "buffer",
        downloadMs: timing.downloadMs,
        decodeMs: timing.decodeMs,
        tempoMatchMs: timing.tempoMatchMs,
        tempoStretchRatio: layer.tempoStretchRatio,
        reusedPreparedBuffer: timing.reusedPreparedBuffer,
        beatOffsetSeconds: layer.beatOffsetSeconds,
        transferBytes: timing.transferBytes,
      });
      layer.timing = null;
      return;
    }
    this.onTiming?.({
      assetUrl: layer.url,
      ...(layer.fittedGain === 1 ? {} : { fittedGain: layer.fittedGain }),
      selectionToAudibleMs: Math.max(0, performance.now() - timing.selectedAt),
      source: "stream",
      downloadMs: null,
      decodeMs: null,
      tempoMatchMs: null,
      tempoStretchRatio: layer.tempoStretchRatio,
      reusedPreparedBuffer: false,
      beatOffsetSeconds: layer.beatOffsetSeconds,
      transferBytes: null,
    });
    layer.timing = null;
  }

  private preparedKey(url: string, tempoStretchRatio: number, fittedBass = false) {
    return `${url}\u0000${tempoStretchRatio.toFixed(4)}${fittedBass ? ":bass" : ""}`;
  }

  private discardRecent(key: string) {
    const recent = this.recent.get(key);
    if (!recent) return;
    clearTimeout(recent.timer);
    this.recent.delete(key);
    this.recentBytes -= recent.bytes;
  }

  private discardPrefetchedAsset(url: string, abort = false) {
    const asset = this.prefetchedAssets.get(url);
    if (!asset) return;
    this.prefetchedAssets.delete(url);
    clearTimeout(asset.timer);
    this.prefetchedAssetBytes -= asset.byteLength;
    if (abort) asset.controller.abort();
  }

  private async fetchAssetBytes(url: string, signal: AbortSignal) {
    if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");

    let request = this.inFlightAssets.get(url);
    if (!request) {
      const controller = new AbortController();
      const entry: InFlightAsset = {
        controller,
        promise: Promise.resolve(new ArrayBuffer(0)),
        consumers: 0,
        shared: false,
        settled: false,
      };
      entry.promise = fetch(url, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`Stem download failed (${response.status}).`);
          const bytes = await response.arrayBuffer();
          if (controller.signal.aborted) {
            throw new DOMException("Stem preparation was cancelled.", "AbortError");
          }
          return bytes;
        })
        .finally(() => {
          entry.settled = true;
          if (this.inFlightAssets.get(url) === entry) this.inFlightAssets.delete(url);
        });
      this.inFlightAssets.set(url, entry);
      request = entry;
    }

    request.consumers += 1;
    if (request.consumers > 1) request.shared = true;
    let onAbort: (() => void) | undefined;
    try {
      const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        onAbort = () => reject(new DOMException("Stem preparation was cancelled.", "AbortError"));
        signal.addEventListener("abort", onAbort, { once: true });
        if (signal.aborted) onAbort();
        request!.promise.then(resolve, reject);
      });
      if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
      // decodeAudioData may detach its input. Coalesced consumers need private
      // copies so a decode cannot corrupt bytes retained by the prefetch cache.
      return request.shared ? bytes.slice(0) : bytes;
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
      request.consumers -= 1;
      if (request.consumers === 0 && !request.settled && this.inFlightAssets.get(url) === request) {
        request.controller.abort();
      }
    }
  }

  private async readAssetBytes(url: string, signal: AbortSignal) {
    if (this.assetPool) {
      try {
        return await this.assetPool.readBytes(url, signal);
      } catch (error) {
        const status = error instanceof Error
          ? /^Audio asset download failed \((\d+)\)\.$/.exec(error.message)?.[1]
          : undefined;
        if (status) throw new Error(`Stem download failed (${status}).`);
        throw error;
      }
    }
    const prefetched = this.prefetchedAssets.get(url);
    if (prefetched) {
      // Refresh LRU order but keep the original expiry; repeated reads must not
      // pin compressed audio in memory indefinitely.
      this.prefetchedAssets.delete(url);
      this.prefetchedAssets.set(url, prefetched);
      try {
        const bytes = await prefetched.promise;
        if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
        // decodeAudioData may detach the input, so cached bytes need a private copy.
        return bytes.slice(0);
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    return this.fetchAssetBytes(url, signal);
  }

  /** Download compressed bytes only for a likely next donor. */
  preloadAsset(url: string) {
    if (this.disposed) return Promise.resolve();
    if (this.assetPool) return this.assetPool.preload(url);
    const existing = this.prefetchedAssets.get(url);
    if (existing) return existing.promise.then(() => undefined);

    while (this.prefetchedAssets.size >= MAX_PREFETCHED_ASSETS) {
      const oldestUrl = this.prefetchedAssets.keys().next().value as string | undefined;
      if (oldestUrl === undefined) break;
      this.discardPrefetchedAsset(oldestUrl, true);
    }

    const controller = new AbortController();
    let entry!: PrefetchedAsset;
    const timer = setTimeout(() => {
      if (this.prefetchedAssets.get(url) === entry) this.discardPrefetchedAsset(url, true);
    }, PREFETCHED_ASSET_TTL_MS);
    const promise = this.fetchAssetBytes(url, controller.signal).then((bytes) => {
      if (this.prefetchedAssets.get(url) !== entry) return bytes;
      if (bytes.byteLength > MAX_PREFETCHED_ASSET_BYTES) {
        this.discardPrefetchedAsset(url);
        return bytes;
      }
      while (this.prefetchedAssetBytes + bytes.byteLength > MAX_PREFETCHED_ASSET_BYTES) {
        const oldestUrl = [...this.prefetchedAssets.keys()].find((candidate) => candidate !== url);
        if (oldestUrl === undefined) break;
        this.discardPrefetchedAsset(oldestUrl, true);
      }
      entry.byteLength = bytes.byteLength;
      this.prefetchedAssetBytes += bytes.byteLength;
      return bytes;
    }).catch((error: unknown) => {
      if (this.prefetchedAssets.get(url) === entry) this.discardPrefetchedAsset(url);
      throw error;
    });
    entry = { controller, promise, timer, byteLength: 0 };
    this.prefetchedAssets.set(url, entry);
    return promise.then(() => undefined);
  }

  private rememberRecent(layer: Layer) {
    // A rendered bass is specific to the requested pitch, never cache it as dry audio.
    if (layer.renderedPitch) return;
    const key = this.preparedKey(layer.url, layer.tempoStretchRatio);
    this.discardRecent(key);
    if (!layer.buffer) return;
    const bytes = layer.buffer.length * layer.buffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
    // Keep oversized audio available to its live layer, but don't retain it
    // after that layer is replaced.
    if (bytes > MAX_RECENT_STEM_BYTES) return;
    while (
      this.recent.size >= MAX_RECENT_STEMS ||
      this.recentBytes + bytes > MAX_RECENT_STEM_BYTES
    ) {
      const oldestKey = this.recent.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.discardRecent(oldestKey);
    }

    const entry: RecentStem = {
      buffer: layer.buffer,
      bytes,
      expiresAt: performance.now() + RECENT_STEM_TTL_MS,
      timer: setTimeout(() => {
        if (this.recent.get(key) === entry) this.discardRecent(key);
      }, RECENT_STEM_TTL_MS),
    };
    this.recent.set(key, entry);
    this.recentBytes += bytes;
  }

  private getRecentBuffer(key: string, selectedAt: number): PreparedAudio | null {
    const recent = this.recent.get(key);
    if (!recent) return null;
    if (recent.expiresAt <= performance.now()) {
      this.discardRecent(key);
      return null;
    }
    // A read makes the buffer recently used, but does not extend its fixed TTL.
    this.recent.delete(key);
    this.recent.set(key, recent);
    return {
      buffer: recent.buffer,
      selectedAt,
      downloadMs: 0,
      decodeMs: 0,
      tempoMatchMs: 0,
      transferBytes: 0,
      reusedPreparedBuffer: true,
    };
  }

  private discardPrepared(key: string, abort: boolean) {
    const prepared = this.prepared.get(key);
    if (!prepared) return;
    this.prepared.delete(key);
    clearTimeout(prepared.timer);
    if (abort) prepared.controller.abort();
  }

  private async prepareBuffer(
    url: string,
    tempoStretchRatio: number,
    signal: AbortSignal,
    selectedAt: number,
    beatGrids?: {
      fittedBass?: boolean;
      donorBeatGridMs?: readonly number[] | null;
      recipientBeatGridMs?: readonly number[] | null;
    },
  ): Promise<PreparedAudio> {
    const downloadStartedAt = performance.now();
    const bytes = await this.readAssetBytes(url, signal);
    const downloadMs = performance.now() - downloadStartedAt;
    // decodeAudioData may detach its input buffer, so keep the transfer size
    // before handing the bytes to the browser decoder.
    const transferBytes = bytes.byteLength;
    if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
    if (transferBytes > LIVE_STEM_MAX_DOWNLOAD_BYTES) {
      throw new Error(
        `This donor stem is ${(transferBytes / MEBIBYTE).toFixed(1)} MiB, above the ${LIVE_STEM_MAX_DOWNLOAD_BYTES / MEBIBYTE} MiB live-swap limit. Shorten or compress the stem before swapping live.`,
      );
    }
    const ctx = this.context();
    if (this.pitchPreserving) {
      const estimatedPcmBytes = estimateDecodedWavPcmBytes(bytes, ctx.sampleRate, tempoStretchRatio);
      if (estimatedPcmBytes !== null) {
        this.assertPitchLockMemoryBudget(estimatedPcmBytes);
      }
    }
    const decodeStartedAt = performance.now();
    let decoded: AudioBuffer;
    try {
      decoded = await ctx.decodeAudioData(bytes);
      if (!(decoded.duration > 0)) throw new Error("The donor stem has no playable audio.");
    } catch (error) {
      // A successful HTTP response may still contain corrupt audio. Do not pin
      // that response in the compressed cache for every subsequent retry.
      this.assetPool?.invalidateBytes(url, bytes);
      if (!this.assetPool) this.discardPrefetchedAsset(url);
      throw error;
    }
    const decodeMs = performance.now() - decodeStartedAt;
    if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
    const donorRmsDbfs = measureAudioBufferRmsDbfs(decoded);
    if (donorRmsDbfs !== null && donorRmsDbfs < LIVE_STEM_MIN_DONOR_RMS_DBFS) {
      const level = Number.isFinite(donorRmsDbfs) ? `${donorRmsDbfs.toFixed(1)} dBFS` : "silence";
      throw new Error(`The donor stem is nearly silent (${level}); its separation may have failed.`);
    }
    let buffer = decoded;
    let tempoMatchMs = 0;
    if (Math.abs(tempoStretchRatio - 1) >= 0.001) {
      const tempoMatchStartedAt = performance.now();
      const timeMap = buildLiveStemBeatTimeMap({
        donorBeatGridMs: beatGrids?.donorBeatGridMs,
        recipientBeatGridMs: beatGrids?.recipientBeatGridMs,
        donorFrames: decoded.length,
        sampleRate: decoded.sampleRate,
        nominalRatio: tempoStretchRatio,
      }) ?? undefined;
      buffer = await this.stretchBuffer(ctx, decoded, tempoStretchRatio, signal, timeMap, beatGrids?.fittedBass);
      tempoMatchMs = performance.now() - tempoMatchStartedAt;
    }
    if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
    if (!(buffer.duration > 0)) throw new Error("The donor stem has no playable audio.");
    return {
      buffer,
      selectedAt,
      downloadMs,
      decodeMs,
      tempoMatchMs,
      transferBytes,
      reusedPreparedBuffer: false,
    };
  }

  /**
   * Opt-in progressive path: validate only the bounded PCM16 header first,
   * then prove the browser media pipeline can load and play the same URL.
   * No sample-body range is fetched or decoded here; HTML media owns streaming.
   */
  private async prepareStreamCandidate(
    url: string,
    signal: AbortSignal,
  ): Promise<StreamCandidate> {
    const reader = await openPcm16WavRangeReader(url, { signal });
    if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
    const duration = reader.header.dataBytes / reader.header.blockAlign / reader.header.sampleRate;
    if (!(duration > 0) || !Number.isFinite(duration)) {
      throw new Error("The PCM16 WAV donor has no playable audio.");
    }
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      throw new Error("HTML audio streaming is unavailable.");
    }
    const element = document.createElement("audio");
    element.preload = "auto";
    element.loop = true;
    // This readiness probe runs before the element is connected to the
    // WebAudio gain graph, so keep its direct media output silent.
    element.muted = true;
    element.src = url;
    try {
      await new Promise<void>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout>;
        const cleanup = () => {
          clearTimeout(timer);
          element.removeEventListener("canplay", ready);
          element.removeEventListener("error", failed);
          signal.removeEventListener("abort", aborted);
        };
        const ready = () => {
          if (!(element.duration > 0) || !Number.isFinite(element.duration)) {
            cleanup();
            reject(new Error("The browser could not determine donor stream duration."));
            return;
          }
          cleanup();
          resolve();
        };
        const failed = () => {
          cleanup();
          reject(new Error("The browser could not load the donor media stream."));
        };
        const aborted = () => {
          cleanup();
          reject(new DOMException("Stem preparation was cancelled.", "AbortError"));
        };
        timer = setTimeout(() => {
          cleanup();
          reject(new Error("The donor media stream did not become ready."));
        }, STREAM_READY_TIMEOUT_MS);
        element.addEventListener("canplay", ready, { once: true });
        element.addEventListener("error", failed, { once: true });
        signal.addEventListener("abort", aborted, { once: true });
        if (signal.aborted) aborted();
        else if (element.readyState >= 3) ready();
      });
      // Check playability before the caller creates/replaces a layer. The
      // candidate is not connected to the audible graph during this probe.
      const result = element.play();
      if (result && typeof result.then === "function") await awaitWithSignal(result, signal);
      element.pause();
      element.muted = false;
      if (signal.aborted) throw new DOMException("Stem preparation was cancelled.", "AbortError");
      return { element, duration, sampleRate: reader.header.sampleRate };
    } catch (error) {
      element.pause();
      element.removeAttribute("src");
      element.load();
      throw error;
    }
  }

  private discardStreamCandidate(candidate: StreamCandidate | null) {
    if (!candidate) return;
    candidate.element.pause();
    candidate.element.removeAttribute("src");
    candidate.element.load();
  }

  /**
   * Warm the selected donor while its session change is being saved. The
   * decoded (and, when needed, tempo-matched) buffer is short-lived and never
   * becomes audible until replace() installs it.
   */
  preload(url: string, tempoStretchRatio = 1, selectedAt = performance.now(), fittedBass = false, recipientId?: string): Promise<void> {
    if (!Number.isFinite(tempoStretchRatio) || tempoStretchRatio < 0.5 || tempoStretchRatio > 2) {
      return Promise.reject(new Error("The live stem tempo ratio must be between 0.5× and 2×."));
    }
    if (this.disposed) return Promise.resolve();
    // A paused deck can already own this vocal. Its next sync reuses
    // that layer, so preparing a second copy would only delay Play.
    if (recipientId && !fittedBass) {
      const pending = this.pending.get(recipientId);
      // Pause can re-render the deck before the reschedule promise settles.
      // Only a fully prepared passage can stand in for the installed layer.
      const ready = pending && !pending.controller.signal.aborted
        ? pending.preparedPassage
        : this.layers.get(recipientId);
      if (ready?.savedPassageStartSeconds !== undefined && ready.url === url
        && ready.tempoStretchRatio === tempoStretchRatio) return Promise.resolve();
    }
    const key = this.preparedKey(url, tempoStretchRatio, fittedBass);
    if (this.getRecentBuffer(key, selectedAt)) return Promise.resolve();
    const existing = this.prepared.get(key);
    if (existing) return existing.promise.then(() => undefined);

    while (this.prepared.size >= MAX_PREPARED_STEMS) {
      const oldestKey = this.prepared.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      this.discardPrepared(oldestKey, true);
    }

    const controller = new AbortController();
    let entry!: PreparedStem;
    const promise = this.prepareBuffer(url, tempoStretchRatio, controller.signal, selectedAt, { fittedBass }).catch((error: unknown) => {
      if (this.prepared.get(key) === entry) this.discardPrepared(key, false);
      throw error;
    });
    const timer = setTimeout(() => {
      if (this.prepared.get(key) === entry) this.discardPrepared(key, true);
    }, PREPARED_STEM_TTL_MS);
    entry = { controller, timer, promise };
    this.prepared.set(key, entry);
    return promise.then(() => undefined);
  }

  private async getPreparedBuffer(
    url: string,
    tempoStretchRatio: number,
    signal: AbortSignal,
    selectedAt: number,
    beatGrids?: {
      fittedBass?: boolean;
      donorBeatGridMs?: readonly number[] | null;
      recipientBeatGridMs?: readonly number[] | null;
    },
  ) {
    const hasBeatMap = Boolean(
      Math.abs(tempoStretchRatio - 1) >= 0.001
      && beatGrids?.donorBeatGridMs && beatGrids.donorBeatGridMs.length >= 4
      && beatGrids?.recipientBeatGridMs && beatGrids.recipientBeatGridMs.length >= 4,
    );
    const key = hasBeatMap
      ? `${this.preparedKey(url, tempoStretchRatio, beatGrids?.fittedBass)}:bm:${beatGrids!.donorBeatGridMs!.length}:${beatGrids!.recipientBeatGridMs!.length}`
      : this.preparedKey(url, tempoStretchRatio, beatGrids?.fittedBass);
    const prepared = this.prepared.get(key);
    if (!prepared) {
      const recent = this.getRecentBuffer(key, selectedAt);
      return recent ?? this.prepareBuffer(url, tempoStretchRatio, signal, selectedAt, beatGrids);
    }

    // A live replacement now owns the warm operation. Cancelling that swap
    // also stops its download or tempo worker, rather than leaving work behind.
    this.discardPrepared(key, false);
    const abortPrepared = () => prepared.controller.abort();
    signal.addEventListener("abort", abortPrepared, { once: true });
    if (signal.aborted) abortPrepared();
    try {
      return { ...await prepared.promise, selectedAt, reusedPreparedBuffer: true };
    } finally {
      signal.removeEventListener("abort", abortPrepared);
    }
  }

  async replace(
    id: string,
    url: string | null,
    tempoStretchRatio = 1,
    selectedAt = performance.now(),
    beatOffsetSeconds = 0,
    keyShiftSemitones = 0,
    options: LiveStemSwapOptions = {},
  ): Promise<void | false | LiveStemSwapResult> {
    if (!Number.isFinite(beatOffsetSeconds)) throw new Error("The donor beat offset must be finite.");
    if (!Number.isInteger(keyShiftSemitones) || Math.abs(keyShiftSemitones) > 11) throw new Error("The donor key correction must be an integer from -11 to +11.");
    if (url && (!Number.isFinite(tempoStretchRatio) || tempoStretchRatio < 0.5 || tempoStretchRatio > 2)) {
      throw new Error("The live stem tempo ratio must be between 0.5× and 2×.");
    }
    if (this.disposed) return false;
    const fittedGain = Number.isFinite(options.fittedGain)
      ? Math.max(10 ** (-4 / 20), Math.min(10 ** (2 / 20), options.fittedGain!)) : 1;
    const passage = options.savedPassageStartSeconds;
    // Crossing a saved cue changes how the UI would start a fresh player,
    // not which route the current player already has in flight. Keep its
    // source and gain ramps alive even if a render now asks to resume it.
    const timingIdentity = typeof passage === "number" && Number.isFinite(passage) && passage >= 0
      ? `passage:${passage}`
      : `${options.snapRequested === true ? 1 : 0}:${options.resolveActivationTime ? "dynamic" : (options.activationTime ?? "")}`;
    const key = url
      ? `${this.preparedKey(url, tempoStretchRatio)}:${beatOffsetSeconds}:${keyShiftSemitones}:${fittedGain}:${timingIdentity}:${options.progressiveLiveDonor === true ? "stream" : "buffer"}`
      : options.snapRequested === true
        ? `restore:1:${options.resolveActivationTime ? "dynamic" : (options.activationTime ?? "")}`
        : "";
    const currentPending = this.pending.get(id);
    if (key && currentPending?.key === key) return currentPending.promise;
    currentPending?.controller.abort();
    this.pending.delete(id);
    const previous = this.layers.get(id);
    if (!url) {
      if (!previous) return;
      if (!options.snapRequested) {
        this.layers.delete(id);
        const channel = this.channel(id);
        if (channel) this.rampNativeAt(id, channel.inputGain, 1, this.context().currentTime, {});
        this.retire(previous);
        return;
      }
      const operation: PendingSwap = {
        key,
        controller: new AbortController(),
        promise: Promise.resolve(false),
      };
      operation.promise = this.installRestore(id, previous, operation, options);
      this.pending.set(id, operation);
      return operation.promise;
    }
    if (previous?.url === url && Math.abs(previous.tempoStretchRatio - tempoStretchRatio) < 0.001
      && previous.beatOffsetSeconds === beatOffsetSeconds && previous.keyShiftSemitones === keyShiftSemitones) {
      previous.recipientDrumRests = options.recipientDrumRests ?? null;
      if (previous.savedPassageStartSeconds !== passage) {
        previous.savedPassageStartSeconds = passage;
        this.sync([id]);
      }
      if (previous.fittedGain !== fittedGain) {
        previous.fittedGain = fittedGain;
        this.ramp(previous.input, fittedGain);
      }
      return;
    }
    const operation: PendingSwap = {
      controller: new AbortController(),
      key,
      activationTime: options.activationTime ?? undefined,
      promise: Promise.resolve(),
    };
    this.pending.set(id, operation);
    operation.promise = this.installReplacement(
      id, url, tempoStretchRatio, selectedAt, previous, operation, beatOffsetSeconds, keyShiftSemitones, options, fittedGain,
    );
    return operation.promise;
  }

  /** Stop only the preparation, never the currently audible layer or its clock. */
  cancelPending(id: string) {
    const operation = this.pending.get(id);
    if (operation?.activationTime !== undefined && this.context().currentTime >= operation.activationTime) {
      // The source and gain automation have already crossed their scheduled
      // audio boundary; a later cancel must be handled as a new replacement.
      return;
    }
    operation?.controller.abort();
    if (operation && this.pending.get(id) === operation) this.pending.delete(id);
  }

  private async installReplacement(
    id: string,
    url: string,
    tempoStretchRatio: number,
    selectedAt: number,
    previous: Layer | undefined,
    operation: PendingSwap,
    beatOffsetSeconds: number,
    keyShiftSemitones: number,
    options: LiveStemSwapOptions,
    fittedGain: number,
  ): Promise<void | false | LiveStemSwapResult> {
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    let armDeadline: (milliseconds: number) => void;
    let replacementInput: GainNode | null = null;
    let replacementKeyNode: AudioWorkletNode | null = null;
    let replacementLayer: Layer | null = null;
    let streamCandidate: StreamCandidate | null = null;
    let activationChannel: Channel | null = null;
    let scheduledPrevious: Layer | undefined;
    let scheduledAt: number | undefined;
    let snapResult: LiveStemSwapResult["snap"] | null = null;
    try {
      const deadline = new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(new DOMException("Live stem preparation was cancelled.", "AbortError"));
        operation.controller.signal.addEventListener("abort", onAbort, { once: true });
        armDeadline = (milliseconds) => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            timedOut = true;
            operation.controller.abort();
            reject(new LiveStemSwitchTimeoutError());
          }, milliseconds);
        };
        armDeadline(LIVE_STEM_SWITCH_TIMEOUT_MS);
      });
      const streamEligible = options.progressiveLiveDonor === true
        && Math.abs(tempoStretchRatio - 1) < 0.001
        && !this.pitchPreserving
        && keyShiftSemitones === 0;
      if (streamEligible) {
        try {
          streamCandidate = await Promise.race([
            this.prepareStreamCandidate(url, operation.controller.signal),
            deadline,
          ]);
        } catch (error) {
          if (operation.controller.signal.aborted) throw error;
          // Range rejection, unsupported media, and stream readiness failures
          // all preserve the existing full-buffer preparation path.
          streamCandidate = null;
        }
      }
      const renderBass = options.fitBassPitch === true && keyShiftSemitones !== 0;
      const pitchFactor = renderBass ? 2 ** (keyShiftSemitones / 12) : 1;
      const preparedRatio = renderBass
        ? fittedBassPreparationRatio(tempoStretchRatio, keyShiftSemitones)
        : tempoStretchRatio;
      // A and B have independent gain, transport and worklet state. The
      // immutable rendered samples can be reused without another download,
      // stretch or bass render. Never retain a buffer after both decks close.
      let comparisonBuffer: AudioBuffer | null = null;
      if (options.compareLead) {
        for (const owner of pitchLockBudgetOwners.get(this.context()) ?? []) {
          if (owner === this || owner.disposed || owner.assetPool !== this.assetPool) continue;
          const layer = owner.layers.get(id);
          if (layer?.buffer && layer.url === url && layer.tempoStretchRatio === tempoStretchRatio
            && layer.beatOffsetSeconds === beatOffsetSeconds && layer.keyShiftSemitones === keyShiftSemitones
            && layer.renderedPitch === renderBass && sameBeatGrid(layer.donorGrid, options.donorBeatGridMs)
            && sameBeatGrid(layer.recipientGrid, options.recipientBeatGridMs) && recipientClock(owner.channel(id))?.paused) {
            comparisonBuffer = layer.buffer;
            break;
          }
        }
      }
      const retainedBuffer = comparisonBuffer ?? (!renderBass && !previous?.renderedPitch && previous?.url === url
        && previous.tempoStretchRatio === tempoStretchRatio ? previous.buffer : null);
      let prepared: PreparedAudio | null = streamCandidate ? null : await Promise.race([
        retainedBuffer ? Promise.resolve({
          buffer: retainedBuffer, selectedAt, downloadMs: 0, decodeMs: 0,
          tempoMatchMs: 0, transferBytes: 0, reusedPreparedBuffer: true,
        }) : this.getPreparedBuffer(url, preparedRatio, operation.controller.signal, selectedAt, {
          fittedBass: renderBass,
          donorBeatGridMs: options.donorBeatGridMs,
          recipientBeatGridMs: options.recipientBeatGridMs,
        }),
        deadline,
      ]);
      if (operation.controller.signal.aborted || this.pending.get(id) !== operation) return false;
      if (renderBass && prepared && !comparisonBuffer) {
        // Use the existing WSOLA pass for the combined ratio. Resample back
        // to the requested duration once, with no moving delay-line modulation.
        const input = prepared.buffer;
        // The preparer bypasses WSOLA inside ±0.1%. Preserve the
        // original frame mapping even inside that bypass band.
        const rate = Math.abs(preparedRatio - 1) < 0.001 ? 1 / tempoStretchRatio : pitchFactor;
        const frames = Math.round(input.length / rate);
        if (frames * input.numberOfChannels * 4 > LIVE_STEM_MAX_DOWNLOAD_BYTES) {
          throw new Error("This bass passage exceeds the live pitch render budget.");
        }
        const render = new OfflineAudioContext(input.numberOfChannels, frames, input.sampleRate);
        const reader = render.createBufferSource();
        reader.buffer = input;
        reader.playbackRate.value = rate;
        reader.connect(render.destination);
        reader.start();
        const started = performance.now();
        const buffer = await Promise.race([render.startRendering(), deadline]);
        prepared = { ...prepared, buffer, tempoMatchMs: prepared.tempoMatchMs + performance.now() - started };
      } else if (!renderBass && keyShiftSemitones !== 0) {
        replacementKeyNode = await this.createKeyShiftNode(keyShiftSemitones, operation.controller.signal);
      }
      if (operation.controller.signal.aborted || this.pending.get(id) !== operation || this.disposed) {
        throw new DOMException("Stem correction cancelled.", "AbortError");
      }
      const ctx = this.context();
      this.registerPitchBudgetOwner(ctx);
      const channel = this.channel(id);
      if (!channel) throw new Error("The receiving stem is no longer loaded.");
      activationChannel = channel;
      const input = ctx.createGain();
      const activityGate = options.preserveRecipientDrumRests === true ? ctx.createGain() : null;
      replacementInput = input;
      if (activityGate) activityGate.gain.value = 1;
      input.gain.value = 0;
      input.connect(replacementKeyNode ?? activityGate ?? channel.gain);
      replacementKeyNode?.connect(activityGate ?? channel.gain);
      activityGate?.connect(channel.gain);
      let streamSource: MediaElementAudioSourceNode | null = null;
      if (streamCandidate) {
        try {
          streamSource = ctx.createMediaElementSource(streamCandidate.element);
          streamSource.connect(input);
        } catch {
          streamSource?.disconnect();
          streamSource = null;
          this.discardStreamCandidate(streamCandidate);
          streamCandidate = null;
        }
      }
      const installedBuffer = prepared?.buffer ?? null;
      if (!streamCandidate && !installedBuffer) {
        // createMediaElementSource can be unavailable even after media readiness;
        // fall back before touching the currently audible layer.
        const fallback = await Promise.race([
          this.getPreparedBuffer(url, preparedRatio, operation.controller.signal, selectedAt, {
            fittedBass: renderBass,
            donorBeatGridMs: options.donorBeatGridMs,
            recipientBeatGridMs: options.recipientBeatGridMs,
          }),
          deadline,
        ]);
        prepared = fallback;
      }
      const layer: Layer = {
        channelId: id,
        savedPassageStartSeconds: options.savedPassageStartSeconds,
        url,
        tempoStretchRatio,
        beatOffsetSeconds,
        keyShiftSemitones,
        keyShiftNode: replacementKeyNode,
        renderedPitch: renderBass,
        donorGrid: options.donorBeatGridMs,
        recipientGrid: options.recipientBeatGridMs,
        buffer: prepared?.buffer ?? null,
        pcmBytes: prepared ? audioBufferPcmBytes(prepared.buffer) : 0,
        duration: streamCandidate?.duration ?? prepared!.buffer.duration,
        sampleRate: streamCandidate?.sampleRate ?? prepared!.buffer.sampleRate,
        input,
        fittedGain,
        activityGate,
        activityGateTarget: 1,
        preserveRecipientDrumRests: options.preserveRecipientDrumRests === true,
        recipientDrumRests: options.recipientDrumRests ?? null,
        quietSince: null,
        referenceRms: 0,
        lastActivityTime: null,
        lastRecipientPosition: null,
        activityScratch: new Float32Array(channel.sourceAnalyser?.fftSize ?? 2048),
        source: streamSource,
        sourceMode: streamSource ? "media" : null,
        mediaElement: streamCandidate?.element ?? null,
        timing: streamCandidate
          ? { selectedAt, source: "stream" }
          : prepared,
      };
      replacementLayer = layer;
      scheduledPrevious = previous;
      while (true) {
        if (options.snapRequested) snapResult = "unavailable";
        // Only an already armed handoff can resume this way. On initial
        // preparation the resolver must still reject a genuinely missed cue.
        const media = recipientClock(channel)!;
        const resumeSaved = scheduledAt !== undefined && layer.savedPassageStartSeconds !== undefined
          && (media.paused || media.ended || media.currentTime >= layer.savedPassageStartSeconds);
        const resolved = options.snapRequested && !resumeSaved
          ? (options.resolveActivationTime ? options.resolveActivationTime() : options.activationTime)
          : undefined;
        const requestedActivation = typeof resolved === "number" && Number.isFinite(resolved)
          ? resolved
          : undefined;
        scheduledAt = requestedActivation !== undefined && requestedActivation > ctx.currentTime + 0.01
          ? requestedActivation
          : undefined;
        if (resumeSaved) {
          operation.activationTime = undefined;
          snapResult = media.paused || media.ended ? "paused" : null;
        } else if (options.snapRequested && requestedActivation !== undefined && scheduledAt === undefined) {
          snapResult = "missed";
        } else if (scheduledAt !== undefined) {
          snapResult = "scheduled";
          operation.activationTime = scheduledAt;
        } else {
          operation.activationTime = undefined;
        }
        const scheduled = await this.start(layer, channel, scheduledAt, operation.controller.signal);
        if (scheduledAt !== undefined && !scheduled) {
          const paused = media.paused || media.ended;
          scheduledAt = undefined;
          operation.activationTime = undefined;
          snapResult = paused ? "paused" : "missed";
        }
        if (this.disposed || operation.controller.signal.aborted || this.pending.get(id) !== operation) {
          this.stop(layer);
          this.disconnectLayer(layer);
          replacementLayer = null;
          replacementKeyNode = null;
          replacementInput = null;
          return false;
        }
        const activation = scheduledAt ?? ctx.currentTime;
        this.rampAt(input, layer.fittedGain, activation);
        this.rampNativeAt(id, channel.inputGain, 0, activation, operation);
        if (scheduledAt !== undefined && previous) this.rampAt(previous.input, 0, activation);
        if (scheduledAt === undefined) break;
        // The donor is already prepared and scheduled. Waiting for a saved
        // phrase is not a download timeout; keep a separate bounded watchdog
        // for a context that stalls before the planned activation.
        const untilActivationMs = Math.min(90_000, Math.max(0, (scheduledAt - ctx.currentTime) * 1_000));
        armDeadline!(untilActivationMs + LIVE_STEM_SWITCH_TIMEOUT_MS);
        if (layer.savedPassageStartSeconds !== undefined) operation.preparedPassage = layer;
        const outcome = await this.waitForAudioTime(ctx, scheduledAt, operation.controller.signal, (trigger) => {
          operation.reschedule = trigger;
        });
        operation.reschedule = undefined;
        if (outcome === "reached") break;
        // The user sought or changed playback speed before the boundary arrived.
        // Cancel the stale future start and ramps, then re-plan on the live clock.
        const now = ctx.currentTime;
        this.cancelFutureRamp(input, now, 0);
        this.cancelNative(id, channel.inputGain, now, undefined, operation);
        if (previous) this.cancelFutureRamp(previous.input, now);
        if (layer.sourceMode === "buffer") this.stop(layer);
        else if (layer.sourceMode === "media") layer.mediaElement?.pause();
      }
      if (this.disposed || operation.controller.signal.aborted || this.pending.get(id) !== operation) {
        this.cancelFutureRamp(input, ctx.currentTime, 0);
        if (scheduledAt !== undefined) {
          this.cancelNative(id, channel.inputGain, ctx.currentTime, undefined, operation);
          if (previous) this.cancelFutureRamp(previous.input, ctx.currentTime);
        }
        this.stop(layer);
        this.disconnectLayer(layer);
        replacementLayer = null;
        replacementKeyNode = null;
        replacementInput = null;
        return false;
      }
      this.layers.set(id, layer);
      if (layer.source) this.reportAudible(layer);
      // The installed Layer now owns its media element.
      streamCandidate = null;
      if (previous) this.retire(previous, scheduledAt !== undefined);
      replacementKeyNode = null; // The installed layer owns the processor.
      replacementLayer = null;
      return snapResult === null ? undefined : { installed: true, snap: snapResult };
    } catch (error) {
      this.discardStreamCandidate(streamCandidate);
      if (replacementLayer) {
        const now = this.context().currentTime;
        this.cancelFutureRamp(replacementLayer.input, now, 0);
        if (scheduledAt !== undefined && activationChannel) {
          this.cancelNative(id, activationChannel.inputGain, now, undefined, operation);
          if (scheduledPrevious) this.cancelFutureRamp(scheduledPrevious.input, now);
        }
        this.stop(replacementLayer);
        this.disconnectLayer(replacementLayer);
      }
      replacementInput?.disconnect();
      if (replacementKeyNode) {
        replacementKeyNode.port.postMessage({ type: "dispose" });
        replacementKeyNode.port.close();
        replacementKeyNode.disconnect();
      }
      if (timedOut) throw new LiveStemSwitchTimeoutError();
      if (!operation.controller.signal.aborted) throw error;
      return false;
    } finally {
      clearTimeout(timer);
      if (onAbort) operation.controller.signal.removeEventListener("abort", onAbort);
      if (this.pending.get(id) === operation) this.pending.delete(id);
    }
  }

  private async installRestore(
    id: string,
    previous: Layer,
    operation: PendingSwap,
    options: LiveStemSwapOptions,
  ): Promise<false | LiveStemSwapResult> {
    let scheduledAt: number | undefined;
    let activationChannel: Channel | null = null;
    try {
      const ctx = this.context();
      const channel = this.channel(id);
      if (!channel) {
        this.layers.delete(id);
        this.retire(previous);
        return { installed: true, snap: "unavailable" };
      }
      activationChannel = channel;
      let snapResult: LiveStemSwapResult["snap"] = "unavailable";
      while (true) {
        snapResult = "unavailable";
        const media = recipientClock(channel)!;
        if (media.paused || media.ended) {
          scheduledAt = undefined;
          operation.activationTime = undefined;
          snapResult = "paused";
          break;
        }
        const resolved = options.resolveActivationTime
          ? options.resolveActivationTime()
          : options.activationTime;
        const requestedActivation = typeof resolved === "number" && Number.isFinite(resolved)
          ? resolved
          : undefined;
        scheduledAt = requestedActivation !== undefined && requestedActivation > ctx.currentTime + 0.01
          ? requestedActivation
          : undefined;
        if (requestedActivation !== undefined && scheduledAt === undefined) {
          snapResult = "missed";
          operation.activationTime = undefined;
          break;
        }
        if (scheduledAt === undefined) {
          operation.activationTime = undefined;
          break;
        }
        snapResult = "scheduled";
        operation.activationTime = scheduledAt;
        this.rampNativeAt(id, channel.inputGain, 1, scheduledAt, operation);
        this.rampAt(previous.input, 0, scheduledAt);
        const outcome = await this.waitForAudioTime(ctx, scheduledAt, operation.controller.signal, (trigger) => {
          operation.reschedule = trigger;
        });
        operation.reschedule = undefined;
        if (outcome === "reached") break;
        const now = ctx.currentTime;
        this.cancelNative(id, channel.inputGain, now, undefined, operation);
        this.cancelFutureRamp(previous.input, now);
        scheduledAt = undefined;
      }
      if (this.disposed || operation.controller.signal.aborted || this.pending.get(id) !== operation) {
        if (scheduledAt !== undefined) {
          const now = ctx.currentTime;
          this.cancelNative(id, channel.inputGain, now, undefined, operation);
          this.cancelFutureRamp(previous.input, now);
        }
        return false;
      }
      this.layers.delete(id);
      if (scheduledAt === undefined) this.rampNativeAt(id, channel.inputGain, 1, ctx.currentTime, operation);
      this.retire(previous, scheduledAt !== undefined);
      return { installed: true, snap: snapResult };
    } catch (error) {
      if (scheduledAt !== undefined && activationChannel) {
        const now = this.context().currentTime;
        this.cancelNative(id, activationChannel.inputGain, now, undefined, operation);
        this.cancelFutureRamp(previous.input, now);
      }
      if (!operation.controller.signal.aborted) throw error;
      return false;
    } finally {
      if (this.pending.get(id) === operation) this.pending.delete(id);
    }
  }

  /** Transferring a full stem to a pitch worklet after media.play() misses
   * the opening attack. Load one at a time while the primed deck is paused.
   * sync() will supply the final position and start all ready sources. */
  async preparePausedStart(ids: string[]) {
    if (!this.pitchPreserving || this.disposed) return;
    for (const id of ids) {
      const layer = this.layers.get(id);
      if (!layer?.buffer || layer.source || !recipientClock(this.channel(id))?.paused) continue;
      this.assertPitchLockMemoryBudget();
      const source = await this.createWorkletSource(layer.buffer, layer.input, 0, false, true);
      if (this.disposed || !this.pitchPreserving || this.layers.get(id) !== layer || layer.source
        || !recipientClock(this.channel(id))?.paused) {
        this.stopEngine(source, "worklet");
        if (this.disposed) return;
        throw new Error("The selected stems changed while preparing playback. Try Play again.");
      }
      layer.source = source;
      layer.sourceMode = "worklet";
      this.discardRecent(this.preparedKey(layer.url, layer.tempoStretchRatio));
      layer.buffer = null;
    }
  }

  sync(ids: string[]) {
    if (this.disposed) return;
    this.reschedulePending(ids);
    for (const layer of [...this.retired]) {
      if (!ids.includes(layer.channelId)) continue;
      this.stop(layer);
      this.disconnectLayer(layer);
      this.retired.delete(layer);
    }
    for (const id of ids) {
      const layer = this.layers.get(id);
      const channel = layer && this.channel(id);
      if (layer && channel) {
        // A saved vocal remains installed after its first handoff. On a
        // rewind, keep its prepared buffer but reopen the lead until the
        // original cue. A later seek must also cancel both scheduled fades.
        let activation: number | undefined;
        const cue = layer.savedPassageStartSeconds;
        if (cue !== undefined && Number.isFinite(cue)) {
          const media = recipientClock(channel)!;
          const now = this.context().currentTime;
          const remaining = cue - media.currentTime;
          const waiting = remaining > 0;
          this.cancelNative(id, channel.inputGain, now, waiting ? 1 : 0);
          this.cancelFutureRamp(layer.input, now, waiting ? 0 : layer.fittedGain);
          if (waiting && !media.paused && !media.ended) {
            activation = media.contextTimeAtPosition?.(cue) ?? now + remaining / (media.playbackRate || this.playbackRate);
            this.rampNativeAt(id, channel.inputGain, 0, activation, layer);
            this.rampAt(layer.input, layer.fittedGain, activation);
          }
        }
        void this.start(layer, channel, activation).then(() => {
          if (layer.source) this.reportAudible(layer);
        }).catch(() => undefined);
      }
    }
  }

  pause() {
    this.reschedulePending([...this.pending.keys()]);
    for (const layer of [...this.layers.values(), ...this.retired]) {
      this.pauseLayer(layer);
      layer.quietSince = null;
      layer.lastActivityTime = null;
      layer.lastRecipientPosition = null;
      layer.referenceRms = 0;
      this.setActivityGate(layer, 1);
    }
  }

  remove(id: string) {
    this.pending.get(id)?.controller.abort();
    this.pending.delete(id);
    const layer = this.layers.get(id);
    if (layer) {
      this.stop(layer);
      this.disconnectLayer(layer);
      this.layers.delete(id);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pause();
    for (const id of new Set([...this.layers.keys(), ...this.pending.keys()])) this.remove(id);
    for (const key of this.prepared.keys()) this.discardPrepared(key, true);
    for (const key of this.recent.keys()) this.discardRecent(key);
    for (const key of this.prefetchedAssets.keys()) this.discardPrefetchedAsset(key, true);
    for (const request of this.inFlightAssets.values()) request.controller.abort();
    this.inFlightAssets.clear();
    for (const layer of this.retired) {
      this.stop(layer);
      this.disconnectLayer(layer);
    }
    this.retired.clear();
    for (const cleanup of this.pendingEngineCleanups) cleanup();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.unregisterPitchBudgetOwner();
  }
}
