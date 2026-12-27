import { isUuid } from "@workspace/arena/lib/api/ids";

import { asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@workspace/db";
import {
  remixAutomationPoints,
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
} from "@workspace/db/waveyardSchema";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { requireProjectRole } from "@workspace/arena/lib/waveyard/local-context";
import { buildVersionSnapshot } from "@workspace/arena/lib/waveyard/remix-versioning";
import { crossfadeError, normaliseRemixState } from "@workspace/arena/lib/waveyard/remix";

async function access(userId: string, id: string, minimum: "viewer" | "editor") {
  const [remix] = await db.select().from(remixSessions).where(eq(remixSessions.id, id)).limit(1);
  if (!remix) throw new Response("Remix session not found.", { status: 404 });
  await requireProjectRole(userId, remix.projectId, minimum);
  return remix;
}

type VersionTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function priorMashupPlan(latest: {snapshot:string}|undefined): Promise<unknown | null> {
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
function snapshot(tx:VersionTransaction,remix: typeof remixSessions.$inferSelect,latest:{snapshot:string}|undefined) {
  return (async () => {
    const tracks = await tx.select().from(remixTracks).where(eq(remixTracks.remixSessionId, remix.id)).orderBy(asc(remixTracks.sortOrder));
    const clips = tracks.length ? await tx.select().from(remixClips).where(inArray(remixClips.remixTrackId, tracks.map((track) => track.id))) : [];
    const automation = await tx.select().from(remixAutomationPoints).where(eq(remixAutomationPoints.remixSessionId, remix.id)).orderBy(asc(remixAutomationPoints.timelineMs));
    const state = buildVersionSnapshot({ remix, tracks, clips, automation });
    const mashupPlan = await priorMashupPlan(latest);
    return mashupPlan === null ? state : { ...state, mashupPlan };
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
    const version = await db.transaction(async (tx) => {
      // Serialize version creation with restoring the same remix. A concurrent
      // restore cannot put a later plan onto an earlier set of clip rows.
      const [current] = await tx.select().from(remixSessions)
        .where(eq(remixSessions.id,remix.id)).for("update").limit(1);
      if(!current || current.version!==remix.version)
        throw Response.json({error:"The arrangement changed before the version was saved. Reload and try again."},{status:409});
      const [latest] = await tx.select({snapshot:remixVersions.snapshot,createdAt:remixVersions.createdAt})
        .from(remixVersions).where(eq(remixVersions.remixSessionId,remix.id))
        .orderBy(desc(remixVersions.createdAt)).limit(1);
      const versionSnapshot = await snapshot(tx,current,latest);
      const state = normaliseRemixState(versionSnapshot);
      if (!state)
        throw Response.json({ error: "Current remix state cannot be versioned." }, { status: 422 });
      const crossfadeMessage = state.tracks.map(crossfadeError).find(Boolean);
      if (crossfadeMessage)
        throw Response.json({ error: crossfadeMessage }, { status: 422 });
      const [saved] = await tx.insert(remixVersions).values({
        remixSessionId: remix.id,
        createdById: user.id,
        name,
        snapshot: JSON.stringify(versionSnapshot),
        createdAt:new Date(Math.max(Date.now(),(latest?.createdAt.getTime()??0)+1)),
      }).returning({ id: remixVersions.id, name: remixVersions.name, createdAt: remixVersions.createdAt });
      return saved;
    });
    return Response.json({ version }, { status: 201 });
  } catch (error) { if (error instanceof Response) return error; console.error("remix version failed", error); return Response.json({ error: "Could not create a remix version." }, { status: 500 }); }
}
