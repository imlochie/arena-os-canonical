import { sectionMeasurementGrid, type SectionClockCarrier } from "../types/section-clock-witness";
import type { SectionOrdinalClock } from "../studio/section-ordinal-clock";
/**
 * Session-layer pure logic (docs/waveyard-evolution-plan.md P3).
 *
 * Deterministic, Node-testable rules for the SESSION experience: transition
 * configuration + crossfade envelopes, tempo/key compatibility (reusing the
 * engine's own musical primitives — tempoRatioForBpm, normaliseMusicalKey,
 * semitoneShift), beat/bar-aligned transition starts from VERIFIED beat
 * grids (nearestBeat/usableBeatGrid), session advancement, and stem-swap
 * validation. No DOM, no audio, no React — the UI/controller consumes these.
 *
 * Honesty rules: every function states what it does NOT know. Beat alignment
 * is a start-time alignment only (browser clocks are not sample-locked);
 * missing analysis yields explicit "unknown" outcomes, never guesses.
 */

import {
  nearestBeat,
  tempoRatioForBpm,
  usableBeatGrid,
} from "@workspace/arena/lib/waveyard/types/beat-grid";
import { shareStablePulse } from "./live-passage";
import { normaliseMusicalKey, semitoneShift } from "@workspace/arena/lib/waveyard/types/musical-key";
import {
  comparePassageWindowSimilarity,
  parsePassageFingerprint,
  PASSAGE_MATCH_SIMILARITY_THRESHOLD,
  type PassageRollingWindow,
} from "../types/passage-compatibility";
import type { SourceSection } from "../types/source-sections";
import type { IsolatedDrumTempoEvidence } from "../types/drum-analysis";
import {
  proposeGrooveEntryShift,
  type StemGrooveEvidence,
} from "../types/stem-groove";
import { normalizePerformance, type PerformanceSettings } from "./performance";
import { readLeadClockWitness, type LeadClockWitness } from "./lead-clock-witness";
import { hasReliableSessionBeatEvidence, hasReliableSessionDownbeatEvidence } from "../session-dj-controls";

// ------------------------------------------------------------- transitions

export const TRANSITION_MODES = ["manual", "beat", "bar"] as const;
export type TransitionMode = (typeof TRANSITION_MODES)[number];

export type LeadClock = {
  trackId: string;
  start: number;
  offsetMs: number;
  stretch: number;
  /** Undefined is an old copy; null is corrupt evidence and must not replan. */
  witness?: LeadClockWitness | null;
};

export function readLeadClock(value: unknown): LeadClock | null {
  if (!value || typeof value !== "object") return null;
  const { trackId, start, offsetMs, stretch, witness } = value as Partial<LeadClock>;
  if (typeof trackId !== "string" || !trackId || trackId.length > 64
    || typeof start !== "number" || !Number.isFinite(start) || start < 0 || start > 86400
    || typeof offsetMs !== "number" || !Number.isFinite(offsetMs) || Math.abs(offsetMs) > 86400000
    || typeof stretch !== "number" || !(stretch >= .25 && stretch <= 4)) return null;
  const parsed = witness === undefined ? undefined : readLeadClockWitness(witness);
  return { trackId, start, offsetMs, stretch, ...(parsed !== undefined
    ? { witness: parsed?.guest.trackId === trackId ? parsed : null } : {}) };
}

export interface TransitionConfig {
  /** Fixed B clock on an independent blend copy, even when its drums are restored. */
  leadClock?: LeadClock;
  mode: TransitionMode;
  /** Live mute/isolate behavior and fader recall, stored with this track. */
  performance?: PerformanceSettings;
  /** Crossfade length in seconds. 0 = hard cut. */
  crossfadeSeconds: number;
  /** Stems of the OUTGOING track that hold their level for the whole
   * transition and release only at its end (empty = plain crossfade). */
  keepStems: string[];
}

export const MAX_CROSSFADE_SECONDS = 30;

export function normalizeTransitionConfig(raw: unknown): TransitionConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  // Older sessions may still contain the previously exposed but nonfunctional
  // meeting-point mode. Preserve their timing and stem settings while using
  // the supported current-position crossfade behavior.
  const mode: TransitionMode | null = value.mode === "meeting-point"
    ? "manual"
    : TRANSITION_MODES.includes(value.mode as TransitionMode)
      ? value.mode as TransitionMode
      : null;
  if (mode === null) return null;
  const seconds = Number(value.crossfadeSeconds);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > MAX_CROSSFADE_SECONDS) return null;
  const keepStems = Array.isArray(value.keepStems)
    ? [...new Set(value.keepStems.filter((stem): stem is string => typeof stem === "string" && stem.length > 0 && stem.length <= 64))]
    : [];
  const performance = value.performance === undefined ? undefined : normalizePerformance(value.performance);
  if (performance === null) return null;
  const leadClock = readLeadClock(value.leadClock);
  return { mode, crossfadeSeconds: seconds, keepStems, ...(performance ? { performance } : {}),
    ...(leadClock ? { leadClock } : {}) };
}

export function defaultTransitionConfig(): TransitionConfig {
  return { mode: "manual", crossfadeSeconds: 4, keepStems: [] };
}

export function shouldEnableSessionMixCorrection(input: {
  hasCorrectionAsset: boolean;
  isolatedStem: string | null;
  temporaryIsolationActive: boolean;
  levels: Record<string, number>;
}): boolean {
  return input.hasCorrectionAsset
    && input.isolatedStem === null
    && !input.temporaryIsolationActive
    && Object.values(input.levels).length > 0
    && Object.values(input.levels).every((level) => Number.isFinite(level) && Math.abs(level - 1) <= 0.0001);
}

export function sessionMixCorrectionEnvelope(
  volumes: Record<string, number>,
  stemTypes: string[],
): number {
  if (stemTypes.length === 0) return 0;
  const levels = stemTypes.map((stemType) => volumes[stemType] ?? 1);
  if (levels.some((level) => !Number.isFinite(level))) return 0;
  return Math.max(0, Math.min(1, ...levels));
}

/**
 * Linear crossfade envelope. Gains are REAL multipliers applied to the two
 * transports' master gain nodes by the controller.
 *
 *   elapsed <= 0            → { from: 1, to: 0 }        (not started)
 *   0 < elapsed < duration  → equal-power cosine/sine envelope
 *   elapsed >= duration     → { from: 0, to: 1, done }  (transition complete)
 *   duration <= 0           → immediate hard cut
 */
export interface CrossfadeState {
  fromGain: number;
  toGain: number;
  done: boolean;
}

export function crossfadeEnvelope(elapsedSeconds: number, durationSeconds: number): CrossfadeState {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) return { fromGain: 1, toGain: 0, done: false };
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return { fromGain: 0, toGain: 1, done: true }; // hard cut fires the moment the transition triggers
  }
  if (elapsedSeconds === 0) return { fromGain: 1, toGain: 0, done: false };
  const progress = Math.min(1, elapsedSeconds / durationSeconds);
  if (progress >= 1) return { fromGain: 0, toGain: 1, done: true };
  const angle = progress * Math.PI / 2;
  return { fromGain: Math.cos(angle), toGain: Math.sin(angle), done: false };
}

/** Apply one outgoing envelope to every stem while honoring explicit keep choices. */
export function scaleCrossfadeStemVolumes(
  volumes: Record<string, number>,
  keepStems: readonly string[],
  outgoingGain: number,
): Record<string, number> {
  const kept = new Set(keepStems);
  return Object.fromEntries(
    Object.entries(volumes).map(([stemType, volume]) => [
      stemType,
      kept.has(stemType) ? volume : volume * outgoingGain,
    ]),
  );
}

/**
 * Deterministic cancel: the transition stops wherever it is and BOTH decks
 * freeze at their current gains (no snap-back, no jump). The caller applies
 * the frozen gains; the session does not advance.
 */
export function crossfadeCancel(elapsedSeconds: number, durationSeconds: number): CrossfadeState & { advanced: false } {
  const state = crossfadeEnvelope(elapsedSeconds, durationSeconds);
  return { ...state, advanced: false };
}

// -------------------------------------------------------- tempo / key

export interface TempoCompatibility {
  aBpm: number | null;
  bBpm: number | null;
  /** target/source tempo ratio via the engine's tempoRatioForBpm. */
  ratio: number | null;
  compatible: boolean;
  reason: string;
}

const BPM_NEAR_TOLERANCE = 6;
const RATIO_LOCK_TOLERANCE = 0.03;
const LIVE_STEM_AUTO_STRETCH_MIN_RATIO = 0.8;
const LIVE_STEM_AUTO_STRETCH_MAX_RATIO = 1.25;

export const MANUAL_TEMPO_BPM_MIN = 40;
export const MANUAL_TEMPO_BPM_MAX = 300;

/** A user-confirmed tempo is accepted only inside the detector's supported range. */
export function normalizeManualTempoBpm(value: unknown): number | null {
  const bpm = typeof value === "number"
    ? value
    : typeof value === "string" && value.trim() !== ""
      ? Number(value)
      : Number.NaN;
  if (!Number.isFinite(bpm) || bpm < MANUAL_TEMPO_BPM_MIN || bpm > MANUAL_TEMPO_BPM_MAX) return null;
  return Math.round(bpm * 1000) / 1000;
}

/** Deterministic tempo compatibility: near-equal BPMs, or a 0.5×/1×/2× lock. */
export function tempoCompatibility(aBpm: number | null, bBpm: number | null): TempoCompatibility {
  if (aBpm === null || bBpm === null) {
    return { aBpm, bBpm, ratio: null, compatible: false, reason: "Tempo analysis is not complete for both tracks." };
  }
  const ratio = tempoRatioForBpm(bBpm, aBpm);
  if (ratio === null) {
    return { aBpm, bBpm, ratio: null, compatible: false, reason: "Tempo analysis is not complete for both tracks." };
  }
  if (Math.abs(aBpm - bBpm) <= BPM_NEAR_TOLERANCE) {
    return { aBpm, bBpm, ratio, compatible: true, reason: `BPMs are close (${aBpm} → ${bBpm}); ratio ${ratio.toFixed(3)}.` };
  }
  for (const lock of [0.5, 1, 2]) {
    if (Math.abs(ratio - lock) <= RATIO_LOCK_TOLERANCE) {
      return { aBpm, bBpm, ratio, compatible: true, reason: `Double/half tempo lock (ratio ${ratio.toFixed(3)} ≈ ${lock}).` };
    }
  }
  return {
    aBpm, bBpm, ratio, compatible: false,
    reason: `Tempos differ (${aBpm} vs ${bBpm} BPM, ratio ${ratio.toFixed(3)}); a transition will not be beat-locked.`,
  };
}

/** A near-2:1 BPM pair is often a half/double-time analysis choice, not a request to stretch vocals by 2×. */
export function isHalfDoubleTempoPair(
  recipientBpm: number | null,
  donorBpm: number | null,
): boolean {
  const ratio = tempoRatioForBpm(donorBpm ?? NaN, recipientBpm ?? NaN);
  return ratio !== null
    && (Math.abs(ratio - 0.5) <= RATIO_LOCK_TOLERANCE || Math.abs(ratio - 2) <= RATIO_LOCK_TOLERANCE);
}

export interface LiveStemTempoEvidence {
  vocalPulseGrids?: readonly [readonly number[], readonly number[]];
  recipientBpmConfidence: number | null | undefined;
  donorBpmConfidence: number | null | undefined;
  recipientBeatConfidence: number | null | undefined;
  donorBeatConfidence: number | null | undefined;
}

export type LiveTempoAnalysisInput = {
  bpm: number | null;
  bpmConfidence?: number | null;
  beatConfidence?: number | null;
  beatGridMs?: number[] | null;
  isolatedDrumTempo?: IsolatedDrumTempoEvidence | null;
};

export type LiveTempoAnalysisSelection = {
  bpm: number | null;
  bpmConfidence: number | null;
  beatConfidence: number | null;
  beatGridMs: number[] | null;
  evidenceSource: "full-mix" | "isolated-drums";
};

/**
 * Keep isolated-drum timing only when it describes the exact stem asset that
 * is selected in the live mix. A track can have replacement stem versions;
 * track identity alone is not enough to reuse their timing analysis.
 */
export function bindIsolatedDrumTempoToStem<T extends LiveTempoAnalysisInput>(
  analysis: T,
  selectedStemAssetId: string | null | undefined,
): Omit<T, "isolatedDrumTempo"> & { isolatedDrumTempo: IsolatedDrumTempoEvidence | null } {
  const evidence = analysis.isolatedDrumTempo;
  return {
    ...analysis,
    isolatedDrumTempo: evidence && selectedStemAssetId && evidence.stemAssetId === selectedStemAssetId
      ? evidence
      : null,
  };
}

/**
 * Prefer checksum-verified isolated-drum timing only when it independently
 * measures a reliable tempo and grid and agrees with the full mix's tempo.
 * A disagreement stays uncertain instead of letting one detector override
 * another; this is evidence fusion, not semantic section recognition.
 */
