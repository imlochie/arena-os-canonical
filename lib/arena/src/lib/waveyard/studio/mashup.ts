/**
 * The mashup brain — song × song (vision: "Waveyard's main goal will always
 * be making mashups and extending songs").
 *
 * planMashup composes the app's EXISTING analysis primitives into a full,
 * explained decision: which tempo wins, how the vocal is stretched and
 * pitched, where it enters, and why every choice was made. renderMashup
 * turns the plan into real PCM using the elastic primitives (WSOLA stretch,
 * sinc pitch shift) — the same math the session layer uses.
 *
 * Authority rules (the user's, verbatim: "if my work is better to my ears
 * we keep that"): a plan is a PROPOSAL. Nothing here mutates a source, and
 * the render is stateless — the user's own arrangement is never touched.
 */

import { pitchShift, timeStretch, type TimeStretchMapPoint } from "../elastic";
import {acceptedOrdinaryDeepPhysicalRate,type OrdinaryDeepPhysicalRateDecision} from "./ordinary-deep-physical-rate";
export type {OrdinaryDeepPhysicalRateDecision} from "./ordinary-deep-physical-rate";
import type {NativeDeepPhysicalRate} from "./native-deep-physical-rate";
import type { FullLengthVocalHarmonyFit } from "./full-length-vocal-harmony";
export { fitFullLengthVocalHarmony, measureVocalBackingPitchBank, chooseJointLoopVocalPlacement } from "./full-length-vocal-harmony";
import type { FullLengthBassFit } from "./full-length-bass-fit";
export { fitFullLengthBass, type HarmonicSalienceWindow } from "./full-length-bass-fit";
import type { FullLengthRoleEntry } from "./full-length-role-entry";
export { fitFullLengthRoleEntries } from "./full-length-role-entry";
import type { FullLengthInstrumentFit } from "./full-length-instrument-fit";
export { fitFullLengthInstrument } from "./full-length-instrument-fit";
import { analyzePocket, rankPockets, type PhrasePocket } from "./phrase-pocket";
import { analyseDrumTexture, findRapidTextureRuns } from "./drum-texture-context";
import { compareMappedVocalDrumContext, measureVocalEnergyAttacks, compareMappedBandPatternContacts } from "./vocal-drum-context";
import { chooseDeliveryContextCandidate, type DeliveryContextCandidate, type DeliveryContextDecision } from "./delivery-context-selection";
import { observedOctaveGrids, consensusOctavePocketPlacement } from "./octave-pocket-clock";
import { measureFourBeatPatternHypotheses, consensusDrumTextureRegions } from "./drum-pattern-evidence";
import type {DeliveryPauseRenderProof} from "./delivery-pause-render";
import type { DeliveryPausePhaseProof } from "./delivery-pause-phase";
import type { DeliverySpaceEnvelope, DeliveryMelodicRole } from "./delivery-space";
import type { AutomationPoint } from "../types/arrangement-automation";
import { donorClipTempoMap, FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT, type LocalTempoMap } from "./local-tempo-map";
import { buildMashupDuckCurve, duckDepthAt } from "./mashup-duck";
import { repeatMeasuredBackingGrid } from "./backing-loop-grid";
import {
  classifyCompositionClockConflict,
  type CompositionClockReading,
} from "./composition-clock";
import { scoreStableNoteHarmony } from "./note-harmony";
import type { StereoBuffer } from "../mixer/dsp";
import { keyCompatibility } from "../library/session-logic";
import { semitoneShift } from "../types/musical-key";
import { analysePcm, tempoCandidates, type AnalysisResult } from "../worker-local/analysis-engine";
import {
  hasReliableMixingConfidence,
  trustedAnalysisBeatGrid,
  trustedAnalysisBpm,
  trustedAnalysisKey,
} from "../types/analysis-confidence";
import { comparePassageCompatibility, type PassageFingerprint, type PassageRollingWindow } from "../types/passage-compatibility";
import {
  HARMONY_TEMPLATE_MIN_MARGIN,
  harmonyPitchClasses,
  type HarmonyEvent,
} from "../types/harmony-analysis";
import {
  MIN_VOCAL_ACTIVITY_CONFIDENCE,
  LOCAL_VOCAL_ANALYSIS_ENGINE,
  LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
  type VocalActivityInterval,
  type VocalPhrase,
  type VocalPitchFrame,
} from "../types/vocal-analysis";
import { currentEvidenceValue, type MusicalEvidencePacket } from "./musical-evidence";
import { currentSectionOrdinalClock, sectionOrdinalBoundaryMs, type SectionOrdinalClock } from "./section-ordinal-clock";
import {
  finishMashupMix,
  measureMashupMixStage,
  planMashupBalance,
  unmeasuredBalance,
  MASHUP_LIMITER_CEILING,
  FULL_TRUE_PEAK_MAX_SECONDS,
  type MashupMixResult,
} from "./mashup-mix-bus";
import { hasReliableSessionDownbeatEvidence } from "../session-dj-controls";
import { assessPerformancePhase, compareStemGrooves, proposeGrooveEntryShift, type StemGrooveEvidence, type PerformancePhaseAssessment } from "../types/stem-groove";

export const MASHUP_PLANNER_ENGINE = "waveyard-mashup-planner-v14";
export const MASHUP_RENDER_ENGINE = "waveyard-mashup-render-v1";

export type MashupSection = {
  id?: string;
  label: string;
  startMs: number;
  endMs: number;
  startBeatIndex?: number;
  endBeatIndex?: number;
  passageFingerprint?: PassageFingerprint | null;
};

export type MashupTransientEvent = {
  timestampMs: number;
  strength: number;
  confidence: number;
};

export type MashupSourceProfile = {
  /** Independent, request-local isolated-stem onset measurements, not full-mix drum labels. */
  stemGrooves?: StemGrooveEvidence[];
  role: "vocals" | "instrumental";
  sourceAssetId?: string;
  sourceChecksumSha256?: string;
  /** Exact request-selected separated vocal, independent of the latest analysis row. */
  selectedVocalStemIdentity?: { stemAssetId: string; stemChecksumSha256: string } | null;
  bpm: number | null;
  bpmConfidence?: number | null;
  /**
   * Where this profile's tempo came from. `source-clock` (the default) is the
   * source's own measurement and survives a stem-role change; a
   * `retained-backing` clock was re-measured on the reduced mix left after
   * roles were removed, so it is a weaker reading of the same timeline and
   * may not displace a verified lead clock.
   */
  tempoEvidenceScope?: "source-clock" | "retained-backing";
  /**
   * Plausible tempi in the same pulse family as `bpm`, strongest first. Used to
   * avoid stretching a vocal to twice the intended speed when a reading is an
   * octave high; absent means "trust `bpm` alone".
   */
  bpmCandidates?: number[] | null;
  musicalKey: string | null;
  keyConfidence?: number | null;
  beatGridMs?: number[] | null;
  beatConfidence?: number | null;
  /**
   * Current desktop-analysis grid phase-fit confidence, recovered from the
   * stored combined beat confidence. Null unless the source resolver verified
   * the exact engine version and source checksum.
   */
  beatGridAlignmentConfidence?: number | null;
  /** Full-mix source analysis; a beat grid alone must never be promoted to a bar grid. */
  downbeatGridMs?: number[] | null;
  downbeatConfidence?: number | null;
  durationMs: number;
  sections: MashupSection[];
  /** Source section/window ordinal clock; null means explicitly unavailable. Never substitute the playback/fit beat grid. */
  sectionOrdinalClock?: SectionOrdinalClock | null;
  /** Opening of retained rhythm foundation, measured on current stem PCM. */
  pocket?: PhrasePocket | null;
  grooveOpening?: { atMs: number; bassLiftDb: number; instrumentLiftDb: number } | null;
  /** Alternating bright drum attacks, not a claimed bar/downbeat grid. */
  backbeatParity?: { parity: 0 | 1; contrastDb: number } | null;
  stems?: Array<{ id: string; stemType: string }>;
  /** Checksum-current isolated-vocal phrase intervals; not lyric transcription. */
  vocalPhrases?: VocalPhrase[];
  /** Checksum-current coarse energy intervals from the isolated vocal stem; not words. */
  vocalActivityIntervals?: VocalActivityInterval[];
  /** Checksum-current monophonic pitch observations from the isolated vocal stem. */
  vocalPitchFrames?: VocalPitchFrame[];
  /** Checksum-current source-relative chord timeline. */
  harmonyEvents?: HarmonyEvent[];
  /** Identifies whether chord evidence came from an isolated bed stem or the full source mix. */
  harmonyEvidenceSource?: "separated-stem" | "source-mix";
  harmonyEvidenceStemType?: string;
  /** Measured from the current isolated bed stems; classes are intentionally absent. */
  drumEvents?: MashupTransientEvent[];
  /** Low-band attacks measured from the current isolated bass stem, not note labels. */
  bassEvents?: MashupTransientEvent[];
  /** Provenance/availability notes for transient evidence loaded by the route. */
  grooveWarnings?: string[];
  /** Canonical evidence snapshot; legacy flat fields remain for test fixtures and older callers. */
  evidence?: MusicalEvidencePacket;
};

export type MashupSegment = {
  /** Placement on the mashup (bed) timeline. */
  mashupStartMs: number;
  mashupEndMs: number;
  /** Span of the source audio this segment carries (before stretch). */
  vocalsFromMs: number;
  vocalsToMs: number;
  /** Trapezoid fade in/out on the segment (ms). */
  crossfadeMs: number;
  /** Preserve the original outer fades when a verified quiet rest is split. */
  fadeInMs?:number;
  fadeOutMs?:number;
  rationale: string;
  /** Optional gentle source-relative WSOLA correction derived from both trusted beat grids. */
  localTempoMap?: LocalTempoMap;
  /** Stem role for multi-stem arrangement (defaults to "vocals"). */
  stemType?: string;
  sourceRole?: "vocals" | "instrumental";
};

/** Traceable evidence for one voiced unit's chosen bed placement. */
export type MashupArrangementPlacement = {
  /** Absolute donor source window this placement carries (before stretch). */
  donorFromMs: number;
  donorToMs: number;
  /** Absolute bed timeline position. */
  bedStartMs: number;
  /** Renormalised weighted score of the contributing channels. */
  unitScore: number;
  /** Measured vocal-to-bed chord-tone agreement, when computable. */
  vocalChordFit: number | null;
  /**
   * The placed-vocal/bed-chord check applied here but could not be measured, so
   * it was scored as zero agreement instead of being omitted. Explicit so a
   * reader can tell "we checked and it clashed" from "we could not check".
   */
  vocalChordFitUnmeasured: boolean;
  chordFrames: number;
  /** Measured drum/bass onset overlap over the unit onsets, when available. */
  drumBassOnsetFit: number | null;
  /** Hypothesis from the bed section label at the placement; not ground truth. */
  bedSectionRole: "intro" | "body" | "climax" | "breakdown" | "outro" | "unlabeled";
  evidence: string[];
};

export type MashupArrangement = {
  engine: typeof MASHUP_PLANNER_ENGINE;
  /** The full vocal body stays together; coherent-overlay moves it as one tempo-locked unit. */
  mode: "continuous-overlay" | "coherent-overlay";
  /** Which mode was selected for this plan. */
  selected: "continuous-overlay" | "coherent-overlay";
  /** Bed position of the complete vocal body, including its internal pauses. */
  coherentEntryMs: number;
  /** Objective score for moving every voice-active window together at one tempo ratio. */
  coherentScore: number;
  /** Objective score of the continuous overlay starting at the chosen entry. */
  overlayScore: number;
  /** Donor beat-grid beats landing within tolerance of bed beats at the chosen entry. */
  pairedBeatPhaseFit: { score: number; matchedBeats: number; comparedBeats: number; meanErrorMs: number; toleranceMs: number } | null;
  /** The same paired beat-grid check at the original continuous entry. */
  baselineBeatPhaseFit: { score: number; matchedBeats: number; comparedBeats: number; meanErrorMs: number; toleranceMs: number } | null;
  /** (coherent - overlay) / max(1, |overlay|); null when no arrangement evidence existed. */
  improvementRatio: number | null;
  unitsTotal: number;
  unitsPlaced: number;
  unitsSkipped: number;
  coherentUnitsPlaced: number;
  continuousUnitsPlaced: number;
  evidence: {
    chordTimeline: boolean;
    drumTransients: boolean;
    bassAttacks: boolean;
    beatGrid: boolean;
    pairedBeatGrids: boolean;
    sectionRoles: boolean;
  };
  rationale: string[];
  warnings: string[];
  placements: MashupArrangementPlacement[];
};

export type MashupPlan = {
  /** Checksum-bound frequency only; donor phase remains unverified. */
  ordinaryDeepPhysicalRate?:NativeDeepPhysicalRate;
  vocalHarmonyFit?: FullLengthVocalHarmonyFit;
  /** Independent, full-length placed bass harmonic decision. */
  donorBassFit?: FullLengthBassFit;
  donorInstrumentFits?: Record<string, FullLengthInstrumentFit>;
  donorRoleEntries?: Record<string, FullLengthRoleEntry>;
  /** Independent Instruments-only melodic-density space, expressed as relative volume points. */
  deliverySpace?: { envelope: DeliverySpaceEnvelope; points: AutomationPoint[]; roles?: DeliveryMelodicRole[] };
  /** Deliberate rest extension; not a claim of improved beat grid score. */
  deliveryPause?: { sourceCutMs: number; mappedNaturalPauseMs: number; addedPauseMs: number; phaseProof?:DeliveryPausePhaseProof; renderProof?:DeliveryPauseRenderProof };
  phrasePocket?: ReturnType<typeof rankPockets>[number] & {
    donorBeat: number; cycle: number; phaseBeats: number; recurrence: number;
    candidateDrumContext?: NonNullable<ReturnType<typeof compareMappedVocalDrumContext>>;
    candidatePatternContext?: NonNullable<ReturnType<typeof compareMappedBandPatternContacts>>;
    deliveryContextSelection?: DeliveryContextDecision;
    octavePocketConsensus?: NonNullable<ReturnType<typeof consensusOctavePocketPlacement>> & {coarserRole:"vocals"|"instrumental"};
  };
  crossStemGroove?: {
    profiles: Array<{ sourceAssetId: string | null; sourceChecksumSha256: string | null; evidence: Omit<Extract<StemGrooveEvidence, { status: "measured" }>, "onsets"> | Extract<StemGrooveEvidence, { status: "unavailable" }> }>;
    comparisons: Array<{ anchorRole: string; donorRole: string; relationship: ReturnType<typeof compareStemGrooves>; correction: ReturnType<typeof proposeGrooveEntryShift> }>;
    appliedEntryShiftMs: number;
    decision: string;
    performanceProtection: PerformancePhaseAssessment[];
  };
  engine: typeof MASHUP_PLANNER_ENGINE;
  alignmentStrategy: MashupAlignmentStrategy;
  /** Tempo of the rendered and persisted timeline, not merely a UI label. */
  masterBpm: number;
  /** Output duration / original bed duration. Omitted in older plans (1.0). */
  bedStretchRatio?: number;
  /** Length of one backing pass on the rendered clock, only when backing must repeat. */
  backingLoopMs?: number;
  /** timeStretch ratio for the vocal (output length / input length). */
  vocalsStretchRatio: number;
  /** Semitones to pitch the vocal into the bed's key. */
  vocalsPitchSemitones: number;
  keyRelationship: "same" | "fifth" | "relative" | "other" | "unknown";
  segments: MashupSegment[];
  /** Structured full-track arrangement decision when the passage search found no match. */
  arrangement?: MashupArrangement | null;
  /** Candidate evaluation per voice-bearing donor section, including its selected bed and full feasible ranking. */
  passageSearch?: MashupPassageSearch;
  durationMs: number;
  rationale: string[];
  warnings: string[];
};

/**
 * Keep persisted clip timelines inside the actual rendered arrangement. A
 * ranked entry can become out of range after a shared-tempo transform; allowing
 * it through creates negative/zero clips that the export worker correctly
 * refuses. Prefer a clearly disclosed bed-start fallback over persisting an
 * impossible musical placement.
 */
function enforceMashupSegmentBounds(plan: MashupPlan): void {
  const durationMs = Math.round(plan.durationMs);
  if (!Number.isSafeInteger(durationMs) || durationMs < 1) {
    plan.segments = [];
    return;
  }

  const bounded: MashupSegment[] = [];
  let removed = 0;
  let clipped = 0;
  for (const segment of plan.segments) {
    if (!Number.isFinite(segment.mashupStartMs) || !Number.isFinite(segment.mashupEndMs)
      || !Number.isFinite(segment.vocalsFromMs) || !Number.isFinite(segment.vocalsToMs)
      || segment.vocalsToMs <= segment.vocalsFromMs
      || segment.mashupStartMs < 0
      || segment.mashupStartMs >= durationMs
      || segment.mashupEndMs <= segment.mashupStartMs) {
      removed += 1;
      continue;
    }
    if (segment.mashupEndMs <= durationMs) {
      bounded.push(segment);
      continue;
    }
    // Cropping a local WSOLA map without inverting its output coordinates would
    // change the rendered timing silently. Drop that placement and disclose it.
    if (segment.localTempoMap || !Number.isFinite(plan.vocalsStretchRatio) || plan.vocalsStretchRatio <= 0) {
      removed += 1;
      continue;
    }
    const allowedTimelineMs = durationMs - segment.mashupStartMs;
    const allowedSourceMs = Math.floor(allowedTimelineMs / plan.vocalsStretchRatio);
    const vocalsToMs = Math.min(segment.vocalsToMs, segment.vocalsFromMs + allowedSourceMs);
    if (vocalsToMs <= segment.vocalsFromMs) {
      removed += 1;
      continue;
    }
    bounded.push({
      ...segment,
      mashupEndMs: durationMs,
      vocalsToMs,
      crossfadeMs: Math.min(segment.crossfadeMs, Math.floor(allowedTimelineMs / 2)),
      rationale: `${segment.rationale}; source range was cropped to the rendered bed end`,
    });
    clipped += 1;
  }

  if (removed > 0) {
    plan.warnings.push(`${removed} vocal placement(s) fell outside the rendered bed timeline after timing transforms and were omitted rather than saved as invalid clips.`);
  }
  if (clipped > 0) {
    plan.warnings.push(`${clipped} vocal placement(s) were cropped at the bed end; the persisted source window now matches the audible timeline.`);
  }
  if (bounded.length > 0) {
    plan.segments = bounded;
    if (removed > 0 || clipped > 0) {
      plan.arrangement = null;
      delete plan.passageSearch;
      plan.rationale = ["Out-of-range vocal placements were removed or cropped to fit the rendered bed. No section-specific entry claim is retained for this adjusted plan."];
    }
    return;
  }

  const first = plan.segments[0];
  const ratio = plan.vocalsStretchRatio;
  if (!first || !Number.isFinite(ratio) || ratio <= 0 || first.vocalsToMs <= first.vocalsFromMs) {
    plan.segments = [];
    return;
  }
  const outputMs = Math.min(durationMs, Math.round((first.vocalsToMs - first.vocalsFromMs) * ratio));
  const sourceMs = Math.min(first.vocalsToMs - first.vocalsFromMs, Math.floor(outputMs / ratio));
  if (outputMs < 1 || sourceMs < 1) {
    plan.segments = [];
    return;
  }
  const { localTempoMap: _discardedLocalMap, ...firstWithoutLocalMap } = first;
  plan.segments = [{
    ...firstWithoutLocalMap,
    mashupStartMs: 0,
    mashupEndMs: outputMs,
    vocalsToMs: first.vocalsFromMs + sourceMs,
    crossfadeMs: Math.min(first.crossfadeMs, Math.floor(outputMs / 2)),
    rationale: "The selected entry was outside the rendered bed; the first vocal window was placed at bed start using the shared stretch ratio. No section-specific entry is claimed.",
  }];
  plan.arrangement = null;
  delete plan.passageSearch;
  plan.rationale = ["The selected entry fell outside the rendered bed timeline after timing transforms. Waveyard moved the first vocal window to bed start instead of persisting an impossible clip."];
  plan.warnings.push("The original timing map or passage-specific entry was not used for the bed-start fallback.");
}

export type MashupPassageSearch = {
  evaluatedDonorPassageCount: number;
  rankableDonorPassageCount: number;
  evaluations: Array<{
    donorSectionId: string;
    vocalSourceSha256: string | null;
    donorStartMs: number;
    donorEndMs: number;
    voicedPhraseCount: number;
      vocalIntervalKind?: "activity" | "pitch-continuity" | "combined";
    status: "ranked" | "no-candidate";
    selected: boolean;
    bestBedSectionId: string | null;
    bedStartMs: number | null;
    bedEndMs: number | null;
    plannedEntryMs: number | null;
    relativeScore: number | null;
    minimumFeatureConfidence: number | null;
    /** Full feasible bed ranking in the existing selection order; no scoring behavior changes. */
    rankedBedCandidates?: Array<{
      rank: number;
      bedSourceSha256: string | null;
      bedSectionId: string;
      bedStartMs: number;
      bedEndMs: number;
      plannedEntryMs: number;
      relativeScore: number;
      minimumFeatureConfidence: number;
      transientTiebreakScore: number;
      similarities: {
        duration: number;
        rhythm: number | null;
        harmony: number | null;
        beatPhase: number | null;
        vocalChordFit: number | null;
        vocalChordCoverage: number | null;
        /** The placed-vocal/bed-chord check applied but was unmeasurable; it scored as zero. */
        vocalChordFitUnmeasured: boolean;
      };
      selected: boolean;
    }>;
    reason: string;
  }>;
  selectedDonorSectionId: string | null;
  selectedBedSectionId: string | null;
  /** Independent structural-grid authority for the rolling-window search. */
  rollingClock?: { donor: "verified" | "low-confidence" | "unavailable"; bed: "verified" | "low-confidence" | "unavailable"; comparedWindows: number };
};

export type MashupPlanResult =
  | { ok: true; plan: MashupPlan }
  | { ok: false; reason: string };

export type MashupAlignmentStrategy =
  | "continuous"
  | "paired-grid"
  | "downbeat"
  | "phrase-aware"
  /** Reproduce the complete source performance, looping it when the bed has room. */
  | "full-length";

export const MASHUP_ALIGNMENT_CANDIDATES: ReadonlyArray<{
  id: MashupAlignmentStrategy;
  title: string;
}> = [
  { id: "continuous", title: "Continuous baseline" },
  { id: "paired-grid", title: "Paired beat-grid" },
  { id: "downbeat", title: "Measured downbeat" },
  { id: "phrase-aware", title: "Fingerprint-ranked passage" },
  { id: "full-length", title: "Full Length — complete performance, looped if the bed has room" },
];

const LOCK_TOLERANCE = 0.03;
const CROSSFADE_MS = 250;
const MIN_BEAT_GRID_PHASE_CONFIDENCE_FOR_TEMPO = 0.8;

function trustedProfileBeatGrid(profile: MashupSourceProfile): number[] | null {
  const trusted = trustedAnalysisBeatGrid(profile.beatGridMs, profile.bpmConfidence, profile.beatConfidence);
  if (trusted) return trusted;
  const phaseConfidence = profile.beatGridAlignmentConfidence ?? 0;
  if (!hasReliableMixingConfidence(phaseConfidence)
    || phaseConfidence < MIN_BEAT_GRID_PHASE_CONFIDENCE_FOR_TEMPO
    || !Array.isArray(profile.beatGridMs)
    || profile.beatGridMs.length < 16
    || profile.beatGridMs.length > 100_000) return null;
  const grid = profile.beatGridMs;
  if (grid.some((beat, index) =>
    !Number.isFinite(beat) || beat < 0 || beat > profile.durationMs
    || index > 0 && beat <= grid[index - 1]!)) return null;
  if ((grid.at(-1)! - grid[0]!) < 15_000) return null;
  const periods = grid.slice(1).map((beat, index) => beat - grid[index]!);
  const period = median(periods);
  if (period < 250 || period > 1_500) return null;
  const deviations = periods.map((value) => Math.abs(value - period));
  const relativeMad = median(deviations) / period;
  const inlierFraction = periods.filter((value) => Math.abs(value - period) <= period * 0.25).length / periods.length;
  if (relativeMad > 0.08 || inlierFraction < 0.9) return null;
  return grid;
}

function trustedProfileTempo(profile: MashupSourceProfile): {
  bpm: number;
  source: "bpm-analysis" | "beat-grid";
  confidence: number;
} | null {
  const measuredBpm = trustedAnalysisBpm(profile.bpm, profile.bpmConfidence);
  if (measuredBpm !== null) {
    return { bpm: measuredBpm, source: "bpm-analysis", confidence: profile.bpmConfidence! };
  }
  const grid = trustedProfileBeatGrid(profile);
  const phaseConfidence = profile.beatGridAlignmentConfidence ?? 0;
  if (!grid || !hasReliableMixingConfidence(phaseConfidence)
    || phaseConfidence < MIN_BEAT_GRID_PHASE_CONFIDENCE_FOR_TEMPO) return null;
  const period = median(grid.slice(1).map((beat, index) => beat - grid[index]!));
  const bpm = 60_000 / period;
  return bpm >= 40 && bpm <= 240
    ? { bpm, source: "beat-grid", confidence: profile.beatGridAlignmentConfidence! }
    : null;
}

/** A weak autocorrelation may coexist with a strongly measured regular drum grid.
 * The caller must verify the current isolated drum bytes before using this.
 * No confidence is invented: keep the measured phase and require the grid's
 * own median period to corroborate the measured BPM candidate. */
export function measuredIsolatedDrumPhaseGrid(
  analysis: Pick<AnalysisResult, "bpm" | "bpmConfidence" | "beatGridMs" | "beatConfidence">,
  durationMs: number,
): number[] | null {
  if (analysis.bpm === null || !Number.isFinite(analysis.bpm) || analysis.bpm < 40 || analysis.bpm > 240
    || analysis.bpmConfidence === null || !Number.isFinite(analysis.bpmConfidence)
    || analysis.bpmConfidence < 0 || analysis.bpmConfidence >= 0.5
    || (analysis.beatConfidence ?? 0) < MIN_BEAT_GRID_PHASE_CONFIDENCE_FOR_TEMPO) return null;
  const profile: MashupSourceProfile = {
    role: "instrumental", durationMs, sections: [], musicalKey: null,
    ...analysis, beatGridAlignmentConfidence: analysis.beatConfidence,
  };
  const grid = trustedProfileBeatGrid(profile);
  const tempo = trustedProfileTempo(profile);
  return grid && tempo?.source === "beat-grid" && Math.abs(tempo.bpm / analysis.bpm - 1) <= 0.05
    ? grid : null;
}

function crossfadeForSegment(startMs: number, endMs: number): number {
  return Math.max(0, Math.min(CROSSFADE_MS, Math.floor((endMs - startMs) / 2)));
}

/** The tempo/grid a profile currently carries, for clock reconciliation. */
function profileClockReading(profile: MashupSourceProfile): CompositionClockReading {
  return {
    bpm: profile.bpm,
    bpmConfidence: profile.bpmConfidence ?? null,
    beatGridMs: profile.beatGridMs ?? null,
    beatConfidence: profile.beatConfidence ?? null,
    downbeatGridMs: profile.downbeatGridMs ?? null,
    downbeatConfidence: profile.downbeatConfidence ?? null,
  };
}
/** Bed attenuation while vocals are active (the classic mashup pocket). */
const DUCK_DEPTH = 0.28;

function isIntro(label: string): boolean {
  return /intro/i.test(label);
}
function isOutro(label: string): boolean {
  return /outro/i.test(label);
}
function isRecognizedSongFormSection(label: string): boolean {
  return /^(?:intro|verse(?:-\d+)?|pre-chorus(?:-\d+)?|chorus(?:-\d+)?|post-chorus(?:-\d+)?|bridge(?:-\d+)?|breakdown(?:-\d+)?|refrain(?:-\d+)?|hook(?:-\d+)?|instrumental(?:-\d+)?|solo(?:-\d+)?|outro(?:-\d+)?)$/i
    .test(label.trim().toLowerCase().replace(/[\s_]+/g, "-"));
}

/**
 * Stretch ratio that syncs a vocal at vocalBpm to a bed at bedBpm.
 * When the raw ratio is an essentially-exact double/half relationship
 * (±1%), the vocal stays at natural speed: a 140 BPM vocal over a 70 BPM
 * bed is already grid-consistent in double-time, and a 2× WSOLA stretch
 * would only degrade it. Anything else stretches to match the bed's tempo,
 * clamped to 0.5–2.
 */
/**
 * Octave-aware stretch choice.
 *
 * `warpRatioForTempos` sees one number per track, which is enough when both
 * readings are unambiguous but produces a wrong result when either tempo was
 * reported one octave high: a 143.555 BPM reading for a 72 BPM bed yields a
 * 0.697 ratio where the truth is 1.389, so the vocal is stretched twice as far
 * as it should be. Given the pulse family for each side we can pick the pairing
 * that needs the least warp, which is both the smallest audible artefact and
 * the most likely musical intent — a 2:1 pairing is a half-time feel, not a
 * reason to halve a vocal.
 *
 * Least warp alone is not sufficient: two octave pairings can cost exactly the
 * same (100/71.777 and 200/143.555 both give 1.393). Ties are broken in favour
 * of leaving the *bed* at its own reading, because the resolved bed tempo is
 * also the master tempo the arrangement measures bars and entry points with.
 * Inventing an octave for the bed on a tie would halve or double every bar
 * length in the plan, which is a far larger musical change than the warp — and
 * an equal-cost tie means the warp itself is unaffected either way.
 *
 * Falls back to the single readings when no family is supplied, so callers
 * without candidate evidence keep the previous behaviour exactly.
 */
