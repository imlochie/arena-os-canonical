/**
 * Local source-analysis job handler — a faithful port of the worker's
 * processSourceAnalysis (waveyard-worker/apps/worker/src/analysis.ts),
 * substituting the arena-js-dsp engine for the Python numpy engine. The
 * durable row, payload validation, lifecycle statuses, null-for-unknown
 * semantics, and downstream section provisioning all match the worker.
 */

import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/node-postgres";

import { db } from "@workspace/db";
import { sourceAnalyses, sourceAssets, sourceSectionAnalyses, sourceSections, stemAssets, vocalAnalyses } from "@workspace/db/waveyardSchema";
import { getStorage } from "@workspace/arena/lib/waveyard/storage";
import { enqueueSourceSectionAnalysis, enqueueVocalAnalysis } from "@workspace/arena/lib/waveyard/queue";
import type { SourceAnalysisJobPayload, VocalAnalysisJobPayload } from "@workspace/arena/lib/waveyard/types";
import { usableBeatGrid } from "@workspace/arena/lib/waveyard/types/beat-grid";
import { DESKTOP_SECTION_ENGINE, DESKTOP_SECTION_ENGINE_VERSION } from "../types/analysis-provenance";
import { LOCAL_VOCAL_ANALYSIS_ENGINE, LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION, vocalAnalysisIdempotencyKey } from "../types/vocal-analysis";
import {
  ANALYSIS_PCM_RATE,
  DESKTOP_ANALYSIS_ENGINE,
  DESKTOP_ANALYSIS_ENGINE_VERSION,
  analysePcm,
  beatConfidenceFromGrid,
  decodeMonoPcm,
  normaliseDecodedBeatGrid,
} from "./analysis-engine";
import { SESSION_MIN_DOWNBEAT_CONFIDENCE } from "../session-dj-controls";

export { DESKTOP_SECTION_ENGINE, DESKTOP_SECTION_ENGINE_VERSION } from "../types/analysis-provenance";

function parseBeatGrid(value: string | null) {
  if (!value) return null;
  try {
    return usableBeatGrid(JSON.parse(value));
  } catch {
    return null;
  }
}

async function updateJob(
  id: string,
  patch: Partial<typeof sourceAnalyses.$inferInsert>,
  expectedSourceChecksumSha256?: string,
) {
  await db.update(sourceAnalyses)
    .set({ ...patch, updatedAt: new Date() })
    .where(expectedSourceChecksumSha256 === undefined
      ? eq(sourceAnalyses.id, id)
      : and(
        eq(sourceAnalyses.id, id),
        eq(sourceAnalyses.sourceChecksumSha256, expectedSourceChecksumSha256),
      ));
}

export function desktopSectionIdempotencyKey(sourceAssetId: string) {
  return `sections:${sourceAssetId}:${DESKTOP_SECTION_ENGINE}:${DESKTOP_SECTION_ENGINE_VERSION}`;
}

/**
 * Port of the worker's provisionSourceSectionAnalysis, scoped to the desktop
 * structure engine. Creates/refreshes the durable section-analysis row and
 * enqueues it; a queue outage marks that row failed without failing the
 * completed parent analysis.
 */
