import { isUuid } from "@workspace/arena/lib/api/ids";

import { asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  remixAutomationPoints,
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  sourceAssets,
  stemAssets,
} from "@workspace/db/waveyardSchema";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { buildVersionSnapshot } from "@workspace/arena/lib/waveyard/remix-versioning";
import { crossfadeError, normaliseRemixState } from "@workspace/arena/lib/waveyard/remix";
import {
  clipTempoMapMatches,
  parsePersistedClipTempoMap,
  rebasePersistedClipTempoMap,
} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";

async function access(userId: string, id: string, minimum: "viewer" | "editor") {
  const [remix] = await db.select().from(remixSessions).where(eq(remixSessions.id, id)).limit(1);
  if (!remix) throw new Response("Remix session not found.", { status: 404 });
  await requireProjectRole(userId, remix.projectId, minimum);
  return remix;
}

async function priorMashupPlan(remixSessionId: string): Promise<unknown | null> {
  const [latest] = await db.select({ snapshot: remixVersions.snapshot })
    .from(remixVersions)
    .where(eq(remixVersions.remixSessionId, remixSessionId))
    .orderBy(desc(remixVersions.createdAt))
    .limit(1);
  if (!latest) return null;
  try {
    const parsed = JSON.parse(latest.snapshot) as { mashupPlan?: unknown } | null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed.mashupPlan ?? null
      : null;
  } catch {
    return null;
  }
}

