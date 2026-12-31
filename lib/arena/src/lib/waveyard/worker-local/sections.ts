/**
 * Local section-analysis job handler — a faithful port of the worker's
 * processSourceSectionAnalysis, with the structure engine reimplemented in
 * JS: conservative boundaries use source onset novelty plus sustained level,
 * spectral-shape, sampled-flux and vocal-activity changes from checksum-matched
 * separated stems; repeated phrases remain supported. Repetition alone is not a verse/chorus decision:
 * optional isolated-vocal recurrence, alternating context and dynamic lift
 * now support explicitly unverified musical-form hypotheses.
 * Persisted, source-checksum-bound phrase fingerprints may later be compared
 * across tracks for local live-swap alignment; that comparison is not a
 * semantic section classification by itself.
 * Candidates flow through the app's own normalizeSourceSections/
 * sourceSectionsAreValid validators, so rows are indistinguishable in shape
 * and constraints from worker-produced sections; only the engine provenance
 * differs (arena-js-structure, honestly recorded).
 */

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/node-postgres";

import { db as defaultDb } from "@workspace/db";
import {
  processingJobs, sourceAnalyses, sourceAssets, sourceSectionAnalyses, sourceSections, stemAssets,
  drumAnalyses, drumEvents, vocalAnalyses, vocalActivityIntervals, vocalPhrases,
} from "@workspace/db/waveyardSchema";
import { getStorage, type StorageProvider } from "@workspace/arena/lib/waveyard/storage";
import { normalizeSourceSections, sourceSectionsAreValid } from "@workspace/arena/lib/waveyard/types/source-sections";
import { usableBeatGrid } from "@workspace/arena/lib/waveyard/types/beat-grid";
import { currentBeatConfidence } from "@workspace/arena/lib/waveyard/types/analysis-provenance";
import {
  LOCAL_VOCAL_ANALYSIS_ENGINE,
  LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
  vocalAnalysisProvenanceReason,
} from "@workspace/arena/lib/waveyard/types/vocal-analysis";
import {
  LOCAL_DRUM_ANALYSIS_ENGINE,
  LOCAL_DRUM_ANALYSIS_ENGINE_VERSION,
} from "@workspace/arena/lib/waveyard/types/drum-analysis";
import type { SourceSectionAnalysisJobPayload } from "@workspace/arena/lib/waveyard/types";
import { selectPlaybackStemBank } from "../library/playback-stem-bank";
import { DESKTOP_SECTION_ENGINE, DESKTOP_SECTION_ENGINE_VERSION } from "./analysis";
import {
  applyBreakdownCandidates,
  applyFormPredictions,
  detectBreakdownCandidates,
  inferFormFromWindows,
  measureFormWindows,
} from "./musical-form";
import { ANALYSIS_PCM_RATE, decodeMonoPcm, onsetEnvelope, detectSpectralAttacks } from "./analysis-engine";
import { attachSectionGridWitness } from "../studio/section-clock-provenance";
import type { SectionGridAuthority } from "../types/section-clock-witness";
import { selectSectionBeatGrid } from "./section-beat-grid";
import {
  buildPassageFingerprint,
  buildStemActivityProfile,
  desktopSectionCandidates,
  detectStemActivityBoundaryChanges,
  type StemActivityBoundaryChange,
  type StemActivityProfile,
  type PassageVocalActivityEvidence,
} from "./section-rhythm";

type SectionAnalysisDeps = {
  db?: ReturnType<typeof drizzle>;
  storage?: StorageProvider;
  decode?: typeof decodeMonoPcm;
};

function parseBeatGrid(value: string | null) {
  if (!value) return null;
  try {
    return usableBeatGrid(JSON.parse(value));
  } catch {
    return null;
  }
}

async function updateSectionAnalysis(
  database: ReturnType<typeof drizzle>,
  id: string,
  patch: Partial<typeof sourceSectionAnalyses.$inferInsert>,
  expectedStatus?: string | readonly string[],
) {
  const statusCondition = expectedStatus === undefined
    ? undefined
    : Array.isArray(expectedStatus)
      ? inArray(sourceSectionAnalyses.status, [...expectedStatus])
      : eq(sourceSectionAnalyses.status, expectedStatus as string);
  const updated = await database.update(sourceSectionAnalyses).set({ ...patch, updatedAt: new Date() })
    .where(statusCondition
      ? and(eq(sourceSectionAnalyses.id, id), statusCondition)
      : eq(sourceSectionAnalyses.id, id))
    .returning({ id: sourceSectionAnalyses.id });
  return updated.length > 0;
}

