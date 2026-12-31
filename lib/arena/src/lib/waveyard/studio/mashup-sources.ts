/**
 * Server-side source resolution for the mashup routes — authoritative
 * analysis + sections → MashupSourceProfile. Shared by plan and render so
 * both see exactly the same evidence.
 */

import { and, asc, desc, eq } from "drizzle-orm";

import { db } from "@workspace/db";
import {
  stemHarmonyAnalyses,
  stemHarmonyEvents,
  harmonyAnalyses,
  harmonyEvents,
  processingJobs,
  sourceAnalyses,
  sourceAssets,
  sourceSectionAnalyses,
  sourceSections,
  stemAssets,
  vocalActivityIntervals,
  vocalAnalyses,
  vocalPitchFrames,
  vocalPhrases,
} from "@workspace/db/waveyardSchema";
import {
  LOCAL_VOCAL_ANALYSIS_ENGINE,
  LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
  normaliseVocalPitchFrames,
  vocalAnalysisProvenanceReason,
  type VocalPitchFrame,
  type VocalPhrase,
  type VocalActivityInterval,
} from "../types/vocal-analysis";
import {
  LOCAL_HARMONY_ANALYSIS_ENGINE,
  LOCAL_HARMONY_ANALYSIS_ENGINE_VERSION,
  normaliseHarmonyEvents,
} from "../types/harmony-analysis";
import {
  LOCAL_STEM_HARMONY_ANALYSIS_ENGINE,
  LOCAL_STEM_HARMONY_ANALYSIS_ENGINE_VERSION,
  normaliseStemHarmonyEvents,
  stemHarmonyAnalysisProvenanceReason,
} from "../types/stem-harmony-analysis";
import { chooseStemForHarmony } from "../stem-harmony-analysis";
import { isCurrentDesktopAnalysis } from "../types/analysis-provenance";
import { recoverBeatGridAlignmentConfidence } from "../types/analysis-confidence";
import { parsePassageFingerprint } from "../types/passage-compatibility";
import { usableBeatGrid } from "../types/beat-grid";
import { sessionSectionDurationMs, type SourceSection } from "../types/source-sections";
import { hasReliableSessionDownbeatEvidence } from "../session-dj-controls";
import {
  measuredEvidence,
  MUSICAL_EVIDENCE_PACKET_FORMAT,
  unavailableEvidence,
  type MusicalEvidencePacket,
  type MusicalEvidenceChord,
  type MusicalEvidenceProvenance,
} from "./musical-evidence";
import type { MashupSourceProfile } from "./mashup";
import { loadVerifiedSectionGrid } from "./section-clock-provenance";
import { currentBeatConfidence } from "../types/analysis-provenance";
import { tempoCandidates } from "../worker-local/analysis-engine";

