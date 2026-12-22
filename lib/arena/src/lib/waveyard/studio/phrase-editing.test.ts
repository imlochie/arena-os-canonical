import test from "node:test";
import assert from "node:assert/strict";
import {
  createPersistedClipTempoMap,
  localTempoSourceAtOutputMs,
} from "./local-tempo-map";
import {
  moveVocalPhrase,
  sourceBeatToTimelineMs,
  vocalPhrasesOnClip,
} from "./phrase-editing";
import type { RemixClipInput } from "../remix";

const ids = {
  clip: "11111111-1111-4111-8111-111111111111",
  track: "22222222-2222-4222-8222-222222222222",
  stem: "33333333-3333-4333-8333-333333333333",
  source: "44444444-4444-4444-8444-444444444444",
};

const variableMap = createPersistedClipTempoMap({
  clipId: ids.clip,
  remixTrackId: ids.track,
  stemAssetId: ids.stem,
  sourceAssetId: ids.source,
  sourceChecksumSha256: "a".repeat(64),
  stemChecksumSha256: "b".repeat(64),
  sourceOffsetMs: 0,
  timelineStartMs: 2_000,
  durationMs: 6_000,
  sessionTempoBpm: 120,
  baseStretchRatio: 1,
  map: {
    points: [
      { sourceMs: 0, outputMs: 0 },
      { sourceMs: 2_000, outputMs: 1_990 },
      { sourceMs: 4_000, outputMs: 4_020 },
      { sourceMs: 6_000, outputMs: 6_000 },
    ],
    baselineFit: { matchedBeats: 12, comparedBeats: 16, meanErrorMs: 35 },
    correctedFit: { matchedBeats: 15, comparedBeats: 16, meanErrorMs: 8 },
    maximumRateDeviationPercent: 1.5,
    entryShiftMs: 0,
  },
});
assert.ok(variableMap);

const clip: RemixClipInput & { id: string } = {
  id: ids.clip,
  stemAssetId: ids.stem,
  timelineStartMs: 2_000,
  durationMs: 6_000,
  sourceOffsetMs: 0,
  gain: 0.6,
  fadeInMs: 0,
  fadeOutMs: 0,
  tempoSyncEnabled: true,
  keySyncEnabled: false,
  pitchShiftSemitones: -3,
  sourceRate: null,
  beatSnapEnabled: false,
  localTempoMap: variableMap!,
};

test("voice entries map through the actual piecewise clip transform, not remix BPM", () => {
  const phrases = vocalPhrasesOnClip(clip, [
    { id: "early", startMs: 1_000, endMs: 1_500, confidence: 0.9 },
    { id: "late", startMs: 4_000, endMs: 5_000, confidence: 0.82 },
  ]);
  assert.equal(phrases.length, 2);
  assert.equal(phrases[0]!.timelineStartMs, 2_995);
  assert.equal(phrases[0]!.timelineEndMs, 3_492.5);
  assert.equal(phrases[1]!.timelineStartMs, 6_020);
  assert.equal(phrases[1]!.timelineEndMs, 7_010);
});

test("a phrase move partitions only that voice, retaining source, pitch, gain and child timing maps", () => {
  const phrase = vocalPhrasesOnClip(clip, [
    { id: "selected", startMs: 1_000, endMs: 1_500, confidence: 0.94 },
  ])[0]!;
  const slices = moveVocalPhrase(clip, ids.track, phrase, 350, () => crypto.randomUUID());
  assert.ok(slices);
  assert.equal(slices.length, 3);
  assert.deepEqual(slices.map((slice) => slice.phrase), [false, true, false]);
  assert.deepEqual(slices.map((slice) => slice.clip.timelineStartMs), [2_000, 3_345, 3_493]);
  assert.deepEqual(slices.map((slice) => slice.clip.sourceOffsetMs), [0, 1_000, 1_500]);
  for (const slice of slices) {
    assert.equal(slice.clip.stemAssetId, ids.stem);
    assert.equal(slice.clip.pitchShiftSemitones, -3);
    assert.equal(slice.clip.gain, 0.6);
    assert.equal(slice.clip.sourceRate, null);
    assert.ok(slice.timingMap);
    assert.equal(slice.timingMap!.clipId, slice.clip.id);
    assert.equal(slice.timingMap!.remixTrackId, ids.track);
    assert.equal(slice.timingMap!.sourceOffsetMs, slice.clip.sourceOffsetMs);
    assert.equal(slice.timingMap!.timelineStartMs, slice.clip.timelineStartMs);
    assert.equal(slice.timingMap!.durationMs, slice.clip.durationMs);
    assert.equal(localTempoSourceAtOutputMs(slice.timingMap!, slice.clip.durationMs),
      slice.timingMap!.points.at(-1)!.sourceMs);
  }
  assert.deepEqual(slices.map((slice) =>
    slice.clip.sourceOffsetMs + (slice.timingMap!.points.at(-1)!.sourceMs),
  ), [1_000, 1_500, 6_000]);
  assert.equal(slices.reduce((total, slice) => total + slice.clip.durationMs, 0), clip.durationMs);
});

test("lead beat nudges map measured source beats through a variable-tempo lead clip", () => {
  const sourceBeatMs = 3_000;
  const timelineMs = sourceBeatToTimelineMs(clip, sourceBeatMs);
  assert.equal(timelineMs, 5_005);
  assert.notEqual(timelineMs, clip.timelineStartMs + sourceBeatMs);
});