export function warpRatioForTempoCandidates(
  vocalCandidates: readonly number[] | null | undefined,
  bedCandidates: readonly number[] | null | undefined,
  vocalBpm: number,
  bedBpm: number,
): { ratio: number; vocalBpm: number; bedBpm: number; ambiguous: boolean; consideredPairs: number } {
  const vocals = usableCandidates(vocalCandidates, vocalBpm);
  const beds = usableCandidates(bedCandidates, bedBpm);
  if (vocals.length === 0 || beds.length === 0) {
    return { ratio: 1, vocalBpm, bedBpm, ambiguous: false, consideredPairs: 0 };
  }
  const octaveJumps = (candidate: number, raw: number) =>
    raw > 0 ? Math.abs(Math.log2(candidate / raw)) : 0;
  type Choice = { ratio: number; vocalBpm: number; bedBpm: number; cost: number; vocalJumps: number; bedJumps: number };
  const choices: Choice[] = [];
  for (const v of vocals) {
    for (const b of beds) {
      const ratio = warpRatioForTempos(v, b);
      choices.push({
        ratio,
        vocalBpm: v,
        bedBpm: b,
        // Rounded so that mathematically identical pairings tie instead of
        // being separated by floating-point noise.
        cost: Math.round(Math.abs(Math.log(ratio)) * 1e6) / 1e6,
        vocalJumps: octaveJumps(v, vocalBpm),
        bedJumps: octaveJumps(b, bedBpm),
      });
    }
  }
  const minimumCost = Math.min(...choices.map((choice) => choice.cost));
  const nearEquivalent = choices.filter((choice) => choice.cost <= minimumCost + 1e-3);
  const ranked = [...nearEquivalent].sort((left, right) =>
    left.bedJumps - right.bedJumps
    || left.vocalJumps - right.vocalJumps
    || left.bedBpm - right.bedBpm,
  );
  const best = ranked[0]!;
  // Ambiguous when a different octave pairing would need the same amount of
  // warp, so the envelope genuinely cannot justify the choice. The octave is
  // reported as uncertain rather than being presented as measured.
  const ambiguous = ranked.some((choice) =>
    Math.abs(choice.cost - best.cost) <= 1e-3
    && (Math.abs(choice.vocalBpm - best.vocalBpm) > 0.5 || Math.abs(choice.bedBpm - best.bedBpm) > 0.5),
  );
  return {
    ratio: best.ratio,
    vocalBpm: best.vocalBpm,
    bedBpm: best.bedBpm,
    ambiguous,
    consideredPairs: choices.length,
  };
}

function usableCandidates(candidates: readonly number[] | null | undefined, fallback: number): number[] {
  const source = candidates && candidates.length > 0 ? candidates : [fallback];
  const seen: number[] = [];
  for (const candidate of source) {
    if (!Number.isFinite(candidate) || candidate <= 0) continue;
    if (candidate < 40 || candidate > 300) continue;
    if (seen.some((existing) => Math.abs(existing - candidate) <= 0.5)) continue;
    seen.push(candidate);
  }
  return seen;
}

export function warpRatioForTempos(vocalBpm: number, bedBpm: number): number {
  if (vocalBpm <= 0 || bedBpm <= 0) return 1;
  const raw = vocalBpm / bedBpm;
  if (Math.abs(raw - 1) <= 0.01) return 1;
  if (Math.abs(raw - 0.5) <= 0.01 || Math.abs(raw - 2) <= 0.01) return 1;
  return Math.min(2, Math.max(0.5, raw));
}

/**
 * Estimates a musically sensible tempo (BPM) from section timestamps or duration
 * when formal tempo analysis is missing. Sections give bar/phrase cadence; otherwise
 * common pop/electronic tempo ranges (100–128 BPM) guide duration-to-beat fitting.
 */
/**
 * Downsamples interleaved stereo 44.1 kHz PCM to mono 22.05 kHz for analysis.
 */
export function downsampleToAnalysisPcm(stereo44k: Float32Array): Float32Array {
  const frames44k = Math.floor(stereo44k.length / 2);
  const frames22k = Math.floor(frames44k / 2);
  const out = new Float32Array(frames22k);
  for (let i = 0; i < frames22k; i++) {
    const srcIndex = i * 4;
    out[i] = (stereo44k[srcIndex] + stereo44k[srcIndex + 1]) * 0.5;
  }
  return out;
}

/**
 * Runs native DSP musical analysis on stereo audio PCM when metadata is absent.
 */
export function analyseStereoPcm(stereo44k: Float32Array): AnalysisResult {
  const mono = downsampleToAnalysisPcm(stereo44k);
  return analysePcm(mono);
}

export function estimateFallbackTempo(profile: MashupSourceProfile): { bpm: number; confidence: number; source: "sections" | "default" } {
  if (profile.sections && profile.sections.length >= 2) {
    const intervals: number[] = [];
    for (let i = 0; i < profile.sections.length - 1; i++) {
      const diff = profile.sections[i + 1].startMs - profile.sections[i].startMs;
      if (diff > 2000 && diff < 60000) intervals.push(diff);
    }
    if (intervals.length > 0) {
      intervals.sort((a, b) => a - b);
      const medianMs = intervals[Math.floor(intervals.length / 2)];
      // Assume median section is roughly 8 or 16 bars (32 or 64 beats in 4/4)
      for (const beats of [32, 16, 64, 8]) {
        const candidateBpm = (beats * 60_000) / medianMs;
        if (candidateBpm >= 75 && candidateBpm <= 160) {
          // Section timing is phrase cadence, never verified beat timing. Set confidence to 0.0.
          return { bpm: Math.round(candidateBpm * 10) / 10, confidence: 0.0, source: "sections" };
        }
      }
    }
  }

  // Never invent a duration-derived BPM guess presented as musical synchronization.
  return { bpm: 120, confidence: 0.0, source: "default" };
}

/** The vocal's pitch move into the bed's key. Relative major/minor shares
 *  the same scale — the correct move is NO shift, not a tonic shift. */
export function pitchMoveForKeys(
  vocalKey: string | null,
  bedKey: string | null,
): { semitones: number; relationship: "same" | "fifth" | "relative" | "other" | "unknown" } {
  const compatibility = keyCompatibility(vocalKey, bedKey);
  if (!compatibility.compatible || compatibility.shiftSemitones === null) {
    if (compatibility.relationship === "unknown") return { semitones: 0, relationship: "unknown" };
    return { semitones: compatibility.shiftSemitones ?? 0, relationship: "other" };
  }
  if (compatibility.relationship === "relative") {
    return { semitones: 0, relationship: "relative" };
  }
  const shift = semitoneShift(vocalKey, bedKey) ?? 0;
  return { semitones: shift, relationship: compatibility.relationship };
}

/** Extract evidence only from the intact, same-clock 44.1 kHz stereo separation. */
export function measurePhrasePocket(
  profile: MashupSourceProfile,
  stems: readonly { stemType: string; pcm: Float32Array }[],
  voice: Float32Array,
  collectDrumTexture = false,
  collectCoarsePulse = false,
): PhrasePocket | null {
  const grid = trustedProfileBeatGrid(profile);
  const drums = stems.find((x) => x.stemType === "drums");
  const bass = stems.find((x) => x.stemType === "bass");
  const music = stems.filter((x) => ["other", "guitar", "piano"].includes(x.stemType));
  if (!grid || !drums || !bass || !music.length) return null;
  const sum = downsampleToAnalysisPcm(music[0]!.pcm);
  for (const layer of music.slice(1)) {
    const samples = downsampleToAnalysisPcm(layer.pcm);
    if (samples.length !== sum.length) return null;
    for (let i = 0; i < sum.length; i++) sum[i] = sum[i]! + samples[i]!;
  }
  const drumMono = downsampleToAnalysisPcm(drums.pcm);
  const bassMono=downsampleToAnalysisPcm(bass.pcm),voiceMono=downsampleToAnalysisPcm(voice);
  const pocket = analyzePocket(grid,sum,drumMono,bassMono,voiceMono);
  if(pocket&&collectCoarsePulse&&stems.every(s=>s.pcm.length===voice.length)){
    const variants=observedOctaveGrids(grid,profile.durationMs).flatMap(view=>{
      const measured=analyzePocket(view.grid,sum,drumMono,bassMono,voiceMono);
      return measured?[{...view,pocket:measured}]:[];
    });
    if(variants.length===2)pocket.observedCoarse=variants;
  }
  // Only measure intact source clocks. This opt-in report is deliberately
  // separate from ranking and from any final post-fit transform.
  if (pocket && collectDrumTexture && stems.every(s => s.pcm.length === voice.length)) {
    const texture = analyseDrumTexture(drumMono);
    if (texture.events.length >= 20) {
      const runs=findRapidTextureRuns(texture.events),vocalAttackMs=measureVocalEnergyAttacks(voice,44100);
      const attach=(p:PhrasePocket,g:number[])=>{
        const hypotheses=measureFourBeatPatternHypotheses(texture.events,g);
        const regions=hypotheses.length===4&&hypotheses.every(h=>h.rows.length)?consensusDrumTextureRegions(hypotheses):undefined;
        p.drumTexture={runs,vocalAttackMs,...(regions?{patternRegions:regions}:{})};
      };
      attach(pocket,grid);
      for(const view of pocket.observedCoarse??[])attach(view.pocket,view.grid);
    }
  }
  return pocket;
}

function phrasePlacementSharedClock(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  ratio: number,
  fallback: number,
) {
  const donor = vocals.pocket,
    lead = bed.pocket;
  const d = trustedProfileBeatGrid(vocals),
    b = trustedProfileBeatGrid(bed);
  if (!donor || !lead || !d || !b || !trustedProfileTempo(vocals) || !trustedProfileTempo(bed))
    return null;
  const period = (grid: number[]) => median(grid.slice(1).map((v, i) => v - grid[i]!));
  if (Math.abs((period(d) * ratio) / period(b) - 1) > 0.08) return null;
  const opening = bed.grooveOpening?.atMs ?? fallback;
  const earliest = nearestGridIndex(b, opening);
  // Translate the lead's native pickup once. The grid below is a target
  // for donor timing only. Never shift the bed, or chase individual words.
  const phase = lead.fraction - donor.fraction;
  if (Math.abs(phase) > 0.5) return null;
  const targets = b.map((t, i) => t + phase * ((b[i + 1] ?? t + period(b)) - t));
  if (targets[0]! < 0) targets[0] = 0;
  if (targets.at(-1)! > bed.durationMs) targets.pop();
  const reference = { ...bed, beatGridMs: targets };
  type Placement = {at:number;map:ReturnType<typeof fullTrackTempoWarp>;evidence:NonNullable<MashupPlan["phrasePocket"]>;why:string};
  const candidates:Array<{placement:Placement;context:DeliveryContextCandidate}>=[];
  const measureContext=!!donor.drumTexture&&!!lead.drumTexture;
  let examinedAlternatives=0;
  for (const choice of rankPockets(donor, lead, earliest)) {
    const baseline=candidates[0]?.context;
    // Preserve the original cost/rank and exact phrase warp gates. Only
    // compare a few same-bar motif neighbors when both independent acoustic
    // sources carry context; ordinary planning remains unchanged.
    if(baseline){
      if(!measureContext||choice.cost>baseline.cost+.18||examinedAlternatives>=4)break;
      if(Math.abs(choice.shift-baseline.shift)>8||(choice.shift-baseline.shift)%4||choice.motif<baseline.motif-.03)continue;
      examinedAlternatives++;
    }
    const at = Math.round(targets[choice.shift]! - d[0]! * ratio);
    if (
      at < 0 ||
      at + vocals.durationMs * ratio > bed.durationMs ||
      at + 2 * vocals.durationMs * ratio <= bed.durationMs
    )
      continue;
    const map = fullTrackTempoWarp(vocals, reference, { fromMs: 0, toMs: vocals.durationMs }, at, ratio);
    const start = Math.round(at + (map?.entryShiftMs ?? 0));
    const end = start + Math.round(map?.points.at(-1)?.outputMs ?? vocals.durationMs * ratio);
    if (start < 0 || end > bed.durationMs || end + (end - start) <= bed.durationMs) continue;
    const points = map?.points ?? [
      { sourceMs: 0, outputMs: 0 },
      { sourceMs: vocals.durationMs, outputMs: end - start },
    ];
    const errors = d.map((ms, i) =>
      Math.abs(start + outputTimeForSourceTime(ms, points) - targets[i + choice.shift]!),
    );
    if (
      !errors.every(Number.isFinite) ||
      median(errors) > 45 ||
      errors.filter((e) => e > 90).length > d.length * 0.05
    )
      continue;
    const candidateDrumContext = donor.drumTexture && lead.drumTexture
      ? compareMappedVocalDrumContext({
          phrases: donor.phrases,
          sourceAttackMs: donor.drumTexture.vocalAttackMs,
          points,
          entryMs: start,
          donorRuns: donor.drumTexture.runs,
          leadRuns: lead.drumTexture.runs,
        })
      : null;
    const candidatePatternContext = donor.drumTexture?.patternRegions && lead.drumTexture?.patternRegions
      ? compareMappedBandPatternContacts({
          sourceAttackMs: donor.drumTexture.vocalAttackMs,
          points, entryMs: start,
          nativeRegions: donor.drumTexture.patternRegions,
          targetRegions: lead.drumTexture.patternRegions,
        })
      : null;
    const evidence = {
      ...(candidatePatternContext ? { candidatePatternContext } : {}),
      ...(candidateDrumContext ? { candidateDrumContext } : {}),
      ...choice,
      donorBeat: donor.anchor,
      cycle: lead.cycle,
      phaseBeats: phase,
      recurrence: lead.recurrence,
    };
    const placement:Placement = {
      at,
      map,
      evidence,
      why: `instrumental motif cycle ${lead.cycle} beats, similarity ${choice.motif.toFixed(2)}; vocal phrase beat ${donor.anchor} to ${choice.index} with ${phase.toFixed(3)} beat pickup correction across ${choice.windows.length} active windows; complete performance retained`,
    };
    if(!measureContext)return placement;
    const ordered=[...errors].sort((a,b)=>a-b);
    candidates.push({placement,context:{shift:choice.shift,cost:choice.cost,motif:choice.motif,entryMs:start,points,
      medianErrorMs:median(errors),p90ErrorMs:ordered[Math.min(ordered.length-1,Math.ceil(ordered.length*.9)-1)]!}});
  }
  const baseline=candidates[0]?.placement;
  if(!baseline||!donor.drumTexture||!lead.drumTexture)return baseline??null;
  const contextual=chooseDeliveryContextCandidate({
    candidates:candidates.map(c=>c.context),sourceAttackMs:donor.drumTexture.vocalAttackMs,
    donorRuns:donor.drumTexture.runs,leadRuns:lead.drumTexture.runs,
    ...(donor.drumTexture.patternRegions&&lead.drumTexture.patternRegions?{donorPatternRegions:donor.drumTexture.patternRegions,leadPatternRegions:lead.drumTexture.patternRegions}:{})
  });
  const selected=contextual?candidates[contextual.selectedIndex]?.placement:undefined;
  return selected&&contextual?{...selected,evidence:{...selected.evidence,deliveryContextSelection:contextual},
    why:selected.why+"; fewer newly exposed rapid percussion contacts in independent performance halves"}:baseline;
}

/** Evaluate a common observed pulse without choosing an arbitrary beat parity.
 * Normal equal-rate ranking is unchanged. The experimental octave path
 * requires both remeasured views to agree on the same absolute vocal map. */
function phrasePlacement(vocals:MashupSourceProfile,bed:MashupSourceProfile,ratio:number,fallback:number){
  const d=trustedProfileBeatGrid(vocals),b=trustedProfileBeatGrid(bed);
  if(!d||!b)return null;
  const period=(g:readonly number[])=>median(g.slice(1).map((t,i)=>t-g[i]!));
  const scaled=period(d)*ratio/period(b);
  if(Math.abs(scaled-1)<=.08)return phrasePlacementSharedClock(vocals,bed,ratio,fallback);
  const donorFast=Math.abs(scaled-.5)<=.08,leadFast=Math.abs(scaled-2)<=.08;
  if(!donorFast&&!leadFast)return null;
  const fast=donorFast?vocals:bed,raw=donorFast?d:b;
  const expected=observedOctaveGrids(raw,fast.durationMs),views=fast.pocket?.observedCoarse;
  if(expected.length!==2||!views||views.length!==2||[0,1].some(i=>
    views[i]!.parity!==expected[i]!.parity||views[i]!.grid.length!==expected[i]!.grid.length||
    views[i]!.grid.some((t,j)=>t!==expected[i]!.grid[j])||views[i]!.pocket.beats.length!==views[i]!.grid.length-1))return null;
  const placements=views.map(view=>{
    const coarse:MashupSourceProfile={...fast,bpm:fast.bpm===null?null:fast.bpm/2,beatGridMs:view.grid,pocket:view.pocket};
    return donorFast?phrasePlacementSharedClock(coarse,bed,ratio,fallback):phrasePlacementSharedClock(vocals,coarse,ratio,fallback);
  });
  const first=placements[0],second=placements[1];
  if(!first||!second)return null;
  const clock=(p:NonNullable<typeof first>)=>({entryMs:p.at+(p.map?.entryShiftMs??0),
    points:p.map?.points??[{sourceMs:0,outputMs:0},{sourceMs:vocals.durationMs,outputMs:vocals.durationMs*ratio}]});
  const consensus=consensusOctavePocketPlacement(clock(first),clock(second));
  if(!consensus)return null;
  return {...first,evidence:{...first.evidence,octavePocketConsensus:{...consensus,coarserRole:donorFast?"vocals" as const:"instrumental" as const}},
    why:first.why+"; both observed octave pulse views agree on the full vocal clock"};
}
/** Identify a sustained bass and melodic entrance over an existing drum pocket.
 * Only retained role PCM qualifies; single attacks or absent roles cannot create this cue. */
export function measureGrooveOpening(stems: readonly {stemType: string; pcm: Float32Array}[],
  sampleRate: number): MashupSourceProfile["grooveOpening"] {
  const bass=stems.find(x=>x.stemType==="bass"), drums=stems.find(x=>x.stemType==="drums");
  const instruments=stems.filter(x=>["other","guitar","piano"].includes(x.stemType));
  if (!bass || !drums || !instruments.length || !Number.isFinite(sampleRate) || sampleRate<=0) return null;
  const step=Math.max(1,Math.round(sampleRate/4));
  const windows=Math.min(180,Math.floor(Math.min(...[bass,drums,...instruments].map(x=>x.pcm.length/2))/step));
  if(windows<32) return null;
  const power=(pcm:Float32Array,w:number)=>{
    let sum=0; const start=w*step*2;
    for(let i=start;i<start+step*2;i+=16) sum+=pcm[i]!**2+pcm[i+1]!**2;
    return sum/(Math.ceil(step/8)*2);
  };
  const db=(p:number)=>10*Math.log10(Math.max(1e-12,p));
  const b=Array.from({length:windows},(_,i)=>db(power(bass.pcm,i)));
  const d=Array.from({length:windows},(_,i)=>db(power(drums.pcm,i)));
  const m=Array.from({length:windows},(_,i)=>db(instruments.reduce((sum,x)=>sum+power(x.pcm,i),0)));
  for(let i=8;i+12<=windows;i++){
    const bb=median(b.slice(i-8,i)), mb=median(m.slice(i-8,i));
    const ba=median(b.slice(i,i+12)), ma=median(m.slice(i,i+12));
    const bl=ba-bb, ml=ma-mb;
    if(median(d.slice(i-8,i)) < -45 || bb > -48 || mb > -45 || ba < -42 || ma < -42
      || bl<15 || ml<15 || b[i]!<bb+12 || m[i]!<mb+12
      || b.slice(i,i+12).filter(x=>x>=bb+12).length<10 || m.slice(i,i+12).filter(x=>x>=mb+12).length<10) continue;
    return {atMs:Math.round(i*step/sampleRate*1000),bassLiftDb:bl,instrumentLiftDb:ml};
  }
  return null;
}

/** Use named song-form roles only; structural change labels are not verse/chorus annotations. */
function bedEntryMs(bed: MashupSourceProfile, barMs: number): { at: number; why: string } {
  const bodySections = bed.sections.filter((section) =>
    isRecognizedSongFormSection(section.label) && !isIntro(section.label) && !isOutro(section.label),
  );
  if (bodySections.length > 0) {
    const first = bodySections[0];
    return { at: Math.max(0, first.startMs), why: `vocals enter at the bed's first body section (“${first.label}” at ${(first.startMs / 1000).toFixed(1)}s)` };
  }
  if (bed.sections.length > 0) {
    return {
      at: Math.round(barMs),
      why: "detected sections do not provide a named verse/chorus role — vocals use the one-bar fallback",
    };
  }
  return { at: Math.round(barMs), why: "no section analysis for the bed — vocals enter after one bar" };
}

function alignBedEntryToMeasuredBeat(
  bed: MashupSourceProfile,
  requestedEntryMs: number,
  masterBpm: number,
): { at: number; why: string | null } {
  const grid = trustedProfileBeatGrid(bed);
  if (!grid || trustedProfileTempo(bed) === null || !Number.isFinite(masterBpm) || masterBpm <= 0) {
    return { at: requestedEntryMs, why: null };
  }

  // A beat grid does not establish meter or downbeat phase. Align only to a
  // measured beat; do not call this a bar/downbeat without that evidence.
  const alignedMs = grid.find((beatMs) => beatMs >= requestedEntryMs - 20);
  if (alignedMs === undefined) return { at: requestedEntryMs, why: null };
  const roundedMs = Math.round(alignedMs);
  if (roundedMs < requestedEntryMs - 20 || roundedMs >= bed.durationMs) return { at: requestedEntryMs, why: null };
  return {
    at: roundedMs,
    why: `the padded vocal crop enters on a measured bed beat at ${(roundedMs / 1000).toFixed(2)}s`,
  };
}

function alignBedEntryToMeasuredDownbeat(
  bed: MashupSourceProfile,
  requestedEntryMs: number,
): { at: number; why: string } | null {
  const grid = bed.downbeatGridMs;
  if (!hasReliableSessionDownbeatEvidence(bed.downbeatConfidence, grid)
    || grid!.some((position) => position > bed.durationMs)) return null;
  const at = grid!.find((position) => position >= requestedEntryMs - 20);
  if (at === undefined || at >= bed.durationMs) return null;
  return {
    at,
    why: `entry uses a measured bed downbeat at ${(at / 1000).toFixed(2)}s (downbeat confidence ${(bed.downbeatConfidence! * 100).toFixed(0)}%)`,
  };
}

function qualifiedVocalActivityIntervals(vocals: MashupSourceProfile): VocalActivityInterval[] {
  return (vocals.vocalActivityIntervals ?? [])
    .filter((interval) => Number.isSafeInteger(interval.startMs)
      && Number.isSafeInteger(interval.endMs)
      && interval.startMs >= 0
      && interval.endMs > interval.startMs
      && interval.endMs <= vocals.durationMs
      && Number.isFinite(interval.confidence)
      && interval.confidence >= MIN_VOCAL_ACTIVITY_CONFIDENCE
      && interval.confidence <= 1)
    .sort((left, right) => left.startMs - right.startMs);
}

function qualifiedVocalPitchRuns(
  vocals: MashupSourceProfile,
  body: { fromMs: number; toMs: number },
): VocalPhrase[] {
  return (vocals.vocalPhrases ?? [])
    .filter((phrase) => Number.isSafeInteger(phrase.startMs)
      && Number.isSafeInteger(phrase.endMs)
      && phrase.startMs >= body.fromMs
      && phrase.startMs < body.toMs
      && phrase.endMs > body.fromMs
      && phrase.endMs <= body.toMs
      && Number.isFinite(phrase.confidence)
      && phrase.confidence >= 0.5
      && phrase.confidence <= 1)
    .sort((left, right) => left.startMs - right.startMs);
}

function vocalTimingIntervals(
  vocals: MashupSourceProfile,
  body: { fromMs: number; toMs: number },
): {
  intervals: Array<VocalActivityInterval | VocalPhrase>;
  kind: "activity" | "pitch-continuity" | "combined";
} {
  const activity = qualifiedVocalActivityIntervals(vocals)
    .filter((interval) => interval.startMs < body.toMs && interval.endMs > body.fromMs)
    .map((interval) => ({
      ...interval,
      startMs: Math.max(body.fromMs, interval.startMs),
      endMs: Math.min(body.toMs, interval.endMs),
    }));
  const pitchRuns = qualifiedVocalPitchRuns(vocals, body);
  if (activity.length > 0 && pitchRuns.length > 0) {
    // Use precise pitch-continuity onsets where they exist, and retain coarse
    // activity-only intervals so unpitched vocals are not silently discarded.
    const unpitchedActivity = activity.filter((interval) =>
      !pitchRuns.some((phrase) => phrase.startMs < interval.endMs && phrase.endMs > interval.startMs));
    return {
      intervals: [...pitchRuns, ...unpitchedActivity].sort((left, right) => left.startMs - right.startMs),
      kind: "combined",
    };
  }
  if (activity.length > 0) return { intervals: activity, kind: "activity" };
  return { intervals: pitchRuns, kind: "pitch-continuity" };
}

/**
 * A full-source clip starts before its first sustained vocal entrance. Anchor the
 * performance to the lead's intended musical beat instead of adding both intro
 * durations. Brief isolated activity can be a pickup or leakage; preserve it in
 * the source, but use the first sustained cluster as the timing anchor.
 */
/** Detect an alternating bright attack on the original isolated drum clock.
 * Use the opening performance rather than later fills, and require the same
 * contrast across separate groups of beats. Never infer a downbeat from this. */
export function measureBackbeatParity(profile: MashupSourceProfile, pcm: Float32Array,
  sampleRate: number): MashupSourceProfile["backbeatParity"] {
  const grid = trustedProfileBeatGrid(profile);
  if (!grid || sampleRate < 8000) return null;
  const rows: Array<{ parity: number; db: number }> = [];
  const stride = Math.max(1, Math.round(sampleRate / 22050));
  const alpha = 1 - Math.exp(-2 * Math.PI * 2800 * stride / sampleRate);
  for (let i = 0; i < grid.length; i++) {
    const t = grid[i]!;
    if (t < 10000 || t > 90000 || t + 80 > profile.durationMs) continue;
    const from = Math.round((t - 100) * sampleRate / 1000);
    const to = Math.min(pcm.length / 2, Math.round((t + 65) * sampleRate / 1000));
    let low = 0, energy = 0, count = 0;
    for (let j = from; j < to; j += stride) {
      const x = (pcm[2*j]! + pcm[2*j+1]!) * 0.5;
      low += alpha * (x - low);
      if (j >= Math.round(t * sampleRate / 1000)) {
        energy += (x - low) ** 2; count++;
      }
    }
    if (count) rows.push({parity:i % 2, db:10 * Math.log10(Math.max(1e-12, energy / count))});
  }
  if (rows.length < 48) return null;
  const contrast = (part: typeof rows) =>
    median(part.filter(r => r.parity === 1).map(r => r.db))
    - median(part.filter(r => r.parity === 0).map(r => r.db));
  const blocks = Array.from({length:4}, (_,i)=>contrast(rows.slice(
    Math.floor(i*rows.length/4), Math.floor((i+1)*rows.length/4))));
  const db = median(blocks);
  // Compare local blocks rather than pooling unrelated loud/quiet sections.
  // A weak block is acceptable; an opposite strong pattern is not.
  if (Math.abs(db) < 3 || blocks.filter(x=>Math.sign(x)===Math.sign(db) && Math.abs(x)>=2.5).length<3
    || blocks.some(x=>Math.sign(x)!==Math.sign(db) && Math.abs(x)>=2.5)) return null;
  return {parity: db > 0 ? 1 : 0, contrastDb:Math.abs(db)};
}

/** A beat-phase match can still put a rap's kick-aligned phrase on a snare.
 * For a known opening, preserve the entire source and shift to the next
 * corresponding beat only when both original drums support the distinction. */
export function fullLengthBackbeatAlignedEntry(vocals: MashupSourceProfile, bed: MashupSourceProfile,
  startMs: number, ratio: number): number {
  const a = vocals.backbeatParity, b = bed.backbeatParity;
  const donor = trustedProfileBeatGrid(vocals), lead = trustedProfileBeatGrid(bed);
  if (!a || !b || !donor || !lead || !bed.grooveOpening) return startMs;
  const d = median(donor.slice(1).map((v,i)=>v-donor[i]!));
  const l = median(lead.slice(1).map((v,i)=>v-lead[i]!));
  if (!(d>0 && l>0) || Math.abs(d*ratio/l-1)>0.08) return startMs;
  const at = nearestGridIndex(lead, startMs + donor[0]! * ratio);
  if ((at + a.parity) % 2 === b.parity) return startMs;
  const next = lead[at+1];
  if (next === undefined || next - lead[at]! > 1.25*l
    || next - lead[at]! < 0.75*l) return startMs;
  const proposed = Math.round(startMs + next - lead[at]!);
  if (proposed + vocals.durationMs * ratio > bed.durationMs) return startMs;
  return proposed;
}

function fullLengthPreRollEntry(vocals: MashupSourceProfile, bed: MashupSourceProfile,
  intendedEntryMs: number, stretchRatio: number): { at: number; phraseMs: number; limitedBySourceStart?: true } | null {
  const rawDonor = trustedProfileBeatGrid(vocals);
  const rawLead = trustedProfileBeatGrid(bed);
  if (!rawDonor || !rawLead || intendedEntryMs <= 0 || !(stretchRatio > 0)) return null;
  const period = (grid: number[]) => median(grid.slice(1).map((ms, i) => ms - grid[i]!));
  const scaled = period(rawDonor) * stretchRatio / period(rawLead);
  const octave = Math.abs(scaled - .5) <= .08 || Math.abs(scaled - 2) <= .08;
  // Decimation must not hide a skipped or doubled raw pulse.
  const consistent = (grid: number[]) => {
    const typical=period(grid);
    return grid.slice(1).every((ms,i) => {
      const delta=ms-grid[i]!;
      return delta >= .55*typical && delta <= 1.75*typical;
    });
  };
  if (octave && (!consistent(rawDonor) || !consistent(rawLead))) return null;
  // A generic one-bar cue must not put the audible voice ahead of a
  // later independently measured retained-rhythm opening.
  if (octave && bed.grooveOpening && intendedEntryMs < bed.grooveOpening.atMs) return null;
  const donor = rawDonor.filter((_, i) => Math.abs(scaled - .5) > .08 || i % 2 === 0);
  const lead = rawLead.filter((_, i) => Math.abs(scaled - 2) > .08 || i % 2 === 0);
  const donorPeriod = period(donor), leadPeriod = period(lead);
  // Count only shared measured pulses, never a fabricated subdivision.
  if (!(donorPeriod > 0 && leadPeriod > 0)
    || Math.abs(donorPeriod * stretchRatio / leadPeriod - 1) > 0.08) return null;
  const activity = qualifiedVocalActivityIntervals(vocals).filter(x => x.confidence >= 0.7);
  const clusterMs = Math.max(3_000, donorPeriod * 6);
  const phrase = activity.find(x => {
    const end = x.startMs + clusterMs;
    const occupied = activity.filter(y => y.startMs < end && y.endMs > x.startMs)
      .reduce((sum, y) => sum + Math.min(end, y.endMs) - Math.max(x.startMs, y.startMs), 0);
    return occupied >= clusterMs * 0.35;
  });
  // No evidence of a genuine source pre-roll: keep the established entry.
  if (!phrase || phrase.startMs < donorPeriod * 2) return null;
  const donorAnchor = nearestGridIndex(donor, phrase.startMs);
  const leadAnchor = nearestGridIndex(lead, intendedEntryMs);
  const leadStart = leadAnchor - donorAnchor;
  if (leadStart < 0) {
    // An exact opening cannot be reached without cropping the donor head. Do
    // not stack a second intro when the first compatible nonnegative entry
    // still puts the real vocal onset in the independently measured opening.
    // This narrow fallback needs a retained-role opening (not a section name),
    // one unambiguous pulse clock, and no earlier qualified vocal activity.
    const opening = bed.grooveOpening;
    if (octave || !opening || Math.abs(intendedEntryMs-opening.atMs)>leadPeriod
      || qualifiedVocalActivityIntervals(vocals).some(p=>p.startMs<phrase.startMs)
      || !consistent(rawDonor) || !consistent(rawLead)) return null;
    const first = lead.findIndex(ms=>ms>=donor[0]!*stretchRatio);
    if (first < 0) return null;
    const at = Math.round(lead[first]!-donor[0]!*stretchRatio);
    const mappedOnset = at+phrase.startMs*stretchRatio;
    // The opening detector measures three seconds of sustained bass and
    // melodic material. Stay inside that evidence and within four observed pulses.
    if (at < 0 || intendedEntryMs-at<donorPeriod || mappedOnset<opening.atMs
      || mappedOnset-opening.atMs>Math.min(4*leadPeriod,2000)
      // Do not change repeat policy or introduce a new backing restart.
      || at+vocals.durationMs*stretchRatio>bed.durationMs
      || at+2*vocals.durationMs*stretchRatio<=bed.durationMs) return null;
    // Require the measured correspondence through the complete performance,
    // not just the opening: a good pickup cannot excuse later phase drift.
    if (donor.length<donorAnchor+7 || donor[0]!>donorPeriod
      || donor.at(-1)!<vocals.durationMs-2*donorPeriod || donor.some((ms,i)=>
      lead[first+i]===undefined || Math.abs(at+ms*stretchRatio-lead[first+i]!)>45)) return null;
    // Without matching independent alternating accents, ordinary pulse
    // correspondence is not enough to move the complete performance.
    const a=vocals.backbeatParity,b=bed.backbeatParity;
    if (!a || !b || (first+a.parity)%2!==b.parity) return null;
    return { at, phraseMs:phrase.startMs, limitedBySourceStart:true };
  }
  const donorIntervals = donor.slice(1, donorAnchor + 1).map((ms, i) => ms - donor[i]!);
  const leadIntervals = lead.slice(leadStart + 1, leadAnchor + 1).map((ms, i) => ms - lead[leadStart + i]!);
  if ([...donorIntervals.map(ms => ms / donorPeriod), ...leadIntervals.map(ms => ms / leadPeriod)]
    .some(ratio => ratio < 0.55 || ratio > 1.75)) return null;
  const at = Math.round(lead[leadStart]! - donor[0]! * stretchRatio);
  if (at < 0 || intendedEntryMs - at < donorPeriod) return null;
  return { at, phraseMs: phrase.startMs };
}