export function desktopSectionId(sourceAssetId: string, sourceChecksum: string, startBeatIndex: number, endBeatIndex: number) {
  return `section_${createHash("sha256")
    .update(`${sourceAssetId}:${sourceChecksum}:${DESKTOP_SECTION_ENGINE}:${DESKTOP_SECTION_ENGINE_VERSION}:${startBeatIndex}:${endBeatIndex}`)
    .digest("hex")
    .slice(0, 32)}`;
}

function separationSourceChecksum(metadata: string): string | null {
  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>;
    return typeof parsed.sourceChecksumSha256 === "string" ? parsed.sourceChecksumSha256 : null;
  } catch {
    return null;
  }
}

/** Loads only current-checksum stems from a completed separation publication. */
async function loadStemActivityProfiles(input: {
  database: ReturnType<typeof drizzle>;
  storage: StorageProvider;
  decode: typeof decodeMonoPcm;
  temporaryDirectory: string;
  source: typeof sourceAssets.$inferSelect;
  sourceBeatGridMs: number[] | null;
  sourceBeatConfidence: number | null;
  sourcePcm: Float32Array;
}): Promise<{
  profiles: StemActivityProfile[];
  changes: StemActivityBoundaryChange[];
  vocalActivity: PassageVocalActivityEvidence | undefined;
  vocalPcm?: Float32Array;
  beatGridMs: number[] | null;
  beatConfidence: number | null;
  gridAuthority: SectionGridAuthority;
}> {
  const rows = await input.database
    .select({ stem: stemAssets, job: processingJobs })
    .from(stemAssets)
    .innerJoin(processingJobs, eq(stemAssets.separationJobId, processingJobs.id))
    .where(and(
      eq(stemAssets.projectId, input.source.projectId),
      eq(stemAssets.sourceAssetId, input.source.id),
      eq(processingJobs.projectId, input.source.projectId),
      eq(processingJobs.sourceAssetId, input.source.id),
      eq(processingJobs.type, "separation"),
    ))
    .orderBy(desc(stemAssets.createdAt));
  // Measure the same bank the player loads. A newer partial or layered job
  // must not erase the evidence for the full bank that is still audible.
  const bank = selectPlaybackStemBank(rows.map(({ stem }) => stem));
  const activeJob = rows.find(({ job }) => job.id === bank[0]?.separationJobId)?.job;
  if (!activeJob || activeJob.status !== "complete"
    || separationSourceChecksum(activeJob.metadata) !== input.source.checksumSha256) return {
    profiles: [],
    changes: [],
    vocalActivity: undefined,
    beatGridMs: input.sourceBeatGridMs,
    beatConfidence: input.sourceBeatConfidence,
    gridAuthority: {kind:"source"},
  };

  const selected = new Map<string, typeof rows[number]["stem"]>();
  for (const stem of bank) {
    if (stem.engine === "passthrough-unseparated" || stem.stemType === "mix-correction") continue;
    if (!selected.has(stem.stemType)) selected.set(stem.stemType, stem);
    if (selected.size >= 8) break;
  }

  let isolatedDrumEvidence: {
    bpm: number | null;
    bpmConfidence: number | null;
    beatGrid: unknown;
    beatConfidence: number | null;
  } | null = null;
  let drumAuthority: SectionGridAuthority | null = null;
  let pairedAttacks: Parameters<typeof selectSectionBeatGrid>[0]["pairedAttacks"];
  const drumStem = selected.get("drums") ?? selected.get("percussion");
  if (drumStem) {
    const [drumAnalysis] = await input.database.select({
      id: drumAnalyses.id,
      bpm: drumAnalyses.bpm,
      bpmConfidence: drumAnalyses.bpmConfidence,
      beatGrid: drumAnalyses.beatGrid,
      beatConfidence: drumAnalyses.beatConfidence,
    }).from(drumAnalyses).where(and(
      eq(drumAnalyses.projectId, input.source.projectId),
      eq(drumAnalyses.sourceAssetId, input.source.id),
      eq(drumAnalyses.stemAssetId, drumStem.id),
      eq(drumAnalyses.status, "complete"),
      eq(drumAnalyses.analysisEngine, LOCAL_DRUM_ANALYSIS_ENGINE),
      eq(drumAnalyses.analysisEngineVersion, LOCAL_DRUM_ANALYSIS_ENGINE_VERSION),
      eq(drumAnalyses.sourceChecksumSha256, input.source.checksumSha256),
      eq(drumAnalyses.stemChecksumSha256, drumStem.checksumSha256),
    )).limit(1);
    if (drumAnalysis?.beatGrid) {
      try {
        isolatedDrumEvidence = {
          ...drumAnalysis,
          beatGrid: JSON.parse(drumAnalysis.beatGrid),
        };
        if (input.sourceBeatGridMs && (input.sourceBeatConfidence ?? 0)>=.5 && (drumAnalysis.beatConfidence ?? 0)>=.9 && drumStem.checksumSha256) {
          // A trusted raw clock may only be overridden when the selected
          // isolated analysis still names actual current stored bytes.
          try {
            await input.storage.verifyObject(drumStem.storageKey, {
              sha256: drumStem.checksumSha256, byteLength:drumStem.fileSizeBytes,
            });
            const isolatedEvents = await input.database.select({timestampMs:drumEvents.timestampMs,
              confidence:drumEvents.confidence,strength:drumEvents.strength}).from(drumEvents)
              .where(eq(drumEvents.drumAnalysisId,drumAnalysis.id));
            if(isolatedEvents.length>=64)pairedAttacks={source:detectSpectralAttacks(input.sourcePcm),drums:isolatedEvents};
          } catch {
            // Preserve the existing trusted raw fallback, not a stale override.
            pairedAttacks=undefined;
          }
        }
        if (drumStem.checksumSha256) drumAuthority = {kind:"isolated-drums", drumAnalysisId:drumAnalysis.id, stemAssetId:drumStem.id, stemChecksumSha256:drumStem.checksumSha256, separationJobId:activeJob.id};
      } catch {
        isolatedDrumEvidence = null;
      }
    }
  }
  const gridSelection = selectSectionBeatGrid({
    sourceBeatGrid: input.sourceBeatGridMs,
    sourceBeatConfidence: input.sourceBeatConfidence,
    isolatedDrum: isolatedDrumEvidence,
    pairedAttacks,
    durationMs: Math.floor((input.sourcePcm.length * 1000) / ANALYSIS_PCM_RATE),
  });
  if (!gridSelection) return {
    profiles: [],
    changes: [],
    vocalActivity: undefined,
    beatGridMs: null,
    beatConfidence: null,
    gridAuthority: {kind:"source"},
  };
  if (gridSelection.source === "isolated-drums") {
    console.info("Waveyard used checksum-current isolated drum timing for structure", {
      sourceAssetId: input.source.id,
      stemAssetId: drumStem?.id,
      beatConfidence: gridSelection.beatConfidence,
    });
  }

  const profiles: StemActivityProfile[] = [];
  let vocalPcm: Float32Array | undefined;
  const sourceDurationMs = (input.sourcePcm.length * 1000) / ANALYSIS_PCM_RATE;
  for (const stem of selected.values()) {
    const downloadedPath = join(input.temporaryDirectory, `stem-${stem.id}.wav`);
    try {
      await input.storage.verifyObject(stem.storageKey, {
        sha256: stem.checksumSha256,
        byteLength: stem.fileSizeBytes,
      });
      const inputPath = input.storage.getLocalPath(stem.storageKey) ?? downloadedPath;
      if (inputPath === downloadedPath) await input.storage.getToFile(stem.storageKey, inputPath);
      const pcm = await input.decode(inputPath);
      const stemDurationMs = (pcm.length * 1000) / ANALYSIS_PCM_RATE;
      if (pcm.length < ANALYSIS_PCM_RATE * 8 || Math.abs(stemDurationMs - sourceDurationMs) > 500) continue;
      const profile = buildStemActivityProfile(pcm, gridSelection.beatGridMs, {
        stemType: stem.stemType,
        stemAssetId: stem.id,
        separationJobId: activeJob.id,
        stemChecksumSha256: stem.checksumSha256,
      });
      if (profile) {
        profiles.push(profile);
        if (stem.stemType === "vocals") vocalPcm = pcm;
      }
    } catch (error) {
      // A missing/corrupt optional stem must not block the source-only fallback.
      console.warn("Waveyard skipped unavailable stem activity evidence", {
        stemAssetId: stem.id,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  const changes = detectStemActivityBoundaryChanges(profiles);
  let vocalActivity: PassageVocalActivityEvidence | undefined;
  const vocalStem = selected.get("vocals");
  if (vocalStem) {
    try {
      const [analysis] = await input.database.select().from(vocalAnalyses).where(and(
        eq(vocalAnalyses.projectId, input.source.projectId),
        eq(vocalAnalyses.sourceAssetId, input.source.id),
        eq(vocalAnalyses.stemAssetId, vocalStem.id),
        eq(vocalAnalyses.status, "complete"),
        eq(vocalAnalyses.analysisEngine, LOCAL_VOCAL_ANALYSIS_ENGINE),
        eq(vocalAnalyses.analysisEngineVersion, LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION),
        eq(vocalAnalyses.sourceChecksumSha256, input.source.checksumSha256),
        eq(vocalAnalyses.stemChecksumSha256, vocalStem.checksumSha256),
      )).orderBy(desc(vocalAnalyses.createdAt)).limit(1);
      const provenanceReason = analysis ? vocalAnalysisProvenanceReason({
        sourceAssetId: analysis.sourceAssetId,
        expectedSourceAssetId: input.source.id,
        stemAssetId: analysis.stemAssetId,
        expectedStemAssetId: vocalStem.id,
        sourceChecksumSha256: analysis.sourceChecksumSha256,
        expectedSourceChecksumSha256: input.source.checksumSha256,
        stemChecksumSha256: analysis.stemChecksumSha256,
        expectedStemChecksumSha256: vocalStem.checksumSha256,
        analysisEngine: analysis.analysisEngine,
        analysisEngineVersion: analysis.analysisEngineVersion,
      }, { engine: LOCAL_VOCAL_ANALYSIS_ENGINE, version: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION }) : "source_stem_mismatch";
      if (analysis && !provenanceReason) {
        const phrases = await input.database.select({
          startMs: vocalPhrases.startMs,
          endMs: vocalPhrases.endMs,
          confidence: vocalPhrases.confidence,
        }).from(vocalPhrases)
          .where(eq(vocalPhrases.vocalAnalysisId, analysis.id))
          .orderBy(vocalPhrases.startMs)
          .limit(10_000);
        const activityIntervals = await input.database.select({
          startMs: vocalActivityIntervals.startMs,
          endMs: vocalActivityIntervals.endMs,
          confidence: vocalActivityIntervals.confidence,
        }).from(vocalActivityIntervals)
          .where(eq(vocalActivityIntervals.vocalAnalysisId, analysis.id))
          .orderBy(vocalActivityIntervals.startMs)
          .limit(10_000);
        const validInterval = (interval: { startMs: number; endMs: number; confidence: number }) =>
          Number.isSafeInteger(interval.startMs)
          && Number.isSafeInteger(interval.endMs)
          && interval.startMs >= 0
          && interval.endMs > interval.startMs
          && interval.endMs <= sourceDurationMs
          && Number.isFinite(interval.confidence)
          && interval.confidence >= 0
          && interval.confidence <= 1;
        vocalActivity = {
          analysisId: analysis.id,
          stemAssetId: vocalStem.id,
          stemChecksumSha256: vocalStem.checksumSha256,
          activityIntervals: activityIntervals.filter(validInterval),
          pitchContinuityRuns: phrases.filter((phrase) =>
            validInterval(phrase),
          ),
        };
      }
    } catch (error) {
      console.warn("Waveyard skipped unavailable isolated-vocal timing evidence", {
        sourceAssetId: input.source.id,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return {
    profiles,
    changes,
    vocalActivity,
    vocalPcm,
    beatGridMs: gridSelection.beatGridMs,
    beatConfidence: gridSelection.beatConfidence,
    gridAuthority: gridSelection.source === "isolated-drums" && drumAuthority ? drumAuthority : {kind:"source"},
  };
}

/** Local structural analysis uses source audio and optional verified stem PCM. */
export async function handleSectionAnalysisJob(
  payloadInput: Record<string, unknown>,
  deps: SectionAnalysisDeps = {},
): Promise<void> {
  const payload = payloadInput as unknown as SourceSectionAnalysisJobPayload;
  const database = deps.db ?? defaultDb;
  const decode = deps.decode ?? decodeMonoPcm;
  const [job] = await database.select().from(sourceSectionAnalyses).where(eq(sourceSectionAnalyses.id, payload.sourceSectionAnalysisId)).limit(1);
  if (!job || job.status === "complete" || job.status === "unavailable") return;
  const invalidPayload =
    job.projectId !== payload.projectId ||
    job.sourceAssetId !== payload.sourceAssetId ||
    job.sourceAnalysisId !== payload.sourceAnalysisId ||
    job.analysisEngine !== payload.analysisEngine ||
    job.analysisEngineVersion !== payload.analysisEngineVersion;
  if (invalidPayload) {
    await updateSectionAnalysis(database, job.id, {
      status: "failed",
      stage: "failed",
      errorCode: "invalid_payload",
      errorMessage: "Section queue payload does not match its durable source target.",
      completedAt: new Date(),
    }, job.status);
    throw new Error("Section queue payload does not match its durable source target.");
  }
  const [analysis] = await database.select().from(sourceAnalyses).where(eq(sourceAnalyses.id, job.sourceAnalysisId)).limit(1);
  const [source] = await database
    .select()
    .from(sourceAssets)
    .where(and(eq(sourceAssets.id, job.sourceAssetId), eq(sourceAssets.projectId, job.projectId)))
    .limit(1);
  const sourceBeatGrid = analysis ? parseBeatGrid(analysis.beatGrid) : null;
  if (!source || source.checksumSha256 !== job.sourceChecksumSha256 || !analysis || analysis.status !== "complete"
    || analysis.projectId !== source.projectId || analysis.sourceAssetId !== source.id
    || analysis.sourceChecksumSha256 !== source.checksumSha256) {
    await updateSectionAnalysis(database, job.id, {
      status: "unavailable",
      stage: "insufficient-analysis",
      errorCode: !source ? "source_missing" : "insufficient_analysis",
      errorMessage: !source ? "Authorized source asset is missing." : "Structural analysis requires complete source analysis.",
      completedAt: new Date(),
    }, job.status);
    return;
  }

  const storage = deps.storage ?? getStorage();
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "arena-sections-"));
  const inputPath = join(temporaryDirectory, "source-input");
  try {
    const prepared = await updateSectionAnalysis(database, job.id, {
      status: "preparing",
      stage: "preparing",
      startedAt: new Date(),
      attempts: (job.attempts ?? 0) + 1,
      errorCode: null,
      errorMessage: null,
      completedAt: null,
    }, job.status);
    if (!prepared) return;
    await storage.verifyObject(source.storageKey, {
      sha256: source.checksumSha256,
      byteLength: source.fileSizeBytes,
    });
    const sourceInputPath = storage.getLocalPath(source.storageKey) ?? inputPath;
    if (sourceInputPath === inputPath) await storage.getToFile(source.storageKey, inputPath);
    const started = await updateSectionAnalysis(database, job.id, { status: "processing", stage: "analyzing" }, "preparing");
    if (!started) return;
    const pcm = await decode(sourceInputPath);
    const decodedSourceDurationMs = Math.floor(
      (pcm.length * 1000) / ANALYSIS_PCM_RATE,
    );
    const { envelope, frameMs } = onsetEnvelope(pcm);
    const stemActivity = await loadStemActivityProfiles({
      database,
      storage,
      decode,
      temporaryDirectory,
      source,
      sourceBeatGridMs: sourceBeatGrid,
      sourceBeatConfidence: currentBeatConfidence(analysis),
      sourcePcm: pcm,
    });
    const beatGrid = stemActivity.beatGridMs;
    if (!beatGrid) {
      await updateSectionAnalysis(database, job.id, {
        status: "unavailable",
        stage: "insufficient-analysis",
        errorCode: "beat_grid_unavailable",
        errorMessage: "Structural analysis needs a usable source beat grid or a current, confidence-checked isolated-drum grid.",
        analyzedAt: new Date(),
        completedAt: new Date(),
      }, "processing");
      return;
    }
    const candidates = desktopSectionCandidates(
      beatGrid,
      envelope,
      frameMs,
      pcm,
      undefined,
      stemActivity.changes,
      stemActivity.vocalActivity?.activityIntervals,
    );
    if (!candidates) {
      await updateSectionAnalysis(database, job.id, {
        status: "unavailable",
        stage: "insufficient-evidence",
        errorCode: "structural_evidence_invalid",
        errorMessage: "No conservative bar-aligned structural boundary was supported by the source evidence.",
        analyzedAt: new Date(),
        completedAt: new Date(),
      }, "processing");
      return;
    }
    const breakdownCandidates = detectBreakdownCandidates({
      profiles: stemActivity.profiles,
      beatGridMs: beatGrid,
      vocalActivityIntervals: stemActivity.vocalActivity?.activityIntervals ?? [],
    });
    const structurallyEnriched = applyBreakdownCandidates(candidates, breakdownCandidates);
    const formCandidates = stemActivity.vocalPcm
      ? applyFormPredictions(structurallyEnriched, inferFormFromWindows(measureFormWindows(
        pcm,
        stemActivity.vocalPcm,
        beatGrid,
        stemActivity.vocalActivity?.pitchContinuityRuns ?? [],
        stemActivity.vocalActivity?.activityIntervals ?? [],
      )))
      : structurallyEnriched;
    const fingerprintedCandidates = formCandidates.map((candidate) => ({
      ...candidate,
      passageFingerprint: buildPassageFingerprint({
        sourceChecksumSha256: source.checksumSha256,
        startBeatIndex: candidate.startBeatIndex,
        endBeatIndex: candidate.endBeatIndex,
        beatGridMs: beatGrid,
        beatConfidence: stemActivity.beatConfidence,
        envelope,
        frameMs,
        pcm,
        stemActivityProfiles: stemActivity.profiles,
        stemActivityBoundaryChanges: stemActivity.changes,
        vocalActivity: stemActivity.vocalActivity,
        vocalPcm: stemActivity.vocalPcm,
      }),
    }));
    const sections = normalizeSourceSections(
      fingerprintedCandidates,
      beatGrid,
      {
        analysisEngine: DESKTOP_SECTION_ENGINE,
        analysisEngineVersion: DESKTOP_SECTION_ENGINE_VERSION,
        sourceChecksumSha256: source.checksumSha256,
      },
      ({ startBeatIndex, endBeatIndex }) => desktopSectionId(source.id, source.checksumSha256, startBeatIndex, endBeatIndex),
      decodedSourceDurationMs,
    );
    if (!sections.length || !sourceSectionsAreValid(sections, beatGrid, decodedSourceDurationMs)) {
      await updateSectionAnalysis(database, job.id, {
        status: "unavailable",
        stage: "insufficient-evidence",
        errorCode: "structural_evidence_invalid",
        errorMessage: "No valid conservative source sections were produced.",
        analyzedAt: new Date(),
        completedAt: new Date(),
      }, "processing");
      return;
    }
    const witnessedSections = attachSectionGridWitness(sections, {sourceChecksumSha256:source.checksumSha256,
      sourceAnalysisId:analysis.id, sectionAnalysisId:job.id, durationMs:decodedSourceDurationMs,
      confidence:stemActivity.beatConfidence, authority:stemActivity.gridAuthority, beatsMs:beatGrid});
    const analyzedAt = new Date();
    await database.transaction(async (tx) => {
      const [currentJob] = await tx.select().from(sourceSectionAnalyses)
        .where(eq(sourceSectionAnalyses.id, job.id))
        .for("update")
        .limit(1);
      const [currentSource] = await tx.select({ checksumSha256: sourceAssets.checksumSha256 })
        .from(sourceAssets)
        .where(eq(sourceAssets.id, source.id))
        .for("update")
        .limit(1);
      // A newer separation completion can queue a stem-aware refresh while this
      // source-only pass is still running. Do not publish the stale result.
      if (!currentJob || currentJob.status !== "processing" || !currentSource
        || currentSource.checksumSha256 !== source.checksumSha256) return;
      await tx.delete(sourceSections).where(eq(sourceSections.sourceAssetId, source.id));
      await tx.insert(sourceSections).values(
        witnessedSections.map((section) => ({
          ...section,
          projectId: source.projectId,
          sourceAssetId: source.id,
          sourceAnalysisId: analysis.id,
          sourceSectionAnalysisId: job.id,
        })),
      );
      await tx
        .update(sourceSectionAnalyses)
        .set({ status: "complete", stage: "complete", errorCode: null, errorMessage: null, analyzedAt, completedAt: analyzedAt, updatedAt: analyzedAt })
        .where(and(eq(sourceSectionAnalyses.id, job.id), eq(sourceSectionAnalyses.status, "processing")));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 1800) : "Unknown structural analysis failure.";
    await updateSectionAnalysis(database, job.id, {
      status: "failed",
      stage: "failed",
      errorCode: "section_analysis_failed",
      errorMessage: message,
      completedAt: new Date(),
    }, ["preparing", "processing"]);
    throw error;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