export async function loadSourceProfile(
  projectId: string,
  sourceAssetId: string,
  role: "vocals" | "instrumental",
  database: any = db,
  options: { separationJobId?: string;
    selectedDrumAssetId?: string|null;
    /** null is an ordinary route without a valid selected vocal; undefined is a legacy direct caller. */
    selectedVocalStem?: {id:string;checksumSha256:string;separationJobId:string}|null;
  } = {},
): Promise<MashupSourceProfile | null> {
  const [asset] = await database
    .select({
      id: sourceAssets.id,
      durationSeconds: sourceAssets.durationSeconds,
      checksumSha256: sourceAssets.checksumSha256,
    })
    .from(sourceAssets)
    .where(and(eq(sourceAssets.id, sourceAssetId), eq(sourceAssets.projectId, projectId)))
    .limit(1);
  if (!asset) return null;

  const [analysis] = await database
    .select({
      id: sourceAnalyses.id,
      bpm: sourceAnalyses.bpm,
      bpmConfidence: sourceAnalyses.bpmConfidence,
      musicalKey: sourceAnalyses.musicalKey,
      keyConfidence: sourceAnalyses.keyConfidence,
      beatGrid: sourceAnalyses.beatGrid,
      beatConfidence: sourceAnalyses.beatConfidence,
      downbeatGrid: sourceAnalyses.downbeatGrid,
      downbeatConfidence: sourceAnalyses.downbeatConfidence,
      sourceChecksumSha256: sourceAnalyses.sourceChecksumSha256,
      status: sourceAnalyses.status,
      analysisEngine: sourceAnalyses.analysisEngine,
      analysisEngineVersion: sourceAnalyses.analysisEngineVersion,
    })
    .from(sourceAnalyses)
    .where(
      and(
        eq(sourceAnalyses.sourceAssetId, sourceAssetId),
        eq(sourceAnalyses.projectId, projectId),
        eq(sourceAnalyses.sourceChecksumSha256, asset.checksumSha256),
        eq(sourceAnalyses.status, "complete"),
      ),
    )
    .orderBy(desc(sourceAnalyses.completedAt), desc(sourceAnalyses.createdAt), desc(sourceAnalyses.id))
    .limit(1);

  const [sectionAnalysis] = analysis
    ? await database
      .select({
        id: sourceSectionAnalyses.id,
        sourceAnalysisId: sourceSectionAnalyses.sourceAnalysisId,
        sourceChecksumSha256: sourceSectionAnalyses.sourceChecksumSha256,
        analysisEngine: sourceSectionAnalyses.analysisEngine,
        analysisEngineVersion: sourceSectionAnalyses.analysisEngineVersion,
        completedAt: sourceSectionAnalyses.completedAt,
      })
      .from(sourceSectionAnalyses)
      .where(and(
        eq(sourceSectionAnalyses.projectId, projectId),
        eq(sourceSectionAnalyses.sourceAssetId, sourceAssetId),
        eq(sourceSectionAnalyses.sourceAnalysisId, analysis.id),
        eq(sourceSectionAnalyses.sourceChecksumSha256, asset.checksumSha256),
        eq(sourceSectionAnalyses.status, "complete"),
      ))
      .orderBy(desc(sourceSectionAnalyses.completedAt), desc(sourceSectionAnalyses.createdAt), desc(sourceSectionAnalyses.id))
      .limit(1)
    : [];

  const sectionRows = sectionAnalysis
    ? await database
      .select({
        id: sourceSections.id,
        sectionIndex: sourceSections.sectionIndex,
        startBar: sourceSections.startBar,
        endBar: sourceSections.endBar,
        label: sourceSections.label,
        startMs: sourceSections.startMs,
        endMs: sourceSections.endMs,
        startBeatIndex: sourceSections.startBeatIndex,
        endBeatIndex: sourceSections.endBeatIndex,
        passageFingerprint: sourceSections.passageFingerprint,
        labelConfidence: sourceSections.labelConfidence,
        structuralConfidence: sourceSections.structuralConfidence,
        sourceAnalysisId: sourceSections.sourceAnalysisId,
        sourceSectionAnalysisId: sourceSections.sourceSectionAnalysisId,
        sourceChecksumSha256: sourceSections.sourceChecksumSha256,
        analysisEngine: sourceSections.analysisEngine,
        analysisEngineVersion: sourceSections.analysisEngineVersion,
      })
      .from(sourceSections)
      .where(and(
        eq(sourceSections.projectId, projectId),
        eq(sourceSections.sourceAssetId, sourceAssetId),
        eq(sourceSections.sourceAnalysisId, analysis.id),
        eq(sourceSections.sourceSectionAnalysisId, sectionAnalysis.id),
      ))
      .orderBy(asc(sourceSections.startMs))
    : [];
  // Validate identity and fingerprint before using a precise decoded
  // duration. No individual fingerprint may extend the catalog on its own.
  const currentCandidates: SourceSection[] = sectionRows.filter((section: typeof sectionRows[number]) =>
    section.analysisEngine === sectionAnalysis?.analysisEngine
    && section.analysisEngineVersion === sectionAnalysis?.analysisEngineVersion
    && section.sourceChecksumSha256 === asset.checksumSha256
    && Number.isSafeInteger(section.startMs)
    && Number.isSafeInteger(section.endMs)
    && section.startMs >= 0
    && section.endMs > section.startMs
    && typeof section.label === "string"
    && Number.isFinite(section.labelConfidence)
    && section.labelConfidence >= 0
    && section.labelConfidence <= 1
    && Number.isFinite(section.structuralConfidence)
    && section.structuralConfidence >= 0
    && section.structuralConfidence <= 1,
  ).map((section: typeof sectionRows[number]) => ({
    ...section,
    passageFingerprint: parsePassageFingerprint(section.passageFingerprint, {
      sourceChecksumSha256: asset.checksumSha256,
      startBeatIndex: section.startBeatIndex,
      endBeatIndex: section.endBeatIndex,
    }),
  }));
  const catalogDurationMs = Math.round(asset.durationSeconds * 1000);
  const hasDecodedClaim = sectionRows.some((row: typeof sectionRows[number]) =>
    row.passageFingerprint !== null && typeof row.passageFingerprint === "object" &&
    Object.prototype.hasOwnProperty.call(row.passageFingerprint,"decodedDurationMs"));
  const decoded = currentCandidates[0]?.passageFingerprint?.decodedDurationMs;
  const exactDurationConsensus = currentCandidates.length > 0 && currentCandidates.length === sectionRows.length &&
    decoded !== undefined && Number.isSafeInteger(decoded) && decoded > 0 &&
    Math.round(decoded / 1000) === asset.durationSeconds &&
    currentCandidates.every(section => section.passageFingerprint?.decodedDurationMs === decoded);
  // A genuine unanimously verified decoded bound never widens back to a
  // rounded-up catalog bound just because a section ends beyond it.
  const checkedDurationMs = exactDurationConsensus
    ? sessionSectionDurationMs(currentCandidates,asset.durationSeconds) : catalogDurationMs;
  const sections = currentCandidates.filter(section => section.endMs <= checkedDurationMs).map(section => ({
    id: section.id, label: section.label, startMs: section.startMs, endMs: section.endMs,
    startBeatIndex: section.startBeatIndex, endBeatIndex: section.endBeatIndex,
    passageFingerprint: section.passageFingerprint,
  }));

  const vocalEvidence = role === "vocals"
    ? await loadCurrentVocalEvidence(database, projectId, sourceAssetId, asset.checksumSha256, checkedDurationMs,
        options.selectedVocalStem, options.separationJobId)
    : null;
  // Source structural measurements are still useful. Only isolated voice
  // context must agree with the exact selected bank/analysis before ranking.
  if(role==="vocals" && options.selectedVocalStem!==undefined)for(const section of sections) {
    const fp=section.passageFingerprint;
    if(!fp)continue;
    const v=fp.vocalActivity;
    if(v.status==="measured" && (!vocalEvidence || v.value.stemAssetId!==vocalEvidence.provenance.stemAssetId
      || v.value.stemChecksumSha256!==vocalEvidence.provenance.stemChecksumSha256
      || v.value.analysisId!==vocalEvidence.provenance.analysisId)) {
      fp.vocalActivity={status:"unavailable",reason:"No checksum-current selected-vocal section activity."};
    }
  }

  let parsedGrid: number[] | null = null;
  if (analysis?.beatGrid) {
    try {
      parsedGrid = usableBeatGrid(JSON.parse(analysis.beatGrid));
    } catch {
      parsedGrid = null;
    }
  }
  let parsedDownbeatGrid: number[] | null = null;
  if (analysis?.downbeatGrid) {
    try {
      const candidate = JSON.parse(analysis.downbeatGrid);
      if (hasReliableSessionDownbeatEvidence(analysis.downbeatConfidence, candidate)
        && candidate.every((position: number) => position <= checkedDurationMs)) {
        parsedDownbeatGrid = candidate;
      }
    } catch {
      parsedDownbeatGrid = null;
    }
  }
  const beatGridAlignmentConfidence = parsedGrid && analysis && isCurrentDesktopAnalysis(analysis)
    ? recoverBeatGridAlignmentConfidence(analysis.bpmConfidence, analysis.beatConfidence)
    : null;

  const sourceProvenance: MusicalEvidenceProvenance | null = analysis ? {
    analysisId: analysis.id,
    analysisEngine: analysis.analysisEngine,
    analysisEngineVersion: analysis.analysisEngineVersion,
    sourceChecksumSha256: analysis.sourceChecksumSha256,
    persistence: "database",
  } : null;
  const currentSections = sectionAnalysis && sectionRows.length === sections.length &&
      (!hasDecodedClaim || exactDurationConsensus)
      ? measuredEvidence(sections, {
        analysisId: sectionAnalysis.id,
        analysisEngine: sectionAnalysis.analysisEngine,
        analysisEngineVersion: sectionAnalysis.analysisEngineVersion,
        sourceChecksumSha256: sectionAnalysis.sourceChecksumSha256,
        persistence: "database",
      })
      : unavailableEvidence<typeof sections>("No complete section analysis matches the current source analysis and checksum.");

  const [harmonyAnalysis] = await database
    .select({
      id: harmonyAnalyses.id,
      analysisEngine: harmonyAnalyses.analysisEngine,
      analysisEngineVersion: harmonyAnalyses.analysisEngineVersion,
      sourceChecksumSha256: harmonyAnalyses.sourceChecksumSha256,
    })
    .from(harmonyAnalyses)
    .where(and(
      eq(harmonyAnalyses.projectId, projectId),
      eq(harmonyAnalyses.sourceAssetId, sourceAssetId),
      eq(harmonyAnalyses.sourceChecksumSha256, asset.checksumSha256),
      eq(harmonyAnalyses.status, "complete"),
      eq(harmonyAnalyses.analysisEngine, LOCAL_HARMONY_ANALYSIS_ENGINE),
      eq(harmonyAnalyses.analysisEngineVersion, LOCAL_HARMONY_ANALYSIS_ENGINE_VERSION),
    ))
    .orderBy(desc(harmonyAnalyses.completedAt), desc(harmonyAnalyses.createdAt), desc(harmonyAnalyses.id))
    .limit(1);
  const harmonyRows = harmonyAnalysis
    ? await database
      .select({
        startMs: harmonyEvents.startMs,
        endMs: harmonyEvents.endMs,
        root: harmonyEvents.root,
        quality: harmonyEvents.quality,
        confidence: harmonyEvents.confidence,
      })
      .from(harmonyEvents)
      .where(eq(harmonyEvents.harmonyAnalysisId, harmonyAnalysis.id))
      .orderBy(asc(harmonyEvents.startMs))
    : [];
  const persistedHarmony = normaliseHarmonyEvents(harmonyRows, checkedDurationMs);
  let harmonyValue = harmonyAnalysis && persistedHarmony ? persistedHarmony : null;
  let harmonyProvenance: MusicalEvidenceProvenance | null = harmonyValue && harmonyAnalysis ? {
      analysisId: harmonyAnalysis.id,
      analysisEngine: harmonyAnalysis.analysisEngine,
      analysisEngineVersion: harmonyAnalysis.analysisEngineVersion,
      sourceChecksumSha256: harmonyAnalysis.sourceChecksumSha256,
      persistence: "database",
      subject: "source-mix",
    } : null;
  let harmonyEvidenceSource: MashupSourceProfile["harmonyEvidenceSource"] = harmonyValue ? "source-mix" : undefined;
  let harmonyEvidenceStemType: string | undefined;
  const separatedHarmony = role === "instrumental" && options.separationJobId
    ? await loadCurrentStemHarmonyEvidence(database, {
      projectId,
      sourceAssetId,
      sourceChecksumSha256: asset.checksumSha256,
      durationMs: checkedDurationMs,
      separationJobId: options.separationJobId,
    })
    : null;
  if (separatedHarmony) {
    harmonyValue = separatedHarmony.events;
    harmonyProvenance = separatedHarmony.provenance;
    harmonyEvidenceSource = "separated-stem";
    harmonyEvidenceStemType = separatedHarmony.provenance.stemType;
  }
  const harmony = harmonyValue && harmonyProvenance
    ? measuredEvidence(harmonyValue, harmonyProvenance)
    : unavailableEvidence<MusicalEvidenceChord[]>("No complete, valid source or separated-stem harmony analysis matches the current audio checksums and engine version.");

  const evidence: MusicalEvidencePacket = {
    format: MUSICAL_EVIDENCE_PACKET_FORMAT,
    source: {
      assetId: asset.id,
      checksumSha256: asset.checksumSha256,
      durationMs: checkedDurationMs,
    },
    features: {
      tempo: analysis && analysis.bpm !== null && sourceProvenance
        ? measuredEvidence({ bpm: analysis.bpm, confidence: analysis.bpmConfidence }, sourceProvenance)
        : unavailableEvidence("No current measured tempo is available."),
      key: analysis && analysis.musicalKey !== null && sourceProvenance
        ? measuredEvidence({ key: analysis.musicalKey, confidence: analysis.keyConfidence }, sourceProvenance)
        : unavailableEvidence("No current measured key is available."),
      beatGrid: parsedGrid && sourceProvenance
        ? measuredEvidence({ beatsMs: parsedGrid, confidence: analysis?.beatConfidence ?? null }, sourceProvenance)
        : unavailableEvidence("No valid beat grid matches the current source checksum."),
      sections: currentSections,
      vocalPhrases: vocalEvidence
        ? measuredEvidence(vocalEvidence.phrases, vocalEvidence.provenance)
        : unavailableEvidence("No current isolated-vocal phrase analysis is available for this source."),
      vocalActivityIntervals: vocalEvidence
        ? measuredEvidence(vocalEvidence.activityIntervals, vocalEvidence.provenance)
        : unavailableEvidence("No current isolated-vocal activity analysis is available for this source."),
      vocalPitchFrames: vocalEvidence && vocalEvidence.pitchFrames !== null
        ? measuredEvidence(vocalEvidence.pitchFrames, vocalEvidence.provenance)
        : unavailableEvidence("No current isolated-vocal pitch frames are available for this source."),
      harmony,
      drumEvents: unavailableEvidence("No current isolated drum event evidence was loaded."),
      bassAttacks: unavailableEvidence("No persisted isolated bass attack analysis exists yet."),
    },
  };

  const measuredVocalPitchFrames = evidence.features.vocalPitchFrames?.status === "measured"
    ? evidence.features.vocalPitchFrames.value
    : null;
  return {
    role,
    sourceAssetId: asset.id,
    sourceChecksumSha256: asset.checksumSha256,
    ...(role==="vocals" && options.selectedVocalStem!==undefined ? {selectedVocalStemIdentity:
      options.selectedVocalStem ? {stemAssetId:options.selectedVocalStem.id,stemChecksumSha256:options.selectedVocalStem.checksumSha256} : null} : {}),
    bpm: evidence.features.tempo.status === "measured" ? evidence.features.tempo.value.bpm : null,
    bpmConfidence: evidence.features.tempo.status === "measured" ? evidence.features.tempo.value.confidence : null,
    // The pulse family is derived from the stored tempo rather than persisted:
    // it is a pure function of that number, so a migration would only duplicate
    // it. Carrying it here is what stops a hats-heavy track — stored as
    // 143.555 BPM for a 72 BPM performance — from halving the vocal's stretch.
    bpmCandidates: evidence.features.tempo.status === "measured"
      ? tempoCandidates(evidence.features.tempo.value.bpm)
      : null,
    musicalKey: evidence.features.key.status === "measured" ? evidence.features.key.value.key : null,
    keyConfidence: evidence.features.key.status === "measured" ? evidence.features.key.value.confidence : null,
    beatGridMs: evidence.features.beatGrid.status === "measured" ? evidence.features.beatGrid.value.beatsMs : null,
    beatConfidence: evidence.features.beatGrid.status === "measured" ? evidence.features.beatGrid.value.confidence : null,
    beatGridAlignmentConfidence,
    downbeatGridMs: parsedDownbeatGrid,
    downbeatConfidence: parsedDownbeatGrid ? analysis?.downbeatConfidence ?? null : null,
    durationMs: evidence.source.durationMs,
    sections,
    // Worker-authored exact grid identity, independent of playback/fit clocks.
    sectionOrdinalClock: sectionRows.length === sections.length && currentSections.status === "measured" && analysis && sectionAnalysis
      ? await loadVerifiedSectionGrid(database, {projectId, sourceAssetId, sourceChecksumSha256:asset.checksumSha256,
        sourceAnalysisId:analysis.id, sectionAnalysisId:sectionAnalysis.id, sections:currentCandidates,
        durationMs:checkedDurationMs, activeDrumAssetId:options.selectedDrumAssetId, source:{beatsMs:parsedGrid,confidence:currentBeatConfidence(analysis)}})
      : null,
    vocalPhrases: vocalEvidence?.phrases ?? [],
    ...(vocalEvidence ? { vocalActivityIntervals: vocalEvidence.activityIntervals } : {}),
    ...(measuredVocalPitchFrames !== null ? { vocalPitchFrames: measuredVocalPitchFrames } : {}),
    ...(evidence.features.harmony.status === "measured"
      ? { harmonyEvents: evidence.features.harmony.value }
      : {}),
    ...(harmonyEvidenceSource ? { harmonyEvidenceSource } : {}),
    ...(harmonyEvidenceStemType ? { harmonyEvidenceStemType } : {}),
    evidence,
  };
}