/** Build a padded crop from current isolated-vocal energy or pitch evidence. */
function vocalBodySpan(vocals: MashupSourceProfile): {
  fromMs: number;
  toMs: number;
  why: string;
  vocalActivityEvidence: boolean;
} {
  const activityIntervals = qualifiedVocalActivityIntervals(vocals);
  if (activityIntervals.length > 0) {
    const from = activityIntervals[0]!.startMs;
    const to = activityIntervals.at(-1)!.endMs;
    return {
      fromMs: Math.max(0, from - 250),
      toMs: Math.min(vocals.durationMs, to + 250),
      why: `measured coarse vocal activity spans ${(from / 1000).toFixed(1)}s–${(to / 1000).toFixed(1)}s; a 250ms safety pad is kept on both ends`,
      vocalActivityEvidence: true,
    };
  }
  const phrases = qualifiedVocalPitchRuns(vocals, { fromMs: 0, toMs: vocals.durationMs });
  // Section labels are analyzer output, not human verse/chorus ground truth.
  // Include vocal activity in every measured section, including sections that
  // happen to carry an "intro" or "outro" label.
  const active = vocals.sections.filter((section) =>
    Number.isSafeInteger(section.startMs)
    && Number.isSafeInteger(section.endMs)
    && section.startMs >= 0
    && section.endMs > section.startMs);
  if (active.length > 0) {
    const sectionFrom = active[0].startMs;
    const sectionTo = Math.min(vocals.durationMs, active[active.length - 1].endMs);
    const bodyPhrases = phrases.filter((phrase) => phrase.startMs >= sectionFrom && phrase.endMs <= sectionTo);
    if (bodyPhrases.length > 0) {
      const from = bodyPhrases[0].startMs;
      const to = bodyPhrases[bodyPhrases.length - 1].endMs;
      const paddedFrom = Math.max(0, from - 250);
      const paddedTo = Math.min(vocals.durationMs, to + 250);
      return {
        fromMs: paddedFrom,
        toMs: paddedTo,
        why: `measured voiced activity spans ${(from / 1000).toFixed(1)}s–${(to / 1000).toFixed(1)}s; a 250ms safety pad is kept on both ends`,
        vocalActivityEvidence: true,
      };
    }
    return {
      fromMs: sectionFrom,
      toMs: sectionTo,
      why: `vocal body spans ${active.length} section${active.length === 1 ? "" : "s"} (${(sectionFrom / 1000).toFixed(1)}s–${(sectionTo / 1000).toFixed(1)}s)`,
      vocalActivityEvidence: false,
    };
  }
  if (phrases.length > 0) {
    const from = phrases[0].startMs;
    const to = phrases[phrases.length - 1].endMs;
    const paddedFrom = Math.max(0, from - 250);
    const paddedTo = Math.min(vocals.durationMs, to + 250);
    return {
      fromMs: paddedFrom,
      toMs: paddedTo,
      why: `measured voiced activity spans ${(from / 1000).toFixed(1)}s–${(to / 1000).toFixed(1)}s; a 250ms safety pad is kept on both ends`,
      vocalActivityEvidence: true,
    };
  }
  return {
    fromMs: 0,
    toMs: vocals.durationMs,
    why: "no current vocal activity or pitch timing — the full vocal source is used",
    vocalActivityEvidence: false,
  };
}

/**
 * Minimum loop length the planner will place.
 *
 * Two bars of the master tempo, floored at 4s. A shorter repeat is not heard as
 * a musical reprise — it is heard as a stutter, and the owner's spec is explicit
 * that a loop must never be forced into an awkward transition. When the
 * remaining bed is shorter than this, Full Length finishes naturally instead.
 */
export const MIN_FULL_LENGTH_LOOP_MS = 4_000;

/**
 * Plan the repeats for Full Length mode: the complete vocal body, then the same
 * body again from its beginning, repeated while the bed has room.
 *
 * This is deliberately different from `chooseGroundedReprise`, which echoes the
 * donor's *closing* material and never replays the opening. Full Length mode is
 * defined by reproducing the source performance, so the repeat starts at the
 * body start again — but only when a full minimum-length pass fits, and the loop
 * is always bar-aligned so the repeat re-enters on a musical boundary.
 */
function planFullLengthLoops(input: {
  bodyMs: number;
  firstEndMs: number;
  bedDurationMs: number;
  barMs: number;
  /** The first pass's start, so repeats keep the entry's bar phase. */
  entryMs: number;
}): { startMs: number; endMs: number; sourceFromMs: number; sourceToMs: number; index: number }[] {
  const loops: { startMs: number; endMs: number; sourceFromMs: number; sourceToMs: number; index: number }[] = [];
  const { bodyMs, bedDurationMs, barMs, entryMs } = input;
  if (bodyMs <= 0) return loops;
  // Only complete passes are placed. A partial pass would cut the performance
  // mid-phrase at the bed's end, which is the awkward transition FL-5 forbids;
  // the bed finishes naturally instead.
  if (bodyMs < MIN_FULL_LENGTH_LOOP_MS) return loops;
  let cursor = input.firstEndMs;

  // Snap to a bar boundary *measured from the first pass's entry*, not from
  // zero: the bed's bar grid and the entry's phase are different things, and a
  // repeat that lands on bar 14 from zero may sit a beat off the phase the
  // first pass established.
  const snapFromEntry = (ms: number): number => {
    if (!(barMs > 0)) return Math.round(ms);
    const bars = Math.ceil((ms - entryMs) / barMs);
    return Math.round(entryMs + bars * barMs);
  };

  for (let index = 1; index < 64; index += 1) {
    const start = snapFromEntry(cursor);
    if (start < 0) break;
    const room = bedDurationMs - start;
    if (room < bodyMs) break;
    loops.push({
      startMs: start,
      endMs: Math.round(start + bodyMs),
      sourceFromMs: 0,
      sourceToMs: bodyMs,
      index,
    });
    cursor = start + bodyMs;
  }
  return loops;
}

const GROOVE_MATCH_TOLERANCE_MS = 90;
const MIN_VOICE_RUNS_FOR_TRANSIENT_TIEBREAK = 3;
const PASSAGE_RANK_TIE_EPSILON = 0.005;

function nearestTransientScore(timestampMs: number, events: MashupTransientEvent[]): number {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (events[middle]!.timestampMs < timestampMs) low = middle + 1;
    else high = middle;
  }
  let best = 0;
  for (const index of [low - 1, low]) {
    const event = events[index];
    if (!event) continue;
    const distance = Math.abs(event.timestampMs - timestampMs);
    if (distance > GROOVE_MATCH_TOLERANCE_MS) continue;
    const confidence = Number.isFinite(event.confidence) ? Math.max(0, Math.min(1, event.confidence)) : 0;
    best = Math.max(best, confidence * (1 - distance / GROOVE_MATCH_TOLERANCE_MS));
  }
  return best;
}

function scoreEntryAgainstTransients(
  entryMs: number,
  vocalOnsetOffsetsMs: number[],
  stretchRatio: number,
  drumEvents: MashupTransientEvent[],
  bassEvents: MashupTransientEvent[],
): { score: number; drumMatches: number; bassMatches: number } {
  const availableSources = [drumEvents, bassEvents].filter((events) => events.length > 0);
  if (availableSources.length === 0 || vocalOnsetOffsetsMs.length === 0)
    return { score: 0, drumMatches: 0, bassMatches: 0 };

  let score = 0;
  let drumMatches = 0;
  let bassMatches = 0;
  for (const offsetMs of vocalOnsetOffsetsMs) {
    const targetMs = entryMs + offsetMs * stretchRatio;
    const drumScore = nearestTransientScore(targetMs, drumEvents);
    const bassScore = nearestTransientScore(targetMs, bassEvents);
    if (drumScore > 0) drumMatches += 1;
    if (bassScore > 0) bassMatches += 1;
    score += (drumScore + bassScore) / availableSources.length;
  }
  return {
    score: score / vocalOnsetOffsetsMs.length,
    drumMatches,
    bassMatches,
  };
}

function passageFeatureConfidence(
  fingerprint: PassageFingerprint,
  feature: "rhythm" | "chroma" | "beatPhase",
): number | null {
  const evidence = fingerprint[feature];
  if (evidence.status !== "measured" || evidence.confidence === null || !Number.isFinite(evidence.confidence)) return null;
  return Math.max(0, Math.min(1, evidence.confidence));
}

/** Result of asking whether a specific placement's vocal agrees with the bed's chords. */
type VocalHarmonyPlacementAssessment = {
  fit: VocalChordToneFit | null;
  /** The comparison applies here but produced too little evidence to judge. */
  unmeasured: boolean;
};

type VocalChordToneFit = {
  similarity: number;
  coverage: number;
  confidence: number;
  matchedFrames: number;
  basis?: "stable-note-duration" | "pitch-frames";
  stableNoteCount?: number;
  coveredNoteDurationMs?: number;
};

function lowerBoundPitchFrame(frames: readonly VocalPitchFrame[], timestampMs: number): number {
  let low = 0;
  let high = frames.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (frames[middle]!.timestampMs < timestampMs) low = middle + 1;
    else high = middle;
  }
  return low;
}

function chordAt(events: readonly HarmonyEvent[], timestampMs: number): HarmonyEvent | null {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (events[middle]!.startMs <= timestampMs) low = middle + 1;
    else high = middle;
  }
  const event = events[low - 1];
  return event && timestampMs < event.endMs ? event : null;
}

/**
 * Whether a placed-vocal/bed-chord comparison is even applicable to this
 * candidate. `scoreVocalChordToneFit` returns null both when the cue does not
 * apply (no isolated pitch frames, or no bed chords at all) and when it applies
 * but yields too little evidence to judge. Only the second case means "we tried
 * to verify this placement's harmony and could not"; the first means the cue is
 * simply not part of this comparison. Ranking must tell them apart, because an
 * unmeasurable check on the material being placed is not the same thing as a
 * check that was never relevant.
 */
export function vocalHarmonyAssessmentApplicable(input: {
  vocalFrames: readonly VocalPitchFrame[] | undefined;
  bedChords: readonly HarmonyEvent[] | undefined;
  donorStartMs: number;
  donorEndMs: number;
}): boolean {
  const { vocalFrames, bedChords, donorStartMs, donorEndMs } = input;
  if (!vocalFrames?.length || !bedChords?.length) return false;
  if (!Number.isSafeInteger(donorStartMs) || !Number.isSafeInteger(donorEndMs)
    || donorEndMs <= donorStartMs) return false;
  // Any voiced, confident pitch frame inside the placed body is material the
  // bed's chords would have had to agree with.
  for (let index = lowerBoundPitchFrame(vocalFrames, donorStartMs);
    index < vocalFrames.length && vocalFrames[index]!.timestampMs < donorEndMs;
    index += 1) {
    const frame = vocalFrames[index]!;
    if (frame.voiced && frame.nearestMidiNote !== null
      && frame.confidence >= 0.6 && frame.confidence <= 1) return true;
  }
  return false;
}

/**
 * Compare measured isolated-vocal notes with the bed's current chord timeline
 * after the candidate's pitch shift and constant tempo ratio. This is a ranking cue,
 * not a dissonance classifier: passing tones and intentionally unresolved notes
 * are not declared wrong.
 */
export function scoreVocalChordToneFit(input: {
  vocalFrames: readonly VocalPitchFrame[] | undefined;
  bedChords: readonly HarmonyEvent[] | undefined;
  donorStartMs: number;
  donorEndMs: number;
  bedStartMs: number;
  bedEndMs: number;
  stretchRatio: number;
  pitchShiftSemitones: number;
}): VocalChordToneFit | null {
  const { vocalFrames, bedChords, donorStartMs, donorEndMs, bedStartMs, bedEndMs, stretchRatio, pitchShiftSemitones } = input;
  if (!vocalFrames?.length || !bedChords?.length
    || !Number.isSafeInteger(donorStartMs) || !Number.isSafeInteger(donorEndMs) || donorEndMs <= donorStartMs
    || !Number.isSafeInteger(bedStartMs) || !Number.isSafeInteger(bedEndMs) || bedEndMs <= bedStartMs
    || !Number.isFinite(stretchRatio) || stretchRatio <= 0
    || !Number.isInteger(pitchShiftSemitones)) return null;

  const selected: VocalPitchFrame[] = [];
  for (let index = lowerBoundPitchFrame(vocalFrames, donorStartMs);
    index < vocalFrames.length && vocalFrames[index]!.timestampMs < donorEndMs;
    index += 1) {
    const frame = vocalFrames[index]!;
    if (frame.voiced && frame.nearestMidiNote !== null && frame.confidence >= 0.6 && frame.confidence <= 1) selected.push(frame);
  }
  if (selected.length < 6) return null;

  let eligibleWeight = 0;
  let chordToneWeight = 0;
  let matchedFrames = 0;
  let matchedConfidenceWeight = 0;
  for (let index = 0; index < selected.length; index += 1) {
    const frame = selected[index]!;
    const bedTime = bedStartMs + (frame.timestampMs - donorStartMs) * stretchRatio;
    if (bedTime >= bedEndMs) continue;
    const chord = chordAt(bedChords, bedTime);
    const chordPitchClasses = chord && chord.confidence >= HARMONY_TEMPLATE_MIN_MARGIN
      ? harmonyPitchClasses(chord)
      : null;
    if (!chord || !chordPitchClasses) continue;
    const weight = frame.confidence;
    const pitchClass = ((frame.nearestMidiNote! + pitchShiftSemitones) % 12 + 12) % 12;
    eligibleWeight += weight;
    if (chordPitchClasses.includes(pitchClass)) chordToneWeight += weight;
    matchedConfidenceWeight += weight;
    matchedFrames += 1;
  }

  const coverage = matchedFrames / selected.length;
  if (matchedFrames < 6 || coverage < 0.5 || eligibleWeight <= 0) return null;
  const frameSteps = selected.slice(1).map((frame, index) => frame.timestampMs - selected[index]!.timestampMs)
    .filter((step) => step > 0 && step <= 100).sort((a, b) => a - b);
  const frameStep = frameSteps[Math.floor(frameSteps.length / 2)];
  const notes = frameStep ? scoreStableNoteHarmony({
    frames: vocalFrames, chords: bedChords,
    sourceStartMs: donorStartMs, sourceEndMs: donorEndMs,
    targetStartMs: bedStartMs, targetEndMs: bedEndMs,
    stretchRatio, pitchShiftSemitones, voicedDurationMs: selected.length * frameStep,
  }) : null;
  return {
    similarity: notes?.similarity ?? chordToneWeight / eligibleWeight,
    coverage: notes?.coverage ?? coverage,
    confidence: (notes?.coverage ?? coverage) * (matchedConfidenceWeight / matchedFrames),
    matchedFrames,
    basis: notes ? "stable-note-duration" : "pitch-frames",
    ...(notes ? { stableNoteCount: notes.stableNoteCount, coveredNoteDurationMs: notes.coveredDurationMs } : {}),
  };
}

function rankPassagePair(
  comparison: ReturnType<typeof comparePassageCompatibility>,
  donor: PassageFingerprint,
  bed: PassageFingerprint,
  donorBpm: number | null,
  bedBpm: number | null,
  tempoTrusted: boolean,
  vocalChordFit: VocalChordToneFit | null,
  /**
   * True when a placed-vocal/bed-chord comparison was attempted for this
   * candidate but could not be measured (too few stable notes, or not enough
   * chord coverage to judge). Distinct from `vocalChordFit === null` because
   * no pitch frames or no bed chords at all means the cue was never applicable.
   */
  vocalHarmonyUnmeasured = false,
): {
  score: number;
  details: string[];
  minimumFeatureConfidence: number;
  similarities: {
    duration: number;
    rhythm: number | null;
    harmony: number | null;
    beatPhase: number | null;
    vocalChordFit: number | null;
    vocalChordCoverage: number | null;
    /** The cue applied but could not be measured, so it scored as zero agreement. */
    vocalChordFitUnmeasured: boolean;
  };
} | null {
  const dimensions = comparison.dimensions;
  if (dimensions.phraseAlignment.status !== "match" && dimensions.phraseAlignment.status !== "context") return null;
  const measuredFeatureConfidences = [
    Math.min(
      passageFeatureConfidence(donor, "rhythm") ?? 0,
      passageFeatureConfidence(bed, "rhythm") ?? 0,
    ),
    Math.min(
      passageFeatureConfidence(donor, "chroma") ?? 0,
      passageFeatureConfidence(bed, "chroma") ?? 0,
    ),
    Math.min(
      passageFeatureConfidence(donor, "beatPhase") ?? 0,
      passageFeatureConfidence(bed, "beatPhase") ?? 0,
    ),
  ];
  if (measuredFeatureConfidences.some((confidence) => confidence <= 0)) return null;
  const features: Array<{ label: string; score: number; weight: number }> = [];
  let usedVocalHarmonyCue = false;
  let unmeasuredVocalHarmonyWeight = 0;
  const addSimilarity = (
    label: string,
    similarity: number | null,
    confidence: number | null,
    weight: number,
  ) => {
    if (similarity === null || !Number.isFinite(similarity) || confidence === null || confidence <= 0) return;
    features.push({
      label,
      score: Math.max(0, Math.min(1, similarity)),
      weight: weight * confidence,
    });
  };
  addSimilarity("rhythm", dimensions.rhythm.similarity, Math.min(
    passageFeatureConfidence(donor, "rhythm") ?? 0,
    passageFeatureConfidence(bed, "rhythm") ?? 0,
  ), 0.32);
  addSimilarity("harmony", dimensions.harmony.similarity, Math.min(
    passageFeatureConfidence(donor, "chroma") ?? 0,
    passageFeatureConfidence(bed, "chroma") ?? 0,
  ), 0.32);
  addSimilarity("beat phase", dimensions.beatPhase.similarity, Math.min(
    passageFeatureConfidence(donor, "beatPhase") ?? 0,
    passageFeatureConfidence(bed, "beatPhase") ?? 0,
  ), 0.20);
  if (vocalChordFit) {
    // Fixed weight on both sides of the comparison: a measured fit and an
    // unmeasured one must occupy the same denominator for the mean to be
    // comparable across candidates.
    features.push({
      label: "vocal chord-tone agreement",
      score: Math.max(0, Math.min(1, vocalChordFit.similarity)),
      weight: 0.12,
    });
    usedVocalHarmonyCue = true;
  }
  // Missing musical evidence must not read as agreement.
  //
  // `score` is a weighted mean over the features that are present, so simply
  // omitting an unmeasurable term RAISES the mean: the denominator shrinks.
  // That is what let a placement nobody could evaluate outrank a measured
  // harmonic clash -- the fixture scored the unverifiable placement 1.000 and
  // the measured semitone clash 0.8937, and the unverifiable one won.
  //
  // The correction is not a tuned penalty. A cue that *applies* to this
  // candidate occupies its full weight whether or not it could be measured;
  // when it could not be measured it contributes zero agreement. So unknown is
  // scored exactly like a measured maximum clash -- never better than one, and
  // never quietly better than agreement that was actually heard. Weight is
  // pushed directly (not through addSimilarity) precisely because that helper
  // scales weight by confidence, which is the shrinking-denominator bug again.
  else if (vocalHarmonyUnmeasured) {
    const weight = 0.12;
    features.push({ label: "vocal chord-tone agreement (unmeasured, scored as zero)", score: 0, weight });
    unmeasuredVocalHarmonyWeight = weight;
    usedVocalHarmonyCue = true;
  }

  const donorBeats = donor.endBeatIndex - donor.startBeatIndex;
  const bedBeats = bed.endBeatIndex - bed.startBeatIndex;
  if (donorBeats > 0 && bedBeats > 0 && dimensions.phraseAlignment.similarity !== null) {
    features.push({
      label: "duration similarity",
      score: dimensions.phraseAlignment.similarity,
      weight: 0.10,
    });
  }
  if (tempoTrusted && donorBpm && bedBpm && donorBpm > 0 && bedBpm > 0) {
    features.push({
      label: "tempo",
      score: Math.exp(-Math.abs(Math.log(donorBpm / bedBpm))),
      weight: 0.06,
    });
  }
  const musicalFeatures = features.filter((feature) => ["rhythm", "harmony", "beat phase"].includes(feature.label));
  if (musicalFeatures.length < 3) return null;
  const totalWeight = features.reduce((total, feature) => total + feature.weight, 0);
  const score = features.reduce((total, feature) => total + feature.score * feature.weight, 0) / totalWeight;
  const details = features.map((feature) => `${feature.label} similarity ${feature.score.toFixed(3)}`);
  if (vocalChordFit) {
    details.push(
      `placed vocal body: ${vocalChordFit.stableNoteCount ? `${vocalChordFit.stableNoteCount} stable estimated notes, duration-weighted` : `${vocalChordFit.matchedFrames} voiced pitch frames`} covered ${Math.round(vocalChordFit.coverage * 100)}% by measured bed chords (not just the discovery window)`,
    );
  } else if (vocalHarmonyUnmeasured) {
    details.push(
      "placed vocal body harmony was not measurable against the bed's chord timeline here (too few stable notes or too little chord coverage); it is scored as unknown agreement rather than as agreement",
    );
  }
  return {
    score,
    details,
    minimumFeatureConfidence: Math.min(...measuredFeatureConfidences),
    similarities: {
      duration: dimensions.phraseAlignment.similarity ?? 0,
      rhythm: dimensions.rhythm.similarity,
      harmony: dimensions.harmony.similarity,
      beatPhase: dimensions.beatPhase.similarity,
      vocalChordFit: vocalChordFit?.similarity ?? null,
      vocalChordCoverage: vocalChordFit?.coverage ?? null,
      vocalChordFitUnmeasured: unmeasuredVocalHarmonyWeight > 0,
    },
  };
}

function fingerprintForRollingWindow(
  fingerprint: PassageFingerprint,
  window: PassageRollingWindow,
): PassageFingerprint {
  return {
    ...fingerprint,
    startBeatIndex: window.startBeatIndex,
    endBeatIndex: window.endBeatIndex,
    rhythm: window.rhythm,
    chroma: window.chroma,
    beatPhase: window.beatPhase,
  };
}


function evenlySpaced<T>(values: readonly T[], maximum: number): T[] {
  if (values.length <= maximum) return [...values];
  if (maximum <= 1) return values.length ? [values[0]!] : [];
  return Array.from({ length: maximum }, (_, index) =>
    values[Math.round(index * (values.length - 1) / (maximum - 1))]!,
  );
}