export function selectLiveTempoAnalysis(input: LiveTempoAnalysisInput): LiveTempoAnalysisSelection {
  const mixedBpm = typeof input.bpm === "number"
    && Number.isFinite(input.bpm)
    && input.bpm >= 40
    && input.bpm <= 300
    ? input.bpm
    : null;
  const mixed = {
    bpm: mixedBpm,
    bpmConfidence: input.bpmConfidence ?? null,
    beatConfidence: input.beatConfidence ?? null,
    beatGridMs: usableBeatGrid(input.beatGridMs),
    evidenceSource: "full-mix" as const,
  };
  const isolated = input.isolatedDrumTempo;
  if (
    !isolated
    || isolated.stemAssetId.trim() === ""
    || isolated.sourceChecksumSha256.trim() === ""
    || isolated.stemChecksumSha256.trim() === ""
    || isolated.analysisEngine.trim() === ""
    || isolated.analysisEngineVersion.trim() === ""
    || !Number.isFinite(isolated.bpm) || isolated.bpm < 40 || isolated.bpm > 300
    || !Number.isFinite(isolated.bpmConfidence) || isolated.bpmConfidence < LIVE_STEM_MIN_TEMPO_CONFIDENCE || isolated.bpmConfidence > 1
    || !Number.isFinite(isolated.beatConfidence) || isolated.beatConfidence < LIVE_STEM_MIN_TEMPO_CONFIDENCE || isolated.beatConfidence > 1
  ) return mixed;

  const isolatedGrid = usableBeatGrid(isolated.beatGridMs);
  if (!isolatedGrid || isolatedGrid.length < 4) return mixed;
  const expectedIntervalMs = 60_000 / isolated.bpm;
  const intervals = isolatedGrid.slice(1).map((beat, index) => beat - isolatedGrid[index]!);
  const medianIntervalMs = [...intervals].sort((a, b) => a - b)[Math.floor(intervals.length / 2)]!;
  if (Math.abs(medianIntervalMs - expectedIntervalMs) / expectedIntervalMs > 0.08) return mixed;

  if (mixedBpm !== null) {
    const disagreement = Math.abs(isolated.bpm - mixedBpm) / mixedBpm;
    // A weak half-time reading can describe the same pulse. Only accept
    // the faster grid when the isolate independently resolves both halves.
    const halfTime = typeof input.bpmConfidence === "number" && input.bpmConfidence >= 0
      && input.bpmConfidence < LIVE_STEM_MIN_TEMPO_CONFIDENCE
      && isolated.beatConfidence >= 0.85 && isolatedGrid.length >= 48
      && Math.abs(isolated.bpm / (2 * mixedBpm) - 1) <= 0.015;
    if (disagreement > 0.04 && !halfTime) return mixed;
    if (
      typeof input.bpmConfidence === "number"
      && Number.isFinite(input.bpmConfidence)
      && input.bpmConfidence >= isolated.bpmConfidence
    ) return mixed;
  }

  return {
    bpm: isolated.bpm,
    bpmConfidence: isolated.bpmConfidence,
    beatConfidence: isolated.beatConfidence,
    beatGridMs: isolatedGrid,
    evidenceSource: "isolated-drums",
  };
}

const LIVE_STEM_MIN_TEMPO_CONFIDENCE = 0.5;

function hasConfidenceAtLeastHalf(confidence: number | null | undefined): boolean {
  return typeof confidence === "number"
    && Number.isFinite(confidence)
    && confidence >= LIVE_STEM_MIN_TEMPO_CONFIDENCE;
}

export function hasReliableLiveStemTempoEvidence(evidence: LiveStemTempoEvidence): boolean {
  return [
    evidence.recipientBpmConfidence,
    evidence.donorBpmConfidence,
  ].every(hasConfidenceAtLeastHalf);
}

export function hasReliableLiveStemBeatEvidence(evidence: LiveStemTempoEvidence): boolean {
  return hasReliableLiveStemTempoEvidence(evidence) && [
    evidence.recipientBeatConfidence,
    evidence.donorBeatConfidence,
  ].every(hasConfidenceAtLeastHalf);
}

export interface InstrumentalBedSwapEvidence {
  stemType: string;
  donorTrackId: string;
}

/** Return a donor only when drums, bass and other all come from that same track. */
export function completeInstrumentalBedDonorTrackId(
  swaps: readonly InstrumentalBedSwapEvidence[],
): string | null {
  const roles = ["drums", "bass", "other"] as const;
  const selected = roles.map((role) => swaps.filter((swap) => swap.stemType === role));
  if (selected.some((matches) => matches.length !== 1 || matches[0]?.donorTrackId.trim() === "")) return null;
  const donorTrackIds = new Set(selected.map((matches) => matches[0]!.donorTrackId));
  return donorTrackIds.size === 1 ? [...donorTrackIds][0]! : null;
}

/**
 * Safe automatic live-stem stretch factor (output duration / donor duration).
 * Keep half/double-time pairs at the donor's native pace; only modestly stretch
 * other pairs automatically. The low-level engine still supports wider manual
 * ratios, but an automatic 2× vocal warp is not a quality match.
 */
export function liveStemTempoStretchRatio(
  recipientBpm: number | null,
  donorBpm: number | null,
  evidence?: LiveStemTempoEvidence,
): number | null {
  if (recipientBpm === null || donorBpm === null) return null;
  const ratio = tempoRatioForBpm(donorBpm, recipientBpm);
  if (ratio === null) return null;
  if (evidence !== undefined && !hasReliableLiveStemTempoEvidence(evidence)) return 1;
  if (isHalfDoubleTempoPair(recipientBpm, donorBpm)) return 1;
  if (evidence?.vocalPulseGrids && hasReliableLiveStemBeatEvidence(evidence)
    && shareStablePulse(...evidence.vocalPulseGrids, recipientBpm, donorBpm)) return 1;
  return ratio >= LIVE_STEM_AUTO_STRETCH_MIN_RATIO && ratio <= LIVE_STEM_AUTO_STRETCH_MAX_RATIO
    ? ratio
    : null;
}

export type LiveDrumTempoMasterResolution =
  | { master: "donor-drums"; playbackRate: number; donorBpm: number; reason: string }
  | { master: "current-track"; playbackRate: 1; donorBpm: number | null; reason: string };

/** Only an actually available separated drum asset can become the deck tempo master. */
export function hasUsableLiveDrumTempoDonor(
  stem: { stemType: string; engine?: string } | null,
): boolean {
  return stem !== null
    && stem.stemType === "drums"
    && typeof stem.engine === "string"
    && stem.engine !== "passthrough-unseparated";
}

/** A saved Fit's exact output/source duration ratio is a creative decision,
 * not a new tempo estimate. Legacy rows deliberately keep their old behavior. */
export function validSavedFitStretchRatio(value:unknown):value is number {
  return typeof value==="number"&&Number.isFinite(value)
    && value>=LIVE_STEM_AUTO_STRETCH_MIN_RATIO&&value<=LIVE_STEM_AUTO_STRETCH_MAX_RATIO;
}
export function validSavedFitGain(value:unknown):value is number {
  return typeof value==="number"&&Number.isFinite(value)&&value>=.5&&value<=2;
}

export function resolveSavedFitStretchRatio(saved: {passageShift?:number|null;fittedStretchRatio?:number|null}, derived:number|null):number|null {
  return saved.passageShift!=null&&validSavedFitStretchRatio(saved.fittedStretchRatio)
    ? saved.fittedStretchRatio : derived;
}

/** A Fit is only offered on the recipient's native clock. An unrelated
 * drum selection must not promote a new whole-deck tempo afterwards.
 * Match the exact selected real source/donor assets; stale, manual and
 * incomplete entries don't establish fitted-clock authority. */
export function savedLeadFitPinsClock(
  swap: {stemType:string;fromStemAssetId:string|null;toStemAssetId:string|null;atSeconds:number;passageShift?:number|null;donorEntryOffsetMs:number|null},
  originalStems: readonly {id:string;stemType:string;engine:string;durationSeconds:number}[],
  donorStem: {id:string;stemType:string;engine?:string;durationSeconds:number}|null,
): boolean {
  if (!["vocals","bass","other"].includes(swap.stemType)
    || !Number.isSafeInteger(swap.passageShift) || Math.abs(swap.passageShift!)>4
    || !Number.isSafeInteger(swap.donorEntryOffsetMs) || swap.donorEntryOffsetMs!<0
    || !Number.isFinite(swap.atSeconds)||swap.atSeconds<0
    || !swap.fromStemAssetId || !swap.toStemAssetId || !donorStem
    || donorStem.id!==swap.toStemAssetId || donorStem.stemType!==swap.stemType
    || donorStem.engine==="passthrough-unseparated"||!donorStem.engine
    || !Number.isFinite(donorStem.durationSeconds)||swap.donorEntryOffsetMs!>=donorStem.durationSeconds*1000) return false;
  return originalStems.some(s=>s.id===swap.fromStemAssetId&&s.stemType===swap.stemType
    && !!s.engine&&s.engine!=="passthrough-unseparated"&&Number.isFinite(s.durationSeconds)&&swap.atSeconds<s.durationSeconds);
}

/**
 * A live drum replacement may become the tempo master only when both songs
 * have reliable BPM and beat-grid evidence and the required donor stretch is
 * within the same safe limits as automatic stem matching. This rate is applied
 * to every source channel on the receiving deck, not only to the donor drums.
 */
export function resolveLiveDrumTempoMaster(
  recipientBpm: number | null,
  donorBpm: number | null,
  evidence: LiveStemTempoEvidence,
  keepRecipientTempo: boolean | "saved-role-fit" = false,
): LiveDrumTempoMasterResolution {
  if (keepRecipientTempo) {
    return {
      master: "current-track",
      playbackRate: 1,
      donorBpm,
      reason: keepRecipientTempo==="saved-role-fit"
        ? "The saved fitted passage keeps the current track's tempo; replacement drums follow that clock."
        : "The fitted drum passage follows the current track's tempo.",
    };
  }
  if (
    recipientBpm === null || donorBpm === null
    || !Number.isFinite(recipientBpm) || recipientBpm <= 0
    || !Number.isFinite(donorBpm) || donorBpm <= 0
  ) {
    return {
      master: "current-track",
      playbackRate: 1,
      donorBpm: Number.isFinite(donorBpm) && donorBpm! > 0 ? donorBpm : null,
      reason: "A reliable BPM was not measured for both tracks; the current track remains the tempo reference.",
    };
  }
  if (!hasReliableLiveStemBeatEvidence(evidence)) {
    return {
      master: "current-track",
      playbackRate: 1,
      donorBpm,
      reason: "Donor and current BPM plus beat-grid confidence must each be at least 0.50; the current track remains the tempo reference.",
    };
  }
  if (isHalfDoubleTempoPair(recipientBpm, donorBpm)) {
    return {
      master: "current-track",
      playbackRate: 1,
      donorBpm,
      reason: "This is a half/double-time pair; no automatic whole-mix tempo jump is applied.",
    };
  }
  const ratio = liveStemTempoStretchRatio(recipientBpm, donorBpm, evidence);
  if (ratio === null) {
    return {
      master: "current-track",
      playbackRate: 1,
      donorBpm,
      reason: "The tempo gap exceeds the safe automatic stretch range; the current track remains the tempo reference.",
    };
  }
  return {
    master: "donor-drums",
    playbackRate: ratio,
    donorBpm,
    reason: "The measured donor drum tempo controls the receiving mix; all receiving source stems follow the same tempo change.",
  };
}

/** Offset in stretched-donor seconds. Beat zero is not necessarily a downbeat. */
export function liveStemBeatOffsetSeconds(
  recipientBeats: unknown,
  donorBeats: unknown,
  stretchRatio: number,
): number | null {
  const recipient = usableBeatGrid(recipientBeats);
  const donor = usableBeatGrid(donorBeats);
  if (!recipient || !donor || !Number.isFinite(stretchRatio) || stretchRatio <= 0) return null;
  // In output coordinates donorBeat * stretch = recipientBeat + offset.
  return (donor[0] * stretchRatio - recipient[0]) / 1000;
}

/**
 * Prefer the first measured bar downbeat when a live donor has to fall back
 * from structural matching. Beat-zero alignment can otherwise put an incoming
 * vocal or instrument on the wrong bar when either beat grid starts mid-bar.
 * Confidence gating belongs to the caller; this helper validates the grids.
 */
export function liveStemDownbeatOffsetSeconds(
  recipientDownbeats: unknown,
  donorDownbeats: unknown,
  stretchRatio: number,
): number | null {
  const validDownbeats = (value: unknown): number[] | null => {
    if (!Array.isArray(value) || value.length < 2
      || value.some((time) => !Number.isSafeInteger(time) || time < 0)
      || value.some((time, index) => index > 0 && time <= value[index - 1])) return null;
    return value as number[];
  };
  const recipient = validDownbeats(recipientDownbeats);
  const donor = validDownbeats(donorDownbeats);
  if (!recipient || !donor || !Number.isFinite(stretchRatio) || stretchRatio <= 0) return null;
  return (donor[0]! * stretchRatio - recipient[0]!) / 1000;
}

export type LiveStemSection = Pick<
  SourceSection,
  | "sectionIndex" | "startMs" | "endMs" | "startBeatIndex" | "endBeatIndex"
  | "label" | "labelConfidence" | "structuralConfidence"
> & Partial<Pick<SourceSection, "sourceChecksumSha256" | "passageFingerprint">>;

/** Project measured event times into the common pre-master playback clock. */
export function projectLiveStemGridToCommonClock(grid: unknown, stretchRatio: number): number[] | null {
  const parsed = usableBeatGrid(grid);
  if (!parsed || !Number.isFinite(stretchRatio) || stretchRatio <= 0) return null;
  const projected = parsed.map((time) => Math.round(time * stretchRatio));
  return projected.every((time, index) =>
    Number.isSafeInteger(time) && time >= 0 && (index === 0 || time > projected[index - 1]!),
  ) ? projected : null;
}

/** Rebase section boundaries alongside their beat grid before live matching. */
export function projectLiveStemSectionsToCommonClock(
  sections: readonly LiveStemSection[] | null | undefined,
  stretchRatio: number,
): LiveStemSection[] | null {
  if (!Array.isArray(sections) || sections.length === 0
    || !Number.isFinite(stretchRatio) || stretchRatio <= 0) return null;
  const projected = sections.map((section) => ({
    ...section,
    startMs: Math.round(section.startMs * stretchRatio),
    endMs: Math.round(section.endMs * stretchRatio),
  }));
  if (projected.some((section, index) => !Number.isSafeInteger(section.startMs)
    || !Number.isSafeInteger(section.endMs)
    || section.startMs < 0
    || section.endMs <= section.startMs
    || (index > 0 && section.startMs < projected[index - 1]!.endMs))) return null;
  return projected;
}

