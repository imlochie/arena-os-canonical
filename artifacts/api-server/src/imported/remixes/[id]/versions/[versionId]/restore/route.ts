import { isUuid } from "@workspace/arena/lib/api/ids";

import { SOURCE_DURATION_ROUNDING_TOLERANCE_MS } from "@workspace/arena/lib/waveyard/types/clip-editing";
import { eq, inArray } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  remixAutomationPoints,
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  stemAssets,
} from "@workspace/db/waveyardSchema";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { crossfadeError, normaliseRemixState } from "@workspace/arena/lib/waveyard/remix";
import { restoredSessionFields, restoredTrackFields } from "@workspace/arena/lib/waveyard/remix-versioning";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string; versionId: string }> },
) {
  try {
    const user = await requireUser();
    const { id, versionId } = await params;
    if (!isUuid(id) || !isUuid(versionId)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    
    const [remix] = await db
      .select()
      .from(remixSessions)
      .where(eq(remixSessions.id, id))
      .limit(1);
    if (!remix)
      return Response.json({ error: "Remix session not found." }, { status: 404 });
    await requireProjectRole(user.id, remix.projectId, "editor");
    const [version] = await db
      .select()
      .from(remixVersions)
      .where(eq(remixVersions.id, versionId))
      .limit(1);
    if (!version || version.remixSessionId !== remix.id)
      return Response.json({ error: "Remix version not found." }, { status: 404 });
    const state = normaliseRemixState(JSON.parse(version.snapshot));
    if (!state)
      return Response.json({ error: "Stored remix version is invalid." }, { status: 422 });
    const referencedStemIds = [...new Set(state.tracks.flatMap((track) => [
      track.stemAssetId,
      ...track.clips.map((clip) => clip.stemAssetId),
    ]))];
    const referencedStems = referencedStemIds.length
      ? await db
      .select({ id: stemAssets.id, durationSeconds: stemAssets.durationSeconds, projectId: stemAssets.projectId })
      .from(stemAssets)
      .where(inArray(stemAssets.id, referencedStemIds))
      : [];
    if (referencedStems.length !== referencedStemIds.length)
      return Response.json({ error: "This version references a removed asset." }, { status: 409 });
    const linkedProjectIds = [...new Set(referencedStems
      .map((stem) => stem.projectId)
      .filter((projectId) => projectId !== remix.projectId))];
    await Promise.all(linkedProjectIds.map((projectId) =>
      requireProjectRole(user.id, projectId, "viewer"),
    ));
    const durationByAssetId = new Map(referencedStems.map((asset) => [asset.id, asset.durationSeconds * 1000]));
    if (state.tracks.some((track) => !durationByAssetId.has(track.stemAssetId) || track.clips.some((clip) => !durationByAssetId.has(clip.stemAssetId))))
      return Response.json({ error: "This version references a removed asset." }, { status: 409 });
    if (state.tracks.some((track) => track.clips.some((clip) => !clip.tempoSyncEnabled
      && clip.sourceOffsetMs + clip.durationMs
      > durationByAssetId.get(clip.stemAssetId)! + SOURCE_DURATION_ROUNDING_TOLERANCE_MS)))
      return Response.json({ error: "This version extends beyond its source stem." }, { status: 422 });
    const crossfadeMessage = state.tracks.map(crossfadeError).find(Boolean);
    if (crossfadeMessage) return Response.json({ error: crossfadeMessage }, { status: 422 });

    const currentTracks = await db.select().from(remixTracks).where(eq(remixTracks.remixSessionId, remix.id));
    const currentIds = new Set(currentTracks.map((track) => track.id));
    const snapshotIds = new Set(state.tracks.map((track) => track.id));
    const removedIds = currentTracks.filter((track) => !snapshotIds.has(track.id)).map((track) => track.id);
    await db.transaction(async (tx) => {
      if (currentTracks.length)
        await tx.delete(remixClips).where(inArray(remixClips.remixTrackId, currentTracks.map((track) => track.id)));
      if (removedIds.length)
        await tx.delete(remixTracks).where(inArray(remixTracks.id, removedIds));
      for (const track of state.tracks) {
        const fields = restoredTrackFields(remix.id, track);
        if (currentIds.has(track.id))
          await tx.update(remixTracks).set(fields).where(eq(remixTracks.id, track.id));
        else await tx.insert(remixTracks).values({ id: track.id, ...fields });
      }
      await tx.delete(remixAutomationPoints).where(eq(remixAutomationPoints.remixSessionId, remix.id));
      const automationPoints = (state.automation ?? []).flatMap((lane) => lane.points.map((point) => ({
        remixSessionId: remix.id,
        remixTrackId: lane.remixTrackId,
        parameter: lane.parameter,
        timelineMs: point.timelineMs,
        value: point.value,
      })));
      if (automationPoints.length) await tx.insert(remixAutomationPoints).values(automationPoints);
      const clips = state.tracks.flatMap((track) => track.clips.map((clip) => ({
        ...(clip.id ? { id: clip.id } : {}),
        remixTrackId: track.id,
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
        chopStepIndex: clip.chopStepIndex ?? null,
        chopSampleDurationMs: clip.chopSampleDurationMs ?? null,
      })));
      if (clips.length) await tx.insert(remixClips).values(clips);
      await tx.update(remixSessions).set(restoredSessionFields(state, remix)).where(eq(remixSessions.id, remix.id));
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof Response) return error;
    console.error("remix restore failed", error);
    return Response.json({ error: "Could not restore this remix version." }, { status: 500 });
  }
}