function rankedPassageEntry(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  body: ReturnType<typeof vocalBodySpan>,
  baselineEntryMs: number,
  masterBpm: number,
  stretchRatio: number,
  vocalPitchShiftSemitones: number,
): {
  match: {
    at: number; why: string; score: number;
    donorSectionId: string; bedSectionId: string;
    /** The placed vocal's harmony against the bed applied but could not be measured. */
    vocalHarmonyUnmeasured: boolean;
  } | null;
  reason: string;
  search: MashupPassageSearch;
} {
  const vocalPitchFrames = [...(vocals.vocalPitchFrames ?? [])]
    .filter((frame) => Number.isSafeInteger(frame.timestampMs))
    .sort((left, right) => left.timestampMs - right.timestampMs);
  const bedHarmonyEvents = [...(bed.harmonyEvents ?? [])]
    .filter((event) => Number.isSafeInteger(event.startMs)
      && Number.isSafeInteger(event.endMs)
      && event.startMs >= 0
      && event.endMs > event.startMs
      && Number.isFinite(event.confidence)
      && event.confidence >= 0
      && event.confidence <= 1)
    .sort((left, right) => left.startMs - right.startMs);
  const vocalTiming = vocalTimingIntervals(vocals, body);
  const vocalIntervals = vocalTiming.intervals;
  const donorStructure = currentSectionOrdinalClock(vocals);
  const bedStructure = currentSectionOrdinalClock(bed);
  const clockStatus = (clock: SectionOrdinalClock | null) =>
    clock === null ? "unavailable" as const : (clock.confidence ?? 0) < 0.5 ? "low-confidence" as const : "verified" as const;
  const donorClockStatus = clockStatus(donorStructure);
  const bedClockStatus = clockStatus(bedStructure);
  let comparedWindows = 0;

  const donorBpm = typeof vocals.bpm === "number" && Number.isFinite(vocals.bpm) && vocals.bpm > 0
    ? vocals.bpm : null;
  const bedBpm = typeof bed.bpm === "number" && Number.isFinite(bed.bpm) && bed.bpm > 0
    ? bed.bpm : null;
  const comparisonDonorBpm = donorBpm ?? masterBpm;
  const comparisonBedBpm = bedBpm ?? masterBpm;
  const tempoTrusted = trustedAnalysisBpm(vocals.bpm, vocals.bpmConfidence) !== null
    && trustedAnalysisBpm(bed.bpm, bed.bpmConfidence) !== null;
  const donorKey = trustedAnalysisKey(vocals.musicalKey, vocals.keyConfidence);
  const bedKey = trustedAnalysisKey(bed.musicalKey, bed.keyConfidence);
  const expectedKeyShift = donorKey && bedKey ? semitoneShift(donorKey, bedKey) : null;
  const vocalSpanMs = Math.max(0, body.toMs - body.fromMs) * stretchRatio;
  const baselineVocalCoverageMs = Math.min(vocalSpanMs, Math.max(0, bed.durationMs - baselineEntryMs));

  // A rolling window discovers an offset, but that offset moves the entire
  // retained vocal body. Score the material we will actually place, rather
  // than letting four locally consonant seconds speak for the whole song.
  // Existing measured-chord coverage gates and ranking weights are unchanged.
  const placementChordFits = new Map<number, VocalHarmonyPlacementAssessment>();
  const chordFitForPlacement = (entryMs: number): VocalHarmonyPlacementAssessment => {
    if (placementChordFits.has(entryMs)) return placementChordFits.get(entryMs)!;
    const donorEndMs = Math.min(body.toMs, Math.floor(body.fromMs + (bed.durationMs - entryMs) / stretchRatio));
    const fit = scoreVocalChordToneFit({
      vocalFrames: vocalPitchFrames,
      bedChords: bedHarmonyEvents,
      donorStartMs: body.fromMs,
      donorEndMs,
      bedStartMs: entryMs,
      bedEndMs: bed.durationMs,
      stretchRatio,
      pitchShiftSemitones: vocalPitchShiftSemitones,
    });
    // Distinguish "this placement's harmony could not be verified" from "the
    // cue does not apply at all". Only the former is a missing measurement that
    // must stop reading as agreement during ranking.
    const unmeasured = fit === null && vocalHarmonyAssessmentApplicable({
      vocalFrames: vocalPitchFrames,
      bedChords: bedHarmonyEvents,
      donorStartMs: body.fromMs,
      donorEndMs,
    });
    const assessment: VocalHarmonyPlacementAssessment = { fit, unmeasured };
    // Cache offsets, not section-pair identities: many overlapping windows
    // propose exactly the same placement. Bound retention on very long songs.
    if (placementChordFits.size >= 1024) placementChordFits.delete(placementChordFits.keys().next().value!);
    placementChordFits.set(entryMs, assessment);
    return assessment;
  };
  const rankAtEntry = (
    comparison: ReturnType<typeof comparePassageCompatibility>,
    donorFingerprint: PassageFingerprint,
    bedFingerprint: PassageFingerprint,
    entryMs: number,
  ) => {
    const args = [comparison, donorFingerprint, bedFingerprint, donorBpm, bedBpm,
      tempoTrusted && stretchRatio >= 0.5 && stretchRatio <= 2] as const;
    const base = rankPassagePair(...args, null);
    if (!base) return null; // Do not scan a whole vocal for an unrankable pair.
    const { fit, unmeasured } = chordFitForPlacement(entryMs);
    // Keep the base ranking when the cue does not apply; carry the explicit
    // unmeasured signal when it applies but could not be verified.
    return fit || unmeasured ? rankPassagePair(...args, fit, unmeasured) : base;
  };

  const bedPassages = bed.sections.filter((section) =>
    section.passageFingerprint
    && Number.isSafeInteger(section.startMs)
    && section.startMs >= 0
    && Number.isSafeInteger(section.endMs)
    && section.endMs > section.startMs);
  const donorPassages = vocals.sections
    .filter((section) => Number.isSafeInteger(section.startMs)
      && Number.isSafeInteger(section.endMs)
      && section.startMs >= 0
      && section.endMs > section.startMs)
    .map((section) => ({
      section,
      intervals: vocalIntervals.filter((interval) =>
        interval.startMs >= section.startMs && interval.startMs < section.endMs),
    }))
    .filter((passage) => passage.intervals.length > 0);

  const evaluations: MashupPassageSearch["evaluations"] = [];
  const candidates: Array<{
    at: number;
    why: string;
    musicalScore: number;
    minimumFeatureConfidence: number;
    similarities: {
      duration: number;
      rhythm: number | null;
      harmony: number | null;
      beatPhase: number | null;
      vocalChordFit: number | null;
      vocalChordCoverage: number | null;
      vocalChordFitUnmeasured: boolean;
    };
    transientScore: number;
    donorSectionId: string;
    bedSectionId: string;
    bedSourceSha256: string | null;
    bedStartMs: number;
    bedEndMs: number;
  }> = [];
  let phraseLengthMismatchCount = 0;
  let missingCoreEvidenceCount = 0;
  let contentLossCount = 0;
  let unplaceableEntryCount = 0;

  for (const donorPassage of donorPassages) {
    const { section: donorSection, intervals } = donorPassage;
    const donorSectionId = donorSection.id
      ?? `${vocals.sourceAssetId ?? "vocals"}:${donorSection.startBeatIndex ?? donorSection.startMs}`;
    const donorFingerprint = donorSection.passageFingerprint;
    if (!donorFingerprint) {
      evaluations.push({
        donorSectionId,
        vocalSourceSha256: vocals.sourceChecksumSha256 ?? null,
        donorStartMs: donorSection.startMs,
        donorEndMs: donorSection.endMs,
        voicedPhraseCount: intervals.length,
        vocalIntervalKind: vocalTiming.kind,
        status: "no-candidate",
        selected: false,
        bestBedSectionId: null,
        bedStartMs: null,
        bedEndMs: null,
        plannedEntryMs: null,
        relativeScore: null,
        minimumFeatureConfidence: null,
        rankedBedCandidates: [],
        reason: "this voice-bearing donor section has no current checksum-bound passage fingerprint",
      });
      continue;
    }

    const sectionCandidates: typeof candidates = [];
    let passagePairCount = 0;
    let sectionPhraseLengthMismatchCount = 0;
    let sectionMissingCoreEvidenceCount = 0;
    let sectionContentLossCount = 0;
    let sectionUnplaceableEntryCount = 0;
    for (const bedSection of bedPassages) {
      if (!bedSection.passageFingerprint
        || bedSection.endMs <= bedSection.startMs) continue;
      const donorRollingWindows = donorFingerprint.rollingWindows?.status === "measured"
        ? donorFingerprint.rollingWindows.value
        : [];
      const bedRollingWindows = bedSection.passageFingerprint.rollingWindows?.status === "measured"
        ? bedSection.passageFingerprint.rollingWindows.value
        : [];
      if (donorRollingWindows.length && bedRollingWindows.length && donorStructure && bedStructure
        && donorClockStatus === "verified" && bedClockStatus === "verified") {
        const localWindowCandidates: typeof candidates = [];
        let localPairCount = 0;
        const voicedDonorWindows = donorRollingWindows.filter((window) => {
          const startMs = sectionOrdinalBoundaryMs(donorStructure, window.startBeatIndex);
          const endMs = sectionOrdinalBoundaryMs(donorStructure, window.endBeatIndex);
          return startMs !== null && endMs !== null
            && startMs >= donorSection.startMs && endMs <= donorSection.endMs && endMs > startMs
            && intervals.some((interval) => interval.startMs < endMs && interval.endMs > startMs);
        });
        const searchDonorWindows = evenlySpaced(voicedDonorWindows, 128);
        const searchBedWindows = evenlySpaced(bedRollingWindows, 128);
        for (const donorWindow of searchDonorWindows) {
          const donorWindowStartMs = sectionOrdinalBoundaryMs(donorStructure, donorWindow.startBeatIndex);
          const donorWindowEndMs = sectionOrdinalBoundaryMs(donorStructure, donorWindow.endBeatIndex);
          if (donorWindowStartMs === null || donorWindowEndMs === null || donorWindowStartMs < donorSection.startMs
            || donorWindowEndMs > donorSection.endMs || donorWindowEndMs <= donorWindowStartMs) continue;
          const localDonorFingerprint = fingerprintForRollingWindow(donorFingerprint, donorWindow);
          for (const bedWindow of searchBedWindows) {
            if (localPairCount >= 16_384) break;
            const bedWindowStartMs = sectionOrdinalBoundaryMs(bedStructure, bedWindow.startBeatIndex);
            const bedWindowEndMs = sectionOrdinalBoundaryMs(bedStructure, bedWindow.endBeatIndex);
            if (bedWindowStartMs === null || bedWindowEndMs === null
              || bedWindowStartMs < bedSection.startMs || bedWindowEndMs > bedSection.endMs || bedWindowEndMs <= bedWindowStartMs) continue;
            localPairCount += 1;
            comparedWindows += 1;
            const localBedFingerprint = fingerprintForRollingWindow(bedSection.passageFingerprint, bedWindow);
            const comparison = comparePassageCompatibility({
              anchorSectionId: bedSection.id ?? `${bed.sourceAssetId ?? "bed"}:${bedWindow.startBeatIndex}`,
              donorSectionId,
              anchor: localBedFingerprint,
              donor: localDonorFingerprint,
              anchorBpm: comparisonBedBpm,
              donorBpm: comparisonDonorBpm,
              anchorBeatConfidence: bedStructure.confidence ?? 0,
              donorBeatConfidence: donorStructure.confidence ?? 0,
              anchorKeyTrusted: bedKey !== null,
              donorKeyTrusted: donorKey !== null,
              expectedKeyShift,
            });
            const donorWindowOffsetMs = (donorWindowStartMs - body.fromMs) * stretchRatio;
            const entryMs = Math.round(bedWindowStartMs - donorWindowOffsetMs);
            if (entryMs < 0) {
              unplaceableEntryCount += 1;
              sectionUnplaceableEntryCount += 1;
              continue;
            }
            const candidateCoverageMs = Math.min(vocalSpanMs, Math.max(0, bed.durationMs - entryMs));
            if (candidateCoverageMs < baselineVocalCoverageMs - 1) {
              contentLossCount += 1;
              sectionContentLossCount += 1;
              continue;
            }
            const ranking = rankAtEntry(
              comparison,
              localDonorFingerprint,
              localBedFingerprint,
              entryMs,
            );
            if (!ranking) continue;
            const onsetOffsets = intervals.map((interval) => interval.startMs - body.fromMs);
            const transientScore = onsetOffsets.length >= MIN_VOICE_RUNS_FOR_TRANSIENT_TIEBREAK
              ? scoreEntryAgainstTransients(entryMs, onsetOffsets, stretchRatio, bed.drumEvents ?? [], bed.bassEvents ?? []).score
              : 0;
            const comparisonSummary = [
              comparison.dimensions.phraseAlignment.detail,
              comparison.dimensions.rhythm.detail,
              comparison.dimensions.harmony.detail,
              comparison.dimensions.beatPhase.detail,
            ].join("; ");
            localWindowCandidates.push({
              at: entryMs,
              why: `aligned an eight-beat local voiced-activity window (${donorWindowStartMs}–${donorWindowEndMs}ms) with bed window ${bedWindowStartMs}–${bedWindowEndMs}ms inside section ${bedSection.id ?? bedSection.startMs}; full donor vocal coverage is retained; this is structural/audio-feature matching, not lyric timing or a semantic phrase label; relative score ${ranking.score.toFixed(3)} (${ranking.details.join(", ")}); ${comparisonSummary}; transient alignment only breaks near-ties`,
              musicalScore: ranking.score,
              minimumFeatureConfidence: ranking.minimumFeatureConfidence,
              similarities: ranking.similarities,
              transientScore,
              donorSectionId,
              bedSectionId: bedSection.id ?? `${bed.sourceAssetId ?? "bed"}:${bedSection.startMs}`,
              bedSourceSha256: bedSection.passageFingerprint.sourceChecksumSha256 ?? null,
              bedStartMs: bedWindowStartMs,
              bedEndMs: bedWindowEndMs,
            });
          }
          if (localPairCount >= 16_384) break;
        }
        if (localWindowCandidates.length) {
          passagePairCount += localPairCount;
          sectionCandidates.push(...localWindowCandidates
            .sort((left, right) => right.musicalScore - left.musicalScore || right.transientScore - left.transientScore || left.at - right.at)
            .slice(0, 8));
          continue;
        }
      }
      passagePairCount += 1;
      const comparison = comparePassageCompatibility({
        anchorSectionId: bedSection.id ?? `${bed.sourceAssetId ?? "bed"}:${bedSection.startBeatIndex ?? bedSection.startMs}`,
        donorSectionId,
        anchor: bedSection.passageFingerprint,
        donor: donorFingerprint,
        anchorBpm: comparisonBedBpm,
        donorBpm: comparisonDonorBpm,
        anchorBeatConfidence: bed.beatConfidence ?? 0,
        donorBeatConfidence: vocals.beatConfidence ?? 0,
        anchorKeyTrusted: bedKey !== null,
        donorKeyTrusted: donorKey !== null,
        expectedKeyShift,
      });
      // Align this whole-track offset to the bed passage, so later verses/hooks
      // are evaluated without discarding the vocal material before them.
      const donorPassageOffsetMs = (donorSection.startMs - body.fromMs) * stretchRatio;
      const entryMs = Math.round(bedSection.startMs - donorPassageOffsetMs);
      if (entryMs < 0) {
        unplaceableEntryCount += 1;
        sectionUnplaceableEntryCount += 1;
        continue;
      }
      const candidateCoverageMs = Math.min(vocalSpanMs, Math.max(0, bed.durationMs - entryMs));
      if (candidateCoverageMs < baselineVocalCoverageMs - 1) {
        contentLossCount += 1;
        sectionContentLossCount += 1;
        continue;
      }
      const ranking = rankAtEntry(
        comparison,
        donorFingerprint,
        bedSection.passageFingerprint,
        entryMs,
      );
      if (!ranking) {
        if (comparison.dimensions.phraseAlignment.status === "conflict") {
          phraseLengthMismatchCount += 1;
          sectionPhraseLengthMismatchCount += 1;
        } else {
          missingCoreEvidenceCount += 1;
          sectionMissingCoreEvidenceCount += 1;
        }
        continue;
      }

      const onsetOffsets = intervals.map((interval) => interval.startMs - body.fromMs);
      const transientScore = onsetOffsets.length >= MIN_VOICE_RUNS_FOR_TRANSIENT_TIEBREAK
        ? scoreEntryAgainstTransients(entryMs, onsetOffsets, stretchRatio, bed.drumEvents ?? [], bed.bassEvents ?? []).score
        : 0;
      const comparisonSummary = [
        comparison.dimensions.phraseAlignment.detail,
        comparison.dimensions.rhythm.detail,
        comparison.dimensions.harmony.detail,
        comparison.dimensions.beatPhase.detail,
      ].join("; ");
      sectionCandidates.push({
        at: entryMs,
        why: `aligned voice-bearing donor section ${donorSectionId} (${donorSection.startMs}–${donorSection.endMs}ms, ${intervals.length} ${vocalTiming.kind === "activity"
          ? "coarse activity intervals"
          : vocalTiming.kind === "pitch-continuity" ? "pitch-continuity runs" : "combined activity intervals and pitch-continuity runs"}) with bed section ${bedSection.id ?? bedSection.startMs} (${bedSection.startMs}–${bedSection.endMs}ms); whole vocal material is retained; relative score ${ranking.score.toFixed(3)} (${ranking.details.join(", ")}); ${comparisonSummary}; transient alignment only breaks near-ties`,
        musicalScore: ranking.score,
        minimumFeatureConfidence: ranking.minimumFeatureConfidence,
        similarities: ranking.similarities,
        transientScore,
        donorSectionId,
        bedSectionId: bedSection.id ?? `${bed.sourceAssetId ?? "bed"}:${bedSection.startMs}`,
        bedSourceSha256: bedSection.passageFingerprint.sourceChecksumSha256 ?? null,
        bedStartMs: bedSection.startMs,
        bedEndMs: bedSection.endMs,
      });
    }

    const scoreSorted = sectionCandidates.sort((left, right) =>
      right.musicalScore - left.musicalScore || left.at - right.at,
    );
    const highestMusicalScore = scoreSorted[0]?.musicalScore;
    const best = highestMusicalScore === undefined
      ? undefined
      : scoreSorted
        .filter((candidate) => highestMusicalScore - candidate.musicalScore <= PASSAGE_RANK_TIE_EPSILON)
        .sort((left, right) => right.transientScore - left.transientScore || left.at - right.at)[0];
    if (best) candidates.push(best);
    const rankedCandidates = best
      ? [best, ...scoreSorted.filter((candidate) => candidate !== best)]
      : scoreSorted;
    evaluations.push({
      donorSectionId,
      vocalSourceSha256: donorFingerprint.sourceChecksumSha256 ?? null,
      donorStartMs: donorSection.startMs,
      donorEndMs: donorSection.endMs,
      voicedPhraseCount: intervals.length,
      vocalIntervalKind: vocalTiming.kind,
      status: best ? "ranked" : "no-candidate",
      selected: false,
      bestBedSectionId: best?.bedSectionId ?? null,
      bedStartMs: best?.bedStartMs ?? null,
      bedEndMs: best?.bedEndMs ?? null,
      plannedEntryMs: best?.at ?? null,
      relativeScore: best?.musicalScore ?? null,
      minimumFeatureConfidence: best?.minimumFeatureConfidence ?? null,
      rankedBedCandidates: rankedCandidates.map((candidate, index) => ({
        rank: index + 1,
        bedSourceSha256: candidate.bedSourceSha256,
        bedSectionId: candidate.bedSectionId,
        bedStartMs: candidate.bedStartMs,
        bedEndMs: candidate.bedEndMs,
        plannedEntryMs: candidate.at,
        relativeScore: candidate.musicalScore,
        minimumFeatureConfidence: candidate.minimumFeatureConfidence,
        transientTiebreakScore: candidate.transientScore,
        similarities: candidate.similarities,
        selected: candidate === best,
      })),
      reason: best
        ? `${passagePairCount} bed passage pairs evaluated; best candidate scored ${best.musicalScore.toFixed(3)}`
        : passagePairCount === 0
          ? "no current checksum-bound bed passage fingerprints are available"
        : sectionUnplaceableEntryCount > 0 && sectionContentLossCount === 0
          ? "matching bed sections occur too early to place the complete donor vocal body"
          : sectionContentLossCount > 0 && sectionPhraseLengthMismatchCount === 0 && sectionMissingCoreEvidenceCount === 0
            ? "all structurally ranked entries would reduce vocal coverage compared with the safe fallback"
            : sectionPhraseLengthMismatchCount > 0 && sectionMissingCoreEvidenceCount === 0
              ? "no whole-bar passage pair could be compared across measured bed passages"
              : "no bed passage pair had comparable whole-bar durations and all three measured rhythm, harmony, and beat-phase inputs",
    });
  }

  const scoreSorted = candidates.sort((left, right) =>
    right.musicalScore - left.musicalScore || left.at - right.at,
  );
  const highestMusicalScore = scoreSorted[0]?.musicalScore;
  const best = highestMusicalScore === undefined
    ? undefined
    : scoreSorted
      .filter((candidate) => highestMusicalScore - candidate.musicalScore <= PASSAGE_RANK_TIE_EPSILON)
      .sort((left, right) => right.transientScore - left.transientScore || left.at - right.at)[0];
  const selectedEvaluation = best
    ? evaluations.find((evaluation) => evaluation.donorSectionId === best.donorSectionId)
    : undefined;
  if (selectedEvaluation) selectedEvaluation.selected = true;

  const search: MashupPassageSearch = {
    evaluatedDonorPassageCount: donorPassages.length,
    rankableDonorPassageCount: evaluations.filter((evaluation) => evaluation.status === "ranked").length,
    evaluations,
    selectedDonorSectionId: best?.donorSectionId ?? null,
    selectedBedSectionId: best?.bedSectionId ?? null,
    rollingClock: { donor: donorClockStatus, bed: bedClockStatus, comparedWindows },
  };
  const reason = !vocalIntervals.length
    ? "no confidence-qualified vocal activity or pitch runs are available for passage evaluation"
    : !donorPassages.length
      ? "no source section contains a confidence-qualified vocal activity or pitch run"
      : best
        ? `${search.rankableDonorPassageCount} of ${search.evaluatedDonorPassageCount} voice-bearing donor sections had a candidate; the best relative score was ${best.musicalScore.toFixed(3)}`
        : evaluations.some((evaluation) => evaluation.reason.includes("no current checksum-bound bed"))
          ? "no checksum-current bed passage fingerprints are available"
          : unplaceableEntryCount > 0 && contentLossCount === 0
            ? "matching bed sections occur too early to place the complete donor vocal body"
          : contentLossCount > 0 && phraseLengthMismatchCount === 0 && missingCoreEvidenceCount === 0
            ? "all ranked passage entries would reduce vocal coverage compared with the safe fallback"
            : phraseLengthMismatchCount > 0 && missingCoreEvidenceCount === 0
              ? "no voice-bearing donor passage had a whole-bar bed window with measured evidence"
              : "no voice-bearing donor passage pair had comparable whole-bar durations plus measured rhythm, harmony, and beat-phase evidence";
  return {
    match: best
      ? {
        at: best.at, why: best.why, score: best.musicalScore,
        donorSectionId: best.donorSectionId, bedSectionId: best.bedSectionId,
        vocalHarmonyUnmeasured: best.similarities.vocalChordFitUnmeasured,
      }
      : null,
    reason,
    search,
  };
}

// ------------------------------------------------------------------
// Full-track arrangement — compare the donor and bed across the whole vocal
// body. When both sources have trusted beat grids, map donor beats onto bed
// beats before ranking one coherent global offset; then check harmonic,
// transient and section context. Without paired grids, keep the measured
// first-activity fallback. No semantic verse/chorus/lyric claims are made.
//
// Voiced material is merged into units separated by at least
// ARRANGEMENT_UNIT_MERGE_GAP_MS of silence. Unit ORDER IS ALWAYS PRESERVED,
// units are never reordered, duplicated or cropped, and the renderer
// receives ordinary segments — the save/reopen/edit/restore/export paths are
// unchanged. A move is rejected when paired donor/bed beat phase gets worse.
// ------------------------------------------------------------------

const ARRANGEMENT_MAX_UNITS = 120;
const ARRANGEMENT_UNIT_MERGE_GAP_MS = 750;
const ARRANGEMENT_MIN_UNIT_MS = 150;
const ARRANGEMENT_MAX_SLOTS = 600;
/** One percentage point is the maximum phase-fit regression or minimum gain used in the trade-off. */
const PAIRED_BEAT_PHASE_SCORE_MARGIN = 0.01;

type ArrangementUnit = {
  fromMs: number;
  toMs: number;
  /** Bounded unit-relative onset points used only for transient fitting. */
  onsetOffsetsMs: number[];
};

export function mergedArrangementUnits(
  vocals: MashupSourceProfile,
  body: { fromMs: number; toMs: number },
): ArrangementUnit[] {
  const timing = vocalTimingIntervals(vocals, body);
  const ordered = [...timing.intervals]
    .map((interval) => ({
      startMs: Math.max(body.fromMs, interval.startMs),
      endMs: Math.min(body.toMs, interval.endMs),
    }))
    .filter((interval) => interval.endMs > interval.startMs)
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  if (ordered.length === 0) return [];
  const merged: Array<{ fromMs: number; toMs: number; onsetOffsetsMs: number[] }> = [];
  for (const interval of ordered) {
    const last = merged[merged.length - 1];
    if (last && interval.startMs - last.toMs <= ARRANGEMENT_UNIT_MERGE_GAP_MS) {
      last.toMs = Math.max(last.toMs, interval.endMs);
    } else {
      merged.push({ fromMs: interval.startMs, toMs: interval.endMs, onsetOffsetsMs: [] });
    }
  }
  for (const interval of ordered) {
    // Linear scan is fine: the unit list is already merged and ordered.
    const unit = merged.find((candidate) => interval.startMs >= candidate.fromMs && interval.startMs < candidate.toMs);
    if (!unit) continue;
    const relative = Math.round(interval.startMs - unit.fromMs);
    if (!unit.onsetOffsetsMs.includes(relative) && unit.onsetOffsetsMs.length < 8) {
      unit.onsetOffsetsMs.push(relative);
    }
  }
  // Bound the scoring matrix by repeatedly merging the smallest-gap neighbours.
  while (merged.length > ARRANGEMENT_MAX_UNITS) {
    let minGap = Number.POSITIVE_INFINITY;
    let mergeAt = -1;
    for (let index = 0; index < merged.length - 1; index += 1) {
      const gap = merged[index + 1]!.fromMs - merged[index]!.toMs;
      if (gap < minGap) { minGap = gap; mergeAt = index; }
    }
    if (mergeAt < 0) break;
    merged[mergeAt]!.toMs = merged[mergeAt + 1]!.toMs;
    merged[mergeAt]!.onsetOffsetsMs = [0];
    merged.splice(mergeAt + 1, 1);
  }
  return merged
    .map((unit) => ({ ...unit, onsetOffsetsMs: unit.onsetOffsetsMs.length ? unit.onsetOffsetsMs : [0] }))
    .filter((unit) => unit.toMs - unit.fromMs >= ARRANGEMENT_MIN_UNIT_MS);
}

type ArrangementBedContext = {
  harmonyEvents: HarmonyEvent[];
  drumEvents: MashupTransientEvent[];
  bassEvents: MashupTransientEvent[];
  sections: MashupSection[];
  durationMs: number;
  barMs: number;
  stretchRatio: number;
  pitchShiftSemitones: number;
  vocalPitchFrames: readonly VocalPitchFrame[];
};

type ArrangementFeatureScore = {
  score: number;
  vocalChordFit: number | null;
  vocalChordFitUnmeasured: boolean;
  chordFrames: number;
  drumBassOnsetFit: number | null;
  bedSectionRole: MashupArrangementPlacement["bedSectionRole"];
  evidence: string[];
};

export function bedSectionRoleAt(
  sections: MashupSection[],
  timeMs: number,
): MashupArrangementPlacement["bedSectionRole"] {
  const section = sections.find((candidate) =>
    Number.isSafeInteger(candidate.startMs) && Number.isSafeInteger(candidate.endMs)
    && timeMs >= candidate.startMs && timeMs < candidate.endMs);
  if (!section) return "unlabeled";
  const label = section.label.toLowerCase();
  // A signal-level breakdown candidate is not a confirmed arrangement role.
  // Keep it available as a passage boundary/fingerprint without letting the
  // semantic-role score treat it as a known breakdown.
  if (label === "breakdown-candidate") return "unlabeled";
  if (/intro/.test(label)) return "intro";
  if (/outro|fade/.test(label)) return "outro";
  if (/breakdown|break|instrumental|solo/.test(label)) return "breakdown";
  if (/verse|chorus|pre-?chorus|post-?chorus|refrain|hook|bridge/.test(label)) return "climax";
  return "unlabeled";
}

const ARRANGEMENT_ROLE_SCORE: Record<MashupArrangementPlacement["bedSectionRole"], number> = {
  intro: 0.35,
  unlabeled: 0.62,
  breakdown: 0.55,
  climax: 0.85,
  body: 0.75,
  outro: 0.4,
};

function arrangementSlotEvidence(bed: MashupSourceProfile): { slots: number[]; gridTrusted: boolean } {
  const grid = trustedProfileBeatGrid(bed);
  if (grid && grid.length >= 8) {
    let slots = grid.filter((beat) => Number.isFinite(beat) && beat >= 0 && beat <= bed.durationMs);
    if (slots.length > ARRANGEMENT_MAX_SLOTS) slots = evenlySpaced(slots, ARRANGEMENT_MAX_SLOTS);
    if (slots.length >= 3) return { slots, gridTrusted: true };
  }
  const boundaries = [...new Set(
    bed.sections.flatMap((section) => [section.startMs, section.endMs]),
  )]
    .filter((timeMs) => Number.isSafeInteger(timeMs) && timeMs >= 0 && timeMs <= bed.durationMs)
    .sort((left, right) => left - right);
  if (boundaries.length >= 3 && boundaries.length <= ARRANGEMENT_MAX_SLOTS) {
    return { slots: boundaries, gridTrusted: false };
  }
  const ticks: number[] = [];
  for (let timeMs = 0; timeMs <= bed.durationMs; timeMs += 2_000) ticks.push(timeMs);
  if (ticks[ticks.length - 1] !== bed.durationMs) ticks.push(bed.durationMs);
  return { slots: ticks, gridTrusted: false };
}

type PairedBeatPhaseFit = {
  score: number;
  matchedBeats: number;
  comparedBeats: number;
  meanErrorMs: number;
  toleranceMs: number;
};

const LOCAL_TEMPO_WARP_MAX_RATE_DEVIATION = 0.015;
const LOCAL_TEMPO_WARP_ANCHOR_EVERY_BEATS = 4;
const LOCAL_TEMPO_WARP_SMOOTHING_RADIUS_BEATS = 4;

/**
 * Compares both songs' measured beat grids after the planned tempo transform.
 * Each donor beat is compared with its corresponding bed beat, rather than any
 * nearby beat. This prevents a one-beat cycle slip from looking like a perfect
 * phase match. The tolerance is phase evidence, not mix-quality evidence.
 */
function scorePairedBeatPhase(
  donorBeatGridMs: readonly number[],
  bedBeatGridMs: readonly number[],
  donorStartMs: number,
  donorEndMs: number,
  bedStartMs: number,
  stretchRatio: number,
): PairedBeatPhaseFit | null {
  if (donorBeatGridMs.length < 8 || bedBeatGridMs.length < 8
    || !Number.isFinite(stretchRatio) || stretchRatio <= 0) return null;
  const pairs = correspondingBeatPairs(
    donorBeatGridMs, bedBeatGridMs, donorStartMs, donorEndMs, bedStartMs, stretchRatio,
  );
  if (!pairs || pairs.length < 8) return null;

  let score = 0;
  let matchedBeats = 0;
  let errorTotal = 0;
  let comparedBeats = 0;
  for (const pair of pairs) {
    const predictedBedBeatMs = bedStartMs + (pair.donorMs - donorStartMs) * stretchRatio;
    const errorMs = Math.abs(pair.bedMs - predictedBedBeatMs);
    comparedBeats += 1;
    errorTotal += errorMs;
    if (errorMs <= GROOVE_MATCH_TOLERANCE_MS) {
      matchedBeats += 1;
      score += 1 - errorMs / GROOVE_MATCH_TOLERANCE_MS;
    }
  }
  if (comparedBeats < 8) return null;
  return {
    score: score / comparedBeats,
    matchedBeats,
    comparedBeats,
    meanErrorMs: errorTotal / comparedBeats,
    toleranceMs: GROOVE_MATCH_TOLERANCE_MS,
  };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length >>> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function correspondingBeatPairs(
  donorGrid: readonly number[],
  bedGrid: readonly number[],
  donorStartMs: number,
  donorEndMs: number,
  bedStartMs: number,
  stretchRatio: number,
  requireComplete = false,
): Array<{ donorMs: number; bedMs: number }> | null {
  const donorBeats = donorGrid.filter((beat) => beat >= donorStartMs && beat <= donorEndMs);
  if (donorBeats.length < 8 || bedGrid.length < 8) return null;
  const donorIntervals = donorBeats.slice(1).map((beat, index) => beat - donorBeats[index]!);
  const bedIntervals = bedGrid.slice(1).map((beat, index) => beat - bedGrid[index]!);
  const donorPeriodMs = median(donorIntervals);
  const bedPeriodMs = median(bedIntervals);
  if (!(donorPeriodMs > 0) || !(bedPeriodMs > 0)) return null;
  const intervalsAreConsistent = (intervals: readonly number[], typicalMs: number) =>
    intervals.every((interval) => interval >= typicalMs * 0.55 && interval <= typicalMs * 1.75);
  // A missing/doubled detection causes an ordinal cycle slip. Do not fabricate
  // correspondence across it; the caller can keep the unwarped arrangement.
  if (!intervalsAreConsistent(donorIntervals, donorPeriodMs)
    || !intervalsAreConsistent(bedIntervals, bedPeriodMs)) return null;
  const scaledPeriodRatio = donorPeriodMs * stretchRatio / bedPeriodMs;
  const beatStride = [0.5, 1, 2].sort((left, right) =>
    Math.abs(left - scaledPeriodRatio) - Math.abs(right - scaledPeriodRatio))[0]!;
  if (Math.abs(beatStride - scaledPeriodRatio) > 0.08) return null;
  const firstExpectedBedBeatMs = bedStartMs + (donorBeats[0]! - donorStartMs) * stretchRatio;
  const bedStartIndex = nearestGridIndex(bedGrid, firstExpectedBedBeatMs);
  const pairs: Array<{ donorMs: number; bedMs: number }> = [];
  for (const [index, donorMs] of donorBeats.entries()) {
    // With a double-time donor grid, two distinct donor pulses must not
    // both target the same measured bed beat. Score the common measured
    // pulse only, preserving the donor subdivision and its natural swing.
    // Do not synthesize unmeasured midpoint events on the backing.
    if (beatStride === 0.5 && index % 2 !== 0) continue;
    const bedMs = bedGrid[bedStartIndex + index * beatStride];
    if (bedMs !== undefined) pairs.push({ donorMs, bedMs });
    else if (requireComplete) return null;
  }
  return pairs.length >= 8 ? pairs : null;
}

function outputTimeForSourceTime(
  sourceMs: number,
  points: readonly { sourceMs: number; outputMs: number }[],
): number {
  let low = 0;
  let high = points.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >>> 1;
    if (points[middle]!.sourceMs <= sourceMs) low = middle;
    else high = middle;
  }
  const left = points[low]!;
  const right = points[Math.min(points.length - 1, low + 1)]!;
  const span = right.sourceMs - left.sourceMs;
  const fraction = span > 0 ? (sourceMs - left.sourceMs) / span : 0;
  return left.outputMs + fraction * (right.outputMs - left.outputMs);
}