export type LiveStemSectionClockMode = "recipient" | "active-drum" | "isolated-drum";
export type LiveStemSectionClockBasis = "recipient-structure" | "active-drum-structure";
export type LiveStemSectionClock = {
  beatGridMs: number[] | null;
  beatConfidence: number | null;
  sections: LiveStemSection[] | null;
  basis: LiveStemSectionClockBasis;
};

/**
 * Keep musical structure attached to the beat grid that produced it.
 *
 * Section and phrase positions stay on the receiving media's source clock.
 * When full-drum structure is available, project its independent grid and
 * sections into that clock. An isolated-drum tempo estimate can set the
 * audible playback rate but carries no form map, so retain the recipient's
 * source-clock grid and sections without rescaling or pairing their
 * fingerprints with the drum-only grid.
 */
export function resolveLiveStemSectionClock(input: {
  mode: LiveStemSectionClockMode;
  stretchRatio: number;
  recipientBeatGridMs: unknown;
  recipientBeatConfidence: number | null;
  recipientSections: readonly LiveStemSection[] | null | undefined;
  activeDrumBeatGridMs: unknown;
  activeDrumBeatConfidence: number | null;
  activeDrumSections: readonly LiveStemSection[] | null | undefined;
  recipientSectionOrdinalClock?: SectionOrdinalClock | null;
  activeDrumSectionOrdinalClock?: SectionOrdinalClock | null;
}): LiveStemSectionClock {
  const activeDrumStructure = input.mode === "active-drum";
  const witness = !activeDrumStructure ? input.recipientSectionOrdinalClock : input.activeDrumSectionOrdinalClock;
  const grid = witness !== undefined ? witness?.beatsMs ?? null
    : !activeDrumStructure ? input.recipientBeatGridMs : input.activeDrumBeatGridMs;
  const sections = !activeDrumStructure
    ? input.recipientSections
    : input.activeDrumSections;
  const beatConfidence = witness !== undefined ? witness?.confidence ?? null
    : !activeDrumStructure ? input.recipientBeatConfidence : input.activeDrumBeatConfidence;
  const projectedRatio = activeDrumStructure ? input.stretchRatio : 1;
  const basis: LiveStemSectionClockBasis = activeDrumStructure
    ? "active-drum-structure"
    : "recipient-structure";

  return {
    beatGridMs: projectLiveStemGridToCommonClock(grid, projectedRatio),
    beatConfidence: typeof beatConfidence === "number" && Number.isFinite(beatConfidence)
      ? beatConfidence
      : null,
    sections: witness === null ? null : projectLiveStemSectionsToCommonClock(sections, projectedRatio),
    basis,
  };
}

type LiveStemSectionEvidence = LiveStemTempoEvidence & {
  stemType?: string;
  recipientBeatGridMs?: unknown;
  donorBeatGridMs?: unknown;
  recipientVocalActivityStartsMs?: unknown;
  donorVocalActivityStartsMs?: unknown;
  recipientVoicedPhraseStartsMs?: unknown;
  donorVoicedPhraseStartsMs?: unknown;
  recipientVocalActivityIntervals?: unknown;
  donorVocalActivityIntervals?: unknown;
  recipientVoicedPhraseIntervals?: unknown;
  donorVoicedPhraseIntervals?: unknown;
  donorStemDurationMs?: number | null;
  recipientBpm?: number | null;
  donorBpm?: number | null;
  recipientKey?: string | null;
  donorKey?: string | null;
  recipientKeyConfidence?: number | null;
  donorKeyConfidence?: number | null;
};

const COMPARABLE_SECTION_LABELS = new Set([
  "verse", "chorus", "pre chorus", "bridge", "intro", "outro", "drop",
  "breakdown", "refrain", "hook", "instrumental",
]);
const LIVE_STEM_PHRASE_DURATION_SIMILARITY_MIN = 0.9;
const LIVE_STEM_TRUSTED_KEY_CONFIDENCE_MIN = 0.75;
const LIVE_STEM_SECTION_ROLE_CONFIDENCE_MIN = 0.75;
const LIVE_STEM_SECTION_BOUNDARY_CONFIDENCE_MIN = 0.6;

function comparableSectionLabel(label: string): string | null {
  const normalized = label.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+\d+$/, "").trim();
  return COMPARABLE_SECTION_LABELS.has(normalized) ? normalized : null;
}

function orderedBeatGrid(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length < 2
    || value.some((beat) => !Number.isSafeInteger(beat) || beat < 0)
    || value.some((beat, index) => index > 0 && beat <= value[index - 1])) return null;
  return value as number[];
}

function nearestBeatIndexAtMs(grid: readonly number[], targetMs: number): number | null {
  if (!Number.isFinite(targetMs) || grid.length < 2) return null;
  let low = 0;
  let high = grid.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (grid[middle]! <= targetMs) low = middle;
    else high = middle;
  }
  return Math.abs(grid[low]! - targetMs) <= Math.abs(grid[high]! - targetMs) ? low : high;
}

function beatBoundaryMs(grid: readonly number[], beatIndex: number): number | null {
  if (!Number.isInteger(beatIndex) || beatIndex < 0 || beatIndex > grid.length) return null;
  if (beatIndex < grid.length) return grid[beatIndex]!;
  const intervals = grid.slice(1).map((time, index) => time - grid[index]!).sort((left, right) => left - right);
  const median = intervals[Math.floor(intervals.length / 2)];
  return median && Number.isFinite(median) ? grid.at(-1)! + median : null;
}

type VocalOnset = { startMs: number; confidence: number };
type VocalInterval = { startMs: number; endMs: number; confidence: number };
type VocalTimingEvidence = Pick<
  LiveStemSectionAlignmentCandidate,
  | "vocalTimingSimilarity"
  | "vocalTimingMatchedEvents"
  | "vocalTimingRecipientEventCount"
  | "vocalTimingDonorEventCount"
  | "vocalTimingBasis"
>;
type VocalPhraseShapeEvidence = Pick<
  LiveStemSectionAlignmentCandidate,
  "vocalPhraseShapeSimilarity" | "vocalPhraseShapeBasis"
>;

const LIVE_VOCAL_ONSET_CONFIDENCE_MIN = 0.65;
const LIVE_VOCAL_TIMING_RANK_WEIGHT = 0.2;

function localBeatPeriodMs(grid: readonly number[], startBeatIndex: number, endBeatIndex: number): number | null {
  const intervals: number[] = [];
  for (let index = startBeatIndex; index < Math.min(endBeatIndex, grid.length - 1); index += 1) {
    const interval = grid[index + 1]! - grid[index]!;
    if (Number.isFinite(interval) && interval > 0) intervals.push(interval);
  }
  intervals.sort((left, right) => left - right);
  const median = intervals[Math.floor(intervals.length / 2)];
  return median && Number.isFinite(median) ? median : null;
}

function vocalOnsetsInWindow(value: unknown, startMs: number, endMs: number): VocalOnset[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): VocalOnset[] => {
    if (!entry || typeof entry !== "object") return [];
    const onset = entry as Partial<VocalOnset>;
    return Number.isSafeInteger(onset.startMs)
      && onset.startMs! >= startMs
      && onset.startMs! < endMs
      && Number.isFinite(onset.confidence)
      && onset.confidence! >= LIVE_VOCAL_ONSET_CONFIDENCE_MIN
      && onset.confidence! <= 1
      ? [{ startMs: onset.startMs!, confidence: onset.confidence! }]
      : [];
  }).sort((left, right) => left.startMs - right.startMs);
}

/**
 * Compare checksum-current onset timing only inside the two audio windows that
 * are already rhythm/harmony candidates. This can refine their order, but never
 * substitutes for beat, rhythm, or harmonic evidence.
 */
function compareVocalOnsetTiming(input: {
  recipientBeatGrid: readonly number[];
  donorBeatGrid: readonly number[];
  recipientWindowStartBeat: number;
  recipientWindowEndBeat: number;
  donorWindowStartBeat: number;
  donorWindowEndBeat: number;
  recipientWindowStartMs: number;
  recipientWindowEndMs: number;
  donorWindowStartMs: number;
  donorWindowEndMs: number;
  stretchRatio: number;
  recipientVocalActivityStartsMs?: unknown;
  donorVocalActivityStartsMs?: unknown;
  recipientVoicedPhraseStartsMs?: unknown;
  donorVoicedPhraseStartsMs?: unknown;
}): VocalTimingEvidence {
  const empty: VocalTimingEvidence = {
    vocalTimingSimilarity: null,
    vocalTimingMatchedEvents: null,
    vocalTimingRecipientEventCount: null,
    vocalTimingDonorEventCount: null,
    vocalTimingBasis: null,
  };
  const recipientPhrases = vocalOnsetsInWindow(
    input.recipientVoicedPhraseStartsMs,
    input.recipientWindowStartMs,
    input.recipientWindowEndMs,
  );
  const donorPhrases = vocalOnsetsInWindow(
    input.donorVoicedPhraseStartsMs,
    input.donorWindowStartMs,
    input.donorWindowEndMs,
  );
  const recipientActivity = vocalOnsetsInWindow(
    input.recipientVocalActivityStartsMs,
    input.recipientWindowStartMs,
    input.recipientWindowEndMs,
  );
  const donorActivity = vocalOnsetsInWindow(
    input.donorVocalActivityStartsMs,
    input.donorWindowStartMs,
    input.donorWindowEndMs,
  );
  const phraseEvidenceAvailable = recipientPhrases.length >= 2 && donorPhrases.length >= 2;
  const activityEvidenceAvailable = recipientActivity.length >= 2 && donorActivity.length >= 2;
  const recipientOnsets = phraseEvidenceAvailable ? recipientPhrases : activityEvidenceAvailable ? recipientActivity : [];
  const donorOnsets = phraseEvidenceAvailable ? donorPhrases : activityEvidenceAvailable ? donorActivity : [];
  if (recipientOnsets.length < 2 || donorOnsets.length < 2) return empty;

  const recipientBeatPeriod = localBeatPeriodMs(
    input.recipientBeatGrid,
    input.recipientWindowStartBeat,
    input.recipientWindowEndBeat,
  );
  const donorBeatPeriod = localBeatPeriodMs(
    input.donorBeatGrid,
    input.donorWindowStartBeat,
    input.donorWindowEndBeat,
  );
  if (recipientBeatPeriod === null || donorBeatPeriod === null
    || !Number.isFinite(input.stretchRatio) || input.stretchRatio <= 0) return empty;
  const timingToleranceMs = Math.min(recipientBeatPeriod, donorBeatPeriod * input.stretchRatio) * 0.25;
  const recipientTimes = recipientOnsets.map((onset) => onset.startMs);
  const donorOutputTimes = donorOnsets.map((onset) =>
    input.recipientWindowStartMs + (onset.startMs - input.donorWindowStartMs) * input.stretchRatio,
  );
  const sortedDonorOutputTimes = [...donorOutputTimes].sort((left, right) => left - right);
  let recipientIndex = 0;
  let donorIndex = 0;
  let matchedEvents = 0;
  let matchedConfidenceMass = 0;
  while (recipientIndex < recipientTimes.length && donorIndex < sortedDonorOutputTimes.length) {
    const recipientTime = recipientTimes[recipientIndex]!;
    const donorTime = sortedDonorOutputTimes[donorIndex]!;
    const deltaMs = recipientTime - donorTime;
    if (Math.abs(deltaMs) <= timingToleranceMs) {
      matchedEvents += 1;
      matchedConfidenceMass += Math.min(
        recipientOnsets[recipientIndex]!.confidence,
        donorOnsets[donorIndex]!.confidence,
      );
      recipientIndex += 1;
      donorIndex += 1;
    } else if (deltaMs < 0) {
      recipientIndex += 1;
    } else {
      donorIndex += 1;
    }
  }
  const recipientConfidenceMass = recipientOnsets.reduce((total, onset) => total + onset.confidence, 0);
  const donorConfidenceMass = donorOnsets.reduce((total, onset) => total + onset.confidence, 0);
  const totalConfidenceMass = recipientConfidenceMass + donorConfidenceMass;
  return {
    vocalTimingSimilarity: totalConfidenceMass > 0
      ? Math.max(0, Math.min(1, 2 * matchedConfidenceMass / totalConfidenceMass))
      : null,
    vocalTimingMatchedEvents: matchedEvents,
    vocalTimingRecipientEventCount: recipientOnsets.length,
    vocalTimingDonorEventCount: donorOnsets.length,
    vocalTimingBasis: phraseEvidenceAvailable ? "voiced-phrase" : "vocal-activity",
  };
}

function vocalIntervalsInWindow(value: unknown, startMs: number, endMs: number): VocalInterval[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): VocalInterval[] => {
    if (!entry || typeof entry !== "object") return [];
    const interval = entry as Partial<VocalInterval>;
    if (!Number.isSafeInteger(interval.startMs)
      || !Number.isSafeInteger(interval.endMs)
      || interval.endMs! <= interval.startMs!
      || !Number.isFinite(interval.confidence)
      || interval.confidence! < LIVE_VOCAL_ONSET_CONFIDENCE_MIN
      || interval.confidence! > 1
      || interval.endMs! <= startMs
      || interval.startMs! >= endMs) return [];
    return [{
      startMs: Math.max(startMs, interval.startMs!),
      endMs: Math.min(endMs, interval.endMs!),
      confidence: interval.confidence!,
    }];
  });
}

/**
 * Compare the source-relative duration and gaps of voiced runs inside already
 * qualified music windows. Confidence-weighted coverage prevents a good entry
 * onset from hiding a donor that sustains through the recipient's vocal rests.
 */
