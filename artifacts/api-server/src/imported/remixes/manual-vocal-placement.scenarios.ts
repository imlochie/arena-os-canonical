import assert from "node:assert/strict";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@workspace/db";
import { remixAutomationPoints, remixClips, remixTracks } from "@workspace/db/waveyardSchema";
import type { MusicalMeetingPoint } from "@workspace/arena/lib/waveyard/types";
import { POST as findPoints, PUT as acceptPoint } from "./[id]/meeting-points/route.ts";
import { GET as readRemix, PUT as saveRemix } from "./[id]/route.ts";

/** Extra scenarios on the isolated fixture owned/cleaned by the integration test. */
export async function verifyVolumeAndBackingContinuity(input: {
  remixId: string; sectionId: string; vocalStemId: string;
  bedTrackId: string; bedClipId: string; hostTrackId: string;
}) {
  const { remixId, sectionId, vocalStemId, bedTrackId, bedClipId, hostTrackId } = input;
  const params = { params: Promise.resolve({ id: remixId }) };
  const request = (method: string, body?: unknown) => new Request("http://localhost/api/test", {
    method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const discover = async () => {
    const response = await findPoints(request("POST", { stemAssetId: vocalStemId, sourceSectionId: sectionId }), params);
    assert.equal(response.status, 200);
    return (await response.json() as { points: MusicalMeetingPoint[] }).points;
  };
  const initialTracks = await db.select().from(remixTracks).where(eq(remixTracks.remixSessionId, remixId));
  await db.delete(remixClips).where(and(eq(remixClips.stemAssetId, vocalStemId),
    inArray(remixClips.remixTrackId, initialTracks.map((track) => track.id))));
  await db.update(remixTracks).set({ solo: false, muted: false, volume: 1 }).where(eq(remixTracks.remixSessionId, remixId));

  await db.update(remixTracks).set({ volume: 0 }).where(eq(remixTracks.id, hostTrackId));
  assert.equal((await discover())[0].target.timelineStartMs, 16_000, "static-zero host vocals do not collide");
  const [hostPoint] = await db.insert(remixAutomationPoints).values({
    remixSessionId: remixId, remixTrackId: hostTrackId, parameter: "volume", timelineMs: 0, value: 1,
  }).returning();
  assert.equal((await discover())[0].target.timelineStartMs, 24_000,
    "automation restores host vocals despite static volume zero, changing the preferred slot");
  await db.update(remixTracks).set({ volume: 1 }).where(eq(remixTracks.id, hostTrackId));
  await db.update(remixAutomationPoints).set({ value: 0 }).where(eq(remixAutomationPoints.id, hostPoint.id));
  assert.equal((await discover())[0].target.timelineStartMs, 16_000,
    "an automated zero must beat the nonzero static fader");
  await db.update(remixAutomationPoints).set({ timelineMs: 16_000 }).where(eq(remixAutomationPoints.id, hostPoint.id));
  await db.insert(remixAutomationPoints).values([
    { remixSessionId: remixId, remixTrackId: hostTrackId, parameter: "volume", timelineMs: 24_000, value: 0 },
    { remixSessionId: remixId, remixTrackId: hostTrackId, parameter: "volume", timelineMs: 24_001, value: 1 },
  ]);
  const dropout = await discover();
  assert.equal(dropout[0].target.timelineStartMs, 16_000);
  assert.equal(dropout[0].vocalCollisionEvidence?.overlapRatio, 0,
    "positive host gain later in the clip cannot erase an earlier fader silence");
  await db.delete(remixAutomationPoints).where(eq(remixAutomationPoints.remixTrackId, hostTrackId));

  await db.update(remixTracks).set({ volume: 0 }).where(eq(remixTracks.id, bedTrackId));
  assert.equal((await discover()).length, 0, "a zero-volume backing is not a placement target");
  await db.insert(remixAutomationPoints).values({
    remixSessionId: remixId, remixTrackId: bedTrackId, parameter: "volume", timelineMs: 0, value: 1,
  });
  assert.ok((await discover()).length > 0, "an automated-up backing is usable even if its static fader is zero");
  await db.delete(remixAutomationPoints).where(eq(remixAutomationPoints.remixTrackId, bedTrackId));
  await db.insert(remixAutomationPoints).values([
    { remixSessionId: remixId, remixTrackId: bedTrackId, parameter: "volume", timelineMs: 0, value: 0 },
    { remixSessionId: remixId, remixTrackId: bedTrackId, parameter: "volume", timelineMs: 32_000, value: 0 },
    { remixSessionId: remixId, remixTrackId: bedTrackId, parameter: "volume", timelineMs: 32_001, value: 1 },
  ]);
  const backingDropout = await discover();
  assert.ok(backingDropout.length > 0, "partial backing dropouts must remain usable for intentional arrangements");
  assert.ok(backingDropout.every((point) => point.target.timelineStartMs !== 16_000),
    "a completely fader-silent candidate must not be offered as backing");
  await db.delete(remixAutomationPoints).where(eq(remixAutomationPoints.remixTrackId, bedTrackId));
  await db.update(remixTracks).set({ volume: 1 }).where(eq(remixTracks.id, bedTrackId));
  await db.update(remixTracks).set({ muted: true }).where(eq(remixTracks.id, hostTrackId));

  const [bedClip] = await db.select().from(remixClips).where(eq(remixClips.id, bedClipId));
  await db.update(remixClips).set({ durationMs: 8_000 }).where(eq(remixClips.id, bedClipId));
  const [rightClip] = await db.insert(remixClips).values({
    remixTrackId: bedTrackId, stemAssetId: bedClip.stemAssetId, timelineStartMs: 24_000,
    sourceOffsetMs: 8_000, durationMs: 8_000, gain: 1,
  }).returning();
  const joined = await discover();
  assert.equal(joined.length, 1, "the intact 16-second vocal must fit across two contiguous 8-second backing clips");
  assert.deepEqual(joined[0].target.backingClipIds, [bedClipId, rightClip.id]);
  assert.equal(joined[0].target.durationMs, 16_000);
  await db.update(remixClips).set({ sourceOffsetMs: 16_000 }).where(eq(remixClips.id, rightClip.id));
  assert.equal((await discover()).length, 0, "a source jump is not a clean backing split");
  await db.update(remixClips).set({ sourceOffsetMs: 8_000, timelineStartMs: 24_001 }).where(eq(remixClips.id, rightClip.id));
  assert.equal((await discover()).length, 0, "a real arrangement gap must not be silently bridged");
  await db.update(remixClips).set({ timelineStartMs: 24_000 }).where(eq(remixClips.id, rightClip.id));

  const donorTrackIds = initialTracks.filter((track) => track.stemAssetId === vocalStemId).map((track) => track.id);
  await db.insert(remixAutomationPoints).values(donorTrackIds.map((id) => ({
    remixSessionId: remixId, remixTrackId: id, parameter: "volume", timelineMs: 0, value: 0,
  })));
  const accepted = await acceptPoint(request("PUT", {
    stemAssetId: vocalStemId, sourceSectionId: sectionId, meetingPointId: joined[0].id,
  }), params);
  assert.equal(accepted.status, 201);
  const donorClips = await db.select().from(remixClips).where(eq(remixClips.stemAssetId, vocalStemId));
  assert.equal(donorClips.length, 1, "keep the vocal phrase as one ordinary editable clip");
  assert.equal(donorClips[0].sourceOffsetMs, 250);
  assert.equal(donorClips[0].durationMs, 16_000);
  assert.equal(donorClips[0].timelineStartMs, 16_000);
  assert.ok(!donorTrackIds.includes(donorClips[0].remixTrackId),
    "acceptance must not reuse an automation-silenced lane");
  const preservedAutomation = await db.select().from(remixAutomationPoints).where(inArray(remixAutomationPoints.remixTrackId, donorTrackIds));
  assert.equal(preservedAutomation.length, donorTrackIds.length, "do not change earlier lanes to make the new vocal audible");
  assert.ok(preservedAutomation.every((point) => point.value === 0));

  const hydrated = await readRemix(request("GET"), params);
  const hydratedBody = await hydrated.json();
  const saved = await saveRemix(request("PUT", {
    ...hydratedBody.remix, tracks: hydratedBody.tracks, automation: hydratedBody.automation,
    expectedVersion: hydratedBody.remix.version,
  }), params);
  assert.equal(saved.status, 200);
  const reopened = await readRemix(request("GET"), params);
  assert.equal(reopened.status, 200);
  const reopenedBody = await reopened.json();
  const reopenedVocal = reopenedBody.tracks.flatMap((track: { clips: typeof donorClips }) => track.clips)
    .find((clip: typeof donorClips[number]) => clip.id === donorClips[0].id);
  assert.equal(reopenedVocal?.sourceOffsetMs, 250);
  assert.equal(reopenedVocal?.durationMs, 16_000);
  const reopenedSilentLanes = reopenedBody.automation.filter((lane: { remixTrackId: string; parameter: string }) =>
    donorTrackIds.includes(lane.remixTrackId) && lane.parameter === "volume");
  assert.equal(reopenedSilentLanes.length, donorTrackIds.length);
  assert.ok(reopenedSilentLanes.every((lane: { points: Array<{ value: number }> }) => lane.points.every((point) => point.value === 0)),
    "saving/reopening must retain the older lanes' fader automation");
  const backingAfter = await db.select().from(remixClips).where(eq(remixClips.remixTrackId, bedTrackId));
  assert.equal(backingAfter.length, 2, "recommendation/acceptance must not merge or rewrite the backing clips");
  assert.ok(backingAfter.every((clip) => clip.durationMs === 8_000));
}