// The snapshot mapping lives in lib (remix-versioning) so its persistence
// contract — including insert chains — is covered by regression tests. Mashup
// provenance is carried forward from the initial plan version when the user
// saves later edits, so the selected passages remain auditable.
function snapshot(remix: typeof remixSessions.$inferSelect) {
  return (async () => {
    const tracks = await db.select().from(remixTracks).where(eq(remixTracks.remixSessionId, remix.id)).orderBy(asc(remixTracks.sortOrder));
    const clips = tracks.length ? await db.select().from(remixClips).where(inArray(remixClips.remixTrackId, tracks.map((track) => track.id))) : [];
    const automation = await db.select().from(remixAutomationPoints).where(eq(remixAutomationPoints.remixSessionId, remix.id)).orderBy(asc(remixAutomationPoints.timelineMs));
    const state = buildVersionSnapshot({ remix, tracks, clips, automation });
    const mashupPlan = await priorMashupPlan(remix.id);
    if (mashupPlan === null || !mashupPlan || typeof mashupPlan !== "object" || Array.isArray(mashupPlan)) {
      return mashupPlan === null ? state : { ...state, mashupPlan };
    }
    const plan = mashupPlan as Record<string, unknown>;
    if (!Array.isArray(plan.clipTimingMaps)) return { ...state, mashupPlan };
    const trackById = new Map(tracks.map((track) => [track.id, track]));
    const clipById = new Map(clips.map((clip) => [clip.id, clip]));
    const clipTimingMaps = plan.clipTimingMaps.flatMap((rawMap) => {
      const map = parsePersistedClipTempoMap(rawMap);
      if (!map) return [];
      const clip = clipById.get(map.clipId);
      const track = clip ? trackById.get(clip.remixTrackId) : undefined;
      if (!clip || !track || !clip.tempoSyncEnabled || clip.sourceRate !== null) return [];
      const rebased = rebasePersistedClipTempoMap(map, {
        clipId: clip.id,
        remixTrackId: track.id,
        stemAssetId: clip.stemAssetId,
        sourceOffsetMs: clip.sourceOffsetMs,
        timelineStartMs: clip.timelineStartMs,
        durationMs: clip.durationMs,
      });
      return rebased ? [rebased] : [];
    });
    return { ...state, mashupPlan: { ...plan, clipTimingMaps } };
  })();
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(); const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    await access(user.id, id, "viewer");
    const versions = await db.select({ id: remixVersions.id, name: remixVersions.name, createdAt: remixVersions.createdAt, createdById: remixVersions.createdById }).from(remixVersions).where(eq(remixVersions.remixSessionId, id)).orderBy(asc(remixVersions.createdAt));
    return Response.json({ versions });
  } catch (error) { if (error instanceof Response) return error; throw error; }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(); const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter" }, { status: 400 });
    const remix = await access(user.id, id, "editor");
    const body = await request.json().catch(() => ({}));
    const name = String(body.name ?? `Version ${remix.version}`).trim().slice(0, 120) || `Version ${remix.version}`;
    const versionSnapshot = await snapshot(remix) as Record<string, unknown> & { mashupPlan?: unknown };
    const suppliedMaps = body.clipTimingMaps;
    if (suppliedMaps !== undefined) {
      if (!Array.isArray(suppliedMaps) || suppliedMaps.length > 1_024)
        return Response.json({ error: "Phrase timing maps are invalid." }, { status: 400 });
      const [tracks, clips] = await Promise.all([
        db.select().from(remixTracks).where(eq(remixTracks.remixSessionId, remix.id)),
        db.select().from(remixClips).innerJoin(remixTracks, eq(remixClips.remixTrackId, remixTracks.id))
          .where(eq(remixTracks.remixSessionId, remix.id)),
      ]);
      const trackById = new Map(tracks.map((track) => [track.id, track]));
      const clipRows = clips.map((row) => row.remix_clips);
      const clipById = new Map(clipRows.map((clip) => [clip.id, clip]));
      const referencedStemIds = [...new Set(clipRows.map((clip) => clip.stemAssetId))];
      const stems = referencedStemIds.length
        ? await db.select({
            id: stemAssets.id,
            sourceAssetId: stemAssets.sourceAssetId,
            checksumSha256: stemAssets.checksumSha256,
            durationSeconds: stemAssets.durationSeconds,
          }).from(stemAssets).where(inArray(stemAssets.id, referencedStemIds))
        : [];
      const sourceIds = [...new Set(stems.map((stem) => stem.sourceAssetId))];
      const sources = sourceIds.length
        ? await db.select({
            id: sourceAssets.id,
            checksumSha256: sourceAssets.checksumSha256,
          }).from(sourceAssets).where(inArray(sourceAssets.id, sourceIds))
        : [];
      const stemById = new Map(stems.map((stem) => [stem.id, stem]));
      const sourceById = new Map(sources.map((source) => [source.id, source]));
      const parsedMaps = [];
      for (const raw of suppliedMaps) {
        const map = parsePersistedClipTempoMap(raw);
        const clip = map ? clipById.get(map.clipId) : undefined;
        const track = clip ? trackById.get(clip.remixTrackId) : undefined;
        const stem = clip ? stemById.get(clip.stemAssetId) : undefined;
        const source = stem ? sourceById.get(stem.sourceAssetId) : undefined;
        if (!map || !clip || !track || !stem || !source
          || !clip.tempoSyncEnabled || clip.sourceRate !== null
          || !clipTempoMapMatches(map, {
            clipId: clip.id,
            remixTrackId: track.id,
            stemAssetId: clip.stemAssetId,
            sourceAssetId: stem.sourceAssetId,
            sourceChecksumSha256: source.checksumSha256,
            stemChecksumSha256: stem.checksumSha256 ?? "",
            sourceOffsetMs: clip.sourceOffsetMs,
            timelineStartMs: clip.timelineStartMs,
            durationMs: clip.durationMs,
            sessionTempoBpm: remix.tempoBpm,
            stemDurationMs: stem.durationSeconds * 1_000,
          })) {
          return Response.json({ error: "A phrase timing map no longer matches its saved clip or source." }, { status: 422 });
        }
        parsedMaps.push(map);
      }
      const existingPlan = versionSnapshot.mashupPlan && typeof versionSnapshot.mashupPlan === "object"
        && !Array.isArray(versionSnapshot.mashupPlan)
        ? versionSnapshot.mashupPlan as Record<string, unknown>
        : {};
      const existingMaps = Array.isArray(existingPlan.clipTimingMaps)
        ? existingPlan.clipTimingMaps.flatMap((raw) => {
            const map = parsePersistedClipTempoMap(raw);
            return map ? [map] : [];
          })
        : [];
      const mapsByClipId = new Map(existingMaps.map((map) => [map.clipId, map]));
      for (const map of parsedMaps) mapsByClipId.set(map.clipId, map);
      versionSnapshot.mashupPlan = {
        ...existingPlan,
        clipTimingMaps: [...mapsByClipId.values()],
      };
    }
    const state = normaliseRemixState(versionSnapshot);
    if (!state)
      return Response.json({ error: "Current remix state cannot be versioned." }, { status: 422 });
    const crossfadeMessage = state.tracks.map(crossfadeError).find(Boolean);
    if (crossfadeMessage)
      return Response.json({ error: crossfadeMessage }, { status: 422 });
    const [version] = await db.insert(remixVersions).values({
      remixSessionId: remix.id,
      createdById: user.id,
      name,
      snapshot: JSON.stringify(versionSnapshot),
    }).returning({ id: remixVersions.id, name: remixVersions.name, createdAt: remixVersions.createdAt });
    return Response.json({ version }, { status: 201 });
  } catch (error) { if (error instanceof Response) return error; console.error("remix version failed", error); return Response.json({ error: "Could not create a remix version." }, { status: 500 }); }
}
