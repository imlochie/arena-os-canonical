/**
 * Public types for the phrase-level analysis and fit module.
 *
 * The module answers one question: *is this vocal phrase sitting where the
 * singer meant it to sit against this backing, and if not, what bounded
 * move would put it there?*
 *
 * It never returns modified audio. It returns measurements, a
 * classification, and ranked recommendations with source and target bounds,
 * so the caller that owns the musical decision (Mote's arrangement work)
 * can act on them with its own judgement.
 */

/** How a run of vocal sound relates to the phrase around it. */
export type VocalGroupKind =
  /** A short attack that anticipates the group it leads into. */
  | "pickup"
  /** A held note — one delivery carried across a beat or more. */
  | "sustained"
  /** An ordinary attacked note. */
  | "note"
  /** The last group of a phrase, before a genuine rest. */
  | "phrase-ending";

/** What a silence between two vocal groups actually is. */
export type GapKind =
  /** Too short to be a rest: a consonant, a breath inside a word. */
  | "breath"
  /** A real pause inside the phrase, shorter than a phrase boundary. */
  | "pause"
  /** A genuine rest: the phrase ends here. */
  | "rest";

/** A contiguous run of vocal sound above the voicing threshold. */
export type VocalGroup = {
  index: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  kind: VocalGroupKind;
  /** Attack positions inside this group, in ms. The first is the group's start. */
  attackTimesMs: number[];
  /** Median level of the group in dBFS, used to judge sustain and prominence. */
  levelDb: number;
  /** 0..1 — how clearly the group reads as sustained rather than attacked. */
  sustainScore: number;
  /** 0..1 — how clearly the group reads as a pickup of the next one. */
  pickupScore: number;
  /** True when the group's internal structure must not be disturbed. */
  articulationProtected: boolean;
};

/** A silence between two vocal groups. */
export type VocalGap = {
  index: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  kind: GapKind;
};

/** One vocal phrase: a run of groups bounded by genuine rests. */
export type VocalPhrase = {
  index: number;
  startMs: number;
  endMs: number;
  durationMs: number;
  groupIndices: number[];
  attackTimesMs: number[];
  /** The rest that closes this phrase, if any. */
  trailingRestMs: number;
  /** The rest that opens this phrase, if any. */
  leadingRestMs: number;
  /** Number of attacks the phrase contains. */
  attackCount: number;
  /** True when a harmonic change falls inside the phrase. */
  crossesHarmonicChange: boolean;
};

/** A strong attack in the backing, with its measured strength. */
export type BackingAccent = {
  timeMs: number;
  /** 0..1 — the accent's strength relative to the backing's own onsets. */
  strength: number;
  /** True when the accent sits on the local downbeat. */
  onDownbeat: boolean;
};

/** The backing's local metrical grid. */
export type BackingGrid = {
  /** Beat positions in ms, locally re-timed. */
  beatTimesMs: number[];
  /** Estimated local tempo per beat, ms. */
  beatPeriodMs: number;
  /** Overall confidence 0..1. */
  confidence: number;
  /** True when the backing tempo is not constant over the span. */
  variableTempo: boolean;
  /** How much the local tempo drifts, in ms per beat. */
  tempoDriftMsPerBeat: number;
  /** Number of beats the grid covers. */
  beatCount: number;
  /** Which beat of the bar carries the downbeat. */
  downbeatIndex: number;
};

/** A harmonic change in the backing. */
export type HarmonicChange = {
  timeMs: number;
  /** "supplied" when the caller passed a harmony timeline, "detected" otherwise. */
  source: "supplied" | "detected";
  label?: string;
};

/** Everything the module measured about the vocal. */
export type VocalAnalysis = {
  groups: VocalGroup[];
  gaps: VocalGap[];
  phrases: VocalPhrase[];
  durationMs: number;
  /** 0..1 — how much of the track is voiced. */
  voicedRatio: number;
  /** Number of attacks detected. */
  attackCount: number;
  /** The vocal's level envelope in dBFS, one value per frame. */
  levelEnvelopeDb: Float32Array;
  /** Milliseconds per frame of the level envelope. */
  levelFrameMs: number;
  /** Milliseconds at the centre of frame 0 of the level envelope. */
  levelOriginMs: number;
  /** The level above which the vocal counts as sounding. */
  voicingThresholdDb: number;
};

/** Why a phrase was judged the way it was. */
export type PhraseVerdict =
  /** The phrase sits where the singer meant it to. */
  | "aligned"
  /** The phrase is deliberately off the grid — syncopation, a push, a pickup. */
  | "rhythmic-intent"
  /** The phrase is off the grid in a way that does not belong to the style. */
  | "misplaced"
  /** The phrase's internal timing is scattered rather than placed. */
  | "timing-scatter"
  /** The phrase is compressed: the singer is rushing. */
  | "rushed"
  /** The phrase is pushed up against the backing's accents. */
  | "crowded"
  /** There is not enough evidence to say anything. */
  | "insufficient-evidence";