function scorePairedBeatPhaseWithMap(
  donorBeatGridMs: readonly number[],
  bedBeatGridMs: readonly number[],
  donorStartMs: number,
  donorEndMs: number,
  bedStartMs: number,
  stretchRatio: number,
  points: readonly { sourceMs: number; outputMs: number }[],
): PairedBeatPhaseFit | null {
  if (donorBeatGridMs.length < 8 || bedBeatGridMs.length < 8 || points.length < 2 || stretchRatio <= 0) return null;
  const pairs = correspondingBeatPairs(donorBeatGridMs, bedBeatGridMs, donorStartMs, donorEndMs, bedStartMs, stretchRatio);
  if (!pairs || pairs.length < 8) return null;
  let matchedBeats = 0;
  let errorTotal = 0;
  let comparedBeats = 0;
  for (const pair of pairs) {
    const relativeSourceMs = pair.donorMs - donorStartMs;
    if (relativeSourceMs < points[0]!.sourceMs || relativeSourceMs > points.at(-1)!.sourceMs) continue;
    const mappedBedMs = bedStartMs + outputTimeForSourceTime(relativeSourceMs, points);
    const errorMs = Math.abs(pair.bedMs - mappedBedMs);
    comparedBeats += 1;
    errorTotal += errorMs;
    if (errorMs <= GROOVE_MATCH_TOLERANCE_MS) matchedBeats += 1;
  }
  return comparedBeats < 8 ? null : {
    score: matchedBeats / comparedBeats,
    matchedBeats,
    comparedBeats,
    meanErrorMs: errorTotal / comparedBeats,
    toleranceMs: GROOVE_MATCH_TOLERANCE_MS,
  };
}

/**
 * Correct only slow, measured phase drift between the two trusted source beat grids.
 * The continuous vocal body remains one performance; rate changes are bounded
 * to ±1.5% around the verified global BPM transform and smoothed over beats.
 */
function localTempoWarpForPair(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  body: { fromMs: number; toMs: number },
  bedStartMs: number,
  stretchRatio: number,
  rateBound = LOCAL_TEMPO_WARP_MAX_RATE_DEVIATION,
): NonNullable<MashupSegment["localTempoMap"]> | null {
  const donorGrid = trustedProfileBeatGrid(vocals);
  const bedGrid = trustedProfileBeatGrid(bed);
  if (!donorGrid || !bedGrid || body.toMs <= body.fromMs || stretchRatio <= 0) return null;
  const beatPairs = correspondingBeatPairs(donorGrid, bedGrid, body.fromMs, body.toMs, bedStartMs, stretchRatio);
  if (!beatPairs || beatPairs.length < 24) return null;

  const rawPhaseErrors = beatPairs.map((pair) =>
    pair.bedMs - (bedStartMs + (pair.donorMs - body.fromMs) * stretchRatio));
  const smoothedPhaseErrors = rawPhaseErrors.map((_error, index) => median(
    rawPhaseErrors.slice(
      Math.max(0, index - LOCAL_TEMPO_WARP_SMOOTHING_RADIUS_BEATS),
      Math.min(rawPhaseErrors.length, index + LOCAL_TEMPO_WARP_SMOOTHING_RADIUS_BEATS + 1),
    ),
  ));
  const initialPhase = smoothedPhaseErrors[0] ?? 0;
  const anchorIndexes = new Set<number>([0, beatPairs.length - 1]);
  for (let index = LOCAL_TEMPO_WARP_ANCHOR_EVERY_BEATS; index < beatPairs.length - 1; index += LOCAL_TEMPO_WARP_ANCHOR_EVERY_BEATS) {
    anchorIndexes.add(index);
  }

  const sourceSpanMs = body.toMs - body.fromMs;
  const beatAnchors = [...anchorIndexes].sort((left, right) => left - right).map((index) => ({
    sourceMs: beatPairs[index]!.donorMs - body.fromMs,
    requestedCorrectionMs: smoothedPhaseErrors[index]! - initialPhase,
  }));
  const anchors = [
    { sourceMs: 0, requestedCorrectionMs: 0 },
    ...beatAnchors.filter((anchor) => anchor.sourceMs > 0 && anchor.sourceMs < sourceSpanMs),
    { sourceMs: sourceSpanMs, requestedCorrectionMs: smoothedPhaseErrors.at(-1)! - initialPhase },
  ];
  const points: Array<{ sourceMs: number; outputMs: number }> = [{ sourceMs: 0, outputMs: 0 }];
  let previousCorrection = 0;
  for (const anchor of anchors.slice(1)) {
    const previous = points.at(-1)!;
    const sourceDelta = anchor.sourceMs - previous.sourceMs;
    if (sourceDelta <= 0) continue;
    const correctionLimit = sourceDelta * stretchRatio * rateBound;
    const correctionDelta = Math.max(-correctionLimit, Math.min(
      correctionLimit,
      anchor.requestedCorrectionMs - previousCorrection,
    ));
    const correction = previousCorrection + correctionDelta;
    const outputMs = anchor.sourceMs * stretchRatio + correction;
    if (outputMs <= previous.outputMs) return null;
    points.push({ sourceMs: anchor.sourceMs, outputMs });
    previousCorrection = correction;
  }
  if (points.length < 3 || points.at(-1)!.sourceMs !== sourceSpanMs) return null;

  const baselinePoints = [
    { sourceMs: 0, outputMs: 0 },
    { sourceMs: sourceSpanMs, outputMs: sourceSpanMs * stretchRatio },
  ];
  const baselineFit = scorePairedBeatPhaseWithMap(donorGrid, bedGrid, body.fromMs, body.toMs, bedStartMs, stretchRatio, baselinePoints);
  const correctedFit = scorePairedBeatPhaseWithMap(
    donorGrid, bedGrid, body.fromMs, body.toMs, bedStartMs + initialPhase, stretchRatio, points,
  );
  if (!baselineFit || !correctedFit) return null;
  const minimumGain = Math.max(3, Math.ceil(baselineFit.comparedBeats * 0.01));
  if (correctedFit.matchedBeats < baselineFit.matchedBeats + minimumGain
    || correctedFit.meanErrorMs > baselineFit.meanErrorMs - 3) return null;
  return {
    points,
    baselineFit,
    correctedFit,
    maximumRateDeviationPercent: rateBound * 100,
    ...(rateBound > LOCAL_TEMPO_WARP_MAX_RATE_DEVIATION ? {rateMode:"measured-full-track" as const} : {}),
    entryShiftMs: initialPhase,
  };
}

function hasMeasuredDrumGrid(profile: MashupSourceProfile): boolean {
  const ev=profile.evidence?.features.beatGrid;
  return ev?.status==="measured" && ev.provenance.subject==="separated-stem"
    && ev.provenance.stemType==="drums" && !!ev.provenance.stemChecksumSha256
    && ev.provenance.sourceChecksumSha256===profile.sourceChecksumSha256;
}

/** Allow a wider but still bounded correction only when both source beat grids
 * were measured against the actual individual drums, and the ordinary map
 * still leaves substantial drift. Require a distinct improvement in coverage
 * and error. Never use this mode to fabricate beats or change the lead clock. */
function fullTrackTempoWarp(vocals:MashupSourceProfile,bed:MashupSourceProfile,
  body:{fromMs:number;toMs:number},at:number,ratio:number):LocalTempoMap|null {
  const ordinary=localTempoWarpForPair(vocals,bed,body,at,ratio);
  if (!ordinary || ordinary.correctedFit.meanErrorMs<75 || !hasMeasuredDrumGrid(vocals) || !hasMeasuredDrumGrid(bed)) return ordinary;
  const candidate=localTempoWarpForPair(vocals,bed,body,at,ratio,FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT/100);
  if (!candidate || candidate.correctedFit.comparedBeats!==ordinary.correctedFit.comparedBeats
    || candidate.correctedFit.meanErrorMs>ordinary.correctedFit.meanErrorMs*0.75
    || candidate.correctedFit.matchedBeats<ordinary.correctedFit.matchedBeats+Math.ceil(ordinary.correctedFit.comparedBeats*0.1)) return ordinary;
  return candidate;
}

/**
 * A nominal autocorrelation BPM can be slightly biased across a performance.
 * Recenter only a complete, already verified measured map using long-span
 * observed pulse slopes. Never change the lead or relax the 4% local bound.
 * Compare every candidate against the same source/lead pulse identities.
 */
export function recenterMeasuredFullTrackMap(
  vocals: MashupSourceProfile, bed: MashupSourceProfile,
  body: { fromMs: number; toMs: number }, at: number, nominal: number,
  original: LocalTempoMap,
): { ratio: number; map: LocalTempoMap } | null {
  if (original.rateMode !== "measured-full-track" || !hasMeasuredDrumGrid(vocals)
    || !hasMeasuredDrumGrid(bed) || body.fromMs !== 0 || body.toMs !== vocals.durationMs
    || original.correctedFit.meanErrorMs < 35 || !(nominal > 0)) return null;
  const dg=trustedProfileBeatGrid(vocals), bg=trustedProfileBeatGrid(bed);
  if (!dg || !bg) return null;
  const pairs=correspondingBeatPairs(dg,bg,body.fromMs,body.toMs,at,nominal,true);
  if (!pairs || pairs.length < 96 || pairs.length !== original.correctedFit.comparedBeats
    || pairs.at(-1)!.donorMs-pairs[0]!.donorMs < body.toMs*.9) return null;
  const samePairs=(other:typeof pairs|null) => !!other && other.length===pairs.length &&
    other.every((p,i)=>p.donorMs===pairs[i]!.donorMs && p.bedMs===pairs[i]!.bedMs);
  if (!samePairs(correspondingBeatPairs(dg,bg,body.fromMs,body.toMs,
    at+original.entryShiftMs,nominal,true))) return null;
  // Median cross-endpoint slopes: no single early/late detector spike defines
  // the center. Agreement across two different endpoint widths is required.
  const longSlope=(n:number)=>median(pairs.slice(0,n).flatMap(a=>pairs.slice(-n).map(z=>
    (z.bedMs-a.bedMs)/(z.donorMs-a.donorMs))));
  const center=longSlope(8), wider=longSlope(16);
  const relative=Math.abs(center/nominal-1);
  if (!Number.isFinite(center) || Math.abs(center/wider-1)>.003 || relative<.002 || relative>.015) return null;
  const activity=qualifiedVocalActivityIntervals(vocals).filter(p=>p.confidence>=.7);
  const active=pairs.map(p=>activity.some(a=>p.donorMs>=a.startMs&&p.donorMs<=a.endMs));
  if (active.filter(Boolean).length < 48) return null;
  const errors=(map:LocalTempoMap)=>pairs.map(p=>Math.abs(
    at+map.entryShiftMs+outputTimeForSourceTime(p.donorMs,map.points)-p.bedMs));
  const stats=(e:number[])=>({mean:e.reduce((sum,x)=>sum+x,0)/e.length,
    miss:e.filter(x=>x>GROOVE_MATCH_TOLERANCE_MS).length});
  const jerk=(map:LocalTempoMap)=>{
    const rates=map.points.slice(1).map((p,i)=>(p.outputMs-map.points[i]!.outputMs)/(p.sourceMs-map.points[i]!.sourceMs));
    return Math.max(...rates.slice(1).map((r,i)=>Math.abs(r/rates[i]!-1)));
  };
  const oldErrors=errors(original), old=stats(oldErrors), oldVoice=stats(oldErrors.filter((_,i)=>active[i]));
  const tail=Math.floor(pairs.length/8), oldTail=stats(oldErrors.slice(-tail));
  let best:{ratio:number;map:LocalTempoMap}|null=null;
  // A partial move toward the independently measured center may protect a
  // well-established early groove better than the entire correction.
  for(const fraction of [1,.75,.5]){
    const ratio=nominal+(center-nominal)*fraction;
    if (!samePairs(correspondingBeatPairs(dg,bg,body.fromMs,body.toMs,at,ratio,true))) continue;
    const map=localTempoWarpForPair(vocals,bed,body,at,ratio,FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT/100);
    if (!map || map.correctedFit.comparedBeats!==pairs.length
      || !samePairs(correspondingBeatPairs(dg,bg,body.fromMs,body.toMs,at+map.entryShiftMs,ratio,true))
      || Math.abs(map.entryShiftMs-original.entryShiftMs)>80 || jerk(map)>jerk(original)+1e-6) continue;
    const e=errors(map), next=stats(e), voice=stats(e.filter((_,i)=>active[i]));
    if(next.mean>old.mean*.85 || old.miss-next.miss<Math.ceil(pairs.length*.03)
      || voice.mean>oldVoice.mean*.9 || oldVoice.miss-voice.miss<Math.ceil(active.filter(Boolean).length*.02)
      || stats(e.slice(-tail)).mean>oldTail.mean*.8) continue;
    // Avoid improving an average at the cost of a previously stable verse.
    let protectedQuarters=true;
    for(let q=0;q<4;q++){
      const from=Math.floor(pairs.length*q/4),to=Math.floor(pairs.length*(q+1)/4);
      const a=stats(oldErrors.slice(from,to)),b=stats(e.slice(from,to));
      if(b.mean>a.mean+8 || b.miss>a.miss+2) protectedQuarters=false;
    }
    if(!protectedQuarters) continue;
    const start=Math.round(at+map.entryShiftMs),span=Math.round(map.points.at(-1)!.outputMs);
    if(start<0 || start+span>bed.durationMs || start+2*span<=bed.durationMs) continue;
    if(!best || next.mean<stats(errors(best.map)).mean) best={ratio,map};
  }
  return best;
}

function nearestGridIndex(grid: readonly number[], timeMs: number): number {
  let low = 0;
  let high = grid.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (grid[middle]! < timeMs) low = middle + 1;
    else high = middle;
  }
  const before = Math.max(0, low - 1);
  const after = Math.min(grid.length - 1, low);
  return Math.abs(grid[before]! - timeMs) <= Math.abs(grid[after]! - timeMs) ? before : after;
}

function arrangementFeatureScore(
  unit: ArrangementUnit,
  bedStartMs: number,
  context: ArrangementBedContext,
): ArrangementFeatureScore {
  const unitSpanStretchedMs = (unit.toMs - unit.fromMs) * context.stretchRatio;
  const bedEndMs = Math.min(context.durationMs, bedStartMs + unitSpanStretchedMs);
  const chord = context.harmonyEvents.length > 0
    ? scoreVocalChordToneFit({
      vocalFrames: context.vocalPitchFrames,
      bedChords: context.harmonyEvents,
      donorStartMs: unit.fromMs,
      donorEndMs: unit.toMs,
      bedStartMs,
      bedEndMs,
      stretchRatio: context.stretchRatio,
      pitchShiftSemitones: context.pitchShiftSemitones,
    })
    : null;
  const transient = context.drumEvents.length > 0 || context.bassEvents.length > 0
    ? scoreEntryAgainstTransients(
      bedStartMs,
      unit.onsetOffsetsMs,
      context.stretchRatio,
      context.drumEvents,
      context.bassEvents,
    ).score
    : null;
  const bedSectionRole = bedSectionRoleAt(context.sections, bedStartMs);
  const roleScore = ARRANGEMENT_ROLE_SCORE[bedSectionRole];

  const channels: Array<{ score: number; weight: number; label: string }> = [];
  if (chord) {
    channels.push({
      score: chord.similarity,
      weight: 0.5,
      label: `vocal-to-bed chord-tone agreement ${(chord.similarity * 100).toFixed(0)}% across ${chord.stableNoteCount ? `${chord.stableNoteCount} stable estimated notes, duration-weighted` : `${chord.matchedFrames} voiced frames`}`,
    });
  }
  // An attack coinciding with a kick or bass transient does not establish
  // that a vocal phrase is in time. Sparse transients can make an otherwise
  // poor global placement look better, so retain the measurement for review
  // but never let it move or rank the complete vocal body.
  channels.push({ score: roleScore, weight: 0.15, label: `bed section role hypothesis (${bedSectionRole}) — not a semantic label` });
  const totalWeight = channels.reduce((total, channel) => total + channel.weight, 0);
  const score = channels.reduce((total, channel) => total + channel.score * channel.weight, 0) / totalWeight;
  const scoreEvidence = channels.map((channel) => channel.label);
  if (transient !== null) {
    scoreEvidence.push(
      `diagnostic only: drum/bass onset overlap ${(Math.max(0, Math.min(1, transient)) * 100).toFixed(0)}% over ${unit.onsetOffsetsMs.length} voiced onset(s); not used to score placement`,
    );
  }
  return {
    score,
    vocalChordFit: chord?.similarity ?? null,
    vocalChordFitUnmeasured: context.harmonyEvents.length > 0 && chord === null,
    chordFrames: chord?.matchedFrames ?? 0,
    drumBassOnsetFit: transient === null ? null : Math.max(0, Math.min(1, transient)),
    bedSectionRole,
    evidence: scoreEvidence,
  };
}

function sanitizeTransientEvents(events: MashupTransientEvent[] | undefined): MashupTransientEvent[] {
  return (events ?? [])
    .filter((event) => Number.isSafeInteger(event.timestampMs) && event.timestampMs >= 0
      && Number.isFinite(event.confidence) && event.confidence > 0 && event.confidence <= 1
      && Number.isFinite(event.strength) && event.strength >= 0 && event.strength <= 1)
    .sort((left, right) => left.timestampMs - right.timestampMs);
}

function planArrangement(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  body: { fromMs: number; toMs: number },
  overlayEntryMs: number,
  masterBpm: number,
  stretchRatio: number,
  vocalPitchShiftSemitones: number,
): MashupArrangement | null {
  const unitTimings = mergedArrangementUnits(vocals, body);
  if (unitTimings.length === 0) return null;
  const barMs = (60_000 / Math.max(1, masterBpm)) * 4;
  const harmonyEvents = [...(bed.harmonyEvents ?? [])]
    .filter((event) => Number.isSafeInteger(event.startMs) && Number.isSafeInteger(event.endMs)
      && event.endMs > event.startMs && event.startMs >= 0
      && Number.isFinite(event.confidence) && event.confidence >= 0 && event.confidence <= 1)
    .sort((left, right) => left.startMs - right.startMs);
  const vocalPitchFrames = [...(vocals.vocalPitchFrames ?? [])]
    .filter((frame) => Number.isSafeInteger(frame.timestampMs)
      && frame.timestampMs >= 0 && frame.timestampMs <= vocals.durationMs)
    .sort((left, right) => left.timestampMs - right.timestampMs);
  const drumEvents = sanitizeTransientEvents(bed.drumEvents);
  const bassEvents = sanitizeTransientEvents(bed.bassEvents);
  const { slots, gridTrusted } = arrangementSlotEvidence(bed);
  if (slots.length < 3) return null;
  const donorBeatGrid = trustedProfileBeatGrid(vocals);
  const bedBeatGrid = trustedProfileBeatGrid(bed);
  const donorBeatsInBody = donorBeatGrid?.filter((beat) => beat >= body.fromMs && beat <= body.toMs) ?? [];
  const canComparePairedBeatGrids = gridTrusted
    && bedBeatGrid !== null
    && donorBeatGrid !== null
    && donorBeatsInBody.length >= 8;
  const baselineBeatPhaseFit = canComparePairedBeatGrids
    ? scorePairedBeatPhase(donorBeatGrid, bedBeatGrid, body.fromMs, body.toMs, overlayEntryMs, stretchRatio)
    : null;
  const evidence = {
    chordTimeline: harmonyEvents.length >= 4 && vocalPitchFrames.length >= 12,
    drumTransients: drumEvents.length >= 8,
    bassAttacks: bassEvents.length >= 8,
    beatGrid: gridTrusted,
    pairedBeatGrids: baselineBeatPhaseFit !== null,
    sectionRoles: bed.sections.length >= 2,
  };
  // Attacks can describe timbre and event density, but they cannot justify
  // choosing a global vocal entry. Only paired source beat grids or measured
  // vocal-to-bed harmonic evidence can authorize this comparison.
  const informative = evidence.pairedBeatGrids || evidence.chordTimeline;
  if (!informative) return null;

  const context: ArrangementBedContext = {
    harmonyEvents,
    drumEvents,
    bassEvents,
    sections: bed.sections,
    durationMs: bed.durationMs,
    barMs,
    stretchRatio,
    pitchShiftSemitones: vocalPitchShiftSemitones,
    vocalPitchFrames,
  };
  const overlayStartFor = (unit: ArrangementUnit) =>
    Math.round(overlayEntryMs + (unit.fromMs - body.fromMs) * stretchRatio);
  let overlayScore = 0;
  let overlayPlaced = 0;
  for (const unit of unitTimings) {
    const startMs = overlayStartFor(unit);
    const endMs = startMs + Math.round((unit.toMs - unit.fromMs) * stretchRatio);
    if (startMs < 0 || endMs > bed.durationMs + 1) continue;
    overlayScore += arrangementFeatureScore(unit, startMs, context).score;
    overlayPlaced += 1;
  }

  // A beat-aligned answer must not destroy the donor's phrasing. Instead of
  // assigning every voiced interval to a different bed beat, test only global
  // offsets: every interval keeps the same source-relative time after the one
  // evidence-supported tempo stretch. The first measured vocal unit anchors
  // the whole body; later units are never independently snapped or reordered.
  const firstUnit = unitTimings[0]!;
  const bodySpanMs = Math.round((body.toMs - body.fromMs) * stretchRatio);
  const sourceAnchorMs = canComparePairedBeatGrids
    ? donorBeatsInBody[0]!
    : firstUnit.fromMs;
  let coherentEntryMs: number | null = null;
  let coherentScore = Number.NEGATIVE_INFINITY;
  let coherentPlaced = 0;
  let coherentBeatPhaseFit: PairedBeatPhaseFit | null = null;
  let coherentPhaseSafe = false;
  for (const anchorMs of slots) {
    // These are source beat grids, not isolated-drum grids. Aligning them keeps
    // the whole source timelines phase-consistent; do not describe this as a
    // measured drum-to-drum comparison.
    const candidateEntryMs = Math.round(anchorMs - (sourceAnchorMs - body.fromMs) * stretchRatio);
    if (candidateEntryMs < 0 || candidateEntryMs + bodySpanMs > bed.durationMs + 1) continue;
    let candidateScore = 0;
    let candidatePlaced = 0;
    for (const unit of unitTimings) {
      const startMs = Math.round(candidateEntryMs + (unit.fromMs - body.fromMs) * stretchRatio);
      const endMs = startMs + Math.round((unit.toMs - unit.fromMs) * stretchRatio);
      if (startMs < 0 || endMs > bed.durationMs + 1) continue;
      candidateScore += arrangementFeatureScore(unit, startMs, context).score;
      candidatePlaced += 1;
    }
    const candidateBeatPhaseFit = canComparePairedBeatGrids && donorBeatGrid && bedBeatGrid
      ? scorePairedBeatPhase(donorBeatGrid, bedBeatGrid, body.fromMs, body.toMs, candidateEntryMs, stretchRatio)
      : null;
    const candidatePhaseSafe = baselineBeatPhaseFit === null
      || (candidateBeatPhaseFit !== null
        && candidateBeatPhaseFit.score >= baselineBeatPhaseFit.score - PAIRED_BEAT_PHASE_SCORE_MARGIN);
    const phasePreferred = candidateBeatPhaseFit !== null
      && coherentBeatPhaseFit !== null
      && candidateBeatPhaseFit.score > coherentBeatPhaseFit.score + 1e-6;
    const phaseTied = candidateBeatPhaseFit === null
      || coherentBeatPhaseFit === null
      || Math.abs(candidateBeatPhaseFit.score - coherentBeatPhaseFit.score) <= 1e-6;
    const scorePreferred = candidateScore > coherentScore + 1e-9
      || (Math.abs(candidateScore - coherentScore) <= 1e-9
        && Math.abs(candidateEntryMs - overlayEntryMs) < Math.abs((coherentEntryMs ?? Infinity) - overlayEntryMs));
    if (candidatePlaced > coherentPlaced
      || (candidatePlaced === coherentPlaced && (
        (candidatePhaseSafe && !coherentPhaseSafe)
        || (candidatePhaseSafe === coherentPhaseSafe
          && (phasePreferred || (phaseTied && scorePreferred)))
      ))) {
      coherentEntryMs = candidateEntryMs;
      coherentScore = candidateScore;
      coherentPlaced = candidatePlaced;
      coherentBeatPhaseFit = candidateBeatPhaseFit;
      coherentPhaseSafe = candidatePhaseSafe;
    }
  }
  if (coherentPlaced === 0) coherentScore = 0;

  const contextImprovementThreshold = Math.max(0.5, 0.03 * Math.abs(overlayScore));
  const contextImproved = coherentScore - overlayScore > contextImprovementThreshold;
  const pairedPhaseImproved = baselineBeatPhaseFit !== null
    && coherentBeatPhaseFit !== null
    && coherentBeatPhaseFit.score > baselineBeatPhaseFit.score + PAIRED_BEAT_PHASE_SCORE_MARGIN;
  const contextNotMateriallyWorse = coherentScore - overlayScore >= -contextImprovementThreshold;
  const alignmentAccepted = baselineBeatPhaseFit === null
    ? contextImproved
    : coherentBeatPhaseFit !== null && coherentPhaseSafe && (
      contextImproved || (pairedPhaseImproved && contextNotMateriallyWorse)
    );
  const coherentBetter = coherentEntryMs !== null
    && coherentPlaced >= overlayPlaced
    && Math.abs(coherentEntryMs - overlayEntryMs) > 1
    && alignmentAccepted;
  const selected: "coherent-overlay" | "continuous-overlay" =
    coherentBetter ? "coherent-overlay" : "continuous-overlay";
  const selectedEntryMs = coherentBetter ? coherentEntryMs! : overlayEntryMs;
  const selectedPlaced = coherentBetter ? coherentPlaced : overlayPlaced;
  const selectedBeatPhaseFit = coherentBetter ? coherentBeatPhaseFit : baselineBeatPhaseFit;
  const improvementRatio = coherentEntryMs !== null && Number.isFinite(coherentScore)
    ? (coherentScore - overlayScore) / Math.max(1, Math.abs(overlayScore))
    : null;

  const placements: MashupArrangementPlacement[] = [];
  for (const unit of unitTimings) {
    const bedStartMs = Math.round(selectedEntryMs + (unit.fromMs - body.fromMs) * stretchRatio);
    const endMs = bedStartMs + Math.round((unit.toMs - unit.fromMs) * stretchRatio);
    if (bedStartMs < 0 || endMs > bed.durationMs + 1) continue;
    const feature = arrangementFeatureScore(unit, bedStartMs, context);
    placements.push({
      donorFromMs: unit.fromMs,
      donorToMs: unit.toMs,
      bedStartMs,
      unitScore: Number(feature.score.toFixed(4)),
      vocalChordFit: feature.vocalChordFit === null ? null : Number(feature.vocalChordFit.toFixed(4)),
      vocalChordFitUnmeasured: feature.vocalChordFitUnmeasured,
      chordFrames: feature.chordFrames,
      drumBassOnsetFit: feature.drumBassOnsetFit === null ? null : Number(feature.drumBassOnsetFit.toFixed(4)),
      bedSectionRole: feature.bedSectionRole,
      evidence: feature.evidence,
    });
  }

  const rationale: string[] = [];
  const warnings: string[] = [];
  const evidenceSources = [
    evidence.chordTimeline ? "the bed's measured chord timeline" : null,
    evidence.drumTransients ? "measured drum transients (diagnostic only)" : null,
    evidence.bassAttacks ? "measured bass attacks (diagnostic only)" : null,
    evidence.pairedBeatGrids ? "paired donor/bed beat grids" : null,
    evidence.sectionRoles ? "inferred bed section roles (unverified hypotheses)" : null,
  ].filter(Boolean).join(", ");
  if (coherentBetter) {
    rationale.push(
      `${evidence.pairedBeatGrids ? "donor source beat positions are mapped to the bed source beat grid" : "the first activity window is anchored to a measured beat"}; the whole vocal body keeps its source-relative timing at the same ${stretchRatio.toFixed(3)}× tempo ratio (${evidenceSources})`,
    );
    if (coherentBeatPhaseFit && baselineBeatPhaseFit) {
      rationale.push(
        `paired beat-grid fit: ${coherentBeatPhaseFit.matchedBeats}/${coherentBeatPhaseFit.comparedBeats} donor beats land within ${coherentBeatPhaseFit.toleranceMs} ms of bed beats (current entry: ${baselineBeatPhaseFit.matchedBeats}/${baselineBeatPhaseFit.comparedBeats})`,
      );
    }
    rationale.push(
      `coherent placement scored ${coherentScore.toFixed(2)} against the current continuous entry's ${overlayScore.toFixed(2)}; the entire body moved by ${((selectedEntryMs - overlayEntryMs) / 1000).toFixed(1)}s without independently moving or cutting its voice-active windows`,
    );
    warnings.push(
      "The coherent placement preserves the full vocal body's internal gaps as one clip. Activity windows are coarse voice-activity measurements, not lyric timing or verse/chorus labels; the relative score is not a sound-quality guarantee.",
    );
  } else {
    rationale.push(
      `full-track coherent-placement search evaluated ${unitTimings.length} voice-activity window(s) at ${slots.length} possible global anchors; moving the entire vocal body scored ${coherentScore.toFixed(2)} versus ${overlayScore.toFixed(2)} at the current entry, with ${coherentPlaced}/${unitTimings.length} windows fitting as a group`,
    );
    warnings.push(coherentEntryMs === null
      ? "No measured global anchor can fit the complete vocal body in the bed; the current continuous entry is retained."
      : baselineBeatPhaseFit !== null && coherentBeatPhaseFit !== null && !coherentPhaseSafe
        ? "The candidate whole-body move would worsen the paired donor-to-bed beat-grid fit; the current entry is retained. Individual activity windows are never moved separately."
        : "No whole-body move beat the current entry by the required margin; the current continuous vocal placement is retained. Individual activity windows are never moved separately.");
  }
  if (!evidence.pairedBeatGrids) {
    warnings.push("A paired donor-and-bed beat-grid check was unavailable; this plan cannot verify both tracks' beat phase.");
  }
  if (drumEvents.length > 0 || bassEvents.length > 0) {
    warnings.push("Coincident drum/bass attacks are shown as diagnostics only. They do not score vocal placement because attack overlap alone cannot verify phrase timing.");
  }
  const unitsSkipped = unitTimings.length - selectedPlaced;
  if (unitsSkipped > 0) {
    warnings.push(`${unitsSkipped} voiced unit(s) did not fit before the end of the bed and are not placed; the bed simply ends first.`);
  }

  return {
    engine: MASHUP_PLANNER_ENGINE,
    mode: selected,
    selected,
    coherentEntryMs: selectedEntryMs,
    coherentScore: Number((coherentEntryMs === null ? 0 : coherentScore).toFixed(4)),
    overlayScore: Number(overlayScore.toFixed(4)),
    pairedBeatPhaseFit: selectedBeatPhaseFit,
    baselineBeatPhaseFit,
    improvementRatio: improvementRatio === null ? null : Number(improvementRatio.toFixed(4)),
    unitsTotal: unitTimings.length,
    unitsPlaced: placements.length,
    unitsSkipped,
    coherentUnitsPlaced: coherentPlaced,
    continuousUnitsPlaced: overlayPlaced,
    evidence: {
      chordTimeline: evidence.chordTimeline,
      drumTransients: evidence.drumTransients,
      bassAttacks: evidence.bassAttacks,
      beatGrid: gridTrusted,
      pairedBeatGrids: evidence.pairedBeatGrids,
      sectionRoles: evidence.sectionRoles,
    },
    rationale,
    warnings,
    placements,
  };
}

