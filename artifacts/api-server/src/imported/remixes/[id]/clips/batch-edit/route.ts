import { isUuid } from "@workspace/arena/lib/api/ids";

import { desc, eq, inArray } from "drizzle-orm";
import {
  MAX_CLIPS_PER_TRACK,
  SOURCE_DURATION_ROUNDING_TOLERANCE_MS,
  clipWindowIsValid,
  duplicateEditableClips,
  hasClipCapacity,
  moveEditableClips,
  tempoRatioForBpm,
} from "@workspace/arena/lib/waveyard/types";
import { db } from "@workspace/db";
import {
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  sourceAnalyses,
  stemAssets,
} from "@workspace/db/waveyardSchema";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { crossfadeError, type RemixClipInput } from "@workspace/arena/lib/waveyard/remix";
import { barMs, beatMs, type MusicalTiming } from "@workspace/arena/lib/waveyard/timing";
import { bindChopSequencerClipToTimeline } from "@workspace/arena/lib/waveyard/studio/vocal-chops";

import { refineFittedVocal } from "./refine-fitted-vocal";

const operations = new Set(["move", "nudge", "duplicate", "delete", "refine-preview", "refine-apply", "refine-suggest", "split-preview", "split-apply"]);
type Operation = "move" | "nudge" | "duplicate" | "delete" | "refine-preview" | "refine-apply" | "refine-suggest" | "split-preview" | "split-apply";