/** The measurements behind a verdict. */
export type PhraseFitEvidence = {
  /** Median signed distance from the vocal attacks to the local grid, ms. */
  medianDeviationMs: number;
  /** Spread of the attack deviations, ms. */
  deviationSpreadMs: number;
  /** The phrase's inter-onset total against the grid duration it spans. */
  compressionRatio: number | null;
  /** Smallest gap between a vocal attack and the next backing accent, ms. */
  nearestAccentGapMs: number | null;
  /** Drift of the deviation across the phrase, ms per attack. */
  driftMsPerAttack: number | null;
  /** True when the deviations land on a subdivision of the grid. */
  metricOffset: boolean;
  /** The subdivision the deviations land on, in beats (0 = on the grid). */
  metricOffsetBeats: number;
  /** How different this phrase's phase is from its neighbours'. */
  neighbourPhaseDeltaMs: number | null;
  /** True when the backing grid was reliable enough to judge against. */
  gridUsable: boolean;
  /** How many of the backing's downbeats fall inside the phrase. */
  downbeatsInPhrase: number;
  /** How many of those downbeats the vocal covers without landing on them. */
  maskedDownbeats: number;
  /** The loudest vocal level at a masked downbeat, dBFS. */
  maskedLevelDb: number | null;
};

/** A bounded, explainable timing recommendation. */
export type PhraseTimingRecommendation = {
  id: string;
  /** 1 = most important. */
  rank: number;
  kind: "shift-phrase" | "relax-phrase";
  verdict: PhraseVerdict;
  /** 0..1 */
  confidence: number;
  /** 0..1 — how much the phrase needs to move. */
  severity: number;
  /** One line a human can act on. */
  reason: string;
  /** The measurements the recommendation rests on. */
  evidence: string[];
  /** The vocal span the recommendation covers. */
  source: { startMs: number; endMs: number };
  /** Where that span should sit. */
  target: { startMs: number; endMs: number };
  /** The signed move, in ms. Positive = later. */
  shiftMs: number;
  /** The bounds the move was clamped to. */
  bounds: { minShiftMs: number; maxShiftMs: number };
  /** Why this move keeps the delivery intact. */
  preserves: {
    /** The move shifts a whole phrase: no note is split, no syllable quantised. */
    articulation: string;
    /** Rest and pause positions move with the phrase; none is inserted or removed. */
    pauses: string;
  };
};

/** What the module could and could not determine. */
export type PhrasingDiagnostics = {
  /** False when the backing has no usable metrical grid. */
  gridUsable: boolean;
  /** Why the grid is unusable, when it is. */
  gridReason: string | null;
  /** False when the vocal has no usable material. */
  vocalUsable: boolean;
  /** How many phrases were examined. */
  phraseCount: number;
  /** Wall-clock cost of the analysis, ms. */
  durationMs: number;
  /** Sample rate the analysis ran at. */
  analysisSampleRate: number;
};

/** The module's whole answer for one vocal against one backing. */
export type PhraseFitReport = {
  vocal: VocalAnalysis;
  backing: {
    grid: BackingGrid | null;
    accents: BackingAccent[];
    harmonicChanges: HarmonicChange[];
  };
  /** One entry per phrase, in time order. */
  phrases: Array<{
    phrase: VocalPhrase;
    verdict: PhraseVerdict;
    evidence: PhraseFitEvidence;
    /** What the verdict means, and what — if anything — would fix it. */
    advice: string;
  }>;
  /** Ranked recommendations. Empty when the phrases are already where they belong. */
  recommendations: PhraseTimingRecommendation[];
  diagnostics: PhrasingDiagnostics;
};

/** The module's inputs. */
export type PhraseFitInput = {
  /** The isolated vocal. Mono unless `channels` says otherwise. */
  vocal: Float32Array;
  /** The backing (instrumental). Mono unless `channels` says otherwise. */
  backing: Float32Array;
  /** Sample rate of both signals. */
  sampleRate: number;
  /** How many channels the buffers hold. 1 (the default) or 2 interleaved. */
  channels?: number;
  /** An explicit backing beat grid, when the caller already has one. */
  beatGridMs?: number[] | null;
  /** An explicit tempo, when the caller already has one. */
  bpm?: number | null;
  /** An explicit harmony timeline for the backing. */
  harmonyEvents?: Array<{ startMs: number; endMs?: number; label?: string }> | null;
};

/** Tuning knobs. The defaults are what the controls were tuned against. */
export type PhraseFitOptions = {
  /** A silence at least this long closes a phrase. */
  phraseGapMs?: number;
  /** A silence shorter than this is a breath, not a pause. */
  breathGapMs?: number;
  /** A group at most this long can be a pickup. */
  pickupMaxMs?: number;
  /** A group at least this long can be sustained. */
  sustainedMinMs?: number;
  /** The largest move the module will recommend, in ms. */
  maxShiftMs?: number;
  /** The largest fraction of a phrase's duration the module will move. */
  maxShiftRatio?: number;
  /** Deviations closer to a subdivision than this count as metric. */
  metricToleranceMs?: number;
  /** A phrase whose phase differs from its neighbours by this much is isolated. */
  isolationMs?: number;
  /** Compression below this ratio reads as rushing. */
  compressionThreshold?: number;
  /** Minimum gap to a backing accent before a phrase reads as crowded. */
  crowdWindowMs?: number;
  /** How far below the phrase's peak the vocal may be and still cover an accent. */
  maskLevelWindowDb?: number;
  /** How much the deviations must drift per attack before a phrase reads as rushed. */
  rushDriftMsPerAttack?: number;
};
