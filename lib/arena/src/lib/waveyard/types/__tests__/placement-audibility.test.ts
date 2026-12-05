import assert from "node:assert/strict";
import { test } from "node:test";
import { positiveVolumeWindows, activityWithinAudibleWindows } from "../arrangement-audibility";
import { joinContinuousBackingTargets } from "../backing-continuity";
import { manualVocalPlacementWindows, type MeetingPointTargetRegion } from "../musical-meeting-points";
import { evaluateAutomation } from "../arrangement-automation";

test("explicit volume automation overrides the static fader, including clamped lane boundaries", () => {
  const window = { timelineStartMs: 16_000, durationMs: 16_000 };
  assert.deepEqual(positiveVolumeWindows({ ...window, staticVolume: 0, points: [] }), []);
  assert.deepEqual(positiveVolumeWindows({ ...window, staticVolume: 0, points: [{ timelineMs: 20_000, value: 1 }] }),
    [{ startMs: 16_000, endMs: 32_000 }]);
  assert.deepEqual(positiveVolumeWindows({ ...window, staticVolume: 1, points: [{ timelineMs: 20_000, value: 0 }] }), []);
});

test("zero plateaus are excluded, but positive fades and quiet nonzero values are not invented silence", () => {
  const points = [
    { timelineMs: 0, value: 1 }, { timelineMs: 2_000, value: 0 },
    { timelineMs: 6_000, value: 0 }, { timelineMs: 6_500, value: 0.00001 },
  ];
  const windows = positiveVolumeWindows({ timelineStartMs: 0, durationMs: 10_000, staticVolume: 0, points });
  assert.deepEqual(windows, [{ startMs: 0, endMs: 2_000 }, { startMs: 6_000, endMs: 10_000 }]);
  for (let timeMs = 0.5; timeMs < 10_000; timeMs += 1) {
    assert.equal(windows!.some((window) => timeMs >= window.startMs && timeMs < window.endMs),
      evaluateAutomation(points, timeMs, 0) > 0, "support must match the playback/export automation evaluator");
  }
});

test("detector uncertainty is retained where potentially audible, not where the fader explicitly silences it", () => {
  assert.deepEqual(activityWithinAudibleWindows([
    { startMs: 0, endMs: 8_000, confidence: 0.49 }, { startMs: 8_000, endMs: 16_000, confidence: 0.9 },
  ], [{ startMs: 6_000, endMs: 10_000 }]), [
    { startMs: 6_000, endMs: 8_000, confidence: 0.49 }, { startMs: 8_000, endMs: 10_000, confidence: 0.9 },
  ]);
  assert.equal(activityWithinAudibleWindows([], null), null);
  assert.equal(positiveVolumeWindows({ timelineStartMs: 0, durationMs: 10_000, staticVolume: 1,
    points: [{ timelineMs: 0, value: Number.NaN }] }), null);
});

function backing(overrides: Partial<MeetingPointTargetRegion> = {}): MeetingPointTargetRegion {
  return {
    targetClipId: "left", sourceAssetId: "bed-source", sourceChecksumSha256: "bed-sha",
    timelineStartMs: 16_000, durationMs: 8_000, barCount: 4, sectionId: null, beatAligned: true,
    analysis: { status: "complete", sourceChecksumSha256: "bed-sha", bpm: 120, musicalKey: "C major",
      beatGridMs: Array.from({ length: 121 }, (_, index) => index * 500) },
    backingSequence: {
      remixTrackId: "bed-lane", stemAssetId: "bed-stem", sourceStartMs: 0, sourceEndMs: 8_000,
      tempoRatio: 1, keySyncEnabled: false, gain: 1, fadeInMs: 0, fadeOutMs: 0,
    }, ...overrides,
  };
}
const left = backing();
const right = backing({
  targetClipId: "right", timelineStartMs: 24_000,
  backingSequence: { ...left.backingSequence!, sourceStartMs: 8_000, sourceEndMs: 16_000 },
});

test("an intact selected vocal can span a clean backing split without changing source clips", () => {
  const before = JSON.stringify([left, right]);
  const merged = joinContinuousBackingTargets([right, left]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].durationMs, 16_000);
  assert.deepEqual(merged[0].backingClipIds, ["left", "right"]);
  const source = {
    sourceAssetId: "donor", stemAssetId: "donor-vocal", sourceChecksumSha256: "donor-sha",
    sectionId: "manual-verse", startBeatIndex: 0, endBeatIndex: 32, startMs: 250, endMs: 16_250,
    phraseBoundaryStart: false, phraseBoundaryEnd: false, sectionEvidence: "manual" as const,
    analysis: { ...left.analysis!, sourceChecksumSha256: "donor-sha" },
  };
  assert.equal(manualVocalPlacementWindows({ source, targets: [left, right], remixBpm: 120 }).length, 0);
  const windows = manualVocalPlacementWindows({ source, targets: merged, remixBpm: 120 });
  assert.equal(windows.length, 1);
  assert.equal(windows[0].durationMs, 16_000);
  assert.equal(JSON.stringify([left, right]), before);
});

test("arrangement gaps, reordered source passages, other stems, fades and rate changes cannot masquerade as clean splits", () => {
  const incompatible = [
    { ...right, timelineStartMs: 24_001 },
    { ...right, timelineStartMs: 23_999 },
    { ...right, sourceAssetId: "different-song" },
    { ...right, sourceChecksumSha256: "changed-bytes" },
    { ...right, backingSequence: { ...right.backingSequence!, sourceStartMs: 16_000, sourceEndMs: 24_000 } },
    { ...right, backingSequence: { ...right.backingSequence!, stemAssetId: "different-stem" } },
    { ...right, backingSequence: { ...right.backingSequence!, tempoRatio: 0.8 } },
    { ...right, backingSequence: { ...right.backingSequence!, keySyncEnabled: true } },
    { ...right, backingSequence: { ...right.backingSequence!, fadeInMs: 50 } },
    { ...right, backingSequence: { ...right.backingSequence!, gain: 0.5 } },
    { ...right, backingSequence: undefined },
  ];
  for (const other of incompatible) assert.equal(joinContinuousBackingTargets([left, other]).length, 2);
});