/**
 * Pick the donor material for a reprise over the late bed, grounded in
 * evidence instead of blindly replaying the opening. Order of preference:
 * 1. a repeated-passage section label persisted by the current analysis
 *    (pattern/rhythm/vocal-pattern recurrence); the LATEST occurrence is
 *    reprised and the measured recurrence agreement is disclosed;
 * 2. the donor's final measured sustained vocal passage (activity or
 *    pitch-continuity), labelled a closing echo rather than a recurrence.
 * Returns null when no grounding exists; the caller then leaves the bed
 * instrumental instead of faking a reprise.
 */
function chooseGroundedReprise(
  vocals: MashupSourceProfile,
  body: { fromMs: number; toMs: number },
): { fromMs: number; toMs: number; rationale: string; evidence: string; warning: string | null } | null {
  const repeatGroups = new Map<string, MashupSection[]>();
  for (const section of vocals.sections) {
    const match = /^(pattern|rhythm|vocal-pattern)-repeat-([a-z]+)$/.exec(section.label.toLowerCase());
    if (!match) continue;
    if (!Number.isSafeInteger(section.startMs) || !Number.isSafeInteger(section.endMs)
      || section.endMs <= section.startMs) continue;
    const key = `${match[1]}:${match[2]}`;
    const list = repeatGroups.get(key) ?? [];
    list.push(section);
    repeatGroups.set(key, list);
  }
  const repriseGroups = [...repeatGroups.values()]
    .map((group) => [...group].sort((left, right) => left.startMs - right.startMs))
    .filter((group) => group.length >= 2);
  let recurrenceCandidate: { section: MashupSection; durationSimilarity: number; occurrences: number; label: string } | null = null;
  for (const group of repriseGroups) {
    const last = group[group.length - 1]!;
    const previous = group[group.length - 2]!;
    const lastSpan = last.endMs - last.startMs;
    const previousSpan = Math.max(1, previous.endMs - previous.startMs);
    const durationSimilarity = Math.min(lastSpan, previousSpan) / Math.max(lastSpan, previousSpan);
    if (durationSimilarity < 0.5) continue;
    if (recurrenceCandidate && recurrenceCandidate.durationSimilarity >= durationSimilarity
      && (recurrenceCandidate.section.endMs - recurrenceCandidate.section.startMs) >= lastSpan) continue;
    recurrenceCandidate = { section: last, durationSimilarity, occurrences: group.length, label: last.label };
  }
  if (recurrenceCandidate) {
    const span = recurrenceCandidate.section;
    return {
      fromMs: span.startMs,
      toMs: span.endMs,
      rationale: `reprise of the donor's measured repeated passage “${recurrenceCandidate.label}” (${(span.startMs / 1000).toFixed(1)}s–${(span.endMs / 1000).toFixed(1)}s)`,
      evidence: `the donor's own recurrence label “${recurrenceCandidate.label}” across ${recurrenceCandidate.occurrences} occurrence(s), with ${(recurrenceCandidate.durationSimilarity * 100).toFixed(0)}% duration agreement — a structural recurrence hypothesis, not a semantic chorus claim`,
      warning: null,
    };
  }
  const activity = qualifiedVocalActivityIntervals(vocals);
  const finalInterval = [...activity].reverse().find((interval) => interval.endMs - interval.startMs >= 1_500);
  if (finalInterval) {
    return {
      fromMs: finalInterval.startMs,
      toMs: finalInterval.endMs,
      rationale: `closing-vocal echo of the donor's final sustained passage (${(finalInterval.startMs / 1000).toFixed(1)}s–${(finalInterval.endMs / 1000).toFixed(1)}s)`,
      evidence: "the donor's final measured sustained vocal-activity passage (no repeated-passage label was available)",
      warning: "The closing echo re-places the donor's final sustained vocal passage over the late bed; it is NOT an evidence-backed recurrence or semantic reprise. Treat it as a deliberate design choice, not a detection result.",
    };
  }
  const phrases = qualifiedVocalPitchRuns(vocals, { fromMs: 0, toMs: vocals.durationMs });
  const finalRun = [...phrases].reverse().find((phrase) => phrase.endMs - phrase.startMs >= 1_500);
  if (finalRun) {
    return {
      fromMs: finalRun.startMs,
      toMs: finalRun.endMs,
      rationale: `closing-vocal echo of the donor's final pitch-continuity passage (${(finalRun.startMs / 1000).toFixed(1)}s–${(finalRun.endMs / 1000).toFixed(1)}s)`,
      evidence: "the donor's final sustained pitch-continuity run (no repeated-passage label was available)",
      warning: "The closing echo re-places the donor's final pitch-continuity passage over the late bed; it is NOT an evidence-backed recurrence or semantic reprise. Treat it as a deliberate design choice, not a detection result.",
    };
  }
  // 4) The donor's final detected section, provided it is a different range
  //    from the opening passage (never replay the identical window).
  const bodyFrom = body.fromMs;
  const bodyTo = body.toMs;
  const bodyMid = (bodyFrom + bodyTo) / 2;
  const finalSection = [...vocals.sections]
    .filter((section) => Number.isSafeInteger(section.startMs) && Number.isSafeInteger(section.endMs)
      && section.endMs > section.startMs
      && !/intro/i.test(section.label))
    .sort((left, right) => left.startMs - right.startMs)
    .at(-1);
  if (finalSection
    && !(finalSection.startMs === bodyFrom && finalSection.endMs === bodyTo)
    && finalSection.startMs >= bodyMid - 1_000) {
    return {
      fromMs: finalSection.startMs,
      toMs: finalSection.endMs,
      rationale: `closing-vocal encore of the donor's final detected passage “${finalSection.label}” (${(finalSection.startMs / 1000).toFixed(1)}s–${(finalSection.endMs / 1000).toFixed(1)}s)`,
      evidence: `the donor's own persisted section “${finalSection.label}” — an encore of its closing passage, not a recurrence or semantic detection`,
      warning: "The closing encore re-places the donor's final detected section over the late bed; it is NOT an evidence-backed recurrence or semantic reprise. Treat it as a deliberate design choice, not a detection result.",
    };
  }
  return null;
}

function grooveAwareBedEntry(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  body: ReturnType<typeof vocalBodySpan>,
  requestedEntryMs: number,
  masterBpm: number,
  stretchRatio: number,
  vocalPitchShiftSemitones: number,
  options: { searchPassages: boolean } = { searchPassages: true },
): { at: number; why: string | null; warning: string | null; passageSearch: MashupPassageSearch } {
  const base = alignBedEntryToMeasuredBeat(bed, requestedEntryMs, masterBpm);
  const grid = trustedProfileBeatGrid(bed);

  const drumEvents = (bed.drumEvents ?? [])
    .filter((event) => Number.isSafeInteger(event.timestampMs) && event.timestampMs >= 0
      && Number.isFinite(event.confidence) && event.confidence > 0 && event.confidence <= 1)
    .slice()
    .sort((left, right) => left.timestampMs - right.timestampMs);
  const bassEvents = (bed.bassEvents ?? [])
    .filter((event) => Number.isSafeInteger(event.timestampMs) && event.timestampMs >= 0
      && Number.isFinite(event.confidence) && event.confidence > 0 && event.confidence <= 1)
    .slice()
    .sort((left, right) => left.timestampMs - right.timestampMs);
  const vocalTiming = vocalTimingIntervals(vocals, body);
  const vocalOnsetOffsetsMs = vocalTiming.intervals.map((interval) => interval.startMs - body.fromMs);
  const vocalOnsetLabel = vocalTiming.kind === "activity"
    ? "coarse vocal-activity interval starts"
    : vocalTiming.kind === "pitch-continuity"
      ? "pitch-continuity run starts"
      : "combined vocal-activity and pitch-run starts";
  const passageDecision: ReturnType<typeof rankedPassageEntry> = options.searchPassages
    ? rankedPassageEntry(vocals, bed, body, base.at, masterBpm, stretchRatio, vocalPitchShiftSemitones)
    : {
        match: null,
        reason: "phrase-passage ranking was not run for this comparison candidate",
        search: {
          evaluatedDonorPassageCount: 0,
          rankableDonorPassageCount: 0,
          evaluations: [],
          selectedDonorSectionId: null,
          selectedBedSectionId: null,
        },
      };
  const rollingClock = passageDecision.search.rollingClock;
  const rollingClockWarning = rollingClock && (rollingClock.donor !== "verified" || rollingClock.bed !== "verified")
    ? `Local rolling-window placement withheld: the original source-section beat clocks are donor ${rollingClock.donor} and bed ${rollingClock.bed}. The playback/fit grid does not prove these section ordinals. Any section comparison uses stored absolute section times only.`
    : null;
  const passageEntry = passageDecision.match;
  if (passageEntry) {
    const selectedSection = vocals.sections.find((section) => {
      const sectionId = section.id
        ?? `${vocals.sourceAssetId ?? "vocals"}:${section.startBeatIndex ?? section.startMs}`;
      return sectionId === passageEntry.donorSectionId;
    });
    const selectedOnsetOffsetsMs = selectedSection
      ? vocalTiming.intervals
        .filter((interval) => interval.startMs >= selectedSection.startMs && interval.startMs < selectedSection.endMs)
        .map((interval) => interval.startMs - body.fromMs)
      : vocalOnsetOffsetsMs;
    const selectedTiming = scoreEntryAgainstTransients(
      passageEntry.at, selectedOnsetOffsetsMs, stretchRatio, drumEvents, bassEvents,
    );
    const drumLabel = drumEvents.length > 0 ? `${selectedTiming.drumMatches}/${selectedOnsetOffsetsMs.length}` : "unavailable";
    const bassLabel = bassEvents.length > 0 ? `${selectedTiming.bassMatches}/${selectedOnsetOffsetsMs.length}` : "unavailable";
    return {
      at: passageEntry.at,
      why: [
        passageEntry.why,
        `at the selected passage, ${drumLabel} ${vocalOnsetLabel} overlap measured drum transients and ${bassLabel} overlap low-band bass attacks`,
      ].filter(Boolean).join("; "),
      warning: [
        rollingClockWarning,
        `The passage choice is only the highest relative evidence ranking among current candidates (${passageEntry.score.toFixed(3)}); it is not calibrated or listener-validated. It does not establish a good-sounding arrangement; transient matches are only a tie-breaker.`,
        passageEntry.vocalHarmonyUnmeasured
          ? "At the selected passage the placed vocal's harmony against the bed could not be measured (too few stable notes or too little bed chord coverage), so it was scored as unknown agreement rather than as agreement. This placement is not harmonically verified."
          : null,
      ].filter(Boolean).join(" "),
      passageSearch: passageDecision.search,
    };
  }

  const baselineTiming = scoreEntryAgainstTransients(
    base.at, vocalOnsetOffsetsMs, stretchRatio, drumEvents, bassEvents,
  );
  const drumLabel = drumEvents.length > 0 ? `${baselineTiming.drumMatches}/${vocalOnsetOffsetsMs.length}` : "unavailable";
  const bassLabel = bassEvents.length > 0 ? `${baselineTiming.bassMatches}/${vocalOnsetOffsetsMs.length}` : "unavailable";
  const phraseTiming = vocalOnsetOffsetsMs.length
    ? `at the unchanged entry, ${drumLabel} ${vocalOnsetLabel} overlap measured drum transients and ${bassLabel} overlap low-band bass attacks`
    : "no confidence-qualified vocal activity or pitch interval starts were available for transient comparison";
  return {
    at: base.at,
    why: `${base.why}; ${phraseTiming}; ${passageDecision.reason}, so transient coincidences alone do not shift this passage-entry fallback`,
    warning: options.searchPassages
      ? `${rollingClockWarning ? rollingClockWarning + " " : ""}Passage matching remains a measured-beat fallback because ${passageDecision.reason}.${grid ? "" : " No trusted bed beat grid was available."}${body.vocalActivityEvidence ? "" : " No current isolated-vocal activity or pitch intervals were available."} A separate whole-body fit may move the complete performance using its combined evidence; these observations are not lyric phrases, and event timing does not establish musical fit or listening quality.`
      : `This candidate deliberately skips passage ranking and uses the baseline bed entry; it is beat-snapped only when a trusted bed beat grid exists. It is not a lyric-aware or sound-quality judgement.`,
    passageSearch: passageDecision.search,
  };
}