export async function provisionDesktopSectionAnalysis(
  analysis: typeof sourceAnalyses.$inferSelect,
  source: typeof sourceAssets.$inferSelect,
  options: {
    database?: ReturnType<typeof drizzle>;
    dispatchKey?: string;
    enqueue?: typeof enqueueSourceSectionAnalysis;
  } = {},
) {
  const database = options.database ?? db;
  const beatGrid = parseBeatGrid(analysis.beatGrid);
  const unavailable = analysis.status !== "complete" || !beatGrid;
  const now = new Date();
  const [row] = await database
    .insert(sourceSectionAnalyses)
    .values({
      projectId: source.projectId,
      sourceAssetId: source.id,
      sourceAnalysisId: analysis.id,
      status: unavailable ? "unavailable" : "queued",
      stage: unavailable ? "insufficient-analysis" : "queued",
      attempts: 0,
      idempotencyKey: desktopSectionIdempotencyKey(source.id),
      analysisEngine: DESKTOP_SECTION_ENGINE,
      analysisEngineVersion: DESKTOP_SECTION_ENGINE_VERSION,
      sourceChecksumSha256: source.checksumSha256,
      errorCode: unavailable ? "insufficient_analysis" : null,
      errorMessage: unavailable ? "Structural analysis requires a complete usable source beat grid." : null,
      startedAt: null,
      analyzedAt: null,
      completedAt: unavailable ? now : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: sourceSectionAnalyses.sourceAssetId,
      set: {
        sourceAnalysisId: analysis.id,
        idempotencyKey: desktopSectionIdempotencyKey(source.id),
        status: unavailable ? "unavailable" : "queued",
        stage: unavailable ? "insufficient-analysis" : "queued",
        attempts: 0,
        analysisEngine: DESKTOP_SECTION_ENGINE,
        analysisEngineVersion: DESKTOP_SECTION_ENGINE_VERSION,
        sourceChecksumSha256: source.checksumSha256,
        errorCode: unavailable ? "insufficient_analysis" : null,
        errorMessage: unavailable ? "Structural analysis requires a complete usable source beat grid." : null,
        startedAt: null,
        analyzedAt: null,
        completedAt: unavailable ? now : null,
        updatedAt: now,
      },
    })
    .returning();
  await database.delete(sourceSections).where(eq(sourceSections.sourceAssetId, source.id));
  if (unavailable) return row;
  try {
    await (options.enqueue ?? enqueueSourceSectionAnalysis)({
      sourceSectionAnalysisId: row.id,
      projectId: source.projectId,
      sourceAssetId: source.id,
      sourceAnalysisId: analysis.id,
      analysisEngine: DESKTOP_SECTION_ENGINE,
      analysisEngineVersion: DESKTOP_SECTION_ENGINE_VERSION,
      ...(options.dispatchKey ? { dispatchKey: options.dispatchKey } : {}),
    });
  } catch (error) {
    await database
      .update(sourceSectionAnalyses)
      .set({
        status: "failed",
        stage: "queue-unavailable",
        errorCode: "queue_unavailable",
        errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "Section queue is unavailable.",
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(sourceSectionAnalyses.id, row.id));
  }
  return row;
}

/** Queue source- and stem-bound vocal activity and pitch analysis after publication. */
export async function provisionDesktopVocalAnalysis(
  source: typeof sourceAssets.$inferSelect,
  stem: typeof stemAssets.$inferSelect,
  options: {
    database?: ReturnType<typeof drizzle>;
    enqueue?: (payload: VocalAnalysisJobPayload) => Promise<unknown>;
  } = {},
) {
  const database = options.database ?? db;
  if (stem.projectId !== source.projectId || stem.sourceAssetId !== source.id || stem.stemType !== "vocals") return null;

  const [created] = await database.insert(vocalAnalyses).values({
    projectId: source.projectId,
    sourceAssetId: source.id,
    stemAssetId: stem.id,
    status: "queued",
    stage: "queued",
    idempotencyKey: vocalAnalysisIdempotencyKey(
      stem.id,
      LOCAL_VOCAL_ANALYSIS_ENGINE,
      LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
    ),
    analysisEngine: LOCAL_VOCAL_ANALYSIS_ENGINE,
    analysisEngineVersion: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: source.checksumSha256,
    stemChecksumSha256: stem.checksumSha256,
  }).onConflictDoNothing({ target: vocalAnalyses.stemAssetId }).returning();
  let [analysis] = created
    ? [created]
    : await database.select().from(vocalAnalyses).where(eq(vocalAnalyses.stemAssetId, stem.id)).limit(1);
  if (!analysis
    || analysis.projectId !== source.projectId
    || analysis.sourceAssetId !== source.id
    || analysis.sourceChecksumSha256 !== source.checksumSha256
    || analysis.stemChecksumSha256 !== stem.checksumSha256) return analysis ?? null;

  let shouldQueue = Boolean(created);
  if (!created && analysis.analysisEngine === LOCAL_VOCAL_ANALYSIS_ENGINE
    && analysis.analysisEngineVersion !== LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION
    && analysis.status !== "cancelled") {
    const previousVersion = analysis.analysisEngineVersion;
    const previousStatus = analysis.status;
    const [upgraded] = await database.update(vocalAnalyses).set({
      status: "queued",
      stage: "queued",
      attempts: 0,
      idempotencyKey: vocalAnalysisIdempotencyKey(
        stem.id,
        LOCAL_VOCAL_ANALYSIS_ENGINE,
        LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
      ),
      analysisEngineVersion: LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,
      errorCode: null,
      errorMessage: null,
      startedAt: null,
      analyzedAt: null,
      completedAt: null,
      updatedAt: new Date(),
    }).where(and(
      eq(vocalAnalyses.id, analysis.id),
      eq(vocalAnalyses.status, previousStatus),
      eq(vocalAnalyses.analysisEngine, LOCAL_VOCAL_ANALYSIS_ENGINE),
      eq(vocalAnalyses.analysisEngineVersion, previousVersion),
      eq(vocalAnalyses.sourceChecksumSha256, source.checksumSha256),
      eq(vocalAnalyses.stemChecksumSha256, stem.checksumSha256),
    )).returning();
    if (upgraded) {
      analysis = upgraded;
      shouldQueue = true;
    } else {
      [analysis] = await database.select().from(vocalAnalyses).where(eq(vocalAnalyses.stemAssetId, stem.id)).limit(1);
    }
  }
  if (!analysis
    || analysis.analysisEngine !== LOCAL_VOCAL_ANALYSIS_ENGINE
    || analysis.analysisEngineVersion !== LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION) return analysis ?? null;
  if (!created && analysis.status === "failed") {
    const [requeued] = await database.update(vocalAnalyses).set({
      status: "queued",
      stage: "queued",
      errorCode: null,
      errorMessage: null,
      completedAt: null,
      updatedAt: new Date(),
    }).where(and(
      eq(vocalAnalyses.id, analysis.id),
      eq(vocalAnalyses.status, "failed"),
      eq(vocalAnalyses.sourceChecksumSha256, source.checksumSha256),
      eq(vocalAnalyses.stemChecksumSha256, stem.checksumSha256),
    )).returning({ id: vocalAnalyses.id });
    shouldQueue = Boolean(requeued);
  }
  if (!shouldQueue) return analysis;

  try {
    await (options.enqueue ?? enqueueVocalAnalysis)({
      vocalAnalysisId: analysis.id,
      projectId: analysis.projectId,
      sourceAssetId: analysis.sourceAssetId,
      stemAssetId: analysis.stemAssetId,
      analysisEngine: analysis.analysisEngine,
      analysisEngineVersion: analysis.analysisEngineVersion,
    });
    return analysis;
  } catch (error) {
    await database.update(vocalAnalyses).set({
      status: "failed",
      stage: "queue-unavailable",
      errorCode: "queue_unavailable",
      errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "Vocal-analysis queue is unavailable.",
      completedAt: new Date(),
      updatedAt: new Date(),
    }).where(and(
      eq(vocalAnalyses.id, analysis.id),
      eq(vocalAnalyses.status, "queued"),
      eq(vocalAnalyses.sourceChecksumSha256, source.checksumSha256),
      eq(vocalAnalyses.stemChecksumSha256, stem.checksumSha256),
    ));
    console.warn("could not queue Waveyard vocal timing analysis", error);
    return null;
  }
}

/** Local musical analysis over the original source audio. */
export async function handleSourceAnalysisJob(payloadInput: Record<string, unknown>): Promise<void> {
  const payload = payloadInput as unknown as SourceAnalysisJobPayload;
  const [job] = await db.select().from(sourceAnalyses).where(eq(sourceAnalyses.id, payload.sourceAnalysisId)).limit(1);
  if (!job || job.status === "complete" || job.status === "cancelled") return;
  const invalidPayload =
    job.projectId !== payload.projectId ||
    job.sourceAssetId !== payload.sourceAssetId ||
    job.analysisEngine !== payload.analysisEngine ||
    job.analysisEngineVersion !== payload.analysisEngineVersion;
  if (invalidPayload) {
    await updateJob(job.id, {
      status: "failed",
      stage: "failed",
      errorCode: "invalid_payload",
      analysisError: "Analysis queue payload does not match its durable source target.",
      completedAt: new Date(),
    }, job.sourceChecksumSha256);
    throw new Error("Analysis payload does not match its durable source target.");
  }

  const [source] = await db
    .select()
    .from(sourceAssets)
    .where(and(eq(sourceAssets.id, payload.sourceAssetId), eq(sourceAssets.projectId, payload.projectId)))
    .limit(1);
  if (!source || source.checksumSha256 !== job.sourceChecksumSha256) {
    await updateJob(job.id, {
      status: "failed",
      stage: "failed",
      errorCode: source ? "source_changed" : "source_missing",
      analysisError: source ? "Source checksum no longer matches analysis provenance." : "Authorized source asset is missing.",
      completedAt: new Date(),
    }, job.sourceChecksumSha256);
    throw new Error("Authorized source asset is unavailable for analysis.");
  }

  const temporaryDirectory = await mkdtemp(join(tmpdir(), "arena-analysis-"));
  const inputPath = join(temporaryDirectory, "source-input");
  try {
    await updateJob(job.id, {
      status: "preparing",
      stage: "preparing",
      startedAt: new Date(),
      attempts: (job.attempts ?? 0) + 1,
      analysisError: null,
      errorCode: null,
      completedAt: null,
    }, job.sourceChecksumSha256);
    await getStorage().getToFile(source.storageKey, inputPath);
    await updateJob(job.id, { status: "processing", stage: "analyzing" }, job.sourceChecksumSha256);

    // arena-js-dsp: real DSP over decoded PCM; unavailable evidence stays null.
    const pcm = await decodeMonoPcm(inputPath);
    if (pcm.length < 22_050) throw new Error("Audio is too short for musical analysis.");
    const raw = analysePcm(pcm);
    const decodedDurationSeconds = pcm.length / ANALYSIS_PCM_RATE;
    const beatGridMs = raw.beatGridMs == null ? null : normaliseDecodedBeatGrid(raw.beatGridMs, source.durationSeconds, decodedDurationSeconds);
    if (raw.beatGridMs != null && beatGridMs === null)
      throw new Error("Desktop analysis produced an invalid beat grid for this source.");
    const beatConfidence = beatGridMs == null
      ? raw.beatConfidence
      : beatConfidenceFromGrid(raw.bpmConfidence, beatGridMs, raw.beatConfidence);
    if (!beatGridMs && beatConfidence !== null)
      throw new Error("Desktop analysis reported beat confidence without a beat grid.");
    let downbeatGridMs = raw.downbeatGridMs === null
      ? null
      : normaliseDecodedBeatGrid(raw.downbeatGridMs, source.durationSeconds, decodedDurationSeconds);
    if (raw.downbeatGridMs !== null && downbeatGridMs === null) {
      throw new Error("Desktop analysis produced an invalid downbeat grid for this source.");
    }
    if (downbeatGridMs !== null) {
      const beatIndexes = downbeatGridMs.map((downbeat) => beatGridMs?.indexOf(downbeat) ?? -1);
      if (
        beatIndexes.some((index) => index < 0)
        || beatIndexes.some((index, offset) => offset > 0 && index - beatIndexes[offset - 1]! !== 4)
      ) throw new Error("Desktop analysis downbeats do not follow a consistent four-beat phase.");
    }
    if (
      raw.downbeatConfidence !== null
      && (!Number.isFinite(raw.downbeatConfidence) || raw.downbeatConfidence < 0 || raw.downbeatConfidence > 1)
    ) throw new Error("Desktop analysis reported invalid downbeat confidence.");
    const downbeatConfidence = raw.downbeatConfidence === null
      ? null
      : Math.min(raw.downbeatConfidence, beatConfidence ?? 0);
    if ((downbeatConfidence ?? 0) < SESSION_MIN_DOWNBEAT_CONFIDENCE) downbeatGridMs = null;
    const analyzedAt = new Date();

    const completed = await db.transaction(async (tx) => {
      const [currentSource] = await tx.select({ checksumSha256: sourceAssets.checksumSha256 })
        .from(sourceAssets)
        .where(and(eq(sourceAssets.id, payload.sourceAssetId), eq(sourceAssets.projectId, payload.projectId)))
        .for("update")
        .limit(1);
      if (!currentSource || currentSource.checksumSha256 !== job.sourceChecksumSha256) return false;
      const [updated] = await tx.update(sourceAnalyses).set({
        status: "complete",
        stage: "complete",
        analysisEngine: DESKTOP_ANALYSIS_ENGINE,
        analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
        bpm: raw.bpm,
        bpmConfidence: raw.bpmConfidence,
        musicalKey: raw.musicalKey,
        keyConfidence: raw.keyConfidence,
        beatGrid: beatGridMs ? JSON.stringify(beatGridMs) : null,
        beatConfidence,
        downbeatGrid: downbeatGridMs ? JSON.stringify(downbeatGridMs) : null,
        downbeatConfidence,
        analysisError: null,
        errorCode: null,
        analyzedAt,
        completedAt: analyzedAt,
        updatedAt: analyzedAt,
      }).where(and(
        eq(sourceAnalyses.id, job.id),
        eq(sourceAnalyses.sourceChecksumSha256, job.sourceChecksumSha256),
      )).returning({ id: sourceAnalyses.id });
      return updated !== undefined;
    });
    if (!completed) return;
    // Downstream structural work is isolated metadata: a queue outage must
    // never turn a completed BPM/key/beat analysis into a failed analysis.
    await provisionDesktopSectionAnalysis({ ...job, status: "complete", beatGrid: beatGridMs ? JSON.stringify(beatGridMs) : null }, source).catch(
      (sectionError) => console.error("could not provision desktop section analysis", sectionError),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 1800) : "Unknown musical analysis failure.";
    await updateJob(job.id, {
      status: "failed",
      stage: "failed",
      errorCode: "analysis_failed",
      analysisError: message,
      bpm: null,
      bpmConfidence: null,
      musicalKey: null,
      keyConfidence: null,
      beatGrid: null,
      beatConfidence: null,
      downbeatGrid: null,
      downbeatConfidence: null,
      analyzedAt: null,
      completedAt: new Date(),
    }, job.sourceChecksumSha256);
    const [sourceRow] = await db.select().from(sourceAssets).where(eq(sourceAssets.id, job.sourceAssetId)).limit(1);
    if (sourceRow)
      await provisionDesktopSectionAnalysis({ ...job, status: "failed", beatGrid: null }, sourceRow).catch((sectionError) =>
        console.error("could not record unavailable desktop section analysis", sectionError),
      );
    throw error;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