function compareVocalPhraseShape(input: {
  recipientWindowStartMs: number;
  recipientWindowEndMs: number;
  donorWindowStartMs: number;
  donorWindowEndMs: number;
  stretchRatio: number;
  recipientVoicedPhraseIntervals?: unknown;
  donorVoicedPhraseIntervals?: unknown;
  recipientVocalActivityIntervals?: unknown;
  donorVocalActivityIntervals?: unknown;
}): VocalPhraseShapeEvidence {
  const recipientPhrases = vocalIntervalsInWindow(
    input.recipientVoicedPhraseIntervals,
    input.recipientWindowStartMs,
    input.recipientWindowEndMs,
  );
  const donorPhrases = vocalIntervalsInWindow(
    input.donorVoicedPhraseIntervals,
    input.donorWindowStartMs,
    input.donorWindowEndMs,
  );
  const phraseEvidenceAvailable = recipientPhrases.length > 0 && donorPhrases.length > 0;
  const recipientIntervals = phraseEvidenceAvailable
    ? recipientPhrases
    : vocalIntervalsInWindow(
      input.recipientVocalActivityIntervals,
      input.recipientWindowStartMs,
      input.recipientWindowEndMs,
    );
  const donorIntervals = phraseEvidenceAvailable
    ? donorPhrases
    : vocalIntervalsInWindow(
      input.donorVocalActivityIntervals,
      input.donorWindowStartMs,
      input.donorWindowEndMs,
    );
  if (recipientIntervals.length === 0 || donorIntervals.length === 0
    || !Number.isFinite(input.stretchRatio) || input.stretchRatio <= 0) {
    return { vocalPhraseShapeSimilarity: null, vocalPhraseShapeBasis: null };
  }
  const mappedDonorIntervals = donorIntervals.flatMap((interval) => {
    const startMs = input.recipientWindowStartMs
      + (interval.startMs - input.donorWindowStartMs) * input.stretchRatio;
    const endMs = input.recipientWindowStartMs
      + (interval.endMs - input.donorWindowStartMs) * input.stretchRatio;
    const clippedStartMs = Math.max(input.recipientWindowStartMs, startMs);
    const clippedEndMs = Math.min(input.recipientWindowEndMs, endMs);
    return Number.isFinite(clippedStartMs) && Number.isFinite(clippedEndMs) && clippedEndMs > clippedStartMs
      ? [{ startMs: clippedStartMs, endMs: clippedEndMs, confidence: interval.confidence }]
      : [];
  });
  const endpoints = [...new Set([
    input.recipientWindowStartMs,
    input.recipientWindowEndMs,
    ...recipientIntervals.flatMap((interval) => [interval.startMs, interval.endMs]),
    ...mappedDonorIntervals.flatMap((interval) => [interval.startMs, interval.endMs]),
  ])].sort((left, right) => left - right);
  let recipientMass = 0;
  let donorMass = 0;
  let overlapMass = 0;
  for (let index = 0; index < endpoints.length - 1; index += 1) {
    const start = endpoints[index]!;
    const end = endpoints[index + 1]!;
    if (end <= start) continue;
    const midpoint = (start + end) / 2;
    const recipientConfidence = recipientIntervals.reduce((maximum, interval) =>
      midpoint >= interval.startMs && midpoint < interval.endMs
        ? Math.max(maximum, interval.confidence)
        : maximum, 0);
    const donorConfidence = mappedDonorIntervals.reduce((maximum, interval) =>
      midpoint >= interval.startMs && midpoint < interval.endMs
        ? Math.max(maximum, interval.confidence)
        : maximum, 0);
    const duration = end - start;
    recipientMass += duration * recipientConfidence;
    donorMass += duration * donorConfidence;
    overlapMass += duration * Math.min(recipientConfidence, donorConfidence);
  }
  const totalMass = recipientMass + donorMass;
  return {
    vocalPhraseShapeSimilarity: totalMass > 0
      ? Math.max(0, Math.min(1, 2 * overlapMass / totalMass))
      : null,
    vocalPhraseShapeBasis: phraseEvidenceAvailable ? "voiced-run" : "vocal-activity",
  };
}

/** Projects a persisted active vocal donor's source events onto the session clock. */
export function projectLiveVocalIntervalsFromSwap(
  value: unknown,
  donorEntryOffsetMs: number | null | undefined,
  swapAtSeconds: number,
  stretchRatio: number,
): VocalInterval[] | null {
  if (!Array.isArray(value)
    || !Number.isSafeInteger(donorEntryOffsetMs)
    || donorEntryOffsetMs! < 0
    || !Number.isFinite(swapAtSeconds)
    || swapAtSeconds < 0
    || !Number.isFinite(stretchRatio)
    || stretchRatio <= 0) return null;
  const entryMs = donorEntryOffsetMs!;
  const timelineStartMs = swapAtSeconds * 1_000;
  return value.flatMap((entry): VocalInterval[] => {
    if (!entry || typeof entry !== "object") return [];
    const interval = entry as Partial<VocalInterval>;
    if (!Number.isSafeInteger(interval.startMs)
      || !Number.isSafeInteger(interval.endMs)
      || interval.endMs! <= interval.startMs!
      || !Number.isFinite(interval.confidence)
      || interval.confidence! < 0
      || interval.confidence! > 1
      || interval.endMs! <= entryMs) return [];
    const sourceStartMs = Math.max(entryMs, interval.startMs!);
    const startMs = timelineStartMs + (sourceStartMs - entryMs) * stretchRatio;
    const endMs = timelineStartMs + (interval.endMs! - entryMs) * stretchRatio;
    return Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
      ? [{ startMs, endMs, confidence: interval.confidence! }]
      : [];
  }).sort((left, right) => left.startMs - right.startMs);
}

/** Projects persisted vocal onsets with the same mapping used for active-stem audio. */
export function projectLiveVocalStartsFromSwap(
  value: unknown,
  donorEntryOffsetMs: number | null | undefined,
  swapAtSeconds: number,
  stretchRatio: number,
): VocalOnset[] | null {
  if (!Array.isArray(value)
    || !Number.isSafeInteger(donorEntryOffsetMs)
    || donorEntryOffsetMs! < 0
    || !Number.isFinite(swapAtSeconds)
    || swapAtSeconds < 0
    || !Number.isFinite(stretchRatio)
    || stretchRatio <= 0) return null;
  const entryMs = donorEntryOffsetMs!;
  const timelineStartMs = swapAtSeconds * 1_000;
  return value.flatMap((entry): VocalOnset[] => {
    if (!entry || typeof entry !== "object") return [];
    const onset = entry as Partial<VocalOnset>;
    if (!Number.isSafeInteger(onset.startMs)
      || onset.startMs! < entryMs
      || !Number.isFinite(onset.confidence)
      || onset.confidence! < 0
      || onset.confidence! > 1) return [];
    const startMs = timelineStartMs + (onset.startMs! - entryMs) * stretchRatio;
    return Number.isFinite(startMs) ? [{ startMs, confidence: onset.confidence! }] : [];
  }).sort((left, right) => left.startMs - right.startMs);
}

export type LiveVocalTimingEvidence = {
  vocalActivityStartsMs: VocalOnset[] | null;
  vocalActivityIntervals: VocalInterval[] | null;
  voicedPhraseStartsMs: VocalOnset[] | null;
  voicedPhraseIntervals: VocalInterval[] | null;
};

/**
 * Uses the vocal source that is actually audible at the playhead. Once a saved
 * donor swap has begun, never rank against the original vocal's stale timing.
 */
export function resolveLiveRecipientVocalTiming(input: {
  currentPositionSeconds: number;
  originalEvidence: LiveVocalTimingEvidence;
  activeSwap: { atSeconds: number; donorEntryOffsetMs: number | null } | null;
  activeDonorEvidence: LiveVocalTimingEvidence | null;
  stretchRatio: number;
}): LiveVocalTimingEvidence & { unavailableAfterSwap: boolean } {
  if (input.activeSwap === null || input.currentPositionSeconds < input.activeSwap.atSeconds) {
    return { ...input.originalEvidence, unavailableAfterSwap: false };
  }
  if (input.activeDonorEvidence === null) {
    return {
      vocalActivityStartsMs: null,
      vocalActivityIntervals: null,
      voicedPhraseStartsMs: null,
      voicedPhraseIntervals: null,
      unavailableAfterSwap: true,
    };
  }
  const projected = {
    vocalActivityStartsMs: projectLiveVocalStartsFromSwap(
      input.activeDonorEvidence.vocalActivityStartsMs,
      input.activeSwap.donorEntryOffsetMs,
      input.activeSwap.atSeconds,
      input.stretchRatio,
    ),
    vocalActivityIntervals: projectLiveVocalIntervalsFromSwap(
      input.activeDonorEvidence.vocalActivityIntervals,
      input.activeSwap.donorEntryOffsetMs,
      input.activeSwap.atSeconds,
      input.stretchRatio,
    ),
    voicedPhraseStartsMs: projectLiveVocalStartsFromSwap(
      input.activeDonorEvidence.voicedPhraseStartsMs,
      input.activeSwap.donorEntryOffsetMs,
      input.activeSwap.atSeconds,
      input.stretchRatio,
    ),
    voicedPhraseIntervals: projectLiveVocalIntervalsFromSwap(
      input.activeDonorEvidence.voicedPhraseIntervals,
      input.activeSwap.donorEntryOffsetMs,
      input.activeSwap.atSeconds,
      input.stretchRatio,
    ),
  };
  const hasProjectedEvidence = Object.values(projected).some((events) =>
    Array.isArray(events) && events.length > 0,
  );
  return {
    ...projected,
    unavailableAfterSwap: !hasProjectedEvidence,
  };
}

function measuredRollingWindows(section: LiveStemSection): PassageRollingWindow[] | null {
  if (!section.sourceChecksumSha256 || !/^[a-f\d]{64}$/i.test(section.sourceChecksumSha256)) return null;
  const fingerprint = parsePassageFingerprint(section.passageFingerprint, {
    sourceChecksumSha256: section.sourceChecksumSha256,
    startBeatIndex: section.startBeatIndex,
    endBeatIndex: section.endBeatIndex,
  });
  return fingerprint?.rollingWindows?.status === "measured"
    ? fingerprint.rollingWindows.value
    : null;
}

/**
 * Compares the requested isolated role's local activity shape. This is
 * deliberately a ranking tie-breaker, not a compatibility gate: the scale
 * measures level-shape similarity, not perceived musical quality.
 */
function sameRoleActivitySimilarity(
  recipient: PassageRollingWindow,
  donor: PassageRollingWindow,
  stemType: string | undefined,
): number | null {
  if (!stemType
    || recipient.stemActivityByRole?.status !== "measured"
    || donor.stemActivityByRole?.status !== "measured") return null;
  const recipientRole = recipient.stemActivityByRole.value.find((entry) => entry.stemType === stemType);
  const donorRole = donor.stemActivityByRole.value.find((entry) => entry.stemType === stemType);
  if (!recipientRole || !donorRole
    || recipientRole.relativeRmsByBeat.length !== donorRole.relativeRmsByBeat.length
    || recipientRole.relativeRmsByBeat.length !== recipient.endBeatIndex - recipient.startBeatIndex
    || donorRole.relativeRmsByBeat.length !== donor.endBeatIndex - donor.startBeatIndex) return null;
  const differences = recipientRole.relativeRmsByBeat.map((value, index) =>
    Math.abs(value - donorRole.relativeRmsByBeat[index]!),
  );
  if (!differences.length || differences.some((value) => !Number.isFinite(value))) return null;
  return Math.max(0, Math.min(1, 1 - differences.reduce((total, value) => total + value, 0) / differences.length));
}

function hasReliableLocalPassageBeatEvidence(evidence: LiveStemSectionEvidence): boolean {
  const confidentGrid = (confidence: number | null | undefined) =>
    typeof confidence === "number" && Number.isFinite(confidence) && confidence >= 0.6;
  return Number.isFinite(evidence.recipientBpm) && (evidence.recipientBpm ?? 0) > 0
    && Number.isFinite(evidence.donorBpm) && (evidence.donorBpm ?? 0) > 0
    && confidentGrid(evidence.recipientBeatConfidence)
    && confidentGrid(evidence.donorBeatConfidence);
}