function numberInput(value: unknown) {
  if (value === null || value === "" || typeof value === "boolean" || typeof value === "object") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function editable(clip: typeof remixClips.$inferSelect) {
  return {
    id: clip.id,
    stemAssetId: clip.stemAssetId,
    timelineStartMs: clip.timelineStartMs,
    durationMs: clip.durationMs,
    sourceOffsetMs: clip.sourceOffsetMs,
    gain: clip.gain,
    fadeInMs: clip.fadeInMs,
    fadeOutMs: clip.fadeOutMs,
    tempoSyncEnabled: clip.tempoSyncEnabled,
    keySyncEnabled: clip.keySyncEnabled,
    pitchShiftSemitones: clip.pitchShiftSemitones,
    sourceRate: clip.sourceRate,
    beatSnapEnabled: clip.beatSnapEnabled,
    chopStepIndex: clip.chopStepIndex,
    chopSampleDurationMs: clip.chopSampleDurationMs,
  };
}

function values(clip: RemixClipInput & { id?: string }) {
  return {
    stemAssetId: clip.stemAssetId,
    timelineStartMs: clip.timelineStartMs,
    durationMs: clip.durationMs,
    sourceOffsetMs: clip.sourceOffsetMs,
    gain: clip.gain,
    fadeInMs: clip.fadeInMs,
    fadeOutMs: clip.fadeOutMs,
    tempoSyncEnabled: clip.tempoSyncEnabled,
    keySyncEnabled: clip.keySyncEnabled,
    pitchShiftSemitones: clip.pitchShiftSemitones ?? null,
    sourceRate: clip.sourceRate ?? null,
    beatSnapEnabled: clip.beatSnapEnabled,
    chopStepIndex: clip.chopStepIndex ?? null,
    chopSampleDurationMs: clip.chopSampleDurationMs ?? null,
    updatedAt: new Date(),
  };
}

type CrossfadeAddition = { remixTrackId: string; clip: RemixClipInput };

function crossfadeMessageForCandidateTracks(
  current: Array<typeof remixClips.$inferSelect>,
  replacements = new Map<string, RemixClipInput>(),
  removedIds = new Set<string>(),
  additions: CrossfadeAddition[] = [],
) {
  const byTrackId = new Map<string, RemixClipInput[]>();
  const add = (trackId: string, clip: RemixClipInput) => {
    byTrackId.set(trackId, [...(byTrackId.get(trackId) ?? []), clip]);
  };
  for (const clip of current) {
    if (removedIds.has(clip.id)) continue;
    add(clip.remixTrackId, replacements.get(clip.id) ?? editable(clip));
  }
  for (const addition of additions) add(addition.remixTrackId, addition.clip);
  return [...byTrackId.values()]
    .map((clips) => crossfadeError({ clips }))
    .find(Boolean) ?? null;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    const body = await request.json().catch(() => ({}));
    const operation = String(body.operation ?? "") as Operation;
    const rawClipIds: unknown[] = Array.isArray(body.clipIds) ? body.clipIds as unknown[] : [];
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const clipIds = [...new Set(rawClipIds.filter((clipId): clipId is string => typeof clipId === "string" && UUID_RE.test(clipId)))];
    if (!operations.has(operation) || !clipIds.length)
      return Response.json({ error: "A supported group operation and one or more clips are required." }, { status: 400 });
    
    const [remix] = await db.select().from(remixSessions).where(eq(remixSessions.id, id)).limit(1);
    if (!remix) return Response.json({ error: "Remix session not found." }, { status: 404 });
    await requireProjectRole(user.id, remix.projectId, "editor");
    if (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 1)
      return Response.json({error:"A current arrangement version is required.",code:"REMIX_VERSION_REQUIRED"},{status:400});
    return await db.transaction(async (tx) => {
    // Same lock order as PUT and version restore: claim the session before
    // reading or modifying clip rows. Never copy an old plan into new geometry.
    const [locked] = await tx.select().from(remixSessions).where(eq(remixSessions.id,id)).for("update").limit(1);
    if (!locked || locked.version !== body.expectedVersion)
      return Response.json({error:"Another Studio edit was saved first. Reload before editing.",code:"REMIX_VERSION_CONFLICT"},{status:409});
    if (locked.projectId !== remix.projectId)
      return Response.json({error:"The arrangement changed projects."},{status:409});
    if(operation==="refine-preview"||operation==="refine-apply"||operation==="refine-suggest"||operation==="split-preview"||operation==="split-apply")return refineFittedVocal(tx,locked,user.id,clipIds,body);
    const [latest] = await tx.select({snapshot:remixVersions.snapshot}).from(remixVersions)
      .where(eq(remixVersions.remixSessionId,id)).orderBy(desc(remixVersions.createdAt)).limit(1);
    if (latest) {
      let plan:unknown;
      try { plan = JSON.parse(latest.snapshot)?.mashupPlan; }
      catch { return Response.json({error:"The saved timing plan could not be verified."},{status:422}); }
      if (plan !== undefined && plan !== null && (typeof plan !== "object" || Array.isArray(plan)))
        return Response.json({error:"The saved timing plan could not be verified."},{status:422});
      if (plan !== undefined && plan !== null && typeof plan === "object" && !Array.isArray(plan)) {
        const bindings = (plan as Record<string,unknown>).clipTimingMaps;
        if (bindings !== undefined && (!Array.isArray(bindings) || bindings.some(m=>!m || typeof m!=="object" || typeof m.clipId!=="string")))
          return Response.json({error:"The saved timing bindings could not be verified."},{status:422});
        if (Array.isArray(bindings) && bindings.some(m=>clipIds.includes(m.clipId)))
          return Response.json({error:"This clip has a saved musical fit. Use a verified refinement rather than discarding its timing map.",code:"FITTED_CLIP_REFINEMENT_REQUIRED"},{status:422});
      }
    }
    const selectedRows = await tx.select().from(remixClips).where(inArray(remixClips.id, clipIds));
    if (selectedRows.length !== clipIds.length)
      return Response.json({ error: "One or more selected clips do not exist." }, { status: 404 });
    // Preserve the browser's selection order for deterministic UI reconciliation.
    const selectedById = new Map(selectedRows.map((clip) => [clip.id, clip]));
    const selected = clipIds.map((clipId) => selectedById.get(clipId)!);
    const trackIds = [...new Set(selected.map((clip) => clip.remixTrackId))];
    const tracks = await tx.select().from(remixTracks).where(inArray(remixTracks.id, trackIds));
    if (tracks.length !== trackIds.length || tracks.some((track) => track.remixSessionId !== locked.id))
      return Response.json({ error: "One or more clips are outside this remix session." }, { status: 403 });
    const stems = await tx.select().from(stemAssets).where(inArray(stemAssets.id, [...new Set(selected.map((clip) => clip.stemAssetId))]));
    if (stems.length !== new Set(selected.map((clip) => clip.stemAssetId)).size || stems.some((stem) => stem.projectId !== locked.projectId))
      return Response.json({ error: "A selected clip references a source outside this project." }, { status: 403 });
    const analyses = stems.length
      ? await tx.select().from(sourceAnalyses).where(inArray(sourceAnalyses.sourceAssetId, [...new Set(stems.map((stem) => stem.sourceAssetId))]))
      : [];
    const stemById = new Map(stems.map((stem) => [stem.id, stem]));
    const analysisBySourceId = new Map(analyses.map((analysis) => [analysis.sourceAssetId, analysis]));
    for (const clip of selected) {
      const stem = stemById.get(clip.stemAssetId)!;
      const analysis = analysisBySourceId.get(stem.sourceAssetId);
      const ratio = clip.sourceRate !== null
        ? clip.sourceRate
        : clip.tempoSyncEnabled
          ? tempoRatioForBpm(locked.tempoBpm, analysis?.status === "complete" && analysis.projectId === locked.projectId ? analysis.bpm ?? Number.NaN : Number.NaN)
        : 1;
      if (!ratio || !clipWindowIsValid(
        editable(clip),
        Math.round(stem.durationSeconds * 1000),
        ratio,
        SOURCE_DURATION_ROUNDING_TOLERANCE_MS,
      ))
        return Response.json({ error: "A selected clip has an invalid immutable source window." }, { status: 422 });
    }
    const timing: MusicalTiming = {
      tempoBpm: locked.tempoBpm,
      timeSignatureNumerator: locked.timeSignatureNumerator,
      timeSignatureDenominator: locked.timeSignatureDenominator,
      gridDivision: locked.gridDivision as MusicalTiming["gridDivision"],
      snapEnabled: locked.snapEnabled,
    };
    const allOnTracks = await tx
      .select()
      .from(remixClips)
      .where(inArray(remixClips.remixTrackId, trackIds));
    let updated: ReturnType<typeof editable>[] = [];
    let created: ReturnType<typeof editable>[] = [];
    if (operation === "move" || operation === "nudge") {
      const delta = operation === "move"
        ? numberInput(body.timelineDeltaMs)
        : (() => {
            const direction = body.direction === -1 || body.direction === "back" ? -1 : 1;
            const amount = body.amount === "10ms" ? 10
              : body.amount === "beat" ? beatMs(timing)
                : body.amount === "bar" ? barMs(timing) : 1;
            return direction * Math.round(amount);
          })();
      const moved = delta === null ? null : moveEditableClips(selected.map(editable), delta);
      if (!moved)
        return Response.json({ error: "This group move would exceed the arrangement timeline." }, { status: 422 });
      const trackNameById = new Map(tracks.map((track) => [track.id, track.name]));
      const trackByClipId = new Map(selected.map((clip) => [clip.id, clip.remixTrackId]));
      const movedWithChop = moved.map((clip) => bindChopSequencerClipToTimeline(
        clip,
        trackNameById.get(trackByClipId.get(clip.id!) ?? "") ?? "",
        locked.tempoBpm,
      ));
      const crossfadeMessage = crossfadeMessageForCandidateTracks(
        allOnTracks,
        new Map(movedWithChop.map((clip) => [clip.id!, clip])),
      );
      if (crossfadeMessage)
        return Response.json({ error: crossfadeMessage }, { status: 422 });
      const result = await Promise.all(movedWithChop.map(async (clip) => {
          const [row] = await tx.update(remixClips).set(values(clip)).where(eq(remixClips.id, clip.id!)).returning();
          return row;
        }));
        await tx.update(remixSessions).set({ version: locked.version + 1, updatedAt: new Date() }).where(eq(remixSessions.id, locked.id));
      updated = result.map(editable);
    } else if (operation === "duplicate") {
      const offset = body.timelineOffsetMs === undefined ? undefined : numberInput(body.timelineOffsetMs);
      if (body.timelineOffsetMs !== undefined && offset === null)
        return Response.json({ error: "Duplicate offset must be finite." }, { status: 400 });
      const duplicates = duplicateEditableClips(selected.map(editable), offset ?? undefined);
      if (!duplicates)
        return Response.json({ error: "Duplicate placement would exceed the arrangement timeline." }, { status: 422 });
      const trackNameById = new Map(tracks.map((track) => [track.id, track.name]));
      const duplicatesWithChop = duplicates.map((clip, index) => bindChopSequencerClipToTimeline(
        clip,
        trackNameById.get(selected[index]!.remixTrackId) ?? "",
        locked.tempoBpm,
      ));
      const selectedPerTrack = new Map<string, number>();
      for (const clip of selected) selectedPerTrack.set(clip.remixTrackId, (selectedPerTrack.get(clip.remixTrackId) ?? 0) + 1);
      if ([...selectedPerTrack].some(([trackId, additions]) => !hasClipCapacity(allOnTracks.filter((clip) => clip.remixTrackId === trackId).length, additions, MAX_CLIPS_PER_TRACK)))
        return Response.json({ error: `A selected track would exceed the ${MAX_CLIPS_PER_TRACK}-clip limit.` }, { status: 422 });
      const crossfadeMessage = crossfadeMessageForCandidateTracks(
        allOnTracks,
        undefined,
        undefined,
        duplicatesWithChop.map((clip, index) => ({
          remixTrackId: selected[index].remixTrackId,
          clip,
        })),
      );
      if (crossfadeMessage)
        return Response.json({ error: crossfadeMessage }, { status: 422 });
      const rows = await Promise.all(duplicatesWithChop.map(async (clip, index) => {
          const [row] = await tx.insert(remixClips).values({ remixTrackId: selected[index].remixTrackId, ...values(clip) }).returning();
          return row;
        }));
        await tx.update(remixSessions).set({ version: locked.version + 1, updatedAt: new Date() }).where(eq(remixSessions.id, locked.id));
      created = rows.map(editable);
    } else {
      const crossfadeMessage = crossfadeMessageForCandidateTracks(
        allOnTracks,
        undefined,
        new Set(clipIds),
      );
      if (crossfadeMessage)
        return Response.json({ error: crossfadeMessage }, { status: 422 });
      await tx.delete(remixClips).where(inArray(remixClips.id, clipIds));
        await tx.update(remixSessions).set({ version: locked.version + 1, updatedAt: new Date() }).where(eq(remixSessions.id, locked.id));
    }
    return Response.json({
      operation,
      clips: operation === "duplicate" ? created : updated,
      removedClipIds: operation === "delete" ? clipIds : [],
      version: locked.version + 1,
    });
    });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("arrangement group edit failed", error);
    return Response.json({ error: "Could not apply the group clip edit." }, { status: 500 });
  }
}
