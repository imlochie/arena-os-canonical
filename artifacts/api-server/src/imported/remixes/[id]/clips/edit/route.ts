import { isUuid } from "@workspace/arena/lib/api/ids";

import { desc,eq } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  sourceAnalyses,
  stemAssets,
} from "@workspace/db/waveyardSchema";
import {
  MAX_CLIPS_PER_TRACK,
  SOURCE_DURATION_ROUNDING_TOLERANCE_MS,
  clipWindowIsValid,
  moveClipTimeline,
  nearestBeat,
  slipClipSource,
  splitEditableClip,
  tempoRatioForBpm,
  trimClipLeftBy,
  trimClipRightBy,
} from "@workspace/arena/lib/waveyard/types";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { crossfadeError, type RemixClipInput } from "@workspace/arena/lib/waveyard/remix";
import { barMs, beatMs, snapTimelineMs, type MusicalTiming } from "@workspace/arena/lib/waveyard/timing";
import { bindChopSequencerClipToTimeline, CHOP_SEQUENCER_TRACK_NAME } from "@workspace/arena/lib/waveyard/studio/vocal-chops";

const operations = new Set(["move", "nudge", "trim-left", "trim-right", "slip", "duplicate", "split"]);
type Operation = "move" | "nudge" | "trim-left" | "trim-right" | "slip" | "duplicate" | "split";

function asFinite(value: unknown) {
  if (value === null || value === "" || typeof value === "boolean" || typeof value === "object") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function clipValues(clip: typeof remixClips.$inferSelect) {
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
    pitchShiftSemitones: clip.pitchShiftSemitones,
    sourceRate: clip.sourceRate,
    beatSnapEnabled: clip.beatSnapEnabled,
    chopStepIndex: clip.chopStepIndex,
    chopSampleDurationMs: clip.chopSampleDurationMs,
  };
}