function livePhraseSectionAlignmentCandidates(
  recipientSections: readonly LiveStemSection[],
  donorSections: readonly LiveStemSection[],
  recipient: LiveStemSection,
  recipientPositionSeconds: number,
  stretchRatio: number,
  evidence: LiveStemSectionEvidence,
  maxCandidates: number,
): LiveStemSectionAlignmentCandidate[] {
  // A low whole-track BPM score must keep the donor at native pace, but it
  // need not discard checksum-bound local phrase evidence when both measured
  // beat grids are independently strong. Duration similarity still rejects
  // windows that would drift too far at native pace.
  if (!hasReliableLocalPassageBeatEvidence(evidence)) return [];
  const recipientGrid = orderedBeatGrid(evidence.recipientBeatGridMs);
  const donorGrid = orderedBeatGrid(evidence.donorBeatGridMs);
  if (!recipientGrid || !donorGrid) return [];
  const currentBeatIndex = nearestBeatIndexAtMs(recipientGrid, recipientPositionSeconds * 1000);
  if (currentBeatIndex === null) return [];

  const recipientWindows = measuredRollingWindows(recipient);
  const recipientWindow = recipientWindows?.find((window) =>
    window.startBeatIndex <= currentBeatIndex && currentBeatIndex < window.endBeatIndex
    && window.rhythm.status === "measured" && window.chroma.status === "measured",
  );
  if (!recipientWindow) return [];
  const recipientWindowStartMs = beatBoundaryMs(recipientGrid, recipientWindow.startBeatIndex);
  const recipientWindowEndMs = beatBoundaryMs(recipientGrid, recipientWindow.endBeatIndex);
  if (recipientWindowStartMs === null || recipientWindowEndMs === null || recipientWindowEndMs <= recipientWindowStartMs) return [];

  const anchorKeyTrusted = typeof evidence.recipientKey === "string"
    && (evidence.recipientKeyConfidence ?? 0) >= LIVE_STEM_TRUSTED_KEY_CONFIDENCE_MIN;
  const donorKeyTrusted = typeof evidence.donorKey === "string"
    && (evidence.donorKeyConfidence ?? 0) >= LIVE_STEM_TRUSTED_KEY_CONFIDENCE_MIN;
  const expectedKeyShift = anchorKeyTrusted && donorKeyTrusted
    ? semitoneShift(evidence.donorKey, evidence.recipientKey)
    : null;
  const recipientDurationMs = recipientWindowEndMs - recipientWindowStartMs;
  const recipientTrackEnd = recipientSections.at(-1)?.endBeatIndex ?? 0;
  const donorTrackEnd = donorSections.at(-1)?.endBeatIndex ?? 0;
  const matches: Array<LiveStemSectionAlignmentCandidate & { rankingScore: number; positionDistance: number }> = [];

  for (const donorSection of donorSections) {
    const donorWindows = measuredRollingWindows(donorSection);
    if (!donorWindows) continue;
    for (const donorWindow of donorWindows) {
      if (donorSection.structuralConfidence < LIVE_STEM_SECTION_BOUNDARY_CONFIDENCE_MIN) continue;
      if (donorWindow.rhythm.status !== "measured" || donorWindow.chroma.status !== "measured") continue;
      const donorWindowStartMs = beatBoundaryMs(donorGrid, donorWindow.startBeatIndex);
      const donorWindowEndMs = beatBoundaryMs(donorGrid, donorWindow.endBeatIndex);
      if (donorWindowStartMs === null || donorWindowEndMs === null || donorWindowEndMs <= donorWindowStartMs) continue;
      if (evidence.donorStemDurationMs !== undefined && evidence.donorStemDurationMs !== null
        && (!Number.isFinite(evidence.donorStemDurationMs)
          || evidence.donorStemDurationMs <= 0
          || donorWindowEndMs > evidence.donorStemDurationMs)) continue;
      const stretchedDonorDurationMs = (donorWindowEndMs - donorWindowStartMs) * stretchRatio;
      const durationSimilarity = Math.min(recipientDurationMs, stretchedDonorDurationMs)
        / Math.max(recipientDurationMs, stretchedDonorDurationMs);
      if (durationSimilarity < LIVE_STEM_PHRASE_DURATION_SIMILARITY_MIN
        && (evidence.stemType !== "vocals" || durationSimilarity < LIVE_VOCAL_AUDITION_DURATION_SIMILARITY_MIN)) continue;

      const similarity = comparePassageWindowSimilarity({
        anchor: recipientWindow,
        donor: donorWindow,
        anchorKeyTrusted,
        donorKeyTrusted,
        expectedKeyShift,
      });
      if (similarity.rhythmSimilarity === null || similarity.harmonySimilarity === null) continue;
      const score = (similarity.rhythmSimilarity + similarity.harmonySimilarity) / 2 * durationSimilarity;
      const vocalTiming = compareVocalOnsetTiming({
        recipientBeatGrid: recipientGrid,
        donorBeatGrid: donorGrid,
        recipientWindowStartBeat: recipientWindow.startBeatIndex,
        recipientWindowEndBeat: recipientWindow.endBeatIndex,
        donorWindowStartBeat: donorWindow.startBeatIndex,
        donorWindowEndBeat: donorWindow.endBeatIndex,
        recipientWindowStartMs,
        recipientWindowEndMs,
        donorWindowStartMs,
        donorWindowEndMs,
        stretchRatio,
        recipientVocalActivityStartsMs: evidence.recipientVocalActivityStartsMs,
        donorVocalActivityStartsMs: evidence.donorVocalActivityStartsMs,
        recipientVoicedPhraseStartsMs: evidence.recipientVoicedPhraseStartsMs,
        donorVoicedPhraseStartsMs: evidence.donorVoicedPhraseStartsMs,
      });
      const vocalPhraseShape: VocalPhraseShapeEvidence = evidence.stemType === "vocals"
        ? compareVocalPhraseShape({
          recipientWindowStartMs,
          recipientWindowEndMs,
          donorWindowStartMs,
          donorWindowEndMs,
          stretchRatio,
          recipientVoicedPhraseIntervals: evidence.recipientVoicedPhraseIntervals,
          donorVoicedPhraseIntervals: evidence.donorVoicedPhraseIntervals,
          recipientVocalActivityIntervals: evidence.recipientVocalActivityIntervals,
          donorVocalActivityIntervals: evidence.donorVocalActivityIntervals,
        })
        : { vocalPhraseShapeSimilarity: null, vocalPhraseShapeBasis: null };
      const vocalEvidenceAvailable = evidence.stemType !== "vocals"
        || vocalTiming.vocalTimingSimilarity !== null
        || vocalPhraseShape.vocalPhraseShapeSimilarity !== null;
      const vocalAlignmentObserved = evidence.stemType !== "vocals"
        || (vocalTiming.vocalTimingMatchedEvents ?? 0) > 0
        || (vocalPhraseShape.vocalPhraseShapeSimilarity ?? 0) > 0;
      const automaticEligible = similarity.rhythmSimilarity >= PASSAGE_MATCH_SIMILARITY_THRESHOLD
        && similarity.harmonySimilarity >= PASSAGE_MATCH_SIMILARITY_THRESHOLD
        && similarity.harmonicShiftAllowed
        && durationSimilarity >= LIVE_STEM_PHRASE_DURATION_SIMILARITY_MIN
        && vocalEvidenceAvailable
        && vocalAlignmentObserved;
      const auditionOnlyReasons: string[] = [];
      if (similarity.rhythmSimilarity < PASSAGE_MATCH_SIMILARITY_THRESHOLD)
        auditionOnlyReasons.push("rhythm fit is below the verified-match threshold");
      if (similarity.harmonySimilarity < PASSAGE_MATCH_SIMILARITY_THRESHOLD)
        auditionOnlyReasons.push("harmony fit is below the verified-match threshold");
      if (!similarity.harmonicShiftAllowed)
        auditionOnlyReasons.push("a required pitch shift is not authorized by trusted key evidence");
      if (durationSimilarity < LIVE_STEM_PHRASE_DURATION_SIMILARITY_MIN)
        auditionOnlyReasons.push("the windows drift at the current tempo");
      if (!vocalEvidenceAvailable)
        auditionOnlyReasons.push("paired vocal phrase/activity timing is unavailable");
      else if (!vocalAlignmentObserved)
        auditionOnlyReasons.push("measured vocal timing shows no aligned phrase or voiced coverage");
      if (!automaticEligible) {
        // A human may audition a vocal entry lead, but low confidence must not
        // masquerade as an automatic match or alter the live mix silently.
        if (evidence.stemType !== "vocals"
          || similarity.rhythmSimilarity < LIVE_VOCAL_AUDITION_RHYTHM_SIMILARITY_MIN
          || durationSimilarity < LIVE_VOCAL_AUDITION_DURATION_SIMILARITY_MIN) continue;
      }
      // Vocal replacement is a lead-performance decision: once a candidate
      // passes the musical-window, duration, tempo and harmonic checks, measured
      // entry timing ranks first, followed by voiced-run/rest coverage. Other
      // roles keep the established blended context rank.
      const vocalRankingEvidence = vocalTiming.vocalTimingSimilarity
        ?? vocalPhraseShape.vocalPhraseShapeSimilarity;
      const rankingScore = evidence.stemType === "vocals" && vocalRankingEvidence !== null
        ? vocalRankingEvidence
        : vocalTiming.vocalTimingSimilarity === null
          ? score
          : score * (1 - LIVE_VOCAL_TIMING_RANK_WEIGHT)
            + vocalTiming.vocalTimingSimilarity * LIVE_VOCAL_TIMING_RANK_WEIGHT;
      const roleActivitySimilarity = sameRoleActivitySimilarity(
        recipientWindow,
        donorWindow,
        evidence.stemType,
      );
      const positionDistance = recipientTrackEnd > 0 && donorTrackEnd > 0
        ? Math.abs(
          (donorWindow.startBeatIndex / donorTrackEnd)
          - (recipientWindow.startBeatIndex / recipientTrackEnd),
        )
        : Number.POSITIVE_INFINITY;
      const offsetSeconds = (donorWindowStartMs * stretchRatio - recipientWindowStartMs) / 1000;
      const donorEntryMs = (recipientPositionSeconds * 1000 + offsetSeconds * 1000) / stretchRatio;
      if (!Number.isFinite(donorEntryMs) || donorEntryMs < donorWindowStartMs || donorEntryMs >= donorWindowEndMs) continue;
      const measurementConfidence = (window: PassageRollingWindow, channel: "rhythm" | "chroma") => {
        const signal = window[channel];
        if (signal.status !== "measured") return null;
        const confidence = signal.confidence;
        return typeof confidence === "number" && Number.isFinite(confidence) ? confidence : null;
      };
      matches.push({
        offsetSeconds,
        stretchRatio,
        donorEntryMs,
        automaticEligible,
        auditionOnlyReason: automaticEligible ? null : auditionOnlyReasons.join("; "),
        basis: "rhythm-harmony-phrase",
        donorSectionIndex: donorSection.sectionIndex,
        recipientSectionIndex: recipient.sectionIndex,
        donorWindowStartMs,
        donorWindowEndMs,
        recipientWindowStartMs,
        recipientWindowEndMs,
        rhythmSimilarity: similarity.rhythmSimilarity,
        harmonySimilarity: similarity.harmonySimilarity,
        durationSimilarity,
        rhythmMeasurementConfidence: Math.min(
          measurementConfidence(recipientWindow, "rhythm") ?? 0,
          measurementConfidence(donorWindow, "rhythm") ?? 0,
        ),
        harmonyMeasurementConfidence: Math.min(
          measurementConfidence(recipientWindow, "chroma") ?? 0,
          measurementConfidence(donorWindow, "chroma") ?? 0,
        ),
        recipientBoundaryConfidence: recipient.structuralConfidence,
        donorBoundaryConfidence: donorSection.structuralConfidence,
        recipientBeatConfidence: evidence.recipientBeatConfidence ?? null,
        donorBeatConfidence: evidence.donorBeatConfidence ?? null,
        transpositionSemitones: similarity.transpositionSemitones,
        roleActivitySimilarity,
        roleActivityType: roleActivitySimilarity === null ? null : evidence.stemType!,
        ...vocalPhraseShape,
        rankingScore,
        positionDistance,
        ...vocalTiming,
      });
    }
  }
  matches.sort((left, right) =>
    Number(right.automaticEligible) - Number(left.automaticEligible)
      || right.rankingScore - left.rankingScore
      || (evidence?.stemType === "vocals"
        ? (right.vocalPhraseShapeSimilarity ?? -1) - (left.vocalPhraseShapeSimilarity ?? -1)
        : 0)
      || (right.roleActivitySimilarity ?? -1) - (left.roleActivitySimilarity ?? -1)
      || left.positionDistance - right.positionDistance,
  );
  const diverse: LiveStemSectionAlignmentCandidate[] = [];
  for (const match of matches) {
    const duration = match.donorWindowEndMs - match.donorWindowStartMs;
    const overlapsExisting = diverse.some((existing) => {
      const overlap = Math.max(0, Math.min(match.donorWindowEndMs, existing.donorWindowEndMs)
        - Math.max(match.donorWindowStartMs, existing.donorWindowStartMs));
      const shorter = Math.min(duration, existing.donorWindowEndMs - existing.donorWindowStartMs);
      return shorter > 0 && overlap / shorter >= 0.5;
    });
    if (overlapsExisting) continue;
    const { rankingScore: _rankingScore, positionDistance: _positionDistance, ...candidate } = match;
    diverse.push(candidate);
    if (diverse.length >= maxCandidates) break;
  }
  return diverse;
}

/**
 * Prefer checksum-verified local phrase windows with matching rhythm, chroma,
 * and post-stretch duration. This is evidence of similar local audio, not a
 * semantic section label. Strict matches may drive automatic alignment;
 * measured vocal timing leads that fail those gates are returned for explicit
 * audition only. Incomplete/conflicting evidence is never promoted to a fit.
 */
export type LiveStemSectionAlignmentBasis =
  | "rhythm-harmony-phrase"
  | "trusted-section-role"
  | "same-role-stem-groove";

export function resolveLiveStemDonorOffset(input: {
  explicitOffsetSeconds: number | null;
  sectionOffsetSeconds: number | null;
  beatOffsetSeconds: number | null;
  beatOffsetBasis?: "beat" | "downbeat";
  sameRoleGrooveCorrectionMs: number | null;
  manualTempoOverride: boolean;
}): { offsetSeconds: number | null; basis: "explicit" | "section" | "same-role-stem-groove" | "beat" | "downbeat" | "unavailable" } {
  if (input.explicitOffsetSeconds !== null) {
    return { offsetSeconds: input.explicitOffsetSeconds, basis: "explicit" };
  }
  if (input.sectionOffsetSeconds !== null) {
    return { offsetSeconds: input.sectionOffsetSeconds, basis: "section" };
  }
  if (input.beatOffsetSeconds === null) return { offsetSeconds: null, basis: "unavailable" };
  const correctionMs = input.sameRoleGrooveCorrectionMs;
  if (!input.manualTempoOverride && correctionMs !== null && Number.isFinite(correctionMs)
    && Math.abs(correctionMs) >= 8 && Math.abs(correctionMs) <= 35) {
    return {
      offsetSeconds: input.beatOffsetSeconds + correctionMs / 1000,
      basis: "same-role-stem-groove",
    };
  }
  return { offsetSeconds: input.beatOffsetSeconds, basis: input.beatOffsetBasis ?? "beat" };
}

