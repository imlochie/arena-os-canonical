import {fitStructuredFusedBass} from "@workspace/arena/lib/waveyard/studio/native-structured-bass-fit";
import {inspectNativeDrumRoleContrast,drumRoleContrastNotice,inspectMappedDrumSourceActivity,mappedDrumSourceActivityNotice} from "@workspace/arena/lib/waveyard/studio/native-drum-role-contrast";
import {fitNativeStructuredRhythm} from "@workspace/arena/lib/waveyard/studio/native-structured-rhythm-fit";
import {validateNativeStructuredRhythm} from "@workspace/arena/lib/waveyard/studio/native-structured-rhythm-geometry";
import {proposeNativeDrumLeadIn} from "@workspace/arena/lib/waveyard/studio/native-drum-lead-in";
import {nativeRhythmIntroLanes,validNativeDrumLeadIn,type NativeRhythmIntroSupport} from "@workspace/arena/lib/waveyard/studio/native-rhythm-intro-geometry";
import {nativeRhythmIntroAutomation} from "@workspace/arena/lib/waveyard/studio/native-rhythm-intro-support";
import {fitNativeRepeatedDrumPocket} from "@workspace/arena/lib/waveyard/studio/native-repeated-drum-pocket";
import {deriveNativePercussionBank} from "@workspace/arena/lib/waveyard/studio/native-percussion-bank-repair";
import {PERCUSSION_REPAIR_JOB_TYPE,publishNativePercussionBank} from "./native-percussion-bank-publication";
import {fitNativeInstrumentSpectral} from "@workspace/arena/lib/waveyard/studio/native-instrument-spectral-fit";
import {fitNativeSelectedInstrumentClock,type SelectedInstrumentPreparedPhaseFailure} from "@workspace/arena/lib/waveyard/studio/native-selected-instrument-clock";
import {describeSelectedInstrumentClockUnsupportedGeometry} from "@workspace/arena/lib/waveyard/studio/native-selected-instrument-clock-geometry";
import {fitNativeInstrumentPocket} from "@workspace/arena/lib/waveyard/studio/native-instrument-pocket";
import {fitNativeRawTripletGridAlternative} from "@workspace/arena/lib/waveyard/studio/native-melodic-raw-grid";
import {fitNativeInstrumentRate,measureInstrumentPhysicalWitness,type InstrumentPhysicalWitness} from "@workspace/arena/lib/waveyard/studio/native-instrument-rate";
import {fitNativeTripletDrumClock} from "@workspace/arena/lib/waveyard/studio/native-triplet-drum-clock";
import {measureNativeVocalRestReview,type NativeVocalRestReview} from "@workspace/arena/lib/waveyard/studio/native-vocal-rest-review";
import {measureNativeVocalRoleCoverage,type NativeVocalRoleCoverage} from "@workspace/arena/lib/waveyard/studio/native-vocal-role-coverage";
import {chooseNativeVocalBreakdownOpening} from "@workspace/arena/lib/waveyard/studio/native-vocal-breakdown-opening";
import {verifyNativeVocalBreakdownOpening,type NativeVocalBreakdownOpeningProof} from "@workspace/arena/lib/waveyard/studio/native-vocal-breakdown-opening-geometry";
import {chooseNativeBackingRepeatCue,manualBackingRepeatCueFrames,validateNativeBackingRepeatCue} from "@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue-geometry";
import {recommendNativeBackingRepeatCue,measureNativeBackingRepeatActivity,inspectNativeBackingRepeatHarmony} from "@workspace/arena/lib/waveyard/studio/native-backing-repeat-cue";
import {chooseNativeManualVocalCue,manualVocalCueFrames,validateNativeManualVocalCue} from "@workspace/arena/lib/waveyard/studio/native-manual-vocal-cue";
import {inspectVocalGrooveOpening,validateVocalGrooveOpening,verifyGrooveOpeningPreparedVoice} from "@workspace/arena/lib/waveyard/studio/native-vocal-groove-opening";
import {chooseNativeVocalPlayOnce,validateNativeVocalPlayOnce} from "@workspace/arena/lib/waveyard/studio/native-vocal-ending-geometry";
/**
 * Mashup plan + render â€” song Ã— song (vision: "Waveyard's main goal will
 * always be making mashups").
 *
 * POST /api/waveyard/projects/[id]/mashup
 *   body: { action: "plan", vocalsSourceId, instrumentalSourceId, alignmentStrategy? }
 *         { action: "compare", vocalsSourceId, instrumentalSourceId }
 *         { action: "render", vocalsSourceId, instrumentalSourceId, alignmentStrategy? }
 *         { action: "extend", sourceAssetId, sectionLabel?, repeats? }
 *   â†’ plan: the full explained decision (tempo master, stretch, key move,
 *     segment placement, rationale, warnings). render: the mashup as a real
 *     PCM WAV (vocals stretched/pitched over the instrumental bed, ducked,
 *     crossfaded). extend: the source with a section looped to lengthen it.
 *
 * Plan and render do not alter original sources. Missing source analysis may
 * be computed and persisted; the explicit save action persists an editable
 * remix into Studio. The user's existing arrangements remain untouched.
 */


import { persistedStemEventDurationMs } from "@workspace/arena/lib/waveyard/types/musical-events";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { db } from "@workspace/db";
import {
  bassAnalyses,
  bassEvents,
  bassPitchSegments,
  drumAnalyses,
  drumEvents,
  processingJobs,
  remixClips,
  remixAutomationPoints,
  remixSessions,
  remixTracks,
  remixVersions,
  sourceAnalyses,
  sourceAssets,
  stemAssets,
} from "@workspace/db/waveyardSchema";
import { requireProjectRole, requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { checksumFile, MAX_UPLOAD_BYTES } from "@workspace/arena/lib/waveyard/audio";
import { measureStoredNativeRawBank, RAW_BANK_CAPTURE_SCOPE } from "@workspace/arena/lib/waveyard/measure/raw-bank-streaming";
import { planNativeRoleClock, fusedNativeBassPlan, NATIVE_ROLES, NATIVE_DEEP_ROLES, type NativePhysicalRole, type NativeRoleClock, type NativeRoleClockPlan, type NativeRole } from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";
import {measureSelectedVocalFrequency,createSelectedVocalFrequencyPlan} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-rate";
import { measurePulseEvidence,proposeNativeCrossPulse } from "@workspace/arena/lib/waveyard/studio/native-cross-pulse";
import {fitNativeTripletMelodicRestart} from "@workspace/arena/lib/waveyard/studio/native-melodic-triplet-restart";
import {measureNativeMelodicCrossMeter} from "@workspace/arena/lib/waveyard/studio/native-melodic-cross-meter";
import {fitNativeDrumAttackPreparation,fitNativeSelectiveHighDrumAttack} from "@workspace/arena/lib/waveyard/studio/native-drum-attack-proof";
import {describeNativeDrumPulseConflict,eligibleNativeDrumPulseConflict} from "@workspace/arena/lib/waveyard/studio/native-drum-pulse-conflict";
import {describeNativeVocalPulseConflict,eligibleNativeVocalPulseConflict,measureNativeVocalConflictFamily,measureNativeVocalConflictVoice} from "@workspace/arena/lib/waveyard/studio/native-vocal-pulse-conflict";
import {fitNativeTonalOutroFade} from "@workspace/arena/lib/waveyard/studio/native-tonal-outro";
import {nativeTonalOutroAutomation} from "@workspace/arena/lib/waveyard/studio/native-tonal-outro-geometry";
import {measureDrumBandClock,drumBandClockPreserved} from "@workspace/arena/lib/waveyard/studio/drum-band-clock-evidence";
import {fitNativeVariableDrum,type VerifiedClockOriginal} from "@workspace/arena/lib/waveyard/studio/native-variable-drum-fit";
import {fitNativeDrumEntry} from "@workspace/arena/lib/waveyard/studio/native-drum-entry";
import {fitNativeFusedBass} from "@workspace/arena/lib/waveyard/studio/native-fused-bass-fit";
import {fitNativeMeterAlias} from "@workspace/arena/lib/waveyard/studio/native-meter-alias";
import {fitSharedClockDrumRestart} from "@workspace/arena/lib/waveyard/studio/native-shared-clock-drum";
import {analysePhysicalDrumSource,fitNativeDrumPhysicalClock,type PhysicalSourcePulse} from "@workspace/arena/lib/waveyard/studio/native-drum-physical-clock";
import type {OrdinaryDeepPhysicalRateDecision} from "@workspace/arena/lib/waveyard/studio/mashup";
import {measureDeepRateWitness,selectNativeDeepPhysicalRate,type DeepRateWitness} from "@workspace/arena/lib/waveyard/studio/native-deep-physical-rate";
import {weightedPulseEnvelope,weightedPulseEnvelopeSet} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse";
import {fitNativeMelodicRestart,type NativeMelodicRestartRefusal} from "@workspace/arena/lib/waveyard/studio/native-melodic-restart";
import { fitNativeRoleHarmony } from "@workspace/arena/lib/waveyard/studio/native-role-harmony";
import { recommendNativeInstrumentAlternative } from "@workspace/arena/lib/waveyard/studio/native-instrument-alternative";
import { fitNativeCoherentRhythmGroup } from "@workspace/arena/lib/waveyard/studio/native-coherent-rhythm-group";
import {measureNativeRhythmSourceBudget,nativeRhythmSourceRefusal,type NativeRhythmSourceBudget} from "@workspace/arena/lib/waveyard/studio/native-rhythm-source-budget";
import {measureNativeHighBankFidelity} from "@workspace/arena/lib/waveyard/studio/native-high-bank-fidelity";
import {compareNativeRhythmBanks,measureNativeRawBankReconstruction,type NativeRhythmBankResult} from "@workspace/arena/lib/waveyard/studio/native-rhythm-bank-comparison";
import {measureNativeVocalBankDisagreement} from "@workspace/arena/lib/waveyard/studio/native-vocal-bank-disagreement";
import {fitNativeLocalVocal,type LocalVocalClockWitness} from "@workspace/arena/lib/waveyard/studio/native-local-vocal-fit";
import {fitWholeVocalPocket,WHOLE_VOCAL_PLACEMENT_MAX_SECONDS,WHOLE_VOCAL_REPORT_MAX_SECONDS,type WholeVocalPocketReport} from "@workspace/arena/lib/waveyard/studio/native-whole-vocal-pocket";
import {fitNativeVocalIntensity} from "@workspace/arena/lib/waveyard/studio/native-vocal-intensity-fit";
import {fitNativeFusedVocal} from "@workspace/arena/lib/waveyard/studio/native-fused-vocal-fit";
import {fitNativeDeepVocalHarmony} from "@workspace/arena/lib/waveyard/studio/native-deep-vocal-harmony";
import {fitNativeDeepBassBudget} from "@workspace/arena/lib/waveyard/studio/native-deep-bass-budget";
import {fitExtendedVocalEntry} from "@workspace/arena/lib/waveyard/studio/native-extended-vocal-entry";
import {fitNativeDeepBackingRestart,verifyDeepVocalRestartGap} from "@workspace/arena/lib/waveyard/studio/native-deep-backing-restart";
import {measureRepeatedBackingContext,repeatedBackingContextWarning} from "@workspace/arena/lib/waveyard/studio/repeated-backing-context";
import {fitNativeDeepVocalBalance,measureDeepVocalSourceEvidence,type DeepVocalBalance,type DeepVocalSourceEvidence} from "@workspace/arena/lib/waveyard/studio/native-deep-vocal-balance";
import { fitNativeRoleGroupBalance,fitNativeVocalSpace } from "@workspace/arena/lib/waveyard/studio/native-role-group-balance";
import { renderNativeRoleStaticMaster, type NativeRolePcm } from "@workspace/arena/lib/waveyard/studio/native-lead-role-render";
import {measureQuietArrangement,renderQuietArrangement} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-quiet-arrangement";
import {validateSelectedVocalQuietArrangement} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-quiet-arrangement-geometry";
import {measureSelectedVocalOutro,appendSelectedVocalOutro} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-outro";
import {createSelectedVocalQuietReplayReceipt,selectedVocalQuietReplayGeometry} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-quiet-replay-geometry";
import {createSelectedVocalQuietClipTempoMap} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import {validateSelectedVocalOutro} from "@workspace/arena/lib/waveyard/studio/native-selected-vocal-outro-geometry";
import {truePeakDb} from "@workspace/arena/lib/waveyard/mixer/meters";
import {analyseDrumTexture} from "@workspace/arena/lib/waveyard/studio/drum-texture-context";
import {measureRecurringSubdivisionFamilies,summarizeRecurringSubdivisionEvidence,compareMappedRecurringSubdivisions,type BoundRecurringSubdivisionEvidence} from "@workspace/arena/lib/waveyard/studio/groove-subdivision-context";
import { measureNativeVocalEndingRisk,recommendNativeVocalOutro } from "@workspace/arena/lib/waveyard/studio/native-vocal-ending-risk";
import {chooseStructuralVocalOutro} from "@workspace/arena/lib/waveyard/studio/native-structural-vocal-outro";
import {chooseShortNativeVocalOutro,chooseAutomaticVocalOutro,type AutomaticVocalOutroProof} from "@workspace/arena/lib/waveyard/studio/native-automatic-vocal-outro";
import {fitNativeDrumQuietTail} from "@workspace/arena/lib/waveyard/studio/native-drum-quiet-tail";
import {bindProtectedVocalTiming,bindProtectedVocalCutPredicate,type ProtectedVocalIdentity} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing";
import {makeInitialProtectedVocalTimingReceipt,protectedVocalPlanGeometry,protectedVocalInitialQuietProof} from "@workspace/arena/lib/waveyard/studio/protected-vocal-timing-plan";
import { fitNativeVocalEnding } from "@workspace/arena/lib/waveyard/studio/native-vocal-ending-fit";
import { fitNativeVocalLoopTiming } from "@workspace/arena/lib/waveyard/studio/native-vocal-loop-timing";
import { preparedRoleRanges, preparedRoleKey, PREPARED_MAX_BYTES } from "../../../../assets/prepared-role-range-cache";
import { getStorage } from "@workspace/arena/lib/waveyard/storage";
import { ensureBassAnalysis } from "@workspace/arena/lib/waveyard/bass-analysis";
import { decodeWav16, encodeWav16 } from "@workspace/arena/lib/waveyard/mixer/synth";
import { decodeSourceToStereoPcm } from "@workspace/arena/lib/waveyard/measure/pcm";
import { selectLiveTempoAnalysis } from "@workspace/arena/lib/waveyard/library/session-logic";
import { normaliseIsolatedDrumTempoEvidence } from "@workspace/arena/lib/waveyard/types/drum-analysis";
import { loadSourceProfile } from "@workspace/arena/lib/waveyard/studio/mashup-sources";
import {
  INSTRUMENTAL_BED_STEM_TYPES,
  InstrumentalBedError,
  planIndependentStemComposition,
  sumInstrumentalStems,
  type InstrumentalBedStem,
} from "@workspace/arena/lib/waveyard/studio/mashup-bed";
import {
  analyseStereoPcm,
  downsampleToAnalysisPcm,
  warpRatioForTempoCandidates,
  compareMashupAlignmentCandidates,
  MASHUP_ALIGNMENT_CANDIDATES,
  planMashup,
  planDonorLayerPasses,
  measureGrooveOpening,
  measurePhrasePocket,
  measuredIsolatedDrumPhaseGrid,
  measureBackbeatParity,
  fitFullLengthBass,
  fitFullLengthInstrument,
  fitFullLengthVocalHarmony,
  chooseJointLoopVocalPlacement,
  measureVocalBackingPitchBank,
  type HarmonicSalienceWindow,
  fitFullLengthRoleEntries,
  planSongExtension,
  renderMashupWithBus,
  renderSongExtension,
  type MashupAlignmentStrategy,
  type MashupPlan,
  type MashupSourceProfile,
  type MashupTransientEvent,
} from "@workspace/arena/lib/waveyard/studio/mashup";
import { measureFullLengthDeliveryFit } from "@workspace/arena/lib/waveyard/studio/delivery-fit";
import { makeInstantMixContract } from "@workspace/arena/lib/waveyard/studio/instant-mix-contract";
import {InstantMixRecipeCache,instantMixRecipeKey,ordinaryPreviewFingerprint,type InstantMixRecipe} from "./instant-mix-cache";
import {NativeAnalysisCache,verifiedNativeAnalysisKey,verifiedNativeMasterGainKey,cachedNativeMasterGain,verifiedVocalConflictFamilyKey,verifiedVocalConflictVoiceKey,type NativeMasterGainMetadata} from "./native-analysis-cache";
import {analyseNativeSourceClock,analyseSelectedInstrumentSourceClock,analyseSelectedInstrumentTargetClock,type SelectedInstrumentSourceClock,type SelectedInstrumentTargetClock,type NativeClockAssessment,type NativeClockMetadata} from "./native-source-clock";
import {describeNativeAuditionBank, describeNativeAuditionBanks, explicitNativeRolesMatch, nativePhysicalBankRows} from "./native-bank-identity";
import {FEEDBACK_HEADER,issueNativeDrumFeedback,feedbackSelection} from "./native-drum-feedback";
import { deliverySpaceVolumePoints, applyDeliverySpacePoints, deliveryMelodicBank } from "@workspace/arena/lib/waveyard/studio/delivery-space";
import { bedProfileFromComposition } from "@workspace/arena/lib/waveyard/studio/composition-profile";
import { retainFullLengthLeadClock } from "@workspace/arena/lib/waveyard/studio/composition-evidence";
import {measureThreeToTwoMeterAlias,type MeterAliasEvidence} from "@workspace/arena/lib/waveyard/studio/meter-alias";
import { onsetEnvelope, chromaFromPcm, detectBassAttacks, detectBassPitchSegments, detectDrumTransients, detectSpectralAttacks } from "@workspace/arena/lib/waveyard/worker-local/analysis-engine";
import {
  DESKTOP_ANALYSIS_ENGINE,
  DESKTOP_ANALYSIS_ENGINE_VERSION,
  DESKTOP_STEM_ANALYSIS_ENGINE,
  DESKTOP_STEM_ANALYSIS_ENGINE_VERSION,
} from "@workspace/arena/lib/waveyard/types/analysis-provenance";
import {
  DRUM_ANALYSIS_ENGINE,
  DRUM_ANALYSIS_ENGINE_VERSION,
  LOCAL_DRUM_ANALYSIS_ENGINE,
  LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
} from "@workspace/arena/lib/waveyard/types/drum-analysis";
import {
  bassAnalysisProvenanceReason,
  BASS_PITCH_MIN_CONFIDENCE,
  LOCAL_BASS_ANALYSIS_ENGINE,
  LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
  normaliseBassPitchSegments,
} from "@workspace/arena/lib/waveyard/types/bass-analysis";
import {
  measuredEvidence,
  unavailableEvidence,
  type MusicalEvidenceProvenance,
  type MusicalEvidencePacket,
} from "@workspace/arena/lib/waveyard/studio/musical-evidence";
import {
  bedChordsFromHarmonyEvents,
  decideDonorBassBed,
  decideDonorDrumBed,
  measureStemGroove,
  trustedAnalysisBpm,
  trustedAnalysisKey,
  trustedAnalysisBeatGrid,
  type BassLineNote,
  type DonorBassBedDecision,
} from "@workspace/arena/lib/waveyard/types";
import { isUuid } from "@workspace/arena/lib/api/ids";
import { createPersistedClipTempoMap, donorClipTempoMap, completeInstantVocalTempoMap, prepareWholeRoleSource } from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import { assessFullLengthDrumPlacement } from "@workspace/arena/lib/waveyard/studio/full-length-drum-fit";

export const dynamic = "force-dynamic";

const RENDER_SAMPLE_RATE = 44_100;
const instantMixRecipes=new InstantMixRecipeCache();
const MAX_STEM_BYTES = 128 * 1024 * 1024;
const MAX_RENDER_SECONDS = 900;
const GROOVE_EVIDENCE_CACHE_TTL_MS = 10 * 60_000;
const GROOVE_EVIDENCE_CACHE_MAX_ENTRIES = 8;
const GROOVE_EVIDENCE_VERSION = "waveyard-persisted-first-stem-transients-v4-melodic";
const STEM_TIMING_CACHE_MAX_ENTRIES = 8;
const retainedPitchClassCache = new Map<string, HarmonicSalienceWindow[]>();

function retainedPitchClassWindows(
  parts: readonly {stemType:string;pcm:Float32Array;stemAssetId:string;stemChecksumSha256:string}[],
  grid: readonly number[] | null,
  roles: readonly string[] = ["other","guitar","piano"],
): HarmonicSalienceWindow[] {
  if(!grid || grid.length<9) return [];
  const pitched=parts.filter(p=>roles.includes(p.stemType));
  if(!pitched.length || pitched.some(p=>p.pcm.length!==pitched[0]!.pcm.length))return [];
  const key=JSON.stringify([pitched.map(p=>[p.stemAssetId,p.stemChecksumSha256]), grid]);
  const cached=retainedPitchClassCache.get(key); if(cached)return cached;
  const mono=stemPcmToAnalysisMono(pitched[0]!.pcm);
  for(const part of pitched.slice(1)){
    const next=stemPcmToAnalysisMono(part.pcm);
    for(let i=0;i<mono.length;i++)mono[i]+=next[i]!;
  }
  const result:HarmonicSalienceWindow[]=[];
  for(let i=0;i<grid.length-1;i++){
    const startMs=grid[i]!,endMs=grid[i+1]!;
    const pcm=mono.subarray(Math.round(startMs*22.05),Math.round(endMs*22.05));
    if(!pcm.length)continue;
    let energy=0;for(const v of pcm)energy+=v*v;
    if(energy/pcm.length<1e-5)continue;
    const chroma=chromaFromPcm(pcm),peak=Math.max(...chroma);
    if(!Number.isFinite(peak)||peak<1e-7)continue;
    result.push({startMs,endMs,relativeChroma:chroma.map(v=>Math.max(0,Math.min(1,v/peak)))});
  }
  if(retainedPitchClassCache.size>=8)retainedPitchClassCache.delete(retainedPitchClassCache.keys().next().value!);
  retainedPitchClassCache.set(key,result);return result;
}


const vocalBackingPitchCache = new Map<string, ReturnType<typeof measureVocalBackingPitchBank>>();
function measuredVocalBackingBank(pcm:Float32Array,role:"bass"|"melody",checksums:string[]){
  const key=JSON.stringify([role,checksums]);
  const cached=vocalBackingPitchCache.get(key);
  if(cached)return cached;
  const measured=measureVocalBackingPitchBank(pcm,RENDER_SAMPLE_RATE,role);
  if(vocalBackingPitchCache.size>=6)vocalBackingPitchCache.delete(vocalBackingPitchCache.keys().next().value!);
  vocalBackingPitchCache.set(key,measured);
  return measured;
}

const separatedStemTimingCache = new Map<string, ReturnType<typeof analyseStereoPcm>>();

type MeasuredBedGrooveEvidence = {
  drumEvents: MashupTransientEvent[];
  bassEvents: MashupTransientEvent[];
  bassPitchNotes: BassLineNote[];
  melodicEvents: MashupTransientEvent[];
  warnings: string[];
  drumProvenance: MusicalEvidenceProvenance | null;
  bassProvenance: MusicalEvidenceProvenance | null;
  bassPitchProvenance: MusicalEvidenceProvenance | null;
  melodicProvenance: MusicalEvidenceProvenance | null;
};

type DonorDrumRecommendation = {
  outcome: "retain" | "replace" | "layer" | "reject" | "unavailable";
  reason: string;
  measurements: ReturnType<typeof decideDonorDrumBed>["measurements"];
};
type DonorBassRecommendation = DonorBassBedDecision & {
  provenance: {
    donorBass: MusicalEvidenceProvenance | null;
    retainedBedBass: MusicalEvidenceProvenance | null;
    bedHarmony: MusicalEvidenceProvenance | null;
  };
};
const measuredBedGrooveCache = new Map<string, { createdAt: number; evidence: MeasuredBedGrooveEvidence }>();

type MashupBody = {
  action?: unknown;
  vocalsSourceId?: unknown;
  instrumentalSourceId?: unknown;
  alignmentStrategy?: unknown;
  /** Explicit opt-in source clock for native-singer role swaps; never inferred from the number of picks. */
  nativeLeadSourceId?: unknown;
  nativeDeepBacking?: unknown;
  nativeDrumLeadIn?: unknown;
  nativeVocalPlayOnce?: unknown;
  nativeAutoVocalEnding?: unknown;
  /** Explicit local timing-only veto of automatic partial vocal cuts. */
  nativeProtectedVocalTiming?: unknown;
  nativeVocalBreakdownOpening?: unknown;
  nativeManualVocalEntryMs?: unknown;
  /** Explicit frequency-only vocal preview. No phase claim or save. */
  nativeSelectedVocalFrequencyAudition?: unknown;
  nativeSelectedVocalQuietArrangementAudition?: unknown;
  nativeSelectedVocalOutroAudition?: unknown;
  /** Explicit Keep of the exact verified quiet/outro preview. */
  nativeQuietPreviewWavSha256?: unknown;
  nativeBackingRepeatStartMs?: unknown;
  nativeVocalGrooveOpening?: unknown;
  nativeDeepVocalBalance?: unknown;
  /** Experimental automatic group faders. Absent means unity. */
  nativeGroupBalance?: unknown;
  nativeSourceSubdivisionContext?: unknown;
  /** Bind render/save to the exact previously previewed native plan. */
  nativePlanFingerprint?: unknown;
  expectedOrdinaryPreviewFingerprint?: unknown;
  /** Auto only after actual render proof. Explicit legacy remains available for comparison. */
  nativeBassRenderMode?: unknown;
  nativeBankFingerprint?: unknown;
  nativeVocalBankJobId?: unknown;
  nativeBedBankJobId?: unknown;
  rawBankJobId?: unknown;
  rawBankFingerprint?: unknown;
  rawBankSourceChecksumSha256?: unknown;
  auditBankJobIds?: unknown;
  auditBankFingerprints?: unknown;
  /**
   * Donor stem types the caller deliberately wants brought in (e.g.
   * `["drums"]`). Absent/empty means the default composition: the donor
   * supplies only the vocal and the bed keeps its own rhythm section.
   */
  layerStemTypes?: unknown;
  /**
   * What a requested donor layer does to the bed's matching stem.
   *
   * - `replace` (default): the bed's copy is removed, so there is one rhythm
   *   section, not two.
   * - `layer`: keep both deliberately (e.g. a percussion part that complements
   *   the bed's drums).
   */
  stemLayerMode?: unknown;
  /** Independent user choices for each donor rhythm role. */
  stemDecisions?: unknown;
  sourceAssetId?: unknown;
  sectionLabel?: unknown;
  repeats?: unknown;
};

/** Donor stem types that may ever be layered deliberately. Vocals are the
 *  donor's default contribution and are never accepted here. */
const LAYERABLE_STEM_TYPES = ["drums", "bass", "other", "guitar", "piano", "percussion"] as const;

type StemLayerMode = "replace" | "layer";
type StemCompositionChoice = "retain" | StemLayerMode;

function parseStemDecisions(
  value: unknown,
  legacyTypes: readonly string[],
  legacyMode: StemLayerMode,
): { ok: true; decisions: Record<string, StemCompositionChoice> } | { ok: false; error: string } {
  const decisions: Record<string, StemCompositionChoice> = Object.fromEntries(
    LAYERABLE_STEM_TYPES.map((stemType) => [stemType, "retain"]),
  );
  if (value === undefined || value === null) {
    for (const stemType of legacyTypes) decisions[stemType] = legacyMode;
    return { ok: true, decisions };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "stemDecisions must map stem types to retain, replace, or layer." };
  }
  for (const [stemType, action] of Object.entries(value as Record<string, unknown>)) {
    if (!LAYERABLE_STEM_TYPES.includes(stemType as typeof LAYERABLE_STEM_TYPES[number])) {
      return { ok: false, error: `stemDecisions contains unsupported stem type ${JSON.stringify(stemType)}.` };
    }
    if (action !== "retain" && action !== "replace" && action !== "layer") {
      return { ok: false, error: `stemDecisions.${stemType} must be retain, replace, or layer.` };
    }
    decisions[stemType] = action;
  }
  return { ok: true, decisions };
}

function parseStemLayerMode(value: unknown): { ok: true; mode: StemLayerMode } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, mode: "replace" };
  if (value !== "replace" && value !== "layer") {
    return { ok: false, error: "stemLayerMode must be \"replace\" or \"layer\"." };
  }
  return { ok: true, mode: value };
}

function parseLayerStemTypes(value: unknown): { ok: true; types: string[] } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, types: [] };
  if (!Array.isArray(value)) {
    return { ok: false, error: "layerStemTypes must be an array of donor stem types." };
  }
  const types: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !LAYERABLE_STEM_TYPES.includes(entry as typeof LAYERABLE_STEM_TYPES[number])) {
      return {
        ok: false,
        error: `layerStemTypes may only contain ${LAYERABLE_STEM_TYPES.join(", ")}; received ${JSON.stringify(entry)}.`,
      };
    }
    if (!types.includes(entry)) types.push(entry);
  }
  return { ok: true, types };
}

type BedSourceInfo = {
  source: "separated" | "original-fallback";
  separationJobId?: string;
  includedStemTypes?: string[];
  /** Bed stems omitted because a donor layer replaces them. */
  replacedStemTypes?: string[];
  warning: string;
};

/**
 * The composition that was actually rendered, as opposed to the one that was
 * requested. Every response header and the Studio read this and nothing else,
 * so a request that could not be honoured cannot be reported as if it had
 * been.
 */
type RenderedComposition = {
  stemLayerMode: "none" | "replace" | "layer" | "mixed";
  stemDecisions: Record<string, StemCompositionChoice>;
  /** Donor stem types actually in the mix. */
  layeredStemTypes: string[];
  /** Bed stem types actually left out of the instrumental sum. */
  replacedBedStemTypes: string[];
  /** Bed stem types actually present in the instrumental sum. */
  bedStemTypes: string[];
  /** True when the bed is one file/stem and therefore not separable. */
  bedSeparable: boolean;
  note: string;
};

type BedSource = {
  info: BedSourceInfo;
  stems: Array<typeof stemAssets.$inferSelect>;
  /** All checksum-bound stems in the selected current separation run. */
  allStems: Array<typeof stemAssets.$inferSelect>;
};

type BedLoadResult =
  | {
    ok: true;
    pcm: Float32Array;
    info: BedSourceInfo;
    components: Float32Array[];
    appliedGain: number;
    /** Analysis-only component roles; deliberately separate from render components. */
    analysisStemPcms: Array<{
      stemType: string;
      pcm: Float32Array;
      stemAssetId: string;
      stemChecksumSha256: string;
    }>;
  }
  | { ok: false; info: BedSourceInfo };

/** Decode a stem WAV from storage at the render rate. */
async function stemPcm(storageKey: string, expectedChecksumSha256: string | null | undefined): Promise<Float32Array | null> {
  const bytes = await getStorage().getBuffer(storageKey, MAX_STEM_BYTES);
  if (!expectedChecksumSha256 || !/^[a-f0-9]{64}$/i.test(expectedChecksumSha256)) return null;
  const actualChecksumSha256 = createHash("sha256").update(bytes).digest("hex");
  if (actualChecksumSha256 !== expectedChecksumSha256) return null;
  const decoded = decodeWav16(new Uint8Array(bytes));
  if (decoded === null) return null;
  // Stems are rendered at 44.1 kHz stereo. A foreign rate or channel layout
  // is NOT acceptable â€” refuse rather than degrade silently.
  if (decoded.sampleRate === RENDER_SAMPLE_RATE && decoded.channels === 2) {
    return decoded.samples;
  }
  return null;
}

/**
 * Find the authoritative bed source for a track.
 *
 * A future engine may provide a real "instrumental" stem; use it when its
 * separation run matches the current source checksum. Otherwise use the newest
 * checksum-matching completed run and only its non-vocal stems. Never combine
 * stems across runs or use a separation published for different source bytes.
 */
async function findBedSource(projectId: string, bedId: string, requestedJobId?: string): Promise<BedSource> {
  const [source] = await db
    .select({ checksumSha256: sourceAssets.checksumSha256 })
    .from(sourceAssets)
    .where(and(eq(sourceAssets.projectId, projectId), eq(sourceAssets.id, bedId)))
    .limit(1);
  if (!source?.checksumSha256) {
    return {
      info: {
        source: "original-fallback",
        warning: "The bed source checksum is unavailable, so separated stems cannot be tied to the current audio.",
      },
      stems: [],
      allStems: [],
    };
  }

  const completedJobs = await db
    .select({ id: processingJobs.id, model:processingJobs.model, metadata: processingJobs.metadata })
    .from(processingJobs)
    .where(and(
      eq(processingJobs.projectId, projectId),
      eq(processingJobs.sourceAssetId, bedId),
      requestedJobId?inArray(processingJobs.type,["separation",PERCUSSION_REPAIR_JOB_TYPE]):eq(processingJobs.type, "separation"),
      eq(processingJobs.status, "complete"),
    ))
    .orderBy(desc(processingJobs.completedAt), desc(processingJobs.createdAt));
  const currentJobs = completedJobs.filter((job) => {
    try {
      const metadata = JSON.parse(job.metadata ?? "{}") as Record<string, unknown>;
      return metadata.sourceChecksumSha256 === source.checksumSha256;
    } catch {
      return false;
    }
  });
  const currentJobIds = new Set(currentJobs.map((job) => job.id));

  const [instrumental] = await db
    .select()
    .from(stemAssets)
    .where(
      and(
        eq(stemAssets.projectId, projectId),
        eq(stemAssets.sourceAssetId, bedId),
        eq(stemAssets.stemType, "instrumental"),
      ),
    )
    .orderBy(desc(stemAssets.createdAt))
    .limit(1);

  if (!requestedJobId && instrumental && currentJobIds.has(instrumental.separationJobId)) {
    const allStems = await db
      .select()
      .from(stemAssets)
      .where(and(
        eq(stemAssets.projectId, projectId),
        eq(stemAssets.sourceAssetId, bedId),
        eq(stemAssets.separationJobId, instrumental.separationJobId),
      ));
    return {
      info: {
        source: "separated",
        separationJobId: instrumental.separationJobId,
        includedStemTypes: ["instrumental"],
        warning:
          "The bed uses a separated instrumental stem. Separation is not perfect; residual leakage may remain.",
      },
      stems: [instrumental],
      allStems,
    };
  }

  const job = requestedJobId ? currentJobs.find(candidate=>candidate.id===requestedJobId) : currentJobs[0];
  if (!job) {
    return {
      info: {
        source: "original-fallback",
        warning:
          completedJobs.length > 0
            ? "No completed separation publication matches the current source checksum. The original file is used and may contain the original vocal."
            : "No completed separation run is available for the bed. The original file is used and may contain the original vocal.",
      },
      stems: [],
      allStems: [],
    };
  }

  const stems = await db
    .select()
    .from(stemAssets)
    .where(
      and(
        eq(stemAssets.projectId, projectId),
        eq(stemAssets.sourceAssetId, bedId),
        eq(stemAssets.separationJobId, job.id),
      ),
    );
  const bedStemTypes = new Set<string>(INSTRUMENTAL_BED_STEM_TYPES);
  const usable = stems.filter((stem) => bedStemTypes.has(stem.stemType));
  if (usable.length === 0) {
    return {
      info: {
        source: "original-fallback",
        separationJobId: job.id,
        warning:
          "The completed separation run has no instrumental stems. The original file is used and may contain the original vocal.",
      },
      stems: [],
      allStems: nativePhysicalBankRows(bedId,job,stems),
    };
  }

  return {
    info: {
      source: "separated",
      separationJobId: job.id,
      includedStemTypes: usable.map((stem) => stem.stemType),
      warning:
        "The bed is synthesized from separated stems. Separation is not perfect; residual vocal or instrument leakage may remain.",
    },
    stems: usable,
    allStems: nativePhysicalBankRows(bedId,job,stems),
  };
}

/** List only completed, checksum-current, exact native banks. Do not combine
 * rows from different jobs, advertise partial banks, or infer model quality. */
async function listNativeAuditionBanks(projectId:string,sourceId:string) {
  const [source]=await db.select({checksumSha256:sourceAssets.checksumSha256}).from(sourceAssets)
    .where(and(eq(sourceAssets.id,sourceId),eq(sourceAssets.projectId,projectId))).limit(1);
  if(!source?.checksumSha256)return [];
  const jobs=await db.select({id:processingJobs.id,model:processingJobs.model,metadata:processingJobs.metadata})
    .from(processingJobs).where(and(eq(processingJobs.projectId,projectId),eq(processingJobs.sourceAssetId,sourceId),
      inArray(processingJobs.type,["separation",PERCUSSION_REPAIR_JOB_TYPE]),eq(processingJobs.status,"complete")))
    .orderBy(desc(processingJobs.completedAt),desc(processingJobs.createdAt));
  const current=jobs.filter(job=>{try{return JSON.parse(job.metadata??"{}").sourceChecksumSha256===source.checksumSha256;}catch{return false;}});
  if(!current.length)return [];
  const rows=await db.select().from(stemAssets).where(and(eq(stemAssets.projectId,projectId),eq(stemAssets.sourceAssetId,sourceId),
    inArray(stemAssets.separationJobId,current.map(job=>job.id))));
  return current.flatMap(job=>{
    const bank=describeNativeAuditionBank(sourceId,{info:{source:"separated",separationJobId:job.id},allStems:nativePhysicalBankRows(sourceId,job,rows.filter(row=>row.separationJobId===job.id))});
    return bank.fingerprint&&bank.jobId?[{...bank,jobId:bank.jobId,model:job.model,sourceChecksumSha256:source.checksumSha256}]:[];
  });
}

/** Downmix and 2:1 decimate the validated 44.1 kHz stereo WAV for local DSP. */
function stemPcmToAnalysisMono(stereo: Float32Array): Float32Array {
  const sourceFrames = Math.floor(stereo.length / 2);
  const output = new Float32Array(Math.floor(sourceFrames / 2));
  for (let frame = 0; frame < output.length; frame += 1) {
    const first = frame * 4;
    output[frame] = (
      stereo[first]! + stereo[first + 1]! + stereo[first + 2]! + stereo[first + 3]!
    ) * 0.25;
  }
  return output;
}

function aggregateGrooveProvenance(
  feature: "drums" | "bass-attacks" | "bass-pitch" | "melodic-layer-attacks",
  sourceChecksumSha256: string,
  contributors: MusicalEvidenceProvenance[],
): MusicalEvidenceProvenance | null {
  if (contributors.length === 0) return null;
  if (contributors.length === 1) return contributors[0]!;
  return {
    analysisEngine: `waveyard-${feature}-evidence-aggregate`,
    analysisEngineVersion: GROOVE_EVIDENCE_VERSION,
    sourceChecksumSha256,
    persistence: contributors.every((item) => item.persistence === "database") ? "database" : "request",
    contributors,
  };
}

function summarizeEvidencePacket(packet: MusicalEvidencePacket) {
  return Object.fromEntries(Object.entries(packet.features).map(([name, evidence]) => [
    name,
    evidence.status === "measured"
      ? {
        status: evidence.status,
        analysisEngine: evidence.provenance.analysisEngine,
        analysisEngineVersion: evidence.provenance.analysisEngineVersion,
        persistence: evidence.provenance.persistence,
        subject: evidence.provenance.subject,
        stemAssetId: evidence.provenance.stemAssetId,
        stemType: evidence.provenance.stemType,
        stemChecksumSha256: evidence.provenance.stemChecksumSha256,
        // Section boundaries are the evidence behind `bedEntryMs`, so a caller
        // asking "why did the vocal enter there?" has to be able to see them.
        // Dropping the value left the response saying sections were measured
        // while withholding the only data that could check the claim.
        ...(name === "sections" ? { value: evidence.value } : {}),
      }
      : { status: evidence.status, reason: evidence.reason },
  ]));
}

/**
 * Measure timing evidence from the exact latest completed bed separation.
 * Reuse checksum-current persisted drum events where available. Request-time
 * detection remains an explicit fallback until every separated stem has a
 * persisted event analysis; only timestamps and provenance are cached.
 */
async function loadMeasuredBedGrooveEvidence(
  projectId: string,
  bedId: string,
  expectedSeparationJobId?: string,
  requestBassPitch = false,
): Promise<MeasuredBedGrooveEvidence> {
  const bedSource = await findBedSource(projectId, bedId);
  if (bedSource.info.source !== "separated" || !bedSource.info.separationJobId
    || expectedSeparationJobId !== undefined && bedSource.info.separationJobId !== expectedSeparationJobId) {
    const reason = expectedSeparationJobId !== undefined && bedSource.info.separationJobId !== expectedSeparationJobId
      ? "The separated stems changed during planning; the profile and stem evidence do not share one separation run."
      : "No completed separated instrument stems are available; cross-stem groove evidence is unavailable.";
    return {
      drumEvents: [],
      bassEvents: [],
      bassPitchNotes: [],
      melodicEvents: [],
      warnings: [reason],
      drumProvenance: null,
      bassProvenance: null,
      bassPitchProvenance: null,
      melodicProvenance: null,
    };
  }

  const relevantStems = bedSource.stems
    .filter((stem) => stem.stemType === "drums" || stem.stemType === "percussion" || stem.stemType === "bass" || stem.stemType === "other")
    .sort((left, right) => left.stemType.localeCompare(right.stemType) || left.id.localeCompare(right.id));
  const [source] = await db
    .select({
      id: sourceAssets.id,
      projectId: sourceAssets.projectId,
      checksumSha256: sourceAssets.checksumSha256,
      durationSeconds: sourceAssets.durationSeconds,
    })
    .from(sourceAssets)
    .where(and(eq(sourceAssets.id, bedId), eq(sourceAssets.projectId, projectId)))
    .limit(1);
  if (!source) {
    return {
      drumEvents: [],
      bassEvents: [],
      bassPitchNotes: [],
      melodicEvents: [],
      warnings: ["The source record is missing; stem timing evidence was excluded."],
      drumProvenance: null,
      bassProvenance: null,
      bassPitchProvenance: null,
      melodicProvenance: null,
    };
  }
  const drumStemIds = relevantStems
    .filter((stem) => stem.stemType === "drums" || stem.stemType === "percussion")
    .map((stem) => stem.id);
  const persistedDrumAnalyses = drumStemIds.length
    ? await db.select().from(drumAnalyses).where(inArray(drumAnalyses.stemAssetId, drumStemIds))
    : [];
  const drumAnalysisByStem = new Map<string, typeof persistedDrumAnalyses[number]>();
  for (const stem of relevantStems.filter((item) => item.stemType === "drums" || item.stemType === "percussion")) {
    const current = persistedDrumAnalyses.find((analysis) => analysis.stemAssetId === stem.id
      && analysis.status === "complete"
      && ((analysis.analysisEngine === DRUM_ANALYSIS_ENGINE && analysis.analysisEngineVersion === DRUM_ANALYSIS_ENGINE_VERSION)
        || (analysis.analysisEngine === LOCAL_DRUM_ANALYSIS_ENGINE && analysis.analysisEngineVersion === LOCAL_DRUM_ANALYSIS_ENGINE_VERSION)
        || (analysis.analysisEngine === DESKTOP_STEM_ANALYSIS_ENGINE && analysis.analysisEngineVersion === DESKTOP_STEM_ANALYSIS_ENGINE_VERSION))
      && analysis.projectId === projectId
      && analysis.sourceAssetId === bedId
      && analysis.sourceChecksumSha256 === source.checksumSha256
      && analysis.stemChecksumSha256 === stem.checksumSha256);
    const fallback = persistedDrumAnalyses.find((analysis) => analysis.stemAssetId === stem.id);
    const selected = current ?? fallback;
    if (selected) drumAnalysisByStem.set(stem.id, selected);
  }
  const bassStemIds = relevantStems.filter((stem) => stem.stemType === "bass").map((stem) => stem.id);
  const persistedBassAnalyses = bassStemIds.length
    ? await db.select().from(bassAnalyses).where(inArray(bassAnalyses.stemAssetId, bassStemIds))
    : [];
  const bassAnalysisByStem = new Map<string, typeof persistedBassAnalyses[number]>();
  for (const stem of relevantStems.filter((item) => item.stemType === "bass")) {
    const current = persistedBassAnalyses.find((analysis) => analysis.stemAssetId === stem.id
      && analysis.status === "complete"
      && !bassAnalysisProvenanceReason({
        sourceAssetId: analysis.sourceAssetId,
        expectedSourceAssetId: source.id,
        stemAssetId: analysis.stemAssetId,
        expectedStemAssetId: stem.id,
        sourceChecksumSha256: analysis.sourceChecksumSha256,
        expectedSourceChecksumSha256: source.checksumSha256,
        stemChecksumSha256: analysis.stemChecksumSha256,
        expectedStemChecksumSha256: stem.checksumSha256,
        analysisEngine: analysis.analysisEngine,
        analysisEngineVersion: analysis.analysisEngineVersion,
      }));
    const fallback = persistedBassAnalyses.find((analysis) => analysis.stemAssetId === stem.id);
    const selected = current ?? fallback;
    if (selected) bassAnalysisByStem.set(stem.id, selected);
  }
  const persistedBassPitchRows = persistedBassAnalyses.length
    ? await db.select({
      bassAnalysisId: bassPitchSegments.bassAnalysisId,
      startMs: bassPitchSegments.startMs,
      endMs: bassPitchSegments.endMs,
      midiNote: bassPitchSegments.midiNote,
      frequencyHz: bassPitchSegments.frequencyHz,
      confidence: bassPitchSegments.confidence,
    }).from(bassPitchSegments)
      .where(inArray(bassPitchSegments.bassAnalysisId, persistedBassAnalyses.map((analysis) => analysis.id)))
      .orderBy(asc(bassPitchSegments.bassAnalysisId), asc(bassPitchSegments.startMs))
    : [];
  const bassPitchRowsByAnalysis = new Map<string, typeof persistedBassPitchRows>();
  for (const row of persistedBassPitchRows) {
    const existing = bassPitchRowsByAnalysis.get(row.bassAnalysisId) ?? [];
    existing.push(row);
    bassPitchRowsByAnalysis.set(row.bassAnalysisId, existing);
  }
  const bassPitchRowsChecksum = createHash("sha256")
    .update(JSON.stringify(persistedBassPitchRows))
    .digest("hex");
  const cacheKey = [
    bedId,
    source.checksumSha256,
    bedSource.info.separationJobId,
    GROOVE_EVIDENCE_VERSION, requestBassPitch ? "with-pitch" : "attacks-only",
    ...relevantStems.map((stem) => `${stem.id}:${stem.checksumSha256}`),
    ...persistedDrumAnalyses.map((analysis) =>
      `${analysis.id}:${analysis.status}:${analysis.sourceChecksumSha256}:${analysis.stemChecksumSha256}:${analysis.analysisEngine}:${analysis.analysisEngineVersion}:${analysis.updatedAt?.getTime() ?? 0}`),
    ...persistedBassAnalyses.map((analysis) =>
      `${analysis.id}:${analysis.status}:${analysis.sourceChecksumSha256}:${analysis.stemChecksumSha256}:${analysis.analysisEngine}:${analysis.analysisEngineVersion}:${analysis.updatedAt?.getTime() ?? 0}`),
    bassPitchRowsChecksum,
  ].join("|");
  const now = Date.now();
  const cached = measuredBedGrooveCache.get(cacheKey);
  if (cached && now - cached.createdAt < GROOVE_EVIDENCE_CACHE_TTL_MS) return cached.evidence;
  if (cached) measuredBedGrooveCache.delete(cacheKey);

  const evidence: MeasuredBedGrooveEvidence = {
    drumEvents: [],
    bassEvents: [],
    bassPitchNotes: [],
    melodicEvents: [],
    warnings: [],
    drumProvenance: null,
    bassProvenance: null,
    bassPitchProvenance: null,
    melodicProvenance: null,
  };
  const drumContributors: MusicalEvidenceProvenance[] = [];
  const bassContributors: MusicalEvidenceProvenance[] = [];
  const bassPitchContributors: MusicalEvidenceProvenance[] = [];
  const melodicContributors: MusicalEvidenceProvenance[] = [];
  if (!relevantStems.some((stem) => stem.stemType === "drums" || stem.stemType === "percussion")) {
    evidence.warnings.push("The selected separation has no separate drum/percussion stem; drum-transient matching is unavailable.");
  }
  if (!relevantStems.some((stem) => stem.stemType === "bass")) {
    evidence.warnings.push("The selected separation has no separate bass stem; low-band attack matching is unavailable.");
  }

  for (const stem of relevantStems) {
    try {
      if (stem.stemType === "bass") {
        const analysis = bassAnalysisByStem.get(stem.id);
        const currentAnalysis = analysis
          && analysis.status === "complete"
          && !bassAnalysisProvenanceReason({
            sourceAssetId: analysis.sourceAssetId,
            expectedSourceAssetId: source.id,
            stemAssetId: analysis.stemAssetId,
            expectedStemAssetId: stem.id,
            sourceChecksumSha256: analysis.sourceChecksumSha256,
            expectedSourceChecksumSha256: source.checksumSha256,
            stemChecksumSha256: analysis.stemChecksumSha256,
            expectedStemChecksumSha256: stem.checksumSha256,
            analysisEngine: analysis.analysisEngine,
            analysisEngineVersion: analysis.analysisEngineVersion,
          });
        if (currentAnalysis) {
          const eventDurationMs=persistedStemEventDurationMs(analysis.decodedDurationMs,stem.durationSeconds,source.durationSeconds);
          const persisted = await db.select({
            timestampMs: bassEvents.timestampMs,
            strength: bassEvents.strength,
            confidence: bassEvents.confidence,
          }).from(bassEvents)
            .where(eq(bassEvents.bassAnalysisId, analysis.id))
            .orderBy(bassEvents.timestampMs, bassEvents.eventIndex);
          evidence.bassEvents.push(...persisted
            .filter((event) => Number.isSafeInteger(event.timestampMs)
              && event.timestampMs >= 0
              && event.timestampMs <= eventDurationMs
              && Number.isFinite(event.strength)
              && event.strength >= 0
              && event.strength <= 1
              && Number.isFinite(event.confidence)
              && event.confidence > 0
              && event.confidence <= 1)
            .map(({ timestampMs, strength, confidence }) => ({ timestampMs, strength, confidence })));
          bassContributors.push({
            analysisId: analysis.id,
            analysisEngine: analysis.analysisEngine,
            analysisEngineVersion: analysis.analysisEngineVersion,
            sourceChecksumSha256: source.checksumSha256,
            stemAssetId: stem.id,
            stemChecksumSha256: stem.checksumSha256,
            persistence: "database",
          });
          const pitchSegments = normaliseBassPitchSegments(
            bassPitchRowsByAnalysis.get(analysis.id) ?? [],
            eventDurationMs,
          );
          if (pitchSegments === null) {
            evidence.warnings.push("Persisted bass pitch segments are malformed; donor-bass harmonic guidance is unavailable for this stem.");
          } else {
            const reliablePitchSegments = pitchSegments.filter((segment) =>
              segment.confidence >= BASS_PITCH_MIN_CONFIDENCE);
            if (reliablePitchSegments.length > 0) {
              evidence.bassPitchNotes.push(...reliablePitchSegments.map(({ startMs, endMs, midiNote, confidence }) => ({
                startMs,
                endMs,
                midiNote,
                confidence,
              })));
              bassPitchContributors.push({
                analysisId: analysis.id,
                analysisEngine: analysis.analysisEngine,
                analysisEngineVersion: analysis.analysisEngineVersion,
                sourceChecksumSha256: source.checksumSha256,
                persistence: "database",
                subject: "separated-stem",
                stemAssetId: stem.id,
                stemType: "bass",
                stemChecksumSha256: stem.checksumSha256,
              });
            } else {
              evidence.warnings.push("No checksum-current bass pitch segments met the tracker confidence floor; donor-bass harmonic guidance is unavailable.");
            }
          }
          continue;
        }
        try {
          const ensured = await ensureBassAnalysis(db, source, stem);
          if (ensured.workerUnavailable) {
            evidence.warnings.push("No local bass-analysis worker is active; bass attacks are measured for this request only.");
          } else if (ensured.stale) {
            evidence.warnings.push("A saved bass analysis has stale source, stem, or engine provenance; fresh request-time measurement is used instead.");
          } else if (ensured.queued || ensured.analysis?.status === "queued" || ensured.analysis?.status === "processing" || ensured.analysis?.status === "preparing") {
            evidence.warnings.push("Durable bass attack analysis is queued or running; this plan uses checksum-verified request-time measurements until it completes.");
          } else if (ensured.analysis?.status === "failed") {
            evidence.warnings.push("Durable bass attack analysis failed; this plan uses checksum-verified request-time measurements.");
          }
        } catch {
          evidence.warnings.push("Durable bass analysis could not be queued; checksum-verified request-time measurements are used.");
        }
      }

      const bytes = await getStorage().getBuffer(stem.storageKey, MAX_STEM_BYTES);
      const actualChecksum = createHash("sha256").update(bytes).digest("hex");
      if (actualChecksum !== stem.checksumSha256) {
        evidence.warnings.push(`The ${stem.stemType} stem checksum does not match its saved record; its timing evidence was excluded.`);
        continue;
      }

      if (stem.stemType === "drums" || stem.stemType === "percussion") {
        const analysis = drumAnalysisByStem.get(stem.id);
        const supportedEngine = analysis && (
          (analysis.analysisEngine === DRUM_ANALYSIS_ENGINE && analysis.analysisEngineVersion === DRUM_ANALYSIS_ENGINE_VERSION)
          || (analysis.analysisEngine === LOCAL_DRUM_ANALYSIS_ENGINE && analysis.analysisEngineVersion === LOCAL_DRUM_ANALYSIS_ENGINE_VERSION)
          || (analysis.analysisEngine === DESKTOP_STEM_ANALYSIS_ENGINE && analysis.analysisEngineVersion === DESKTOP_STEM_ANALYSIS_ENGINE_VERSION)
        );
        if (analysis?.status === "complete"
          && supportedEngine
          && analysis.projectId === projectId
          && analysis.sourceAssetId === bedId
          && analysis.sourceChecksumSha256 === source.checksumSha256
          && analysis.stemChecksumSha256 === actualChecksum) {
          const eventDurationMs=persistedStemEventDurationMs(analysis.decodedDurationMs,stem.durationSeconds,source.durationSeconds);
          const persisted = await db
            .select({
              timestampMs: drumEvents.timestampMs,
              strength: drumEvents.strength,
              confidence: drumEvents.confidence,
            })
            .from(drumEvents)
            .where(eq(drumEvents.drumAnalysisId, analysis.id))
            .orderBy(drumEvents.timestampMs, drumEvents.eventIndex);
          evidence.drumEvents.push(...persisted
            .filter((event) => Number.isSafeInteger(event.timestampMs)
              && event.timestampMs >= 0
              && event.timestampMs <= eventDurationMs
              && Number.isFinite(event.strength)
              && event.strength >= 0
              && event.strength <= 1
              && Number.isFinite(event.confidence)
              && event.confidence > 0
              && event.confidence <= 1)
            .map(({ timestampMs, strength, confidence }) => ({ timestampMs, strength, confidence })));
          drumContributors.push({
            analysisId: analysis.id,
            analysisEngine: analysis.analysisEngine,
            analysisEngineVersion: analysis.analysisEngineVersion,
            sourceChecksumSha256: source.checksumSha256,
            stemAssetId: stem.id,
            stemChecksumSha256: actualChecksum,
            persistence: "database",
          });
          continue;
        }
        evidence.warnings.push(`No current persisted drum analysis matches the ${stem.stemType} stem; checksum-verified request-time detection was used.`);
      }

      const decoded = decodeWav16(new Uint8Array(bytes));
      if (!decoded || decoded.sampleRate !== RENDER_SAMPLE_RATE || decoded.channels !== 2) {
        evidence.warnings.push(`The ${stem.stemType} stem is not a validated 44.1 kHz stereo WAV; its timing evidence was excluded.`);
        continue;
      }
      const mono = stemPcmToAnalysisMono(decoded.samples);
      const events = stem.stemType === "bass" ? detectBassAttacks(mono)
        : stem.stemType === "other" ? detectSpectralAttacks(mono) : detectDrumTransients(mono);
      const mapped = events.map(({ timestampMs, strength, confidence }) => ({ timestampMs, strength, confidence }));
      const runtimeProvenance: MusicalEvidenceProvenance = {
        analysisEngine: stem.stemType === "bass" ? "arena-js-dsp-bass-lowband"
          : stem.stemType === "other" ? "arena-js-dsp-spectral-attacks" : DESKTOP_STEM_ANALYSIS_ENGINE,
        analysisEngineVersion: DESKTOP_STEM_ANALYSIS_ENGINE_VERSION,
        sourceChecksumSha256: source.checksumSha256,
        stemAssetId: stem.id,
        stemChecksumSha256: actualChecksum,
        persistence: "request",
      };
      if (stem.stemType === "bass") {
        evidence.bassEvents.push(...mapped);
        bassContributors.push(runtimeProvenance);
        if (requestBassPitch) {
          const exactMs = Math.round(decoded.frames / decoded.sampleRate * 1000);
          const segments = normaliseBassPitchSegments(
            detectBassPitchSegments(mono).filter(segment => segment.endMs <= exactMs + 1), exactMs,
          )?.filter(segment => segment.confidence >= BASS_PITCH_MIN_CONFIDENCE) ?? [];
          if (segments.length) {
            evidence.bassPitchNotes.push(...segments.map(({startMs,endMs,midiNote,confidence}) => ({startMs,endMs,midiNote,confidence})));
            bassPitchContributors.push({
              ...runtimeProvenance, analysisEngine: LOCAL_BASS_ANALYSIS_ENGINE,
              analysisEngineVersion: LOCAL_BASS_ANALYSIS_ENGINE_VERSION,
              subject: "separated-stem", stemType: "bass",
            });
          }
        }
      } else if (stem.stemType === "other") {
        evidence.melodicEvents.push(...mapped);
        melodicContributors.push(runtimeProvenance);
      } else {
        evidence.drumEvents.push(...mapped);
        drumContributors.push(runtimeProvenance);
      }
    } catch {
      evidence.warnings.push(`The ${stem.stemType} stem could not be read; its timing evidence was excluded.`);
    }
  }

  evidence.drumEvents.sort((left, right) => left.timestampMs - right.timestampMs);
  evidence.bassEvents.sort((left, right) => left.timestampMs - right.timestampMs);
  evidence.bassPitchNotes.sort((left, right) => left.startMs - right.startMs);
  evidence.melodicEvents.sort((left, right) => left.timestampMs - right.timestampMs);
  evidence.drumProvenance = aggregateGrooveProvenance("drums", source.checksumSha256, drumContributors);
  evidence.bassProvenance = aggregateGrooveProvenance("bass-attacks", source.checksumSha256, bassContributors);
  evidence.bassPitchProvenance = aggregateGrooveProvenance("bass-pitch", source.checksumSha256, bassPitchContributors);
  evidence.melodicProvenance = aggregateGrooveProvenance("melodic-layer-attacks", source.checksumSha256, melodicContributors);
  while (measuredBedGrooveCache.size >= GROOVE_EVIDENCE_CACHE_MAX_ENTRIES) {
    const oldestKey = measuredBedGrooveCache.keys().next().value;
    if (oldestKey === undefined) break;
    measuredBedGrooveCache.delete(oldestKey);
  }
  measuredBedGrooveCache.set(cacheKey, { createdAt: now, evidence });
  return evidence;
}

/**
 * Apply the same donor-drum decision used by automatic-remixes to the actual
 * source-clock composition Mashup Studio currently renders: separated donor
 * stems are combined at t=0, then the resulting bed receives one shared tempo
 * transform. Until donor stems have their own independent placement maps, this
 * recommendation must not pretend to evaluate phrase-specific offsets.
 */
function recommendDonorDrumsForMashup(input: {
  donor: Parameters<typeof planMashup>[0];
  bed: Parameters<typeof planMashup>[1];
  donorEvidence: MeasuredBedGrooveEvidence;
  bedEvidence: MeasuredBedGrooveEvidence;
}): DonorDrumRecommendation {
  const { donor, bed, donorEvidence, bedEvidence } = input;
  const durationMs = Math.min(donor.durationMs, bed.durationMs);
  const placements = durationMs > 0 ? [{
    anchorSectionId: "full-source-clock",
    donorSectionId: "full-source-clock",
    durationMs,
    anchorSourceStartMs: 0,
    donorSourceStartMs: 0,
  }] : [];
  const anchorGrid = trustedAnalysisBeatGrid(bed.beatGridMs, bed.bpmConfidence, bed.beatConfidence);
  const donorGrid = trustedAnalysisBeatGrid(donor.beatGridMs, donor.bpmConfidence, donor.beatConfidence);
  const decision = decideDonorDrumBed({
    anchorGroove: measureStemGroove("drums", bedEvidence.drumEvents, anchorGrid, bed.beatConfidence),
    donorGroove: measureStemGroove("drums", donorEvidence.drumEvents, donorGrid, donor.beatConfidence),
    anchorGrid,
    // The stems are summed before the bed's shared timing map is applied, so
    // their relative pulse is still native-to-native in the actual mixed audio.
    tempoRatio: 1,
    placements,
  });
  return {
    outcome: decision.decision,
    reason: decision.reason,
    measurements: decision.measurements,
  };
}

/**
 * Compare pitch-tracked bass from the current donor separation against the
 * checksum-current separated harmonic stem and bass of the bed. The route's
 * rendered stem composition begins at each source's native t=0; it must not
 * claim a passage-specific bass match that the current stem renderer does not
 * apply.
 */
function recommendDonorBassForMashup(input: {
  donor: Parameters<typeof planMashup>[0];
  bed: Parameters<typeof planMashup>[1];
  donorEvidence: MeasuredBedGrooveEvidence;
  bedEvidence: MeasuredBedGrooveEvidence;
  bedHarmonyChanged: boolean;
}): DonorBassRecommendation {
  const { donor, bed, donorEvidence, bedEvidence, bedHarmonyChanged } = input;
  const harmony = bed.evidence?.features.harmony;
  const measuredBedHarmonyProvenance = harmony?.status === "measured"
    && harmony.provenance.persistence === "database"
    && harmony.provenance.subject === "separated-stem"
    && harmony.provenance.sourceChecksumSha256 === bed.sourceChecksumSha256
    && bed.harmonyEvidenceSource === "separated-stem"
    ? harmony.provenance
    : null;
  const bedHarmonyProvenance = bedHarmonyChanged ? null : measuredBedHarmonyProvenance;
  const bedChords = bedHarmonyProvenance && bed.harmonyEvents
    ? bedChordsFromHarmonyEvents(bed.harmonyEvents)
    : [];
  const decision = decideDonorBassBed({
    donorBass: donorEvidence.bassPitchNotes,
    retainedBedBass: bedEvidence.bassPitchNotes,
    bedChords,
    fromMs: 0,
    toMs: Math.min(donor.durationMs, bed.durationMs),
  });
  if (!bedHarmonyProvenance && decision.outcome === "unavailable") {
    decision.reason = bedHarmonyChanged
      ? "The selected composition changes the bed's harmonic stem, so its original chord timeline no longer describes the resulting bed. No bass recommendation is made."
      : "A current checksum-bound chord timeline from the bed's separated harmonic stem is unavailable; source-mix chords are not used as a substitute.";
  }
  return {
    ...decision,
    provenance: {
      donorBass: donorEvidence.bassPitchProvenance,
      retainedBedBass: bedEvidence.bassPitchProvenance,
      bedHarmony: bedHarmonyProvenance,
    },
  };
}

/**
 * Decode and sum the bed's separated non-vocal stems.
 *
 * Returns ok:false only when no usable separation exists, so the original-file
 * fallback applies. Throws InstrumentalBedError when stems exist but are
 * undecodable, or their provenance or exact alignment cannot be established â€”
 * those must not be silently replaced with the original file.
 */
async function loadInstrumentalBed(
  projectId: string,
  bedId: string,
  resolvedSource?: BedSource,
  omitStemTypes: readonly string[] = [],
): Promise<BedLoadResult> {
  const { info, stems } = resolvedSource ?? await findBedSource(projectId, bedId);
  if (info.source === "original-fallback" || stems.length === 0) {
    return { ok: false, info };
  }

  if (stems.length === 1 && stems[0]!.stemType === "instrumental") {
    const pcm = await stemPcm(stems[0]!.storageKey, stems[0]!.checksumSha256);
    if (pcm === null) {
      throw new InstrumentalBedError(
        "invalid-stem",
        "The separated instrumental stem is not a valid 44.1 kHz stereo WAV. Re-run separation for the instrumental track.",
      );
    }
    return {
      ok: true,
      pcm,
      components: [pcm],
      appliedGain: 1,
      // A combined instrumental has no trustworthy per-role channels.
      analysisStemPcms: [],
      info,
    };
  }

  const decodedStems: Array<InstrumentalBedStem & {
    stemAssetId: string;
    stemChecksumSha256: string;
  }> = [];
  for (const stem of stems) {
    const bytes = await getStorage().getBuffer(stem.storageKey, MAX_STEM_BYTES);
    const actualChecksumSha256 = createHash("sha256").update(bytes).digest("hex");
    if (!stem.checksumSha256 || actualChecksumSha256 !== stem.checksumSha256) {
      throw new InstrumentalBedError(
        "invalid-stem",
        `The separated ${stem.stemType} stem checksum does not match its saved record. Re-run separation for the instrumental track.`,
      );
    }
    const decoded = decodeWav16(new Uint8Array(bytes));
    if (decoded === null || decoded.sampleRate !== RENDER_SAMPLE_RATE) {
      throw new InstrumentalBedError(
        "invalid-stem",
        `The separated ${stem.stemType} stem is not a valid 44.1 kHz WAV. Re-run separation for the instrumental track.`,
      );
    }
    decodedStems.push({
      stemType: stem.stemType,
      sourceAssetId: stem.sourceAssetId,
      separationJobId: stem.separationJobId,
      stemAssetId: stem.id,
      stemChecksumSha256: actualChecksumSha256,
      startMs: 0,
      sampleRate: decoded.sampleRate,
      channels: decoded.channels,
      frames: decoded.frames,
      samples: decoded.samples,
    });
  }

  const bed = sumInstrumentalStems(decodedStems, { omitStemTypes });
  const infoWithStems: BedSourceInfo = {
    ...info,
    includedStemTypes: bed.includedStemTypes as string[],
    replacedStemTypes: bed.replacedStemTypes,
  };
  return {
    ok: true, pcm: bed.pcm, info: infoWithStems, appliedGain: bed.appliedGain,
    components: decodedStems
      .filter((stem) => new Set<string>(bed.includedStemTypes).has(stem.stemType))
      .map((stem) => stem.samples),
    // Both the sum and per-stem events remain on the bed's source clock.
    // Donor stems are rendered separately after placement and never get added
    // here at sample zero as if they already shared the bed timeline.
    analysisStemPcms: [
      ...decodedStems
        .filter((stem) => new Set<string>(bed.includedStemTypes).has(stem.stemType))
        .map((stem) => ({
          stemType: stem.stemType,
          pcm: stem.samples,
          stemAssetId: stem.stemAssetId,
          stemChecksumSha256: stem.stemChecksumSha256,
        })),
    ],
  };
}

/** Exactly the same retained bed balance for preview and editable save. */
function renderBedWithDelivery(
  bedResult: Extract<BedLoadResult, {ok:true}>,
  deliverySpace: { points: Parameters<typeof applyDeliverySpacePoints>[2]; roles?: readonly string[] } | undefined,
  bedId: string,
  separationJobId: string,
): { pcm: Float32Array; appliedGain: number } {
  if (!deliverySpace) return {pcm:bedResult.pcm,appliedGain:bedResult.appliedGain};
  const roles = new Set<string>(deliverySpace.roles ?? ["other"]);
  return sumInstrumentalStems(bedResult.analysisStemPcms.map(part=>({
    stemType:part.stemType,sourceAssetId:bedId,separationJobId,
    startMs:0,sampleRate:RENDER_SAMPLE_RATE,channels:2,frames:part.pcm.length/2,
    samples:roles.has(part.stemType)?applyDeliverySpacePoints(part.pcm,RENDER_SAMPLE_RATE,deliverySpace.points):part.pcm,
  })));
}

async function inspectBed(projectId: string, bedId: string): Promise<BedSourceInfo> {
  const { info } = await findBedSource(projectId, bedId);
  return info;
}

/**
 * Decide â€” and prove â€” the stem composition before a single sample is summed.
 *
 * A donor stem is only "verified" when it was loaded from the donor's one
 * authoritative completed separation run. A bed stem is only removable when
 * the bed is synthesized from separate stems rather than being a premixed
 * file or a single combined `instrumental` stem. Anything less fails closed:
 * the caller gets an error and nothing is omitted, so no response can claim a
 * replacement the audio does not contain.
 */
async function resolveStemComposition(input: {
  projectId: string;
  vocalsId: string;
  vocalsSeparationJobId: string | undefined;
  bedSource: BedSource;
  stemDecisions: Readonly<Record<string, StemCompositionChoice>>;
}): Promise<
  | {
    ok: true;
    composition: RenderedComposition;
    donorStems: Map<string, Float32Array>;
    donorStemAssets: Map<string, typeof stemAssets.$inferSelect>;
  }
  | { ok: false; status: number; error: string }
> {
  const { projectId, bedSource } = input;
  const stemDecisions = { ...input.stemDecisions };
  const requested = Object.entries(stemDecisions)
    .filter((entry): entry is [string, StemLayerMode] => entry[1] === "replace" || entry[1] === "layer")
    .map(([stemType]) => stemType);
  if (requested.length === 0) {
    return {
      ok: true,
      composition: {
        stemLayerMode: "none",
        stemDecisions,
        layeredStemTypes: [],
        replacedBedStemTypes: [],
        bedStemTypes: bedSource.info.includedStemTypes ?? [],
        bedSeparable: bedSource.stems.length > 0
          && !(bedSource.stems.length === 1 && bedSource.stems[0]!.stemType === "instrumental"),
        note: "Default composition: the donor supplies the vocal and the bed keeps its own drums, bass and other.",
      },
      donorStems: new Map(),
      donorStemAssets: new Map(),
    };
  }

  // 1. Which bed stems could actually be removed?
  const indivisible = bedSource.stems.length === 0
    || (bedSource.stems.length === 1 && bedSource.stems[0]!.stemType === "instrumental");
  const bedSeparableStemTypes = indivisible
    ? []
    : bedSource.stems.map((stem) => stem.stemType).filter((type) => INSTRUMENTAL_BED_STEM_TYPES.includes(
      type as (typeof INSTRUMENTAL_BED_STEM_TYPES)[number],
    ));
  const bedIndivisibleReason = bedSource.stems.length === 0
    ? "The instrumental falls back to its original file (no completed stem separation), so there is no separate drum, bass or other stem to remove. A replacement would only add a second part on top. Run separation on the instrumental first, or choose deliberate layering."
    : indivisible
      ? "The instrumental uses a single combined instrumental stem, so it has no separate drum, bass or other stem to remove. A replacement would only add a second part on top. Separate the instrumental into stems first, or choose deliberate layering."
      : null;

  // 2. Which donor stems genuinely exist in the authoritative run?
  const donorStems = new Map<string, Float32Array>();
  const donorStemAssets = new Map<string, typeof stemAssets.$inferSelect>();
  const verifiedDonorStemTypes: string[] = [];
  if (input.vocalsSeparationJobId) {
    const donorStemRows = await db
      .select()
      .from(stemAssets)
      .where(
        and(
          eq(stemAssets.projectId, projectId),
          eq(stemAssets.sourceAssetId, input.vocalsId),
          eq(stemAssets.separationJobId, input.vocalsSeparationJobId),
        ),
      );
    const seenTypes = new Set<string>();
    for (const stemRow of donorStemRows) {
      if (stemRow.stemType === "vocals" || !requested.includes(stemRow.stemType)) continue;
      // Duplicate outputs for one requested role have no canonical winner.
      // Refuse the composition instead of choosing database row order as a
      // hidden musical decision.
      if (seenTypes.has(stemRow.stemType)) {
        return {
          ok: false,
          status: 409,
          error: `The donor has multiple ${stemRow.stemType} stem outputs in one separation run, so Waveyard cannot prove which one the plan should use. Re-run separation and retry.`,
        };
      }
      seenTypes.add(stemRow.stemType);
      // stemPcm returns null unless the bytes decode as 44.1 kHz stereo WAV,
      // so format validation happens before a stem can count as verified.
      const pcm = await stemPcm(stemRow.storageKey, stemRow.checksumSha256).catch(() => null);
      if (pcm && pcm.length > 0) {
        donorStems.set(`donor_${stemRow.stemType}`, pcm);
        donorStemAssets.set(`donor_${stemRow.stemType}`, stemRow);
        verifiedDonorStemTypes.push(stemRow.stemType);
      }
    }
  }

  // 3. Fail closed, or commit to an explicit composition.
  const decision = planIndependentStemComposition({
    stemDecisions,
    bedSeparableStemTypes,
    bedIndivisibleReason,
    verifiedDonorStemTypes,
  });
  if (!decision.ok) {
    return { ok: false, status: 422, error: decision.error };
  }

  const replaced = decision.omittedBedStemTypes;
  return {
    ok: true,
    composition: {
      stemLayerMode: decision.mode === "none" ? "none" : decision.mode,
      stemDecisions: decision.stemDecisions,
      layeredStemTypes: decision.layerStemTypes,
      replacedBedStemTypes: replaced,
      bedStemTypes: bedSeparableStemTypes.filter((type) => !replaced.includes(type)),
      bedSeparable: !indivisible,
      note: decision.note,
    },
    // Only the donor stems that survived verification reach the renderer, so
    // a requested-but-missing layer can never be silently half-applied.
    donorStems: new Map([...donorStems].filter(([name]) => decision.layerStemTypes.includes(name.slice("donor_".length)))),
    donorStemAssets: new Map([...donorStemAssets].filter(([name]) => decision.layerStemTypes.includes(name.slice("donor_".length)))),
  };
}

/** Decode a source's ORIGINAL file (any codec) via the pcm pipeline. */
async function sourcePcm(projectId: string, sourceAssetId: string, tempDir: string, verifyBytes = false): Promise<{ pcm: Float32Array; checksumSha256: string } | null> {
  const [asset] = await db
    .select({ storageKey: sourceAssets.storageKey, checksumSha256: sourceAssets.checksumSha256 })
    .from(sourceAssets)
    .where(and(eq(sourceAssets.id, sourceAssetId), eq(sourceAssets.projectId, projectId)))
    .limit(1);
  if (!asset) return null;
  const filePath = join(tempDir, `source-${randomUUID()}`);
  await getStorage().getToFile(asset.storageKey, filePath);
  if (verifyBytes && await checksumFile(filePath) !== asset.checksumSha256) return null;
  const decoded = await decodeSourceToStereoPcm(filePath, {}, {}, { requireSampleRate: RENDER_SAMPLE_RATE });
  return { pcm: decoded.pcm, checksumSha256: asset.checksumSha256 };
}

function recordRuntimeSourceAnalysis(
  profile: NonNullable<Awaited<ReturnType<typeof loadSourceProfile>>>,
  sourceChecksumSha256: string,
  analysis: ReturnType<typeof analyseStereoPcm>,
) {
  if (!profile.evidence || profile.evidence.source.checksumSha256 !== sourceChecksumSha256) return;
  const provenance: MusicalEvidenceProvenance = {
    analysisEngine: DESKTOP_ANALYSIS_ENGINE,
    analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256,
    persistence: "request",
  };
  if (analysis.bpm !== null && !(profile.evidence.features.tempo.status === "measured" && profile.evidence.features.tempo.provenance.subject === "separated-stem")) {
    profile.evidence.features.tempo = measuredEvidence({
      bpm: analysis.bpm,
      confidence: analysis.bpmConfidence,
    }, provenance);
  }
  if (analysis.musicalKey !== null) {
    profile.evidence.features.key = measuredEvidence({
      key: analysis.musicalKey,
      confidence: analysis.keyConfidence,
    }, provenance);
  }
  if (analysis.beatGridMs !== null && !(profile.evidence.features.beatGrid.status === "measured" && profile.evidence.features.beatGrid.provenance.subject === "separated-stem")) {
    profile.evidence.features.beatGrid = measuredEvidence({
      beatsMs: analysis.beatGridMs,
      confidence: analysis.beatConfidence,
    }, provenance);
  }
}

/**
 * A separated drum stem often exposes a much clearer pulse than the complete
 * mix. Use it only when it belongs to the same completed separation as this
 * source, its bytes match the saved checksum, and its tempo/beat grid clear the
 * same confidence gates used everywhere else. This is request-time evidence;
 * it is deliberately not written into source_analyses as if it came from the
 * original mix.
 */
async function applySeparatedDrumTiming(
  projectId: string,
  profile: NonNullable<Awaited<ReturnType<typeof loadSourceProfile>>>,
  separatedSource: BedSource,
): Promise<void> {
  const separationJobId = separatedSource.info.separationJobId;
  if (!separationJobId || !profile.sourceAssetId || !profile.sourceChecksumSha256) return;
  const [job] = await db.select({ metadata: processingJobs.metadata }).from(processingJobs).where(and(
    eq(processingJobs.id, separationJobId),
    eq(processingJobs.projectId, projectId),
    eq(processingJobs.sourceAssetId, profile.sourceAssetId),
    inArray(processingJobs.type,["separation",PERCUSSION_REPAIR_JOB_TYPE]),
    eq(processingJobs.status, "complete"),
  )).limit(1);
  let jobSourceChecksum: string | null = null;
  try {
    const metadata = JSON.parse(job?.metadata ?? "{}") as Record<string, unknown>;
    jobSourceChecksum = typeof metadata.sourceChecksumSha256 === "string"
      ? metadata.sourceChecksumSha256
      : null;
  } catch {
    // A malformed or absent separation manifest cannot prove which source
    // version generated its stems.
  }
  if (jobSourceChecksum !== profile.sourceChecksumSha256) {
    profile.grooveWarnings = [
      ...(profile.grooveWarnings ?? []),
      "The completed separation is not bound to the current source checksum; its drum timing evidence was excluded.",
    ];
    return;
  }
  const stem = separatedSource.stems.find((candidate) =>
    (candidate.stemType === "drums" || candidate.stemType === "percussion")
    && candidate.projectId === projectId
    && candidate.sourceAssetId === profile.sourceAssetId
    && candidate.separationJobId === separationJobId);
  if (!stem) return;

  let bytes: Buffer;
  try {
    bytes = await getStorage().getBuffer(stem.storageKey, MAX_STEM_BYTES);
  } catch {
    profile.grooveWarnings = [...(profile.grooveWarnings ?? []), "The separated drum stem for this track could not be read; other timing evidence remains in use."];
    return;
  }
  const actualChecksum = createHash("sha256").update(bytes).digest("hex");
  if (actualChecksum !== stem.checksumSha256) {
    profile.grooveWarnings = [...(profile.grooveWarnings ?? []), "The separated drum stem checksum does not match its recorded value; its tempo and beat grid were excluded."];
    return;
  }
  const decoded = decodeWav16(new Uint8Array(bytes));
  if (!decoded || decoded.sampleRate !== RENDER_SAMPLE_RATE || decoded.channels !== 2
    || Math.abs(decoded.frames / RENDER_SAMPLE_RATE * 1000 - profile.durationMs) > 1_100) {
    profile.grooveWarnings = [...(profile.grooveWarnings ?? []), "The separated drum stem is not a full-length 44.1 kHz stereo WAV; its timing evidence was excluded."];
    return;
  }

  // Prefer the exact isolated drum clock already used by the live fitter,
  // rather than re-detecting it with the broad-band source analyser.
  const [durable] = await db.select().from(drumAnalyses).where(and(
    eq(drumAnalyses.projectId, projectId),
    eq(drumAnalyses.sourceAssetId, profile.sourceAssetId),
    eq(drumAnalyses.stemAssetId, stem.id),
    eq(drumAnalyses.sourceChecksumSha256, profile.sourceChecksumSha256),
    eq(drumAnalyses.stemChecksumSha256, actualChecksum),
    eq(drumAnalyses.analysisEngine, LOCAL_DRUM_ANALYSIS_ENGINE),
    eq(drumAnalyses.analysisEngineVersion, LOCAL_DRUM_ANALYSIS_ENGINE_VERSION),
    eq(drumAnalyses.status, "complete"),
  )).limit(1);
  if (durable) {
    let storedGrid: unknown = null;
    try { storedGrid = durable.beatGrid === null ? null : JSON.parse(durable.beatGrid); } catch {}
    const timing = normaliseIsolatedDrumTempoEvidence({
      bpm: durable.bpm,
      bpmConfidence: durable.bpmConfidence,
      beatGrid: storedGrid,
      beatConfidence: durable.beatConfidence,
      durationMs: Math.min(profile.durationMs, Math.round(stem.durationSeconds * 1000)),
    });
    const usable = timing ? selectLiveTempoAnalysis({
      bpm: profile.bpm,
      bpmConfidence: profile.bpmConfidence,
      beatGridMs: profile.beatGridMs ?? null,
      beatConfidence: profile.beatConfidence,
      isolatedDrumTempo: {
        ...timing,
        stemAssetId: stem.id,
        sourceChecksumSha256: profile.sourceChecksumSha256,
        stemChecksumSha256: actualChecksum,
        analysisEngine: durable.analysisEngine,
        analysisEngineVersion: durable.analysisEngineVersion,
      },
    }) : null;
    if (usable?.evidenceSource === "isolated-drums" && timing) {
      profile.bpm = timing.bpm;
      profile.bpmConfidence = timing.bpmConfidence;
      profile.beatGridMs = timing.beatGridMs;
      profile.beatConfidence = timing.beatConfidence;
      profile.beatGridAlignmentConfidence = timing.beatConfidence;
      if (profile.evidence) {
        const provenance: MusicalEvidenceProvenance = {
          analysisEngine: durable.analysisEngine,
          analysisEngineVersion: durable.analysisEngineVersion,
          sourceChecksumSha256: profile.sourceChecksumSha256,
          subject: "separated-stem",
          stemAssetId: stem.id,
          stemType: stem.stemType,
          stemChecksumSha256: actualChecksum,
          persistence: "database",
        };
        profile.evidence.features.tempo = measuredEvidence({ bpm: timing.bpm, confidence: timing.bpmConfidence }, provenance);
        profile.evidence.features.beatGrid = measuredEvidence({ beatsMs: timing.beatGridMs, confidence: timing.beatConfidence }, provenance);
      }
      profile.grooveWarnings = [...(profile.grooveWarnings ?? []), "Timing uses the same checksum-current isolated drum clock as live stem fitting."];
      return;
    }
  }

  const cacheKey = `${stem.id}:${stem.checksumSha256}:${DESKTOP_ANALYSIS_ENGINE_VERSION}`;
  let analysis = separatedStemTimingCache.get(cacheKey);
  if (!analysis) {
    analysis = analyseStereoPcm(decoded.samples);
    while (separatedStemTimingCache.size >= STEM_TIMING_CACHE_MAX_ENTRIES) {
      const oldestKey = separatedStemTimingCache.keys().next().value;
      if (oldestKey === undefined) break;
      separatedStemTimingCache.delete(oldestKey);
    }
    separatedStemTimingCache.set(cacheKey, analysis);
  }
  const stemBpm = trustedAnalysisBpm(analysis.bpm, analysis.bpmConfidence);
  const phaseGrid = measuredIsolatedDrumPhaseGrid(analysis, Math.round(decoded.frames * 1000 / RENDER_SAMPLE_RATE));
  const stemBeatGrid = trustedAnalysisBeatGrid(analysis.beatGridMs, analysis.bpmConfidence, analysis.beatConfidence) ?? phaseGrid;
  if (stemBpm === null && stemBeatGrid === null) return;

  const provenance: MusicalEvidenceProvenance = {
    analysisEngine: DESKTOP_ANALYSIS_ENGINE,
    analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: profile.sourceChecksumSha256,
    subject: "separated-stem",
    stemAssetId: stem.id,
    stemType: stem.stemType,
    stemChecksumSha256: actualChecksum,
    persistence: "request",
  };
  const currentBpmConfidence = profile.bpmConfidence ?? 0;
  if ((stemBpm !== null || phaseGrid !== null) && stemBeatGrid !== null) {
    // Keep the tempo and beat grid from the same isolated drum signal. Mixing
    // full-mix BPM with a different stem's beat phase can produce an
    // internally inconsistent alignment map.
    profile.bpm = stemBpm ?? analysis.bpm;
    profile.bpmConfidence = analysis.bpmConfidence;
    profile.beatGridMs = stemBeatGrid;
    profile.beatConfidence = analysis.beatConfidence;
    profile.beatGridAlignmentConfidence = analysis.beatConfidence;
    if (profile.evidence) {
      profile.evidence.features.tempo = measuredEvidence({
        bpm: profile.bpm!,
        confidence: analysis.bpmConfidence,
      }, provenance);
      profile.evidence.features.beatGrid = measuredEvidence({
        beatsMs: stemBeatGrid,
        confidence: analysis.beatConfidence,
      }, provenance);
    }
  } else {
    if (stemBpm !== null && (trustedAnalysisBpm(profile.bpm, profile.bpmConfidence) === null
      || (analysis.bpmConfidence ?? 0) > currentBpmConfidence)) {
      profile.bpm = stemBpm;
      profile.bpmConfidence = analysis.bpmConfidence;
      if (profile.evidence) {
        profile.evidence.features.tempo = measuredEvidence({
          bpm: stemBpm,
          confidence: analysis.bpmConfidence,
        }, provenance);
      }
    }
    const currentBeatGrid = trustedAnalysisBeatGrid(profile.beatGridMs, profile.bpmConfidence, profile.beatConfidence);
    if (stemBeatGrid !== null && (currentBeatGrid === null
      || (analysis.beatConfidence ?? 0) > (profile.beatConfidence ?? 0))) {
      profile.beatGridMs = stemBeatGrid;
      profile.beatConfidence = analysis.beatConfidence;
      if (profile.evidence) {
        profile.evidence.features.beatGrid = measuredEvidence({
          beatsMs: stemBeatGrid,
          confidence: analysis.beatConfidence,
        }, provenance);
      }
    }
  }
  profile.grooveWarnings = [
    ...(profile.grooveWarnings ?? []),
    `Tempo/beat evidence was measured from the checksum-verified ${stem.stemType} stem of this source's completed separation (request-time, not saved as full-mix analysis).`,
  ];
}

// A small derived result cache; decode and checksum the current bank before
// looking it up. Never let a new model or changed source inherit this clock.
const nativeMeterCache=new Map<string,MeterAliasEvidence|null>();
async function applyNativeMeterAliasTiming(projectId:string,profile:MashupSourceProfile,source:BedSource){
  const packet=profile.evidence;
  const bpm=profile.bpm,confidence=profile.bpmConfidence;
  if(!packet||bpm===null||bpm<70||bpm>120||confidence===null||confidence===undefined||confidence>=.6
    ||!profile.sourceAssetId||!profile.sourceChecksumSha256||packet.source.checksumSha256!==profile.sourceChecksumSha256
    ||source.allStems.length!==4||!source.info.separationJobId)return;
  const roles=["drums","bass","other"] as const;
  const stems=roles.map(role=>source.allStems.find(s=>s.stemType===role));
  if(stems.some(s=>!s||s.projectId!==projectId||s.sourceAssetId!==profile.sourceAssetId
    ||s.separationJobId!==source.info.separationJobId||!/^[a-f0-9]{64}$/i.test(s.checksumSha256??"")))return;
  const [drums,bass,other]=stems as [typeof stemAssets.$inferSelect,typeof stemAssets.$inferSelect,typeof stemAssets.$inferSelect];
  const currentTempo=packet.features.tempo,currentGrid=packet.features.beatGrid;
  if(currentTempo.status!=="measured"||currentGrid.status!=="measured"
    ||[currentTempo,currentGrid].some(e=>e.provenance.subject!=="separated-stem"
      ||e.provenance.stemAssetId!==drums.id||e.provenance.stemChecksumSha256!==drums.checksumSha256
      ||e.provenance.sourceChecksumSha256!==profile.sourceChecksumSha256))return;
  const decoded=await Promise.all([drums,bass,other].map(s=>stemPcm(s.storageKey,s.checksumSha256).catch(()=>null)));
  if(decoded.some(p=>!p))return;
  const [d,b,o]=decoded as [Float32Array,Float32Array,Float32Array];
  if(d.length!==b.length||d.length!==o.length||Math.abs(d.length/2/44.1-profile.durationMs)>1100)return;
  const key=JSON.stringify([projectId,profile.sourceAssetId,profile.sourceChecksumSha256,bpm,confidence,...[drums,bass,other].map(s=>[s.id,s.checksumSha256])]);
  let result=nativeMeterCache.get(key);
  if(result===undefined){
    result=measureThreeToTwoMeterAlias({bpm,bpmConfidence:confidence,drums:d,bass:b,other:o});
    while(nativeMeterCache.size>=6)nativeMeterCache.delete(nativeMeterCache.keys().next().value!);
    nativeMeterCache.set(key,result);
  }
  if(!result)return;
  const provenanceFor=(s:typeof stemAssets.$inferSelect):MusicalEvidenceProvenance=>({
    analysisEngine:DESKTOP_ANALYSIS_ENGINE,analysisEngineVersion:DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256:profile.sourceChecksumSha256!,subject:"separated-stem",
    stemAssetId:s.id,stemType:s.stemType,stemChecksumSha256:s.checksumSha256!,persistence:"request",
  });
  const provenance:MusicalEvidenceProvenance={...provenanceFor(drums),
    analysisEngine:"waveyard-three-to-two-meter",analysisEngineVersion:"1",
    contributors:[provenanceFor(bass),provenanceFor(other)]};
  profile.bpm=result.bpm;profile.bpmConfidence=result.bpmConfidence;
  profile.beatGridMs=result.beatGridMs;profile.beatConfidence=result.beatConfidence;
  profile.beatGridAlignmentConfidence=result.beatConfidence;profile.bpmCandidates=null;
  profile.downbeatGridMs=null;profile.downbeatConfidence=null;
  // Keep measured source-time labels, not beat indices/fingerprints derived
  // from the rejected alias. No new downbeat or semantic phrase is invented.
  profile.sections=profile.sections.map(s=>({...s,startBeatIndex:undefined,endBeatIndex:undefined,passageFingerprint:null}));
  const sections=packet.features.sections;
  profile.evidence={...packet,features:{...packet.features,
    tempo:measuredEvidence({bpm:result.bpm,confidence:result.bpmConfidence},provenance),
    beatGrid:measuredEvidence({beatsMs:result.beatGridMs,confidence:result.beatConfidence},provenance),
    sections:sections.status==="measured"?{...sections,value:sections.value.map(s=>({...s,startBeatIndex:undefined,endBeatIndex:undefined,passageFingerprint:null}))}:sections,
  }};
  profile.grooveWarnings=[...(profile.grooveWarnings??[]),
    `A competing 3:2 drum pulse was resolved by independent recurring bass and instrumental motifs (${result.oldCycle} overlong alias beats versus ${result.newCycle} beats) and stronger alternating drum accents. Using ${result.bpm.toFixed(3)} instead of ${result.oldBpm.toFixed(3)} BPM; bar phase is not claimed.`];
}

const nativeSourceClockCache=new NativeAnalysisCache<NativeClockAssessment>(12);
const selectedInstrumentClockCache=new NativeAnalysisCache<SelectedInstrumentSourceClock|null>(4);
const selectedInstrumentTargetCache=new NativeAnalysisCache<SelectedInstrumentTargetClock|null>(4);
const nativeSubdivisionCache=new NativeAnalysisCache<BoundRecurringSubdivisionEvidence|null>(12);
const nativeRoleFitCache=new NativeAnalysisCache<ReturnType<typeof fitNativeRoleHarmony>>(4);
const selectedInstrumentFitCache=new NativeAnalysisCache<ReturnType<typeof fitNativeSelectedInstrumentClock>>(4);
const nativeInstrumentAlternativeCache=new NativeAnalysisCache<ReturnType<typeof recommendNativeInstrumentAlternative>>(4);
const nativeMasterGainCache=new NativeAnalysisCache<NativeMasterGainMetadata>(6);
const nativeExtendedVocalEntryCache=new NativeAnalysisCache<ReturnType<typeof fitExtendedVocalEntry>>(4);
const nativeVocalEndingCache=new NativeAnalysisCache<ReturnType<typeof fitNativeVocalEnding>>(4);
const nativeVocalBreakdownOpeningCache=new NativeAnalysisCache<ReturnType<typeof chooseNativeVocalBreakdownOpening>>(4);
const automaticVocalOutroCache=new NativeAnalysisCache<ReturnType<typeof chooseAutomaticVocalOutro>>(4);
const shortNativeVocalOutroCache=new NativeAnalysisCache<ReturnType<typeof chooseShortNativeVocalOutro>>(4);
const structuralVocalOutroCache=new NativeAnalysisCache<ReturnType<typeof chooseStructuralVocalOutro>>(4);
const automaticVocalOutroHarmonyCache=new NativeAnalysisCache<ReturnType<typeof fitNativeRoleHarmony>>(4);
const nativeVocalGrooveOpeningCache=new NativeAnalysisCache<ReturnType<typeof inspectVocalGrooveOpening>>(4);
const nativeDrumQuietTailCache=new NativeAnalysisCache<ReturnType<typeof fitNativeDrumQuietTail>>(4);
const nativeVocalLoopCache=new NativeAnalysisCache<{plan:ReturnType<typeof fitNativeVocalLoopTiming>;harmony:ReturnType<typeof fitNativeRoleHarmony>["harmony"]|null}>(4);
const mappedDrumSourceActivityCache=new NativeAnalysisCache<ReturnType<typeof inspectMappedDrumSourceActivity>>(6);
const nativeDrumRoleContrastCache=new NativeAnalysisCache<ReturnType<typeof inspectNativeDrumRoleContrast>>(6);
const nativeDrumLeadInCache=new NativeAnalysisCache<ReturnType<typeof proposeNativeDrumLeadIn>>(4);
const nativeHighBankFidelityCache=new NativeAnalysisCache<ReturnType<typeof measureNativeHighBankFidelity>>(4);
const nativeRawBankReconstructionCache=new NativeAnalysisCache<ReturnType<typeof measureNativeRawBankReconstruction>>(4);
const nativeDrumEntryCache=new NativeAnalysisCache<ReturnType<typeof fitNativeDrumEntry>>(4);
const nativeDrumAttackCache=new NativeAnalysisCache<ReturnType<typeof fitNativeDrumAttackPreparation>>(4);
const nativeTonalOutroCache=new NativeAnalysisCache<ReturnType<typeof fitNativeTonalOutroFade>>(4);
const nativeDrumPulseConflictCache=new NativeAnalysisCache<ReturnType<typeof describeNativeDrumPulseConflict>>(4);
const nativeVocalConflictFamilyCache=new NativeAnalysisCache<ReturnType<typeof measureNativeVocalConflictFamily>>(8);
const nativeVocalConflictVoiceCache=new NativeAnalysisCache<ReturnType<typeof measureNativeVocalConflictVoice>>(4);
const nativeVariableDrumCache=new NativeAnalysisCache<ReturnType<typeof fitNativeVariableDrum>>(4);
const nativeDeepRateCache=new NativeAnalysisCache<DeepRateWitness|null>(8);
const nativeInstrumentRateCache=new NativeAnalysisCache<InstrumentPhysicalWitness|null>(8);
const nativePhysicalSourceCache=new NativeAnalysisCache<PhysicalSourcePulse>(8);
const nativePhysicalDrumCache=new NativeAnalysisCache<ReturnType<typeof fitNativeDrumPhysicalClock>>(4);
const nativeSharedClockDrumCache=new NativeAnalysisCache<{plan:ReturnType<typeof fitSharedClockDrumRestart>}>(4);
const nativeMelodicOriginalCache=new NativeAnalysisCache<ReturnType<typeof weightedPulseEnvelope>>(4);
const nativeMelodicCrossMeterCache=new NativeAnalysisCache<ReturnType<typeof measureNativeMelodicCrossMeter>>(4);
const nativeMelodicRestartCache=new NativeAnalysisCache<{plan:ReturnType<typeof fitNativeMelodicRestart>;refusal:NativeMelodicRestartRefusal|null}>(4);
const nativeStructuredRhythmCache=new NativeAnalysisCache<ReturnType<typeof fitNativeStructuredRhythm>>(2);
const nativeCoherentRhythmCache=new NativeAnalysisCache<ReturnType<typeof fitNativeCoherentRhythmGroup>>(2);
const nativeRhythmSourceBudgetCache=new NativeAnalysisCache<NativeRhythmSourceBudget>(4);
const nativeFusedBassCache=new NativeAnalysisCache<{plan:ReturnType<typeof fitNativeFusedBass>}>(2);
const nativeSelectedVocalFrequencyCache=new NativeAnalysisCache<ReturnType<typeof measureSelectedVocalFrequency>>(4);
const nativeMeterAliasCache=new NativeAnalysisCache<{plan:ReturnType<typeof fitNativeMeterAlias>}>(2);
const nativeFusedBassBalanceCache=new NativeAnalysisCache<ReturnType<typeof fitNativeVocalSpace>|ReturnType<typeof fitNativeRoleGroupBalance>>(2);
const nativeDeepHarmonyCache=new NativeAnalysisCache<ReturnType<typeof fitNativeDeepVocalHarmony>>(4);
const nativeLocalVocalCache=new NativeAnalysisCache<ReturnType<typeof fitNativeLocalVocal>>(2);
const wholeVocalPocketCache=new NativeAnalysisCache<ReturnType<typeof fitWholeVocalPocket>>(4);
const nativeLocalWitnessCache=new NativeAnalysisCache<LocalVocalClockWitness>(6);
const nativeVocalIntensityCache=new NativeAnalysisCache<ReturnType<typeof fitNativeVocalIntensity>>(2);
const nativeFusedVocalCache=new NativeAnalysisCache<ReturnType<typeof fitNativeFusedVocal>>(2);
const nativeDeepVocalBalanceCache=new NativeAnalysisCache<DeepVocalBalance>(4);
const validNativeClockMetadata=(c:NativeClockMetadata|null):boolean=>Boolean(c&&
 Number.isFinite(c.bpm)&&c.bpm>=40&&c.bpm<=240&&Number.isFinite(c.confidence)&&c.confidence>=.7&&
 c.beatGridMs.length>=9&&c.beatGridMs.every((x,i)=>Number.isFinite(x)&&x>=0&&(!i||x>c.beatGridMs[i-1]!)));
const verifiedRoleMetadata=(s:NativeRolePcm)=>[s.sourceId,s.sourceChecksumSha256,s.role,s.stemChecksumSha256,s.sampleRate,s.pcm.length/2];

/** Same exact-original + isolated-drums physical frequency witness as the
 * native Deep audition, for ordinary Full Length with an intact Deep bed.
 * The selected source bank and frame geometry must agree first; no donor
 * role substitutions or unverified phase correction are allowed. */
async function ordinaryDeepPhysicalRate(input:{
 userId:string;projectId:string;tempDir:string;voice:MashupSourceProfile;bed:MashupSourceProfile;
 voiceBank:BedSource;bedBank:BedSource;vocalAudio:Float32Array;bedAudio:Float32Array;legacyRatio:number;
}):Promise<OrdinaryDeepPhysicalRateDecision|undefined>{
 const {projectId,userId,voice,bed,voiceBank,bedBank}=input;
 const exact=(profile:MashupSourceProfile,bank:BedSource,roles:readonly NativePhysicalRole[])=>!!profile.sourceAssetId&&!!profile.sourceChecksumSha256&&
  !!bank.info.separationJobId&&bank.allStems.length===roles.length&&roles.every(role=>bank.allStems.filter(s=>s.stemType===role).length===1)&&
  new Set(bank.allStems.map(s=>s.checksumSha256)).size===roles.length&&bank.allStems.every(s=>s.projectId===projectId&&s.sourceAssetId===profile.sourceAssetId&&s.separationJobId===bank.info.separationJobId&&/^[a-f0-9]{64}$/.test(s.checksumSha256??""));
 if(!exact(bed,bedBank,NATIVE_DEEP_ROLES)||(!exact(voice,voiceBank,NATIVE_ROLES)&&!exact(voice,voiceBank,NATIVE_DEEP_ROLES)))return;
 if(voice.durationMs<45000||voice.durationMs>300000||bed.durationMs<45000||bed.durationMs>300000)return;
 // A weak source pulse alone is not an alternate clock. Bound the analysis
 // to the exact two complete masters, not a short crop or a summed bed.
 await mkdir(input.tempDir,{recursive:true});
 const measured=await Promise.all([[bed,bedBank,input.bedAudio],[voice,voiceBank,input.vocalAudio]].map(async ([profile,bank,audio])=>{
  const p=profile as MashupSourceProfile,b=bank as BedSource,pcm=audio as Float32Array;
  const drum=b.allStems.find(s=>s.stemType==="drums")!;
  const original=await sourcePcm(projectId,p.sourceAssetId!,input.tempDir,true);
  const drums=await stemPcm(drum.storageKey,drum.checksumSha256);
  if(!original||original.checksumSha256!==p.sourceChecksumSha256||!drums||drums.length!==original.pcm.length||
    pcm.length!==original.pcm.length||Math.abs(p.durationMs-original.pcm.length/2/44.1)>1)return null;
  const clockKey=verifiedNativeAnalysisKey({userId,projectId},"source-clock",
   ["shared-source-clock-v3",p.sourceAssetId,original.checksumSha256,drum.id,drum.checksumSha256,44100,original.pcm.length/2]);
  const assessed=nativeSourceClockCache.remember(clockKey,()=>analyseNativeSourceClock(original.pcm,drums),v=>v.ok&&validNativeClockMetadata(v.metadata));
  if(!assessed.ok)return null;
  const metadata=assessed.metadata;
  const key=verifiedNativeAnalysisKey({userId,projectId},"source-clock",["deep-physical-rate-v1-high-subdivision",clockKey]);
  const witness=nativeDeepRateCache.remember(key,()=>{
   const raw=analyseStereoPcm(original.pcm);
   return raw.bpm?measureDeepRateWitness({sourceId:p.sourceAssetId!,sourceChecksumSha256:original.checksumSha256,drumChecksumSha256:drum.checksumSha256!,sourcePcm:original.pcm,drumPcm:drums,originalBpm:raw.bpm,originalCandidates:raw.bpmCandidates??[],selectedBpm:metadata.bpm}):null;
  },()=>true);
  if(!witness)return null;
  const clock:NativeRoleClock={sourceId:p.sourceAssetId!,sourceChecksumSha256:original.checksumSha256,stemChecksums:{drums:drum.checksumSha256!},frames:original.pcm.length/2,sampleRate:44100,...metadata};
  return {clock,witness};
 }));
 const [lead,donor]=measured;
 if(!lead||!donor||lead.witness.selectedFamily!=="same-octave"||donor.witness.selectedFamily!=="unsupported-three-to-two")return;
 const proof=selectNativeDeepPhysicalRate({lead:lead.clock,donor:donor.clock,witnesses:[lead.witness,donor.witness],previousRatio:input.legacyRatio});
 return proof?{proof,lead:lead.clock,donor:donor.clock}:undefined;
}

let rawBankAuditActive=false;
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const tempDir = join(tmpdir(), `arena-mashup-${randomUUID()}`);
  let tempDirCleaned=false;
  try {
    const user = await requireUser();
    const { id: projectId } = await params;
    if (!isUuid(projectId)) return Response.json({ error: "Invalid id parameter." }, { status: 400 });
    await requireProjectRole(user.id, projectId, "editor");

    const body = (await request.json().catch(() => ({}))) as MashupBody;
    const action = typeof body.action === "string" ? body.action : "plan";
    if(body.nativeProtectedVocalTiming!==undefined&&(
      !["plan","render","save"].includes(action)||body.alignmentStrategy!=="full-length"||body.nativeAutoVocalEnding!==true||
      typeof body.nativeLeadSourceId!=="string"||body.nativeLeadSourceId!==body.instrumentalSourceId||typeof body.nativeBankFingerprint!=="string"||
      [body.nativeDeepBacking,body.nativeVocalPlayOnce,body.nativeVocalBreakdownOpening,body.nativeManualVocalEntryMs,body.nativeBackingRepeatStartMs,body.nativeVocalGrooveOpening,
       body.nativeSelectedVocalFrequencyAudition,body.nativeSelectedVocalQuietArrangementAudition,body.nativeSelectedVocalOutroAudition,body.nativeDrumLeadIn].some(v=>v!==undefined)||
      action!=="plan"&&typeof body.nativePlanFingerprint!=="string"))
      return Response.json({error:"Local vocal timing protection is an explicit automatic-ending choice for a complete four-stem native backing."},{status:422});
    if(body.expectedOrdinaryPreviewFingerprint!==undefined &&
      (typeof body.expectedOrdinaryPreviewFingerprint!=="string"||
        !/^[a-f0-9]{64}$/.test(body.expectedOrdinaryPreviewFingerprint)||
        action!=="save"||body.alignmentStrategy!=="full-length"||body.nativeLeadSourceId!==undefined))
      return Response.json({error:"A valid ordinary Full Length preview fingerprint is required."},{status:422});


    const explicitBank = body.nativeVocalBankJobId!==undefined || body.nativeBedBankJobId!==undefined;
    if(explicitBank && ([body.nativeVocalBankJobId,body.nativeBedBankJobId].some(id=>id!==undefined&&(typeof id!=="string"||!isUuid(id))) ||
      (action!=="native-banks" && (body.nativeLeadSourceId===undefined||typeof body.nativeBankFingerprint!=="string"||!["plan","render","save"].includes(action)))))
      return Response.json({error:"Explicit native banks require valid job IDs and a verified native bank fingerprint."},{status:422});
    const vocalJobId=body.nativeVocalBankJobId as string|undefined, bedJobId=body.nativeBedBankJobId as string|undefined;
    if(action==="native-raw-bank-audit"){
      const sourceId=typeof body.sourceAssetId==="string"?body.sourceAssetId:"";
      const jobId=body.rawBankJobId,fingerprint=body.rawBankFingerprint,sourceChecksum=body.rawBankSourceChecksumSha256;
      if(!isUuid(sourceId)||typeof jobId!=="string"||!isUuid(jobId)||typeof fingerprint!=="string"||!/^[a-f0-9]{64}$/.test(fingerprint)||typeof sourceChecksum!=="string"||!/^[a-f0-9]{64}$/.test(sourceChecksum))
        return Response.json({error:"Select one exact complete stock bank."},{status:422});
      await requireProjectRole(user.id,projectId,"owner");
      const [source]=await db.select({storageKey:sourceAssets.storageKey,checksumSha256:sourceAssets.checksumSha256}).from(sourceAssets)
        .where(and(eq(sourceAssets.id,sourceId),eq(sourceAssets.projectId,projectId))).limit(1);
      if(!source)return Response.json({error:"Source unavailable in this project."},{status:404});
      const current=async()=> (await listNativeAuditionBanks(projectId,sourceId)).find(o=>o.jobId===jobId&&o.fingerprint===fingerprint&&o.sourceChecksumSha256===sourceChecksum&&
        (o.kind==="four"&&["stems_4","deep_4s"].includes(o.model)||o.kind==="deep"&&o.model==="deep_6s"));
      const option=source.checksumSha256===sourceChecksum?await current():undefined;
      if(!option)return Response.json({error:"The selected complete stock bank changed."},{status:409});
      const loaded=await findBedSource(projectId,sourceId,jobId);
      const description=describeNativeAuditionBank(sourceId,loaded);
      if(description.jobId!==jobId||description.fingerprint!==fingerprint||description.kind!==option.kind)return Response.json({error:"The selected bank changed."},{status:409});
      const roles=option.kind==="deep"?NATIVE_DEEP_ROLES:NATIVE_ROLES;
      const bindings=(bank:BedSource)=>roles.map(role=>{
        const r=bank.allStems.find(s=>s.stemType===role);
        return r?{role,id:r.id,storageKey:r.storageKey,checksumSha256:r.checksumSha256,sourceAssetId:r.sourceAssetId,separationJobId:r.separationJobId,sampleRate:r.sampleRate,channels:r.channels,format:r.format,codec:r.codec}:null;
      });
      const inputs=bindings(loaded);
      if(inputs.some(r=>!r))return Response.json({error:"The complete selected role bank changed."},{status:409});
      if(rawBankAuditActive)return Response.json({error:"Another source reconstruction measurement is in progress."},{status:409});
      rawBankAuditActive=true;
      const signal=AbortSignal.any([request.signal,AbortSignal.timeout(120000)]);
      try{
        await mkdir(tempDir,{recursive:true});
        const report=await measureStoredNativeRawBank({storage:getStorage(),source,roles:inputs.flatMap(r=>r?[r]:[]),identity:{sourceId,sourceChecksumSha256:sourceChecksum,bankFingerprint:fingerprint,model:option.model},tempDir,signal,maxSourceBytes:MAX_UPLOAD_BYTES}).catch(()=>null);
        await rm(tempDir,{recursive:true,force:true});tempDirCleaned=true;
        if(!report)return Response.json({error:"Exact full-source reconstruction could not be verified. Supports PCM WAV, FLAC, MP3, Ogg, AAC and AIFF up to 15 minutes, with sufficient temporary storage."},{status:422});
        signal.throwIfAborted();
        const latest=await current();
        const [latestSource]=await db.select({storageKey:sourceAssets.storageKey,checksumSha256:sourceAssets.checksumSha256}).from(sourceAssets)
          .where(and(eq(sourceAssets.id,sourceId),eq(sourceAssets.projectId,projectId))).limit(1);
        const latestBank=await findBedSource(projectId,sourceId,jobId);
        const latestDescription=describeNativeAuditionBank(sourceId,latestBank);
        if(!latest||latest.model!==option.model||latest.kind!==option.kind||latestSource?.checksumSha256!==sourceChecksum||latestSource.storageKey!==source.storageKey||
          latestDescription.jobId!==jobId||latestDescription.fingerprint!==fingerprint||JSON.stringify(bindings(latestBank))!==JSON.stringify(inputs))
          return Response.json({error:"The selected source or bank changed during the measurement."},{status:409});
        // Authorize again immediately before returning captured numeric data.
        const latestUser=await requireUser();
        if(latestUser.id!==user.id)return Response.json({error:"Owner changed during the measurement."},{status:403});
        await requireProjectRole(latestUser.id,projectId,"owner");
        signal.throwIfAborted();
        return Response.json({jobId,fingerprint,captureScope:RAW_BANK_CAPTURE_SCOPE,...report},{headers:{"cache-control":"no-store"}});
      }finally{rawBankAuditActive=false;}
    }
    if(action==="native-vocal-bank-audit"||action==="native-rhythm-bank-audit"||action==="native-percussion-bank-repair"){
      const percussionRepair=action==="native-percussion-bank-repair";
      const rhythmAudit=action==="native-rhythm-bank-audit";
      const acceptedKind=(kind:string)=>kind==="four"||rhythmAudit&&kind==="deep";
      const sourceId=typeof body.sourceAssetId==="string"?body.sourceAssetId:"";
      const jobs=body.auditBankJobIds,fingerprints=body.auditBankFingerprints;
      if(!isUuid(sourceId)||!Array.isArray(jobs)||jobs.length!==2||jobs.some(x=>typeof x!=="string"||!isUuid(x))||jobs[0]===jobs[1]||
        !Array.isArray(fingerprints)||fingerprints.length!==2||fingerprints.some(x=>typeof x!=="string"||!/^[a-f0-9]{64}$/.test(x)))
        return Response.json({error:rhythmAudit?"Select two distinct complete separation banks.":"Select two distinct completed four-stem separation banks."},{status:422});
      const [source]=await db.select({checksumSha256:sourceAssets.checksumSha256}).from(sourceAssets)
        .where(and(eq(sourceAssets.id,sourceId),eq(sourceAssets.projectId,projectId))).limit(1);
      if(!source?.checksumSha256)return Response.json({error:"Source unavailable in this project."},{status:404});
      const eligible=await listNativeAuditionBanks(projectId,sourceId);
      if(!jobs.every((id,i)=>eligible.some(o=>o.jobId===id&&acceptedKind(o.kind)&&o.fingerprint===fingerprints[i])))
        return Response.json({error:"A separation bank is no longer current or belongs to a different source."},{status:409});
      const loaded=await Promise.all(jobs.map(id=>findBedSource(projectId,sourceId,id)));
      if(!loaded.every((bank,i)=>{const d=describeNativeAuditionBank(sourceId,bank);return d.jobId===jobs[i]&&acceptedKind(d.kind)&&d.fingerprint===fingerprints[i];}))
        return Response.json({error:"The selected separation bank changed."},{status:409});
      await mkdir(tempDir,{recursive:true});
      const original=await sourcePcm(projectId,sourceId,tempDir,true).catch(()=>null);
      if(!original||original.checksumSha256!==source.checksumSha256)return Response.json({error:"Could not verify the original source bytes."},{status:409});
      if(original.pcm.length>44100*2*360)return Response.json({error:"This full-source comparison currently supports tracks up to six minutes to limit memory use."},{status:422});
      if(percussionRepair){
        // This is an explicit new complete separation candidate, never an
        // automatic switch. Restrict to independently produced four-role
        // banks and copy all untouched role bytes without re-quantization.
        const models=jobs.map(id=>eligible.find(o=>o.jobId===id)?.model);
        if(models[0]===models[1]||models.some(m=>m!=="stems_4"&&m!=="deep_4s"))
          return Response.json({error:"Choose independent Standard and Deep 4 banks for percussion repair."},{status:422});
        const readRepairBank=async(bank:BedSource,index:number)=>{
          const roles:NativeRolePcm[]=[];
          for(const role of NATIVE_ROLES){
            const asset=bank.allStems.find(s=>s.stemType===role);
            const pcm=asset?await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null):null;
            if(!asset||!pcm||pcm.length!==original.pcm.length)return null;
            roles.push({sourceId,sourceChecksumSha256:original.checksumSha256,stemChecksumSha256:asset.checksumSha256,role,sampleRate:44100,pcm});
          }
          return {jobId:jobs[index] as string,model:models[index]!,fingerprint:fingerprints[index] as string,roles};
        };
        const a=await readRepairBank(loaded[0]!,0),b=await readRepairBank(loaded[1]!,1);
        if(!a||!b)return Response.json({error:"Complete checksum-current stem geometry could not be verified."},{status:422});
        const out=deriveNativePercussionBank({sourceId,sourceChecksumSha256:original.checksumSha256,sampleRate:44100,pcm:original.pcm},a,b);
        if(!out.drums||!out.other)return Response.json({report:out.report,bank:null});
        const result=await publishNativePercussionBank({projectId,sourceId,tempDir,report:out.report,base:loaded[0]!.allStems,drums:out.drums,other:out.other});
        return Response.json({report:out.report,bank:{...result.bank,model:"corroborated-percussion-v1"},reused:result.reused},{status:result.reused?200:201});
      }
      if(rhythmAudit){
        // Read and measure one complete bank at a time. Never mix roles from
        // different jobs, or turn a source-level finding into a fader change.
        if(original.pcm.length>44100*2*300)return Response.json({error:"This complete-bank comparison currently supports tracks up to five minutes to limit memory use."},{status:422});
        const readBudget=async(bank:BedSource,index:number):Promise<NativeRhythmBankResult|null>=>{
          const description=describeNativeAuditionBank(sourceId,bank);
          const roles=description.kind==="deep"?NATIVE_DEEP_ROLES:NATIVE_ROLES;
          const pcmBank:NativeRolePcm[]=[];
          for(const role of roles){
            const asset=bank.allStems.find(s=>s.stemType===role);
            const pcm=asset?await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null):null;
            if(!asset||!pcm||pcm.length!==original.pcm.length)return null;
            pcmBank.push({sourceId,sourceChecksumSha256:original.checksumSha256,stemChecksumSha256:asset.checksumSha256,role,sampleRate:44100,pcm});
          }
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
            ["rhythm-bank-comparison-v1",sourceId,original.checksumSha256,jobs[index],fingerprints[index],pcmBank.map(verifiedRoleMetadata)]);
          const budget=nativeRhythmSourceBudgetCache.remember(key,()=>measureNativeRhythmSourceBudget({sourceId,sourceChecksumSha256:original.checksumSha256,pcm:original.pcm},pcmBank),value=>value.status!=="unverified");
          // A separate whole-bank upper-spectrum comparison only on explicit
          // same-layout four-role audits, never on every mashup plan.
          const high=description.kind==="four"?nativeHighBankFidelityCache.remember(verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["complete-bank-upper-spectrum-v1",key]),()=>measureNativeHighBankFidelity({sourceId,sourceChecksumSha256:original.checksumSha256,pcm:original.pcm},pcmBank),v=>!!v):null;
          const model=eligible.find(o=>o.jobId===jobs[index])?.model;
          const reconstruction=model?nativeRawBankReconstructionCache.remember(verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["raw-primary-bank-reconstruction-v1",key,model]),()=>measureNativeRawBankReconstruction({sourceId,sourceChecksumSha256:original.checksumSha256,pcm:original.pcm},pcmBank,{bankFingerprint:fingerprints[index] as string,model}),v=>!!v):null;
          return {jobId:jobs[index] as string,budget,...(high?{high}:{}),...(reconstruction?{reconstruction}:{})};
        };
        const a=await readBudget(loaded[0]!,0),b=await readBudget(loaded[1]!,1);
        if(!a||!b)return Response.json({error:"Complete checksum-current stem geometry could not be verified."},{status:422});
        const current=await listNativeAuditionBanks(projectId,sourceId);
        if(!jobs.every((id,i)=>current.some(o=>o.jobId===id&&acceptedKind(o.kind)&&o.fingerprint===fingerprints[i])))
          return Response.json({error:"A separation changed during the comparison."},{status:409});
        return Response.json({fingerprints,report:compareNativeRhythmBanks(a,b)});
      }
      const readBank=async(bank:BedSource,index:number)=>{
        const read=async(role:"vocals"|"other"):Promise<NativeRolePcm|null>=>{
          const asset=bank.allStems.find(s=>s.stemType===role);
          const pcm=asset?await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null):null;
          if(!asset||!pcm||pcm.length!==original.pcm.length)return null;
          return {sourceId,sourceChecksumSha256:original.checksumSha256,stemChecksumSha256:asset.checksumSha256,role,sampleRate:44100,pcm};
        };
        const vocals=await read("vocals"),other=await read("other");
        return vocals&&other?{jobId:jobs[index] as string,vocals,other}:null;
      };
      const a=await readBank(loaded[0]!,0),b=await readBank(loaded[1]!,1);
      if(!a||!b)return Response.json({error:"The exact selected role assets could not be verified."},{status:422});
      const current=await listNativeAuditionBanks(projectId,sourceId);
      if(!jobs.every((id,i)=>current.some(o=>o.jobId===id&&acceptedKind(o.kind)&&o.fingerprint===fingerprints[i])))
        return Response.json({error:"A separation changed during the comparison."},{status:409});
      const report=measureNativeVocalBankDisagreement({sourceId,sourceChecksumSha256:original.checksumSha256,sampleRate:44100,pcm:original.pcm},a,b);
      return Response.json({fingerprints,report});
    }

    if(action==="native-banks"){
      const vocalsId=typeof body.vocalsSourceId==="string"?body.vocalsSourceId:"",bedId=typeof body.instrumentalSourceId==="string"?body.instrumentalSourceId:"";
      if(!isUuid(vocalsId)||!isUuid(bedId)||vocalsId===bedId)return Response.json({error:"Pick two different sources."},{status:400});
      const [vocalBank,bedBank,vocalOptions,bedOptions]=await Promise.all([
        findBedSource(projectId,vocalsId,vocalJobId),findBedSource(projectId,bedId,bedJobId),
        listNativeAuditionBanks(projectId,vocalsId),listNativeAuditionBanks(projectId,bedId)]);
      const banks=describeNativeAuditionBanks(vocalsId,vocalBank,bedId,bedBank);
      if((vocalJobId&&banks.vocal.jobId!==vocalJobId)||(bedJobId&&banks.bed.jobId!==bedJobId))
        return Response.json({error:"The requested separation bank is no longer complete and checksum-current for that source."},{status:409});
      return Response.json({...banks,vocalOptions,bedOptions});
    }
    if (action === "plan" || action === "compare" || action === "render" || action === "save") {
      const vocalsId = typeof body.vocalsSourceId === "string" ? body.vocalsSourceId : "";
      const bedId = typeof body.instrumentalSourceId === "string" ? body.instrumentalSourceId : "";
      if (!isUuid(vocalsId) || !isUuid(bedId)) {
        return Response.json({ error: "Pick both a vocal track and an instrumental track." }, { status: 400 });
      }
      if (vocalsId === bedId) {
        return Response.json({ error: "Pick two different tracks â€” the mashup needs a vocal source and an instrumental source." }, { status: 400 });
      }
      if (body.nativeLeadSourceId !== undefined && ((body.nativeLeadSourceId !== vocalsId && body.nativeLeadSourceId !== bedId)
        || body.alignmentStrategy !== "full-length" || !["plan", "render","save"].includes(action)
        || body.stemDecisions === undefined || body.layerStemTypes !== undefined || body.stemLayerMode !== undefined)) {
        return Response.json({error:"Native-source-clock requires an explicit full-length native source and independent role selections."},{status:422});
      }
      if(body.nativeDrumLeadIn!==undefined&&(body.nativeDrumLeadIn!==true||body.nativeLeadSourceId!==vocalsId||body.nativeDeepBacking===true||
        typeof body.nativeBankFingerprint!=="string"||!["plan","render","save"].includes(action)||(action!=="plan"&&typeof body.nativePlanFingerprint!=="string")))
        return Response.json({error:"A native drum lead-in is an explicit full-length drum-only audition with verified bank and arrangement receipts."},{status:422});
      const quietKeep=action==="save"&&body.nativeSelectedVocalQuietArrangementAudition===true&&body.nativeSelectedVocalFrequencyAudition===true;
      if(body.nativeQuietPreviewWavSha256!==undefined&&(!quietKeep||typeof body.nativeQuietPreviewWavSha256!=="string"||!/^[a-f0-9]{64}$/.test(body.nativeQuietPreviewWavSha256)))
        return Response.json({error:"Only an explicit quiet arrangement Keep accepts its exact rendered WAV identity."},{status:422});
      if(quietKeep&&typeof body.nativeQuietPreviewWavSha256!=="string")
        return Response.json({error:"Render and verify the quiet arrangement before keeping it."},{status:422});
      if(body.nativeSelectedVocalOutroAudition!==undefined&&(body.nativeSelectedVocalOutroAudition!==true||body.nativeSelectedVocalQuietArrangementAudition!==true||body.nativeSelectedVocalFrequencyAudition!==true))
        return Response.json({error:"Vocal outro requires the explicit quiet arrangement preview."},{status:422});
      if(body.nativeSelectedVocalQuietArrangementAudition!==undefined&&(body.nativeSelectedVocalQuietArrangementAudition!==true||body.nativeSelectedVocalFrequencyAudition!==true))
        return Response.json({error:"Quiet arrangement requires the explicit selected-vocal frequency preview."},{status:422});
      if(body.nativeSelectedVocalFrequencyAudition!==undefined&&(body.nativeSelectedVocalFrequencyAudition!==true||body.nativeLeadSourceId!==bedId||body.nativeDeepBacking===true||
        (!["plan","render"].includes(action)&&!quietKeep)||body.nativeVocalPlayOnce!==undefined||body.nativeAutoVocalEnding!==undefined||body.nativeVocalGrooveOpening!==undefined||
        body.nativeManualVocalEntryMs!==undefined||body.nativeBackingRepeatStartMs!==undefined||body.nativeGroupBalance!==undefined&&body.nativeGroupBalance!==false||
        typeof body.nativeBankFingerprint!=="string"||((action==="render"||quietKeep)&&typeof body.nativePlanFingerprint!=="string")))
        return Response.json({error:"Selected-vocal frequency alone is preview-only; the exact quiet arrangement may be kept explicitly after render. Use original Standard backing and levels, no other timing choices."},{status:422});
      if(body.nativeVocalBreakdownOpening!==undefined&&(body.nativeVocalBreakdownOpening!==true||body.nativeAutoVocalEnding!==true))
        return Response.json({error:"A breakdown opening requires the verified automatic complete-vocal arrangement."},{status:422});
      if(body.nativeAutoVocalEnding!==undefined&&(body.nativeAutoVocalEnding!==true||body.nativeLeadSourceId!==bedId||body.nativeDeepBacking===true||body.nativeVocalPlayOnce!==undefined||body.nativeVocalGrooveOpening!==undefined||body.nativeManualVocalEntryMs!==undefined||body.nativeBackingRepeatStartMs!==undefined||typeof body.nativeBankFingerprint!=="string"||(action!=="plan"&&typeof body.nativePlanFingerprint!=="string")))
        return Response.json({error:"Automatic vocal ending requires verified Standard backing and its own complete-vocal arrangement choice."},{status:422});
      if(body.nativeVocalPlayOnce!==undefined&&(body.nativeVocalPlayOnce!==true||body.nativeLeadSourceId!==bedId||body.nativeDeepVocalBalance===true))
        return Response.json({error:"A complete-vocal instrumental outro requires the explicit four-lane backing lead."},{status:422});
      if(body.nativeManualVocalEntryMs!==undefined&&(manualVocalCueFrames(body.nativeManualVocalEntryMs)===null||body.nativeLeadSourceId!==bedId||body.nativeDeepBacking===true||body.nativeVocalGrooveOpening!==undefined||typeof body.nativeBankFingerprint!=="string"||
        (action!=="plan"&&typeof body.nativePlanFingerprint!=="string")))
        return Response.json({error:"Manual vocal entry requires a verified Standard backing bank, a complete vocalist, and a start cue between 0 and 15000 ms."},{status:422});
      if(body.nativeBackingRepeatStartMs!==undefined&&(manualBackingRepeatCueFrames(body.nativeBackingRepeatStartMs)===null||body.nativeLeadSourceId!==bedId||body.nativeDeepBacking===true||body.nativeVocalPlayOnce!==undefined||body.nativeManualVocalEntryMs!==undefined||body.nativeVocalGrooveOpening!==undefined||typeof body.nativeBankFingerprint!=="string"||(action!=="plan"&&typeof body.nativePlanFingerprint!=="string")))
        return Response.json({error:"An exact backing repeat source cue requires an intact Standard backing, complete vocalist and verified plan receipt. Choose it separately from a vocal entry or ending edit."},{status:422});
      if(body.nativeVocalGrooveOpening!==undefined&&(body.nativeVocalGrooveOpening!==true||body.nativeVocalPlayOnce!==true||body.nativeDeepBacking===true))
        return Response.json({error:"A measured groove opening requires an explicit complete-vocal once arrangement."},{status:422});
      if(body.nativeDeepVocalBalance!==undefined&&(body.nativeDeepVocalBalance!==true||body.nativeDeepBacking!==true))
        return Response.json({error:"Deep vocal balance requires the explicit six-lane backing preset."},{status:422});
      if(body.nativeDeepBacking!==undefined&&(body.nativeDeepBacking!==true||body.nativeLeadSourceId===undefined))
        return Response.json({error:"Deep backing requires explicit native source clock."},{status:422});
      if(body.nativeSourceSubdivisionContext!==undefined&&(typeof body.nativeSourceSubdivisionContext!=="boolean"||body.nativeLeadSourceId===undefined))
        return Response.json({error:"Source groove context requires a native source-clock plan."},{status:422});
      if(body.nativeGroupBalance!==undefined&&((typeof body.nativeGroupBalance!=="boolean"&&body.nativeGroupBalance!=="vocal-space")||body.nativeLeadSourceId===undefined))
        return Response.json({error:"Group balance requires the explicit native source clock."},{status:422});
      if(body.nativeBassRenderMode!==undefined&&((body.nativeBassRenderMode!=="fused-bass-v1"&&body.nativeBassRenderMode!=="legacy")||body.nativeLeadSourceId===undefined||body.nativeDeepBacking===true&&body.nativeBassRenderMode!=="legacy"))
        return Response.json({error:"Fused bass preparation requires the explicit four-lane native source clock."},{status:422});
      if(body.nativeBankFingerprint!==undefined&&(typeof body.nativeBankFingerprint!=="string"||! /^[a-f0-9]{64}$/.test(body.nativeBankFingerprint)||body.nativeLeadSourceId===undefined))
        return Response.json({error:"A valid native separation bank fingerprint is required."},{status:422});
      if(body.nativePlanFingerprint!==undefined&&(typeof body.nativePlanFingerprint!=="string"||
        !/^[a-f0-9]{64}$/.test(body.nativePlanFingerprint)||body.nativeLeadSourceId===undefined||!["render","save"].includes(action)))
        return Response.json({error:"A valid native preview fingerprint is required."},{status:422});
      const requestedStrategy = body.alignmentStrategy;
      if (requestedStrategy !== undefined
        && !MASHUP_ALIGNMENT_CANDIDATES.some((candidate) => candidate.id === requestedStrategy)) {
        return Response.json({ error: "Choose a supported mashup alignment strategy." }, { status: 400 });
      }
      const alignmentStrategy = (requestedStrategy ?? "phrase-aware") as MashupAlignmentStrategy;
      let stemDecisions: Record<string, StemCompositionChoice>;
      if (body.stemDecisions !== undefined) {
        if (body.layerStemTypes !== undefined || body.stemLayerMode !== undefined) {
          return Response.json({
            error: "Use stemDecisions by itself; do not combine it with legacy layerStemTypes or stemLayerMode.",
          }, { status: 400 });
        }
        const parsedDecisions = parseStemDecisions(body.stemDecisions, [], "replace");
        if (!parsedDecisions.ok) return Response.json({ error: parsedDecisions.error }, { status: 400 });
        if (body.nativeLeadSourceId!==undefined&&!explicitNativeRolesMatch(body.stemDecisions,body.nativeDeepBacking===true))
          return Response.json({error:"The explicit native role selection contains a role outside the selected four- or six-lane bank."},{status:422});
        stemDecisions = parsedDecisions.decisions;
      } else {
        const parsedLayers = parseLayerStemTypes(body.layerStemTypes);
        if (!parsedLayers.ok) return Response.json({ error: parsedLayers.error }, { status: 400 });
        const parsedLayerMode = parseStemLayerMode(body.stemLayerMode);
        if (!parsedLayerMode.ok) return Response.json({ error: parsedLayerMode.error }, { status: 400 });
        const parsedDecisions = parseStemDecisions(undefined, parsedLayers.types, parsedLayerMode.mode);
        if (!parsedDecisions.ok) return Response.json({ error: parsedDecisions.error }, { status: 400 });
        stemDecisions = parsedDecisions.decisions;
      }
      const [resolvedVocalSource, resolvedBedSource] = await Promise.all([
        findBedSource(projectId, vocalsId, vocalJobId),
        findBedSource(projectId, bedId, bedJobId),
      ]);
      const nativeBanks=body.nativeLeadSourceId!==undefined?describeNativeAuditionBanks(vocalsId,resolvedVocalSource,bedId,resolvedBedSource):null;
      if((vocalJobId&&nativeBanks?.vocal.jobId!==vocalJobId)||(bedJobId&&nativeBanks?.bed.jobId!==bedJobId)||
        (body.nativeBankFingerprint!==undefined&&body.nativeBankFingerprint!==nativeBanks?.nativeBankFingerprint))
        return Response.json({error:"The selected separation bank changed. Refresh stem choices and audition again."},{status:409});
      // `bed` is deliberately reassignable: when a bed role is removed, the
      // planner must not use timing/section evidence from that removed role.
      // Donor stems remain on their own source clock until placement.
      const planningVocalsStem = resolvedVocalSource.allStems.find((stem) => stem.stemType === "vocals");
      const selectedVocalStem = planningVocalsStem && planningVocalsStem.projectId===projectId
        && planningVocalsStem.sourceAssetId===vocalsId
        && planningVocalsStem.separationJobId===resolvedVocalSource.info.separationJobId
        && /^[a-f0-9]{64}$/.test(planningVocalsStem.checksumSha256??"")
        ? {id:planningVocalsStem.id,checksumSha256:planningVocalsStem.checksumSha256,separationJobId:planningVocalsStem.separationJobId}
        : null;
      const [vocals, originalBed] = await Promise.all([
        loadSourceProfile(projectId, vocalsId, "vocals", db, {
          separationJobId: resolvedVocalSource.info.separationJobId,
          selectedVocalStem,
          selectedDrumAssetId:(resolvedVocalSource.allStems.find(s=>s.stemType==="drums") ?? resolvedVocalSource.allStems.find(s=>s.stemType==="percussion"))?.id ?? null,
        }),
        loadSourceProfile(projectId, bedId, "instrumental", db, {
          separationJobId: resolvedBedSource.info.separationJobId,
          selectedDrumAssetId:(resolvedBedSource.allStems.find(s=>s.stemType==="drums") ?? resolvedBedSource.allStems.find(s=>s.stemType==="percussion"))?.id ?? null,
        }),
      ]);
      if (vocals === null || originalBed === null) {
        return Response.json({ error: "One of the tracks is not in this project." }, { status: 404 });
      }
      let bed = originalBed;
      await Promise.all([
        applySeparatedDrumTiming(projectId, vocals, resolvedVocalSource),
        applySeparatedDrumTiming(projectId, bed, resolvedBedSource),
      ]);

      // If either profile lacks BPM or key analysis, decode real PCM, analyse on the fly, and persist
      if (vocals.bpm === null || vocals.musicalKey === null) {
        await mkdir(tempDir, { recursive: true });
        const vPcm = await sourcePcm(projectId, vocalsId, tempDir);
        if (vPcm?.pcm && vPcm.checksumSha256 === vocals.sourceChecksumSha256) {
          const analysis = analyseStereoPcm(vPcm.pcm);
          if (vocals.bpm === null && analysis.bpm) vocals.bpm = analysis.bpm;
          if (vocals.bpmConfidence === null || vocals.bpmConfidence === undefined) vocals.bpmConfidence = analysis.bpmConfidence;
          if (vocals.musicalKey === null && analysis.musicalKey) vocals.musicalKey = analysis.musicalKey;
          if (vocals.keyConfidence === null || vocals.keyConfidence === undefined) vocals.keyConfidence = analysis.keyConfidence;
          if (!vocals.beatGridMs && analysis.beatGridMs) vocals.beatGridMs = analysis.beatGridMs;
          if (vocals.beatConfidence === null || vocals.beatConfidence === undefined) vocals.beatConfidence = analysis.beatConfidence;
          if (!vocals.downbeatGridMs && analysis.downbeatGridMs) vocals.downbeatGridMs = analysis.downbeatGridMs;
          if (vocals.downbeatConfidence === null || vocals.downbeatConfidence === undefined) vocals.downbeatConfidence = analysis.downbeatConfidence;
          recordRuntimeSourceAnalysis(vocals, vPcm.checksumSha256, analysis);

          // Persist analysis so subsequent runs reuse the analysis result
          try {
            await db.insert(sourceAnalyses).values({
                projectId,
                sourceAssetId: vocalsId,
                status: "complete",
                stage: "complete",
                idempotencyKey: `mashup-onthefly-${vocalsId}`,
                analysisEngine: DESKTOP_ANALYSIS_ENGINE,
                analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
                sourceChecksumSha256: vPcm.checksumSha256,
                bpm: analysis.bpm,
                bpmConfidence: analysis.bpmConfidence,
                musicalKey: analysis.musicalKey,
                keyConfidence: analysis.keyConfidence,
                beatGrid: analysis.beatGridMs ? JSON.stringify(analysis.beatGridMs) : null,
                beatConfidence: analysis.beatConfidence,
                downbeatGrid: analysis.downbeatGridMs ? JSON.stringify(analysis.downbeatGridMs) : null,
                downbeatConfidence: analysis.downbeatConfidence,
                completedAt: new Date(),
              }).onConflictDoNothing();
          } catch {
            // Non-blocking if concurrent or read-only
          }
        }
      }
      if (bed.bpm === null || bed.musicalKey === null) {
        await mkdir(tempDir, { recursive: true });
        const bPcm = await sourcePcm(projectId, bedId, tempDir);
        if (bPcm?.pcm && bPcm.checksumSha256 === bed.sourceChecksumSha256) {
          const analysis = analyseStereoPcm(bPcm.pcm);
          if (bed.bpm === null && analysis.bpm) bed.bpm = analysis.bpm;
          if (bed.bpmConfidence === null || bed.bpmConfidence === undefined) bed.bpmConfidence = analysis.bpmConfidence;
          if (bed.musicalKey === null && analysis.musicalKey) bed.musicalKey = analysis.musicalKey;
          if (bed.keyConfidence === null || bed.keyConfidence === undefined) bed.keyConfidence = analysis.keyConfidence;
          if (!bed.beatGridMs && analysis.beatGridMs) bed.beatGridMs = analysis.beatGridMs;
          if (bed.beatConfidence === null || bed.beatConfidence === undefined) bed.beatConfidence = analysis.beatConfidence;
          if (!bed.downbeatGridMs && analysis.downbeatGridMs) bed.downbeatGridMs = analysis.downbeatGridMs;
          if (bed.downbeatConfidence === null || bed.downbeatConfidence === undefined) bed.downbeatConfidence = analysis.downbeatConfidence;
          recordRuntimeSourceAnalysis(bed, bPcm.checksumSha256, analysis);

          // Persist analysis so subsequent runs reuse the analysis result
          try {
            await db.insert(sourceAnalyses).values({
                projectId,
                sourceAssetId: bedId,
                status: "complete",
                stage: "complete",
                idempotencyKey: `mashup-onthefly-${bedId}`,
                analysisEngine: DESKTOP_ANALYSIS_ENGINE,
                analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
                sourceChecksumSha256: bPcm.checksumSha256,
                bpm: analysis.bpm,
                bpmConfidence: analysis.bpmConfidence,
                musicalKey: analysis.musicalKey,
                keyConfidence: analysis.keyConfidence,
                beatGrid: analysis.beatGridMs ? JSON.stringify(analysis.beatGridMs) : null,
                beatConfidence: analysis.beatConfidence,
                downbeatGrid: analysis.downbeatGridMs ? JSON.stringify(analysis.downbeatGridMs) : null,
                downbeatConfidence: analysis.downbeatConfidence,
                completedAt: new Date(),
              }).onConflictDoNothing();
          } catch {
            // Non-blocking if concurrent or read-only
          }
        }
      }

      const grooveEvidence = await loadMeasuredBedGrooveEvidence(
        projectId,
        bedId,
        resolvedBedSource.info.separationJobId,
        alignmentStrategy === "full-length" && stemDecisions.bass === "retain"
          && ["other","guitar","piano"].some(role=>stemDecisions[role]!=="retain"),
      );
      if(alignmentStrategy==="full-length"&&action!=="compare")await Promise.all([
        applyNativeMeterAliasTiming(projectId,vocals,resolvedVocalSource),
        applyNativeMeterAliasTiming(projectId,bed,resolvedBedSource),
      ]);
      if (body.nativeLeadSourceId === vocalsId || body.nativeLeadSourceId === bedId) {
        const nativeLeadId=body.nativeLeadSourceId;
        // Do not let bed composition re-analysis assign the minority donor the
        // master clock. A verified native lead's own roles remain on that clock.
        const deepBacking=body.nativeDeepBacking===true;
        const physicalRoles=deepBacking?NATIVE_DEEP_ROLES:NATIVE_ROLES;
        const exactBank=(bank:typeof resolvedVocalSource,expected:readonly NativePhysicalRole[])=>
          bank.allStems.length===expected.length&&expected.every(role=>bank.allStems.filter(s=>s.stemType===role).length===1)&&
          new Set(bank.allStems.map(s=>s.checksumSha256)).size===expected.length;
        const deepBassDonor=!deepBacking&&nativeLeadId===vocalsId&&exactBank(resolvedVocalSource,NATIVE_ROLES)&&exactBank(resolvedBedSource,NATIVE_DEEP_ROLES)&&stemDecisions.bass==="retain"&&stemDecisions.drums==="replace"&&stemDecisions.other==="replace"&&typeof body.stemDecisions==="object"&&body.stemDecisions!==null&&Object.keys(body.stemDecisions).every(role=>NATIVE_ROLES.includes(role as NativeRole));
        if (deepBacking?(nativeLeadId!==bedId||body.nativeGroupBalance===true||body.nativeGroupBalance==="vocal-space"||
            Object.values(stemDecisions).some(decision=>decision!=="retain")||
            !exactBank(resolvedBedSource,NATIVE_DEEP_ROLES)||!(exactBank(resolvedVocalSource,NATIVE_ROLES)||exactBank(resolvedVocalSource,NATIVE_DEEP_ROLES))):
          !deepBassDonor&&[resolvedVocalSource,resolvedBedSource].some(bank => bank.allStems.length !== 4 ||
            NATIVE_ROLES.some(role => bank.allStems.filter(s=>s.stemType===role).length!==1)) ||
          NATIVE_ROLES.some(role=>role!=="vocals" && stemDecisions[role]!=="retain" && stemDecisions[role]!=="replace") ||
          Object.entries(stemDecisions).some(([role,decision])=>!NATIVE_ROLES.includes(role as NativeRole)&&decision!=="retain")) {
          return Response.json({error:"Native-source-clock requires verified four-role banks, explicit six-lane native backing, or a Standard lead with only a Deep donor bass selected."},{status:422});
        }
        const roles = Object.fromEntries(NATIVE_ROLES.map(role=>[role,
          role==="vocals" || stemDecisions[role]==="replace" ? vocalsId : bedId])) as Record<NativeRole,string>;
        if(body.nativeAutoVocalEnding===true&&NATIVE_ROLES.some(role=>role!=="vocals"&&roles[role]!==bedId))
          return Response.json({error:"Automatic vocal ending requires all three original backing lanes."},{status:422});
        const selectedRoleSource=(r:NativePhysicalRole)=>r==="guitar"||r==="piano"?bedId:roles[r];
        const replacementRoles=NATIVE_ROLES.filter(role=>roles[role]!==nativeLeadId);
        const rhythmWithPitch=replacementRoles.length===2&&replacementRoles.includes("drums")&&
          (replacementRoles.includes("bass")||replacementRoles.includes("other"));
        const melodicGroupRequested=!deepBacking&&nativeLeadId===vocalsId&&replacementRoles.length===2&&replacementRoles.includes("bass")&&replacementRoles.includes("other");
        if (nativeLeadId===vocalsId ? replacementRoles.length!==1&&!rhythmWithPitch&&!melodicGroupRequested :
            roles.bass!==bedId||roles.other!==bedId)
          return Response.json({error:"Native-source-clock preview supports one fitted backing role, a selected rhythm pair with drums, a verified Bass + Instruments pair, or donor vocalist with both native bass and instruments."},{status:422});
        await mkdir(tempDir,{recursive:true});
        const clocks:NativeRoleClock[]=[];
        const localVocalWitnesses:LocalVocalClockWitness[]=[];
        const localVocalRequested=!deepBacking&&selectedRoleSource("vocals")!==nativeLeadId&&physicalRoles.filter(r=>r!=="vocals").every(r=>selectedRoleSource(r)===nativeLeadId);
        const longVocalObservation=localVocalRequested&&Math.max(vocals.durationMs,originalBed.durationMs)>WHOLE_VOCAL_PLACEMENT_MAX_SECONDS*1000;
        const subdivisionEvidence=new Map<string,BoundRecurringSubdivisionEvidence>();
        const inspectSubdivision=action==="plan"&&(body.nativeSourceSubdivisionContext===true||process.env.WAVEYARD_SOURCE_SUBDIVISION_CONTEXT==="1");
        const recoveredSourceClocks=new Set<string>();
        let tripleAliasClock:{sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;sampleRate:44100;proof:NonNullable<Extract<NativeClockAssessment,{ok:true}>["tripleAliasRecovery"]>}|null=null;
        const selected:NativeRolePcm[]=[];
        let vocalRoleCoverage:NativeVocalRoleCoverage|null=null;
        const deepVocalBalance=deepBacking&&body.nativeDeepVocalBalance===true;
        let deepReference:NativeRolePcm|null=null,deepSource:DeepVocalSourceEvidence|null=null;
        let nativeOriginalDrums:NativeRolePcm|null=null;
        let nativeFullOriginal:Float32Array|null=null;
        let donorFullOriginal:Float32Array|null=null;
        let nativeRhythmSourceBudget:NativeRhythmSourceBudget|undefined;
        const ordinarySourceBudgets:{position:"native"|"incoming";budget:NativeRhythmSourceBudget}[]=[];
        const coherentGroupRequested=!deepBacking&&roles.vocals===nativeLeadId&&roles.other===nativeLeadId&&roles.drums!==nativeLeadId&&roles.bass===roles.drums;
        const physicalDrumRequested=!deepBacking&&nativeLeadId===vocalsId&&replacementRoles.length===1&&replacementRoles[0]==="drums";
        if(body.nativeDrumLeadIn===true&&!physicalDrumRequested)return Response.json({error:"Native drum lead-in requires only the incoming Drums role, with the original vocal, Bass and Instruments retained."},{status:422});
        const physicalOriginals:PhysicalSourcePulse[]=[];
        const deepRateWitnesses:DeepRateWitness[]=[];
        const instrumentRateWitnesses:InstrumentPhysicalWitness[]=[];
        let instrumentDonorDrum:NativeRolePcm|null=null;
        let selectedInstrumentClock:{sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;value:SelectedInstrumentSourceClock}|null=null;
        let selectedInstrumentTarget:{sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;value:SelectedInstrumentTargetClock}|null=null;
        let selectedInstrumentTargetInput:(Parameters<typeof analyseSelectedInstrumentTargetClock>[0]&{cacheKey:string})|null=null;
        const instrumentRateRequested=!deepBacking&&replacementRoles.length===1&&replacementRoles[0]==="other"&&roles.vocals===nativeLeadId;
        const variableOriginals:VerifiedClockOriginal[]=[];
        let nativeMelodicOriginal:ReturnType<typeof weightedPulseEnvelope>|null=null;
        let deepBassOriginal:Parameters<typeof fitNativeDeepBassBudget>[2]=null;
        for (const [id,profile,bank] of [[vocalsId,vocals,resolvedVocalSource],[bedId,originalBed,resolvedBedSource]] as const) {
          const verified=await sourcePcm(projectId,id,tempDir,true);
          if(!verified || verified.checksumSha256!==profile.sourceChecksumSha256)
            return Response.json({error:"Verified original source audio is unavailable."},{status:422});
          // Analyse each complete original and its own checksum-current drums
          // once. The separated drums can resolve beat phase, but a weak,
          // incompatible subdivision cannot displace a strong source pulse.
          if(deepBassDonor&&id===nativeLeadId&&body.nativeGroupBalance!==false)deepBassOriginal={sourceId:id,sourceChecksumSha256:verified.checksumSha256,pcm:verified.pcm};
          const drumAsset=bank.allStems.find(s=>s.stemType==="drums")!;
          const drumPcm=await stemPcm(drumAsset.storageKey,drumAsset.checksumSha256).catch(()=>null);
          if(!drumPcm || drumPcm.length!==verified.pcm.length)
            return Response.json({error:"Verified full-source drum timing is unavailable."},{status:422});
          if(id===nativeLeadId&&(coherentGroupRequested||melodicGroupRequested))nativeFullOriginal=verified.pcm;
          if(id!==nativeLeadId&&coherentGroupRequested)donorFullOriginal=verified.pcm;
          if(id===nativeLeadId&&melodicGroupRequested){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["melodic-original-envelope-v1",id,verified.checksumSha256,verified.pcm.length/2]);
            nativeMelodicOriginal=nativeMelodicOriginalCache.remember(key,()=>weightedPulseEnvelope(verified.pcm),()=>true);
          }
          if(id===nativeLeadId&&(coherentGroupRequested||replacementRoles.length===1&&replacementRoles[0]==="drums"))nativeOriginalDrums={sourceId:id,sourceChecksumSha256:verified.checksumSha256,stemChecksumSha256:drumAsset.checksumSha256,role:"drums",sampleRate:44100,pcm:drumPcm};
          const allowTripleAlias=localVocalRequested&&id!==nativeLeadId&&roles.vocals===id&&replacementRoles.length===1&&verified.checksumSha256!==drumAsset.checksumSha256;
          const clockKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",
            [allowTripleAlias?"shared-source-clock-v4-selected-vocal-triple-alias":"shared-source-clock-v3",id,verified.checksumSha256,drumAsset.id,drumAsset.checksumSha256,44100,verified.pcm.length/2]);
          let assessed=nativeSourceClockCache.remember(clockKey,
            ()=>analyseNativeSourceClock(verified.pcm,drumPcm,allowTripleAlias),value=>value.ok&&validNativeClockMetadata(value.metadata));
          // Only the incoming Instruments role is heard in this configuration.
          // Its own verified recurrent pulse may establish that role's clock;
          // the unselected drum's weak conflicting estimate cannot set it.
          // Never use this hypothesis on the native lead, Bass, vocals or a
          // compound donor. Exact role preparation is independently checked.
          if(!assessed.ok&&instrumentRateRequested&&id!==nativeLeadId){
            const asset=bank.allStems.find(s=>s.stemType==="other");
            const pcm=asset?await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null):null;
            if(asset&&pcm&&pcm.length===verified.pcm.length){
              const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["selected-instrument-clock-v1",clockKey,asset.id,asset.checksumSha256]);
              const value=selectedInstrumentClockCache.remember(key,()=>analyseSelectedInstrumentSourceClock(verified.pcm,pcm),r=>!!r&&validNativeClockMetadata(r.metadata));
              if(value){
                selectedInstrumentClock={sourceId:id,sourceChecksumSha256:verified.checksumSha256,stemChecksumSha256:asset.checksumSha256,value};
                assessed={ok:true,metadata:value.metadata};
              }
            }
          }
          if(!assessed.ok)return Response.json({error:assessed.reason},{status:422});
          if(assessed.sharedPulseRecovery)recoveredSourceClocks.add(id);
          if(assessed.tripleAliasRecovery){
            if(!allowTripleAlias||tripleAliasClock)return Response.json({error:"The source alias proof is outside the selected vocal scope."},{status:422});
            tripleAliasClock={sourceId:id,sourceChecksumSha256:verified.checksumSha256,drumChecksumSha256:drumAsset.checksumSha256!,frames:verified.pcm.length/2,sampleRate:44100,proof:assessed.tripleAliasRecovery};
          }
          const metadata=assessed.metadata;
          if(instrumentRateRequested&&id===nativeLeadId){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["selected-instrument-target-clock-v1",clockKey,metadata.bpm]);
            selectedInstrumentTargetInput={cacheKey:key,sourceId:id,sourceChecksumSha256:verified.checksumSha256,drumChecksumSha256:drumAsset.checksumSha256,original:verified.pcm,drums:drumPcm,selected:metadata};
          }
          if(instrumentRateRequested&&verified.pcm.length/2>=44100*45&&verified.pcm.length/2<=44100*300){
            if(id!==nativeLeadId)instrumentDonorDrum={sourceId:id,sourceChecksumSha256:verified.checksumSha256,stemChecksumSha256:drumAsset.checksumSha256,role:"drums",sampleRate:44100,pcm:drumPcm};
            try{const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["instrument-physical-rate-v1",clockKey]);
              const witness=nativeInstrumentRateCache.remember(key,()=>measureInstrumentPhysicalWitness({sourceId:id,sourceChecksumSha256:verified.checksumSha256,drumChecksumSha256:drumAsset.checksumSha256,selectedBpm:metadata.bpm,original:verified.pcm,drums:drumPcm}),()=>true);
              if(witness)instrumentRateWitnesses.push(witness);
            }catch{/* No rate correction from missing independent evidence. */}
          }
          if(deepBacking&&verified.pcm.length/2>=44100*45&&verified.pcm.length/2<=44100*300){
            // A separated bank can change the detected tempo family without
            // changing the source recording. Independently measure the
            // original and the exact isolated drums; cache evidence only.
            try{
              const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["deep-physical-rate-v1-high-subdivision",clockKey]);
              const measured=nativeDeepRateCache.remember(key,()=>{
                const raw=analyseStereoPcm(verified.pcm);
                return raw.bpm?measureDeepRateWitness({sourceId:id,sourceChecksumSha256:verified.checksumSha256,drumChecksumSha256:drumAsset.checksumSha256,sourcePcm:verified.pcm,drumPcm,originalBpm:raw.bpm,originalCandidates:raw.bpmCandidates??[],selectedBpm:metadata.bpm}):null;
              },()=>true);
              if(measured)deepRateWitnesses.push(measured);
            }catch{/* Do not grant an alternate rate from a failed measurement. */}
          }
          if(localVocalRequested&&verified.pcm.length/2>=44100*45&&verified.pcm.length/2<=44100*WHOLE_VOCAL_REPORT_MAX_SECONDS){
            try{const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["local-vocal-clock-witness-v5",clockKey,longVocalObservation]);
              localVocalWitnesses.push(nativeLocalWitnessCache.remember(key,()=>({sourceId:id,sourceChecksumSha256:verified.checksumSha256,drumChecksumSha256:drumAsset.checksumSha256,
                rawAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(verified.pcm)),drumAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(drumPcm)),
                ...(verified.pcm.length/2<=44100*WHOLE_VOCAL_PLACEMENT_MAX_SECONDS?{
                rawTexture:analyseDrumTexture(downsampleToAnalysisPcm(verified.pcm)).events,drumTexture:analyseDrumTexture(downsampleToAnalysisPcm(drumPcm)).events}:{}),
                ...(longVocalObservation?{longPulse:{raw:weightedPulseEnvelopeSet(verified.pcm),drums:weightedPulseEnvelopeSet(drumPcm)}}:{})}),()=>true));
            }catch{/* Advisory local clock evidence cannot block the base plan. */}
          }
          if(inspectSubdivision){try{
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["recurring-source-subdivision-v1",clockKey]);
            const context=nativeSubdivisionCache.remember(key,()=>{
              const isolated=analyseDrumTexture(downsampleToAnalysisPcm(drumPcm)),raw=analyseDrumTexture(downsampleToAnalysisPcm(verified.pcm));
              const frames=verified.pcm.length/2,durationMs=frames/44.1;
              const result=measureRecurringSubdivisionFamilies({beatGridMs:metadata.beatGridMs,beatConfidence:metadata.confidence,durationMs,isolated:isolated.events,raw:raw.events});
              const evidence=summarizeRecurringSubdivisionEvidence(result.windows,durationMs);
              return evidence?{sourceId:id,sourceChecksumSha256:verified.checksumSha256,drumChecksumSha256:drumAsset.checksumSha256,sourceFrames:frames,sampleRate:44100 as const,evidence}:null;
            },()=>true);
            if(context)subdivisionEvidence.set(id,context);
          }catch{ /* Advisory evidence cannot block a valid arrangement. */ }}
          if(physicalDrumRequested){
            variableOriginals.push({sourceId:id,checksum:verified.checksumSha256,pcm:verified.pcm});
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"source-clock",["physical-drum-source-v1",id,verified.checksumSha256,verified.pcm.length/2,metadata.bpm]);
            physicalOriginals.push(nativePhysicalSourceCache.remember(key,()=>analysePhysicalDrumSource(id,verified.checksumSha256,verified.pcm,metadata.bpm),()=>true));
          }
          const clock:NativeRoleClock={sourceId:id,sourceChecksumSha256:verified.checksumSha256,stemChecksums:{},
            frames:verified.pcm.length/2,sampleRate:44100,...metadata};
          const hashes:Partial<Record<NativePhysicalRole,string>>={};
          for(const role of physicalRoles.filter(r=>selectedRoleSource(r)===id)){
            const asset=bank.allStems.find(s=>s.stemType===role)!;
            const pcm=role==="drums"?drumPcm:await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null);
            if(!pcm || pcm.length!==clock.frames*2)
              return Response.json({error:"A selected stem does not match its complete verified original source."},{status:422});
            hashes[role]=asset.checksumSha256;
            selected.push({sourceId:id,sourceChecksumSha256:verified.checksumSha256,stemChecksumSha256:asset.checksumSha256,role,sampleRate:44100,pcm});
            if(action==="plan"&&role==="vocals")vocalRoleCoverage=measureNativeVocalRoleCoverage(verified.pcm,verified.checksumSha256,selected.at(-1)!);
          }
          const budgetForPlan=(coherentGroupRequested&&id!==nativeLeadId)||(deepBacking&&id===bedId);
          const ordinaryBankAudit=action==="plan"&&(physicalDrumRequested||localVocalRequested);
          if(budgetForPlan||ordinaryBankAudit){
            // Audit both complete selected banks for the ordinary role audition,
            // or the existing complete donor/native Deep backing diagnostic.
            // This is diagnostic evidence, not a boost, cut, or source change.
            const budgetBank=selected.filter(s=>s.sourceId===id);
            for(const role of deepBacking?NATIVE_DEEP_ROLES:NATIVE_ROLES){
              if(budgetBank.some(s=>s.role===role))continue;
              const asset=bank.allStems.find(s=>s.stemType===role);
              const pcm=asset?await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null):null;
              if(asset&&pcm&&pcm.length===clock.frames*2)budgetBank.push({sourceId:id,sourceChecksumSha256:verified.checksumSha256,stemChecksumSha256:asset.checksumSha256,role,sampleRate:44100,pcm});
            }
            const budgetKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              [deepBacking?"original-low-budget-deep-instruments-v1":"original-low-budget-v1",id,verified.checksumSha256,clock.frames,budgetBank.map(verifiedRoleMetadata)]);
            const measuredBudget=nativeRhythmSourceBudgetCache.remember(budgetKey,()=>measureNativeRhythmSourceBudget({sourceId:id,sourceChecksumSha256:verified.checksumSha256,pcm:verified.pcm},budgetBank),value=>value.status!=="unverified");
            if(budgetForPlan)nativeRhythmSourceBudget=measuredBudget;
            if(ordinaryBankAudit)ordinarySourceBudgets.push({position:id===nativeLeadId?"native":"incoming",budget:measuredBudget});
          }
          if(deepVocalBalance){
            if(id===bedId){
              const asset=bank.allStems.find(s=>s.stemType==="vocals")!;
              const pcm=await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null);
              if(pcm&&pcm.length===clock.frames*2)deepReference={sourceId:id,sourceChecksumSha256:clock.sourceChecksumSha256,stemChecksumSha256:asset.checksumSha256,role:"vocals",sampleRate:44100,pcm};
            }else{
              const donorBacking=new Float32Array(clock.frames*2);
              let complete=true;
              for(const asset of bank.allStems.filter(s=>s.stemType!=="vocals")){
                const pcm=asset.stemType==="drums"?drumPcm:await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null);
                if(!pcm||pcm.length!==donorBacking.length){complete=false;break;}
                for(let i=0;i<pcm.length;i++)donorBacking[i]+=pcm[i]!;
              }
              const voice=selected.find(s=>s.role==="vocals"&&s.sourceId===id);
              if(complete&&voice)deepSource=measureDeepVocalSourceEvidence(verified.pcm,voice.pcm,donorBacking);
            }
          }
          clocks.push({...clock,stemChecksums:hashes});
        }
        if(selectedInstrumentClock){
          const t=selectedInstrumentTargetInput;
          if(t){
            const value=selectedInstrumentTargetCache.remember(t.cacheKey,()=>analyseSelectedInstrumentTargetClock(t),r=>!!r&&validNativeClockMetadata(r.metadata));
            if(value)selectedInstrumentTarget={sourceId:t.sourceId,sourceChecksumSha256:t.sourceChecksumSha256,drumChecksumSha256:t.drumChecksumSha256,value};
          }
          if(!selectedInstrumentTarget)return Response.json({error:"The isolated Instruments role has a corroborated source pulse, but the retained original rhythm does not independently verify its full target clock."},{status:422});
          const index=clocks.findIndex(c=>c.sourceId===nativeLeadId);
          if(index<0)return Response.json({error:"The retained native source clock is unavailable."},{status:422});
          clocks[index]={...clocks[index]!,...selectedInstrumentTarget.value.metadata};
        }
        selectedInstrumentTargetInput=null;
        const nativeClock=clocks.find(c=>c.sourceId===nativeLeadId)!;
        const donorClock=clocks.find(c=>c.sourceId!==nativeLeadId)!;
        // The actual selected vocal row and its decoded PCM determine this
        // identity, never rounded UI duration or a historical/alternate bank.
        let protectedTimingIdentity:ProtectedVocalIdentity|null=null;
        const timingVoice=selected.find(r=>r.role==="vocals"&&r.sourceId===vocalsId);
        const timingAsset=resolvedVocalSource.allStems.find(r=>r.stemType==="vocals");
        if(localVocalRequested&&nativeLeadId===bedId&&body.nativeAutoVocalEnding===true&&body.nativeVocalBreakdownOpening!==true&&timingVoice&&timingAsset&&
          timingAsset.sourceAssetId===vocalsId&&timingAsset.separationJobId&&timingAsset.separationJobId===resolvedVocalSource.info.separationJobId&&
          timingAsset.checksumSha256===timingVoice.stemChecksumSha256&&timingVoice.pcm.length/2===donorClock.frames)
          protectedTimingIdentity={sourceId:vocalsId,stemAssetId:timingAsset.id,separationJobId:timingAsset.separationJobId,
            sourceChecksumSha256:timingVoice.sourceChecksumSha256,stemChecksumSha256:timingVoice.stemChecksumSha256,sampleRate:44100,sourceFrames:donorClock.frames};
        const protectedTiming=body.nativeProtectedVocalTiming!==undefined&&protectedTimingIdentity?bindProtectedVocalTiming(body.nativeProtectedVocalTiming,protectedTimingIdentity):null;
        if(body.nativeProtectedVocalTiming!==undefined&&!protectedTiming)
          return Response.json({error:"Local vocal timing protection no longer matches the actual selected vocal bank. Refresh its source evidence."},{status:409});
        const protectedTimingSha=protectedTiming?createHash("sha256").update(JSON.stringify(protectedTiming)).digest("hex"):null;
        const protectsCut=protectedTiming&&protectedTimingIdentity?bindProtectedVocalCutPredicate(protectedTiming,protectedTimingIdentity)??undefined:undefined;
        const ordinary=warpRatioForTempoCandidates(donorClock.bpmCandidates,nativeClock.bpmCandidates,donorClock.bpm,nativeClock.bpm);
        const selectedInstrumentWitnesses=selectedInstrumentClock&&selectedInstrumentTarget?(()=>{
          const s=selectedInstrumentClock,t=selectedInstrumentTarget,p=s.value.proof;
          const source={sourceId:s.sourceId,sourceChecksumSha256:s.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256,frames:donorClock.frames,bpm:s.value.metadata.bpm,originMs:s.value.metadata.beatGridMs[0]!,sourceHits:p.sourceHits,roleHits:p.drumHits,maxSourcePhaseMs:p.maxSourcePhaseMs,maxRolePhaseMs:p.maxDrumPhaseMs,maxCrossPhaseMs:p.maxCrossPhaseMs};
          const target={sourceId:t.sourceId,sourceChecksumSha256:t.sourceChecksumSha256,drumChecksumSha256:t.drumChecksumSha256,frames:nativeClock.frames,...t.value.proof};
          return {source,target};
        })():null;
        const selectedInstrumentMeasuredRatio=selectedInstrumentWitnesses?selectedInstrumentWitnesses.source.bpm/selectedInstrumentWitnesses.target.bpm:null;
        const selectedInstrumentNearUnityWitness=ordinary.ratio===1&&selectedInstrumentMeasuredRatio!==null&&selectedInstrumentMeasuredRatio!==1&&Math.abs(selectedInstrumentMeasuredRatio-1)<=.01?selectedInstrumentWitnesses:null;

        // Only selected rhythm evidence may justify a different pulse family.
        // Do not force a 3:2 clock from a BPM ratio or from unselected drums.
        const donorDrums=selected.find(r=>r.sourceId===donorClock.sourceId&&r.role==="drums");
        const nativeBass=selected.find(r=>r.sourceId===nativeLeadId&&r.role==="bass");
        const nativeOther=selected.find(r=>r.sourceId===nativeLeadId&&r.role==="other");
        let crossPulse: ReturnType<typeof proposeNativeCrossPulse>=null;
        if(nativeLeadId===bedId&&donorDrums&&nativeBass&&nativeOther&&
          [2/3,3/2].some(r=>Math.abs(Math.log((donorClock.bpm/nativeClock.bpm)/r))<=Math.log(1.04))&&Math.abs(Math.log(ordinary.ratio))>.16){
          const a=onsetEnvelope(downsampleToAnalysisPcm(nativeBass.pcm)),b=onsetEnvelope(downsampleToAnalysisPcm(nativeOther.pcm));
          const backing={frameMs:a.frameMs,envelope:a.envelope.map((x,i)=>(x+b.envelope[i]!)/2)};
          crossPulse=proposeNativeCrossPulse({leadBpm:nativeClock.bpm,donorBpm:donorClock.bpm,usualRatio:ordinary.ratio,
            lead:backing,donor:onsetEnvelope(downsampleToAnalysisPcm(donorDrums.pcm))});
        }
        // A near-unity 2:3/3:2 melodic group may be independently apparent
        // in fixed selected-role bands even when the broadband onset
        // envelope hides it. This only opens the existing candidate clock;
        // every later native restart, phase, pitch and actual preparation
        // check remains mandatory. Previously supported rates are untouched.
        if(!crossPulse&&melodicGroupRequested&&(ordinary.ratio<.75||ordinary.ratio>1.33)){
          const retainedDrums=selected.find(r=>r.sourceId===nativeLeadId&&r.role==="drums");
          const incomingBass=selected.find(r=>r.sourceId===donorClock.sourceId&&r.role==="bass");
          const incomingOther=selected.find(r=>r.sourceId===donorClock.sourceId&&r.role==="other");
          if(retainedDrums&&incomingBass&&incomingOther){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              ["selected-melodic-cross-meter-v1",clocks,[retainedDrums,incomingBass,incomingOther].map(verifiedRoleMetadata)]);
            try{
              const witness=nativeMelodicCrossMeterCache.remember(key,()=>measureNativeMelodicCrossMeter({lead:nativeClock,donor:donorClock,leadDrums:retainedDrums,donorBass:incomingBass,donorOther:incomingOther}),()=>true);
              if(witness)crossPulse=witness.crossPulse;
            }catch{/* Keep the baseline refusal if independent evidence fails. */}
          }
        }
        // Bass + drums replaced on one source clock must stay together.
        // Verify the remaining original melodic rhythm, not an unselected
        // drum stem, before treating its original clock as the anchor.
        let nativeMelodyPulse:ReturnType<typeof measurePulseEvidence>|undefined;
        if(nativeLeadId===vocalsId&&roles.drums!==nativeLeadId&&roles.bass!==nativeLeadId&&nativeOther){
          const env=onsetEnvelope(downsampleToAnalysisPcm(nativeOther.pcm));
          const candidates=[60000/nativeClock.bpm,120000/nativeClock.bpm].map(period=>measurePulseEvidence(env,period));
          const supported=(p:typeof candidates[number])=>p.windows>=4&&Math.min(p.first,p.second)>=.15&&Math.min(p.firstSupport,p.secondSupport)>=.66;
          nativeMelodyPulse=candidates.sort((a,b)=>Number(supported(b))-Number(supported(a))||Math.min(b.first,b.second)-Math.min(a.first,a.second))[0];
        }
        const originalBassAsset=(nativeLeadId===vocalsId?resolvedVocalSource:resolvedBedSource).allStems.find(s=>s.stemType==="bass");
        const originalBass=roles.bass!==nativeLeadId&&originalBassAsset?await stemPcm(originalBassAsset.storageKey,originalBassAsset.checksumSha256).catch(()=>null):null;
        const verifiedOriginalBass=originalBass&&originalBass.length===nativeClock.frames*2?originalBass:null;
        const deepPhysicalRate=deepBacking&&ordinary.ratio!==1?selectNativeDeepPhysicalRate({lead:nativeClock,donor:donorClock,witnesses:deepRateWitnesses,previousRatio:ordinary.ratio}):null;
        let proposal=planNativeRoleClock({leadSourceId:nativeLeadId,roleSourceIds:roles,clocks,nativeDeepBacking:deepBacking,extendForCompleteDonor:true,...(selectedInstrumentNearUnityWitness?{selectedInstrumentNearUnityWitness}:{}),...(deepPhysicalRate?{nativeDeepPhysicalRate:deepPhysicalRate}:{}),...(crossPulse?{crossPulse}:{}),...(nativeMelodyPulse?{nativeMelodyPulse}:{})});
        let coherentFit:ReturnType<typeof fitNativeCoherentRhythmGroup>=null;
        let structuredFit:ReturnType<typeof fitNativeStructuredRhythm>=null;
        let structuredNativeBass:NativeRolePcm|null=null;
        let coherentRefusal:string|undefined;
        // A weak retained melody onset is not enough to accept a drum+bass
        // exchange. Only the narrow independently rendered group proof may
        // establish an alternative clock; all ordinary refusals remain.
        if(!proposal.ok&&coherentGroupRequested&&nativeFullOriginal&&nativeOriginalDrums&&verifiedOriginalBass&&originalBassAsset){
          const referenceBass:NativeRolePcm={sourceId:nativeLeadId,sourceChecksumSha256:nativeClock.sourceChecksumSha256,stemChecksumSha256:originalBassAsset.checksumSha256,role:"bass",sampleRate:44100,pcm:verifiedOriginalBass};
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
            ["coherent-rhythm-group-v1",clocks,roles,selected.map(verifiedRoleMetadata),verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(referenceBass)]);
          coherentFit=nativeCoherentRhythmCache.remember(key,()=>fitNativeCoherentRhythmGroup({clocks,roleSourceIds:roles,leadSourceId:nativeLeadId,selected,
            verifiedLeadOriginal:nativeFullOriginal!,originalLeadDrums:nativeOriginalDrums!,originalLeadBass:referenceBass},reason=>{coherentRefusal=reason;}),value=>value!==null);
          if(coherentFit)proposal={ok:true,plan:coherentFit.plan};
          else if(donorFullOriginal&&body.nativeBassRenderMode!=="fused-bass-v1"){
            const structuredKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["structured-rhythm-v1-source-attack-gain-v1",key,donorClock.sourceChecksumSha256]);
            try{
              structuredFit=nativeStructuredRhythmCache.remember(structuredKey,()=>fitNativeStructuredRhythm({clocks,roleSourceIds:roles,leadSourceId:nativeLeadId,selected,
                leadOriginal:{sourceId:nativeLeadId,checksum:nativeClock.sourceChecksumSha256,pcm:nativeFullOriginal!},
                donorOriginal:{sourceId:donorClock.sourceId,checksum:donorClock.sourceChecksumSha256,pcm:donorFullOriginal!},
                nativeDrums:nativeOriginalDrums!,nativeBass:referenceBass}),value=>value!==null&&validateNativeStructuredRhythm(value.plan));
              if(structuredFit){proposal={ok:true,plan:structuredFit.plan};structuredNativeBass=referenceBass;}
            }catch{/* An unavailable independent proof cannot override the original refusal. */}
          }
        }
        // If the ordinary ratio is out of domain, an independently measured
        // retained bass half-pulse can disambiguate an alternate native meter.
        // This is not a permissive ratio clamp or a choice from reference audio.
        if(!proposal.ok&&!deepBacking&&nativeLeadId===bedId&&donorDrums&&nativeBass&&nativeOther&&roles.vocals===donorClock.sourceId&&
          (donorClock.bpm/nativeClock.bpm<.75||donorClock.bpm/nativeClock.bpm>1.33)&&
          [1.5,2/3].some(f=>Math.abs(Math.log(donorClock.bpm/(nativeClock.bpm*f)))<=Math.log(1.04))){
          const nativeDrumAsset=resolvedBedSource.allStems.find(s=>s.stemType==="drums")!;
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
            ["native-meter-alias-v1",clocks,roles,selected.map(verifiedRoleMetadata),nativeDrumAsset.id,nativeDrumAsset.checksumSha256]);
          let cached=nativeMeterAliasCache.get(key);
          if(!cached){
            const meters:Parameters<typeof fitNativeMeterAlias>[0]["sources"][number][]=[];
            for(const c of clocks){
              const original=await sourcePcm(projectId,c.sourceId,tempDir,true);
              const drum=c.sourceId===nativeLeadId?await stemPcm(nativeDrumAsset.storageKey,nativeDrumAsset.checksumSha256).catch(()=>null):donorDrums.pcm;
              if(!original||original.checksumSha256!==c.sourceChecksumSha256||original.pcm.length!==c.frames*2||!drum||drum.length!==c.frames*2)break;
              meters.push({id:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,frames:c.frames,
                original:weightedPulseEnvelope(original.pcm),drums:weightedPulseEnvelope(drum),
                drumsChecksum:c.sourceId===nativeLeadId?nativeDrumAsset.checksumSha256:donorDrums.stemChecksumSha256});
            }
            if(meters.length===2)cached=nativeMeterAliasCache.remember(key,()=>({plan:fitNativeMeterAlias({clocks,roleSourceIds:roles,leadSourceId:nativeLeadId,sources:meters,selected})}),()=>true);
          }
          if(cached?.plan)proposal={ok:true,plan:cached.plan};
        }
        // When whole-source BPM is out of domain, distinguish the actual
        // selected vocalist from the donor drums. Corroborated frequency
        // alone may support an explicit audition, not an automatic phase,
        // pitch, ending or saved arrangement.
        if(!proposal.ok&&localVocalRequested&&nativeLeadId===bedId&&nativeBanks?.nativeBankFingerprint&&
          (action==="plan"||body.nativeSelectedVocalFrequencyAudition===true)){
          const voice=selected.find(r=>r.role==="vocals"&&r.sourceId===donorClock.sourceId);
          const retainedDrums=selected.find(r=>r.role==="drums"&&r.sourceId===nativeLeadId);
          if(voice&&retainedDrums&&nativeBass){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              ["selected-vocal-frequency-v1",clocks,roles,[voice,retainedDrums,nativeBass].map(verifiedRoleMetadata)]);
            let alternate:ReturnType<typeof createSelectedVocalFrequencyPlan>=null;
            try{
              const evidence=nativeSelectedVocalFrequencyCache.remember(key,()=>measureSelectedVocalFrequency({lead:nativeClock,donor:donorClock,voice,leadDrums:retainedDrums,leadBass:nativeBass}),()=>true);
              if(evidence)alternate=createSelectedVocalFrequencyPlan(nativeClock,donorClock,evidence);
            }catch{/* Frequency evidence cannot weaken the ordinary refusal. */}
            if(alternate){
              const evidence=alternate.nativeSelectedVocalFrequency!;
              const message="The selected vocalist has a separate measured frequency near "+evidence.selectedVocalBpm.toFixed(1)+" BPM, but its entry and loop phase remain unverified. Try the explicit frequency-only audition; nothing is changed automatically.";
              if(body.nativeSelectedVocalFrequencyAudition!==true)return Response.json({error:proposal.reason+" "+message,nativeSelectedVocalFrequencyAvailable:true},{status:422});
              // This is a separate, explicit alternative to source-zero frequency
              // audition. The underlying ordinary geometry is never saved or
              // reinterpreted as the compacted arrangement. Both plan and render
              // independently remeasure current source-bound PCM and bind the
              // exact quiet map into their combined receipt.
              if(body.nativeSelectedVocalQuietArrangementAudition===true){
                const prepared=prepareWholeRoleSource(voice.pcm,evidence.durationRatio,0);
                const activeStartMs=evidence.sourceEvidence.vocalStartMs*evidence.durationRatio,activeEndMs=evidence.sourceEvidence.vocalEndMs*evidence.durationRatio;
                const quiet=measureQuietArrangement({preparedVoice:prepared,leadDrums:retainedDrums.pcm,leadBass:nativeBass.pcm,leadBpm:evidence.leadBpm,activeStartMs,activeEndMs});
                if(!quiet||!validateSelectedVocalQuietArrangement(alternate,quiet))return Response.json({error:"No independently supported quiet-tail drum-anchor alternative; the original frequency audition remains available."},{status:422});
                const outro=body.nativeSelectedVocalOutroAudition===true?measureSelectedVocalOutro({source:voice.pcm,prepared,quiet,ratio:evidence.durationRatio,leadBpm:evidence.leadBpm}):null;
                if(body.nativeSelectedVocalOutroAudition===true&&(!outro||!validateSelectedVocalOutro(alternate,quiet,outro)))return Response.json({error:"No bounded vocal release audition is available; the quiet arrangement remains unchanged."},{status:422});
                const fingerprint=createHash("sha256").update(JSON.stringify({frequencyPlan:alternate,quietArrangement:quiet,...(outro?{outro}:{})})).digest("hex");
                if(body.nativePlanFingerprint!==undefined&&body.nativePlanFingerprint!==fingerprint)return Response.json({error:"The selected source or quiet arrangement changed. Re-plan before auditioning."},{status:409});
                if(action==="plan")return Response.json({nativeRolePlan:alternate,nativeSelectedVocalQuietArrangement:quiet,...(outro?{nativeSelectedVocalOutro:outro}:{}),nativePlanFingerprint:fingerprint,nativeBankFingerprint:nativeBanks.nativeBankFingerprint,
                  mode:outro?"native-source-clock-vocal-outro-preview":"native-source-clock-quiet-arrangement-preview",durationSeconds:(outro?.previewFrames??alternate.durationFrames)/44100,roleSourceIds:roles,
                  harmony:{status:"unavailable",pitchSemitones:0,reason:"Explicit drum-anchor hypothesis; bass and harmonic compatibility and perceived musical phase remain unverified."},
                  warnings:["Only verified quiet leading and post-performance regions change; all active vocal and three native backing lanes retain their existing source and fitted speed. This is an alternative audition; explicitly keep the verified render if preferred.",...(outro?["The added actual vocal release and tempo-related echo are an audition hypothesis, not an automatic word-boundary guarantee. The original backing ends unchanged."]:[])]});
                const vocal=renderQuietArrangement(prepared,activeEndMs,quiet);
                if(!vocal||vocal.length!==alternate.durationFrames*2)return Response.json({error:"The verified quiet geometry no longer matches the source."},{status:422});
                // Retain original backing arrays exactly. Match the static
                // master summation order and gain; no nonlinear limiting.
                const native=([retainedDrums,nativeBass,nativeOther] as const);
                if(native.some(s=>!s||s.sourceId!==nativeLeadId||s.pcm.length!==vocal.length))return Response.json({error:"The complete native backing is no longer available."},{status:422});
                const extended=outro?appendSelectedVocalOutro(vocal,prepared,outro):null;
                if(outro&&!extended)return Response.json({error:"The verified release audition is no longer available."},{status:422});
                for(let k=0;k<vocal.length;k++)vocal[k]=vocal[k]!+retainedDrums.pcm[k]!+nativeBass.pcm[k]!+nativeOther!.pcm[k]!;
                const gain=Math.floor(Math.min(1,.95/10**(truePeakDb(vocal,44100)/20))*1e6)/1e6;
                if(!Number.isFinite(gain)||gain<=0)throw Error("Invalid quiet arrangement master gain.");
                const final=extended??vocal;
                if(extended)for(let k=0;k<extended.length;k++){
                  const backing=k<vocal.length?retainedDrums.pcm[k]!+nativeBass.pcm[k]!+nativeOther!.pcm[k]!:0;
                  extended[k]=(extended[k]!+backing)*gain;
                }
                else for(let k=0;k<vocal.length;k++)vocal[k]*=gain;
                if(extended&&truePeakDb(extended,44100)>20*Math.log10(.951))return Response.json({error:"The ending effect would exceed the original preview headroom; choose the unchanged quiet arrangement."},{status:422});
                const wav=encodeWav16(final,44100),previewWavSha256=createHash("sha256").update(wav).digest("hex");
                if(quietKeep){
                  if(body.nativeQuietPreviewWavSha256!==previewWavSha256)
                    return Response.json({error:"The verified rendered quiet arrangement changed. Render and listen again before keeping."},{status:409});
                  const geometry=selectedVocalQuietReplayGeometry(alternate,quiet,outro??undefined);
                  if(!geometry||geometry.length>24||final.length*4>PREPARED_MAX_BYTES)
                    return Response.json({error:"The exact quiet arrangement exceeds the editable preview budget."},{status:422});
                  const stemAssetIds={} as Record<NativeRole,string>;
                  for(const r of alternate.roles){
                    const asset=(r.sourceId===vocalsId?resolvedVocalSource:resolvedBedSource).allStems.find(stem=>stem.stemType===r.role);
                    if(!asset||asset.projectId!==projectId||asset.checksumSha256!==r.stemChecksumSha256)
                      return Response.json({error:"A selected quiet replay stem identity changed. Re-plan before keeping."},{status:409});
                    stemAssetIds[r.role as NativeRole]=asset.id;
                  }
                  const receipt=createSelectedVocalQuietReplayReceipt({frequencyPlan:alternate,quiet,outro:outro??undefined,
                    bankFingerprint:nativeBanks.nativeBankFingerprint,planFingerprint:fingerprint,previewWavSha256,masterGain:gain,
                    stemAssetIds,clipIds:geometry.map(()=>randomUUID())});
                  if(!receipt)throw Error("Verified quiet arrangement failed its exact replay geometry.");
                  const receiptSha256=createHash("sha256").update(JSON.stringify(receipt)).digest("hex");
                  const saved=await db.transaction(async tx=>{
                    const [remix]=await tx.insert(remixSessions).values({projectId,ownerId:user.id,
                      name:outro?"Selected vocal arrangement with release and echo":"Selected vocal quiet arrangement",
                      masterVolume:gain,loopStartMs:0,loopEndMs:null,tempoBpm:alternate.masterBpm,
                      timeSignatureNumerator:4,timeSignatureDenominator:4,gridDivision:"beat",snapEnabled:false,targetKey:null}).returning();
                    // Keep the original four roles; the optional echo is its
                    // own fader and uses the original vocalist, not a baked mix.
                    const trackSpecs=[{role:"vocals",name:"vocals (quiet fitted)"},{role:"drums",name:"drums (native)"},
                      {role:"bass",name:"bass (native)"},{role:"other",name:"other (native)"},
                      ...(outro?[{role:"vocals",name:"vocals (echo)"}]:[])];
                    const tracks=await tx.insert(remixTracks).values(trackSpecs.map((r,sortOrder)=>({remixSessionId:remix.id,
                      stemAssetId:stemAssetIds[r.role as NativeRole],name:r.name,sortOrder,volume:1,pan:0}))).returning();
                    const bound=receipt.clips.map(c=>{
                      const track=tracks.find(t=>t.name===(c.part==="vocal-echo"?"vocals (echo)":c.role==="vocals"?"vocals (quiet fitted)":c.role+" (native)"))!;
                      const map=createSelectedVocalQuietClipTempoMap({receipt,receiptSha256,clipId:c.clipId,remixTrackId:track.id,sessionTempoBpm:remix.tempoBpm});
                      if(!map)throw Error("Selected quiet replay clip failed persistence binding.");
                      return {map,clip:{id:c.clipId,remixTrackId:track.id,stemAssetId:c.stemAssetId,timelineStartMs:map.timelineStartMs,
                        durationMs:map.durationMs,sourceOffsetMs:map.sourceOffsetMs,gain:1,fadeInMs:0,fadeOutMs:0,tempoSyncEnabled:true,
                        keySyncEnabled:false,pitchShiftSemitones:0,beatSnapEnabled:false}};
                    });
                    const clips=await tx.insert(remixClips).values(bound.map(b=>b.clip)).returning();
                    const hop=44,instantMixContract=makeInstantMixContract({hop,depth:new Float32Array(Math.ceil(receipt.previewFrames/hop))},44100,receipt.previewFrames,0,[]);
                    const snapshot={...remix,mashupPlan:{selectedVocalQuietReplay:receipt,selectedVocalQuietReplaySha256:receiptSha256,
                      requiredSelectedVocalQuietClipIds:receipt.clips.map(c=>c.clipId),clipTimingMaps:bound.map(c=>c.map),
                      bedTempoStemIds:tracks.map(t=>t.stemAssetId),donorTempoStemIds:[],instantMixContract},
                      tracks:tracks.map(track=>({...track,clips:clips.filter(c=>c.remixTrackId===track.id)})),automation:[]};
                    const [version]=await tx.insert(remixVersions).values({remixSessionId:remix.id,createdById:user.id,
                      name:"Explicit selected vocal arrangement",snapshot:JSON.stringify(snapshot)}).returning();
                    return {remix,version};
                  });
                  return Response.json({ok:true,...saved,nativePlanFingerprint:fingerprint,previewWavSha256,warnings:["The explicitly auditioned quiet arrangement is preserved with independently editable backing, vocal passes and optional echo. Musical harmony and phase remain unverified; fitted timing edits require a new verified arrangement."]},{status:201});
                }
                return new Response(wav as unknown as BodyInit,{headers:{"content-type":"audio/wav","x-waveyard-native-lead":nativeLeadId,"x-waveyard-native-frames":String(final.length/2),"x-waveyard-native-plan":fingerprint,"x-waveyard-quiet-preview-sha256":previewWavSha256}});
              }
              const fingerprint=createHash("sha256").update(JSON.stringify(alternate)).digest("hex");
              if(body.nativePlanFingerprint!==undefined&&body.nativePlanFingerprint!==fingerprint)
                return Response.json({error:"The selected source or frequency estimate changed. Re-plan before auditioning."},{status:409});
              if(action==="plan")return Response.json({nativeRolePlan:alternate,nativePlanFingerprint:fingerprint,nativeBankFingerprint:nativeBanks.nativeBankFingerprint,
                mode:"native-source-clock-preview",durationSeconds:alternate.durationFrames/44100,roleSourceIds:roles,
                harmony:{status:"unavailable",pitchSemitones:0,reason:"Frequency-only audition deliberately retains original vocal pitch; harmonic and phase compatibility are not verified."},
                warnings:[message,"Original native backing and first complete vocal are preserved. The final repeat is an exact prefix. This preview cannot be kept yet."]});
              const rendered=renderNativeRoleStaticMaster(alternate,selected);
              return new Response(encodeWav16(rendered.pcm,44100) as unknown as BodyInit,{headers:{"content-type":"audio/wav","x-waveyard-native-lead":nativeLeadId,
                "x-waveyard-native-frames":String(alternate.durationFrames),"x-waveyard-native-plan":fingerprint}});
            }
          }
        }
        if(body.nativeSelectedVocalFrequencyAudition===true)return Response.json({error:"No corroborated selected-vocal alternate frequency is available for these exact sources."},{status:422});
                if(!proposal.ok)return Response.json({error:nativeRhythmSourceRefusal(coherentRefusal??proposal.reason,nativeRhythmSourceBudget),...(nativeRhythmSourceBudget?{nativeRhythmSourceBudget}:{})},{status:422});
        if(physicalDrumRequested&&nativeOriginalDrums&&donorDrums&&nativeBass&&nativeOther&&proposal.plan.durationFrames>nativeClock.frames&&physicalOriginals.length===2){
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["physical-drum-clock-v1",proposal.plan,clocks,selected.map(verifiedRoleMetadata),verifiedRoleMetadata(nativeOriginalDrums),physicalOriginals]);
          const base=proposal.plan;
          proposal.plan=nativePhysicalDrumCache.remember(key,()=>fitNativeDrumPhysicalClock({plan:base,clocks,nativeDrums:nativeOriginalDrums!,donorDrums,nativeBass,nativeOther,originals:physicalOriginals}),()=>true);
          // A strongly measured third subdivision is a distinct source-clock
          // hypothesis. Never replace the existing verified straight clock.
          if(!proposal.plan.nativeDrumPhysicalClock&&variableOriginals.length===2){
            const base=proposal.plan,tripletKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              ["native-triplet-drum-swap-v1",base,clocks,selected.map(verifiedRoleMetadata),verifiedRoleMetadata(nativeOriginalDrums),variableOriginals.map(o=>[o.sourceId,o.checksum,o.pcm.length])]);
            try{proposal.plan=nativePhysicalDrumCache.remember(tripletKey,()=>fitNativeTripletDrumClock({plan:base,clocks,nativeDrums:nativeOriginalDrums!,donorDrums,nativeBass,nativeOther,originals:variableOriginals}),()=>true);}catch{proposal.plan=base;}
          }

        }
        if(melodicGroupRequested&&proposal.plan.durationFrames>nativeClock.frames&&nativeMelodicOriginal){
          const retained=selected.find(s=>s.sourceId===nativeLeadId&&s.role==="drums");
          if(!retained)return Response.json({error:"The complete native drum performance is unavailable."},{status:422});
          const restartKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-melodic-restart-v3",proposal.plan,clocks,selected.map(verifiedRoleMetadata)]);
          const base=proposal.plan;
          const restart=nativeMelodicRestartCache.remember(restartKey,()=>{
            let refusal:NativeMelodicRestartRefusal|null=null;
            let plan=fitNativeMelodicRestart({plan:base,clocks,nativeDrums:retained,nativeOriginal:nativeMelodicOriginal!},reason=>{refusal=reason;});
            // An independently measured triplet source may not have a stable
            // straight subdivision. Never replace an accepted legacy restart.
            // Preserve the original non-affine grid and the complete singer
            // and drum performance; the incoming pair must still independently
            // verify all mapped attacks, pitches and prepared levels.
            if(!plan&&base.crossPulse&&nativeFullOriginal){
              try{plan=fitNativeTripletMelodicRestart({plan:base,clocks,nativeDrums:retained,nativeOriginal:{pcm:nativeFullOriginal,sourceChecksumSha256:nativeClock.sourceChecksumSha256}});}
              catch{/* Keep the original refusal on an unavailable alternate. */}
            }
            return {plan,refusal};
          },()=>true);
          if(!restart.plan)return Response.json({error:restart.refusal?.message??"The complete native drum restart did not independently verify musical timing and quiet source edges.",nativeMelodicRestartEvidence:restart.refusal},{status:422});
          proposal.plan=restart.plan;
        }
        if(recoveredSourceClocks.size){
          let recovered:ReturnType<typeof fitSharedClockDrumRestart>=null;
          if(recoveredSourceClocks.size===1&&recoveredSourceClocks.has(nativeLeadId)&&physicalDrumRequested&&nativeOriginalDrums&&donorDrums&&nativeBass&&nativeOther){
            const base=proposal.plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["shared-clock-drum-v1",base,clocks,[nativeOriginalDrums,donorDrums,nativeBass,nativeOther].map(verifiedRoleMetadata)]);
            recovered=nativeSharedClockDrumCache.remember(key,()=>({plan:fitSharedClockDrumRestart({plan:base,clocks,nativeDrums:nativeOriginalDrums!,donorDrums:donorDrums!,nativeBass:nativeBass!,nativeOther:nativeOther!})}),()=>true).plan;
          }
          if(!recovered)return Response.json({error:"The shared source pulse is measured, but this complete role arrangement lacks independent pocket and restart proof."},{status:422});
          proposal.plan=recovered;
        }
        if(physicalDrumRequested&&nativeOriginalDrums&&donorDrums&&variableOriginals.length===2&&proposal.plan.durationFrames===nativeClock.frames){
          const base=proposal.plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-repeated-drum-pocket-v1",base,clocks,verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(donorDrums),variableOriginals.map(o=>[o.sourceId,o.checksum,o.pcm.length])]);
          // The lead's original Drums are a verified timing witness, not a selected
          // audible role, so bind its exact checksum in a local witness clock.
          const witnessClocks=clocks.map(c=>c.sourceId===nativeOriginalDrums!.sourceId?{...c,stemChecksums:{...c.stemChecksums,drums:nativeOriginalDrums!.stemChecksumSha256}}:c);
          try{proposal.plan=nativePhysicalDrumCache.remember(key,()=>fitNativeRepeatedDrumPocket({plan:base,clocks:witnessClocks,nativeDrums:nativeOriginalDrums!,donorDrums,originals:variableOriginals}),()=>true);}catch{proposal.plan=base;}
        }
        if(nativeOriginalDrums&&donorDrums&&nativeBass&&!proposal.plan.nativeRepeatedDrumPocket&&!proposal.plan.nativeDrumPhysicalClock&&!proposal.plan.nativeSharedClockDrumRestart&&!proposal.plan.nativeTripletDrumClock){
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["drum-entry-v1",proposal.plan,clocks,[nativeOriginalDrums,donorDrums,nativeBass].map(verifiedRoleMetadata)]);
          proposal.plan=nativeDrumEntryCache.remember(key,()=>fitNativeDrumEntry({plan:proposal.plan,clocks,nativeDrums:nativeOriginalDrums!,donorDrums,nativeBass}),()=>true);
        }

        if(body.nativeManualVocalEntryMs===undefined&&!deepBacking&&proposal.plan.roles.length===4&&proposal.plan.roles.filter(r=>r.native).length===3&&!proposal.plan.roles.find(r=>r.role==="vocals")?.native&&proposal.plan.clockRefinement&&proposal.plan.durationFrames>nativeClock.frames){
          const base=proposal.plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-extended-vocal-entry-v1",base,clocks,selected.map(verifiedRoleMetadata)]);
          try{proposal.plan=nativeExtendedVocalEntryCache.remember(key,()=>fitExtendedVocalEntry(base,clocks,selected),()=>true);}catch{proposal.plan=base;}
        }
        let wholeVocalPocket:WholeVocalPocketReport|null=null;
        if(body.nativeManualVocalEntryMs===undefined&&localVocalRequested&&localVocalWitnesses.length===2){
          const base=proposal.plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
            ["whole-vocal-pocket-v7",base,clocks,localVocalWitnesses.map(w=>[w.sourceChecksumSha256,w.drumChecksumSha256]),selected.map(verifiedRoleMetadata)]);
          try{const result=wholeVocalPocketCache.remember(key,()=>fitWholeVocalPocket(base,clocks,selected,localVocalWitnesses),()=>true);
            proposal.plan=result.plan;wholeVocalPocket=result.report;}catch{/* No new placement is justified by failed evidence. */}
        }
        if(body.nativeVocalPlayOnce===true){
          if(!localVocalRequested&&!deepBacking)return Response.json({error:"The instrumental outro requires the original drums, bass and instruments."},{status:422});
          const once=chooseNativeVocalPlayOnce(proposal.plan);
          if(!once)return Response.json({error:"This complete singer does not fit the original backing without changing its clock. Keep the original full-length option."},{status:422});
          proposal.plan=once;
          if(body.nativeVocalGrooveOpening===true){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["vocal-groove-opening-v2",once,selected.map(verifiedRoleMetadata)]);
            const opening=nativeVocalGrooveOpeningCache.remember(key,()=>inspectVocalGrooveOpening(once,selected),()=>true);
            if(opening.status==="unavailable")return Response.json({error:"Groove opening unavailable: "+opening.reason+" Try the ordinary vocal-once arrangement; no source was changed.",grooveOpeningEvidence:opening},{status:422});
            proposal.plan=opening.candidate.plan;
            // The prior pocket verdict was evaluated at another entry. Do
            // not transfer that evidence to the structural alternative.
            wholeVocalPocket=null;
          }
        }
        if(body.nativeManualVocalEntryMs!==undefined){
          if(!localVocalRequested||deepBacking)return Response.json({error:"Manual entry needs the complete Standard backing with all three native instrumental roles."},{status:422});
          const moved=chooseNativeManualVocalCue(proposal.plan,body.nativeManualVocalEntryMs);
          if(!moved)return Response.json({error:"This cue would cut the complete vocalist, change the backing repeat count, or conflict with another timing decision. Try a smaller cue or the complete-vocal once arrangement."},{status:422});
          proposal.plan=moved;wholeVocalPocket=null;
        }
        const balanceMode=body.nativeGroupBalance==="vocal-space"?"vocal-space":body.nativeGroupBalance===true?"group":"none";
        const originals:NativeRolePcm[]=[];
        const anchorRoles=NATIVE_ROLES.filter(r=>roles[r]!==vocalsId);
        if(balanceMode!=="none"){
          const anchor=clocks.find(c=>c.sourceId===vocalsId)!;
          for(const role of anchorRoles){
            const asset=resolvedVocalSource.allStems.find(s=>s.stemType===role)!;
            const pcm=await stemPcm(asset.storageKey,asset.checksumSha256).catch(()=>null);
            if(pcm&&pcm.length===anchor.frames*2)
              originals.push({sourceId:vocalsId,sourceChecksumSha256:anchor.sourceChecksumSha256,
                stemChecksumSha256:asset.checksumSha256,role,sampleRate:44100,pcm});
          }
        }
        // The exact current clock, hypothesis, selected roles and comparison
        // inputs bind the final fit. Missing comparison evidence never creates
        // a reusable entry. All of the above reads/checksums still run on hits.
        const fitKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
          [proposal.plan,clocks,roles,selected.map(verifiedRoleMetadata),balanceMode,
            verifiedOriginalBass?[originalBassAsset!.id,originalBassAsset!.checksumSha256,verifiedOriginalBass.length/2]:null,
            instrumentRateWitnesses,selectedInstrumentClock,selectedInstrumentTarget,originals.map(verifiedRoleMetadata),body.nativeBassRenderMode??"auto-source-envelope-v1",deepBassDonor?"deep-bass-budget":null,deepBassOriginal?.sourceChecksumSha256??null]);
        const fit=deepBacking?{plan:proposal.plan,harmony:{status:"unavailable",reason:"Deep guitar and piano harmonic fit is not yet verified; original pitch and backing levels retained.",pitchSemitones:0}}:nativeRoleFitCache.remember(fitKey,()=>{
          let result=structuredFit?{...structuredFit,plan:{...structuredFit.plan}}:coherentFit?{...coherentFit,plan:{...coherentFit.plan}}:fitNativeRoleHarmony({plan:proposal.plan,clocks,roleSourceIds:roles,selected,allowSourceEnvelope:body.nativeBassRenderMode===undefined,
            // The measured sole-Other rate and entry are already source-bound.
            // Replanning the harmonic entry search would discard that witness.
            ...(selectedInstrumentNearUnityWitness?{fixedPlacement:true}:{}),
            ...(verifiedOriginalBass?{originalNativeBass:verifiedOriginalBass}:{})});
          // If the existing selected-drum triplet grid refuses the actual
          // melodic pair's phase, reconsider only the full original source
          // grid. No tempo, entry, source or pitch is taken from a reference;
          // the alternate must pass the same phase and actual preparation gates.
          if(melodicGroupRequested&&!result.plan.nativeMelodicGroupClock&&nativeFullOriginal&&proposal.plan.nativeMelodicRestart?.kind==="measured-triplet-grid-v1"){
            try{
              const alternate=fitNativeRawTripletGridAlternative({plan:proposal.plan,clocks,selected,original:{pcm:nativeFullOriginal,sourceChecksumSha256:nativeClock.sourceChecksumSha256}});
              if(alternate){
                const checked=fitNativeRoleHarmony({plan:alternate.plan,clocks:alternate.clocks,roleSourceIds:roles,selected,allowSourceEnvelope:body.nativeBassRenderMode===undefined});
                if(checked.plan.nativeMelodicGroupClock)result=checked;
              }
            }catch{/* Preserve the original ordinary refusal. */}
          }
          if(instrumentRateRequested&&balanceMode==="none"&&result.harmony.status==="measured"){
            const a=instrumentRateWitnesses.find(x=>x.sourceId===nativeLeadId),b=instrumentRateWitnesses.find(x=>x.sourceId!==nativeLeadId);
            if(a&&b)try{result.plan=fitNativeInstrumentRate(result.plan,selected,a,b);if(instrumentDonorDrum)result.plan=fitNativeInstrumentPocket(result.plan,selected,instrumentDonorDrum);if(result.plan.nativeInstrumentPocket)result.plan=fitNativeInstrumentSpectral(result.plan,selected);}catch{/* Keep the previously verified plan. */}
          }
          if(balanceMode!=="none")result.plan.groupBalance=deepBassDonor?fitNativeDeepBassBudget(result.plan,selected,deepBassOriginal):balanceMode==="vocal-space"?
            fitNativeVocalSpace(result.plan,selected,originals):fitNativeRoleGroupBalance(result.plan,selected,originals);
          return result;
        },value=>(roles.bass===nativeLeadId||Boolean(verifiedOriginalBass))&&
          (balanceMode==="none"||originals.length===anchorRoles.length&&value.plan.groupBalance?.status!=="unverified")&&
          (value.harmony.status==="measured"||("recurringCore" in value.harmony&&Boolean(value.harmony.recurringCore))||Boolean(melodicGroupRequested&&value.plan.nativeMelodicGroupClock)));
        if(melodicGroupRequested&&!fit.plan.nativeMelodicGroupClock)return Response.json({error:fit.harmony.reason},{status:422});
        let plan=deepBacking&&!deepPhysicalRate?fitNativeDeepBackingRestart(fit.plan,clocks,selected):fit.plan;
        let harmony:typeof fit.harmony|ReturnType<typeof fitNativeDeepVocalHarmony>["harmony"]=fit.harmony;
        if(deepBacking){
          // A restart changes the chord placement. If the final vocal
          // transform fills its previously quiet seam, discard the restart
          // AND recompute harmony at the original backing placement.
          const fitDeepAt=(basePlan:typeof fit.plan)=>{
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["deep-harmony",basePlan,selected.map(verifiedRoleMetadata)]);
            const result=nativeDeepHarmonyCache.remember(key,()=>fitNativeDeepVocalHarmony(basePlan,selected),()=>true);
            let next=result.plan;
            if(!deepVocalBalance&&!next.nativeVocalPlayOnce&&next.nativeDeepHarmony?.status==="measured"&&next.nativeDeepHarmony.pitchSemitones!==0){
              const base=next,fusedKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["fused-vocal-v1",base,selected.map(verifiedRoleMetadata)]);
              try{next=nativeFusedVocalCache.remember(fusedKey,()=>fitNativeFusedVocal(base,selected),()=>true);}catch{next=base;}
            }
            return {plan:next,harmony:next.nativeDeepHarmony??result.harmony};
          };
          const originalVoice=plan.roles.find(r=>r.role==="vocals")!;
          let result=fitDeepAt(plan);
          const finalVoice=result.plan.roles.find(r=>r.role==="vocals")!;
          if(result.plan.nativeBackingRestart&&(finalVoice.pitchSemitones!==originalVoice.pitchSemitones||finalVoice.renderMode!==originalVoice.renderMode||
              finalVoice.durationRatio!==originalVoice.durationRatio||finalVoice.entryFrame!==originalVoice.entryFrame)&&!verifyDeepVocalRestartGap(result.plan,selected)){
            result=fitDeepAt(fit.plan);
          }
          plan=result.plan;harmony=result.harmony;
        }
        if(deepVocalBalance){
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
            ["deep-vocal-balance",plan,selected.map(verifiedRoleMetadata),deepReference?verifiedRoleMetadata(deepReference):null,deepSource]);
          const balance=nativeDeepVocalBalanceCache.remember(key,
            ()=>fitNativeDeepVocalBalance(plan,selected,deepReference,deepSource),value=>value.status!=="unverified");
          plan={...plan,deepVocalBalance:balance};
        }
        if(body.nativeBassRenderMode===undefined&&plan.nativeStructuredRhythm?.attackGain&&structuredNativeBass){
          const base=plan;
          try{
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              ["structured-fused-bass-v1",base,selected.map(verifiedRoleMetadata),verifiedRoleMetadata(structuredNativeBass),balanceMode,originals.map(verifiedRoleMetadata)]);
            const candidate=nativeFusedBassCache.remember(key,()=>({plan:fitStructuredFusedBass(base,selected,structuredNativeBass!)}),value=>value.plan!==null).plan;
            if(candidate){
              // Do not silently change the accepted user-visible faders. The
              // new preparation must retain the previous group gain decision.
              const current=base.groupBalance;
              if(balanceMode==="none"&&!current)plan=candidate;
              else if(current&&originals.length===anchorRoles.length){
                const measured=balanceMode==="vocal-space"?fitNativeVocalSpace(candidate,selected,originals):fitNativeRoleGroupBalance(candidate,selected,originals);
                if(current.status===measured.status&&NATIVE_ROLES.every(role=>current.volume[role]===measured.volume[role]))plan={...candidate,groupBalance:measured};
              }
            }
          }catch{/* Preserve the existing admitted arrangement on missing evidence. */}
        }
        if(body.nativeBassRenderMode!=="legacy"&&!plan.nativeStructuredRhythm){
          const {groupBalance:legacyBalance,...transformPlan}=plan;
          const eligible=harmony.status==="measured"&&harmony.pitchSemitones!==0&&fusedNativeBassPlan(transformPlan);
          let candidate:ReturnType<typeof fitNativeFusedBass>=null;
          if(eligible){
            // Current verified immutable source bytes and exact plan bind even a
            // refusal. Cache only derived evidence, never the rendered PCM.
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              ["fused-bass-proof-v1",transformPlan,selected.map(verifiedRoleMetadata)]);
            try{
              candidate=nativeFusedBassCache.remember(key,()=>({plan:fitNativeFusedBass(transformPlan,selected)}),()=>true).plan;
            }catch{
              // An unexpected renderer/resource failure cannot approve a new
              // transform, or mark that source permanently incompatible.
              candidate=null;
            }
          }
          if(candidate){
            // Source-role balance is separate from warp preparation. Recompute
            // actual pitched vocal-space evidence for the selected renderer,
            // never keep a gain decision inferred from the legacy bass output.
            if(legacyBalance&&balanceMode!=="none"){
              const chosen=candidate;
              const balanceKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
                ["fused-bass-balance-v1",chosen,balanceMode,selected.map(verifiedRoleMetadata),originals.map(verifiedRoleMetadata)]);
              const groupBalance=nativeFusedBassBalanceCache.remember(balanceKey,()=>balanceMode==="vocal-space"?
                fitNativeVocalSpace(chosen,selected,originals):fitNativeRoleGroupBalance(chosen,selected,originals),
                value=>originals.length===anchorRoles.length&&value.status!=="unverified");
              candidate={...candidate,groupBalance};
            }
            plan=candidate;
          }
          else if(body.nativeBassRenderMode==="fused-bass-v1")
            return Response.json({error:"Fused bass could not independently verify complete pitch, paired attacks and quiet source intervals."},{status:422});
        }
        if(physicalDrumRequested&&donorDrums&&!plan.groupBalance&&!plan.nativeRepeatedDrumPocket&&!plan.nativeTripletDrumClock){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["drum-attack-aligned-v1-band-guard-v2",base,verifiedRoleMetadata(donorDrums)]);
          try{plan=nativeDrumAttackCache.remember(key,()=>fitNativeDrumAttackPreparation(base,selected,(source,before,after,ratio)=>drumBandClockPreserved(measureDrumBandClock(source,before,after,ratio))),()=>true);}catch{plan=base;}
        }
        if(physicalDrumRequested&&nativeOriginalDrums&&donorDrums&&variableOriginals.length===2&&!plan.nativeRepeatedDrumPocket&&!plan.nativeTripletDrumClock){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["drum-variable-clock-v1",base,clocks,verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(donorDrums)]);
          try{plan=nativeVariableDrumCache.remember(key,()=>fitNativeVariableDrum(base,clocks,variableOriginals,nativeOriginalDrums!,selected),()=>true);}catch{plan=base;}
        if(physicalDrumRequested&&donorDrums&&!plan.nativeDrumAttackProof&&!plan.nativeVariableDrumProof){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["drum-selective-high-attack-v1",base,verifiedRoleMetadata(donorDrums)]);
          try{plan=nativeDrumAttackCache.remember(key,()=>fitNativeSelectiveHighDrumAttack(base,selected,measureDrumBandClock),()=>true);}catch{plan=base;}
        }
        if(physicalDrumRequested&&nativeOriginalDrums){const original=variableOriginals.find(o=>o.sourceId===nativeLeadId),drum=plan.roles.find(r=>r.role==="drums"&&!r.native),last=drum?.passes.at(-1);
          if(original&&drum?.passes.length===2&&last&&last.durationFrames>=5292&&last.durationFrames<=22050){const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-drum-quiet-tail-v1",base,original.checksum,nativeOriginalDrums.stemChecksumSha256,selected.map(verifiedRoleMetadata)]);
            try{plan=nativeDrumQuietTailCache.remember(key,()=>fitNativeDrumQuietTail({plan:base,selected,nativeDrums:nativeOriginalDrums!,leadOriginal:original}),()=>true);}catch{plan=base;}}
        }
        // A coarse alias can match a numerical BPM ratio while the actual
        // source pulse lives in a different meter family. Never present that
        // unsupported placement as a verified full-song replacement.
        if(physicalDrumRequested&&nativeOriginalDrums&&donorDrums&&eligibleNativeDrumPulseConflict(plan)&&variableOriginals.length===2){
          const leadOriginal=variableOriginals.find(x=>x.sourceId===nativeClock.sourceId),donorOriginal=variableOriginals.find(x=>x.sourceId===donorClock.sourceId);
          if(leadOriginal?.checksum===nativeClock.sourceChecksumSha256&&donorOriginal?.checksum===donorClock.sourceChecksumSha256){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-drum-pulse-conflict-v2",plan,clocks,verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(donorDrums)]);
            // The original lead drums are a witness, not a selected role.
            const leadWitnessClock={...nativeClock,stemChecksums:{...nativeClock.stemChecksums,drums:nativeOriginalDrums.stemChecksumSha256}};
            try{
              const conflict=nativeDrumPulseConflictCache.remember(key,()=>describeNativeDrumPulseConflict({plan,lead:leadWitnessClock,donor:donorClock,leadOriginal:leadOriginal.pcm,donorOriginal:donorOriginal.pcm,leadDrums:nativeOriginalDrums!,donorDrums}),()=>true);
              if(conflict)return Response.json({error:conflict.reason,nativeDrumPulseConflict:conflict},{status:422});
            }catch{/* Missing evidence cannot authorize a new clock or refusal. */}
          }
        }
          variableOriginals.length=0;
        }
        if(plan.nativeRepeatedDrumPocket)variableOriginals.length=0;
        if(nativeRhythmSourceBudget)plan={...plan,nativeRhythmSourceBudget};
        if(body.nativeManualVocalEntryMs===undefined&&!deepBacking&&balanceMode==="none"&&harmony.status==="unavailable"&&plan.clockRefinement&&plan.roles.filter(r=>r.native).length===3&&!plan.roles.find(r=>r.role==="vocals")?.native){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["vocal-native-loop-timing-v1",base,clocks,selected.map(verifiedRoleMetadata)]);
          try{
            const candidate=nativeVocalLoopCache.remember(key,()=>{
              const next=fitNativeVocalLoopTiming(base,clocks,selected);
              if(next===base)return {plan:base,harmony:null};
              const checked=fitNativeRoleHarmony({plan:next,clocks,roleSourceIds:roles,selected,fixedPlacement:true});
              // A new pitch move is a different prepared performance. Do not
              // claim it shares the existing actual attack proof.
              if(!checked.plan.nativeVocalBackingTiming||checked.plan.roles.find(r=>r.role==="vocals")?.pitchSemitones!==0)return {plan:base,harmony:null};
              return {plan:checked.plan,harmony:checked.harmony};
            },()=>true);
            plan=candidate.plan;if(candidate.harmony)harmony=candidate.harmony;
          }catch{plan=base;}
        }
        if(body.nativeManualVocalEntryMs===undefined&&measureNativeVocalEndingRisk(plan,selected.find(s=>s.role==="vocals"))){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["vocal-quiet-ending-v3-phrase-rest",base,selected.map(verifiedRoleMetadata),...(protectedTimingSha?["protected-vocal-timing-v1",protectedTimingSha]:[])]);
          try{plan=nativeVocalEndingCache.remember(key,()=>fitNativeVocalEnding(base,selected,protectsCut),()=>true);}catch{plan=base;}
        }
        if(body.nativeManualVocalEntryMs===undefined&&!plan.nativeVocalPlayOnce&&!plan.nativeFusedVocal&&!plan.nativeVocalIntensity&&plan.roles.some(r=>r.role==="vocals"&&!r.native&&r.pitchSemitones===0)){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["vocal-intensity-clock-v1",base,selected.map(verifiedRoleMetadata)]);
          try{plan=nativeVocalIntensityCache.remember(key,()=>fitNativeVocalIntensity(base,selected),()=>true);}catch{plan=base;}
        }
        if(body.nativeManualVocalEntryMs===undefined&&localVocalRequested&&localVocalWitnesses.length===2&&clocks.every(c=>c.frames<=44100*WHOLE_VOCAL_PLACEMENT_MAX_SECONDS)&&harmony.status==="unavailable"&&!plan.nativeVocalIntensity&&!plan.nativeVocalPlayOnce){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-local-vocal-pocket-v1",base,clocks,localVocalWitnesses.map(w=>[w.sourceChecksumSha256,w.drumChecksumSha256]),selected.map(verifiedRoleMetadata)]);
          try{plan=nativeLocalVocalCache.remember(key,()=>fitNativeLocalVocal(base,clocks,selected,localVocalWitnesses),()=>true);}catch{plan=base;}
        }
        // Automatic ending follows, rather than overrides, the verified
        // quiet-boundary ending fitter. A redundant audible partial repeat
        // may be removed only if the entire first performance ends quietly
        // in source AND actual preparation and the full native bed can carry
        // its remaining original outro. Preserve pitch, timing and faders.
        let automaticVocalOutro:AutomaticVocalOutroProof|null=null;
        let shortOutroOriginalPlan:NativeRoleClockPlan|null=null;
        if(body.nativeAutoVocalEnding===true){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["automatic-vocal-outro-v2",base,selected.map(verifiedRoleMetadata)]);
          try{const measured=automaticVocalOutroCache.remember(key,()=>chooseAutomaticVocalOutro(base,selected),()=>true);if(measured){plan=measured.plan;automaticVocalOutro=measured.proof;}}catch{ /* Keep the existing arrangement on unavailable evidence. */ }
          if(!automaticVocalOutro&&!plan.nativeVocalEnding&&body.nativeVocalBreakdownOpening!==true){
            const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["structural-partial-vocal-outro-v2-gain-bound",base,selected.map(verifiedRoleMetadata),...(protectedTimingSha?["protected-vocal-timing-v1",protectedTimingSha]:[])]);
            try{const measured=structuralVocalOutroCache.remember(key,()=>chooseStructuralVocalOutro(base,selected,protectsCut),()=>true);
              if(measured){plan=measured.plan;wholeVocalPocket=null;harmony={status:"unavailable",pitchSemitones:0,reason:"Harmony and pocket for the shortened repeated prefix remain unverified; no automatic pitch or phase change."};}
            }catch{/* Existing ordinary paths remain unchanged on missing structural proof. */}
          }
          // Existing complete and structural qualified endings retain priority.
          // A distinct short voiced truncation may be dropped when the original
          // native tonal outro deliberately becomes quiet, rather than forcing
          // percussion to remain active through the source's natural ending.
          if(!automaticVocalOutro&&!plan.nativeStructuralVocalOutro&&!plan.nativeVocalEnding&&!protectedTimingSha&&body.nativeVocalBreakdownOpening!==true&&harmony.status==="unavailable"&&(!wholeVocalPocket||wholeVocalPocket.status==="unverified")){
            const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["short-native-vocal-closure-v3",base,selected.map(verifiedRoleMetadata)]);
            try{const measured=shortNativeVocalOutroCache.remember(key,()=>chooseShortNativeVocalOutro(base,selected),()=>true);if(measured){shortOutroOriginalPlan=base;plan=measured.plan;automaticVocalOutro=measured.proof;}}catch{/* No removal without exact source and prepared voiced cutoff and native closure. */}
          }
          // Harmony for a discarded repeat is not evidence about the actual
          // once-only arrangement. Reinspect the selected, bound geometry for
          // the plan response. The outro proof deliberately preserves the
          // existing pitch, faders and first performance; a different musical
          // recommendation is a separate audition, never a silent re-pitch.
          if(automaticVocalOutro&&action==="plan"){
            const actualPitch=plan.roles.find(r=>r.role==="vocals")!.pitchSemitones;
            const retained=plan,harmonyKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",
              ["automatic-outro-complete-harmony-v1",retained,clocks,roles,selected.map(verifiedRoleMetadata)]);
            harmony={status:"unavailable",pitchSemitones:actualPitch,reason:"Harmony for the retained complete vocal performance(s) is unverified; the removed partial repeat supplies no evidence."};
            try{
              const checked=automaticVocalOutroHarmonyCache.remember(harmonyKey,
                ()=>fitNativeRoleHarmony({plan:retained,clocks,roleSourceIds:roles,selected,fixedPlacement:true}),()=>true);
              if(JSON.stringify(checked.plan)===JSON.stringify(retained)&&checked.harmony.pitchSemitones===actualPitch){
                harmony={...checked.harmony,reason:(automaticVocalOutro.version!=="automatic-vocal-complete-passes-v2"?"Complete vocalist once: ":"Complete vocal performances: ")+checked.harmony.reason};
              }else{
                harmony={status:"unavailable",pitchSemitones:actualPitch,reason:"The complete-vocal harmonic assessment would change the selected performance. The verified automatic outro retains its original pitch, source timing and faders; audition a separate pitch variation if desired."};
              }
            }catch{ /* Do not reuse harmony from a removed audible passage. */ }
          }
        }
        let recommendedBreakdownOpening:NativeVocalBreakdownOpeningProof|null=null;
        if(automaticVocalOutro?.version==="automatic-vocal-outro-v1"&&(action==="plan"||body.nativeVocalBreakdownOpening===true)){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-vocal-breakdown-opening-v1",base,selected.map(verifiedRoleMetadata)]);
          try{
            const measured=nativeVocalBreakdownOpeningCache.remember(key,()=>chooseNativeVocalBreakdownOpening(base,selected),()=>true);
            if(measured&&body.nativeVocalBreakdownOpening===true){
              plan=measured.plan;automaticVocalOutro=null;wholeVocalPocket=null;
              harmony={status:"unavailable",pitchSemitones:0,reason:"The complete original vocalist pitch is preserved; harmony at this alternate placement remains unconfirmed."};
            }else if(measured)recommendedBreakdownOpening=measured.proof;
          }catch{ /* No new decision when the actual source evidence is unavailable. */ }
        }
        if(body.nativeVocalBreakdownOpening===true&&!verifyNativeVocalBreakdownOpening(plan))
          return Response.json({error:"The original backing does not verify a complete-vocal breakdown opening. Audition the automatic ending instead."},{status:422});
        // An alternate repeat is explicitly requested after the ordinary
        // plan has finished. Retain the accepted voice, first backing pass,
        // repeat timeline, source clocks and comparison fader settings.
        let repeatActivity:ReturnType<typeof measureNativeBackingRepeatActivity>=null;
        let repeatHarmony:ReturnType<typeof inspectNativeBackingRepeatHarmony>=null;
        if(body.nativeBackingRepeatStartMs!==undefined){
          const changed=chooseNativeBackingRepeatCue(plan,body.nativeBackingRepeatStartMs);
          if(!changed||!validateNativeBackingRepeatCue(changed))return Response.json({error:"That source cue cannot preserve the complete backing, vocalist and exact existing repeat length. Try another source position or clear the cue."},{status:422});
          plan=changed;
          if(plan.groupBalance){const g=plan.groupBalance;plan={...plan,groupBalance:{status:"unchanged",anchorSourceId:g.anchorSourceId,fittedRoles:g.fittedRoles,volume:g.volume,appliedDifferenceDb:g.appliedDifferenceDb,reason:"The original comparison faders are retained; the changed repeat was not used to recalculate source levels."}};}
          wholeVocalPocket=null;
          harmony={status:"unavailable",pitchSemitones:0,reason:"The vocalist pitch is preserved. The changed repeated section requires separate harmonic evidence."};
          if(action==="plan"){try{repeatActivity=measureNativeBackingRepeatActivity(plan,selected);repeatHarmony=inspectNativeBackingRepeatHarmony(plan,selected);}catch{ /* An unavailable analysis must not change an explicit, valid source cue. */ }}
        }
        if(physicalDrumRequested&&donorDrums||melodicGroupRequested){
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-tonal-outro-fade-v4",plan,selected.map(verifiedRoleMetadata)]);
          try{plan=nativeTonalOutroCache.remember(key,()=>fitNativeTonalOutroFade(plan,selected),()=>true);}catch{/* Preserve the complete unmodified arrangement on uncertain ending evidence. */}
        }
        if(selectedInstrumentClock){
          if(!selectedInstrumentWitnesses||harmony.status!=="measured")return Response.json({error:"The selected Instruments clock requires independently verified target rhythm and measured harmonic evidence."},{status:422});
          const originalPlan=plan,{source,target}=selectedInstrumentWitnesses;
          const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["selected-instrument-actual-clock-v1",originalPlan,source,target,selected.map(verifiedRoleMetadata)]);
          const phaseRefusal={value:null as SelectedInstrumentPreparedPhaseFailure|null};
          const verified=selectedInstrumentFitCache.remember(key,()=>fitNativeSelectedInstrumentClock({plan:originalPlan,selected,source,target,
            ...(selectedInstrumentNearUnityWitness?{onPhaseRefusal:(failure:SelectedInstrumentPreparedPhaseFailure)=>{phaseRefusal.value=failure;}}:{})}),v=>!!v);
          if(!verified){
            if(phaseRefusal.value)return Response.json({error:"The selected Instruments source and prepared rate are corroborated, but the actual first-pass or reprise phase does not independently match the retained rhythm. No audio was changed.",selectedInstrumentClockRefusal:phaseRefusal.value},{status:422});
            const geometry=describeSelectedInstrumentClockUnsupportedGeometry(originalPlan,source,target);
            if(geometry)return Response.json({error:"The selected Instruments pulse is credible, but the complete incoming part extends beyond the original accompaniment. This arrangement requires a native rhythm reprise that the selected-Instruments clock has not verified. No audio was changed.",selectedInstrumentClockRefusal:geometry},{status:422});
            return Response.json({error:"The selected Instruments pulse is credible, but the actual prepared role and quiet reprise did not independently verify their complete target pocket and retained harmonic support."},{status:422});
          }
          plan=verified;
        }
        let recommendedDrumLeadIn:NativeRhythmIntroSupport|null=null;
        if(physicalDrumRequested&&nativeOriginalDrums&&donorDrums&&(action==="plan"||body.nativeDrumLeadIn===true)){
          const base=plan,key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-drum-lead-in-v1",base,verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(donorDrums)]);
          try{
            const proof=nativeDrumLeadInCache.remember(key,()=>proposeNativeDrumLeadIn(base,nativeOriginalDrums!,donorDrums!),v=>!!v);
            if(proof&&body.nativeDrumLeadIn===true)plan={...plan,nativeDrumLeadIn:proof};
            else if(proof)recommendedDrumLeadIn=proof;
          }catch{/* No lead-in when actual quiet source evidence is unavailable. */}
        }
        if(body.nativeDrumLeadIn===true&&(!plan.nativeDrumLeadIn||!validNativeDrumLeadIn(plan)))
          return Response.json({error:"The actual incoming Drums do not verify a long quiet opening with sustained native drum activity. Keep the original drum-only selection."},{status:422});
        // A coarse-only incoming vocalist can pass the numerical warp range
        // yet repeat unnecessarily because both old source estimators chose
        // the same incorrect three-against-two family. Only refuse the exact
        // unverified repeated arrangement after independently measuring the
        // original sources, drums and selected vocalist. No alternate phase,
        // rate adjustment, render or save is granted by frequency alone.
        if(localVocalRequested&&nativeLeadId===bedId&&!protectedTimingSha&&body.nativeManualVocalEntryMs===undefined&&body.nativeBackingRepeatStartMs===undefined&&
          body.nativeVocalPlayOnce!==true&&body.nativeVocalGrooveOpening!==true&&body.nativeVocalBreakdownOpening!==true&&body.nativeSelectedVocalFrequencyAudition!==true&&
          (!wholeVocalPocket||wholeVocalPocket.status==="unverified")&&eligibleNativeVocalPulseConflict(shortOutroOriginalPlan??plan,nativeClock,donorClock)){
          try{
            const voice=selected.find(r=>r.role==="vocals"&&r.sourceId===donorClock.sourceId),leadDrums=selected.find(r=>r.role==="drums"&&r.sourceId===nativeClock.sourceId);
            const donorDrumAsset=resolvedVocalSource.allStems.find(s=>s.stemType==="drums");
            if(voice&&leadDrums&&donorDrumAsset?.checksumSha256){
              const measureFamily=async(clock:NativeRoleClock,assetSha:string,kind:"incoming-alias"|"native-ordinary",pcm:()=>Promise<NativeRolePcm|null>)=>{
                const key=verifiedVocalConflictFamilyKey({userId:user.id,projectId},kind,clock,assetSha);
                const cached=nativeVocalConflictFamilyCache.get(key);if(cached!==undefined)return cached;
                const original=await sourcePcm(projectId,clock.sourceId,tempDir,true),drums=await pcm();
                if(!original||original.checksumSha256!==clock.sourceChecksumSha256||!drums)return null;
                return nativeVocalConflictFamilyCache.remember(key,()=>measureNativeVocalConflictFamily(clock,original.pcm,drums,kind),()=>true);
              };
              const donor=await measureFamily(donorClock,donorDrumAsset.checksumSha256,"incoming-alias",async()=>{
                const pcm=await stemPcm(donorDrumAsset.storageKey,donorDrumAsset.checksumSha256);return pcm?{sourceId:donorClock.sourceId,sourceChecksumSha256:donorClock.sourceChecksumSha256,stemChecksumSha256:donorDrumAsset.checksumSha256!,role:"drums",sampleRate:44100,pcm}:null;
              });
              if(donor){
                const key=verifiedVocalConflictVoiceKey({userId:user.id,projectId},donor,verifiedRoleMetadata(voice));
                const frequency=nativeVocalConflictVoiceCache.remember(key,()=>measureNativeVocalConflictVoice(donorClock,voice,donor),()=>true);
                if(frequency){const lead=await measureFamily(nativeClock,leadDrums.stemChecksumSha256,"native-ordinary",async()=>leadDrums);
                  const conflict=lead?describeNativeVocalPulseConflict({plan:shortOutroOriginalPlan??plan,leadClock:nativeClock,donorClock,lead,donor,voice:frequency}):null;
                  if(conflict)return Response.json({error:conflict.reason,nativeVocalPulseConflict:conflict},{status:422});}
              }
            }
          }catch{/* No refusal or alternate clock from unavailable proof. */}
        }
        const subdivisionWarnings:string[]=[];
        if(plan.nativeDrumLeadIn)subdivisionWarnings.push("Explicit drum lead-in: the original native Drums support the incoming drummer's measured quiet opening, fade out before its first sustained attack, and remain a separate editable lane. The complete incoming performance stays intact; later rhythmic and harmonic fit is not certified.");
        if(plan.nativeSelectedInstrumentClock)subdivisionWarnings.push("Selected Instruments: independently measured original and isolated selected Instruments support the physical role clock; actual prepared entry and quiet reprise agree with the retained drum pulse and preserve measured Bass/vocal harmonic support. The complete incoming first pass and native performance are unchanged. Audition musical feel.");
        // Loss in an exact complete bank precedes any selected-role stretch.
        // Do not pad the retained mix with a mixed reconstruction residual:
        // that can reintroduce the very drums/vocal the user discarded.
        for(const {position,budget} of ordinarySourceBudgets)if(budget.status==="measured-loss"&&budget.halves)subdivisionWarnings.push(
          "Source bank low-end loss: the "+(position==="native"?"native song":"incoming song")+" loses "+budget.halves.map(h=>Math.abs(h.combinedDeltaDb).toFixed(1)).join(" / ")+" dB across its two original halves before fitting. Compare a complete alternate separation before judging this arrangement. This measures all four roles together, not which instrument is missing; no mixed correction or fader boost was added.");

        if(plan.nativeMelodicPairRepeat)subdivisionWarnings.push("Coherent melodic reprise: both incoming Bass and Instruments keep their entire first performance. Their next repeat starts together after a "+Math.round(plan.nativeMelodicPairRepeat.gapFrames/44.1)+" ms verified quiet-boundary correction; held-out repeat phase improves in both roles. Original singer and drums remain untouched.");
        if(plan.nativeTonalOutroFade)subdivisionWarnings.push(plan.nativeTonalOutroFade.version==="quiet-completed-tonal-reprise-v2"?"Quiet completed ending: the full incoming drums and original vocal, Bass and Instruments independently finish quietly. Suppress only the otherwise audible brief tonal restart with reversible volume automation; all source passes and the complete incoming drums remain editable.":plan.nativeTonalOutroFade.version==="quiet-short-tonal-reprise-v1"?"Quiet ending: the original vocal, Bass, Instruments and incoming drums are independently quiet before the end. Suppress only the otherwise audible fractional tonal restart using reversible volume automation; every source pass remains editable.":plan.nativeTonalOutroFade.version==="fitted-tonal-outro-fade-v1"?"Native tonal outro: the completed original singer and drums are independently quiet, while the repeated incoming Bass and Instruments would cut active notes. Fade both linked fitted tonal tracks over four physical beat periods without changing their pitch, timing, source or the native performance.":"Native tonal outro: the complete incoming drums are independently quiet at the end, while repeated Bass and Instruments would cut active notes. Fade only those two retained tonal tracks over four physical beat periods; all source timing, the complete singer and drum performance are unchanged.");
        if(plan.nativeVocalBreakdownOpening)subdivisionWarnings.push("The full prepared vocal enters after the measured backing breakdown. Full backing and rhythm support improve in all four quarters; the original singer, backing and comparison faders are retained. Local rhythm phase and harmonic fit remain unverified.");
        if(automaticVocalOutro)subdivisionWarnings.push(automaticVocalOutro.version==="automatic-vocal-short-prefix-closure-v3"?"Automatic ending removes the short repeated prefix that cuts a measured voiced phrase in both source and prepared audio. The complete first vocal and original native tonal outro (including its measured quiet end) are preserved. First-pass pocket and harmony remain unverified; compare the repeated version if preferred.":automaticVocalOutro.version==="automatic-vocal-complete-passes-v2"?"Automatic ending retains "+automaticVocalOutro.completePasses+" complete vocal performances and removes only the final audible-cut partial repeat. The complete prepared vocal ends quietly and the original backing carries the outro. Repetition may still be excessive; compare the once-only option.":"Automatic ending keeps the complete vocalist once: the repeated prefix cut active vocal material, while the complete prepared vocal ends quietly and the original backing can carry the outro. Compare the repeated version if preferred.");
        if(plan.nativeDeepPhysicalRate){const e=plan.nativeDeepPhysicalRate;subdivisionWarnings.push("The verified original and isolated drum pulse frequencies support a "+e.durationRatio.toFixed(3)+"x vocal duration instead of the uncorroborated "+e.previousRatio.toFixed(3)+"x bank estimate. Vocal entry phase, meter and phrase placement remain unverified; the five native backing lanes are unchanged.");
          if(plan.roles.some(r=>r.native&&r.passes.length>1))subdivisionWarnings.push("The complete original backing repeats to retain the whole vocal. The musical backing repeat seam remains unverified; audition the restart before keeping.");}
        // A mechanically exact intact Standard or verified Deep backing
        // repeat can bring a sparse original intro back under an active late
        // singer. Inspect source-bound roles for either bank; this evidence
        // is not an automatic placement or a newly introduced edit.
        if((!plan.nativeDeepBacking||plan.nativeDeepPhysicalRate)&&!plan.nativeBackingRestart&&!plan.nativeVocalBackingTiming&&!plan.nativeMeterAlias){
          const v=plan.roles.find(r=>r.role==="vocals"&&!r.native),b=plan.roles.find(r=>r.role==="bass"&&r.native),d=plan.roles.find(r=>r.role==="drums"&&r.native);
          const get=(r:typeof v)=>r&&selected.find(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.pcm.length===r.preparedSourceFrames*2&&s.sampleRate===44100);
          const vp=get(v),bp=get(b),dp=get(d),repeat=b?.passes[1];
          if(v&&b&&d&&vp&&bp&&dp&&repeat&&v.pitchSemitones===0&&!v.renderMode&&!v.warpPoints&&!v.quietPhraseRotation&&v.passes.length===1&&
            v.passes[0]?.sourceOffsetFrame===0&&v.passes[0]?.sourceDurationFrames===v.preparedSourceFrames&&v.passes[0]?.durationFrames===v.preparedOutputFrames&&
            v.passes[0]?.timelineStartFrame===v.entryFrame&&repeat.timelineStartFrame===b.preparedSourceFrames&&repeat.sourceOffsetFrame===0&&
            plan.roles.filter(r=>r.native).every(r=>JSON.stringify(r.passes)===JSON.stringify(b.passes))){
            const context=measureRepeatedBackingContext({bass:bp.pcm,drums:dp.pcm,vocal:vp.pcm,repeatStartFrame:repeat.timelineStartFrame,repeatFrames:repeat.durationFrames,vocalEntryFrame:v.entryFrame,vocalDurationRatio:v.durationRatio});
            if(context)subdivisionWarnings.push(repeatedBackingContextWarning(context));
          }
        }
        const tripleAliasWarning=tripleAliasClock?"Selected vocal source: an independently measured "+tripleAliasClock.proof.bpm.toFixed(3)+" BPM pulse replaces the uncorroborated "+tripleAliasClock.proof.oldBpm.toFixed(3)+" BPM three-to-two tempo family. The original accompaniment is unchanged; vocal phrase placement, harmonic fit and listening quality are not established by this source clock.":null;
        if(tripleAliasWarning)subdivisionWarnings.push(tripleAliasWarning);
        const tripleAliasSummary=tripleAliasClock?{sourceId:tripleAliasClock.sourceId,sourceChecksumSha256:tripleAliasClock.sourceChecksumSha256,drumChecksumSha256:tripleAliasClock.drumChecksumSha256,frames:tripleAliasClock.frames,sampleRate:tripleAliasClock.sampleRate,
          oldBpm:tripleAliasClock.proof.oldBpm,bpm:tripleAliasClock.proof.bpm,originMs:tripleAliasClock.proof.candidate.origin,frequencyEvidence:tripleAliasClock.proof.frequencyEvidence,fixedPhaseDistancesMs:tripleAliasClock.proof.fixedPhaseDistancesMs,heldOut:tripleAliasClock.proof.normalizedResults.map(qs=>qs.slice(2))}:null;
        const structuralOutroWarning=plan.nativeStructuralVocalOutro?"Structural vocal outro: the complete first vocalist and earlier repeated prefix are preserved. The repeated prefix ends at a measured quiet source and prepared boundary, leaving "+(plan.nativeStructuralVocalOutro.tailFrames/44100).toFixed(1)+" seconds of original accompaniment. This is a different arrangement, not a verified vocal pocket or word-ending guarantee.":null;
        if(structuralOutroWarning)subdivisionWarnings.push(structuralOutroWarning);
        if(plan.nativeCompleteVocalOutro&&!wholeVocalPocket)subdivisionWarnings.push("Whole-song vocal pocket: removing the cut-off repeat verifies the ending, not the rhythmic fit. The complete repeated performances have no independently verified pocket evidence.");
        if(wholeVocalPocket){
          if(wholeVocalPocket.scope==="first-complete-vocal-pass"&&!plan.nativeVocalPlayOnce)subdivisionWarnings.push(plan.nativeCompleteVocalOutro?"Vocal pocket evidence covers the first complete performance only; subsequent complete repetitions still need independent musical verification.":"Vocal pocket evidence covers the first complete performance only; the final repeated prefix still needs independent musical verification.");
          const finalVoice=plan.roles.find(r=>r.role==="vocals");
          const entryKept=wholeVocalPocket.proposedEntryFrame!==null&&finalVoice?.entryFrame===wholeVocalPocket.proposedEntryFrame;
          const rate=wholeVocalPocket.localRateObservation;
          if(rate?.status==="measured"&&finalVoice?.durationRatio===rate.acceptedRatio&&finalVoice.entryFrame===wholeVocalPocket.entryFrame&&!finalVoice.warpPoints&&!finalVoice.quietPhraseRotation){
            const sorted=rate.rows.map(r=>r.differenceBpm).sort((a,b)=>a-b);
            if(Math.abs(sorted[Math.floor(sorted.length/2)]??0)>=1&&Math.max(...sorted.map(Math.abs))>=1.5)
              subdivisionWarnings.push("Independently observed local rhythm at the accepted vocal rate differs from the native backing ("+sorted[0]!.toFixed(1)+" to "+sorted.at(-1)!.toFixed(1)+" BPM across "+sorted.length+" local anchors). This is a physical rate observation, not a verified vocal phase or permission to change the arrangement.");
          }
          const samePreparation=entryKept&&finalVoice?.pitchSemitones===0&&!finalVoice.renderMode&&!finalVoice.warpPoints&&!finalVoice.quietPhraseRotation;
          if(wholeVocalPocket.status==="improved"&&samePreparation)
            subdivisionWarnings.push("Whole-vocal entry follows independently verified local source and backing rhythms across all four quarters. Audition for musical feel.");
          else if(wholeVocalPocket.status==="improved"&&entryKept)
            subdivisionWarnings.push("The leading vocal position was supported by the untransposed preparation; a subsequent preparation changed. Final musical timing needs audition.");
          else if(wholeVocalPocket.longSourceObservation)
            subdivisionWarnings.push("Long-song vocal pocket: independently checked local clock coverage "+Math.round(wholeVocalPocket.coverage*100)+"%. Vocal articulation and placement correction were not verified; the original arrangement is unchanged.");
          else if(wholeVocalPocket.status==="unverified")
            subdivisionWarnings.push("Whole-song vocal pocket: independent local rhythmic evidence covers only "+Math.round(wholeVocalPocket.coverage*100)+"% of the performance or lacks sufficient articulation matches. Treat the automatic entry as unverified.");
          else if(wholeVocalPocket.status==="unchanged")
            subdivisionWarnings.push("Whole-song vocal pocket: measured local evidence covers "+Math.round(wholeVocalPocket.coverage*100)+"% of the inspected performance; no new reliable placement was applied. Audition for musical feel.");
        }
        if(plan.nativeMelodicRestart?.kind==="measured-triplet-grid-v1"&&plan.nativeMelodicRestart.gridOrigin==="original-source")subdivisionWarnings.push("The original-source triplet grid independently verifies the quiet drum restart and actual selected melodic phase where the separated-drum grid did not. Complete source performances, entry and fitted rate are retained.");
        if(plan.nativeInstrumentSpectral)subdivisionWarnings.push("The Instruments use a single phase-preserving time/pitch transform. Source pitch, sustained spectra, loudness, attack timing and retained harmonic support are independently verified; placement is unchanged.");
        if(plan.nativeRepeatedDrumPocket)subdivisionWarnings.push("Independent whole-source physical drum clocks and actual prepared held-out windows support separate first and repeat entries. The full first drum performance and retained lead stems remain intact; audition musical feel.");
        if(plan.nativeInstrumentPocket)subdivisionWarnings.push("The first Instruments entry and repeat are independently fitted against verified source percussion and actual retained harmonic support. The complete donor first pass and native roles are preserved; the quiet restart can breathe. Audition musical feel.");
        if(plan.nativeInstrumentRate&&!plan.nativeInstrumentPocket)subdivisionWarnings.push("Independent original and isolated drum frequencies refine the Instruments clock. Actual prepared source attacks improve on held-out windows while retained vocal and bass support remain. Entry and repeat musical feel remain unverified.");
        if(plan.nativeLocalVocal)subdivisionWarnings.push("One quiet-bounded vocal phrase follows independently measured local source and backing groove; its sample values and the rest of the arrangement are unchanged.");
        if(plan.nativeVocalIntensity)subdivisionWarnings.push("Incoming vocal preparation preserves the measured source intensity, pitch contour, quiet gaps and improved attack timing; the selected arrangement clock remains unchanged.");
        if(plan.nativeMelodicGroupClock?.spectralClockRender)subdivisionWarnings.push("Bass and Instruments use a protected phase-continuous clock: measured full-source pitch, dynamics, spectral and paired-attack evidence passed. Audition for musical feel.");
        if(inspectSubdivision&&subdivisionEvidence.size===2){
          const pick=(id:string)=>["drums","other","vocals","bass","guitar","piano"].map(role=>plan.roles.find(r=>r.sourceId===id&&r.role===role)).find(Boolean);
          const a=subdivisionEvidence.get(vocalsId),b=subdivisionEvidence.get(bedId),ra=pick(vocalsId),rb=pick(bedId);
          if(a&&b&&ra&&rb){const compared=compareMappedRecurringSubdivisions({a:{context:a,role:ra},b:{context:b,role:rb},timelineFrames:plan.durationFrames});
            if(compared?.relation==="contrasting-recurring-families")subdivisionWarnings.push(`Source groove context: recurring straight and three-part subdivisions overlap in ${(compared.comparedFrames/44100).toFixed(1)} seconds of the planned ${ra.role}/${rb.role} placement. Check the pocket; this is source context, not a measurement of the rendered mix.`);
            else if(compared?.relation==="same-recurring-family")subdivisionWarnings.push(`Source groove context: the same recurring subdivision family overlaps in ${(compared.comparedFrames/44100).toFixed(1)} seconds of the planned placement. Other passages remain unverified; audition for musical feel.`);
          }
        }
        if(inspectSubdivision&&!subdivisionWarnings.length)subdivisionWarnings.push("Source groove context: insufficient independently corroborated overlapping subdivision evidence. No groove compatibility judgment was made.");
        if(plan.nativeTripletDrumClock){const t=plan.nativeTripletDrumClock;subdivisionWarnings.push(`Measured triplet drum clock: ${plan.masterBpm.toFixed(2)} BPM; independently corroborated original and drum pulses, complete native singer and backing, verified quiet repeat entry at ${(t.repeatOffsetFrame/44100).toFixed(3)}s of original backing. Listening quality remains unverified.`);}
        if(plan.nativeBackingRepeatCue){
          subdivisionWarnings.push(`Explicit backing repeat from ${(plan.nativeBackingRepeatCue.sourceStartMs/1000).toFixed(3)}s of the same original source. The complete first backing and vocalist, repeat start and length, and comparison faders are preserved. This is not a verified rhythmic match.`);
          if(repeatActivity?.originalQuietRhythmVocalSeconds!==undefined)subdivisionWarnings.push(`Source context: the alternate restores all three backing roles in ${repeatActivity.candidateFullRhythmBodyVocalSeconds!.toFixed(1)}s of ${repeatActivity.originalQuietRhythmVocalSeconds.toFixed(1)}s of previously rhythm-sparse vocal activity. Audition before keeping.`);
          else if(repeatActivity)subdivisionWarnings.push(`Source context: the alternate restores bass and drum activity in ${repeatActivity.candidateBassDrumVocalSeconds.toFixed(1)}s of ${repeatActivity.originalBasslessVocalDrumSeconds.toFixed(1)}s of previously bassless vocal/drum overlap. Audition before keeping.`);
          if(repeatHarmony?.status==="measured"&&repeatHarmony.semitones!==0)subdivisionWarnings.push(`Independent tonal evidence suggests a ${repeatHarmony.semitones>0?"+":""}${repeatHarmony.semitones} semitone vocal adjustment at this placement. The original vocalist pitch is deliberately unchanged.`);
          else if(action==="plan")subdivisionWarnings.push("Tonal compatibility of this alternate is unconfirmed; no automatic pitch change was applied.");
        }
        if(body.nativeManualVocalEntryMs!==undefined&&(!validateNativeManualVocalCue(plan)||plan.nativeManualVocalCue?.entryMs!==body.nativeManualVocalEntryMs))
          return Response.json({error:"The final arrangement could not preserve the exact manual vocal cue."},{status:422});
        if(plan.nativeManualVocalCue)subdivisionWarnings.push("Manual vocal cue: the complete vocal file starts at "+(plan.nativeManualVocalCue.entryMs/1000).toFixed(3)+"s. This is your arrangement choice, not verified musical timing; harmony and levels are checked at that placement.");
        if(body.nativeVocalGrooveOpening===true&&(!validateVocalGrooveOpening(plan)||!verifyGrooveOpeningPreparedVoice(plan,selected)))
          return Response.json({error:"The final vocal preparation no longer verifies its measured groove opening. Try the ordinary vocal-once arrangement."},{status:422});
        if(body.nativeVocalPlayOnce===true&&!validateNativeVocalPlayOnce(plan))
          return Response.json({error:"The requested full vocal and instrumental outro could not be preserved."},{status:422});
        if(!validateNativeStructuredRhythm(plan))return Response.json({error:"The selected rhythm support no longer verifies its exact source geometry."},{status:422});
        const introLanes=nativeRhythmIntroLanes(plan);
        const introSources=introLanes.map(l=>{
          const source=l.role==="bass"?structuredNativeBass:nativeOriginalDrums;
          if(!source||source.sourceId!==l.nativeSourceId||source.stemChecksumSha256!==l.nativeStemChecksumSha256||source.sourceChecksumSha256!==l.nativeSourceChecksumSha256||source.pcm.length!==2*l.sourceFrames)throw Error("The verified native rhythm intro source is unavailable.");
          return source;
        });
        if(plan.nativeStructuredBassPreparation)subdivisionWarnings.push("Verified fused Bass preparation preserves the existing selected rhythm timing, exact native lead-in and source pitch decision; independently measured level and paired attack preservation improved. Audition the complete arrangement.");
        if(plan.nativeStructuredRhythm?.attackGain)subdivisionWarnings.push("Source attack gain: recovered some weakened incoming drum transients within the verified original timing and paired Bass pocket. Audition the tonal difference; no stem was moved.");
        if(introLanes.length&&plan.nativeStructuredRhythm)subdivisionWarnings.push("The incoming rhythm pair uses independently verified original and isolated pulse families. A separate native lead-in keeps the original rhythm audible until the incoming role has measured audible activity. Listen to the entire transition before keeping.");
        const nativeGeometryFingerprint=createHash("sha256").update(JSON.stringify(plan)).digest("hex");
        const protectedReceipt=protectedTiming&&protectedTimingIdentity&&protectedTimingSha?makeInitialProtectedVocalTimingReceipt(plan,protectedTimingIdentity,protectedTiming,protectedTimingSha,nativeGeometryFingerprint):null;
        if(protectedTiming&&(!protectedReceipt||!protectedVocalInitialQuietProof(plan,protectedReceipt)))
          return Response.json({error:"No independently quiet partial ending remains outside the protected local vocal timing, or its source coordinates are unsupported. Try Complete vocal once or a separate audition without this protection."},{status:422});
        const nativePlanFingerprint=protectedReceipt?createHash("sha256").update(JSON.stringify(protectedReceipt)).digest("hex"):nativeGeometryFingerprint;
        if(protectedReceipt)subdivisionWarnings.push("Local timing context protected the initial automatic vocal cuts. It does not verify lyrics, word timing, rhythm, harmony or later Studio edits.");
        if(body.nativePlanFingerprint!==undefined&&body.nativePlanFingerprint!==nativePlanFingerprint)
          return Response.json({error:"The source audio or fit changed. Re-plan and audition this version before saving."},{status:409});
        if(action==="plan"){
          // This compares complete checksum-current acoustic source roles,
          // independently of the accepted clock. It never alters a user
          // routing or transfers approval between arrangements.
          if(physicalDrumRequested&&nativeOriginalDrums&&donorDrums){
            const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["native-drum-source-contrast-v1",nativePlanFingerprint,verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(donorDrums)]);
            try{const contrast=nativeDrumRoleContrastCache.remember(key,()=>inspectNativeDrumRoleContrast(plan,nativeOriginalDrums!,donorDrums!),()=>true);
              const notice=contrast&&drumRoleContrastNotice(contrast);if(notice)subdivisionWarnings.push(notice);
            }catch{/* Missing measurement is not evidence of compatible drum texture. */}
            const expectedNativeDrumChecksum=resolvedVocalSource.allStems.find(s=>s.stemType==="drums")?.checksumSha256;
            if(expectedNativeDrumChecksum)try{
              const localKey=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["mapped-drum-source-activity-v1",nativePlanFingerprint,expectedNativeDrumChecksum,verifiedRoleMetadata(nativeOriginalDrums),verifiedRoleMetadata(donorDrums)]);
              const activity=mappedDrumSourceActivityCache.remember(localKey,()=>inspectMappedDrumSourceActivity(plan,nativeOriginalDrums!,donorDrums!,expectedNativeDrumChecksum),()=>true);
              const notice=activity&&mappedDrumSourceActivityNotice(activity);if(notice)subdivisionWarnings.push(notice);
            }catch{/* No advisory without verified local source geometry. */}
          }
          const vocalSource=selected.find(s=>s.role==="vocals");
          const recommendedOutro=recommendNativeVocalOutro(plan,vocalSource);
          let recommendedRepeat:ReturnType<typeof recommendNativeBackingRepeatCue>=null;
          try{recommendedRepeat=recommendNativeBackingRepeatCue(plan,selected);}catch{ /* No recommendation on missing or failed evidence. */ }
          // A failed pitch correction is not proof of a good arrangement.
          // Compare the original Instruments on the exact first native clock
          // and offer an independent drums-only audition, never an automatic
          // mutation of the user's selected roles or saved plan.
          let recommendedInstrumentAlternative:ReturnType<typeof recommendNativeInstrumentAlternative>=null;
          if(!deepBacking&&nativeLeadId===vocalsId&&replacementRoles.length===2&&replacementRoles.includes("drums")&&replacementRoles.includes("other")&&harmony.pitchSemitones===0){
            try{
              const asset=resolvedVocalSource.allStems.find(s=>s.stemType==="other");
              const anchor=clocks.find(c=>c.sourceId===nativeLeadId);
              if(asset&&anchor){
                const original=originals.find(s=>s.role==="other"&&s.sourceId===nativeLeadId&&s.stemChecksumSha256===asset.checksumSha256)
                  ??await stemPcm(asset.storageKey,asset.checksumSha256).then(pcm=>pcm&&pcm.length===anchor.frames*2?{sourceId:nativeLeadId,
                    sourceChecksumSha256:anchor.sourceChecksumSha256,stemChecksumSha256:asset.checksumSha256,role:"other" as const,sampleRate:44100 as const,pcm}:null);
                if(original){
                  const key=verifiedNativeAnalysisKey({userId:user.id,projectId},"role-fit",["instrument-alternative-v1",nativePlanFingerprint,selected.map(verifiedRoleMetadata),verifiedRoleMetadata(original)]);
                  recommendedInstrumentAlternative=nativeInstrumentAlternativeCache.remember(key,()=>recommendNativeInstrumentAlternative(plan,selected,original),value=>value!==null);
                }
              }
            }catch{ /* Missing or invalid original evidence cannot change the requested plan. */ }
          }
          return Response.json({nativeRolePlan:plan,nativePlanFingerprint,nativeBankFingerprint:nativeBanks?.nativeBankFingerprint,mode:"native-source-clock-preview",
            ...(protectedTimingIdentity&&protectedVocalPlanGeometry(plan,protectedTimingIdentity)?{nativeProtectedVocalTimingBinding:protectedTimingIdentity}:{}),
            ...(protectedReceipt?{nativeProtectedVocalTimingReceipt:protectedReceipt}:{}),
          ...(recommendedInstrumentAlternative?{recommendedInstrumentAlternative:{...recommendedInstrumentAlternative,nativePlanFingerprint}}:{}),
          durationSeconds:plan.durationFrames/44100,roleSourceIds:Object.fromEntries(physicalRoles.map(r=>[r,selectedRoleSource(r)])),harmony,
          ...(tripleAliasClock?{selectedVocalSourceAlias:tripleAliasClock}:{}),
          ...(wholeVocalPocket?{wholeVocalPocket:{...wholeVocalPocket,finalEntryFrame:plan.roles.find(r=>r.role==="vocals")?.entryFrame}}:{}),
          ...(vocalRoleCoverage?{vocalRoleCoverage}:{}),
          ...(recommendedOutro?{recommendedVocalOutro:recommendedOutro}:{}),
          ...(automaticVocalOutro?{automaticVocalOutro}:{}),
          ...(recommendedBreakdownOpening?{recommendedBreakdownOpening}:{}),
          ...(recommendedDrumLeadIn?{recommendedDrumLeadIn}:{}),
          ...(recommendedRepeat?{recommendedBackingRepeatCue:recommendedRepeat}:{}),...(repeatActivity?{backingRepeatActivity:repeatActivity}:{}),
          warnings:["Native-source-clock Studio save is experimental.",...subdivisionWarnings,...(measureNativeVocalEndingRisk(plan,vocalSource)?["Vocal ending: the final partial repeat cuts audible vocal-stem material. The complete first vocal and backing are preserved; check the ending in Studio before keeping."]:[])]});
        }
        // Save needs only the same verified fixed master gain, not a second
        // full audio synthesis. Never cache PCM; the plan and all current
        // source/stem checksums bind this derived scalar to the preview.
        const nativeMasterKey=verifiedNativeMasterGainKey({userId:user.id,projectId},nativePlanFingerprint,[...selected,...introSources].map(verifiedRoleMetadata));
        const previousMaster=cachedNativeMasterGain(nativeMasterGainCache,nativeMasterKey,plan.durationFrames);
        const nativeMasterGainReused=action==="save"&&previousMaster!==null&&!plan.nativeStructuralVocalOutro&&!plan.nativeShortVocalOutro;
        let restReview:NativeVocalRestReview|null=null;
        const rendered=nativeMasterGainReused?null:renderNativeRoleStaticMaster(plan,[...selected,...introSources],(r,pcm)=>{
          if(action==="render"&&r.role==="vocals"){
            const source=selected.find(s=>s.role==="vocals");
            if(source)try{restReview=measureNativeVocalRestReview(plan,r,source,pcm);}catch{/* Optional review must never block a verified render. */}
          }
          // The render already verified these actual source bytes. Seed only
          // the identical pre-taper whole role; saved clips still require
          // their own authorization, version and exact frame binding.
          const asset=(r.sourceId===vocalsId?resolvedVocalSource:resolvedBedSource).allStems.find(stem=>stem.stemType===r.role);
          if(!asset||asset.checksumSha256!==r.stemChecksumSha256)return;
          try{
            preparedRoleRanges.seedLong(preparedRoleKey(asset.id,r.stemChecksumSha256,r.durationRatio,r.pitchSemitones,
              r.renderMode,r.preparedSourceFrames,r.preparedOutputFrames,r.warpPoints,r.quietPhraseRotation),r.preparedSourceFrames,r.preparedOutputFrames,pcm);
          }catch(error){console.warn("Prepared role preview cache unavailable",error);}
        });
        const nativeMasterGain=nativeMasterGainReused?previousMaster!:rendered!.masterGain;
        if(rendered){
          if(rendered.pcm.length!==plan.durationFrames*2||!Number.isFinite(nativeMasterGain)||nativeMasterGain<=0||nativeMasterGain>1)
            throw Error("Invalid verified native static master.");
          nativeMasterGainCache.remember(nativeMasterKey,()=>({frames:plan.durationFrames,masterGain:nativeMasterGain}),()=>true);
        }
        if(action==="save"){
          // Persist the original assets and every sample-clock pass. The
          // editable ms controls are a rounded projection, not a new clock.
          const assetFor=(r:typeof plan.roles[number])=>(r.sourceId===vocalsId?resolvedVocalSource:resolvedBedSource)
            .allStems.find(stem=>stem.stemType===r.role)!;
          const saved=await db.transaction(async tx=>{
            const [remix]=await tx.insert(remixSessions).values({projectId,ownerId:user.id,
              name:"Native source-clock mashup (experimental)",masterVolume:nativeMasterGain,
              loopStartMs:0,loopEndMs:null,tempoBpm:plan.masterBpm,timeSignatureNumerator:4,
              timeSignatureDenominator:4,gridDivision:"beat",snapEnabled:false,targetKey:null}).returning();
            const supportRoles:typeof plan.roles=introLanes.map(l=>({
              role:l.role,sourceId:l.nativeSourceId,sourceChecksumSha256:l.nativeSourceChecksumSha256,stemChecksumSha256:l.nativeStemChecksumSha256,
              preparedSourceFrames:l.sourceFrames,preparedOutputFrames:l.sourceFrames,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0,
              passes:[{timelineStartFrame:0,durationFrames:l.cutoffFrames,sourceOffsetFrame:0,sourceDurationFrames:l.cutoffFrames,tempoMap:null}],
            }));
            const savedRoles=[...plan.roles,...supportRoles];
            const tracks=await tx.insert(remixTracks).values(savedRoles.map((r,sortOrder)=>({
              remixSessionId:remix.id,stemAssetId:assetFor(r).id,name:r.role+" ("+(supportRoles.includes(r)?"native intro support":r.native?"native":"fitted")+")",sortOrder,volume:supportRoles.includes(r)?plan.groupBalance?.volume.vocals??1:plan.groupBalance?.volume[r.role]??1,pan:0,
            }))).returning();
            const bound=savedRoles.flatMap(r=>r.passes.map(pass=>{
              const stem=assetFor(r),track=tracks.find(t=>t.stemAssetId===stem.id)!;
              const timelineStartMs=Math.round(pass.timelineStartFrame/44.1);
              const durationMs=Math.round((pass.timelineStartFrame+pass.durationFrames)/44.1)-timelineStartMs;
              const map=donorClipTempoMap(pass.durationFrames/r.durationRatio/44.1,pass.durationFrames/44.1,r.durationRatio);
              if(!map||durationMs<=0)throw Error("Exact native role clip cannot be persisted.");
              return {r,pass,stem,track,map:{...map,uniformStretchRatio:r.durationRatio,
                preparedRole:{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,
                  timelineStartFrame:pass.timelineStartFrame,clipFrames:pass.durationFrames,pitchSemitones:r.pitchSemitones,taper:supportRoles.includes(r)||!r.native||r.passes.length>1,
                  ...(plan.nativeStructuralVocalOutro?{structuralVocalOutroSha256:nativeGeometryFingerprint}:{}),
                  ...(plan.nativeStructuredBassPreparation&&r.role==="bass"&&!r.native?{structuredBassPreparationSha256:nativeGeometryFingerprint}:{}),
                  ...(r.nativeRepeatStartFrame!==undefined&&pass.sourceOffsetFrame>0?{nativeRepeatStartFrame:pass.sourceOffsetFrame}:{}),
                  ...(r.renderMode?{renderMode:r.renderMode}:{}),...(r.warpPoints?{warpPoints:r.warpPoints}:{}),...(r.quietPhraseRotation?{quietPhraseRotation:r.quietPhraseRotation}:{})}},
                clip:{id:randomUUID(),remixTrackId:track.id,stemAssetId:stem.id,timelineStartMs,durationMs,sourceOffsetMs:0,
                  gain:1,fadeInMs:0,fadeOutMs:0,tempoSyncEnabled:true,keySyncEnabled:false,pitchShiftSemitones:r.pitchSemitones,beatSnapEnabled:false}};
            }));
            const clips=await tx.insert(remixClips).values(bound.map(b=>b.clip)).returning();
            const clipTimingMaps=bound.map(b=>{
              const map=createPersistedClipTempoMap({clipId:b.clip.id,remixTrackId:b.track.id,stemAssetId:b.stem.id,
                sourceAssetId:b.r.sourceId,sourceChecksumSha256:b.r.sourceChecksumSha256,stemChecksumSha256:b.r.stemChecksumSha256,
                timelineStartMs:b.clip.timelineStartMs,durationMs:b.clip.durationMs,sourceOffsetMs:0,sessionTempoBpm:remix.tempoBpm,
                baseStretchRatio:b.r.durationRatio,map:b.map});
              if(!map)throw Error("Exact native role map rejected by persistence validator.");
              return map;
            });
            // No ducking or master dynamics: one fixed gain reproduces the
            // linear preview. The contract also selects the unity pan law.
            const hop=44;
            const instantMixContract=makeInstantMixContract({hop,depth:new Float32Array(Math.ceil(plan.durationFrames/hop))},44100,plan.durationFrames,0,[]);
            const automation=plan.deepVocalBalance?.status==="applied"?[{
              remixTrackId:tracks.find(t=>t.name.startsWith("vocals "))!.id,parameter:"volume" as const,points:plan.deepVocalBalance.points!,
            }]:[];
            if(plan.nativeTonalOutroFade)for(const role of ["bass","other"] as const){
              const placement=plan.roles.find(r=>r.role===role);
              const track=tracks.find(t=>t.name===role+(placement?.native?" (native)":" (fitted)"));
              if(!placement||!track)throw Error("Exact native tonal outro track missing.");
              automation.push({remixTrackId:track.id,parameter:"volume",points:nativeTonalOutroAutomation(plan.nativeTonalOutroFade)});
            }
            for(const lane of introLanes){
              const track=tracks.find(t=>t.name===lane.role+" (native intro support)");
              if(!track)throw Error("Exact native rhythm support track is missing.");
              automation.push({remixTrackId:track.id,parameter:"volume",points:nativeRhythmIntroAutomation(lane,plan.groupBalance?.volume.vocals??1)});
            }
            if(automation.length)await tx.insert(remixAutomationPoints).values(automation.flatMap(lane=>lane.points.map(point=>({
              remixSessionId:remix.id,remixTrackId:lane.remixTrackId,parameter:lane.parameter,timelineMs:point.timelineMs,value:point.value,
            }))));
            const snapshot={...remix,mashupPlan:{nativeRolePlan:plan,nativeRoleHarmony:harmony,clipTimingMaps,...(protectedReceipt?{protectedVocalTimingReceipt:protectedReceipt,protectedVocalTimingReceiptSha256:nativePlanFingerprint}:{}),...(plan.nativeStructuralVocalOutro?{structuralVocalOutroSha256:nativeGeometryFingerprint,requiredStructuralVocalOutroClipIds:clipTimingMaps.map(m=>m.clipId)}:{}),...(plan.nativeStructuredBassPreparation?{structuredBassPreparationSha256:nativeGeometryFingerprint,structuredBassPreparationClipId:clipTimingMaps.find(m=>m.preparedRole?.structuredBassPreparationSha256)?.clipId}:{}),...(tripleAliasSummary?{selectedVocalSourceAlias:tripleAliasSummary}:{}),
              bedTempoStemIds:tracks.map(t=>t.stemAssetId),donorTempoStemIds:[],instantMixContract},
              tracks:tracks.map(track=>({...track,clips:clips.filter(c=>c.remixTrackId===track.id)})),automation};
            const [version]=await tx.insert(remixVersions).values({remixSessionId:remix.id,createdById:user.id,
              name:"Initial native role arrangement",snapshot:JSON.stringify(snapshot)}).returning();
            return {remix,version};
          });
          return Response.json({ok:true,...saved,nativePlanFingerprint,nativeMasterGainReused,...(protectedReceipt?{nativeProtectedVocalTimingReceipt:protectedReceipt}:{}),...(tripleAliasSummary?{selectedVocalSourceAlias:tripleAliasSummary}:{}),warnings:[...(tripleAliasWarning?[tripleAliasWarning]:[]),...(structuralOutroWarning?[structuralOutroWarning]:[]),"Experimental exact 44.1kHz export; timing edits and additional fades require a regenerated fit. Browser playback may be limited by preparation memory.",...(plan.roles.some(r=>r.native&&r.passes.length>1)?["Native backing restarts after its complete first pass; the complete fitted donor is kept."]:[])]},{status:201});
        }
        const wav=encodeWav16(rendered!.pcm,44100);
        // Optional owner listening-feedback proof: only for this completed
        // ordinary drums-only render, never a plan, save or alternate.
        const feedbackScope=physicalDrumRequested&&body.nativeDrumLeadIn===undefined&&!plan.nativeDrumLeadIn&&body.nativeBankFingerprint===nativeBanks?.nativeBankFingerprint&&body.nativePlanFingerprint===nativePlanFingerprint&&wav.byteLength===44+plan.durationFrames*4?
          feedbackSelection({nativeSourceId:vocalsId,donorSourceId:bedId,nativeJobId:nativeBanks?.vocal.jobId,donorJobId:nativeBanks?.bed.jobId,bankFingerprint:nativeBanks?.nativeBankFingerprint,planFingerprint:nativePlanFingerprint}):null;
        const feedbackReceipt=feedbackScope?await issueNativeDrumFeedback(request,user.id,projectId,feedbackScope,plan):null;
        return new Response(wav as unknown as BodyInit,{headers:{"content-type":"audio/wav",
          "x-waveyard-native-lead":nativeLeadId,"x-waveyard-native-frames":String(plan.durationFrames),"x-waveyard-native-plan":nativePlanFingerprint,...(restReview?{"x-waveyard-vocal-rest-review":JSON.stringify(restReview)}:{}),...(feedbackReceipt?{[FEEDBACK_HEADER]:feedbackReceipt,"Cache-Control":"private, no-store"}:{})}});
      }
      // Measure retained roles against their OWN source grid before composite
      // re-analysis can replace the mixture's tempo/grid evidence.
      const originalBedGrid = trustedAnalysisBeatGrid(bed.beatGridMs, bed.bpmConfidence, bed.beatConfidence);
      const originalBedGrooves = [
        { ...measureStemGroove("drums", grooveEvidence.drumEvents, originalBedGrid, bed.beatConfidence), provenance: grooveEvidence.drumProvenance },
        { ...measureStemGroove("bass", grooveEvidence.bassEvents, originalBedGrid, bed.beatConfidence), provenance: grooveEvidence.bassProvenance },
        { ...measureStemGroove("other", grooveEvidence.melodicEvents, originalBedGrid, bed.beatConfidence), provenance: grooveEvidence.melodicProvenance },
      ];
      bed.drumEvents = grooveEvidence.drumEvents;
      bed.bassEvents = grooveEvidence.bassEvents;
      bed.grooveWarnings = [...(bed.grooveWarnings??[]),...grooveEvidence.warnings];
      if (bed.evidence) {
        bed.evidence.features.drumEvents = grooveEvidence.drumProvenance
          ? measuredEvidence(grooveEvidence.drumEvents, grooveEvidence.drumProvenance)
          : unavailableEvidence("No checksum-current drum event evidence is available.");
        bed.evidence.features.bassAttacks = grooveEvidence.bassProvenance
          ? measuredEvidence(grooveEvidence.bassEvents, grooveEvidence.bassProvenance)
          : unavailableEvidence("No checksum-current low-band bass attack evidence is available.");
      }

      // ---------------------------------------------------------------------
      // Composition resolution MUST happen before planning.
      //
      // Previously the route planned against the original bed (above), then
      // resolved the stem composition and loaded the replacement bed afterwards
      // and rendered it under a plan that was never recomputed. A stem swap is an
      // input to composition, not an audio substitution performed after it.
      //
      // Resolve the user's role choices -> reanalyse retained bed stems on their
      // own clock -> compare separate donor evidence -> plan the placements.
      // The user's explicit selection is never discarded, and donor events are
      // not treated as aligned until a placement has mapped their timebase.
      // ---------------------------------------------------------------------
      let compositionForPlan: RenderedComposition | null = null;
      let plannedBedAudio: Extract<Awaited<ReturnType<typeof loadInstrumentalBed>>, { ok: true }> | null = null;
      let plannedVocalAudio: Float32Array | null = null;
      let deliveryNativeMelodic: ReturnType<typeof deliveryMelodicBank> = null;
      let donorStemsForPlan = new Map<string, Float32Array>();
      let donorStemAssetsForPlan = new Map<string, typeof stemAssets.$inferSelect>();
      /**
       * Which analysis actually drove planning. Recorded so the acceptance tests
       * can prove the replacement reached the planner BEFORE planning, rather
       * than inferring it from the audio after the fact.
       */
      let plannedAgainstComposition: {
        replacedStemTypes: string[];
        signalScope: "retained-bed-source-clock";
        plannedBpm: number | null;
        plannedBeatGridPoints: number;
        plannedBeatConfidence: number | null;
      } | null = null;
      {
        const resolved = await resolveStemComposition({
          projectId,
          vocalsId,
          vocalsSeparationJobId: planningVocalsStem?.separationJobId
            ?? resolvedVocalSource.info.separationJobId,
          bedSource: resolvedBedSource,
          stemDecisions,
        });
        if (!resolved.ok) {
          return Response.json(
            { error: resolved.error, code: "stem-composition-unavailable" },
            { status: resolved.status },
          );
        }
        compositionForPlan = resolved.composition;
        donorStemsForPlan = resolved.donorStems;
        donorStemAssetsForPlan = resolved.donorStemAssets;
        if (resolved.composition.replacedBedStemTypes.length > 0) {
          // Recompute the bed on its own clock after removing the roles being
          // replaced. The donor is a separate source: its source-relative timing
          // evidence is compared by the planner and its audio is placed later.
          // Never add donor sample zero to bed sample zero before alignment.
          const composedBed = await loadInstrumentalBed(
            projectId,
            bedId,
            resolvedBedSource,
            resolved.composition.replacedBedStemTypes,
          ).catch(() => null);
          const compositionPcm = composedBed?.ok ? composedBed.pcm : null;
          if (composedBed?.ok && compositionPcm) {
            if (alignmentStrategy === "full-length") plannedBedAudio = composedBed;
            bed = bedProfileFromComposition({
              original: bed,
              retainedBedPcm: compositionPcm,
              replacedStemTypes: resolved.composition.replacedBedStemTypes,
              analysisStemPcms: composedBed.analysisStemPcms,
              sampleRate: RENDER_SAMPLE_RATE,
            });
            if (alignmentStrategy === "full-length") {
              bed = retainFullLengthLeadClock(originalBed, bed);
            }
            plannedAgainstComposition = {
              replacedStemTypes: [...resolved.composition.replacedBedStemTypes],
              signalScope: "retained-bed-source-clock",
              plannedBpm: bed.bpm,
              plannedBeatGridPoints: Array.isArray(bed.beatGridMs) ? bed.beatGridMs.length : 0,
              plannedBeatConfidence: bed.beatConfidence ?? null,
            };
            compositionForPlan = resolved.composition;
          } else {
            return Response.json({
              error: `The retained bed stems could not be loaded for planning after the requested roles were removed. No arrangement was saved or rendered against the previous mix.`,
              code: "stem-composition-unavailable",
            }, { status: 422 });
          }
        }
      }

      bed.stemGrooves = originalBedGrooves.filter((profile) =>
        !compositionForPlan?.replacedBedStemTypes.includes(profile.role));
      const donorGrid = trustedAnalysisBeatGrid(vocals.beatGridMs, vocals.bpmConfidence, vocals.beatConfidence);
      const donorGrooveEvidence = await loadMeasuredBedGrooveEvidence(
        projectId,
        vocalsId,
        resolvedVocalSource.info.separationJobId,
        alignmentStrategy === "full-length" && donorStemsForPlan.has("donor_bass"),
      );
      vocals.stemGrooves = [...donorStemsForPlan.keys()].flatMap((name) => {
        const role = name.slice("donor_".length);
        if (role !== "drums" && role !== "bass" && role !== "other") return [];
        // Reuse persisted-first, checksum-current isolated-stem events and its
        // bounded runtime cache; do not run another FFT analyzer per request.
        const events = role === "bass" ? donorGrooveEvidence?.bassEvents ?? []
          : role === "other" ? donorGrooveEvidence?.melodicEvents ?? [] : donorGrooveEvidence?.drumEvents ?? [];
        const provenance = role === "bass" ? donorGrooveEvidence?.bassProvenance
          : role === "other" ? donorGrooveEvidence?.melodicProvenance : donorGrooveEvidence?.drumProvenance;
        return [{ ...measureStemGroove(role, events, donorGrid, vocals.beatConfidence), provenance: provenance ?? null }];
      });
      let drumRecommendation = recommendDonorDrumsForMashup({
        donor: vocals,
        bed: originalBed,
        donorEvidence: donorGrooveEvidence,
        bedEvidence: grooveEvidence,
      });
      const bassRecommendation = recommendDonorBassForMashup({
        donor: vocals,
        bed: originalBed,
        donorEvidence: donorGrooveEvidence,
        bedEvidence: grooveEvidence,
        bedHarmonyChanged: Boolean(
          compositionForPlan?.replacedBedStemTypes.includes("other")
          || compositionForPlan?.layeredStemTypes.includes("other"),
        ),
      });

      // Compare needs the same Full Length evidence as render/save. Keep
      // the other candidates on their original profiles.
      const fullLength = action === "compare" && !donorStemsForPlan.size
        ? { vocals: { ...vocals }, bed: { ...bed } }
        : alignmentStrategy === "full-length" ? { vocals, bed } : undefined;
      if (fullLength) {
        const { vocals, bed } = fullLength;
        if(action==="compare")await Promise.all([
          applyNativeMeterAliasTiming(projectId,vocals,resolvedVocalSource),
          applyNativeMeterAliasTiming(projectId,bed,resolvedBedSource),
        ]);
        // The catalog stores rounded durations. Use checksum-current decoded
        // samples here so the plan, WAV and Studio don't disagree by half a beat.
        const exactVocal = resolvedVocalSource.allStems.find((stem) => stem.stemType === "vocals");
        const [vocalAudio, bedAudio] = await Promise.all([
          exactVocal ? stemPcm(exactVocal.storageKey, exactVocal.checksumSha256).catch(() => null) : null,
          plannedBedAudio ?? loadInstrumentalBed(
            projectId, bedId, resolvedBedSource, compositionForPlan?.replacedBedStemTypes ?? [],
          ).catch(() => null),
        ]);
        if (vocalAudio && vocalAudio.length > 0) {
          plannedVocalAudio = vocalAudio;
          vocals.durationMs = Math.round(vocalAudio.length / 2 / RENDER_SAMPLE_RATE * 1000);
        }
        if (bedAudio?.ok && bedAudio.pcm.length > 0) {
          plannedBedAudio = bedAudio;
          bed.durationMs = Math.round(bedAudio.pcm.length / 2 / RENDER_SAMPLE_RATE * 1000);
          bed.grooveOpening = measureGrooveOpening(bedAudio.analysisStemPcms, RENDER_SAMPLE_RATE);
          const retainedDrums = bedAudio.analysisStemPcms.find(stem => stem.stemType === "drums");
          const donorDrums = resolvedVocalSource.allStems.find(stem => stem.stemType === "drums");
          // Experimental: measure both observed coarse pulse views of the
          // faster source before planning. Do not invent an intermediate grid.
          const octavePocket=process.env.WAVEYARD_OCTAVE_POCKET==="1";
          const fastVocal=octavePocket&&typeof vocals.bpm==="number"&&typeof bed.bpm==="number"&&vocals.bpm>bed.bpm*1.5&&vocals.bpm<bed.bpm*2.5;
          const fastBed=octavePocket&&typeof vocals.bpm==="number"&&typeof bed.bpm==="number"&&bed.bpm>vocals.bpm*1.5&&bed.bpm<vocals.bpm*2.5;
          // Only an intact backing has its original singer as a reliable
          // phrasing reference. Never put that reference into the render.
          if (vocalAudio && retainedDrums && !donorStemsForPlan.size) {
            const original = resolvedBedSource.allStems.find(s => s.stemType === "vocals");
            const reference = original && await stemPcm(original.storageKey, original.checksumSha256).catch(() => null);
            if (reference) bed.pocket = measurePhrasePocket(bed, bedAudio.analysisStemPcms, reference, process.env.WAVEYARD_DRUM_CONTEXT === "1",fastBed);
          }
          if ((bed.grooveOpening || bed.pocket || (vocalAudio && !donorStemsForPlan.size)) && retainedDrums && donorDrums) {
            const donorDrumPcm = await stemPcm(donorDrums.storageKey, donorDrums.checksumSha256).catch(() => null);
            if (donorDrumPcm) {
              if (bed.grooveOpening || bed.pocket) {
                bed.backbeatParity = measureBackbeatParity(bed, retainedDrums.pcm, RENDER_SAMPLE_RATE);
                vocals.backbeatParity = measureBackbeatParity(vocals, donorDrumPcm, RENDER_SAMPLE_RATE);
              }
              if (vocalAudio && !donorStemsForPlan.size) {
                const accompaniment = [{stemType: "drums", pcm: donorDrumPcm}];
                for (const stem of resolvedVocalSource.allStems) {
                  if (!["bass", "other", "guitar", "piano"].includes(stem.stemType)) continue;
                  const pcm = await stemPcm(stem.storageKey, stem.checksumSha256).catch(() => null);
                  if (!pcm) {
                    accompaniment.length = 0;
                    break;
                  }
                  accompaniment.push({stemType: stem.stemType, pcm});
                }
                if (bed.pocket) vocals.pocket = measurePhrasePocket(vocals, accompaniment, vocalAudio, process.env.WAVEYARD_DRUM_CONTEXT === "1",fastVocal);
                deliveryNativeMelodic = deliveryMelodicBank(accompaniment);
              }
            }
          }
        }
      }

      // Full Length transforms donor lanes independently. The native-rate
      // recommendation cannot describe that actual arrangement. Bind both
      // independent drum roles to the selected bank and measure their fitted
      // clocks before proposing a role change.
      let fittedDrumDurations:{lead:number;donor:number}|null=null;
      if(fullLength){
        const leadStem=resolvedBedSource.allStems.find(s=>s.stemType==="drums");
        const donorStem=resolvedVocalSource.allStems.find(s=>s.stemType==="drums");
        const lp=grooveEvidence.drumProvenance,dp=donorGrooveEvidence.drumProvenance;
        if(leadStem&&donorStem&&lp&&dp&&lp.sourceChecksumSha256===originalBed.sourceChecksumSha256
          &&dp.sourceChecksumSha256===fullLength.vocals.sourceChecksumSha256
          &&lp.stemAssetId===leadStem.id&&lp.stemChecksumSha256===leadStem.checksumSha256
          &&dp.stemAssetId===donorStem.id&&dp.stemChecksumSha256===donorStem.checksumSha256){
          const [a,b]=await Promise.all([stemPcm(leadStem.storageKey,leadStem.checksumSha256).catch(()=>null),
            stemPcm(donorStem.storageKey,donorStem.checksumSha256).catch(()=>null)]);
          if(a?.length&&b?.length)fittedDrumDurations={lead:Math.round(a.length/2/RENDER_SAMPLE_RATE*1000),donor:Math.round(b.length/2/RENDER_SAMPLE_RATE*1000)};
        }
      }
      const fittedDrumRecommendation=(plan:MashupPlan,voice:MashupSourceProfile,lead:MashupSourceProfile):DonorDrumRecommendation=>{
        if(plan.ordinaryDeepPhysicalRate)return {outcome:"unavailable",measurements:null,reason:"The donor's earlier beat family is uncorroborated. Frequency-only fit cannot establish a drum phase or recommend a swap."};
        if(!fittedDrumDurations)return {outcome:"unavailable",measurements:null,reason:"Current separate drum assets and timing evidence could not be verified for this fitted Full Length arrangement."};
        const leadGrid=trustedAnalysisBeatGrid(lead.beatGridMs,lead.bpmConfidence,lead.beatConfidence);
        const voiceGrid=trustedAnalysisBeatGrid(voice.beatGridMs,voice.bpmConfidence,voice.beatConfidence);
        const measured=assessFullLengthDrumPlacement({plan,
          lead:{...measureStemGroove("drums",grooveEvidence.drumEvents,leadGrid,lead.beatConfidence),provenance:grooveEvidence.drumProvenance},
          donor:{...measureStemGroove("drums",donorGrooveEvidence.drumEvents,voiceGrid,voice.beatConfidence),provenance:donorGrooveEvidence.drumProvenance},
          leadGrid,donorGrid:voiceGrid,leadBeatConfidence:lead.beatConfidence,donorBeatConfidence:voice.beatConfidence,
          leadDurationMs:fittedDrumDurations.lead,donorDurationMs:fittedDrumDurations.donor});
        return {outcome:measured.decision,measurements:measured.measurements,
          reason:(stemDecisions.drums==="retain"?"If auditioned at the current timing plan, before a new composition is refitted: ":"")+measured.reason};
      };

      const applyDeliveryFit = (plan: MashupPlan, lead: MashupSourceProfile,voice:MashupSourceProfile) => {
        // Complete retained Standard or Deep backing: source bytes were verified while
        // loading the original bed and independent donor. Never apply this
        // to a replacement, a bed loop, or an attached donor instrument.
        if (plan.alignmentStrategy !== "full-length" || donorStemsForPlan.size || !plannedVocalAudio || !deliveryNativeMelodic
          || !plannedBedAudio?.ok || !Array.isArray(lead.beatGridMs)) return;
        const melodic = deliveryMelodicBank(plannedBedAudio.analysisStemPcms);
        if (!melodic) return;
        const leadGrid=trustedAnalysisBeatGrid(lead.beatGridMs,lead.bpmConfidence,lead.beatConfidence);
        const voiceGrid=plan.ordinaryDeepPhysicalRate?null:trustedAnalysisBeatGrid(voice.beatGridMs,voice.bpmConfidence,voice.beatConfidence);
        const leadDrum=resolvedBedSource.allStems.find(s=>s.stemType==="drums"),voiceDrum=resolvedVocalSource.allStems.find(s=>s.stemType==="drums");
        const lp=grooveEvidence.drumProvenance,dp=donorGrooveEvidence.drumProvenance;
        const pauseClocks=leadGrid&&voiceGrid&&leadDrum&&voiceDrum&&lp&&dp&&
          typeof lead.sourceChecksumSha256==="string"&&typeof voice.sourceChecksumSha256==="string"&&
          lp.sourceChecksumSha256===lead.sourceChecksumSha256&&dp.sourceChecksumSha256===voice.sourceChecksumSha256&&
          lp.stemAssetId===leadDrum.id&&lp.stemChecksumSha256===leadDrum.checksumSha256&&
          dp.stemAssetId===voiceDrum.id&&dp.stemChecksumSha256===voiceDrum.checksumSha256
          ?{leadGrid,donorGrid:voiceGrid,leadDrums:grooveEvidence.drumEvents,donorDrums:donorGrooveEvidence.drumEvents}:undefined;
        const fit = measureFullLengthDeliveryFit({plan,vocalPcm:plannedVocalAudio,nativeOtherPcm:deliveryNativeMelodic.pcm,
          leadOtherPcm:melodic.pcm,leadBeatGridMs:lead.beatGridMs,pauseClocks});
        if (fit?.envelope) {
          const points = deliverySpaceVolumePoints(fit.envelope);
          if (points) {
            plan.deliverySpace = {envelope:fit.envelope,points,roles:melodic.roles};
            plan.rationale.push("Dense vocal delivery and excess native-relative instrumental attacks justify a bounded, editable gain curve on the retained melodic roles; rhythm sources remain on their clock.");
          }
        }
        if (fit?.pause&&fit.phaseProof&&fit.renderProof) {
          const {sourceCutMs,mappedNaturalPauseMs,addedPauseMs,segments} = fit.pause;
          plan.segments = segments;
          plan.deliveryPause = {sourceCutMs,mappedNaturalPauseMs,addedPauseMs,phaseProof:fit.phaseProof,renderProof:fit.renderProof};
          plan.rationale.push(`A measured compressed vocal rest at source ${(sourceCutMs/1000).toFixed(3)}s receives ${addedPauseMs}ms of independently measured phase recovery; all source audio remains and the retained backing is unchanged.`);
          plan.warnings.push("The independently checked original vocal attacks, held-out drum phases and actual prepared vocal support this bounded pickup correction; listening quality remains unconfirmed.");
        }
      };

      const applyVocalHarmony = (plan: MashupPlan) => {
        if (plan.alignmentStrategy !== "full-length" || plan.keyRelationship !== "unknown"
          || plan.vocalsPitchSemitones !== 0 || donorStemsForPlan.size
          || !plannedVocalAudio || !plannedBedAudio?.ok) return;
        const voiceProfile = fullLength?.vocals ?? vocals;
        const voice = resolvedVocalSource.allStems.find(stem=>stem.stemType==="vocals");
        const evidence = voiceProfile.evidence?.features.vocalPitchFrames;
        if (!voice || evidence?.status !== "measured" || evidence.provenance.subject !== "separated-stem"
          || evidence.provenance.sourceChecksumSha256 !== voiceProfile.sourceChecksumSha256
          || evidence.provenance.stemAssetId !== voice.id
          || evidence.provenance.stemChecksumSha256 !== voice.checksumSha256
          || evidence.value.some(frame=>frame.timestampMs>voiceProfile.durationMs)) return;
        const parts = plannedBedAudio.analysisStemPcms;
        const bass = parts.find(stem=>stem.stemType==="bass");
        const melody = deliveryMelodicBank(parts);
        if(!bass || !melody) return;
        const melodyParts=parts.filter(p=>["other","guitar","piano"].includes(p.stemType));
        if(!bass.stemChecksumSha256 || !melodyParts.length || melodyParts.some(p=>!p.stemChecksumSha256))return;
        const bassBank=measuredVocalBackingBank(bass.pcm,"bass",[bass.stemChecksumSha256]);
        const melodyBank=measuredVocalBackingBank(melody.pcm,"melody",melodyParts.map(p=>p.stemChecksumSha256));
        let fit=fitFullLengthVocalHarmony({frames:evidence.value,segments:plan.segments,
          ratio:plan.vocalsStretchRatio,sourceDurationMs:voiceProfile.durationMs,durationMs:plan.durationMs,
          backingLoopMs:plan.backingLoopMs,bass:bassBank,melody:melodyBank});
        // An ambiguous global pitch collection need not settle a local phrase.
        // Test nearby four-pulse placements with freshly computed lead maps;
        // accept nobody unless the same sustained singer frames support both
        // retained layers across all quarters of the complete performance.
        const leadProfile=fullLength?.bed??bed;
        const originalEntry=plan.segments[0]?.mashupStartMs;
        if(plan.backingLoopMs&&fit.status==="unavailable"&&fit.reason.includes("pitch collection")
          &&originalEntry!==undefined&&plan.segments[0]?.localTempoMap&&!leadProfile.grooveOpening){
          const fourPulses=240000/plan.masterBpm;
          const candidates=[-2,-1,1,2].flatMap(k=>{
            const entry=Math.round(originalEntry+fourPulses*k);
            if(entry<0||entry>=leadProfile.durationMs)return [];
            const proposal=planMashup(voiceProfile,leadProfile,{strategy:"full-length",jointTempo:false,fullLengthEntryCandidateMs:entry});
            return proposal.ok?[proposal.plan]:[];
          });
          const joint=chooseJointLoopVocalPlacement({baseline:plan,candidates,frames:evidence.value,
            sourceDurationMs:voiceProfile.durationMs,bass:bassBank,melody:melodyBank});
          if(joint){Object.assign(plan,joint.plan);fit=joint.fit;}
        }
        plan.vocalHarmonyFit=fit;
        if(!fit.semitones&&!fit.jointPlacement)return;
        plan.vocalsPitchSemitones=fit.semitones;
        // Keep the global key label unknown. Actual independent backing
        // evidence authorized the transpose, not an untrusted key estimate.
        plan.warnings=plan.warnings.filter(w=>!w.startsWith("Key analysis is missing")&&!w.startsWith("Key analysis confidence is below"));
        plan.warnings.push("Global key labels remain unverified; this vocal-only musical fit is supported by independently measured retained pitch material, not a claim of listening quality.");
        plan.rationale.push(fit.reason);
      };

      const allowMeasuredVocalRateCenter = !donorStemsForPlan.size && Boolean(
        plannedVocalAudio && plannedBedAudio?.ok
        && plannedBedAudio.analysisStemPcms.some(s=>s.stemType==="drums")
        && plannedBedAudio.analysisStemPcms.some(s=>s.stemType==="bass")
        && plannedBedAudio.analysisStemPcms.some(s=>["other","guitar","piano"].includes(s.stemType))
      );
      const appendStructuralEntryWarning=(plan:MashupPlan,profile:MashupSourceProfile)=>{
        const at=plan.segments[0]?.mashupStartMs;
        if(at!==undefined&&profile.sections.length>0&&!profile.sections.some(section=>Math.abs(section.startMs-at)<=120))
          plan.warnings.push("The vocal clip start does not coincide with a measured retained-bed section boundary. Beat/phrase timing is not proof of a verse or chorus match; treat this as structurally unverified.");
      };
      const appendRepeatContextWarning=(plan:MashupPlan)=>{
        const decision=plan.ordinaryDeepPhysicalRate,segment=plan.segments[0];
        if(!decision||!plannedVocalAudio||!plannedBedAudio?.ok||plan.alignmentStrategy!=="full-length"||!plan.backingLoopMs||plan.bedStretchRatio||plan.deliveryPause||plan.vocalsPitchSemitones!==0||
          plan.segments.length!==1||!segment||segment.localTempoMap||segment.vocalsFromMs!==0||Math.abs(segment.vocalsToMs-plannedVocalAudio.length/2/44.1)>1||
          plannedVocalAudio.length!==decision.donor.sourceFrames*2||Math.abs(plan.backingLoopMs-decision.lead.sourceFrames/44.1)>1)return;
        const b=resolvedBedSource.allStems.find(stem=>stem.stemType==="bass"),d=resolvedBedSource.allStems.find(stem=>stem.stemType==="drums");
        const part=(stem:typeof b)=>stem&&plannedBedAudio!.analysisStemPcms.find(p=>p.stemAssetId===stem.id&&p.stemChecksumSha256===stem.checksumSha256&&p.pcm.length===decision.lead.sourceFrames*2);
        const bass=part(b),drums=part(d);
        if(!bass||!drums||d?.checksumSha256!==decision.lead.drumChecksumSha256)return;
        const context=measureRepeatedBackingContext({bass:bass.pcm,drums:drums.pcm,vocal:plannedVocalAudio,repeatStartFrame:decision.lead.sourceFrames,
          repeatFrames:Math.round(plan.durationMs*44.1)-decision.lead.sourceFrames,vocalEntryFrame:Math.round(segment.mashupStartMs*44.1),vocalDurationRatio:plan.vocalsStretchRatio});
        if(context)plan.warnings.push(repeatedBackingContextWarning(context));
      };
      let physicalRateDecision:OrdinaryDeepPhysicalRateDecision|undefined;
      if(fullLength&&plannedVocalAudio&&plannedBedAudio?.ok&&!donorStemsForPlan.size&&
        Object.values(stemDecisions).every(decision=>decision==="retain")&&resolvedBedSource.allStems.length===6){
        const legacy=planMashup(fullLength.vocals,fullLength.bed,{strategy:"full-length",jointTempo:false,allowMeasuredVocalRateCenter});
        if(legacy.ok){
          try{physicalRateDecision=await ordinaryDeepPhysicalRate({userId:user.id,projectId,tempDir,
            voice:fullLength.vocals,bed:fullLength.bed,voiceBank:resolvedVocalSource,bedBank:resolvedBedSource,
            vocalAudio:plannedVocalAudio,bedAudio:plannedBedAudio.pcm,legacyRatio:legacy.plan.vocalsStretchRatio});}catch{/* no alternate frequency from unavailable exact evidence */}
        }
      }
      if (action === "compare") {
        const bedInfo = await inspectBed(projectId, bedId);
        const candidates = compareMashupAlignmentCandidates(vocals, bed, { jointTempo: true, fullLength, allowMeasuredVocalRateCenter,ordinaryDeepPhysicalRate:physicalRateDecision })
          .map((candidate) => ({
            ...candidate,
            drumRecommendation,
            bassRecommendation,
          }));
        if (fullLength) for (const candidate of candidates) if (candidate.id === "full-length" && candidate.plan) {
          applyVocalHarmony(candidate.plan); applyDeliveryFit(candidate.plan,fullLength.bed,fullLength.vocals);
          candidate.drumRecommendation=fittedDrumRecommendation(candidate.plan,fullLength.vocals,fullLength.bed);
        }
        for(const candidate of candidates)if(candidate.plan){appendStructuralEntryWarning(candidate.plan,candidate.id==="full-length"&&fullLength?fullLength.bed:bed);appendRepeatContextWarning(candidate.plan);}
        return Response.json({
          candidates,
          composition: compositionForPlan,
          bed: bedInfo,
          evidence: {
            vocals: vocals.evidence ? summarizeEvidencePacket(vocals.evidence) : null,
            bed: bed.evidence ? summarizeEvidencePacket(bed.evidence) : null,
          },
        }, { status: 200 });
      }
      // Each retained and donor stem now persists its own bounded timing map.
      const planned = planMashup(vocals, bed, {
        strategy: alignmentStrategy,
        // Full Length is led by the chosen backing timeline; avoid retiming
        // that source to a compromise tempo whenever a donor is selected.
        jointTempo: alignmentStrategy !== "full-length",
        allowMeasuredVocalRateCenter,
        ordinaryDeepPhysicalRate:physicalRateDecision,
      });
      if (!planned.ok) {
        return Response.json({ error: planned.reason }, { status: 422 });
      }
      applyVocalHarmony(planned.plan);
      applyDeliveryFit(planned.plan,bed,vocals);
      if (alignmentStrategy === "full-length") {
        if (donorStemsForPlan.size) {
          planned.plan.donorRoleEntries = fitFullLengthRoleEntries({
            baseEntryMs: planned.plan.segments[0]?.mashupStartMs ?? 0,
            donorSourceOffsetMs: planned.plan.segments[0]?.vocalsFromMs ?? 0,
            durationMs: planned.plan.durationMs,
            donorRatio: planned.plan.vocalsStretchRatio,
            donorTempoMap:planned.plan.segments[0]?.localTempoMap,
            backingLoopMs:planned.plan.backingLoopMs,
            lead: originalBedGrooves, donor: vocals.stemGrooves ?? [],
            // All selected donor backing roles here came from one exact source
            // and separation job. Never split their native pocket with
            // independently chosen automatic micro-offsets.
            coherentDonorBacking: [...donorStemsForPlan.keys()].map(name=>name.slice("donor_".length)),
            selectedRoles: Object.fromEntries([...donorStemsForPlan].map(([name, pcm]) => [
              name.slice("donor_".length), Math.round(pcm.length / 2 / RENDER_SAMPLE_RATE * 1000),
            ])),
          });
        }
        const bassPcm = donorStemsForPlan.get("donor_bass");
        if (bassPcm) {
          const bassAsset = donorStemAssetsForPlan.get("donor_bass");
          const chordEvidence = originalBed.evidence?.features.harmony;
          const chordStem = chordEvidence?.status === "measured"
            ? plannedBedAudio?.analysisStemPcms.find(stem =>
              stem.stemAssetId === chordEvidence.provenance.stemAssetId
              && stem.stemChecksumSha256 === chordEvidence.provenance.stemChecksumSha256)
            : undefined;
          const pitchEvidence = donorGrooveEvidence.bassPitchProvenance;
          const chords = chordStem && chordEvidence?.status === "measured"
            && chordEvidence.provenance.subject === "separated-stem"
            && chordEvidence.provenance.sourceChecksumSha256 === originalBed.sourceChecksumSha256
            && !compositionForPlan?.layeredStemTypes.some(role => ["other","guitar","piano"].includes(role))
            ? bedChordsFromHarmonyEvents(chordEvidence.value) : [];
          const notes = bassAsset && pitchEvidence?.sourceChecksumSha256 === vocals.sourceChecksumSha256
            && pitchEvidence?.stemAssetId === bassAsset.id
            && pitchEvidence?.stemChecksumSha256 === bassAsset.checksumSha256
            ? donorGrooveEvidence.bassPitchNotes : [];
          planned.plan.donorBassFit = fitFullLengthBass({
            notes, chords, durationMs: planned.plan.durationMs,
            salience: chords.length && plannedBedAudio
              ? retainedPitchClassWindows(plannedBedAudio.analysisStemPcms,
                trustedAnalysisBeatGrid(bed.beatGridMs,bed.bpmConfidence,bed.beatConfidence))
              : [],
            backingLoopMs: planned.plan.backingLoopMs,
            passes: planDonorLayerPasses(planned.plan, Math.round(bassPcm.length / 2 / RENDER_SAMPLE_RATE * 1000), "bass"),
          });
          (planned.plan.donorBassFit.status === "measured" ? planned.plan.rationale : planned.plan.warnings)
            .push(planned.plan.donorBassFit.reason);
        }
        const instrumentRoles = ["other","guitar","piano"].filter(role=>donorStemsForPlan.has("donor_"+role));
        if (instrumentRoles.length) {
          planned.plan.donorInstrumentFits = {};
          for (const role of instrumentRoles) {
            const pcm = donorStemsForPlan.get("donor_"+role)!;
            const asset = donorStemAssetsForPlan.get("donor_"+role);
            const vocalAsset = resolvedVocalSource.allStems.find(stem=>stem.stemType==="vocals");
            const retainedBass = plannedBedAudio?.analysisStemPcms.find(stem=>stem.stemType==="bass");
            const bassProvenance = grooveEvidence.bassPitchProvenance;
            // Multiple pitched donors or layered bass require a joint harmonic
            // decision; don't independently retune pieces of one performance.
            const eligible = instrumentRoles.length===1 && stemDecisions.bass==="retain"
              && asset && vocalAsset && plannedVocalAudio && retainedBass
              && bassProvenance?.sourceChecksumSha256===originalBed.sourceChecksumSha256
              && bassProvenance?.stemAssetId===retainedBass.stemAssetId
              && bassProvenance?.stemChecksumSha256===retainedBass.stemChecksumSha256;
            if (!eligible || !asset || !vocalAsset || !plannedVocalAudio) {
              planned.plan.donorInstrumentFits[role] = {status:"unavailable",pitchSemitones:0,scores:[],
                reason:"Joint donor harmony or independently verified retained bass is unavailable. Preserve the selected instrument's pitch."};
              continue;
            }
            const source = retainedPitchClassWindows([{stemType:role,pcm,stemAssetId:asset.id,stemChecksumSha256:asset.checksumSha256!}],
              donorGrid,[role]);
            const vocal = retainedPitchClassWindows([{stemType:"vocals",pcm:plannedVocalAudio,stemAssetId:vocalAsset.id,stemChecksumSha256:vocalAsset.checksumSha256!}],
              donorGrid,["vocals"]);
            const durationMs=Math.round(pcm.length/2/RENDER_SAMPLE_RATE*1000);
            const vocalPasses=planned.plan.segments.flatMap(segment=>{
              const durationMs=segment.mashupEndMs-segment.mashupStartMs;
              const map=donorClipTempoMap(segment.vocalsToMs-segment.vocalsFromMs,durationMs,planned.plan.vocalsStretchRatio,segment.localTempoMap);
              return map?[{timelineStartMs:segment.mashupStartMs,sourceOffsetMs:segment.vocalsFromMs,durationMs,map}]:[];
            });
            planned.plan.donorInstrumentFits[role]=fitFullLengthInstrument({
              source, vocal, retainedBass:grooveEvidence.bassPitchNotes,
              retainedHarmony:retainedPitchClassWindows(plannedBedAudio?.analysisStemPcms??[],
                trustedAnalysisBeatGrid(bed.beatGridMs,bed.bpmConfidence,bed.beatConfidence)),
              instrumentPasses:planDonorLayerPasses(planned.plan,durationMs,role),
              vocalPasses,vocalPitchSemitones:planned.plan.vocalsPitchSemitones,
              durationMs:planned.plan.durationMs,backingLoopMs:planned.plan.backingLoopMs,
            });
            const jointVocalPitch = planned.plan.donorInstrumentFits[role].jointVocalPitchSemitones;
            if (jointVocalPitch !== undefined) planned.plan.vocalsPitchSemitones = jointVocalPitch;
          }
          for(const fit of Object.values(planned.plan.donorInstrumentFits))
            (fit.status==="measured"?planned.plan.rationale:planned.plan.warnings).push(fit.reason);
        }
        for (const [name, pcm] of donorStemsForPlan) {
          const durationMs = Math.round(pcm.length / 2 / RENDER_SAMPLE_RATE * 1000);
          const passes = planDonorLayerPasses(planned.plan, durationMs, name.slice("donor_".length));
          if (passes.length > 1) {
            planned.plan.warnings.push(
              `Selected ${name.slice("donor_".length)} repeats from its own source start at ${passes.slice(1).map((pass) => (pass.timelineStartMs / 1000).toFixed(3)).join(", ")} s; these joins are not verified musical downbeats.`,
            );
          }
        }
      }
      if(alignmentStrategy==="full-length")drumRecommendation=fittedDrumRecommendation(planned.plan,vocals,bed);
      appendStructuralEntryWarning(planned.plan,bed);appendRepeatContextWarning(planned.plan);
      if (action === "plan") {
        const bedInfo = await inspectBed(projectId, bedId);
        return Response.json({
          plan: planned.plan,
          drumRecommendation,
          bassRecommendation,
          composition: compositionForPlan,
          plannedAgainst: plannedAgainstComposition ? { kind: "composition", ...plannedAgainstComposition } : { kind: "original-bed" },
          bed: bedInfo,
          evidence: {
            vocals: vocals.evidence ? summarizeEvidencePacket(vocals.evidence) : null,
            bed: bed.evidence ? summarizeEvidencePacket(bed.evidence) : null,
          },
        }, { status: 200 });
      }

      if (action === "save") {
        const vocalsStem = resolvedVocalSource.allStems.find((stem) => stem.stemType === "vocals") ?? null;
        const bedSource = resolvedBedSource;
        const bedStems = bedSource.stems;

        if (!vocalsStem || bedStems.length === 0) {
          return Response.json(
            { error: "Both a completed separated vocal stem and an instrumental bed are required to save an editable Studio remix." },
            { status: 422 },
          );
        }
        const verifiedVocalsPcm = plannedVocalAudio ?? await stemPcm(vocalsStem.storageKey, vocalsStem.checksumSha256).catch(() => null);
        if (!verifiedVocalsPcm) {
          return Response.json(
            { error: "The authoritative donor vocal stem is corrupt, checksum-stale, or not 44.1 kHz stereo. Re-run separation before saving this remix." },
            { status: 422 },
          );
        }

        // Persist the exact composition and donor assets that produced the plan
        // and render. Re-querying by stem type can choose different bytes when a
        // separation run contains duplicate outputs for the same role.
        const composition = compositionForPlan;
        if (!composition) {
          return Response.json(
            { error: "No verified stem composition was available for this plan.", code: "stem-composition-unavailable" },
            { status: 422 },
          );
        }
        const verifiedBed = plannedBedAudio ?? await loadInstrumentalBed(
          projectId,
          bedId,
          resolvedBedSource,
          composition.replacedBedStemTypes,
        ).catch(() => null);
        if (!verifiedBed?.ok) {
          return Response.json(
            { error: "The retained bed stems could not be checksum-verified and decoded, so the editable remix was not saved." },
            { status: 422 },
          );
        }
        /** Non-fatal truths about the saved composition, raised to the client. */
        const compositionWarnings: string[] = [];
        if (composition.stemLayerMode !== "none") compositionWarnings.push(composition.note);

        // Exactly the bed stems the render used: the replaced roles are
        // omitted, so the reopened session cannot contain the removed drums.
        const sessionBedStems = resolvedBedSource.stems.filter((stem) =>
          stem.stemType !== "vocals"
          && INSTRUMENTAL_BED_STEM_TYPES.includes(stem.stemType as (typeof INSTRUMENTAL_BED_STEM_TYPES)[number])
          && !composition.replacedBedStemTypes.includes(stem.stemType));
        if (planned.plan.bedStretchRatio && sessionBedStems.some((stem) =>
          !stem.checksumSha256 || stem.format?.toLowerCase() !== "wav" || stem.channels !== 2)
          || planned.plan.bedStretchRatio && !bed.sourceChecksumSha256) {
          return Response.json({
            error: "The bed's source and stereo stem checksums are required to save the shared-tempo transform. No untransformed arrangement was saved.",
            code: "bed-tempo-provenance-unavailable",
          }, { status: 422 });
        }

        // The donor's contributed stems become real Studio tracks, so the saved
        // session carries the same verified assets used by this plan/render.
        const donorContributedStems = new Map<string, typeof stemAssets.$inferSelect>();
        if (composition.layeredStemTypes.length > 0) {
          for (const type of composition.layeredStemTypes) {
            const row = donorStemAssetsForPlan.get(`donor_${type}`);
            const pcm = row
              ? await stemPcm(row.storageKey, row.checksumSha256).catch(() => null)
              : null;
            if (row && pcm) donorContributedStems.set(type, row);
          }
          const stillMissing = composition.layeredStemTypes.filter((type) => !donorContributedStems.has(type));
          if (stillMissing.length > 0) {
            return Response.json(
              {
                error: `The donor's ${stillMissing.join(", ")} stem is no longer available, so the saved session would not reproduce the rendered replacement. Re-run the render or re-separate the donor.`,
                code: "stem-composition-unavailable",
              },
              { status: 409 },
            );
          }
          if (!vocals.sourceChecksumSha256 || [...donorContributedStems.values()].some((stem) =>
            !stem.checksumSha256 || stem.format?.toLowerCase() !== "wav" || stem.channels !== 2)) {
            return Response.json({
              error: "Checksum-bound stereo donor audio is required to save its timing transformation.",
              code: "donor-tempo-provenance-unavailable",
            }, { status: 422 });
          }
        }

        const [vocalsStemRecord] = await db.select().from(stemAssets)
          .where(eq(stemAssets.id, vocalsStem.id)).limit(1);
        if (!vocalsStemRecord) {
          return Response.json({ error: "The completed vocal stem is no longer available." }, { status: 409 });
        }

        // Verify genuine analysis confidence before enabling transform and snap flags
        const vocalTempoTrusted = trustedAnalysisBpm(vocals.bpm, vocals.bpmConfidence) !== null;
        // Full-length planning can legitimately use a strong checksum-current
        // isolated drum phase grid when raw BPM autocorrelation is weak. Save
        // the exact internal planner transformation, not a second confidence
        // decision that silently drops it in Studio. Snap still has its own
        // independent confidence gate.
        const vocalTempoSync = (segment: typeof planned.plan.segments[number]) =>
          vocalTempoTrusted || (alignmentStrategy === "full-length" &&
            (Boolean(segment.localTempoMap) || Math.abs(planned.plan.vocalsStretchRatio - 1) > 1e-9));
        const vocalKeyTrusted = trustedAnalysisKey(vocals.musicalKey, vocals.keyConfidence) !== null;
        const bedKeyTrusted = trustedAnalysisKey(bed.musicalKey, bed.keyConfidence) !== null;
        // Persist the planner's decision, not a second key decision in Studio.
        // In particular, relative major/minor intentionally keeps pitch at 0;
        // recomputing raw tonic distance during export would incorrectly shift
        // that vocal even though the mashup plan said not to.
        const vocalKeySyncEnabled = vocalKeyTrusted && bedKeyTrusted
          && planned.plan.vocalsPitchSemitones !== 0;
        const vocalGridTrusted = trustedAnalysisBeatGrid(vocals.beatGridMs, vocals.bpmConfidence, vocals.beatConfidence) !== null;
        const bedGridTrusted = trustedAnalysisBeatGrid(bed.beatGridMs, bed.bpmConfidence, bed.beatConfidence) !== null;
        const sessionSnapEnabled = vocalGridTrusted && bedGridTrusted;
        const vocalClipMapKey = (timelineStartMs: number, sourceOffsetMs: number, durationMs: number) =>
          `${vocalsStem.id}:${timelineStartMs}:${sourceOffsetMs}:${durationMs}`;
        const vocalTempoMaps = new Map<string, NonNullable<ReturnType<typeof donorClipTempoMap>>>();
        if (planned.plan.segments.some(vocalTempoSync)) {
          if (!vocals.sourceChecksumSha256 || !vocalsStem.checksumSha256) {
            return Response.json({
              error: "The donor vocal's source and stem checksums are required to preserve its rendered timing in Studio.",
              code: "donor-tempo-provenance-unavailable",
            }, { status: 422 });
          }
          for (const segment of planned.plan.segments) {
            if (!vocalTempoSync(segment)) continue;
            const durationMs = segment.mashupEndMs - segment.mashupStartMs;
            const vocalSourceMs = plannedVocalAudio ? vocals.durationMs : vocalsStem.durationSeconds * 1_000;
            const availableSourceMs = Math.max(0, vocalSourceMs - segment.vocalsFromMs);
            const sourceSpan=segment.vocalsToMs-segment.vocalsFromMs;
            // The final decoded PCM frame can fall between integer UI milliseconds.
            // Bind a complete uniform render to those exact samples, not the rounded
            // catalogue duration; the preview's source slice already used this end.
            const exactAvailableMs=(verifiedVocalsPcm.length/2-Math.round(segment.vocalsFromMs*44.1))/44.1;
            const completeUniform=!segment.localTempoMap && exactAvailableMs>0
              && Math.abs(exactAvailableMs-sourceSpan)<=1;
            const exactFull=alignmentStrategy==="full-length"&&!planned.plan.bedStretchRatio
              ?completeInstantVocalTempoMap(completeUniform?exactAvailableMs:availableSourceMs,
                completeUniform?exactAvailableMs:sourceSpan,durationMs,planned.plan.vocalsStretchRatio,segment.localTempoMap)
              :null;
            const map = exactFull??donorClipTempoMap(availableSourceMs,durationMs,planned.plan.vocalsStretchRatio,segment.localTempoMap);
            if (!map) {
              return Response.json({
                error: "A donor vocal segment could not be mapped to the exact source audio used by the render.",
                code: "donor-tempo-map-unavailable",
              }, { status: 422 });
            }
            vocalTempoMaps.set(vocalClipMapKey(segment.mashupStartMs, segment.vocalsFromMs, durationMs), map);
          }
        }

        // Only full-length, unwarped retained beds use this contract for now.
        // The original preview remains authoritative; don't approximate ducking
        // from source-file silence or change the timing/pitch plan to balance it.
        const instantMixKey=alignmentStrategy === "full-length" && !planned.plan.bedStretchRatio
          && planned.plan.durationMs <= MAX_RENDER_SECONDS * 1000
          ? instantMixRecipeKey({ownerId:user.id,projectId,vocalsSourceId:vocalsId,bedSourceId:bedId,
            plan:planned.plan,sampleRate:RENDER_SAMPLE_RATE,layeredRoles:composition.layeredStemTypes,
            vocals:verifiedVocalsPcm,bed:verifiedBed.pcm,retainedParts:verifiedBed.analysisStemPcms,donors:donorStemsForPlan}) : null;
        const previewFingerprint=ordinaryPreviewFingerprint(instantMixKey,[
          vocalsStem,...sessionBedStems,...donorContributedStems.values(),
        ]);
        if(body.expectedOrdinaryPreviewFingerprint!==undefined&&body.expectedOrdinaryPreviewFingerprint!==previewFingerprint)
          return Response.json({code:"ordinary-preview-changed",
            error:"The exact auditioned arrangement is no longer available. Render Full Length again before saving."},{status:409});
        let instantMix:InstantMixRecipe|null=instantMixKey?instantMixRecipes.get(instantMixKey)??null:null;
        const instantMixCacheHit=instantMix!==null;
        if(instantMixKey&&!instantMix){
          const previewBed = renderBedWithDelivery(verifiedBed, planned.plan.deliverySpace, bedId,
            resolvedBedSource.info.separationJobId ?? "verified-bed");
          const rendered = renderMashupWithBus(planned.plan, {
            vocals:verifiedVocalsPcm,bed:previewBed.pcm,sampleRate:RENDER_SAMPLE_RATE,
            stems:donorStemsForPlan,layerStemTypes:composition.layeredStemTypes,
          });
          instantMix={recipe:rendered.gainRecipe,bedGain:previewBed.appliedGain,
            masterGain:10 ** (rendered.mix.staticGainDb / 20),limiterApplied:rendered.mix.limiter.applied};
          instantMixRecipes.set(instantMixKey,instantMix);
        }

        const result = await db.transaction(async (tx) => {
          const [remix] = await tx.insert(remixSessions).values({
            projectId,
            ownerId: user.id,
            name: `Mashup: ${vocals.role} Ã— ${bed.role}`,
            masterVolume: instantMix?.masterGain ?? 1,
            loopStartMs: 0,
            loopEndMs: null,
            tempoBpm: planned.plan.masterBpm,
            timeSignatureNumerator: 4,
            timeSignatureDenominator: 4,
            gridDivision: "beat",
            snapEnabled: sessionSnapEnabled,
            targetKey: bed.musicalKey,
          }).returning();

          const tracksToInsert: Array<{
            remixSessionId: string;
            stemAssetId: string;
            name: string;
            sortOrder: number;
            volume: number;
            pan: number;
          }> = [];

          if (vocalsStem) {
            tracksToInsert.push({
              remixSessionId: remix.id,
              stemAssetId: vocalsStem.id,
              name: "Lead Vocals (Donor)",
              sortOrder: 0,
              volume: 1,
              pan: 0,
            });
          }

          let sortOrder = 1;
          for (const bStem of sessionBedStems) {
            tracksToInsert.push({
              remixSessionId: remix.id,
              stemAssetId: bStem.id,
              name: `${bStem.stemType[0].toUpperCase()}${bStem.stemType.slice(1)} (Bed)`,
              sortOrder: sortOrder++,
              volume: instantMix ? 1 : 0.8,
              pan: 0,
            });
          }
          // Donor-contributed stems are part of the arrangement, not an
          // optional extra: without them the reopened session is a different
          // (and drumless) mashup.
          for (const [type, stem] of donorContributedStems) {
            tracksToInsert.push({
              remixSessionId: remix.id,
              stemAssetId: stem.id,
              name: `${type[0].toUpperCase()}${type.slice(1)} (Donor ${composition.stemDecisions[type] === "replace" ? "replacement" : "layer"})`,
              sortOrder: sortOrder++,
              volume: instantMix ? 1 : 0.8,
              pan: 0,
            });
          }

          const insertedTracks = tracksToInsert.length ? await tx.insert(remixTracks).values(tracksToInsert).returning() : [];
          const trackByStemId = new Map(insertedTracks.map((t) => [t.stemAssetId, t]));

          const clipsToInsert: Array<{
            remixTrackId: string;
            stemAssetId: string;
            timelineStartMs: number;
            durationMs: number;
            sourceOffsetMs: number;
            gain: number;
            fadeInMs: number;
            fadeOutMs: number;
            tempoSyncEnabled: boolean;
            keySyncEnabled: boolean;
            pitchShiftSemitones?: number | null;
            beatSnapEnabled: boolean;
          }> = [];

          // Vocal clips from planned segments
          if (vocalsStem && trackByStemId.has(vocalsStem.id)) {
            const vocalTrackId = trackByStemId.get(vocalsStem.id)!.id;
            for (const seg of planned.plan.segments) {
              const durationMs = seg.mashupEndMs - seg.mashupStartMs;
              if (vocalTempoSync(seg)
                && !vocalTempoMaps.has(vocalClipMapKey(seg.mashupStartMs, seg.vocalsFromMs, durationMs))) {
                throw new Error("A tempo-synced vocal clip has no exact source timing map.");
              }
              clipsToInsert.push({
                remixTrackId: vocalTrackId,
                stemAssetId: vocalsStem.id,
                timelineStartMs: seg.mashupStartMs,
                durationMs,
                sourceOffsetMs: seg.vocalsFromMs,
                gain: instantMix?.recipe.vocalGain ?? 0.85,
                fadeInMs: seg.fadeInMs??seg.crossfadeMs,
                fadeOutMs: seg.fadeOutMs??seg.crossfadeMs,
                tempoSyncEnabled: vocalTempoSync(seg),
                keySyncEnabled: vocalKeySyncEnabled,
                // Full-length donor pitch is measured on the placed audio;
                // an explicit shift (including zero) must survive Studio.
                pitchShiftSemitones: alignmentStrategy === "full-length" ? planned.plan.vocalsPitchSemitones : null,
                beatSnapEnabled: vocalGridTrusted,
              });
            }
          }

          const bedSourceMs = (stem: typeof stemAssets.$inferSelect): number => {
            const samples = plannedBedAudio?.analysisStemPcms.find((part) => part.stemAssetId === stem.id)?.pcm;
            if (samples) return Math.round(samples.length / 2 / RENDER_SAMPLE_RATE * 1000);
            if (plannedBedAudio && sessionBedStems.length === 1) return bed.durationMs;
            return stem.durationSeconds * 1000;
          };

          // Keep the backing passes identical in preview and the saved clip plan.
          for (const bStem of sessionBedStems) {
            if (trackByStemId.has(bStem.id)) {
              const bedRatio = planned.plan.bedStretchRatio ?? 1;
              const availableMs = Math.floor(bedSourceMs(bStem) * bedRatio);
              const loopMs = planned.plan.backingLoopMs;
              const stride = loopMs ?? planned.plan.durationMs;
              for (let start = 0; stride > 0 && start < planned.plan.durationMs; start += stride) {
                const durationMs = Math.min(availableMs, stride, planned.plan.durationMs - start);
                if (durationMs <= 0) break;
                clipsToInsert.push({
                  remixTrackId: trackByStemId.get(bStem.id)!.id,
                  stemAssetId: bStem.id,
                  timelineStartMs: start,
                  durationMs,
                  sourceOffsetMs: 0,
                  gain: instantMix?.bedGain ?? 0.8,
                  fadeInMs: loopMs ? (start > 0 ? Math.min(20, Math.floor(durationMs / 2)) : 0) : instantMix ? 0 : 50,
                  fadeOutMs: loopMs ? (start + stride < planned.plan.durationMs ? Math.min(20, Math.floor(durationMs / 2)) : 0) : instantMix ? 0 : 150,
                  tempoSyncEnabled: Boolean(planned.plan.bedStretchRatio),
                  keySyncEnabled: false,
                  beatSnapEnabled: bedGridTrusted,
                });
              }
            }
          }

          // Donor replacement/layer clips mirror what the renderer does with
          // them: the stem is trimmed by the phrase's own source offset, placed
          // at the vocal entry, and warped to the session tempo. Keeping all
          // three in the persisted clip is what makes reopen and export
          // reproduce the render rather than play the donor at its native rate.
          const donorMaps = new Map<string, NonNullable<ReturnType<typeof donorClipTempoMap>>>();
          const donorMapKey = (stemId: string, at: number, offset: number, duration: number) =>
            `${stemId}:${at}:${offset}:${duration}`;
          for (const [type, stem] of donorContributedStems) {
            const track = trackByStemId.get(stem.id);
            if (!track) continue;
            const full = planned.plan.alignmentStrategy === "full-length";
            const sourcePcm = donorStemsForPlan.get(`donor_${type}`);
            const sourceDurationMs = full && sourcePcm
              ? Math.round(sourcePcm.length / 2 / RENDER_SAMPLE_RATE * 1000)
              : stem.durationSeconds * 1000;
            const passes = planDonorLayerPasses(planned.plan, sourceDurationMs, type);
            if (!passes.length || !stem.checksumSha256 || !vocals.sourceChecksumSha256) {
              throw new Error("Cannot save a donor without checksum-bound source timing.");
            }
            for (const pass of passes) {
              donorMaps.set(donorMapKey(stem.id, pass.timelineStartMs, pass.sourceOffsetMs, pass.durationMs), pass.map);
              clipsToInsert.push({
                remixTrackId: track.id,
                stemAssetId: stem.id,
                timelineStartMs: pass.timelineStartMs,
                durationMs: pass.durationMs,
                sourceOffsetMs: pass.sourceOffsetMs,
                gain: instantMix?.recipe.donorLayerGain ?? 0.8,
                fadeInMs: full ? pass.fadeInMs : 50,
                fadeOutMs: full ? pass.fadeOutMs : 150,
                tempoSyncEnabled: true,
                keySyncEnabled: false,
                pitchShiftSemitones: full && type === "bass" ? planned.plan.donorBassFit?.pitchSemitones ?? 0
                  : full && ["other","guitar","piano"].includes(type) ? planned.plan.donorInstrumentFits?.[type]?.pitchSemitones ?? 0 : null,
                beatSnapEnabled: false,
              });
            }
          }

          const insertedClips = clipsToInsert.length ? await tx.insert(remixClips).values(clipsToInsert).returning() : [];
          const clipTimingMaps = insertedClips.flatMap((clip) => {
            if (clip.stemAssetId === vocalsStem.id) {
              const vocalMap = vocalTempoMaps.get(vocalClipMapKey(
                clip.timelineStartMs,
                clip.sourceOffsetMs,
                clip.durationMs,
              ));
              if (!vocalMap || !vocals.sourceChecksumSha256 || !vocalsStem.checksumSha256) {
                if (clip.tempoSyncEnabled) throw new Error("Could not persist the donor vocal timing transformation.");
                return [];
              }
              const persistedVocalMap = createPersistedClipTempoMap({
                clipId: clip.id,
                remixTrackId: clip.remixTrackId,
                stemAssetId: vocalsStem.id,
                sourceAssetId: vocalsStem.sourceAssetId,
                sourceChecksumSha256: vocals.sourceChecksumSha256,
                stemChecksumSha256: vocalsStem.checksumSha256,
                sourceOffsetMs: clip.sourceOffsetMs,
                timelineStartMs: clip.timelineStartMs,
                durationMs: clip.durationMs,
                sessionTempoBpm: planned.plan.masterBpm,
                baseStretchRatio: planned.plan.vocalsStretchRatio,
                map: vocalMap,
              });
              if (!persistedVocalMap) throw new Error("Could not persist the donor vocal timing transformation.");
              return [persistedVocalMap];
            }
            const donorMap = donorMaps.get(donorMapKey(clip.stemAssetId, clip.timelineStartMs, clip.sourceOffsetMs, clip.durationMs));
            if (donorMap) {
              const stem = [...donorContributedStems.values()].find((item) => item.id === clip.stemAssetId)!;
              const map = createPersistedClipTempoMap({
                clipId: clip.id, remixTrackId: clip.remixTrackId,
                stemAssetId: stem.id, sourceAssetId: stem.sourceAssetId,
                sourceChecksumSha256: vocals.sourceChecksumSha256!,
                stemChecksumSha256: stem.checksumSha256!,
                sourceOffsetMs: clip.sourceOffsetMs, timelineStartMs: clip.timelineStartMs,
                durationMs: clip.durationMs, sessionTempoBpm: planned.plan.masterBpm,
                baseStretchRatio: planned.plan.vocalsStretchRatio,
                map: donorMap,
              });
              if (!map) throw new Error("Could not persist the donor tempo transformation.");
              return [map];
            }
            if (planned.plan.bedStretchRatio && sessionBedStems.some((stem) => stem.id === clip.stemAssetId)) {
              const stem = sessionBedStems.find((item) => item.id === clip.stemAssetId)!;
              const sourceMs = planned.plan.backingLoopMs
                ? Math.min(bedSourceMs(stem), clip.durationMs / planned.plan.bedStretchRatio)
                : bedSourceMs(stem);
              const ratio = clip.durationMs / sourceMs;
              const map = createPersistedClipTempoMap({
                clipId: clip.id,
                remixTrackId: clip.remixTrackId,
                stemAssetId: clip.stemAssetId,
                sourceAssetId: stem.sourceAssetId,
                sourceChecksumSha256: bed.sourceChecksumSha256!,
                stemChecksumSha256: stem.checksumSha256!,
                sourceOffsetMs: clip.sourceOffsetMs,
                timelineStartMs: clip.timelineStartMs,
                durationMs: clip.durationMs,
                sessionTempoBpm: planned.plan.masterBpm,
                baseStretchRatio: ratio,
                map: {
                  points: [
                    { sourceMs: 0, outputMs: 0 },
                    { sourceMs: sourceMs / 2, outputMs: clip.durationMs / 2 },
                    { sourceMs, outputMs: clip.durationMs },
                  ],
                  baselineFit: { matchedBeats: 0, comparedBeats: 1, meanErrorMs: 0 },
                  correctedFit: { matchedBeats: 0, comparedBeats: 1, meanErrorMs: 0 },
                  maximumRateDeviationPercent: 0,
                  entryShiftMs: 0,
                },
              });
              if (!map) throw new Error("Could not persist the verified bed tempo transformation.");
              return [map];
            }
            if (clip.remixTrackId !== trackByStemId.get(vocalsStem.id)?.id
              || !vocalsStemRecord
              || vocalsStemRecord.projectId !== projectId
              || vocalsStemRecord.sourceAssetId !== vocalsId
              || vocalsStemRecord.format?.toLowerCase() !== "wav"
              || vocalsStemRecord.channels !== 2
              || !vocals.sourceChecksumSha256
              || !vocalsStemRecord.checksumSha256) return [];
            const segment = planned.plan.segments.find((candidate) =>
              candidate.localTempoMap
              && candidate.vocalsFromMs === clip.sourceOffsetMs
              && candidate.mashupStartMs === clip.timelineStartMs
              && candidate.mashupEndMs - candidate.mashupStartMs === clip.durationMs);
            if (!segment?.localTempoMap) return [];
            const map = createPersistedClipTempoMap({
              clipId: clip.id,
              remixTrackId: clip.remixTrackId,
              stemAssetId: clip.stemAssetId,
              sourceAssetId: vocalsStemRecord.sourceAssetId,
              sourceChecksumSha256: vocals.sourceChecksumSha256,
              stemChecksumSha256: vocalsStemRecord.checksumSha256,
              sourceOffsetMs: clip.sourceOffsetMs,
              timelineStartMs: clip.timelineStartMs,
              durationMs: clip.durationMs,
              sessionTempoBpm: planned.plan.masterBpm,
              baseStretchRatio: planned.plan.vocalsStretchRatio,
              map: segment.localTempoMap,
            });
            return map ? [map] : [];
          });

          const relativePoints = planned.plan.deliverySpace?.points;
          const deliveryRoles = new Set<string>(planned.plan.deliverySpace?.roles ?? ["other"]);
          const deliveryAutomation = relativePoints?.length ? sessionBedStems.flatMap(stem=>{
            const track = trackByStemId.get(stem.id);
            return track && deliveryRoles.has(stem.stemType) ? [{
              remixTrackId:track.id,parameter:"volume" as const,
              points:relativePoints.map(point=>({timelineMs:point.timelineMs,value:point.value*track.volume})),
            }] : [];
          }) : [];
          if (deliveryAutomation.length) await tx.insert(remixAutomationPoints).values(deliveryAutomation.flatMap(lane=>lane.points.map(point=>({
            remixSessionId:remix.id,remixTrackId:lane.remixTrackId,parameter:lane.parameter,timelineMs:point.timelineMs,value:point.value,
          }))));
          const snapshot = {
            name: remix.name,
            masterVolume: remix.masterVolume,
            loopStartMs: remix.loopStartMs,
            loopEndMs: remix.loopEndMs,
            tempoBpm: remix.tempoBpm,
            timeSignatureNumerator: remix.timeSignatureNumerator,
            timeSignatureDenominator: remix.timeSignatureDenominator,
            gridDivision: remix.gridDivision,
            snapEnabled: remix.snapEnabled,
            targetKey: remix.targetKey,
            mashupPlan: {
              engine: planned.plan.engine,
              alignmentStrategy: planned.plan.alignmentStrategy,
              ...(body.expectedOrdinaryPreviewFingerprint!==undefined?{ordinaryPreviewFingerprint:previewFingerprint}:{}),

              /**
               * The composition that was actually saved, recorded next to the
               * plan so a reopened session can be checked against the render
               * it came from instead of assuming the request took effect.
               */
              stemComposition: {
                stemLayerMode: composition.stemLayerMode,
                stemDecisions: composition.stemDecisions,
                layeredStemTypes: composition.layeredStemTypes,
                replacedBedStemTypes: composition.replacedBedStemTypes,
                bedStemTypes: composition.bedStemTypes,
                bedSeparable: composition.bedSeparable,
                note: composition.note,
              },
              planningEvidenceScope: plannedAgainstComposition?.signalScope ?? "original-bed-source-clock",
              drumRecommendation,
              bassRecommendation,
              masterBpm: planned.plan.masterBpm,
              bedStretchRatio: planned.plan.bedStretchRatio ?? 1,
              bedTempoStemIds: planned.plan.bedStretchRatio ? sessionBedStems.map((stem) => stem.id) : [],
              donorTempoStemIds: [
                ...(planned.plan.segments.some(vocalTempoSync) ? [vocalsStem.id] : []),
                ...[...donorContributedStems.values()].map((stem) => stem.id),
              ],
              vocalsStretchRatio: planned.plan.vocalsStretchRatio,
              vocalsPitchSemitones: planned.plan.vocalsPitchSemitones,
              ...(planned.plan.vocalHarmonyFit?{vocalHarmonyFit:planned.plan.vocalHarmonyFit}:{}),
              donorBassFit: planned.plan.donorBassFit ?? null,
              donorInstrumentFits: planned.plan.donorInstrumentFits ?? null,
              donorRoleEntries: planned.plan.donorRoleEntries ?? null,
              deliverySpace: planned.plan.deliverySpace ?? null,
              ...(instantMix?.recipe.duckCurve ? { instantMixContract: makeInstantMixContract(
                instantMix.recipe.duckCurve, RENDER_SAMPLE_RATE,
                Math.round(planned.plan.durationMs / 1000 * RENDER_SAMPLE_RATE),
                instantMix.recipe.duckDepth,
                insertedTracks.filter(t=>t.stemAssetId!==vocalsStem.id).map(t=>t.id),
              ), instantMixLimiterApplied: instantMix.limiterApplied } : {}),
              deliveryPause: planned.plan.deliveryPause ?? null,
              keyRelationship: planned.plan.keyRelationship,
              durationMs: planned.plan.durationMs,
              segments: planned.plan.segments,
              clipTimingMaps,
              passageSearch: planned.plan.passageSearch ?? null,
              arrangement: planned.plan.arrangement ?? null,
              crossStemGroove: planned.plan.crossStemGroove ?? null,
              rationale: planned.plan.rationale,
              warnings: planned.plan.warnings,
            },
            tracks: insertedTracks.map((track) => ({
              ...track,
              clips: insertedClips.filter((clip) => clip.remixTrackId === track.id),
            })),
            automation: deliveryAutomation,
          };

          const donorClipsNeedingTempo = insertedClips.filter((clip) =>
          [...donorContributedStems.values()].some((stem) => stem.id === clip.stemAssetId)
          && !clip.tempoSyncEnabled
          && Math.abs(planned.plan.vocalsStretchRatio - 1) > 1e-6);
        if (donorClipsNeedingTempo.length > 0) {
          compositionWarnings.push(
            `The donor stem is warped to the session tempo in the render (${planned.plan.vocalsStretchRatio.toFixed(3)}Ã—), but its own tempo could not be verified, so the saved Studio clips are not tempo-synced. Export would play the donor at its native rate. Run tempo analysis on the donor before saving to keep render and export identical.`,
          );
        }

        const [version] = await tx.insert(remixVersions).values({
            remixSessionId: remix.id,
            createdById: user.id,
            name: "Initial mashup arrangement",
            snapshot: JSON.stringify(snapshot),
          }).returning();

          // Keep planning-signal provenance in the saved snapshot and warnings;
          // a reopened arrangement must not imply cross-source evidence was
          // aligned before its placement was selected.
          const planWarnings = [...planned.plan.warnings];
          return {
            remix,
            version,
            warnings: [...new Set([...compositionWarnings, ...planWarnings])],
          };
        });

        return Response.json(
          {
            ok: true,
            remix: result.remix,
            version: result.version,
            warnings: result.warnings,
            ...(instantMixKey?{instantMixRecipeCache:instantMixCacheHit?"hit":"miss"}:{}),
            ...(body.expectedOrdinaryPreviewFingerprint!==undefined?{ordinaryPreviewFingerprint:previewFingerprint}:{}),

            // Which analysis the persisted plan was built from. A reopened
            // session must reproduce this, not a pre-swap arrangement.
            plannedAgainst: plannedAgainstComposition ? "composition" : "original-bed",
            replacedBedStemTypes: plannedAgainstComposition?.replacedStemTypes ?? [],
            planningEvidenceScope: plannedAgainstComposition?.signalScope ?? "original-bed-source-clock",
          },
          { status: 201 },
        );
      }

      // Render: donor vocal over a clean instrumental bed. The bed is built
      // from the separated non-vocal stems of ONE completed separation run.
      // With no completed separation, fall back to the original file and say
      // so. Existing stems that fail validation fail the render (422).
      if (planned.plan.durationMs / 1000 > MAX_RENDER_SECONDS) {
        return Response.json({ error: `Renders are limited to ${MAX_RENDER_SECONDS / 60} minutes.` }, { status: 413 });
      }
      await mkdir(tempDir, { recursive: true });

      const vocalsStem = resolvedVocalSource.allStems.find((stem) => stem.stemType === "vocals") ?? null;
      const decodedVocals = plannedVocalAudio ?? (vocalsStem !== null
        ? await stemPcm(vocalsStem.storageKey, vocalsStem.checksumSha256)
        : null);
      const warnings: string[] = [];
      let vocalsPcm: Float32Array;
      if (decodedVocals !== null) {
        vocalsPcm = decodedVocals;
      } else {
        const vocalsFile = await sourcePcm(projectId, vocalsId, tempDir);
        if (vocalsFile === null) {
          return Response.json({ error: "The vocal track's audio could not be decoded." }, { status: 500 });
        }
        vocalsPcm = vocalsFile.pcm;
        warnings.push(
          "The donor vocal uses the original file because no separated vocal stem is available; it may contain instrumental bleed.",
        );
      }

      // Donor stems are a deliberate composition choice, never an automatic
      // addition. The default render is: donor vocal over the chosen
      // instrumental bed's own drums, bass and other.
      //
      // Replacement and layering are decided here, once, from verified stems.
      // If either half of a replacement cannot be proven, the request fails
      // instead of rendering something the response would misdescribe.
      // Reuse the composition resolved BEFORE planning. Resolving it twice would
      // reintroduce exactly the bug this milestone removes: the render would be
      // free to use a different composition than the one the plan was built for.
      const composition = {
        ok: true as const,
        composition: compositionForPlan ?? (await (async () => {
          const resolved = await resolveStemComposition({
            projectId,
            vocalsId,
            vocalsSeparationJobId: vocalsStem?.separationJobId,
            bedSource: resolvedBedSource,
            stemDecisions,
          });
          if (!resolved.ok) throw new Error(resolved.error);
          return resolved.composition;
        })()),
        // Carry the real donor stems from the pre-plan resolution. Layering must
        // use the audio the plan was built with, not an empty map.
        donorStems: donorStemsForPlan,
      };
      if (composition.composition.stemLayerMode !== "none") {
        warnings.push(composition.composition.note);
      }
      if (composition.composition.replacedBedStemTypes.length > 0) {
        warnings.push(
          `Bed-side key, activity and section evidence was re-measured on the retained bed source clock after removing ${composition.composition.replacedBedStemTypes.join(", ")}. The composition's tempo and beat grid stay on the verified source clock, because the retained stems are part of that same recording. Donor timing is evaluated on its own source clock and mapped through the selected placement; it was not mixed at sample zero for analysis.`,
        );
      }

      const bedResult = plannedBedAudio ?? await loadInstrumentalBed(
        projectId,
        bedId,
        resolvedBedSource,
        composition.composition.replacedBedStemTypes,
      );
      let bedPcm: Float32Array;
      let bedInfo: BedSourceInfo;
      if (bedResult.ok) {
        bedPcm = bedResult.pcm;
        bedInfo = bedResult.info;
      } else {
        const bedFile = await sourcePcm(projectId, bedId, tempDir);
        if (bedFile === null) {
          return Response.json({ error: "The instrumental's audio could not be decoded." }, { status: 500 });
        }
        bedPcm = bedFile.pcm;
        bedInfo = bedResult.info;
      }

      let previewBedGain=bedResult.ok?bedResult.appliedGain:1;
      if (planned.plan.deliverySpace && bedResult.ok) {
        const adjusted=renderBedWithDelivery(bedResult, planned.plan.deliverySpace, bedId,
          resolvedBedSource.info.separationJobId ?? "verified-bed");
        bedPcm=adjusted.pcm;previewBedGain=adjusted.appliedGain;
      }
      const rendered = renderMashupWithBus(planned.plan, {
        vocals: vocalsPcm,
        bed: bedPcm,
        bedStems: planned.plan.bedStretchRatio && bedResult.ok ? bedResult.components : undefined,
        stems: composition.donorStems.size > 0 ? composition.donorStems : undefined,
        layerStemTypes: composition.composition.layeredStemTypes,
        sampleRate: RENDER_SAMPLE_RATE,
      });
      const mixed = rendered.pcm;
      const mixWarnings = [
        rendered.mix.balance.note,
        `Render measured after limiting: ${rendered.mix.postLimit.lufsIntegrated === null ? "loudness not measurable" : `${rendered.mix.postLimit.lufsIntegrated.toFixed(1)} LUFS`}, sample peak ${rendered.mix.postLimit.samplePeakDb.toFixed(2)} dBFS, ${rendered.mix.postTruePeakMeasured ? `true peak ${rendered.mix.postLimit.truePeakDb.toFixed(2)} dBTP` : "true peak not re-measured on a render this long"}, ${rendered.mix.postLimit.clippedRegions} clipped region(s), static gain ${rendered.mix.staticGainDb.toFixed(2)} dB, limiter ${rendered.mix.limiter.applied ? "active" : "not required"}. These are measurements, not a quality claim.`,
      ];
      warnings.push(...mixWarnings);
      const renderHeaders:Record<string,string> = {
        "x-waveyard-mix-balance-db": rendered.mix.balance.vocalGainDb.toFixed(2),
        "x-waveyard-mix-balance-clamped": String(rendered.mix.balance.correctionClamped),
        "x-waveyard-mix-static-gain-db": rendered.mix.staticGainDb.toFixed(2),
        "x-waveyard-mix-limiter": rendered.mix.limiter.applied ? "active" : "not-required",
        "x-waveyard-mix-true-peak-db": rendered.mix.postTruePeakMeasured
          ? rendered.mix.postLimit.truePeakDb.toFixed(2)
          : "not-measured",
        "x-waveyard-mix-clipped-regions": String(rendered.mix.postLimit.clippedRegions),
        "x-waveyard-layer-stems": composition.composition.layeredStemTypes.join(","),
        "x-waveyard-stem-layer-mode": composition.composition.stemLayerMode,
        "x-waveyard-stem-decisions": JSON.stringify(composition.composition.stemDecisions),
        "x-waveyard-drum-recommendation": JSON.stringify(drumRecommendation),
        "x-waveyard-bass-recommendation": JSON.stringify(bassRecommendation),
        "x-waveyard-replaced-bed-stems": composition.composition.replacedBedStemTypes.join(","),
        "x-waveyard-bed-separable": String(composition.composition.bedSeparable),
        // Provenance of the analysis the arrangement was planned against. A
        // replacement that never reached the planner cannot produce this header.
        "x-waveyard-planned-against": plannedAgainstComposition ? "composition" : "original-bed",
        "x-waveyard-planning-signal-scope": plannedAgainstComposition?.signalScope ?? "original-bed-source-clock",
        ...(plannedAgainstComposition
          ? {
            "x-waveyard-planned-bpm": plannedAgainstComposition.plannedBpm === null
              ? "none"
              : plannedAgainstComposition.plannedBpm.toFixed(2),
            "x-waveyard-planned-beat-grid-points": String(plannedAgainstComposition.plannedBeatGridPoints),
          }
          : {}),
      };
      const wav=encodeWav16(mixed,RENDER_SAMPLE_RATE);
      if(alignmentStrategy==="full-length"&&!planned.plan.bedStretchRatio&&bedResult.ok&&decodedVocals){
        const key=instantMixRecipeKey({ownerId:user.id,projectId,vocalsSourceId:vocalsId,bedSourceId:bedId,
          plan:planned.plan,sampleRate:RENDER_SAMPLE_RATE,layeredRoles:composition.composition.layeredStemTypes,
          vocals:decodedVocals,bed:bedResult.pcm,retainedParts:bedResult.analysisStemPcms,donors:composition.donorStems});
        const previewFingerprint=ordinaryPreviewFingerprint(key,[
          ...(vocalsStem?[vocalsStem]:[]),
          ...resolvedBedSource.stems.filter(stem=>stem.stemType!=="vocals"&&
            INSTRUMENTAL_BED_STEM_TYPES.includes(stem.stemType as (typeof INSTRUMENTAL_BED_STEM_TYPES)[number])&&
            !composition.composition.replacedBedStemTypes.includes(stem.stemType)),
          ...donorStemAssetsForPlan.values(),
        ]);
        if(previewFingerprint&&vocalsStem)renderHeaders["x-waveyard-ordinary-preview"]=previewFingerprint;
        instantMixRecipes.set(key,{recipe:rendered.gainRecipe,bedGain:previewBedGain,
          masterGain:10**(rendered.mix.staticGainDb/20),limiterApplied:rendered.mix.limiter.applied});
      }
      return wavResponse(wav, "mashup", bedInfo, warnings, alignmentStrategy, renderHeaders);
    }

    if (action === "extend") {
      const sourceAssetId = typeof body.sourceAssetId === "string" ? body.sourceAssetId : "";
      if (!isUuid(sourceAssetId)) {
        return Response.json({ error: "Pick the track to extend." }, { status: 400 });
      }
      const profile = await loadSourceProfile(projectId, sourceAssetId, "instrumental");
      if (profile === null) return Response.json({ error: "That track is not in this project." }, { status: 404 });

      const sectionLabel = typeof body.sectionLabel === "string" && body.sectionLabel.trim().length > 0 ? body.sectionLabel.trim() : undefined;
      const repeats = typeof body.repeats === "number" && Number.isFinite(body.repeats) ? Math.round(body.repeats) : 2;
      const plan = planSongExtension(profile, { sectionLabel, repeats });
      if (plan === null) {
        return Response.json({ error: "This track has no analyzed sections to loop â€” run analysis first." }, { status: 422 });
      }
      if (plan.durationMs / 1000 > MAX_RENDER_SECONDS) {
        return Response.json({ error: `Renders are limited to ${MAX_RENDER_SECONDS / 60} minutes.` }, { status: 413 });
      }

      await mkdir(tempDir, { recursive: true });
      const decoded = await sourcePcm(projectId, sourceAssetId, tempDir);
      if (decoded === null) return Response.json({ error: "The track's audio could not be decoded." }, { status: 500 });
      const extended = renderSongExtension(plan, decoded.pcm, RENDER_SAMPLE_RATE);
      return wavResponse(encodeWav16(extended, RENDER_SAMPLE_RATE), "extended");
    }

    return Response.json({ error: "Unknown action â€” use plan, render, or extend." }, { status: 400 });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof InstrumentalBedError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    console.error("mashup route failed", error);
    return Response.json({ error: "The mashup could not be produced." }, { status: 500 });
  } finally {
    if(!tempDirCleaned)await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function wavResponse(
  wav: Uint8Array,
  kind: string,
  bed?: BedSourceInfo,
  warnings: string[] = [],
  alignmentStrategy?: MashupAlignmentStrategy,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    "content-type": "audio/wav",
    "cache-control": "no-store",
    "content-disposition": `attachment; filename="waveyard-${kind}.wav"`,
  });
  if (bed) {
    headers.set("x-waveyard-bed-source", bed.source);
    headers.set("x-waveyard-bed-warning", encodeURIComponent(bed.warning));
    if (bed.separationJobId) headers.set("x-waveyard-bed-job", bed.separationJobId);
    if (bed.includedStemTypes?.length) {
      headers.set("x-waveyard-bed-stems", bed.includedStemTypes.join(","));
    }
    if (bed.replacedStemTypes?.length) {
      headers.set("x-waveyard-bed-replaced-stems", bed.replacedStemTypes.join(","));
    }
  }
  if (alignmentStrategy) headers.set("x-waveyard-alignment-strategy", alignmentStrategy);
  for (const [name, value] of Object.entries(extraHeaders ?? {})) headers.set(name, value);
  for (const warning of warnings) {
    headers.append("x-waveyard-warning", encodeURIComponent(warning));
  }
  return new Response(wav as unknown as BodyInit, { status: 200, headers });
}