function persistedValues(clip: RemixClipInput) {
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    const clipId = String(body.clipId ?? "");
    if (!operations.has(operation) || !clipId)
      return Response.json({ error: "A supported edit operation and clip are required." }, { status: 400 });
    
    const [discovered] = await db.select().from(remixSessions).where(eq(remixSessions.id, id)).limit(1);
    if (!discovered) return Response.json({ error: "Remix session not found." }, { status: 404 });
    await requireProjectRole(user.id, discovered.projectId, "editor");
    if (!UUID_RE.test(clipId))
      return Response.json({ error: "Clip not found." }, { status: 404 });
    return await db.transaction(async (tx)=>{
    const [remix]=await tx.select().from(remixSessions).where(eq(remixSessions.id,id)).for("update").limit(1);
    if(!remix||remix.projectId!==discovered.projectId)return Response.json({error:"Remix session changed."},{status:409});
    if(body.expectedVersion!==undefined&&(!Number.isSafeInteger(body.expectedVersion)||body.expectedVersion!==remix.version))
      return Response.json({error:"Another Studio edit was saved first. Reload before editing.",code:"REMIX_VERSION_CONFLICT"},{status:409});
    const [latest]=await tx.select({snapshot:remixVersions.snapshot}).from(remixVersions).where(eq(remixVersions.remixSessionId,id)).orderBy(desc(remixVersions.createdAt)).limit(1);
    if(latest){
      let plan:unknown;
      try{plan=JSON.parse(latest.snapshot)?.mashupPlan;}catch{return Response.json({error:"The saved timing plan could not be verified."},{status:422});}
      if(plan!==null&&plan!==undefined){
       if(typeof plan!=="object"||Array.isArray(plan))return Response.json({error:"The saved timing plan could not be verified."},{status:422});
       const maps=(plan as Record<string,unknown>).clipTimingMaps;
       if(maps!==undefined&&(!Array.isArray(maps)||maps.some(m=>!m||typeof m!=="object"||typeof m.clipId!=="string")))return Response.json({error:"The saved timing bindings could not be verified."},{status:422});
       if(Array.isArray(maps)&&maps.some(m=>m.clipId===clipId))return Response.json({error:"This clip has a saved musical fit. Use Draft timing to cut or place it without discarding the fit.",code:"FITTED_CLIP_REFINEMENT_REQUIRED"},{status:422});
      }
    }
    const [clip] = await tx.select().from(remixClips).where(eq(remixClips.id, clipId)).limit(1);
    if (!clip) return Response.json({ error: "Clip not found." }, { status: 404 });
    const [track] = await tx.select().from(remixTracks).where(eq(remixTracks.id, clip.remixTrackId)).limit(1);
    if (!track || track.remixSessionId !== remix.id)
      return Response.json({ error: "Clip is outside this remix session." }, { status: 403 });
    const [stem] = await tx.select().from(stemAssets).where(eq(stemAssets.id, clip.stemAssetId)).limit(1);
    if (!stem || stem.projectId !== remix.projectId)
      return Response.json({ error: "Clip source stem is unavailable." }, { status: 409 });
    const sourceDurationMs = Math.round(stem.durationSeconds * 1000);
    const [analysis] = await tx.select().from(sourceAnalyses).where(eq(sourceAnalyses.sourceAssetId, stem.sourceAssetId)).limit(1);
    const sourceBpm = analysis?.status === "complete" && analysis.projectId === remix.projectId ? analysis.bpm : null;
    const tempoRatio = clip.sourceRate !== null
      ? clip.sourceRate
      : clip.tempoSyncEnabled
        ? tempoRatioForBpm(remix.tempoBpm, sourceBpm ?? Number.NaN)
      : 1;
    if (!tempoRatio)
      return Response.json({ error: "Tempo-synced editing requires usable source BPM analysis." }, { status: 422 });
    const original = { ...clipValues(clip), id: clip.id };
    const trackClips = await tx
      .select()
      .from(remixClips)
      .where(eq(remixClips.remixTrackId, track.id));
    if (!clipWindowIsValid(original, sourceDurationMs, tempoRatio, SOURCE_DURATION_ROUNDING_TOLERANCE_MS))
      return Response.json({ error: "The existing clip has an invalid source window." }, { status: 422 });
    const timing: MusicalTiming = {
      tempoBpm: remix.tempoBpm,
      timeSignatureNumerator: remix.timeSignatureNumerator,
      timeSignatureDenominator: remix.timeSignatureDenominator,
      gridDivision: remix.gridDivision as MusicalTiming["gridDivision"],
      snapEnabled: true,
    };
    const snapMode: "free" | "beat" | "bar" = body.snapMode === "beat" || body.snapMode === "bar" ? body.snapMode : "free";
    const snapTarget = (value: number) => snapMode === "free"
      ? Math.max(0, Math.round(value))
      : snapTimelineMs(value, { ...timing, gridDivision: snapMode as "beat" | "bar" });
    let next: RemixClipInput | null = null;
    if (operation === "move") {
      const target = asFinite(body.timelineStartMs);
      next = target === null ? null : moveClipTimeline(original, snapTarget(target));
    } else if (operation === "nudge") {
      const direction = body.direction === -1 || body.direction === "back" ? -1 : 1;
      const amount = body.amount === "10ms" ? 10
        : body.amount === "beat" ? beatMs(timing)
          : body.amount === "bar" ? barMs(timing) : 1;
      next = moveClipTimeline(original, original.timelineStartMs + direction * Math.round(amount));
    } else if (operation === "trim-left") {
      const delta = asFinite(body.timelineDeltaMs);
      next = delta === null ? null : trimClipLeftBy(original, delta, sourceDurationMs, tempoRatio);
    } else if (operation === "trim-right") {
      const delta = asFinite(body.timelineDeltaMs);
      next = delta === null ? null : trimClipRightBy(original, delta, sourceDurationMs, tempoRatio);
    } else if (operation === "slip") {
      const offset = asFinite(body.sourceOffsetMs);
      next = offset === null ? null : slipClipSource(original, offset, sourceDurationMs, tempoRatio);
      if (next && next.beatSnapEnabled && analysis?.status === "complete") {
        const snapped = nearestBeat(next.sourceOffsetMs, (() => { try { return JSON.parse(analysis.beatGrid ?? "null"); } catch { return null; } })());
        next = snapped === null ? next : slipClipSource(next, snapped, sourceDurationMs, tempoRatio);
      }
    }
    if (operation === "duplicate") {
      const target = asFinite(body.timelineStartMs);
      const duplicatePosition = moveClipTimeline(original, target === null ? original.timelineStartMs + original.durationMs : snapTarget(target));
      const duplicate = duplicatePosition
        ? bindChopSequencerClipToTimeline(duplicatePosition, track.name, remix.tempoBpm)
        : null;
      if (!duplicate || !clipWindowIsValid(duplicate, sourceDurationMs, tempoRatio, SOURCE_DURATION_ROUNDING_TOLERANCE_MS))
        return Response.json({ error: "Duplicate placement is outside the arrangement timeline." }, { status: 422 });
      const current = await tx.select({ id: remixClips.id }).from(remixClips).where(eq(remixClips.remixTrackId, track.id));
      if (current.length >= MAX_CLIPS_PER_TRACK)
        return Response.json({ error: `This track has reached the ${MAX_CLIPS_PER_TRACK}-clip limit.` }, { status: 422 });
      const crossfadeMessage = crossfadeError({
        clips: [...trackClips.map(clipValues), duplicate],
      });
      if (crossfadeMessage)
        return Response.json({ error: crossfadeMessage }, { status: 422 });
      const [created] = await tx.insert(remixClips).values({ remixTrackId: track.id, ...persistedValues(duplicate) }).returning();
      await tx.update(remixSessions).set({ version: remix.version + 1, updatedAt: new Date() }).where(eq(remixSessions.id, remix.id));
      return Response.json({ operation, clip: created, version: remix.version + 1 }, { status: 201 });
    }
    if (operation === "split") {
      const current = await tx.select({ id: remixClips.id }).from(remixClips).where(eq(remixClips.remixTrackId, track.id));
      if (current.length >= MAX_CLIPS_PER_TRACK)
        return Response.json({ error: `This track has reached the ${MAX_CLIPS_PER_TRACK}-clip limit.` }, { status: 422 });
      const splitAt = asFinite(body.timelineMs);
      const split = splitAt === null ? null : splitEditableClip(original, splitAt, sourceDurationMs, tempoRatio);
      if (!split) return Response.json({ error: "Split point must fall inside the source-bounded clip." }, { status: 422 });
      const splitClips = track.name === CHOP_SEQUENCER_TRACK_NAME
        ? [
            { ...split.left, chopStepIndex: null, chopSampleDurationMs: null },
            { ...split.right, chopStepIndex: null, chopSampleDurationMs: null },
          ]
        : [split.left, split.right];
      const crossfadeMessage = crossfadeError({
        clips: [
          ...trackClips.filter((candidate) => candidate.id !== clip.id).map(clipValues),
          ...splitClips,
        ],
      });
      if (crossfadeMessage)
        return Response.json({ error: crossfadeMessage }, { status: 422 });
      const [left] = await tx.insert(remixClips).values({ remixTrackId: track.id, ...persistedValues(splitClips[0]!) }).returning();
      const [right] = await tx.insert(remixClips).values({ remixTrackId: track.id, ...persistedValues(splitClips[1]!) }).returning();
      await tx.delete(remixClips).where(eq(remixClips.id, clip.id));
      await tx.update(remixSessions).set({ version: remix.version + 1, updatedAt: new Date() }).where(eq(remixSessions.id, remix.id));
      const created=[left,right];
      return Response.json({ operation, replacedClipId: clip.id, clips: created, version: remix.version + 1 });
    }
    if (!next || !clipWindowIsValid(next, sourceDurationMs, tempoRatio, SOURCE_DURATION_ROUNDING_TOLERANCE_MS))
      return Response.json({ error: "This edit falls outside immutable source or timeline bounds." }, { status: 422 });
    if (track.name === CHOP_SEQUENCER_TRACK_NAME) {
      next = operation === "move" || operation === "nudge"
        ? bindChopSequencerClipToTimeline(next, track.name, remix.tempoBpm)
        : { ...next, chopStepIndex: null, chopSampleDurationMs: null };
    }
    const crossfadeMessage = crossfadeError({
      clips: trackClips.map((candidate) =>
        candidate.id === clip.id ? next : clipValues(candidate),
      ),
    });
    if (crossfadeMessage)
      return Response.json({ error: crossfadeMessage }, { status: 422 });
    const [updated] = await tx.update(remixClips).set(persistedValues(next)).where(eq(remixClips.id, clip.id)).returning();
    await tx.update(remixSessions).set({ version: remix.version + 1, updatedAt: new Date() }).where(eq(remixSessions.id, remix.id));
    return Response.json({ operation, clip: updated, version: remix.version + 1 });
    });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("arrangement clip edit failed", error);
    return Response.json({ error: "Could not apply the clip edit." }, { status: 500 });
  }
}