export type LiveStemGrooveCorrection =
  | {
      status: "measured";
      correctionMs: number;
      comparedOnsets: number;
      beforeErrorMs: number;
      afterErrorMs: number;
      reason: string;
    }
  | {
      status: "unavailable";
      correctionMs: 0;
      comparedOnsets: 0;
      beforeErrorMs: null;
      afterErrorMs: null;
      reason: string;
    };

/**
 * Apply one small live donor phase correction only when persisted onset
 * evidence exists for the same stem role on both tracks. This is a common
 * translation, never per-hit quantisation or a substitute for section labels.
 */
export function liveStemGrooveCorrection(
  recipient: StemGrooveEvidence,
  donor: StemGrooveEvidence,
  timing: {
    bedRatio: number;
    donorRatio: number;
    sourceOffsetMs: number;
    entryMs: number;
    endMs: number;
  },
): LiveStemGrooveCorrection {
  const unavailable = (reason: string): LiveStemGrooveCorrection => ({
    status: "unavailable",
    correctionMs: 0,
    comparedOnsets: 0,
    beforeErrorMs: null,
    afterErrorMs: null,
    reason,
  });
  if (recipient.role !== donor.role) {
    return unavailable("Only matching stem roles can authorize a live phase correction.");
  }
  if (recipient.status !== "measured") return unavailable(`Recipient ${recipient.role} evidence unavailable: ${recipient.reason}`);
  if (donor.status !== "measured") return unavailable(`Donor ${donor.role} evidence unavailable: ${donor.reason}`);
  if (Math.min(recipient.confidence, donor.confidence) < 0.8) {
    return unavailable("Independent same-role stem timing confidence is below 0.8.");
  }
  const result = proposeGrooveEntryShift(recipient, donor, timing);
  if (result.shiftMs === 0) return unavailable(result.reason);
  return {
    status: "measured",
    correctionMs: result.shiftMs,
    comparedOnsets: result.comparedOnsets,
    beforeErrorMs: result.beforeErrorMs!,
    afterErrorMs: result.afterErrorMs!,
    reason: result.reason,
  };
}

export type LiveStemSectionAlignmentCandidate = {
  offsetSeconds: number;
  stretchRatio: number;
  donorEntryMs: number;
  /** Only strict music-window matches may be selected automatically. */
  automaticEligible: boolean;
  auditionOnlyReason: string | null;
  basis: LiveStemSectionAlignmentBasis;
  donorSectionIndex: number;
  recipientSectionIndex: number;
  donorWindowStartMs: number;
  donorWindowEndMs: number;
  recipientWindowStartMs: number;
  recipientWindowEndMs: number;
  rhythmSimilarity: number | null;
  harmonySimilarity: number | null;
  durationSimilarity: number | null;
  rhythmMeasurementConfidence: number | null;
  harmonyMeasurementConfidence: number | null;
  recipientBoundaryConfidence: number;
  donorBoundaryConfidence: number;
  recipientBeatConfidence: number | null;
  donorBeatConfidence: number | null;
  transpositionSemitones: number | null;
  vocalTimingSimilarity: number | null;
  vocalTimingMatchedEvents: number | null;
  vocalTimingRecipientEventCount: number | null;
  vocalTimingDonorEventCount: number | null;
  vocalTimingBasis: "voiced-phrase" | "vocal-activity" | null;
  /** Confidence-weighted local voiced-run/rest overlap; not semantic lyric alignment. */
  vocalPhraseShapeSimilarity: number | null;
  vocalPhraseShapeBasis: "voiced-run" | "vocal-activity" | null;
  /** Same-role beat-level activity-shape similarity; null means it was not measured. */
  roleActivitySimilarity: number | null;
  roleActivityType: string | null;
};

const MAX_LIVE_STEM_ALIGNMENT_CANDIDATES = 5;
const LIVE_VOCAL_AUDITION_RHYTHM_SIMILARITY_MIN = 0.3;
const LIVE_VOCAL_AUDITION_DURATION_SIMILARITY_MIN = 0.8;

/**
 * Returns distinct, source-verified alternatives at the current recipient
 * playhead. Similarity and measurement confidence remain separate; these are
 * local audio-window matches, not semantic phrase or section labels.
 */
export function liveStemSectionAlignmentCandidates(
  recipientSections: readonly LiveStemSection[] | null | undefined,
  donorSections: readonly LiveStemSection[] | null | undefined,
  recipientPositionSeconds: number,
  stretchRatio: number,
  evidence?: LiveStemSectionEvidence,
  maxCandidates = MAX_LIVE_STEM_ALIGNMENT_CANDIDATES,
): LiveStemSectionAlignmentCandidate[] {
  if (
    !Array.isArray(recipientSections)
    || !Array.isArray(donorSections)
    || recipientSections.length === 0
    || donorSections.length === 0
    || !Number.isFinite(recipientPositionSeconds)
    || recipientPositionSeconds < 0
    || !Number.isFinite(stretchRatio)
    || stretchRatio <= 0
    || !Number.isInteger(maxCandidates)
    || maxCandidates < 1
    || maxCandidates > 20
  ) return [];

  const validSections = (sections: readonly LiveStemSection[]) => sections.every((section, index) =>
    section.sectionIndex === index
    && Number.isSafeInteger(section.startMs)
    && Number.isSafeInteger(section.endMs)
    && section.endMs > section.startMs
    && Number.isInteger(section.startBeatIndex)
    && Number.isInteger(section.endBeatIndex)
    && section.endBeatIndex > section.startBeatIndex
    && typeof section.label === "string"
    && section.label.trim().length > 0
    && Number.isFinite(section.labelConfidence)
    && section.labelConfidence >= 0
    && section.labelConfidence <= 1
    && Number.isFinite(section.structuralConfidence)
    && section.structuralConfidence >= 0
    && section.structuralConfidence <= 1
    && (index === 0 || section.startMs >= sections[index - 1].endMs),
  );
  if (!validSections(recipientSections) || !validSections(donorSections)) return [];

  const recipientMs = recipientPositionSeconds * 1000;
  const recipient = recipientSections.find((section) =>
    recipientMs >= section.startMs && recipientMs < section.endMs,
  );
  if (!recipient || recipient.structuralConfidence < LIVE_STEM_SECTION_BOUNDARY_CONFIDENCE_MIN) return [];
  const anyFingerprint = [...recipientSections, ...donorSections]
    .some((section) => section.passageFingerprint !== undefined && section.passageFingerprint !== null);
  const fitsDonorStem = (candidate: LiveStemSectionAlignmentCandidate) => {
    const durationMs = evidence?.donorStemDurationMs;
    return durationMs === undefined || durationMs === null
      || (Number.isFinite(durationMs) && durationMs > 0 && candidate.donorWindowEndMs <= durationMs);
  };
  if (anyFingerprint) {
    return (evidence
      ? livePhraseSectionAlignmentCandidates(
        recipientSections,
        donorSections,
        recipient,
        recipientPositionSeconds,
        stretchRatio,
        evidence,
        maxCandidates,
      )
      : []).filter(fitsDonorStem);
  }
  const role = comparableSectionLabel(recipient.label);
  if (!role || recipient.labelConfidence < LIVE_STEM_SECTION_ROLE_CONFIDENCE_MIN) return [];
  const recipientBeatLength = recipient.endBeatIndex - recipient.startBeatIndex;
  const recipientTrackEnd = recipientSections.at(-1)?.endBeatIndex ?? 0;
  const donorTrackEnd = donorSections.at(-1)?.endBeatIndex ?? 0;
  if (recipientTrackEnd <= 0 || donorTrackEnd <= 0) return [];
  const vocalRoleOnly = evidence?.stemType === "vocals";
  const recipientPhase = recipient.startBeatIndex / recipientTrackEnd;
  const donors = donorSections
    .filter((candidate) => comparableSectionLabel(candidate.label) === role
      && candidate.labelConfidence >= LIVE_STEM_SECTION_ROLE_CONFIDENCE_MIN
      && candidate.structuralConfidence >= LIVE_STEM_SECTION_BOUNDARY_CONFIDENCE_MIN
      && (evidence?.donorStemDurationMs === undefined || evidence.donorStemDurationMs === null
        || (Number.isFinite(evidence.donorStemDurationMs) && evidence.donorStemDurationMs > 0
          && candidate.endMs <= evidence.donorStemDurationMs))
      && Math.abs((candidate.endBeatIndex - candidate.startBeatIndex) - recipientBeatLength) <= 4)
    .sort((left, right) =>
      Math.abs(left.startBeatIndex / donorTrackEnd - recipientPhase)
      - Math.abs(right.startBeatIndex / donorTrackEnd - recipientPhase),
    );
  return donors.slice(0, maxCandidates).flatMap((candidate) => {
    const offsetSeconds = (candidate.startMs * stretchRatio - recipient.startMs) / 1000;
    const donorEntryMs = (recipientMs + offsetSeconds * 1000) / stretchRatio;
    const recipientDurationMs = recipient.endMs - recipient.startMs;
    const donorDurationMs = candidate.endMs - candidate.startMs;
    if (!Number.isFinite(donorEntryMs)
      || donorEntryMs < candidate.startMs
      || donorEntryMs >= candidate.endMs) return [];
    return [{
      offsetSeconds,
      stretchRatio,
      donorEntryMs,
      automaticEligible: !vocalRoleOnly,
      auditionOnlyReason: vocalRoleOnly
        ? "Matching section labels are hypotheses, not proof of vocal phrase timing; audition this entry or choose a manual start."
        : null,
      basis: "trusted-section-role" as const,
      donorSectionIndex: candidate.sectionIndex,
      recipientSectionIndex: recipient.sectionIndex,
      donorWindowStartMs: candidate.startMs,
      donorWindowEndMs: candidate.endMs,
      recipientWindowStartMs: recipient.startMs,
      recipientWindowEndMs: recipient.endMs,
      rhythmSimilarity: null,
      harmonySimilarity: null,
      durationSimilarity: Math.min(recipientDurationMs, donorDurationMs * stretchRatio)
        / Math.max(recipientDurationMs, donorDurationMs * stretchRatio),
      rhythmMeasurementConfidence: null,
      harmonyMeasurementConfidence: null,
      recipientBoundaryConfidence: recipient.structuralConfidence,
      donorBoundaryConfidence: candidate.structuralConfidence,
      recipientBeatConfidence: evidence?.recipientBeatConfidence ?? null,
      donorBeatConfidence: evidence?.donorBeatConfidence ?? null,
      transpositionSemitones: null,
      vocalTimingSimilarity: null,
      vocalTimingMatchedEvents: null,
      vocalTimingRecipientEventCount: null,
      vocalTimingDonorEventCount: null,
      vocalTimingBasis: null,
      vocalPhraseShapeSimilarity: null,
      vocalPhraseShapeBasis: null,
      roleActivitySimilarity: null,
      roleActivityType: null,
    }];
  }).filter(fitsDonorStem);
}

/** Re-project a reviewed window onto the live clock; never carry it across a
 * seek outside that window or a changed tempo match. */
export function liveStemCandidateDonorEntryMs(
  candidate: LiveStemSectionAlignmentCandidate,
  recipientPositionSeconds: number,
  currentStretchRatio: number,
): number | null {
  if (!Number.isFinite(recipientPositionSeconds) || recipientPositionSeconds < 0
    || !Number.isFinite(currentStretchRatio) || currentStretchRatio <= 0
    || !Number.isFinite(candidate.stretchRatio)
    || Math.abs(candidate.stretchRatio - currentStretchRatio) > 1e-9
    || !Number.isFinite(candidate.offsetSeconds)
    || ![candidate.recipientWindowStartMs, candidate.recipientWindowEndMs,
      candidate.donorWindowStartMs, candidate.donorWindowEndMs].every(Number.isFinite)
    || candidate.recipientWindowStartMs >= candidate.recipientWindowEndMs
    || candidate.donorWindowStartMs >= candidate.donorWindowEndMs) return null;
  const positionMs = recipientPositionSeconds * 1000;
  if (positionMs < candidate.recipientWindowStartMs || positionMs >= candidate.recipientWindowEndMs) return null;
  const donorMs = (positionMs + candidate.offsetSeconds * 1000) / currentStretchRatio;
  if (!Number.isFinite(donorMs)
    || donorMs < candidate.donorWindowStartMs || donorMs >= candidate.donorWindowEndMs) return null;
  return Math.min(candidate.donorWindowEndMs - 1, Math.max(candidate.donorWindowStartMs, Math.round(donorMs)));
}

type VocalEntryTrack = SectionClockCarrier & {
  beatConfidence: number | null;
  sections: LiveStemSection[] | null;
  voicedPhraseIntervals: VocalInterval[] | null;
};

function vocalEntrances(track: VocalEntryTrack) {
  const grid = orderedBeatGrid(sectionMeasurementGrid(track));
  const confidence=track.sectionOrdinalClock===undefined ? track.beatConfidence : track.sectionOrdinalClock?.confidence ?? null;
  const runs = track.voicedPhraseIntervals;
  if (!grid || !runs?.length || !Number.isFinite(confidence)
    || confidence! < 0.6 || confidence! > 1) return [];
  return (track.sections ?? []).flatMap((section) => {
    if (!section.sourceChecksumSha256) return [];
    const evidence = parsePassageFingerprint(section.passageFingerprint, {
      sourceChecksumSha256: section.sourceChecksumSha256,
      startBeatIndex: section.startBeatIndex,
      endBeatIndex: section.endBeatIndex,
    })?.vocalActivity;
    if (evidence?.status !== "measured") return [];
    return (evidence.value.entryBeds ?? []).flatMap((bed) => {
      const beats = grid.slice(bed.startBeatIndex, bed.startBeatIndex + 8);
      const end = beatBoundaryMs(grid, bed.startBeatIndex + 8);
      if (beats.length !== 8 || end === null) return [];
      const period = (end - beats[0]!) / 8;
      const index = runs.findIndex((r) => r.confidence >= 0.8 && r.confidence <= 1
        && Math.abs(r.startMs - beats[0]!) <= period / 4
        && Math.abs(r.endMs - end) <= period / 2);
      if (index < 0) return [];
      const run = runs[index]!;
      const restStart = runs[index - 1]?.endMs ?? 0;
      if (run.startMs - restStart < period) return [];
      return [{ bed, beats, end, period, run, restStart }];
    });
  });
}