async function loadCurrentStemHarmonyEvidence(
  database: any,
  input: {
    projectId: string;
    sourceAssetId: string;
    sourceChecksumSha256: string;
    durationMs: number;
    separationJobId: string;
  },
): Promise<{ events: MusicalEvidenceChord[]; provenance: MusicalEvidenceProvenance } | null> {
  const [separation] = await database.select({ id: processingJobs.id }).from(processingJobs).where(and(
    eq(processingJobs.id, input.separationJobId),
    eq(processingJobs.projectId, input.projectId),
    eq(processingJobs.sourceAssetId, input.sourceAssetId),
    eq(processingJobs.type, "separation"),
    eq(processingJobs.status, "complete"),
  )).limit(1);
  if (!separation) return null;

  const stemRows: Array<{
    id: string;
    projectId: string;
    sourceAssetId: string;
    stemType: string;
    checksumSha256: string;
  }> = await database.select({
    id: stemAssets.id,
    projectId: stemAssets.projectId,
    sourceAssetId: stemAssets.sourceAssetId,
    stemType: stemAssets.stemType,
    checksumSha256: stemAssets.checksumSha256,
  }).from(stemAssets).where(and(
    eq(stemAssets.projectId, input.projectId),
    eq(stemAssets.sourceAssetId, input.sourceAssetId),
    eq(stemAssets.separationJobId, input.separationJobId),
  ));
  const stem = chooseStemForHarmony(stemRows);
  if (!stem) return null;

  const [analysis] = await database.select().from(stemHarmonyAnalyses).where(and(
    eq(stemHarmonyAnalyses.projectId, input.projectId),
    eq(stemHarmonyAnalyses.sourceAssetId, input.sourceAssetId),
    eq(stemHarmonyAnalyses.stemAssetId, stem.id),
    eq(stemHarmonyAnalyses.status, "complete"),
    eq(stemHarmonyAnalyses.analysisEngine, LOCAL_STEM_HARMONY_ANALYSIS_ENGINE),
    eq(stemHarmonyAnalyses.analysisEngineVersion, LOCAL_STEM_HARMONY_ANALYSIS_ENGINE_VERSION),
  )).orderBy(desc(stemHarmonyAnalyses.completedAt), desc(stemHarmonyAnalyses.createdAt), desc(stemHarmonyAnalyses.id)).limit(1);
  if (!analysis || stemHarmonyAnalysisProvenanceReason({
    sourceAssetId: analysis.sourceAssetId,
    expectedSourceAssetId: input.sourceAssetId,
    stemAssetId: analysis.stemAssetId,
    expectedStemAssetId: stem.id,
    stemType: stem.stemType,
    sourceChecksumSha256: analysis.sourceChecksumSha256,
    expectedSourceChecksumSha256: input.sourceChecksumSha256,
    stemChecksumSha256: analysis.stemChecksumSha256,
    expectedStemChecksumSha256: stem.checksumSha256,
    analysisEngine: analysis.analysisEngine,
    analysisEngineVersion: analysis.analysisEngineVersion,
  })) return null;

  const eventRows = await database.select({
    startMs: stemHarmonyEvents.startMs,
    endMs: stemHarmonyEvents.endMs,
    root: stemHarmonyEvents.root,
    quality: stemHarmonyEvents.quality,
    confidence: stemHarmonyEvents.confidence,
  }).from(stemHarmonyEvents)
    .where(eq(stemHarmonyEvents.stemHarmonyAnalysisId, analysis.id))
    .orderBy(asc(stemHarmonyEvents.startMs));
  const events = normaliseStemHarmonyEvents(eventRows, input.durationMs);
  if (!events) return null;
  return {
    events,
    provenance: {
      analysisId: analysis.id,
      analysisEngine: analysis.analysisEngine,
      analysisEngineVersion: analysis.analysisEngineVersion,
      sourceChecksumSha256: analysis.sourceChecksumSha256,
      persistence: "database",
      subject: "separated-stem",
      stemAssetId: stem.id,
      stemType: stem.stemType,
      stemChecksumSha256: stem.checksumSha256,
    },
  };
}