export function planMashup(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  options: { strategy?: MashupAlignmentStrategy; jointTempo?: boolean; allowMeasuredVocalRateCenter?: boolean; fullLengthEntryCandidateMs?:number; ordinaryDeepPhysicalRate?:OrdinaryDeepPhysicalRateDecision } = {},
): MashupPlanResult {
  const strategy = options.strategy ?? "phrase-aware";
  vocals = profileFromCurrentEvidence(vocals);
  bed = profileFromCurrentEvidence(bed);
  const rationale: string[] = [];
  const warnings: string[] = [];
  if (bed.harmonyEvidenceSource === "source-mix") {
    warnings.push("Harmony evidence comes from the full source mix because no current separated bed-stem chord analysis was available.");
  } else if (bed.harmonyEvidenceSource === "separated-stem"
    && bed.harmonyEvidenceStemType
    && bed.harmonyEvidenceStemType !== "instrumental") {
    warnings.push(`Harmony evidence is measured on the separated ${bed.harmonyEvidenceStemType} stem, not the complete summed instrumental bed.`);
  }

  let masterBpm: number;
  let estimatedBed = false;
  let estimatedVocal = false;

  const bedTempoEvidence = trustedProfileTempo(bed);
  const vocalTempoEvidence = trustedProfileTempo(vocals);
  const trustedBedBpm = bedTempoEvidence?.bpm ?? null;
  const trustedVocalBpm = vocalTempoEvidence?.bpm ?? null;

  /**
   * A bed clock that was re-measured on the retained backing after a role
   * change is a weaker reading of the SAME timeline, not a new clock. It may
   * only govern the mashup when the lead can follow it within the live Fit
   * policy. A pulse the live policy cannot fit keeps the lead's verified
   * clock, instead of dragging the lead onto a foreign pulse.
   */
  const retainedBackingClock = (bed.tempoEvidenceScope ?? "source-clock") === "retained-backing"
    && trustedBedBpm !== null;
  const retainedBackingConflict = retainedBackingClock && trustedVocalBpm !== null
    ? classifyCompositionClockConflict({
      leadBpm: trustedVocalBpm,
      retainedBpm: trustedBedBpm!,
      lead: profileClockReading(vocals),
      retained: profileClockReading(bed),
    })
    : null;
  const leadClockGoverns = retainedBackingConflict?.kind === "outside-safe-stretch";

  if (leadClockGoverns) {
    masterBpm = trustedVocalBpm!;
    rationale.push(
      `master tempo = the lead's verified ${masterBpm.toFixed(2)} BPM; the retained backing's ${trustedBedBpm!.toFixed(2)} BPM reading is a pulse the live Fit policy cannot fit, so it does not become the mashup's clock.`,
    );
    warnings.push(
      `The retained backing measures ${trustedBedBpm!.toFixed(2)} BPM against the lead's verified ${masterBpm.toFixed(2)} BPM. The lead keeps its own clock and the retained stems were not re-timed to match; the two sources may not be beat-locked.`,
    );
  } else if (trustedBedBpm !== null) {
    masterBpm = trustedBedBpm;
    if (bedTempoEvidence?.source === "beat-grid") {
      rationale.push(`master tempo = ${masterBpm.toFixed(2)} BPM derived from the instrumental's current beat grid (${bedTempoEvidence.confidence.toFixed(2)} phase-fit confidence).`);
      warnings.push(
        `Instrumental BPM autocorrelation confidence is low (${bed.bpmConfidence ?? 0}); the current beat-grid phase fit supports beat timing, not bar phase or semantic section labels.`,
      );
    } else {
      rationale.push(`master tempo = the instrumental's verified ${masterBpm} BPM.`);
    }
  } else if (bed.bpm !== null && bed.bpm > 0) {
    masterBpm = bed.bpm;
    warnings.push(`Instrumental tempo (${masterBpm} BPM) has low confidence (${bed.bpmConfidence ?? 0}); beat synchronization may drift.`);
    rationale.push(`master tempo = the instrumental's ${masterBpm} BPM (low confidence).`);
  } else if (trustedVocalBpm !== null || (vocals.bpm !== null && vocals.bpm > 0)) {
    masterBpm = trustedVocalBpm ?? vocals.bpm!;
    rationale.push(`master tempo = the vocal's ${masterBpm} BPM (adopted because instrumental tempo is unanalyzed).`);
    warnings.push(`The instrumental has no complete tempo analysis — adopting vocal tempo (${masterBpm} BPM) as master.`);
  } else {
    const fallbackBed = estimateFallbackTempo(bed);
    masterBpm = fallbackBed.bpm;
    estimatedBed = true;
    warnings.push(`Neither track has complete tempo analysis — using unaligned reference (${masterBpm} BPM). Musical beat synchronization cannot be guaranteed.`);
    rationale.push(`master tempo = reference tempo (${masterBpm} BPM, untrusted).`);
  }

  let effectiveVocalBpm: number;
  if (trustedVocalBpm !== null) {
    effectiveVocalBpm = trustedVocalBpm;
    if (vocalTempoEvidence?.source === "beat-grid") {
      rationale.push(
        `vocal tempo = ${effectiveVocalBpm.toFixed(2)} BPM derived from its current beat grid `
        + `(${vocalTempoEvidence.confidence.toFixed(2)} phase-fit confidence).`,
      );
      warnings.push(
        `Vocal BPM autocorrelation confidence is low (${vocals.bpmConfidence ?? 0}); the current beat-grid phase fit supports beat timing, not bar phase or semantic section labels.`,
      );
    }
  } else if (vocals.bpm !== null && vocals.bpm > 0) {
    effectiveVocalBpm = vocals.bpm;
    warnings.push(`Vocal tempo (${effectiveVocalBpm} BPM) has low confidence (${vocals.bpmConfidence ?? 0}).`);
  } else {
    const fallbackVocal = estimateFallbackTempo(vocals);
    effectiveVocalBpm = fallbackVocal.bpm;
    estimatedVocal = true;
    warnings.push(`Vocal tempo analysis is incomplete — estimated at ${effectiveVocalBpm} BPM (${fallbackVocal.source}).`);
  }

  // Only calculate automatic tempo stretching when BOTH sources have trustworthy BPM evidence.
  // Otherwise preserve natural speed (1.0), mark alignment unverified, and explain honestly.
  let stretchRatio = 1.0;
  if (leadClockGoverns) {
    // The retained backing's pulse is not being fitted to the lead, so the
    // lead plays at its natural speed. No tempo transform is invented to
    // reconcile two clocks that the live Fit policy refuses to fit.
    stretchRatio = 1.0;
    rationale.push(
      `the lead stays at natural speed (${effectiveVocalBpm.toFixed(2)} BPM): the retained backing's pulse was not fitted to it, so no automatic tempo transform was applied.`,
    );
  } else if (trustedBedBpm !== null && trustedVocalBpm !== null) {
    // A single confidence number cannot express octave ambiguity, and a
    // hats-heavy part reads high with confidence 1.0. Choose the pulse-family
    // pairing that needs the least warp instead of taking both readings at face
    // value; identical readings reproduce the previous ratio exactly.
    const octaveChoice = warpRatioForTempoCandidates(
      vocals.bpmCandidates, bed.bpmCandidates, effectiveVocalBpm, masterBpm,
    );
    stretchRatio = octaveChoice.ratio;
    // Bar and entry decisions are derived from masterBpm. If the pulse family
    // resolved the bed to a different octave than the raw reading, the master
    // tempo has to move with it or the vocal would be warped for one tempo
    // while the arrangement used bars measured at another.
    if (Math.abs(octaveChoice.bedBpm - masterBpm) > 0.5) {
      rationale.push(
        `master tempo ${masterBpm} BPM is an octave reading; using ${octaveChoice.bedBpm} BPM `
        + `so bar and entry decisions match the vocal warp.`,
      );
      masterBpm = octaveChoice.bedBpm;
    }
    if (octaveChoice.ambiguous) {
      warnings.push(
        `Tempo octave is ambiguous (${octaveChoice.vocalBpm} vs ${octaveChoice.bedBpm} BPM both fit); `
        + `using the pairing that needs the least stretch (×${stretchRatio.toFixed(3)}).`,
      );
    }
    const rawRatio = warpRatioForTempos(effectiveVocalBpm, trustedBedBpm);
    if (Math.abs(octaveChoice.ratio - rawRatio) > 1e-6) {
      rationale.push(
        `tempo octave resolved from the pulse family: ${octaveChoice.vocalBpm} BPM over `
        + `${octaveChoice.bedBpm} BPM needs ×${stretchRatio.toFixed(3)}, against `
        + `×${rawRatio.toFixed(3)} for the raw readings.`,
      );
    }
    if (Math.abs(stretchRatio - 1) < 1e-9) {
      rationale.push(`vocals stay at natural speed (${effectiveVocalBpm} BPM syncs to ${masterBpm} BPM as-is or via a double/half lock).`);
    } else {
      rationale.push(`vocals are time-stretched ×${stretchRatio.toFixed(3)} (${effectiveVocalBpm} → ${masterBpm} BPM, pitch preserved by WSOLA).`);
    }
    if (vocals.bpm !== null && vocals.bpm !== masterBpm && Math.abs(vocals.bpm - masterBpm) <= 6) {
      rationale.push("tempos are near-equal — a light stretch, not a resample.");
    }
  } else {
    stretchRatio = 1.0;
    warnings.push("Automatic tempo stretching withheld (ratio 1.0): neither a verified BPM nor a sufficiently supported current beat grid is available for both tracks.");
    rationale.push("vocals remain at natural speed (1.000×): tempo evidence is unverified on at least one track.");
  }

  // The legacy paired grid may be self-consistently aligned to the wrong
  // 3:2 subdivision. Prefer the independently corroborated frequency
  // only when the exact donor/bed sources and old family agree with this
  // proposal. Do not reuse those rejected beat indices to derive phase.
  const physicalRate=strategy==="full-length"&&!leadClockGoverns&&trustedBedBpm!==null&&trustedVocalBpm!==null
    &&!vocals.stemGrooves?.length
    ?acceptedOrdinaryDeepPhysicalRate(options.ordinaryDeepPhysicalRate,vocals,bed,stretchRatio,effectiveVocalBpm,masterBpm):null;
  if(physicalRate){
    stretchRatio=physicalRate.durationRatio;
    vocals={...vocals,beatGridMs:null,beatConfidence:null,beatGridAlignmentConfidence:null,
      downbeatGridMs:null,downbeatConfidence:null,pocket:null,backbeatParity:null,
      sections:vocals.sections.map(section=>({...section,startBeatIndex:undefined,endBeatIndex:undefined,passageFingerprint:null}))};
    for(let i=rationale.length-1;i>=0;i--)
      if(/vocals stay at natural speed|vocals are time-stretched|tempo octave resolved|tempos are near-equal/.test(rationale[i]!))rationale.splice(i,1);
    for(let i=warnings.length-1;i>=0;i--)
      if(warnings[i]!.startsWith("Tempo octave is ambiguous"))warnings.splice(i,1);
    rationale.push(`Independently measured source and isolated drum pulse frequencies replace the unsupported donor three-to-two family: complete vocal duration ×${stretchRatio.toFixed(4)} instead of ×${physicalRate.previousRatio.toFixed(4)}; backing remains native.`);
    warnings.push("Physical pulse frequency is corroborated; donor beat phase, bar meter, phrase placement and backing repeat seam are not established. The rejected donor grid is not used for local warps.");
  }

  // Enforce trustedAnalysisKey strictly: missing confidence means untrusted evidence,
  // including legacy records. Only verified keys from both sources may trigger automatic pitch shifting.
  const trustedVocalKey = trustedAnalysisKey(vocals.musicalKey, vocals.keyConfidence);
  const trustedBedKey = trustedAnalysisKey(bed.musicalKey, bed.keyConfidence);

  const pitchMove = (trustedVocalKey !== null && trustedBedKey !== null)
    ? pitchMoveForKeys(trustedVocalKey, trustedBedKey)
    : { semitones: 0, relationship: "unknown" as const };

  if (pitchMove.relationship === "unknown") {
    if (!vocals.musicalKey || !bed.musicalKey) {
      warnings.push("Key analysis is missing for at least one track — no pitch move was made (0 semitones).");
    } else {
      warnings.push("Key analysis confidence is below the trusted threshold (0.5) — automatic pitch move withheld (0 semitones).");
    }
  } else if (pitchMove.semitones === 0 && pitchMove.relationship === "relative") {
    rationale.push(`keys are relative (${trustedVocalKey} / ${trustedBedKey}) — same scale, no pitch shift needed.`);
  } else if (pitchMove.semitones === 0) {
    rationale.push(`same key (${trustedBedKey}) — no pitch shift needed.`);
  } else {
    rationale.push(`vocals shift ${pitchMove.semitones > 0 ? "+" : ""}${pitchMove.semitones} semitones (${trustedVocalKey} → ${trustedBedKey}, ${pitchMove.relationship}).`);
  }
  if (Math.abs(pitchMove.semitones) > 4) {
    warnings.push(`A ${pitchMove.semitones}-semitone shift is large — expect audible formant change. Trust your ears; you can veto the shift.`);
  }

  const beatMs = 60_000 / masterBpm;
  const barMs = beatMs * 4;
  const measuredBody = vocalBodySpan(vocals);
  const body = strategy === "full-length"
    ? { ...measuredBody, fromMs: 0, toMs: vocals.durationMs, why: "Full Length keeps the original vocal timeline, including rests." }
    : measuredBody;
  const sectionEntry = bedEntryMs(bed, barMs);
  const opening = bed.grooveOpening;
  // Section names are inferred from mix structure, not observed singing.
  // If a verified original-singer pocket has already established sustained
  // phrasing over an intact groove many bars before that inferred verse,
  // avoid leaving most of the first verse instrumental. This is an entrance
  // reference only: the original vocal is never part of the rendered bed.
  const nativeGrid = strategy === "full-length" && !opening ? trustedProfileBeatGrid(bed) : null;
  const nativePocket = nativeGrid && bed.pocket;
  const nativeCue = nativePocket ? nativeGrid![nativePocket.anchor] : undefined;
  const nativeOpening = nativePocket && nativeCue !== undefined
    ? nativePocket.beats.slice(nativePocket.anchor, nativePocket.anchor + 8) : [];
  const earlierNativeEntry = nativeCue !== undefined && nativeCue >= barMs
    && sectionEntry.at - nativeCue >= 8 * barMs
    && nativePocket && nativePocket.recurrence >= .015
    && nativeOpening.length === 8
    && nativeOpening.filter(b => b.groove > .1 && b.level > .08).length >= 6
    && fullLengthPreRollEntry(vocals, bed, nativeCue, stretchRatio)
    ? {at:nativeCue,why:`original singer establishes sustained phrasing over the measured intact groove at ${(nativeCue/1000).toFixed(2)}s, well before the inferred first body section; retain the complete donor pre-roll`}
    : null;
  const requestedEntry = strategy === "full-length" && opening && trustedProfileBeatGrid(bed)
    && opening.atMs >= barMs && opening.atMs < sectionEntry.at - barMs && opening.atMs < bed.durationMs
    ? {at:opening.atMs, why:`retained groove opens at ${(opening.atMs/1000).toFixed(2)}s: sustained bass +${opening.bassLiftDb.toFixed(1)}dB and instruments +${opening.instrumentLiftDb.toFixed(1)}dB join existing drums`}
    : earlierNativeEntry ?? sectionEntry;
  const downbeatEntry = strategy === "downbeat"
    ? alignBedEntryToMeasuredDownbeat(bed, requestedEntry.at)
    : null;
  if (strategy === "downbeat" && !downbeatEntry) {
    return {
      ok: false,
      reason: "A measured, checksum-current bed downbeat grid with confidence of at least 0.65 is unavailable. Waveyard will not infer bar starts from the beat grid.",
    };
  }
  const entryRequestMs = downbeatEntry?.at ?? requestedEntry.at;
  const alignedEntry = grooveAwareBedEntry(
    vocals,
    bed,
    body,
    entryRequestMs,
    masterBpm,
    stretchRatio,
    pitchMove.semitones,
    { searchPassages: strategy === "phrase-aware" },
  );
  const preRoll = strategy === "full-length"
    ? fullLengthPreRollEntry(vocals, bed, alignedEntry.at, stretchRatio) : null;
  const initialEntry = preRoll?.at ?? alignedEntry.at;
  const backbeatEntry = preRoll && strategy === "full-length"
    ? fullLengthBackbeatAlignedEntry(vocals, bed, initialEntry, stretchRatio) : initialEntry;
  // Existing independently validated whole-phrase placement remains stronger
  // evidence than either pre-roll fallback; it keeps priority and its own map.
  let pocket = strategy === "full-length" ? phrasePlacement(vocals,bed,stretchRatio,entryRequestMs) : null;
  const proposed=options.fullLengthEntryCandidateMs;
  const candidateEntry=strategy==="full-length"&&trustedProfileBeatGrid(vocals)&&trustedProfileBeatGrid(bed)
    &&proposed!==undefined&&Number.isSafeInteger(proposed)&&proposed>=0&&proposed<bed.durationMs
    &&Math.abs(proposed-(pocket?.at??backbeatEntry))<=barMs*2.1
    &&!opening?proposed:null;
  if(candidateEntry!==null)pocket=null;
  const entry = {
    at: candidateEntry ?? pocket?.at ?? backbeatEntry,
    why: candidateEntry!==null ? "Nearby complete-performance phrase placement candidate; measure a fresh timing map before deciding harmonic fit." : [
      requestedEntry.why,
      downbeatEntry?.why,
      alignedEntry.why,
      backbeatEntry !== initialEntry ? "measured alternating drum accents agree one beat later; original backing and full vocal source retained" : null,
      preRoll?.limitedBySourceStart ? `the measured retained groove opens before the full donor pre-roll can reach it; start the complete source at ${(backbeatEntry/1000).toFixed(2)}s on the first compatible measured pulse, with vocal onset at source ${(preRoll.phraseMs/1000).toFixed(2)}s; the exact opening is not reached and no source is trimmed` : preRoll ? `full source pre-roll starts at ${(backbeatEntry / 1000).toFixed(2)}s before local timing correction; sustained vocal entrance is at source ${(preRoll.phraseMs / 1000).toFixed(2)}s; no source is trimmed` : null,
    ].filter(Boolean).join("; "),
  };
  rationale.push(pocket?.why ?? entry.why);
  if (alignedEntry.warning) warnings.push(alignedEntry.warning);
  if (strategy === "continuous") {
    rationale.push("continuous baseline: the full vocal body keeps its source timing; passage ranking, whole-body entry search, and local WSOLA correction are disabled.");
  } else if (strategy === "paired-grid") {
    rationale.push("paired-grid comparison: phrase ranking is disabled so the measured donor/bed beat-phase search can be judged independently.");
  } else if (strategy === "downbeat") {
    rationale.push("downbeat comparison: entry is anchored to an independently measured bed downbeat; no 4/4 phase is inferred from ordinary beat positions.");
  } else if (strategy === "phrase-aware") {
    rationale.push("phrase-aware comparison: only checksum-current vocal passage fingerprints and their measured bed alternatives can select a different donor passage.");
  } else if (strategy === "full-length") {
    rationale.push("full-length mode: the complete vocal performance is reproduced from its natural beginning to its natural ending, and repeated from the beginning at a bar boundary only while the bed has room for at least one musical unit.");
  }
  warnings.push(...(vocals.grooveWarnings ?? []), ...(bed.grooveWarnings ?? []));

  rationale.push(body.why);
  if (strategy !== "full-length" && body.vocalActivityEvidence) {
    rationale.push("the crop keeps 250ms around measured voiced activity; word, syllable, and lyrical-meaning timing are not analyzed.");
  } else if (strategy !== "full-length" && !body.vocalActivityEvidence) {
    warnings.push("No current isolated-vocal voicing intervals are available; the entry is not lyric-aware and the full vocal source window is retained.");
  }

  const vocalSpanMs = Math.max(0, body.toMs - body.fromMs);
  // Timeline coordinates and persisted clip durations are integer milliseconds.
  const stretchedMs = Math.round(vocalSpanMs * stretchRatio);
  const bedRoomMs = Math.max(0, bed.durationMs - entry.at);
  const needsBackingLoop = strategy === "full-length" && bed.durationMs > 0 && stretchedMs > bedRoomMs;

  // A segment's declared source range must not exceed what its timeline span can
  // carry at the planned stretch ratio. Declaring 214.2s of source inside a
  // 94.9s segment at ratio 1.0 makes the plan unusable as a description of the
  // output: any consumer reading vocalsToMs computes the wrong thing, and a loop
  // built on those ranges would inherit the error. The renderer already clamps to
  // the timeline, so this makes the plan agree with what is actually rendered.
  const clampSourceToTimeline = (
    fromMs: number,
    toMs: number,
    timelineMs: number,
  ): { toMs: number; trimmed: boolean } => {
    // Outside full-length mode the plan keeps declaring the source window it
    // selected and discloses the bed-end truncation in a warning — that is the
    // established contract those strategies' tests pin. Full Length mode builds
    // loops from these ranges, so there the range must fit the timeline.
    if (strategy !== "full-length") return { toMs, trimmed: false };
    const carriedMs = Math.max(0, Math.round(timelineMs / Math.max(1e-9, stretchRatio)));
    if (toMs - fromMs <= carriedMs) return { toMs, trimmed: false };
    return { toMs: fromMs + carriedMs, trimmed: true };
  };

  const segments: MashupSegment[] = [];
  let arrangement: MashupArrangement | null = null;

  // Intelligently arrange full-length vocal segments across the bed timeline.
  // First compare coherent whole-body offsets even when the donor is shorter:
  // moving one complete performance can improve its musical fit without
  // destroying its internal pace. Only use a reprise when no coherent move wins.
  if (strategy === "full-length" && stretchedMs > 0 && bedRoomMs > 0) {
    // Full Length mode: reproduce the complete performance, then repeat it from
    // its beginning while the bed has room, never forcing an awkward loop.
    // A complete, non-repeating donor pass can use the same measured local
    // tempo correction as the paired-grid strategy. Keep the backing clock
    // unchanged. Do not extend that evidence past the measured source grid,
    // or reuse the map at a different backing position on a repeat.
    // The short backing still has a known clock after each exact restart.
    // Reuse measured per-pass beat timestamps, never an invented metronome.
    const sourceBedGrid = needsBackingLoop ? trustedProfileBeatGrid(bed) : null;
    const sourceVocalGrid = needsBackingLoop ? trustedProfileBeatGrid(vocals) : null;
    const referenceEnd = Math.ceil(entry.at + stretchedMs * 1.05 + 2000);
    const loopGrid = sourceBedGrid && sourceVocalGrid
      ? repeatMeasuredBackingGrid(sourceBedGrid, bed.durationMs, referenceEnd) : null;
    const loopReference = loopGrid ? {...bed, beatGridMs:loopGrid, durationMs:referenceEnd} : null;
    const loopCandidate = loopReference ? fullTrackTempoWarp(vocals,loopReference,body,entry.at,stretchRatio) : null;
    const expectedBeats = sourceVocalGrid && loopGrid
      ? correspondingBeatPairs(sourceVocalGrid, loopGrid, body.fromMs, body.toMs, entry.at, stretchRatio, true)?.length ?? 0
      : 0;
    // Do not accept a deceptively good score measured on only the first pass.
    const loopMap = loopCandidate && expectedBeats >= 24 &&
      loopCandidate.baselineFit.comparedBeats >= expectedBeats - 1 &&
      loopCandidate.correctedFit.comparedBeats === loopCandidate.baselineFit.comparedBeats &&
      loopCandidate.correctedFit.matchedBeats / loopCandidate.correctedFit.comparedBeats >= .85 &&
      loopCandidate.correctedFit.meanErrorMs <= 45 ? loopCandidate : null;
    let candidateMap = needsBackingLoop ? loopMap : pocket ? pocket.map : entry.at + 2 * stretchedMs > bed.durationMs
      ? fullTrackTempoWarp(vocals, bed, body, entry.at, stretchRatio) : null;
    // This is a vocal-only transform. A route with donor rhythm/instrument
    // choices must keep its independently established rate and role clocks.
    if (options.allowMeasuredVocalRateCenter && !needsBackingLoop && !pocket && candidateMap) {
      const recentered=recenterMeasuredFullTrackMap(vocals,bed,body,entry.at,stretchRatio,candidateMap);
      if(recentered){
        rationale.push(`Measured complete vocal clock recenters ${stretchRatio.toFixed(4)}x to ${recentered.ratio.toFixed(4)}x; same pulses, unchanged 4% local rate bound and retained backing clock.`);
        stretchRatio=recentered.ratio;
        candidateMap=recentered.map;
      }
    }
    const mappedStart = Math.round(entry.at + (candidateMap?.entryShiftMs ?? 0));
    const mappedSpan = candidateMap ? Math.round(candidateMap.points.at(-1)!.outputMs) : stretchedMs;
    const acceptedMap = candidateMap && mappedStart >= 0 && mappedStart < bed.durationMs &&
      (needsBackingLoop ? mappedStart + mappedSpan > bed.durationMs && mappedStart + mappedSpan <= referenceEnd
        : mappedStart + mappedSpan <= bed.durationMs && mappedStart + 2 * mappedSpan > bed.durationMs) ? candidateMap : null;
    const firstStart = acceptedMap ? mappedStart : entry.at;
    const firstSpan = acceptedMap ? mappedSpan : stretchedMs;
    const firstEnd = Math.round(needsBackingLoop ? firstStart + firstSpan : Math.min(bed.durationMs, firstStart + firstSpan));
    const firstCarried = acceptedMap ? { toMs: body.toMs, trimmed: false }
      : clampSourceToTimeline(body.fromMs, body.toMs, firstEnd - firstStart);
    if (acceptedMap) rationale.push(
      `full-length local tempo correction: paired-grid mean error ${acceptedMap.baselineFit.meanErrorMs.toFixed(1)} ms ? ${acceptedMap.correctedFit.meanErrorMs.toFixed(1)} ms; complete source retained`,
    );
    segments.push({
      mashupStartMs: firstStart,
      mashupEndMs: firstEnd,
      vocalsFromMs: body.fromMs,
      vocalsToMs: firstCarried.toMs,
      crossfadeMs: crossfadeForSegment(firstStart, firstEnd),
      ...(acceptedMap ? { localTempoMap: acceptedMap } : {}),
      rationale: `full-length pass: complete vocal body runs ${((firstEnd - firstStart) / 1000).toFixed(1)}s from ${(firstStart / 1000).toFixed(1)}s`,
      stemType: "vocals",
      sourceRole: "vocals",
    });
    const loops = acceptedMap ? [] : planFullLengthLoops({
      bodyMs: stretchedMs,
      firstEndMs: firstEnd,
      bedDurationMs: bed.durationMs,
      barMs,
      entryMs: entry.at,
    });
    for (const loop of loops) {
      segments.push({
        mashupStartMs: loop.startMs,
        mashupEndMs: loop.endMs,
        vocalsFromMs: body.fromMs,
        vocalsToMs: body.toMs,
        crossfadeMs: crossfadeForSegment(loop.startMs, loop.endMs),
        rationale: `full-length repeat ${loop.index}: the complete vocal body replays from its beginning (${(loop.startMs / 1000).toFixed(1)}s–${(loop.endMs / 1000).toFixed(1)}s), bar-aligned to the bed`,
        stemType: "vocals",
        sourceRole: "vocals",
      });
    }
    const loopedMs = loops.reduce((sum, loop) => sum + (loop.endMs - loop.startMs), 0);
    if (loops.length > 0) {
      rationale.push(`full-length loop: ${loops.length} repeat${loops.length === 1 ? "" : "s"} of the complete body add ${(loopedMs / 1000).toFixed(1)}s of vocal`);
    }
    if (needsBackingLoop) {
      rationale.push("The backing restarts from its own beginning when it runs out, rather than cutting the vocal ending.");
      warnings.push("The full backing is repeated from its source start. This join is not a verified downbeat transition.");
      if (acceptedMap) rationale.push("Measured repeated backing clock: the vocal local tempo map covers the actual source restarts without moving the bed.");
      else if (!loopGrid) warnings.push("No trustworthy repeated beat grid across the backing restart; no loop-specific local correction was applied.");
      else warnings.push("No bounded loop-specific timing correction met full-performance beat coverage and error checks.");
    }
    if (loops.length === 0 && firstEnd < Math.round(bed.durationMs)) {
      warnings.push(`The bed outlasts the vocal body and no repeat had room for at least ${(MIN_FULL_LENGTH_LOOP_MS / 1000).toFixed(0)}s, so the remaining bed runs instrumental rather than forcing a loop shorter than a musical unit.`);
    }
  } else if ((strategy === "continuous" || strategy === "downbeat") && stretchedMs > 0 && bedRoomMs > 0) {
    const endMs = Math.round(Math.min(bed.durationMs, entry.at + stretchedMs));
    const carried = clampSourceToTimeline(body.fromMs, body.toMs, endMs - entry.at);
    segments.push({
      mashupStartMs: entry.at,
      mashupEndMs: endMs,
      vocalsFromMs: body.fromMs,
      vocalsToMs: carried.toMs,
      crossfadeMs: crossfadeForSegment(entry.at, endMs),
      rationale: `complete vocal body runs ${(stretchedMs / 1000).toFixed(1)}s from ${(entry.at / 1000).toFixed(1)}s; no local timing map is applied`,
      stemType: "vocals",
      sourceRole: "vocals",
    });
    if (stretchedMs > bedRoomMs) {
      warnings.push("The complete vocal body extends beyond the available bed and will fade at the bed's end.");
    }
  } else if (strategy !== "continuous" && strategy !== "downbeat" && stretchedMs > 0 && bedRoomMs > 0) {
    const passageMatchSelected = alignedEntry.passageSearch?.selectedDonorSectionId != null;
    if (!passageMatchSelected) {
      arrangement = planArrangement(vocals, bed, body, entry.at, masterBpm, stretchRatio, pitchMove.semitones);
    }
    if (arrangement) {
      rationale.push(...arrangement.rationale);
      warnings.push(...arrangement.warnings);
      if (arrangement.pairedBeatPhaseFit && arrangement.baselineBeatPhaseFit) {
        rationale.push(
          `paired beat-grid fit for the selected ${arrangement.selected} entry: ${arrangement.pairedBeatPhaseFit.matchedBeats}/${arrangement.pairedBeatPhaseFit.comparedBeats} beats within ${GROOVE_MATCH_TOLERANCE_MS} ms (mean ${arrangement.pairedBeatPhaseFit.meanErrorMs.toFixed(1)} ms); continuous baseline ${arrangement.baselineBeatPhaseFit.matchedBeats}/${arrangement.baselineBeatPhaseFit.comparedBeats} (mean ${arrangement.baselineBeatPhaseFit.meanErrorMs.toFixed(1)} ms)`,
        );
      }
    } else if (!passageMatchSelected) {
      warnings.push(
        "The full vocal body stays on the continuous fallback: no paired source beat grid or measured vocal-to-bed chord evidence supports moving its entry. Attack coincidences and inferred section labels alone are not enough.",
      );
    }
    if (arrangement?.selected === "coherent-overlay" || stretchedMs >= bedRoomMs * 0.70) {
      // Keep the donor's full vocal body and all of its internal pauses in one
      // clip. Even when a different bed entry ranks better, move the whole
      // performance together rather than snapping short activity windows
      // independently and turning phrases into a sporadic sequence.
      const baseSelectedEntryMs = Math.round(arrangement?.selected === "coherent-overlay"
        ? arrangement.coherentEntryMs
        : entry.at);
      const localTempoMap = localTempoWarpForPair(vocals, bed, body, baseSelectedEntryMs, stretchRatio);
      const localEntryMs = Math.round(baseSelectedEntryMs + (localTempoMap?.entryShiftMs ?? 0));
      const localWarpFitsBed = localTempoMap !== null && localEntryMs >= 0
        && localEntryMs + Math.round(localTempoMap.points.at(-1)!.outputMs) <= bed.durationMs;
      const acceptedTempoMap = localWarpFitsBed ? localTempoMap : null;
      const selectedEntryMs = acceptedTempoMap ? localEntryMs : baseSelectedEntryMs;
      const selectedRoomMs = Math.max(0, bed.durationMs - selectedEntryMs);
      const effectiveVocalDurationMs = acceptedTempoMap
        ? Math.round(acceptedTempoMap.points.at(-1)!.outputMs)
        : stretchedMs;
      const segEndMs = Math.round(Math.min(bed.durationMs, selectedEntryMs + effectiveVocalDurationMs));
      const overlayCarried = acceptedTempoMap
        ? { toMs: body.toMs, trimmed: false }
        : clampSourceToTimeline(body.fromMs, body.toMs, segEndMs - selectedEntryMs);
      segments.push({
        mashupStartMs: selectedEntryMs,
        mashupEndMs: segEndMs,
        vocalsFromMs: body.fromMs,
        vocalsToMs: overlayCarried.toMs,
        crossfadeMs: crossfadeForSegment(selectedEntryMs, segEndMs),
        ...(acceptedTempoMap ? { localTempoMap: acceptedTempoMap } : {}),
        rationale: acceptedTempoMap
          ? `complete vocal body runs ${(effectiveVocalDurationMs / 1000).toFixed(1)}s from ${(selectedEntryMs / 1000).toFixed(1)}s; local WSOLA rate varies by at most ${acceptedTempoMap.maximumRateDeviationPercent.toFixed(1)}% to reduce paired-grid drift while preserving one continuous performance`
          : `complete vocal body runs ${(stretchedMs / 1000).toFixed(1)}s from ${(selectedEntryMs / 1000).toFixed(1)}s; internal donor timing is preserved`,
        stemType: "vocals",
        sourceRole: "vocals",
      });
      if (acceptedTempoMap) {
        rationale.push(
          `bounded local beat correction shifted the entry ${acceptedTempoMap.entryShiftMs.toFixed(0)} ms and improved paired source-grid fit from ${acceptedTempoMap.baselineFit.matchedBeats}/${acceptedTempoMap.baselineFit.comparedBeats} beats (mean ${acceptedTempoMap.baselineFit.meanErrorMs.toFixed(1)} ms) to ${acceptedTempoMap.correctedFit.matchedBeats}/${acceptedTempoMap.correctedFit.comparedBeats} (mean ${acceptedTempoMap.correctedFit.meanErrorMs.toFixed(1)} ms); this is source beat-grid timing, not isolated-drum or lyric transcription evidence and not a subjective mix-quality score`,
        );
        warnings.push("Local beat correction uses a gently varying, pitch-preserving WSOLA rate on the complete vocal body. It does not identify lyric phrases or guarantee that the resulting mashup sounds good.");
      }
      if (effectiveVocalDurationMs > selectedRoomMs) {
        warnings.push(`The tempo-matched vocal (${(effectiveVocalDurationMs / 1000).toFixed(1)}s) is longer than the bed has room (${(selectedRoomMs / 1000).toFixed(1)}s) — it fades out at the bed's end.`);
      }
    } else {
      // Bed is significantly longer than vocals. We build a structured multi-segment arrangement:
      // Segment 1: initial vocal verse/body
      // Segment 2: evidence-grounded reprise later in the bed after an instrumental pocket
      const firstSegmentEnd = entry.at + stretchedMs;
      segments.push({
        mashupStartMs: entry.at,
        mashupEndMs: firstSegmentEnd,
        vocalsFromMs: body.fromMs,
        vocalsToMs: body.toMs,
        crossfadeMs: crossfadeForSegment(entry.at, firstSegmentEnd),
        rationale: `first vocal passage runs ${(stretchedMs / 1000).toFixed(1)}s over the bed`,
        stemType: "vocals",
        sourceRole: "vocals",
      });

      // Calculate bar-aligned breakdown gap
      const breakdownBars = Math.max(2, Math.floor((barMs > 0 ? (bedRoomMs - stretchedMs) / 3 / barMs : 4)));
      const breakdownMs = barMs > 0 ? breakdownBars * barMs : 8_000;
      const secondStart = Math.min(bed.durationMs - Math.min(stretchedMs, 30_000), firstSegmentEnd + breakdownMs);
      const remainingMs = bed.durationMs - secondStart;

      if (remainingMs > 4_000) {
        const reprise = chooseGroundedReprise(vocals, body);
        if (reprise) {
          const repriseSpanMs = Math.max(0, reprise.toMs - reprise.fromMs);
          const vocalPortionMs = Math.min(repriseSpanMs, remainingMs / stretchRatio);
          segments.push({
            mashupStartMs: secondStart,
            mashupEndMs: Math.min(bed.durationMs, secondStart + vocalPortionMs * stretchRatio),
            vocalsFromMs: reprise.fromMs,
            vocalsToMs: reprise.fromMs + vocalPortionMs,
            crossfadeMs: crossfadeForSegment(secondStart, Math.min(bed.durationMs, secondStart + vocalPortionMs * stretchRatio)),
            rationale: `${reprise.rationale} — placed at ${(secondStart / 1000).toFixed(1)}s after a ${(breakdownMs / 1000).toFixed(1)}s instrumental pocket, extending the vocal to the late bed`,
            stemType: "vocals",
            sourceRole: "vocals",
          });
          rationale.push(`second vocal placement grounded in ${reprise.evidence}`);
          if (reprise.warning) warnings.push(reprise.warning);
        } else {
          warnings.push(
            `The bed is significantly longer than the vocal body (${(stretchedMs / 1000).toFixed(1)}s singable) and no donor reprise had grounding evidence (no repeated-passage sections or sustained trailing passage); the rest of the bed runs instrumental rather than replaying the opening vocal material.`,
          );
        }
      }
    }
  } else {
    // Fallback: minimal single segment
    const fallbackEnd = Math.min(bed.durationMs, entry.at + stretchedMs);
    const fallbackCarried = clampSourceToTimeline(body.fromMs, body.toMs, fallbackEnd - entry.at);
    segments.push({
      mashupStartMs: entry.at,
      mashupEndMs: fallbackEnd,
      vocalsFromMs: body.fromMs,
      vocalsToMs: fallbackCarried.toMs,
      crossfadeMs: crossfadeForSegment(entry.at, Math.min(bed.durationMs, entry.at + stretchedMs)),
      rationale: `vocals run ${(stretchedMs / 1000).toFixed(1)}s over the bed`,
      stemType: "vocals",
      sourceRole: "vocals",
    });
  }

  const plan: MashupPlan = {
      engine: MASHUP_PLANNER_ENGINE,
      ...(physicalRate?{ordinaryDeepPhysicalRate:physicalRate}:{}),
      alignmentStrategy: strategy,
      masterBpm,
      vocalsStretchRatio: stretchRatio,
      vocalsPitchSemitones: pitchMove.semitones,
      keyRelationship: pitchMove.relationship,
      segments,
      ...(arrangement ? { arrangement } : {}),
      ...(pocket ? { phrasePocket: pocket.evidence } : {}),
      durationMs: needsBackingLoop ? Math.max(bed.durationMs,...segments.map(s=>s.mashupEndMs)) : bed.durationMs,
      ...(needsBackingLoop ? { backingLoopMs: bed.durationMs } : {}),
      rationale,
      warnings,
      passageSearch: alignedEntry.passageSearch,
  };
  // A uniform, pitch-preserving timeline move leaves the existing measured
  // beat-phase/phrase placement intact. Only strong, close, unambiguous tempo
  // evidence permits moving BOTH sources; otherwise retain the proven bed
  // timeline rather than manufacturing a new tempo.
  if (!pocket && options.jointTempo !== false && trustedBedBpm !== null && trustedVocalBpm !== null
    && (bed.bpmConfidence ?? 0) >= 0.8 && (vocals.bpmConfidence ?? 0) >= 0.8
    && Math.abs(trustedVocalBpm / trustedBedBpm - 1) > 0.01
    && Math.abs(trustedVocalBpm / trustedBedBpm - 1) <= 0.08
    && Math.abs(masterBpm / trustedBedBpm - 1) <= 0.01) {
    const target = (trustedBedBpm + trustedVocalBpm) / 2;
    const ratio = masterBpm / target;
    if (Math.abs(ratio - 1) > 0.001) {
      const scale = (ms: number) => Math.round(ms * ratio);
      plan.masterBpm = masterBpm / ratio;
      plan.bedStretchRatio = ratio;
      plan.vocalsStretchRatio *= ratio;
      plan.durationMs = scale(plan.durationMs);
      if (plan.backingLoopMs !== undefined) plan.backingLoopMs = Math.max(1, scale(plan.backingLoopMs));
      plan.segments = segments.map((segment) => ({
        ...segment,
        mashupStartMs: scale(segment.mashupStartMs),
        mashupEndMs: scale(segment.mashupEndMs),
        crossfadeMs: scale(segment.crossfadeMs),
        localTempoMap: segment.localTempoMap ? {
          ...segment.localTempoMap,
          points: segment.localTempoMap.points.map((point) => ({
            sourceMs: point.sourceMs, outputMs: scale(point.outputMs),
          })),
          entryShiftMs: scale(segment.localTempoMap.entryShiftMs),
        } : undefined,
      }));
      if (plan.arrangement) {
        plan.arrangement = {
          ...plan.arrangement,
          coherentEntryMs: scale(plan.arrangement.coherentEntryMs),
          placements: plan.arrangement.placements.map((placement) => ({
            ...placement, bedStartMs: scale(placement.bedStartMs),
          })),
        };
      }
      if (plan.passageSearch) {
        plan.passageSearch = {
          ...plan.passageSearch,
          evaluations: plan.passageSearch.evaluations.map((evaluation) => ({
            ...evaluation,
            bedStartMs: evaluation.bedStartMs === null ? null : scale(evaluation.bedStartMs),
            bedEndMs: evaluation.bedEndMs === null ? null : scale(evaluation.bedEndMs),
            plannedEntryMs: evaluation.plannedEntryMs === null ? null : scale(evaluation.plannedEntryMs),
            rankedBedCandidates: evaluation.rankedBedCandidates?.map((candidate) => ({
              ...candidate,
              bedStartMs: scale(candidate.bedStartMs),
              bedEndMs: scale(candidate.bedEndMs),
              plannedEntryMs: scale(candidate.plannedEntryMs),
            })),
          })),
        };
      }
      plan.rationale = plan.rationale.filter((line) =>
        !/master tempo = the instrumental's|vocals are time-stretched|vocals stay at natural speed/i.test(line));
      plan.rationale.push(`Both verified tempi (${trustedBedBpm} and ${trustedVocalBpm} BPM) support a shared ${plan.masterBpm.toFixed(2)} BPM timeline; pitch-preserving bed stretch ×${ratio.toFixed(4)} is required in render and export.`);
    }
  }
  enforceMashupSegmentBounds(plan);
  if (plan.segments.length === 0) {
    return {
      ok: false,
      reason: "No vocal placement fits the rendered bed timeline, even after the safe bed-start fallback. Choose a longer bed or a shorter vocal source.",
    };
  }
  applyCrossStemGroove(plan, vocals, bed);
  return {
    ok: true,
    plan,
  };
}

/**
 * Reconsider all available retained/donor drum/bass pairs. Only translate the
 * donor group together; never change relative vocal/instrumental source timing.
 */
function selectVocalPerformanceProtection(vocals: MashupSourceProfile): {
  intervals: readonly VocalPhrase[];
  kind: "activity" | "pitch-continuity" | "unavailable" | "legacy";
} {
  const selected = vocals.selectedVocalStemIdentity;
  // Library-only callers without current selected audio retain the legacy path.
  if (selected === undefined) return { intervals: vocals.vocalActivityIntervals ?? [], kind: "legacy" };
  if (selected === null) return { intervals: [], kind: "unavailable" };
  const packet = vocals.evidence;
  if (!packet || packet.format !== "waveyard-musical-evidence-v1"
    || !vocals.sourceAssetId || !/^[a-f0-9]{64}$/.test(vocals.sourceChecksumSha256 ?? "")
    || packet.source.assetId !== vocals.sourceAssetId
    || packet.source.checksumSha256 !== vocals.sourceChecksumSha256
    || !selected.stemAssetId || !/^[a-f0-9]{64}$/.test(selected.stemChecksumSha256)) {
    return { intervals: [], kind: "unavailable" };
  }
  const bound = (feature: typeof packet.features.vocalPhrases | typeof packet.features.vocalActivityIntervals) => {
    if (feature?.status !== "measured") return [];
    const p = feature.provenance;
    if (p.subject !== "separated-stem" || p.stemType !== "vocals"
      || p.persistence !== "database" || !p.analysisId
      || p.analysisEngine !== LOCAL_VOCAL_ANALYSIS_ENGINE
      || p.analysisEngineVersion !== LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION
      || p.sourceChecksumSha256 !== vocals.sourceChecksumSha256
      || p.stemAssetId !== selected.stemAssetId
      || p.stemChecksumSha256 !== selected.stemChecksumSha256) return [];
    return feature.value.filter(interval => Number.isSafeInteger(interval.startMs)
      && Number.isSafeInteger(interval.endMs)
      && interval.startMs >= 0 && interval.endMs > interval.startMs
      && interval.endMs <= vocals.durationMs
      && Number.isFinite(interval.confidence) && interval.confidence >= 0.8 && interval.confidence <= 1);
  };
  const activity = bound(packet.features.vocalActivityIntervals);
  if (activity.length > 0) return { intervals: activity, kind: "activity" };
  // Dense continuous vocals may have too little dynamic range for the coarse
  // energy detector. Pitch continuity is timing evidence, not lyric timing;
  // it may veto an unrelated group translation, never introduce one.
  const continuity = bound(packet.features.vocalPhrases);
  return continuity.length > 0
    ? { intervals: continuity, kind: "pitch-continuity" }
    : { intervals: [], kind: "unavailable" };
}

function applyCrossStemGroove(plan: MashupPlan, vocals: MashupSourceProfile, bed: MashupSourceProfile): void {
  if (!vocals.stemGrooves?.length && !bed.stemGrooves?.length) return;
  const first = plan.segments[0];
  const comparisons = (bed.stemGrooves ?? []).flatMap((anchor) =>
    (vocals.stemGrooves ?? []).map((donor) => ({
      anchorRole: anchor.role, donorRole: donor.role,
      relationship: compareStemGrooves(anchor, donor),
      correction: anchor.role === donor.role
        ? proposeGrooveEntryShift(anchor, donor, {
          bedRatio: plan.bedStretchRatio ?? 1, donorRatio: plan.vocalsStretchRatio,
          sourceOffsetMs: first?.vocalsFromMs ?? 0,
          entryMs: first?.mashupStartMs ?? 0, endMs: plan.durationMs,
        })
        : {
          shiftMs: 0,
          comparedOnsets: 0,
          beforeErrorMs: null,
          afterErrorMs: null,
          reason: "Different stem roles are context, not authority for a common phase translation.",
        },
    })));
  // Cross-role relationships remain visible as context, but a drum onset is
  // not a valid phase reference for a bass or melodic onset. Those parts
  // intentionally occupy different places in a groove. Only a same-role
  // comparison can authorize moving the complete donor group.
  const phaseReferences = comparisons.filter((pair) => pair.anchorRole === pair.donorRole);
  const profiles = [bed, vocals].flatMap((source) => (source.stemGrooves ?? []).map((evidence) => ({
    sourceAssetId: source.sourceAssetId ?? null,
    sourceChecksumSha256: source.sourceChecksumSha256 ?? null,
    evidence: evidence.status === "measured" ? (({ onsets: _onsets, ...summary }) => summary)(evidence) : evidence,
  })));
  const corrections = phaseReferences.filter((pair) => pair.correction.shiftMs !== 0);
  let shift = corrections.length ? Math.round(corrections.reduce((sum, pair) => sum + pair.correction.shiftMs, 0) / corrections.length) : 0;
  let decision = phaseReferences.length === 0
    ? "No same-role stem pair is available to justify an entry move; cross-role attacks are context only. Preserve the current phrasing."
    : "No stable, small same-role entry correction is justified. Preserve the current phrasing.";
  if (plan.phrasePocket) {
    shift = 0;
    decision = "Preserve the complete performance on its selected instrumental phrase.";
  } else if (plan.segments.some((segment) => segment.localTempoMap)) {
    shift = 0;
    decision = "Preserve accepted local timing maps; a constant-phase comparison cannot override a non-linear warp.";
  } else if (plan.passageSearch?.evaluations.some((evaluation) => evaluation.selected)) {
    shift = 0;
    decision = "Preserve the evidence-ranked passage entry; groove micro-positioning must be evaluated within that passage before moving it.";
  } else if (corrections.some((pair) => Math.abs(pair.correction.shiftMs - shift) > 8)
    || phaseReferences.some((pair) => pair.relationship.relationship === "rhythmic-contrast"
      || pair.relationship.relationship !== "unavailable" && pair.correction.shiftMs === 0 && shift !== 0)) {
    shift = 0;
    decision = "Same-role stem evidence conflicts or shows rhythmic contrast; do not force a common correction.";
  } else if (plan.segments.some((segment) => segment.mashupStartMs + shift < 0 || segment.mashupEndMs + shift > plan.durationMs)) {
    shift = 0;
    decision = "The proposed entry move would crop a phrase or cross the arrangement boundary.";
  }
  const sourceGrid = trustedProfileBeatGrid(vocals);
  const targetGrid = trustedProfileBeatGrid(bed)
    ?.map((at) => at * (plan.bedStretchRatio ?? 1));
  const vocalProtection = selectVocalPerformanceProtection(vocals);
  const performanceProtection = shift === 0 ? [] : plan.segments.map((segment) =>
    assessPerformancePhase(vocalProtection.intervals, sourceGrid, targetGrid, {
      sourceFromMs: segment.vocalsFromMs, sourceToMs: segment.vocalsToMs,
      entryMs: segment.mashupStartMs, stretchRatio: plan.vocalsStretchRatio, proposedShiftMs: shift,
    }));
  if (performanceProtection.some((assessment) => assessment.preserveEntry)) {
    shift = 0;
    decision = "Preserve the human performance: the percussion/melodic proposal worsens measured source-relative vocal timing.";
  } else if (shift !== 0 && vocalProtection.kind !== "legacy" && (
    vocalProtection.kind === "unavailable"
    || performanceProtection.some(assessment => assessment.status !== "measured")
  )) {
    shift = 0;
    decision = "Preserve the current vocal entry: exact selected-vocal activity/continuity does not verify the proposed group translation across every pass.";
  }
  if (shift !== 0) {
    plan.segments = plan.segments.map((segment) => ({
      ...segment, mashupStartMs: segment.mashupStartMs + shift, mashupEndMs: segment.mashupEndMs + shift,
    }));
    if (plan.arrangement) {
      plan.arrangement = {
        ...plan.arrangement,
        coherentEntryMs: plan.arrangement.coherentEntryMs + shift,
        placements: plan.arrangement.placements.map((placement) => ({ ...placement, bedStartMs: placement.bedStartMs + shift })),
        pairedBeatPhaseFit: null,
        baselineBeatPhaseFit: null,
        warnings: [...plan.arrangement.warnings, "Arrangement ranking metrics precede the reported groove entry translation; paired-grid fit is not re-certified."],
      };
    }
    decision = `Moved the complete donor group ${shift} ms from measured cross-stem attacks; internal timing and swing are unchanged.`;
    plan.rationale.push(decision);
  }
  plan.crossStemGroove = { profiles, comparisons, appliedEntryShiftMs: shift, decision, performanceProtection };
}

export type MashupAlignmentCandidate = {
  id: MashupAlignmentStrategy;
  title: string;
  available: boolean;
  unavailableReason?: string;
  plan: MashupPlan | null;
};

/** Run the existing production strategies over the same source profiles. */
export function compareMashupAlignmentCandidates(
  vocals: MashupSourceProfile,
  bed: MashupSourceProfile,
  options: {
    jointTempo?: boolean;
    fullLength?: { vocals: MashupSourceProfile; bed: MashupSourceProfile };
    allowMeasuredVocalRateCenter?: boolean;
    ordinaryDeepPhysicalRate?:OrdinaryDeepPhysicalRateDecision;
  } = {},
): MashupAlignmentCandidate[] {
  return MASHUP_ALIGNMENT_CANDIDATES.map(({ id, title }) => {
    const full = id === "full-length" ? options.fullLength : undefined;
    const result = planMashup(full?.vocals ?? vocals, full?.bed ?? bed, {
      strategy: id, jointTempo: full ? false : options.jointTempo,
      allowMeasuredVocalRateCenter: id === "full-length" && options.allowMeasuredVocalRateCenter,
      ordinaryDeepPhysicalRate:id==="full-length"?options.ordinaryDeepPhysicalRate:undefined,
    });
    if (!result.ok) {
      return { id, title, available: false, unavailableReason: result.reason, plan: null };
    }
    if (result.plan.segments.length === 0) {
      return {
        id,
        title,
        available: false,
        unavailableReason: "This strategy could not place a vocal segment inside the instrumental bed.",
        plan: result.plan,
      };
    }
    if (id === "paired-grid" && !result.plan.arrangement?.evidence.pairedBeatGrids) {
      return {
        id,
        title,
        available: false,
        unavailableReason: "Both songs need checksum-current trusted beat grids before a paired-grid candidate can be compared.",
        plan: result.plan,
      };
    }
    if (id === "phrase-aware" && !result.plan.passageSearch?.selectedDonorSectionId) {
      return {
        id,
        title,
        available: false,
        unavailableReason: "No measured vocal passage had a rankable bed match. The continuous fallback is still available.",
        plan: result.plan,
      };
    }
    return { id, title, available: true, plan: result.plan };
  });
}

function profileFromCurrentEvidence(profile: MashupSourceProfile): MashupSourceProfile {
  const packet = profile.evidence;
  if (!packet
    || packet.format !== "waveyard-musical-evidence-v1"
    || (profile.sourceAssetId !== undefined && packet.source.assetId !== profile.sourceAssetId)
    || (profile.sourceChecksumSha256 !== undefined && packet.source.checksumSha256 !== profile.sourceChecksumSha256)) {
    return profile;
  }

  const sourceChecksum = packet.source.checksumSha256;
  const tempo = currentEvidenceValue(packet.features.tempo, sourceChecksum);
  const key = currentEvidenceValue(packet.features.key, sourceChecksum);
  const beatGrid = currentEvidenceValue(packet.features.beatGrid, sourceChecksum);
  const sections = currentEvidenceValue(packet.features.sections, sourceChecksum);
  const vocalPhrases = currentEvidenceValue(packet.features.vocalPhrases, sourceChecksum);
  const vocalActivityEvidence = packet.features.vocalActivityIntervals;
  const vocalActivityIntervals = vocalActivityEvidence
    ? currentEvidenceValue(vocalActivityEvidence, sourceChecksum)
    : null;
  const vocalPitchFrames = packet.features.vocalPitchFrames
    ? currentEvidenceValue(packet.features.vocalPitchFrames, sourceChecksum)
    : null;
  const harmonyEvents = currentEvidenceValue(packet.features.harmony, sourceChecksum);
  const drumEvents = currentEvidenceValue(packet.features.drumEvents, sourceChecksum);
  const bassAttacks = currentEvidenceValue(packet.features.bassAttacks, sourceChecksum);
  return {
    ...profile,
    sourceAssetId: packet.source.assetId,
    sourceChecksumSha256: sourceChecksum,
    bpm: tempo?.bpm ?? profile.bpm,
    bpmConfidence: tempo?.confidence ?? profile.bpmConfidence ?? null,
    // Evidence packets carry a single tempo; only a profile that was analysed
    // directly can carry a pulse family, so never invent one here.
    bpmCandidates: tempo !== null ? tempoCandidates(tempo.bpm ?? null) : profile.bpmCandidates ?? null,
    musicalKey: key?.key ?? profile.musicalKey,
    keyConfidence: key?.confidence ?? profile.keyConfidence ?? null,
    beatGridMs: beatGrid?.beatsMs ?? profile.beatGridMs ?? null,
    beatConfidence: beatGrid?.confidence ?? profile.beatConfidence ?? null,
    sections: sections ?? profile.sections,
    vocalPhrases: vocalPhrases ?? profile.vocalPhrases ?? [],
    vocalActivityIntervals: vocalActivityEvidence
      ? vocalActivityIntervals ?? []
      : profile.vocalActivityIntervals ?? [],
    vocalPitchFrames: vocalPitchFrames ?? undefined,
    harmonyEvents: harmonyEvents ?? undefined,
    drumEvents: drumEvents ?? profile.drumEvents ?? [],
    bassEvents: bassAttacks ?? profile.bassEvents ?? [],
  };
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

export type MashupPcmInput = {
  /** Interleaved stereo vocal stem PCM. */
  vocals: StereoBuffer;
  /** Interleaved stereo bed (instrumental) PCM. */
  bed: StereoBuffer;
  /** Exact constituent bed stems, required when the saved session stretches
   * them separately. Otherwise a non-linear WSOLA of their sum will disagree
   * with the Studio/export sum of individually stretched clips. */
  bedStems?: readonly StereoBuffer[];
  /**
   * Optional complementary **donor** stems for deliberate layering, keyed
   * `donor_<stemType>`. These are never added automatically: only the stem
   * types named in `layerStemTypes` are summed, and each starts at the
   * planned vocal entry rather than at timeline zero.
   */
  stems?: Map<string, StereoBuffer>;
  /**
   * Donor stem types the caller deliberately chose to layer (e.g. `drums`).
   * Empty/absent means the default composition: vocal donor over the
   * instrumental bed only, with no second rhythm section.
   */
  layerStemTypes?: readonly string[];
  sampleRate: number;
  /**
   * Mix-bus controls. Defaults are the conservative production values; a
   * caller may disable balance matching or limiting only for a controlled
   * A/B render.
   */
  mix?: {
    matchVocalLoudness?: boolean;
    limit?: boolean;
    /**
     * How the bed is ducked under the vocal.
     *
     * - `"vocal"` (default): the duck follows the vocal's own level, so the
     *   bed only gives way where something is actually sung.
     * - `"plan"`: the duck follows the plan's segment window instead, so
     *   the bed stays down for the whole segment. This is the behaviour
     *   before the vocal-driven duck and is kept only so a controlled A/B
     *   render can reproduce it exactly.
     */
    duck?: "vocal" | "plan";
  };
};

/** Donor stem gains when a caller explicitly layers one over the bed. */
const DONOR_LAYER_GAIN = 0.6;

function trapezoidGain(atMs: number, startMs: number, endMs: number, fadeInMs: number, fadeOutMs=fadeInMs): number {
  if (atMs < startMs || atMs > endMs) return 0;
  const into = atMs - startMs;
  const remaining = endMs - atMs;
  if (into < fadeInMs) return into / fadeInMs;
  if (remaining < fadeOutMs) return remaining / fadeOutMs;
  return 1;
}

/** Mix the plan: bed (ducked under vocals) + stretched/pitched vocal
 *  segments with trapezoid fades, then a measured mix bus.
 *
 *  Composition rule (the product default): the vocal donor supplies the
 *  vocal and the instrumental bed supplies drums, bass and everything else.
 *  Donor stems are only summed when the caller names them in
 *  `layerStemTypes`, and each one is offset to the planned vocal entry so a
 *  late-entering vocal never drags an unaligned second drum kit in from
 *  timeline zero.
 *
 *  Mix rule: the vocal is gain-matched to the bed's measured loudness and
 *  the sum is scaled into headroom and passed through the existing
 *  stereo-linked true-peak limiter. Nothing is hard-clipped. */
/** Shared render/save timeline for a chosen donor instrumental role. Full
 * Length repeats the shorter role from its own source zero, without resetting
 * the other roles or cutting the longer performance. A repeat is a source
 * wrap, not evidence that its seam is a measured musical downbeat. */
export function planDonorLayerPasses(plan: MashupPlan, sourceDurationMs: number, role?: string): Array<{
  timelineStartMs: number; sourceOffsetMs: number; durationMs: number;
  fadeInMs: number; fadeOutMs: number; map: LocalTempoMap;
}> {
  const first = plan.segments[0];
  const full = plan.alignmentStrategy === "full-length";
  const passes: Array<{
    timelineStartMs: number; sourceOffsetMs: number; durationMs: number;
    fadeInMs: number; fadeOutMs: number; map: LocalTempoMap;
  }> = [];
  let at = full && role ? plan.donorRoleEntries?.[role]?.timelineStartMs ?? first?.mashupStartMs ?? 0 : first?.mashupStartMs ?? 0;
  let sourceOffsetMs = first?.vocalsFromMs ?? 0;
  while (at < plan.durationMs) {
    const map = donorClipTempoMap(sourceDurationMs - sourceOffsetMs,
      plan.durationMs - at, plan.vocalsStretchRatio,
      passes.length === 0 ? first?.localTempoMap : undefined);
    if (!map) break;
    const durationMs = Math.min(plan.durationMs - at, Math.round(map.points.at(-1)!.outputMs));
    if (durationMs <= 0) break;
    const more = full && at + durationMs < plan.durationMs;
    // De-click only the wrapping edge. Normal non-full-length behavior stays
    // unchanged; both paths use the same per-pass source/time map.
    passes.push({ timelineStartMs: at, sourceOffsetMs, durationMs, map,
      fadeInMs: full && passes.length > 0 ? Math.min(20, Math.floor(durationMs / 2)) : 0,
      fadeOutMs: more ? Math.min(20, Math.floor(durationMs / 2)) : 0 });
    if (!full) break;
    at += durationMs;
    sourceOffsetMs = 0;
  }
  return passes;
}

/** One exact vocal preparation function for both the automatic delivery
 * gate and the production mixer. A proposed split cannot pass by evaluating
 * an idealized map while the renderer produces a different performance. */
export function prepareMashupVocalSegment(source:Float32Array,segment:MashupSegment,sampleRate:number,ratio:number,pitch:number):StereoBuffer {
    const fromFrame = Math.max(0, Math.round((segment.vocalsFromMs / 1000) * sampleRate) * 2);
    const toFrame = Math.min(source.length, Math.max(fromFrame, Math.round((segment.vocalsToMs / 1000) * sampleRate) * 2));
    const span = source.slice(fromFrame, toFrame);
    if (span.length === 0) {
      return new Float32Array(0);
    }
    let stretched: StereoBuffer;
    if (segment.localTempoMap) {
      const inputFrames = span.length / 2;
      const outputFrames = Math.max(1, Math.round(
        segment.localTempoMap.points.at(-1)!.outputMs * sampleRate / 1000,
      ));
      const timeMap: TimeStretchMapPoint[] = segment.localTempoMap.points.map((point) => ({
        outputFrame: Math.round(point.outputMs * sampleRate / 1000),
        inputFrame: Math.round(point.sourceMs * sampleRate / 1000),
      }));
      timeMap[0] = { outputFrame: 0, inputFrame: 0 };
      timeMap[timeMap.length - 1] = { outputFrame: outputFrames, inputFrame: inputFrames };
      stretched = timeStretch(span, outputFrames / inputFrames, sampleRate, timeMap);
    } else {
      stretched = timeStretch(span, ratio, sampleRate);
    }
    return pitchShift(stretched, pitch, sampleRate);
}

export function renderMashupWithBus(
  plan: MashupPlan,
  input: MashupPcmInput,
): { pcm: StereoBuffer; mix: MashupMixResult; gainRecipe: {
  vocalGain: number; donorLayerGain: number; duckDepth: number;
  duckCurve: ReturnType<typeof buildMashupDuckCurve> | null;
} } {
  const { sampleRate } = input;
  const totalFrames = Math.max(1, Math.round((plan.durationMs / 1000) * sampleRate));
  const summed = new Float32Array(totalFrames * 2);

  const bedPcm = plan.bedStretchRatio && Math.abs(plan.bedStretchRatio - 1) > 0.001
    ? input.bedStems?.length
      ? (() => {
        const backingFrames = plan.backingLoopMs ? Math.max(1, Math.round(plan.backingLoopMs * sampleRate / 1000)) : totalFrames;
        const output = new Float32Array(backingFrames * 2);
        for (const stem of input.bedStems) {
          const frames = stem.length / 2;
          const stretched = timeStretch(stem, backingFrames / frames, sampleRate, [
            { inputFrame: 0, outputFrame: 0 },
            { inputFrame: Math.round(frames / 2), outputFrame: Math.round(backingFrames / 2) },
            { inputFrame: frames, outputFrame: backingFrames },
          ]);
          for (let index = 0; index < Math.min(output.length, stretched.length); index++) {
            output[index] += stretched[index]!;
          }
        }
        return output;
      })()
      : timeStretch(input.bed, plan.bedStretchRatio, sampleRate)
    : input.bed;
  const balance = input.mix?.matchVocalLoudness === false
    ? null
    : planMashupBalance({ vocals: input.vocals, bed: bedPcm, sampleRate });
  const vocalGain = balance === null ? 1 : 10 ** (balance.vocalGainDb / 20);

  // Prepared vocal segments (stretched once, then pitched once each).
  const prepared = plan.segments.map(segment=>({segment,pcm:prepareMashupVocalSegment(input.vocals,segment,sampleRate,plan.vocalsStretchRatio,plan.vocalsPitchSemitones)}));

  // Deliberately layered donor stems only. Everything else in the donor's
  // separation run stays out of the mix; the bed already carries those roles.
  const layerTypes = new Set((input.layerStemTypes ?? []).map((type) => String(type)));
  const preparedStems: Array<{ type: string; pcm: StereoBuffer; offsetFrames: number; sourceLeadMs: number; fadeInFrames: number; fadeOutFrames: number }> = [];
  if (input.stems && layerTypes.size > 0) {
    for (const [stemName, rawStemBuffer] of input.stems) {
      if (!stemName.startsWith("donor_")) continue;
      const type = stemName.slice("donor_".length);
      if (!layerTypes.has(type)) continue;
      // A donor stem must be musically co-located with the vocal it
      // accompanies. Two corrections, not one:
      //
      //   1. the donor's *own* source offset is dropped, so the stem starts
      //      where the vocal phrase starts rather than at its file's timeline
      //      zero (which for a late-entering part is silence or the wrong bar);
      //   2. the remaining audio follows the session tempo map.
      //
      // Without (1) a late-entering phrase drags 2.5 s of donor instrumental in
      // ahead of it; without (2) the layer drifts against the bed within a bar.
      const full = plan.alignmentStrategy === "full-length";
      const rawDurationMs = rawStemBuffer.length / 2 / sampleRate * 1000;
      const passes = planDonorLayerPasses(plan, full ? Math.round(rawDurationMs) : rawDurationMs, type);
      // Reuse a full repeated pass rather than time-stretching its audio every
      // time it appears. A clipped final pass has a different map and cache key.
      const cache = new Map<string, StereoBuffer>();
      for (const pass of passes) {
        const from = Math.round(pass.sourceOffsetMs / 1000 * sampleRate) * 2;
        const trimmed = rawStemBuffer.subarray(Math.min(from, rawStemBuffer.length));
        const key = JSON.stringify([pass.sourceOffsetMs, pass.map.points]);
        let pcm = cache.get(key);
        if (!pcm) {
          const inputFrames = Math.min(trimmed.length / 2,
            Math.round(pass.map.points.at(-1)!.sourceMs / 1000 * sampleRate));
          const outputFrames = Math.max(1,
            Math.round(pass.map.points.at(-1)!.outputMs / 1000 * sampleRate));
          if (inputFrames <= 0) continue;
          const timeMap: TimeStretchMapPoint[] = pass.map.points.map((point) => ({
            outputFrame: Math.round(point.outputMs / 1000 * sampleRate),
            inputFrame: Math.round(point.sourceMs / 1000 * sampleRate),
          }));
          timeMap[0] = { outputFrame: 0, inputFrame: 0 };
          timeMap[timeMap.length - 1] = { outputFrame: outputFrames, inputFrame: inputFrames };
          pcm = timeStretch(trimmed.subarray(0, inputFrames * 2),
            outputFrames / inputFrames, sampleRate, timeMap);
          const fittedPitch = full ? (type === "bass" ? plan.donorBassFit?.pitchSemitones : plan.donorInstrumentFits?.[type]?.pitchSemitones) : 0;
          if (fittedPitch && ["bass","other","guitar","piano"].includes(type)) {
            pcm = pitchShift(pcm, fittedPitch, sampleRate);
          }
          cache.set(key, pcm);
        }
        const offsetFrames = Math.max(0, Math.round(pass.timelineStartMs / 1000 * sampleRate));
        preparedStems.push({ type, pcm, offsetFrames, sourceLeadMs: pass.sourceOffsetMs,
          fadeInFrames: Math.round(pass.fadeInMs * sampleRate / 1000),
          fadeOutFrames: Math.round(pass.fadeOutMs * sampleRate / 1000) });
      }
    }
  }

  // The bed ducks under the VOCAL, not under the plan's segment window. A
  // plan segment is a time range; a real vocal is loud in places and silent
  // in others, and ducking the bed across the whole range scoops the
  // instrumental out of every rest, breath and count-in. The curve is built
  // from the vocal as the mix will play it — see mashup-duck.ts.
  //
  // `mix.duck: "plan"` reproduces the previous, plan-driven duck exactly;
  // it exists so a controlled A/B render can measure the difference.
  const planDrivenDuck = input.mix?.duck === "plan";
  const duckCurve = planDrivenDuck
    ? null
    : buildMashupDuckCurve(
      prepared.map(({ segment, pcm }) => ({
        startFrame: plan.alignmentStrategy==="full-length"
          ? Math.round(segment.mashupStartMs * sampleRate / 1000)
          : Math.round((segment.mashupStartMs / 1000) * sampleRate),
        pcm,
        gainAt: (frame: number) => trapezoidGain(
          (frame / sampleRate) * 1000,
          segment.mashupStartMs,
          segment.mashupEndMs,
          segment.fadeInMs??segment.crossfadeMs,
          segment.fadeOutMs??segment.crossfadeMs,
        ),
      })),
      totalFrames,
      sampleRate,
    );

  const decodedBedFrames = Math.floor(bedPcm.length / 2);
  const plannedLoopFrames = plan.backingLoopMs ? Math.round(plan.backingLoopMs * sampleRate / 1000) : null;
  // The editable timeline rounds source lengths to milliseconds. At a
  // restart, sub-millisecond differences between the decoded tail and the
  // persisted clip must not accumulate into an offset on every repeat.
  // Only normalize the <=1ms source rounding of a native Full Length bed.
  const bedFrames = Math.min(totalFrames,
    plan.alignmentStrategy==="full-length"&&!plan.bedStretchRatio&&plannedLoopFrames!==null
    &&Math.abs(plannedLoopFrames-decodedBedFrames)<=Math.ceil(sampleRate/1000)
      ?plannedLoopFrames:decodedBedFrames);
  const preparedStarts=prepared.map(({segment})=>Math.round(segment.mashupStartMs*sampleRate/1000));
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const atMs = (frame / sampleRate) * 1000;

    // Bed gain: 1.0, ducked by the vocal's own level.
    let duck: number;
    if (duckCurve) {
      duck = duckDepthAt(duckCurve, frame);
    } else {
      duck = 0;
      for (const { segment } of prepared) {
        duck = Math.max(duck, trapezoidGain(atMs, segment.mashupStartMs, segment.mashupEndMs, segment.fadeInMs??segment.crossfadeMs, segment.fadeOutMs??segment.crossfadeMs));
      }
    }
    const bedGain = 1 - DUCK_DEPTH * duck;

    let left = 0;
    let right = 0;
    if (frame < bedFrames || (plan.backingLoopMs && bedFrames > 0)) {
      const sourceFrame = frame % bedFrames;
      const fadeFrames = Math.max(1, Math.round(sampleRate * 0.02));
      const wrapEdge = plan.backingLoopMs
        ? Math.min(1, frame >= bedFrames ? sourceFrame / fadeFrames : 1,
          frame - sourceFrame + bedFrames < totalFrames ? (bedFrames - sourceFrame) / fadeFrames : 1)
        : 1;
      left = (bedPcm[sourceFrame * 2] ?? 0) * bedGain * wrapEdge;
      right = (bedPcm[sourceFrame * 2 + 1] ?? 0) * bedGain * wrapEdge;
    }

    for (let i=0;i<prepared.length;i++) {
      const {segment,pcm}=prepared[i]!;
      const gain = trapezoidGain(atMs, segment.mashupStartMs, segment.mashupEndMs, segment.fadeInMs??segment.crossfadeMs, segment.fadeOutMs??segment.crossfadeMs);
      if (gain <= 0) continue;
      // A half-sample entry must round once, not independently for each
      // output frame (floating-point subtraction otherwise skips/reuses samples).
      const vocalFrame = plan.alignmentStrategy==="full-length"
        ?frame-preparedStarts[i]!
        :Math.round(((atMs - segment.mashupStartMs) / 1000) * sampleRate);
      if (vocalFrame < 0 || vocalFrame * 2 + 1 >= pcm.length) continue;
      left += pcm[vocalFrame * 2]! * gain * vocalGain;
      right += pcm[vocalFrame * 2 + 1]! * gain * vocalGain;
    }

    for (const { pcm: stemBuffer, offsetFrames, fadeInFrames, fadeOutFrames } of preparedStems) {
      const stemFrame = frame - offsetFrames;
      if (stemFrame < 0 || stemFrame * 2 + 1 >= stemBuffer.length) continue;
      const wrapGain = Math.min(1, fadeInFrames > 0 ? stemFrame / fadeInFrames : 1,
        fadeOutFrames > 0 ? (stemBuffer.length / 2 - stemFrame) / fadeOutFrames : 1);
      const stemGain = DONOR_LAYER_GAIN * (1 - DUCK_DEPTH * duck) * wrapGain;
      left += stemBuffer[stemFrame * 2]! * stemGain;
      right += stemBuffer[stemFrame * 2 + 1]! * stemGain;
    }

    // No clamp here: the mix bus limits the summed signal properly.
    summed[frame * 2] = left;
    summed[frame * 2 + 1] = right;
  }

  const gainRecipe = { vocalGain, donorLayerGain: DONOR_LAYER_GAIN, duckDepth: DUCK_DEPTH, duckCurve };
  if (input.mix?.limit === false) {
    // Controlled A/B render: no attenuation and no ceiling, so a comparison
    // can attribute a difference to composition rather than to limiting.
    const pcm = Float32Array.from(summed);
    const fullTruePeak = pcm.length / 2 / sampleRate <= FULL_TRUE_PEAK_MAX_SECONDS;
    const stage = measureMashupMixStage(pcm, sampleRate, { fullTruePeak });
    return {
      pcm,
      gainRecipe,
      mix: {
        pcm,
        balance: balance ?? unmeasuredBalance("Loudness matching was disabled for this render."),
        preLimit: stage,
        postLimit: stage,
        staticGainDb: 0,
        postTruePeakMeasured: fullTruePeak,
        limiter: { ceiling: MASHUP_LIMITER_CEILING, delayFrames: 0, applied: false },
      },
    };
  }

  const finished = finishMashupMix({ summed, sampleRate });
  return {
    pcm: finished.pcm,
    gainRecipe,
    mix: { ...finished, balance: balance ?? unmeasuredBalance("Loudness matching was disabled for this render.") },
  };
}

/** Plan-and-render entry point retained for existing callers: exactly the
 *  production mix bus, PCM only. */
export function renderMashup(plan: MashupPlan, input: MashupPcmInput): StereoBuffer {
  return renderMashupWithBus(plan, input).pcm;
}

// ---------------------------------------------------------------------------
// Song extension — loop a section to lengthen a song (bar-aligned)
// ---------------------------------------------------------------------------

export type ExtensionPlan = {
  engine: typeof MASHUP_PLANNER_ENGINE;
  /** The section being looped. */
  section: MashupSection;
  /** How many extra plays of the section are appended. */
  repeats: number;
  /** Bar-aligned crossfade between the original end and each loop (ms). */
  crossfadeMs: number;
  durationMs: number;
  rationale: string[];
};

/** Plan an extension by looping a song section (default: the last chorus).
 *  The original audio is never cut — loops are appended at the section end. */
export function planSongExtension(
  source: MashupSourceProfile,
  options: { sectionLabel?: string; repeats?: number } = {},
): ExtensionPlan | null {
  const repeats = Math.max(1, Math.min(8, options.repeats ?? 2));
  const wanted = options.sectionLabel;
  const candidates = source.sections.filter((section) =>
    wanted === undefined ? !isIntro(section.label) : section.label.toLowerCase().includes(wanted.toLowerCase()),
  );
  const section = (candidates.length > 0 ? candidates[candidates.length - 1] : null) ?? source.sections[source.sections.length - 1] ?? null;
  if (section === null) return null;

  const barMs = source.bpm !== null && source.bpm > 0 ? (240_000 / source.bpm) : 0;
  const crossfadeMs = barMs > 0 ? Math.min(Math.round(barMs / 2), 1000) : 500;
  const loopMs = Math.max(0, section.endMs - section.startMs);
  const rationale = [
    `extending “${section.label}” (${(section.startMs / 1000).toFixed(1)}s–${(section.endMs / 1000).toFixed(1)}s) by ${repeats} more play${repeats === 1 ? "" : "s"}`,
    `loops append at ${(section.endMs / 1000).toFixed(1)}s with ${(crossfadeMs / 1000).toFixed(2)}s bar-aligned crossfades`,
    "the original audio is untouched — the extension is additive",
  ];
  return {
    engine: MASHUP_PLANNER_ENGINE,
    section,
    repeats,
    crossfadeMs,
    durationMs: section.endMs + loopMs * repeats + (barMs > 0 ? barMs : 1000),
    rationale,
  };
}

/** Render an extension: original (fading out as the loops take over) +
 *  crossfaded extra plays of the section, bar-length tail. */
export function renderSongExtension(
  plan: ExtensionPlan,
  pcm: StereoBuffer,
  sampleRate: number,
): StereoBuffer {
  const totalFrames = Math.max(1, Math.round((plan.durationMs / 1000) * sampleRate));
  const out = new Float32Array(totalFrames * 2);
  const sourceFrames = Math.floor(pcm.length / 2);

  const sectionFrom = Math.round((plan.section.startMs / 1000) * sampleRate);
  const sectionMs = plan.section.endMs - plan.section.startMs;
  const sectionFrames = Math.max(1, Math.round((sectionMs / 1000) * sampleRate));
  const sectionEndMs = plan.section.endMs;

  for (let frame = 0; frame < totalFrames; frame += 1) {
    const atMs = (frame / sampleRate) * 1000;

    // Original pass: full gain until the section ends, then a short fade as
    // the first loop takes over. Anything past the plan is simply not used.
    if (frame < sourceFrames) {
      const originalGain = atMs <= sectionEndMs
        ? 1
        : Math.max(0, 1 - (atMs - sectionEndMs) / plan.crossfadeMs);
      out[frame * 2] += pcm[frame * 2] * originalGain;
      out[frame * 2 + 1] += pcm[frame * 2 + 1] * originalGain;
    }

    // Loop passes: each begins where the previous material ends, fading in
    // over crossfadeMs and out over its final crossfadeMs (into the next
    // loop or the outro bar).
    if (atMs >= sectionEndMs) {
      const loopIndex = Math.floor((atMs - sectionEndMs) / sectionMs);
      if (loopIndex < plan.repeats) {
        const loopStartMs = sectionEndMs + loopIndex * sectionMs;
        const loopEndMs = loopStartMs + sectionMs;
        const fadeIn = Math.min(1, (atMs - loopStartMs) / plan.crossfadeMs);
        const fadeOut = Math.min(1, (loopEndMs - atMs) / plan.crossfadeMs);
        const gain = Math.min(fadeIn, fadeOut);
        const sourceFrame = sectionFrom + (frame - Math.round((loopStartMs / 1000) * sampleRate));
        if (sourceFrame >= 0 && sourceFrame < sectionFrames && sourceFrame < sourceFrames) {
          out[frame * 2] += pcm[sourceFrame * 2] * gain;
          out[frame * 2 + 1] += pcm[sourceFrame * 2 + 1] * gain;
        }
      }
    }

    out[frame * 2] = Math.max(-1, Math.min(1, out[frame * 2]));
    out[frame * 2 + 1] = Math.max(-1, Math.min(1, out[frame * 2 + 1]));
  }
  return out;
}