function centeredSimilarity(left: number[], right: number[]) {
  const center = (values: number[]) => {
    const mean = values.reduce((sum, n) => sum + n, 0) / values.length;
    return values.map((n) => n - mean);
  };
  const a = center(left);
  const b = center(right);
  const norm = Math.hypot(...a) * Math.hypot(...b);
  return norm > 1e-6 ? a.reduce((sum, n, i) => sum + n * b[i]!, 0) / norm : 0;
}

/** Sustained chords and bass change mean power even when attacks line up.
 * Compare the positive energy changes across every subdivision, excluding
 * the first (we don't know its previous level). Require agreement globally
 * and in each harmonic cell, plus a matching local accent contour. */
function vocalBedRhythm(left: number[], right: number[]) {
  const power = centeredSimilarity(left, right);
  if (power >= PASSAGE_MATCH_SIMILARITY_THRESHOLD) return power;
  const rises = (energy: number[]) => energy.slice(1).map((value, i) => Math.max(0, value - energy[i]!));
  const a = rises(left);
  const b = rises(right);
  const localPower = (energy: number[]) => [0, 8, 16, 24].flatMap((start) => {
    const cell = energy.slice(start, start + 8);
    const peak = Math.max(...cell);
    return cell.map((value) => peak > 0 ? value / peak : 0);
  });
  const cells = [0, 8, 16, 24].map((start) => {
    const from = Math.max(0, start - 1);
    return centeredSimilarity(a.slice(from, start + 7), b.slice(from, start + 7));
  });
  return Math.min(centeredSimilarity(localPower(left), localPower(right)), centeredSimilarity(a, b), ...cells);
}

/** Independent native-speed path for a measured rest followed by a complete
 * eight-beat vocal. No inferred section labels or global BPM/key guesses.
 * The existing section matcher remains authoritative for all other swaps. */
export function matchUpcomingVocalEntry(
  recipient: VocalEntryTrack, donor: VocalEntryTrack, positionMs: number, donorDurationMs: number,
) {
  if (!Number.isFinite(positionMs) || positionMs < 0 || !Number.isFinite(donorDurationMs)) return null;
  const target = vocalEntrances(recipient).find(({ run, period }) =>
    run.startMs > positionMs && run.startMs - positionMs <= period * 4);
  if (!target) return null;
  const matches = vocalEntrances(donor).flatMap((source) => {
    const tolerance = Math.min(target.period, source.period) / 8;
    const deltas = target.beats.map((beat, i) => source.beats[i]! - beat);
    deltas.push(source.end - target.end);
    // Take the median over the full grid so a noisy first beat cannot set phase.
    const offsetMs = deltas.sort((a, b) => a - b)[4]!;
    const onsetErrorMs = Math.abs(source.run.startMs - offsetMs - target.run.startMs);
    if (deltas.some((delta) => Math.abs(delta - offsetMs) > tolerance)
      || onsetErrorMs > tolerance || source.end > donorDurationMs || source.run.endMs > donorDurationMs
      || Math.abs(source.run.endMs - offsetMs - target.run.endMs) > tolerance * 2) return [];
    const fromMs = Math.max(target.restStart, source.restStart - offsetMs);
    // Leave a beat for the save and the existing graph's crossfade.
    const untilMs = Math.min(target.run.startMs, source.run.startMs - offsetMs) - target.period;
    if (fromMs >= untilMs || positionMs >= untilMs) return [];
    const rhythm = vocalBedRhythm(target.bed.energy, source.bed.energy);
    const harmony = [0, 12, 24, 36].map((i) => centeredSimilarity(
      target.bed.chroma.slice(i, i + 12), source.bed.chroma.slice(i, i + 12),
    ));
    if (rhythm < PASSAGE_MATCH_SIMILARITY_THRESHOLD
      || harmony.some((score) => score < PASSAGE_MATCH_SIMILARITY_THRESHOLD)) return [];
    return [{ fromMs, untilMs, offsetMs, onsetErrorMs, rhythm, harmony }];
  });
  return matches.sort((a, b) => a.onsetErrorMs - b.onsetErrorMs || b.rhythm - a.rhythm)[0] ?? null;
}

/** Pick the highest-ranked still-valid entry candidate for a direct live vocal swap. */
export function liveStemAutomaticEntryChoice(
  candidates: readonly LiveStemSectionAlignmentCandidate[],
  recipientPositionSeconds: number,
  currentStretchRatio: number,
): LiveStemSectionAlignmentCandidate | null {
  for (const candidate of candidates) {
    if (!candidate.automaticEligible) continue;
    const donorEntryMs = liveStemCandidateDonorEntryMs(candidate, recipientPositionSeconds, currentStretchRatio);
    if (donorEntryMs !== null) return candidate;
  }
  return null;
}

export function liveStemSectionAlignment(
  recipientSections: readonly LiveStemSection[] | null | undefined,
  donorSections: readonly LiveStemSection[] | null | undefined,
  recipientPositionSeconds: number,
  stretchRatio: number,
  evidence?: LiveStemSectionEvidence,
): { offsetSeconds: number; basis: LiveStemSectionAlignmentBasis } | null {
  const candidate = liveStemSectionAlignmentCandidates(
    recipientSections,
    donorSections,
    recipientPositionSeconds,
    stretchRatio,
    evidence,
    1,
  ).find((entry) => entry.automaticEligible);
  return candidate ? { offsetSeconds: candidate.offsetSeconds, basis: candidate.basis } : null;
}

/** Numeric-offset compatibility wrapper for existing callers and tests. */
export function liveStemSectionOffsetSeconds(
  recipientSections: readonly LiveStemSection[] | null | undefined,
  donorSections: readonly LiveStemSection[] | null | undefined,
  recipientPositionSeconds: number,
  stretchRatio: number,
  evidence?: LiveStemSectionEvidence,
): number | null {
  return liveStemSectionAlignment(
    recipientSections,
    donorSections,
    recipientPositionSeconds,
    stretchRatio,
    evidence,
  )?.offsetSeconds ?? null;
}

/** Snaps an editable donor time to the closest measured vocal/section start.
 * This does not claim that activity is a lyric boundary or that a section is a chorus. */
export function nearestEntryEvidenceMs(
  targetMs: number,
  points: readonly { startMs: number }[] | null | undefined,
): number | null {
  if (!Number.isSafeInteger(targetMs) || targetMs < 0 || !Array.isArray(points)) return null;
  let nearest: number | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const point of points) {
    if (!Number.isSafeInteger(point.startMs) || point.startMs < 0) continue;
    const candidateDistance = Math.abs(point.startMs - targetMs);
    if (candidateDistance < distance) {
      nearest = point.startMs;
      distance = candidateDistance;
    }
  }
  return nearest;
}

export { chooseLiveBassPassage, chooseLiveDrumPassage, findLivePassages, fittedLevelGain, sameVocalTakePitch, suggestLaterInstrumentCueMs, type FittedBacking, type FittedDrumBacking, type LivePassage } from "./live-passage";

/** Maps a persisted donor-clock source start to the transport's playback offset.
 * A null tempo ratio means native pace; the user's chosen source entry still applies. */
export function liveStemDonorEntryOffsetSeconds(
  donorEntryOffsetMs: number | null | undefined,
  recipientPositionSeconds: number,
  stretchRatio: number | null,
): number | null {
  if (donorEntryOffsetMs === null || donorEntryOffsetMs === undefined) return null;
  if (!Number.isSafeInteger(donorEntryOffsetMs) || donorEntryOffsetMs < 0
    || !Number.isFinite(recipientPositionSeconds) || recipientPositionSeconds < 0
    || (stretchRatio !== null && (!Number.isFinite(stretchRatio) || stretchRatio <= 0))) return null;
  return (donorEntryOffsetMs / 1000) * (stretchRatio ?? 1) - recipientPositionSeconds;
}

export interface KeyCompatibility {
  aKey: string | null;
  bKey: string | null;
  shiftSemitones: number | null;
  relationship: "same" | "fifth" | "relative" | "other" | "unknown";
  compatible: boolean;
  reason: string;
}

/** Deterministic key compatibility from the engine's key vocabulary:
 * same key, perfect fifth (±7 semitones), or relative major/minor. */
export function keyCompatibility(aKey: string | null, bKey: string | null): KeyCompatibility {
  const a = normaliseMusicalKey(aKey);
  const b = normaliseMusicalKey(bKey);
  if (a === null || b === null) {
    return { aKey, bKey, shiftSemitones: null, relationship: "unknown", compatible: false, reason: "Key analysis is not complete for both tracks." };
  }
  const shift = semitoneShift(a, b);
  const aMinor = a.endsWith("minor");
  const bMinor = b.endsWith("minor");
  if (shift === 0 && aMinor === bMinor) {
    return { aKey: a, bKey: b, shiftSemitones: shift, relationship: "same", compatible: true, reason: `Same key (${a}).` };
  }
  if ((shift === 5 || shift === -5 || shift === 7 || shift === -7) && aMinor === bMinor) {
    return { aKey: a, bKey: b, shiftSemitones: shift, relationship: "fifth", compatible: true, reason: `Perfect-fifth relationship (${a} → ${b}, ${shift > 0 ? "+" : ""}${shift} semitones).` };
  }
  if (shift === 3 && aMinor !== bMinor) {
    return { aKey: a, bKey: b, shiftSemitones: shift, relationship: "relative", compatible: true, reason: `Relative major/minor (${a} → ${b}).` };
  }
  if (shift === -3 && aMinor !== bMinor) {
    return { aKey: a, bKey: b, shiftSemitones: shift, relationship: "relative", compatible: true, reason: `Relative major/minor (${a} → ${b}).` };
  }
  return {
    aKey: a, bKey: b, shiftSemitones: shift, relationship: "other", compatible: false,
    reason: `Keys ${a} and ${b} share no simple relationship (${shift !== null && shift > 0 ? "+" : ""}${shift} semitones) — the transition may sound clashy.`,
  };
}

export type KeyConfidenceLevel = "confident" | "tentative" | "unavailable";
export interface KeyCompatibilityEvidence extends KeyCompatibility {
  confidenceLevel: KeyConfidenceLevel;
  confidence: number | null;
}

const KEY_COMPATIBILITY_MIN_CONFIDENCE = 0.5;

/** Keep harmonic labels tentative when either source key is ambiguous or stale. */
export function keyCompatibilityEvidence(
  aKey: string | null,
  aConfidence: number | null | undefined,
  bKey: string | null,
  bConfidence: number | null | undefined,
): KeyCompatibilityEvidence {
  const compatibility = keyCompatibility(aKey, bKey);
  const validConfidence = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
  if (
    compatibility.relationship === "unknown"
    || !validConfidence(aConfidence)
    || !validConfidence(bConfidence)
  ) {
    return { ...compatibility, confidenceLevel: "unavailable", confidence: null };
  }

  const confidence = Math.min(aConfidence as number, bConfidence as number);
  return {
    ...compatibility,
    confidenceLevel: confidence >= KEY_COMPATIBILITY_MIN_CONFIDENCE ? "confident" : "tentative",
    confidence,
  };
}

// ------------------------------------------------------------ beat alignment

export interface BeatAlignedStart {
  ok: boolean;
  /** Where in the OUTGOING track the transition starts (ms from track start). */
  startInCurrentMs: number | null;
  /** Where the INCOMING track should begin playback (ms from its start). */
  incomingOffsetMs: number | null;
  approximate: boolean;
  reason: string;
}

/**
 * Deterministic start-time alignment from VERIFIED beat positions:
 *  - find the outgoing track's next beat/bar boundary at/after the current
 *    position (a bar = every 4th beat, counted from the grid's first beat);
 *  - snap the incoming track's start to ITS nearest beat so both begin on
 *    analyzed beats.
 *
 * This aligns START TIMES only — ongoing phase sync is not enforced (browser
 * audio clocks are not sample-locked), which `approximate: true` states
 * honestly. No beat grid → explicit unavailability, never a guess.
 */
export function beatAlignedTransitionStart(
  currentBeatGridMs: unknown,
  incomingBeatGridMs: unknown,
  currentPositionMs: number,
  mode: "beat" | "bar",
): BeatAlignedStart {
  const currentBeats = usableBeatGrid(currentBeatGridMs);
  const incomingBeats = usableBeatGrid(incomingBeatGridMs);
  if (currentBeats === null || incomingBeats === null) {
    return { ok: false, startInCurrentMs: null, incomingOffsetMs: null, approximate: true, reason: "Beat grids are not available for both tracks — use a manual transition." };
  }
  const now = Number.isFinite(currentPositionMs) ? Math.max(0, currentPositionMs) : 0;
  const step = mode === "bar" ? 4 : 1;
  const candidates = currentBeats.filter((_, index) => index % step === 0);
  const boundary = candidates.find((beat) => beat >= now) ?? currentBeats[currentBeats.length - 1];
  const incomingStart = nearestBeat(0, incomingBeats) ?? incomingBeats[0];
  return {
    ok: true,
    startInCurrentMs: boundary,
    incomingOffsetMs: incomingStart,
    approximate: true,
    reason: `${mode === "bar" ? "Bar" : "Beat"}-aligned start (verified beats; start-time alignment only, not ongoing phase sync).`,
  };
}

