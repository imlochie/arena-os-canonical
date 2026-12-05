import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVocalActivityCollision } from "../vocal-collision";
import { projectVocalActivityToTimeline } from "../musical-meeting-points";
import type { VocalActivityInterval } from "../vocal-analysis";

const range = (startMs: number, endMs: number, confidence = 0.9): VocalActivityInterval => ({ startMs, endMs, confidence });
const compare = (donor: VocalActivityInterval[] | null, host: VocalActivityInterval[] | null) =>
  compareVocalActivityCollision({ timelineStartMs: 0, durationMs: 16_000, donor, host });

test("paired activity distinguishes call-and-response from simultaneous vocals at equal host occupancy", () => {
  assert.deepEqual(compare([range(8_000, 16_000)], [range(0, 8_000)]), {
    status: "measured", overlapRatio: 0, donorActiveMs: 8_000, collisionMs: 0,
  });
  assert.deepEqual(compare([range(0, 8_000)], [range(0, 8_000)]), {
    status: "measured", overlapRatio: 1, donorActiveMs: 8_000, collisionMs: 8_000,
  });
});

test("overlap uses active vocal time as denominator and unions duplicate intervals", () => {
  assert.deepEqual(compare([range(0, 4_000), range(2_000, 6_000)], [range(3_000, 5_000), range(4_000, 6_000)]), {
    status: "measured", overlapRatio: 0.5, donorActiveMs: 6_000, collisionMs: 3_000,
  });
});

test("weak host detections are uncertain only where the donor actually sings", () => {
  assert.equal(compare([range(8_000, 16_000)], [range(0, 8_000, 0.49)]).status, "measured");
  assert.equal(compare([range(0, 8_000)], [range(0, 8_000, 0.49)]).status, "unavailable");
  assert.equal(compare([range(0, 8_000)], [range(0, 4_000), range(4_000, 8_000, 0.49)]).status, "unavailable");
});

test("weak or absent donor evidence cannot earn a false clear-fit score", () => {
  assert.equal(compare([range(0, 8_000, 0.49)], []).status, "unavailable");
  assert.equal(compare([], []).status, "no-donor-activity");
  assert.equal(compare(null, []).status, "unavailable");
  assert.equal(compare([range(0, 8_000)], null).status, "unavailable");
});

test("source windows and tempo transforms are applied to both performances before comparison", () => {
  const donor = projectVocalActivityToTimeline({
    timelineStartMs: 10_000, sourceOffsetMs: 2_000, sourceDurationMs: 20_000,
    durationMs: 8_000, tempoRatio: 0.5, intervals: [range(3_000, 5_000)],
  });
  const host = projectVocalActivityToTimeline({
    timelineStartMs: 10_000, sourceOffsetMs: 8_000, sourceDurationMs: 30_000,
    durationMs: 8_000, tempoRatio: 2, intervals: [range(16_000, 20_000)],
  });
  assert.deepEqual(compareVocalActivityCollision({ timelineStartMs: 10_000, durationMs: 8_000, donor, host }), {
    status: "measured", overlapRatio: 0.5, donorActiveMs: 4_000, collisionMs: 2_000,
  });
});

test("persisted local timing maps govern projected activity instead of a competing constant clock", () => {
  const projected = projectVocalActivityToTimeline({
    timelineStartMs: 10_000, sourceOffsetMs: 2_000, sourceDurationMs: 20_000,
    durationMs: 8_000, tempoRatio: 1, intervals: [range(4_000, 8_000)],
    tempoMapPoints: [
      { sourceMs: 0, outputMs: 0 }, { sourceMs: 4_000, outputMs: 4_040 }, { sourceMs: 8_000, outputMs: 8_000 },
    ],
  });
  assert.deepEqual(projected, [range(12_020, 16_020)]);
  assert.equal(projectVocalActivityToTimeline({
    timelineStartMs: 0, sourceOffsetMs: 0, sourceDurationMs: 20_000, durationMs: 8_000,
    tempoRatio: 1, intervals: [range(0, 1_000)],
    tempoMapPoints: [{ sourceMs: 0, outputMs: 0 }, { sourceMs: 4_000, outputMs: 4_000 }],
  }), null, "a stale duration map must not be used as if it described the current clip");
});

test("out-of-window activity cannot contaminate a slot and malformed input fails explicitly", () => {
  assert.equal(compare([range(0, 4_000), range(20_000, 22_000, 0.1)], []).status, "measured");
  assert.equal(compare([range(0, 4_000)], [range(-1, 2_000)]).status, "unavailable");
  assert.equal(compare([range(0, 4_000)], [range(1_000, 500)]).status, "unavailable");
  assert.equal(compare([range(0, 4_000)], [range(1_000, 2_000, Number.NaN)]).status, "unavailable");
  assert.equal(compareVocalActivityCollision({ timelineStartMs: 0, durationMs: 0, donor: [], host: [] }).status, "unavailable");
});
