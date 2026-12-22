/**
 * Phrase-level analysis and fit.
 *
 * The question this module answers: *is this vocal phrase sitting where the
 * singer meant it to sit against this backing, and if not, what bounded
 * move would put it there?*
 *
 * It is deliberately separate from the Instant Mashups planner, the mix bus
 * and the Studio renderer. It measures, classifies and recommends; it never
 * renders, never plans a mashup and never touches a route.
 *
 * The public surface is:
 *
 *   fitPhraseToBacking(input, options) → PhraseFitReport
 *
 * and the report carries the vocal analysis, the backing's grid, a
 * verdict and the evidence for every phrase, and a ranked list of bounded
 * recommendations. No audio is produced or modified.
 */

export {
  fitPhraseToBacking,
  DEFAULT_FIT_OPTIONS,
  prepareBacking,
  groupsOfPhrase,
  nearestBeatIndex,
  signedDeviation,
} from "./fit.ts";

export {
  analyseVocal,
  vocalLevelDbAt,
  DEFAULT_VOCAL_OPTIONS,
} from "./analysis.ts";
export type { VocalAnalysisOptions } from "./analysis.ts";

export {
  buildBackingGrid,
  detectBackingAccents,
  detectBackingOnsets,
  detectHarmonicChanges,
  estimateOnsetTempo,
  GRID_ANALYSIS_RATE,
} from "./grid.ts";
export type { BackingOnsets } from "./grid.ts";

export {
  asMono,
  envelopeAt,
  envelopeMean,
  envelopePeak,
  envelopePercentile,
  fftInPlace,
  frameIndexAt,
  frameTimeMs,
  resampleTo,
  rmsEnvelope,
  spectralFluxEnvelope,
  stereoToMono,
  toDb,
} from "./signal.ts";
export type { Envelope } from "./signal.ts";

export {
  buildControls,
  controlById,
  controlToInput,
  CONTROL_SAMPLE_RATE,
} from "./controls.ts";
export type { PhrasingControl } from "./controls.ts";

export type {
  BackingAccent,
  BackingGrid,
  GapKind,
  HarmonicChange,
  PhraseFitEvidence,
  PhraseFitInput,
  PhraseFitOptions,
  PhraseFitReport,
  PhraseTimingRecommendation,
  PhraseVerdict,
  PhrasingDiagnostics,
  VocalAnalysis,
  VocalGap,
  VocalGroup,
  VocalGroupKind,
  VocalPhrase,
} from "./types.ts";
