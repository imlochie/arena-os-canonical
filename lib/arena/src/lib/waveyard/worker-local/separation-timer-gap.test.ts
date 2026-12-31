import assert from "node:assert/strict";
import test from "node:test";
import { createTimerGapDiagnostic } from "./separation-timer-gap.test-helper.ts";

const s = (wallMs: number, monotonicMs = wallMs, userUs = wallMs * 2000, systemUs = wallMs * 100) =>
  ({ wallMs, monotonicMs, userUs, systemUs });

test("worst timer gap retains exact strict-wall interval and bounded before/after DB and CPU evidence", () => {
  const diagnostic = createTimerGapDiagnostic(s(0), ["pinned-model"]);
  diagnostic.observeProgress(1, 2, "separating", "processing", {phase:"1/4", model:"pinned-model", kind:"chunk", done:1, total:4, percent:5});
  diagnostic.tick(s(20));
  diagnostic.tick(s(1180, 1170, 2_400_000, 130_000)); // unchanged strict wall gap is 1160 ms
  diagnostic.observeProgress(500, 1190, "validating", "finalizing", {}); // in-flight: not after
  diagnostic.observeProgress(1200, 1205, "validating", "finalizing", {});
  diagnostic.tick(s(1220, 1210, 2_500_000, 140_000));
  const result = diagnostic.finish(s(1230, 1220));
  assert.equal(result.ticks, 3);
  assert.equal(result.worst?.wallGapMs, 1160);
  assert.equal(result.worst?.monotonicGapMs, 1150);
  assert.equal(result.worst?.processUserCpuMs, 2360);
  assert.equal(result.worst?.processSystemCpuMs, 128);
  assert.equal(result.worst?.progressBefore?.model, "pinned-model");
  assert.equal(result.worst?.progressBefore?.done, 1);
  assert.equal(result.worst?.progressAfter?.readStartedWallMs, 1200);
  assert.equal(result.worst?.progressAfter?.stage, "validating");
  assert.equal(result.unsampledTail.wallGapMs, 10);
  assert.ok(!("passed" in result));
});

test("later larger gap replaces earlier bracket, malformed private metadata is omitted, and no post-gap sample is invented", () => {
  const diagnostic = createTimerGapDiagnostic(s(0), ["pinned-model"]);
  diagnostic.tick(s(1010));
  diagnostic.observeProgress(1020, 1030, "private-path", "private-status", {phase:"private-phase", model:"private-model", kind:"private-kind", done:Infinity, total:-1, percent:101, url:"private-url"});
  diagnostic.tick(s(1040));
  diagnostic.tick(s(2110));
  const result = diagnostic.finish(s(3600));
  assert.equal(result.worst?.wallGapMs, 1070);
  assert.equal(result.worst?.progressBefore?.observedWallMs, 1030);
  assert.equal(result.worst?.progressBefore?.done, null);
  assert.equal(result.worst?.progressBefore?.model, null);
  assert.equal(result.worst?.progressAfter, null);
  assert.equal(result.unsampledTail.wallGapMs, 1490);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  assert.ok(JSON.stringify(result).length < 3000);
  const empty = createTimerGapDiagnostic(s(0), []).finish(s(1000));
  assert.equal(empty.worst, null);
  assert.equal(empty.ticks, 0);
  assert.equal(empty.unsampledTail.wallGapMs, 1000);
});
