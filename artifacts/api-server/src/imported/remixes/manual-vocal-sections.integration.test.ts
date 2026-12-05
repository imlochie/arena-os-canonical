import assert from "node:assert/strict";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db } from "@workspace/db";
import { LOCAL_OWNER_ID } from "@workspace/db/schema";
import {
  manualVocalSectionSets,
  processingJobs,
  projects,
  remixClips,
  remixSessions,
  remixTracks,
  remixVersions,
  sourceAnalyses,
  sourceAssets,
  stemAssets,
  vocalAnalyses,
  vocalActivityIntervals,
} from "@workspace/db/waveyardSchema";
import { GET as readRemix, PUT as saveRemix } from "./[id]/route.ts";
import { GET as readVocalSections, PUT as saveVocalSections } from "./[id]/manual-vocal-sections/route.ts";
import { POST as findMeetingPoints, PUT as acceptMeetingPoint } from "./[id]/meeting-points/route.ts";
import { createPersistedClipTempoMap } from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import { verifyVolumeAndBackingContinuity } from "./manual-vocal-placement.scenarios";

function request(method: string, url: string, body?: unknown) {
  return new Request(`http://localhost/api${url}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("private vocal markers persist, guide placement without detector sections, and protect stale edits", async () => {
  process.env.NODE_ENV = "test";
  const [project] = await db.insert(projects).values({
    ownerId: LOCAL_OWNER_ID,
    title: "Temporary vocal-section acceptance",
  }).returning({ id: projects.id });
  try {
    const [vocalSource, bedSource, hostVocalSource] = await db.insert(sourceAssets).values([
      {
        projectId: project.id, originalFilename: "vocal.wav", mimeType: "audio/wav",
        storageKey: `test/manual-vocal/${crypto.randomUUID()}/vocal.wav`, checksumSha256: "a".repeat(64),
        durationSeconds: 60, sampleRate: 48_000, channels: 2, codec: "pcm_s16le", fileSizeBytes: 10,
      },
      {
        projectId: project.id, originalFilename: "bed.wav", mimeType: "audio/wav",
        storageKey: `test/manual-vocal/${crypto.randomUUID()}/bed.wav`, checksumSha256: "b".repeat(64),
        durationSeconds: 60, sampleRate: 48_000, channels: 2, codec: "pcm_s16le", fileSizeBytes: 10,
      },
      {
        projectId: project.id, originalFilename: "host-vocal.wav", mimeType: "audio/wav",
        storageKey: `test/manual-vocal/${crypto.randomUUID()}/host-vocal.wav`, checksumSha256: "f".repeat(64),
        durationSeconds: 60, sampleRate: 48_000, channels: 2, codec: "pcm_s16le", fileSizeBytes: 10,
      },
    ]).returning();
    const [vocalJob, bedJob, hostVocalJob] = await db.insert(processingJobs).values([
      { projectId: project.id, sourceAssetId: vocalSource.id, type: "separation", idempotencyKey: crypto.randomUUID(), model: "fixture", requestedDevice: "cpu" },
      { projectId: project.id, sourceAssetId: bedSource.id, type: "separation", idempotencyKey: crypto.randomUUID(), model: "fixture", requestedDevice: "cpu" },
      { projectId: project.id, sourceAssetId: hostVocalSource.id, type: "separation", idempotencyKey: crypto.randomUUID(), model: "fixture", requestedDevice: "cpu" },
    ]).returning();
    const [vocalStem, bedStem, hostVocalStem] = await db.insert(stemAssets).values([
      {
        projectId: project.id, sourceAssetId: vocalSource.id, separationJobId: vocalJob.id, stemType: "vocals",
        engine: "fixture", model: "fixture", modelVersion: "1", storageKey: `test/manual-vocal/${crypto.randomUUID()}/vocals.wav`,
        checksumSha256: "c".repeat(64), durationSeconds: 60, sampleRate: 48_000, channels: 2,
        codec: "pcm_s16le", format: "wav", fileSizeBytes: 10,
      },
      {
        projectId: project.id, sourceAssetId: bedSource.id, separationJobId: bedJob.id, stemType: "drums",
        engine: "fixture", model: "fixture", modelVersion: "1", storageKey: `test/manual-vocal/${crypto.randomUUID()}/drums.wav`,
        checksumSha256: "d".repeat(64), durationSeconds: 60, sampleRate: 48_000, channels: 2,
        codec: "pcm_s16le", format: "wav", fileSizeBytes: 10,
      },
      {
        projectId: project.id, sourceAssetId: hostVocalSource.id, separationJobId: hostVocalJob.id, stemType: "vocals",
        engine: "fixture", model: "fixture", modelVersion: "1", storageKey: `test/manual-vocal/${crypto.randomUUID()}/host-vocals.wav`,
        checksumSha256: "9".repeat(64), durationSeconds: 60, sampleRate: 48_000, channels: 2,
        codec: "pcm_s16le", format: "wav", fileSizeBytes: 10,
      },
    ]).returning();
    const grid = Array.from({ length: 121 }, (_, index) => index * 500);
    await db.insert(sourceAnalyses).values([
      {
        projectId: project.id, sourceAssetId: vocalSource.id, status: "complete", stage: "complete",
        idempotencyKey: crypto.randomUUID(), analysisEngine: "fixture", analysisEngineVersion: "1",
        sourceChecksumSha256: vocalSource.checksumSha256, bpm: 120, bpmConfidence: 1,
        musicalKey: "C major", keyConfidence: 1, beatGrid: JSON.stringify(grid), beatConfidence: 1,
      },
      {
        projectId: project.id, sourceAssetId: bedSource.id, status: "complete", stage: "complete",
        idempotencyKey: crypto.randomUUID(), analysisEngine: "fixture", analysisEngineVersion: "1",
        sourceChecksumSha256: bedSource.checksumSha256, bpm: 120, bpmConfidence: 1,
        musicalKey: "C major", keyConfidence: 1, beatGrid: JSON.stringify(grid), beatConfidence: 1,
      },
      {
        projectId: project.id, sourceAssetId: hostVocalSource.id, status: "complete", stage: "complete",
        idempotencyKey: crypto.randomUUID(), analysisEngine: "fixture", analysisEngineVersion: "1",
        sourceChecksumSha256: hostVocalSource.checksumSha256, bpm: 120, bpmConfidence: 1,
        musicalKey: "C major", keyConfidence: 1, beatGrid: JSON.stringify(grid), beatConfidence: 1,
      },
    ]);
    const [hostVocalAnalysis] = await db.insert(vocalAnalyses).values({
      projectId: project.id,
      sourceAssetId: hostVocalSource.id,
      stemAssetId: hostVocalStem.id,
      status: "complete",
      stage: "complete",
      attempts: 1,
      idempotencyKey: crypto.randomUUID(),
      analysisEngine: "fixture",
      analysisEngineVersion: "1",
      sourceChecksumSha256: hostVocalSource.checksumSha256,
      stemChecksumSha256: hostVocalStem.checksumSha256,
      startedAt: new Date(),
      analyzedAt: new Date(),
      completedAt: new Date(),
    }).returning({ id: vocalAnalyses.id });
    const [hostActivity] = await db.insert(vocalActivityIntervals).values({
      vocalAnalysisId: hostVocalAnalysis.id,
      intervalIndex: 0,
      startMs: 0,
      endMs: 8_000,
      confidence: 0.9,
    }).returning({ id: vocalActivityIntervals.id });
    const [remix] = await db.insert(remixSessions).values({
      projectId: project.id, ownerId: LOCAL_OWNER_ID, name: "Private marker acceptance",
      tempoBpm: 120, targetKey: "C major",
    }).returning();
    const [bedTrack] = await db.insert(remixTracks).values({
      remixSessionId: remix.id, stemAssetId: bedStem.id, name: "Bed drums", sortOrder: 0,
    }).returning();
    const [hostVocalTrack] = await db.insert(remixTracks).values({
      remixSessionId: remix.id, stemAssetId: hostVocalStem.id, name: "Host vocals", sortOrder: 1,
    }).returning();
    const [bedClip] = await db.insert(remixClips).values({
      remixTrackId: bedTrack.id, stemAssetId: bedStem.id, timelineStartMs: 16_000, durationMs: 16_000,
      sourceOffsetMs: 0, gain: 1, fadeInMs: 0, fadeOutMs: 0,
      tempoSyncEnabled: false, keySyncEnabled: false, beatSnapEnabled: true,
    }).returning();
    const [hostVocalClip] = await db.insert(remixClips).values({
      remixTrackId: hostVocalTrack.id, stemAssetId: hostVocalStem.id, timelineStartMs: 16_000, durationMs: 16_000,
      sourceOffsetMs: 0, gain: 1, fadeInMs: 0, fadeOutMs: 0,
      tempoSyncEnabled: false, keySyncEnabled: false, beatSnapEnabled: true,
    }).returning();

    const params = Promise.resolve({ id: remix.id, sourceAssetId: vocalSource.id, stemAssetId: vocalStem.id });
    const initial = await readVocalSections(request("GET", "/"), { params });
    assert.equal(initial.status, 200);
    assert.deepEqual((await initial.json() as { sections: unknown[] }).sections, []);

    const section = {
      // Deliberately preserve a 250 ms pickup rather than snapping it to beat 0.
      id: crypto.randomUUID(), label: "verse", title: "", startMs: 250, endMs: 16_250,
    };
    const saved = await saveVocalSections(request("PUT", "/", {
      expectedRevision: 0, sections: [section],
    }), { params });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json() as { revision: number }).revision, 1);
    const reopened = await readVocalSections(request("GET", "/"), { params });
    assert.deepEqual((await reopened.json() as { sections: unknown[] }).sections, [section]);
    const concurrentSave = await saveVocalSections(request("PUT", "/", {
      expectedRevision: 0, sections: [],
    }), { params });
    assert.equal(concurrentSave.status, 409);

    // There are deliberately no detector-generated source sections here.
    const recommendations = await findMeetingPoints(request("POST", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id,
    }), { params: Promise.resolve({ id: remix.id }) });
    assert.equal(recommendations.status, 200);
    const points = (await recommendations.json() as { points: Array<{
      id: string;
      state: string;
      sectionAligned: boolean;
      beatSnapEnabled: boolean;
      reasons: string[];
      target: { timelineStartMs: number; durationMs: number; targetClipId: string };
      vocalSlotEvidence: { status: string; overlapRatio: number | null } | null;
    }> }).points;
    assert.equal(points.length, 1, "a host vocal lane is not an instrumental placement target");
    assert.equal(points[0].state, "ready");
    assert.equal(points[0].sectionAligned, false);
    assert.equal(points[0].beatSnapEnabled, false, "manual vocal source time must not be quantized to a beat");
    assert.ok(points[0].reasons.some((reason) => reason.includes("marked by the user")));
    assert.deepEqual(points[0].vocalSlotEvidence, { status: "measured", overlapRatio: 0.5 });
    assert.ok(points[0].reasons.some((reason) => reason.includes("activity overlaps 50%")));

    // A full backing clip must offer interior phrase-sized slots. Comparing the
    // short selected phrase only to its whole duration previously disabled all
    // of these placements.
    await db.update(remixClips).set({ durationMs: 32_000 }).where(eq(remixClips.id, bedClip.id));
    const interiorResponse = await findMeetingPoints(request("POST", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id,
    }), { params: Promise.resolve({ id: remix.id }) });
    assert.equal(interiorResponse.status, 200);
    const interiorPoints = (await interiorResponse.json() as { points: typeof points }).points;
    assert.equal(interiorPoints.length, 9);
    assert.equal(new Set(interiorPoints.map((point) => point.id)).size, 9);
    assert.equal(interiorPoints[0].target.timelineStartMs, 24_000,
      "the first complete slot after the host vocal ends must rank above the overlapping opening");
    assert.equal(interiorPoints[0].target.durationMs, section.endMs - section.startMs);
    assert.deepEqual(interiorPoints[0].vocalSlotEvidence, { status: "measured", overlapRatio: 0 });
    assert.ok(interiorPoints.every((point) => point.target.targetClipId === bedClip.id
      && point.target.timelineStartMs + point.target.durationMs <= 48_000));
    const interiorAccepted = await acceptMeetingPoint(request("PUT", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id, meetingPointId: interiorPoints[0].id,
    }), { params: Promise.resolve({ id: remix.id }) });
    assert.equal(interiorAccepted.status, 201);
    const [placedTrack] = await db.select().from(remixTracks).where(eq(remixTracks.stemAssetId, vocalStem.id));
    const [placedPhrase] = await db.select().from(remixClips).where(eq(remixClips.remixTrackId, placedTrack.id));
    assert.equal(placedPhrase.timelineStartMs, 24_000);
    assert.equal(placedPhrase.sourceOffsetMs, 250);
    assert.equal(placedPhrase.durationMs, 16_000, "acceptance must not stretch the phrase to the 32-second backing clip");
    await db.delete(remixClips).where(eq(remixClips.id, placedPhrase.id));
    await db.update(remixClips).set({ durationMs: 16_000 }).where(eq(remixClips.id, bedClip.id));

    await db.update(vocalActivityIntervals).set({ confidence: 0.49 })
      .where(eq(vocalActivityIntervals.id, hostActivity.id));
    const weakHostRecommendations = await findMeetingPoints(request("POST", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id,
    }), { params: Promise.resolve({ id: remix.id }) });
    const weakHostPoints = (await weakHostRecommendations.json() as { points: typeof points }).points;
    assert.ok(weakHostPoints.length > 0);
    assert.ok(weakHostPoints.every((point) => point.vocalSlotEvidence?.status === "unavailable"),
      "low-confidence activity must not be presented as a measured clear vocal slot");

    await db.update(vocalActivityIntervals).set({ confidence: 0.9 })
      .where(eq(vocalActivityIntervals.id, hostActivity.id));
    await db.update(stemAssets).set({ checksumSha256: "h".repeat(64) }).where(eq(stemAssets.id, hostVocalStem.id));
    const staleHostRecommendations = await findMeetingPoints(request("POST", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id,
    }), { params: Promise.resolve({ id: remix.id }) });
    const staleHostPoints = (await staleHostRecommendations.json() as { points: typeof points }).points;
    assert.ok(staleHostPoints.length > 0);
    assert.ok(staleHostPoints.every((point) => point.vocalSlotEvidence?.status === "unavailable"),
      "stale host-vocal activity must remain unavailable, not become a measured silent window");

    const accepted = await acceptMeetingPoint(request("PUT", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id, meetingPointId: points[0].id,
    }), { params: Promise.resolve({ id: remix.id }) });
    assert.equal(accepted.status, 201);
    const [vocalTrack] = await db.select().from(remixTracks).where(eq(remixTracks.stemAssetId, vocalStem.id));
    const [vocalClip] = await db.select().from(remixClips).where(eq(remixClips.remixTrackId, vocalTrack.id));
    assert.equal(vocalTrack.stemAssetId, vocalStem.id);
    assert.equal(vocalClip.sourceOffsetMs, section.startMs);
    assert.equal(vocalClip.durationMs, bedClip.durationMs);
    assert.equal(vocalClip.tempoSyncEnabled, false);
    assert.equal(vocalClip.beatSnapEnabled, false);

    // The standard Studio save route resolves beat snapping from the persisted
    // clip flag. A later ordinary edit/save must retain the marked pickup too.
    const hydrated = await readRemix(request("GET", "/"), { params: Promise.resolve({ id: remix.id }) });
    const hydratedBody = await hydrated.json() as {
      remix: Record<string, unknown>;
      tracks: Array<Record<string, unknown>>;
      automation: unknown[];
    };
    const savedAgain = await saveRemix(request("PUT", "/", {
      ...hydratedBody.remix,
      tracks: hydratedBody.tracks,
      automation: hydratedBody.automation,
      expectedVersion: hydratedBody.remix.version,
    }), { params: Promise.resolve({ id: remix.id }) });
    assert.equal(savedAgain.status, 200);
    const [clipAfterSave] = await db.select().from(remixClips).where(eq(remixClips.remixTrackId, vocalTrack.id));
    assert.equal(clipAfterSave.sourceOffsetMs, section.startMs, "a normal persisted save must not move the human-marked vocal pickup");
    assert.equal(clipAfterSave.beatSnapEnabled, false);

    // Compare both performances, not just how much of the host window is busy.
    await db.delete(remixClips).where(eq(remixClips.id, clipAfterSave.id));
    await db.update(remixClips).set({ durationMs: 32_000 }).where(eq(remixClips.id, bedClip.id));
    await db.update(stemAssets).set({ checksumSha256: "9".repeat(64) }).where(eq(stemAssets.id, hostVocalStem.id));
    const [donorAnalysis] = await db.insert(vocalAnalyses).values({
      projectId: project.id, sourceAssetId: vocalSource.id, stemAssetId: vocalStem.id,
      status: "complete", stage: "complete", attempts: 1, idempotencyKey: crypto.randomUUID(),
      analysisEngine: "fixture", analysisEngineVersion: "1",
      sourceChecksumSha256: vocalSource.checksumSha256, stemChecksumSha256: vocalStem.checksumSha256,
      startedAt: new Date(), analyzedAt: new Date(), completedAt: new Date(),
    }).returning({ id: vocalAnalyses.id });
    const [donorActivity] = await db.insert(vocalActivityIntervals).values({
      vocalAnalysisId: donorAnalysis.id, intervalIndex: 0, startMs: 8_250, endMs: 16_250, confidence: 0.9,
    }).returning({ id: vocalActivityIntervals.id });
    const pairedPoints = async () => {
      const response = await findMeetingPoints(request("POST", "/", {
        stemAssetId: vocalStem.id, sourceSectionId: section.id,
      }), { params: Promise.resolve({ id: remix.id }) });
      assert.equal(response.status, 200);
      return (await response.json() as { points: Array<typeof points[number] & {
        vocalCollisionEvidence: { status: string; overlapRatio: number | null };
      }> }).points;
    };
    const responsePattern = await pairedPoints();
    assert.equal(responsePattern[0].target.timelineStartMs, 16_000,
      "incoming vocals start after the host stops; incoming rests must not be penalized");
    assert.equal(responsePattern[0].vocalCollisionEvidence.overlapRatio, 0);
    assert.equal(responsePattern[0].vocalSlotEvidence?.overlapRatio, 0.5,
      "whole-window occupancy remains visible and distinct from actual paired collision");

    const timingMap = createPersistedClipTempoMap({
      clipId: hostVocalClip.id, remixTrackId: hostVocalTrack.id, stemAssetId: hostVocalStem.id,
      sourceAssetId: hostVocalSource.id, sourceChecksumSha256: hostVocalSource.checksumSha256,
      stemChecksumSha256: hostVocalStem.checksumSha256!,
      sourceOffsetMs: 0, timelineStartMs: 16_000, durationMs: 16_000, sessionTempoBpm: 120, baseStretchRatio: 1,
      map: {
        points: [{ sourceMs: 0, outputMs: 0 }, { sourceMs: 8_000, outputMs: 8_080 }, { sourceMs: 16_000, outputMs: 16_000 }],
        baselineFit: { matchedBeats: 2, comparedBeats: 3, meanErrorMs: 10 },
        correctedFit: { matchedBeats: 2, comparedBeats: 3, meanErrorMs: 1 },
        maximumRateDeviationPercent: 1.1, entryShiftMs: 0,
      },
    });
    assert.ok(timingMap);
    await db.update(remixClips).set({ tempoSyncEnabled: true }).where(eq(remixClips.id, hostVocalClip.id));
    const [mappedVersion] = await db.insert(remixVersions).values({
      remixSessionId: remix.id, createdById: LOCAL_OWNER_ID, name: "Temporary local timing evidence",
      snapshot: JSON.stringify({ mashupPlan: { clipTimingMaps: [timingMap] } }),
    }).returning();
    const warpedPattern = await pairedPoints();
    assert.equal(warpedPattern[0].target.timelineStartMs, 18_000,
      "persisted host timing moves the tail 80 ms; the formerly clear 16-second slot is no longer clear");
    assert.equal(warpedPattern.find((point) => point.target.timelineStartMs === 16_000)?.vocalCollisionEvidence.overlapRatio, 0.01);
    await db.update(remixVersions).set({
      snapshot: JSON.stringify({ mashupPlan: { clipTimingMaps: [{ ...timingMap, sourceChecksumSha256: "e".repeat(64) }] } }),
    }).where(eq(remixVersions.id, mappedVersion.id));
    const staleMap = await pairedPoints();
    assert.equal(staleMap.find((point) => point.target.timelineStartMs === 16_000)?.vocalCollisionEvidence.status, "unavailable",
      "a mismatched saved timing map cannot fall back to a plausible but wrong constant clock");
    await db.update(remixClips).set({ tempoSyncEnabled: false }).where(eq(remixClips.id, hostVocalClip.id));
    assert.equal((await pairedPoints())[0].target.timelineStartMs, 16_000,
      "a saved map must not affect activity while tempo synchronization is disabled");
    await db.delete(remixVersions).where(eq(remixVersions.id, mappedVersion.id));

    await db.update(vocalActivityIntervals).set({ startMs: 250, endMs: 8_250 }).where(eq(vocalActivityIntervals.id, donorActivity.id));
    const simultaneousPattern = await pairedPoints();
    assert.equal(simultaneousPattern[0].target.timelineStartMs, 24_000,
      "changing the incoming performance alone must change the selected slot");
    assert.equal(simultaneousPattern.find((point) => point.target.timelineStartMs === 16_000)?.vocalCollisionEvidence.overlapRatio, 1);
    await db.update(vocalActivityIntervals).set({ confidence: 0.49 }).where(eq(vocalActivityIntervals.id, donorActivity.id));
    assert.ok((await pairedPoints()).every((point) => point.vocalCollisionEvidence.status === "unavailable"),
      "weak donor evidence must not manufacture a zero-collision score");
    await db.update(vocalActivityIntervals).set({ confidence: 0.9 }).where(eq(vocalActivityIntervals.id, donorActivity.id));

    await db.update(stemAssets).set({ checksumSha256: "h".repeat(64) }).where(eq(stemAssets.id, hostVocalStem.id));
    const localUnknown = await pairedPoints();
    assert.equal(localUnknown[0].target.timelineStartMs, 32_000,
      "a stale earlier host clip must not make later non-overlapping slots unknowable");
    assert.equal(localUnknown[0].vocalCollisionEvidence.overlapRatio, 0);
    assert.equal(localUnknown.find((point) => point.target.timelineStartMs === 16_000)?.vocalCollisionEvidence.status, "unavailable");
    await db.update(stemAssets).set({ checksumSha256: "9".repeat(64) }).where(eq(stemAssets.id, hostVocalStem.id));

    await db.update(remixTracks).set({ muted: true }).where(eq(remixTracks.id, hostVocalTrack.id));
    assert.ok((await pairedPoints()).every((point) => point.vocalSlotEvidence?.status === "no-existing-vocal-clip"),
      "muted host vocals must not count as audible collisions");
    await db.update(remixTracks).set({ muted: false }).where(eq(remixTracks.id, hostVocalTrack.id));
    await db.update(remixClips).set({ gain: 0 }).where(eq(remixClips.remixTrackId, hostVocalTrack.id));
    assert.ok((await pairedPoints()).every((point) => point.vocalSlotEvidence?.status === "no-existing-vocal-clip"),
      "zero-gain host clips must not influence placement");
    await db.update(remixClips).set({ gain: 1 }).where(eq(remixClips.remixTrackId, hostVocalTrack.id));

    await db.update(remixTracks).set({ solo: true }).where(eq(remixTracks.id, bedTrack.id));
    const soloPoints = await pairedPoints();
    assert.ok(soloPoints.every((point) => point.vocalSlotEvidence?.status === "no-existing-vocal-clip"),
      "solo-excluded host vocals must not influence placement");
    const acceptedWhileSolo = await acceptMeetingPoint(request("PUT", "/", {
      stemAssetId: vocalStem.id, sourceSectionId: section.id, meetingPointId: soloPoints[0].id,
    }), { params: Promise.resolve({ id: remix.id }) });
    assert.equal(acceptedWhileSolo.status, 201);
    const donorTracks = await db.select().from(remixTracks).where(eq(remixTracks.stemAssetId, vocalStem.id));
    assert.ok(donorTracks.some((track) => track.solo && !track.muted),
      "accepting a vocal with a soloed backing must create an audible lane, not an excluded one");
    assert.equal(donorTracks.find((track) => track.id === vocalTrack.id)?.solo, false,
      "do not silently change the earlier lane's mix controls to make the new phrase audible");

    await verifyVolumeAndBackingContinuity({
      remixId: remix.id, sectionId: section.id, vocalStemId: vocalStem.id,
      bedTrackId: bedTrack.id, bedClipId: bedClip.id, hostTrackId: hostVocalTrack.id,
    });

    await db.update(stemAssets).set({ checksumSha256: "e".repeat(64) }).where(eq(stemAssets.id, vocalStem.id));
    const stale = await readVocalSections(request("GET", "/"), { params });
    assert.equal((await stale.json() as { stale: boolean }).stale, true);
    const staleSave = await saveVocalSections(request("PUT", "/", { expectedRevision: 1, sections: [section] }), { params });
    assert.equal(staleSave.status, 409);
    const confirmed = await saveVocalSections(request("PUT", "/", {
      expectedRevision: 1, confirmCurrentAudio: true, sections: [section],
    }), { params });
    assert.equal(confirmed.status, 200);
    assert.equal((await confirmed.json() as { revision: number }).revision, 2);
    assert.equal((await db.select().from(manualVocalSectionSets).where(eq(manualVocalSectionSets.remixSessionId, remix.id))).length, 1);
  } finally {
    const sessions = await db.select({ id: remixSessions.id }).from(remixSessions).where(eq(remixSessions.projectId, project.id));
    if (sessions.length) {
      const tracks = await db.select({ id: remixTracks.id }).from(remixTracks)
        .where(inArray(remixTracks.remixSessionId, sessions.map((session) => session.id)));
      if (tracks.length) await db.delete(remixClips).where(inArray(remixClips.remixTrackId, tracks.map((track) => track.id)));
    }
    await db.delete(projects).where(eq(projects.id, project.id));
  }
});