/**
 * Mashup planning binds voice analysis to the exact request-selected
 * vocal stem. A legacy direct caller can use the latest stem, but the
 * ordinary route must never borrow an analysis from a different bank.
 */
async function loadCurrentVocalEvidence(
  database: any,
  projectId: string,
  sourceAssetId: string,
  sourceChecksumSha256: string,
  durationMs: number,
  selected: {id:string;checksumSha256:string;separationJobId:string}|null|undefined,
  selectedJobId?: string,
): Promise<{
  phrases: VocalPhrase[];
  activityIntervals: VocalActivityInterval[];
  pitchFrames: VocalPitchFrame[] | null;
  provenance: MusicalEvidenceProvenance;
} | null> {
  if(selected===null || selected && selectedJobId!==undefined && selected.separationJobId!==selectedJobId)return null;
  const [stem] = await database
    .select({
      id: stemAssets.id,
      checksumSha256: stemAssets.checksumSha256,
      separationJobId: stemAssets.separationJobId,
    })
    .from(stemAssets)
    .where(and(
      eq(stemAssets.projectId, projectId),
      eq(stemAssets.sourceAssetId, sourceAssetId),
      eq(stemAssets.stemType, "vocals"),
      ...(selected ? [eq(stemAssets.id,selected.id),eq(stemAssets.checksumSha256,selected.checksumSha256),
        eq(stemAssets.separationJobId,selected.separationJobId)] : selectedJobId ? [eq(stemAssets.separationJobId,selectedJobId)] : []),
    ))
    .orderBy(desc(stemAssets.createdAt), desc(stemAssets.id))
    .limit(1);
  if (!stem) return null;

  const [separation] = await database
    .select({ status: processingJobs.status, metadata:processingJobs.metadata,type:processingJobs.type })
    .from(processingJobs)
    .where(and(eq(processingJobs.id, stem.separationJobId),eq(processingJobs.projectId,projectId),
      eq(processingJobs.sourceAssetId,sourceAssetId)))
    .limit(1);
  if (separation?.status !== "complete") return null;
  if(selected || selectedJobId) {
    if(separation.type!=="separation" && separation.type!=="separation-repair")return null;
    try { if(JSON.parse(separation.metadata??"{}")?.sourceChecksumSha256!==sourceChecksumSha256)return null; }
    catch { return null; }
  }

  const [analysis] = await database
    .select({
      id: vocalAnalyses.id,
      sourceAssetId: vocalAnalyses.sourceAssetId,
      stemAssetId: vocalAnalyses.stemAssetId,
      sourceChecksumSha256: vocalAnalyses.sourceChecksumSha256,
      stemChecksumSha256: vocalAnalyses.stemChecksumSha256,
      analysisEngine: vocalAnalyses.analysisEngine,
      analysisEngineVersion: vocalAnalyses.analysisEngineVersion,
    })
    .from(vocalAnalyses)
    .where(and(
      eq(vocalAnalyses.projectId, projectId),
      eq(vocalAnalyses.sourceAssetId, sourceAssetId),
      eq(vocalAnalyses.stemAssetId, stem.id),
      eq(vocalAnalyses.status, "complete"),
      eq(vocalAnalyses.analysisEngine, LOCAL_VOCAL_ANALYSIS_ENGINE),
      eq(vocalAnalyses.analysisEngineVersion, LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION),
      eq(vocalAnalyses.sourceChecksumSha256, sourceChecksumSha256),
      eq(vocalAnalyses.stemChecksumSha256, stem.checksumSha256),
    ))
    .orderBy(desc(vocalAnalyses.completedAt), desc(vocalAnalyses.id))
    .limit(1);
  if (!analysis || vocalAnalysisProvenanceReason({
    sourceAssetId: analysis.sourceAssetId,
    expectedSourceAssetId: sourceAssetId,
    stemAssetId: analysis.stemAssetId,
    expectedStemAssetId: stem.id,
    sourceChecksumSha256: analysis.sourceChecksumSha256,
    expectedSourceChecksumSha256: sourceChecksumSha256,
    stemChecksumSha256: analysis.stemChecksumSha256,
    expectedStemChecksumSha256: stem.checksumSha256,
    analysisEngine: analysis.analysisEngine,
    analysisEngineVersion: analysis.analysisEngineVersion,
  }, { engine: LOCAL_VOCAL_ANALYSIS_ENGINE, version: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION })) return null;

  const rows = await database
    .select({ startMs: vocalPhrases.startMs, endMs: vocalPhrases.endMs, confidence: vocalPhrases.confidence })
    .from(vocalPhrases)
    .where(eq(vocalPhrases.vocalAnalysisId, analysis.id))
    .orderBy(asc(vocalPhrases.startMs));

  const phrases = rows.filter((phrase: VocalPhrase) =>
    Number.isSafeInteger(phrase.startMs)
    && Number.isSafeInteger(phrase.endMs)
    && phrase.startMs >= 0
    && phrase.endMs > phrase.startMs
    && phrase.endMs <= durationMs
    && Number.isFinite(phrase.confidence)
    && phrase.confidence >= 0
    && phrase.confidence <= 1,
  );
  const activityRows = await database
    .select({
      startMs: vocalActivityIntervals.startMs,
      endMs: vocalActivityIntervals.endMs,
      confidence: vocalActivityIntervals.confidence,
    })
    .from(vocalActivityIntervals)
    .where(eq(vocalActivityIntervals.vocalAnalysisId, analysis.id))
    .orderBy(asc(vocalActivityIntervals.startMs));
  const activityIntervals = activityRows.filter((interval: VocalActivityInterval) =>
    Number.isSafeInteger(interval.startMs)
    && Number.isSafeInteger(interval.endMs)
    && interval.startMs >= 0
    && interval.endMs > interval.startMs
    && interval.endMs <= durationMs
    && Number.isFinite(interval.confidence)
    && interval.confidence >= 0
    && interval.confidence <= 1,
  );
  const pitchFrameRows = await database
    .select({
      timestampMs: vocalPitchFrames.timestampMs,
      frequencyHz: vocalPitchFrames.frequencyHz,
      midiFloat: vocalPitchFrames.midiFloat,
      nearestMidiNote: vocalPitchFrames.nearestMidiNote,
      confidence: vocalPitchFrames.confidence,
      voiced: vocalPitchFrames.voiced,
    })
    .from(vocalPitchFrames)
    .where(eq(vocalPitchFrames.vocalAnalysisId, analysis.id))
    .orderBy(asc(vocalPitchFrames.timestampMs));
  // Source ingest rounds the catalog duration to seconds; the checksum-current
  // analyzer measures the actual decoded duration. The final valid frames can
  // therefore lie up to 500ms beyond the rounded catalog value. Full-length
  // rendering rechecks against the exact decoded vocal stem.
  const pitchFrames = normaliseVocalPitchFrames(pitchFrameRows, durationMs + 500);
  return {
    phrases,
    activityIntervals,
    pitchFrames,
    provenance: {
      analysisId: analysis.id,
      analysisEngine: analysis.analysisEngine,
      analysisEngineVersion: analysis.analysisEngineVersion,
      sourceChecksumSha256,
      subject: "separated-stem",
      stemType: "vocals",
      stemAssetId: stem.id,
      stemChecksumSha256: stem.checksumSha256,
      persistence: "database",
    },
  };
}