// ------------------------------------------------------- evidence labeling

/** Select a verified cue which leaves room for the entire automatic fade.
 * Unlike manual alignment, never clamp to a beat past the last usable bar. */
export function automaticTransitionCue(
  cfg: TransitionConfig,
  durationSeconds: number,
  currentBeatGridMs: unknown,
  incomingBeatGridMs: unknown,
): BeatAlignedStart {
  const latestMs = Math.max(0, durationSeconds - cfg.crossfadeSeconds) * 1000;
  if (cfg.mode === "manual") {
    return { ok: true, startInCurrentMs: latestMs, incomingOffsetMs: 0, approximate: true, reason: "Automatic crossfade." };
  }
  const aligned = beatAlignedTransitionStart(currentBeatGridMs, incomingBeatGridMs, 0, cfg.mode);
  if (!aligned.ok) return aligned;
  const beats = usableBeatGrid(currentBeatGridMs)!;
  const step = cfg.mode === "bar" ? 4 : 1;
  const cue = beats.filter((beat, index) => index % step === 0 && beat <= latestMs).at(-1);
  if (cue === undefined || cfg.crossfadeSeconds > durationSeconds) {
    return { ...aligned, ok: false, startInCurrentMs: null, reason: "No verified cue leaves enough time for the automatic fade." };
  }
  return { ...aligned, startInCurrentMs: cue };
}

/** Transition cues must use the actual retained rhythm clock, never the
 * original source grid after an independent drum placement or kept lead.
 * A measured beat is not automatically the first beat of a bar. The two
 * grids can come from different verified analyses of the same source; bind
 * actual downbeats to nearby selected-clock beats before permitting Bar. */
export type SessionTransitionClock={beats:number[]|null;downbeats:number[]|null;reason:string|null};
export function resolveSessionTransitionClock(input:{beatGridMs:unknown;beatConfidence:unknown;downbeatGridMs:unknown;downbeatConfidence:unknown;independentRhythm?:boolean;keptClock?:boolean}):SessionTransitionClock{
 if(input.independentRhythm||input.keptClock)return {beats:null,downbeats:null,reason:"The selected drum placement or kept lead needs its own measured transition clock."};
 const beats=usableBeatGrid(input.beatGridMs);
 if(!beats||beats.length<2||!hasReliableSessionBeatEvidence(input.beatConfidence)||beats.some((b,i)=>i>0&&b<=beats[i-1]!))return {beats:null,downbeats:null,reason:"The current rhythm does not have a reliable measured beat grid."};
 const rawDown=usableBeatGrid(input.downbeatGridMs);
 const downbeats=hasReliableSessionDownbeatEvidence(input.downbeatConfidence,input.downbeatGridMs)&&rawDown
  ? rawDown.map(b=>nearestBeat(b,beats)).filter((b):b is number=>b!==null):null;
 const bound=downbeats&&rawDown&&downbeats.length===rawDown.length&&downbeats.length>=2&&downbeats.every((b,i)=>Math.abs(b-rawDown[i]!)<=35&&(!i||b>downbeats[i-1]!))?downbeats:null;
 return {beats,downbeats:bound,reason:null};
}
function transitionBoundaryClock(clock:SessionTransitionClock,mode:"beat"|"bar"){return mode==="bar"?clock.downbeats:clock.beats;}
const unavailableTransition=(reason:string):BeatAlignedStart=>({ok:false,startInCurrentMs:null,incomingOffsetMs:null,approximate:true,reason});
/** Production session entry: explicit measured downbeats, not index 0 mod 4.
 * Source coordinates stay fixed under a constant playback-rate change. */
export function authoritativeTransitionStart(current:SessionTransitionClock,incoming:SessionTransitionClock,positionMs:number,mode:"beat"|"bar"):BeatAlignedStart{
 const a=transitionBoundaryClock(current,mode),b=transitionBoundaryClock(incoming,mode);
 if(!a||!b)return unavailableTransition(current.reason??incoming.reason??(mode==="bar"?"Measured downbeats are not available for both active tracks — use beat or manual transition.":"Measured beat grids are not available — use a manual transition."));
 if(!Number.isFinite(positionMs))return unavailableTransition("The current transport position is unavailable.");
 const next=a.find(t=>t>=Math.max(0,positionMs));
 if(next===undefined)return unavailableTransition("There is no measured boundary remaining in the active track.");
 return {ok:true,startInCurrentMs:next,incomingOffsetMs:b[0]!,approximate:true,reason:`${mode==="bar"?"Measured downbeat":"Measured beat"}-aligned start (start-time alignment only, not ongoing phase sync).`};
}
/** Crossfade duration is WALL time. Source media runs at its effective rate.
 * At 1.25x a 4-second fade consumes five source seconds, not four. A variable
 * or unknown clock must not be flattened into a nominal constant rate. */
export function authoritativeAutomaticTransitionCue(cfg:TransitionConfig,durationSeconds:number,sourceRate:number|null,current:SessionTransitionClock,incoming:SessionTransitionClock):BeatAlignedStart{
 if(sourceRate===null||!Number.isFinite(sourceRate)||sourceRate<=0||!Number.isFinite(durationSeconds)||durationSeconds<=0)return unavailableTransition("The active variable or unavailable transport clock cannot guarantee this automatic fade. Use a manual transition.");
 const latest=durationSeconds*1000-cfg.crossfadeSeconds*1000*sourceRate;
 if(latest<0)return unavailableTransition("No complete automatic fade fits the active playback rate.");
 if(cfg.mode==="manual")return {ok:true,startInCurrentMs:latest,incomingOffsetMs:0,approximate:true,reason:"Automatic crossfade at the actual playback rate."};
 const aligned=authoritativeTransitionStart(current,incoming,0,cfg.mode);
 if(!aligned.ok)return aligned;
 const cue=transitionBoundaryClock(current,cfg.mode)!.filter(t=>t<=latest).at(-1);
 return cue===undefined?unavailableTransition("No measured cue leaves enough time for the automatic fade at the active playback rate."):{...aligned,startInCurrentMs:cue};
}
export function remainingTransitionWallSeconds(durationSeconds:number,sourcePosition:number,sourceRate:number|null):number|null{
 if(sourceRate===null||!Number.isFinite(sourceRate)||sourceRate<=0||!Number.isFinite(durationSeconds)||!Number.isFinite(sourcePosition))return null;
 return Math.max(0,durationSeconds-sourcePosition)/sourceRate;
}

/** A delayed/backgrounded clock must not turn a verified cue into an off-beat fade.
 * Browser alignment is approximate; allow the existing 350ms control window. */
export function automaticCueTiming(positionMs: number, cueMs: number): "wait" | "start" | "missed" {
  if (positionMs < cueMs) return "wait";
  return positionMs - cueMs <= 350 ? "start" : "missed";
}

/** How strongly a compatibility claim is backed: real analysis evidence,
 * an honest approximation, or nothing (never blurred — P5 STEP 7). */
export type EvidenceLevel = "real" | "approximate" | "unavailable";

export interface EvidenceLabel {
  level: EvidenceLevel;
  label: string;
}

export interface CompatibilityEvidence {
  tempo: EvidenceLabel;
  key: EvidenceLabel;
  /** null when the transition mode has no alignment concept (manual). */
  alignment: EvidenceLabel | null;
}

/** Deterministic REAL / APPROXIMATE / UNAVAILABLE evidence labels from the
 * analyses that actually exist. Never "real" without analysis; alignment on
 * verified beat grids is start-time alignment only (the reason prose in the
 * compatibility panel always carries that scope). */
export function compatibilityEvidence(
  currentAnalysis: {
    bpm: number | null;
    bpmConfidence?: number | null;
    musicalKey: string | null;
    keyConfidence?: number | null;
    beatGridMs: number[] | null;
    beatConfidence?: number | null;
  } | null,
  nextAnalysis: {
    bpm: number | null;
    bpmConfidence?: number | null;
    musicalKey: string | null;
    keyConfidence?: number | null;
    beatGridMs: number[] | null;
    beatConfidence?: number | null;
  } | null,
  mode: TransitionMode,
): CompatibilityEvidence {
  const bothBpm = currentAnalysis?.bpm != null && nextAnalysis?.bpm != null;
  const bothKey = currentAnalysis?.musicalKey != null && nextAnalysis?.musicalKey != null;
  const bothGrids = currentAnalysis?.beatGridMs != null && nextAnalysis?.beatGridMs != null;
  const confident = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) && value >= 0.5 && value <= 1;
  const tempoConfident = bothBpm && confident(currentAnalysis?.bpmConfidence) && confident(nextAnalysis?.bpmConfidence);
  const keyConfident = bothKey && confident(currentAnalysis?.keyConfidence) && confident(nextAnalysis?.keyConfidence);
  const beatConfident = bothGrids && confident(currentAnalysis?.beatConfidence) && confident(nextAnalysis?.beatConfidence);
  let alignment: EvidenceLabel | null;
  if (mode === "manual") {
    alignment = null;
  } else if (mode === "beat" || mode === "bar") {
    alignment = !bothGrids
      ? { level: "unavailable", label: "UNAVAILABLE — beat grids missing; use a manual transition" }
      : beatConfident
        ? { level: "real", label: "REAL — confident beat-grid estimates (start-time alignment only)" }
        : { level: "approximate", label: "APPROXIMATE — beat grids exist, but confidence is low or unavailable" };
  } else {
    alignment = { level: "unavailable", label: "UNAVAILABLE — stored mode; section-aware cueing is not implemented" };
  }
  return {
    tempo: !bothBpm
      ? { level: "unavailable", label: "UNAVAILABLE — tempo analysis missing for one or both tracks" }
      : tempoConfident
        ? { level: "real", label: "REAL — confident tempo estimates for both tracks" }
        : { level: "approximate", label: "APPROXIMATE — tempo estimates exist, but confidence is low or unavailable" },
    key: !bothKey
      ? { level: "unavailable", label: "UNAVAILABLE — key analysis missing for one or both tracks" }
      : keyConfident
        ? { level: "real", label: "REAL — key profiles and competing-key margins support both estimates" }
        : { level: "approximate", label: "APPROXIMATE — key estimates exist, but confidence is low or unavailable" },
    alignment,
  };
}

// ------------------------------------------------------------- advancement

export interface SessionOrderEntry {
  id: string;
  trackId: string;
}

export type SessionAdvanceDecision =
  | { action: "play"; sessionTrackId: string; trackId: string }
  | { action: "stop"; reason: "end-of-session" | "empty-session" };

/** The next session track after `currentSessionTrackId` (by position);
 * wraps are the UI's explicit choice (a session ends when it ends). */
export function nextSessionTrack(
  order: SessionOrderEntry[],
  currentSessionTrackId: string | null,
): SessionAdvanceDecision {
  if (order.length === 0) return { action: "stop", reason: "empty-session" };
  if (currentSessionTrackId === null) {
    return { action: "play", sessionTrackId: order[0].id, trackId: order[0].trackId };
  }
  const index = order.findIndex((entry) => entry.id === currentSessionTrackId);
  if (index === -1 || index + 1 >= order.length) return { action: "stop", reason: "end-of-session" };
  const next = order[index + 1];
  return { action: "play", sessionTrackId: next.id, trackId: next.trackId };
}

/** Natural advancement belongs to the complete current playback bank, not
 * an ended callback from a short donor, staged asset or stale media element.
 * Other retained lanes must have reached the real end or be within a
 * small synchronized-clock boundary. A single false EOF cannot skip a song. */
export function sessionMediaBankReachedEnd(input:{durationSeconds:number;endedAssetId:string;activeAssetIds:readonly string[];current:readonly {assetId:string;ended:boolean;currentTime:number}[]}):boolean{
 const {durationSeconds:d,endedAssetId,activeAssetIds:ids,current}=input;
 if(!Number.isFinite(d)||d<=0||!ids.length||new Set(ids).size!==ids.length||!ids.includes(endedAssetId)||
  current.length!==ids.length||new Set(current.map(c=>c.assetId)).size!==ids.length||
  current.some(c=>!ids.includes(c.assetId)||!Number.isFinite(c.currentTime)||c.currentTime<0))return false;
 const event=current.find(c=>c.assetId===endedAssetId);
 return !!event?.ended&&current.some(c=>c.ended&&c.currentTime>=d-.1)&&current.every(c=>c.ended||c.currentTime>=d-.2);
}

// --------------------------------------------------------------- stem swap

export interface StemSwapCandidateStem {
  stemType: string;
  engine: string;
}

export type StemSwapValidation =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * A stem swap requires BOTH tracks to really have the requested stem:
 * the current track needs the layer being replaced (it is playing), and the
 * donor needs a real separated stem of that type to lend. Passthrough
 * "source" stems cannot donate a stem layer — that would be relabeling, not
 * swapping. Both conditions are checked against real stem rows.
 */
export function validateStemSwap(
  currentStems: StemSwapCandidateStem[],
  donorStems: StemSwapCandidateStem[],
  stemType: string,
): StemSwapValidation {
  const isReal = (stem: StemSwapCandidateStem) => stem.engine !== "passthrough-unseparated";
  if (!currentStems.some((stem) => isReal(stem) && stem.stemType === stemType)) {
    return { ok: false, reason: `The current track has no real “${stemType}” stem layer to replace.` };
  }
  if (!donorStems.some((stem) => isReal(stem) && stem.stemType === stemType)) {
    return { ok: false, reason: `The donor track has no separated “${stemType}” stem to lend.` };
  }
  return { ok: true };
}

export { planRecipientDrumRests, recipientDrumRestOptions } from "./recipient-drum-rests";
