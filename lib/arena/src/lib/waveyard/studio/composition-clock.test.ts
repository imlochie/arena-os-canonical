import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyCompositionClockConflict,
  resolveCompositionClock,
  type CompositionClockReading,
} from "./composition-clock";

/**
 * A reading with no measurement at all.
 */
function empty(): CompositionClockReading {
  return {
    bpm: null,
    bpmConfidence: null,
    beatGridMs: null,
    beatConfidence: null,
    downbeatGridMs: null,
    downbeatConfidence: null,
  };
}

function reading(overrides: Partial<CompositionClockReading>): CompositionClockReading {
  return { ...empty(), ...overrides };
}

test("a conflicting retained pulse never replaces the verified lead clock", () => {
  // The reported case: a bed verified at 121.998 BPM whose retained backing
  // measures 80.75 BPM once the drums and bass are gone.
  const lead = reading({
    bpm: 121.998,
    bpmConfidence: 0.94,
    beatGridMs: Array.from({ length: 240 }, (_, index) => Math.round(index * 491.8)),
    beatConfidence: 0.91,
    downbeatGridMs: Array.from({ length: 60 }, (_, index) => Math.round(index * 1967.2)),
    downbeatConfidence: 0.88,
  });
  const retained = reading({
    bpm: 80.75,
    bpmConfidence: 0.81,
    beatGridMs: Array.from({ length: 240 }, (_, index) => Math.round(index * 743.3)),
    beatConfidence: 0.77,
  });

  const resolution = resolveCompositionClock({ lead, retained });
  assert.equal(resolution.source, "lead-clock");
  assert.equal(resolution.bpm, 121.998);
  assert.equal(resolution.bpmConfidence, 0.94);
  assert.deepEqual(resolution.beatGridMs, lead.beatGridMs);
  assert.deepEqual(resolution.downbeatGridMs, lead.downbeatGridMs);
  assert.ok(resolution.conflict, "the conflicting reading must be reported, not dropped");
  assert.equal(resolution.conflict.kind, "outside-safe-stretch");
  assert.equal(resolution.conflict.retainedBpm, 80.75);
  assert.ok(Math.abs(resolution.conflict.ratio! - 80.75 / 121.998) < 1e-9);
  assert.ok(resolution.warnings.some((warning) => /121\.998|80\.75/.test(warning)));
  assert.ok(resolution.rationale.some((line) => /keeps the lead's verified/i.test(line)));
});

test("the retained reading supplies the clock only when the lead has none", () => {
  const retained = reading({
    bpm: 80.75,
    bpmConfidence: 0.81,
    beatGridMs: Array.from({ length: 120 }, (_, index) => index * 743),
    beatConfidence: 0.79,
  });

  const supplied = resolveCompositionClock({ lead: empty(), retained });
  assert.equal(supplied.source, "retained-backing");
  assert.equal(supplied.bpm, 80.75);
  assert.deepEqual(supplied.beatGridMs, retained.beatGridMs);
  assert.equal(supplied.conflict, null);
  assert.ok(supplied.warnings.some((warning) => /retained backing/i.test(warning)));

  const untrusted = resolveCompositionClock({
    lead: empty(),
    retained: reading({ bpm: 80.75, bpmConfidence: 0.4 }),
  });
  assert.equal(untrusted.source, "unavailable");
  assert.equal(untrusted.bpm, null);
  assert.ok(untrusted.warnings.some((warning) => /no verified tempo/i.test(warning)));
});

test("a half/double alias of the same pulse is not a conflicting pulse", () => {
  const lead = reading({ bpm: 120, bpmConfidence: 0.9 });
  const retained = reading({ bpm: 60, bpmConfidence: 0.86 });
  const resolution = resolveCompositionClock({ lead, retained });
  assert.equal(resolution.source, "lead-clock");
  assert.equal(resolution.bpm, 120);
  assert.equal(resolution.conflict?.kind, "half-double-alias");
  assert.ok(!resolution.warnings.some((warning) => /kept; the retained stems may not line up/i.test(warning)),
    "an alias is not a failure state");
});

test("a small disagreement inside the live Fit range stays on the lead clock", () => {
  const lead = reading({ bpm: 120, bpmConfidence: 0.9 });
  const retained = reading({ bpm: 116, bpmConfidence: 0.9 });
  const resolution = resolveCompositionClock({ lead, retained });
  assert.equal(resolution.bpm, 120);
  assert.equal(resolution.conflict?.kind, "within-safe-stretch");
});

test("the conflict boundary is the live Fit stretch range, not a new threshold", () => {
  const lead = reading({ bpm: 100, bpmConfidence: 0.9 });
  // 0.80x is the live Fit minimum: still a fit.
  const atLimit = classifyCompositionClockConflict({
    leadBpm: 100,
    retainedBpm: 80,
    lead,
    retained: reading({ bpm: 80, bpmConfidence: 0.9 }),
  });
  assert.equal(atLimit?.kind, "within-safe-stretch");
  // Just outside it: a different pulse, not a fit.
  const beyond = classifyCompositionClockConflict({
    leadBpm: 100,
    retainedBpm: 79.5,
    lead,
    retained: reading({ bpm: 79.5, bpmConfidence: 0.9 }),
  });
  assert.equal(beyond?.kind, "outside-safe-stretch");
});

test("an unclassifiable disagreement is reported instead of being resolved silently", () => {
  const lead = reading({ bpm: 121.998, bpmConfidence: 0.94 });
  const retained = reading({ bpm: 80.75, bpmConfidence: 0.3 });
  const resolution = resolveCompositionClock({ lead, retained });
  assert.equal(resolution.source, "lead-clock");
  assert.equal(resolution.bpm, 121.998);
  assert.equal(resolution.conflict, null,
    "an untrusted retained reading is not a conflict with a trusted clock");
});

test("a retained grid on the same clock can complete a lead without a grid", () => {
  const retainedGrid = Array.from({ length: 90 }, (_, index) => index * 500);
  const resolution = resolveCompositionClock({
    lead: reading({ bpm: 121.998, bpmConfidence: 0.94 }),
    retained: reading({
      bpm: 121.6,
      bpmConfidence: 0.8,
      beatGridMs: retainedGrid,
      beatConfidence: 0.8,
    }),
  });
  assert.equal(resolution.source, "lead-clock");
  assert.deepEqual(resolution.beatGridMs, retainedGrid);
  assert.ok(resolution.rationale.some((line) => /beat grid comes from the retained-backing measurement/i.test(line)));
});
