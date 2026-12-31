
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  sourceAnalyses,
  sourceAssets,
  sourceSectionAnalyses,
} from "@workspace/db/waveyardSchema";
import { enqueueSourceSectionAnalysis } from "@workspace/arena/lib/waveyard/queue";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { localWorkerActive } from "@workspace/arena/lib/waveyard/worker-local/broker";
import { DESKTOP_SECTION_ENGINE, DESKTOP_SECTION_ENGINE_VERSION, desktopSectionIdempotencyKey } from "@workspace/arena/lib/waveyard/worker-local/analysis";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    
    const [sectionAnalysis] = await db.select().from(sourceSectionAnalyses).where(eq(sourceSectionAnalyses.id, id)).limit(1);
    if (!sectionAnalysis) return Response.json({ error: "Source section analysis not found." }, { status: 404 });
    await requireProjectRole(user.id, sectionAnalysis.projectId, "editor");
    if (["queued", "preparing", "processing"].includes(sectionAnalysis.status))
      return Response.json({ error: "Structural analysis is already active." }, { status: 409 });
    const [[analysis], [source]] = await Promise.all([
      db.select().from(sourceAnalyses).where(and(eq(sourceAnalyses.id, sectionAnalysis.sourceAnalysisId), eq(sourceAnalyses.projectId, sectionAnalysis.projectId))).limit(1),
      db.select().from(sourceAssets).where(and(eq(sourceAssets.id, sectionAnalysis.sourceAssetId), eq(sourceAssets.projectId, sectionAnalysis.projectId))).limit(1),
    ]);
    if (!analysis || analysis.status !== "complete" || !analysis.beatGrid || !source || source.checksumSha256 !== sectionAnalysis.sourceChecksumSha256
      || analysis.sourceAssetId !== source.id || analysis.sourceChecksumSha256 !== source.checksumSha256)
      return Response.json({ errorCode: "insufficient_analysis", error: "A complete matching source beat analysis is required before structural analysis can retry." }, { status: 422 });
    const [updated] = await db.update(sourceSectionAnalyses).set({
      status: "queued", stage: "queued", errorCode: null, errorMessage: null,
      startedAt: null, analyzedAt: null, completedAt: null, updatedAt: new Date(),
      ...(localWorkerActive() ? {analysisEngine:DESKTOP_SECTION_ENGINE, analysisEngineVersion:DESKTOP_SECTION_ENGINE_VERSION,
        idempotencyKey:desktopSectionIdempotencyKey(source.id)} : {}),
    }).where(and(eq(sourceSectionAnalyses.id, sectionAnalysis.id),
      eq(sourceSectionAnalyses.status, sectionAnalysis.status))).returning();
    if (!updated) return Response.json({error:"Structural analysis changed; refresh the source status."},{status:409});
    // Preserve published sections until the worker's atomic successful
    // replacement. In particular, an unavailable queue cannot erase them.
    try {
      await enqueueSourceSectionAnalysis({
        sourceSectionAnalysisId: updated.id,
        projectId: updated.projectId,
        sourceAssetId: updated.sourceAssetId,
        sourceAnalysisId: updated.sourceAnalysisId,
        analysisEngine: updated.analysisEngine,
        analysisEngineVersion: updated.analysisEngineVersion,
        dispatchKey: randomUUID().replace(/-/g,""),
      });
    } catch (error) {
      await db.update(sourceSectionAnalyses).set(sectionAnalysis.status==="complete" ? {
        status:sectionAnalysis.status, stage:sectionAnalysis.stage, errorCode:sectionAnalysis.errorCode,
        errorMessage:sectionAnalysis.errorMessage, startedAt:sectionAnalysis.startedAt, analyzedAt:sectionAnalysis.analyzedAt,
        completedAt:sectionAnalysis.completedAt, analysisEngine:sectionAnalysis.analysisEngine,
        analysisEngineVersion:sectionAnalysis.analysisEngineVersion,idempotencyKey:sectionAnalysis.idempotencyKey,updatedAt:new Date(),
      } : { status: "failed", stage: "queue-unavailable", errorCode: "queue_unavailable", errorMessage: error instanceof Error ? error.message.slice(0, 1000) : "Section queue is unavailable.", completedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(sourceSectionAnalyses.id,updated.id),eq(sourceSectionAnalyses.status,"queued")));
      return Response.json({ error: "The worker queue is unavailable; existing source sections were not deleted." }, { status: 503 });
    }
    return Response.json({ sectionAnalysis: updated });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("source section analysis retry failed", error);
    return Response.json({ error: "Could not retry source section analysis." }, { status: 500 });
  }
}
