import assert from "node:assert/strict";
import test from "node:test";
import { regularDrumPulse } from "./drum-pulse";
import { selectLiveTempoAnalysis } from "../library/session-logic";

const attacks = (bpm: number, count: number, offset = 0) =>
  Array.from({ length: count }, (_, i) => ({
    timestampMs: Math.round((i * 60000) / bpm + offset + (i % 3) * 3),
  }));

test("regular isolated attacks recover tempo, phase and a clipped final beat", () => {
  const pulse = regularDrumPulse(attacks(118, 126, 105), 119, 64000);
  assert.ok(pulse);
  assert.ok(Math.abs(pulse.bpm - 118) < 0.02);
  assert.ok(Math.abs(pulse.beatGridMs[0]! - 108) < 5);
  assert.ok(pulse.beatGridMs.at(-1)! < 64000);
});

test("a supported subdivision can resolve a weak half-time estimate but not a conflicting full mix", () => {
  const pulse = regularDrumPulse(attacks(144, 150), 72.25, 62500);
  assert.ok(pulse && Math.abs(pulse.bpm - 144) < 0.02);
  const isolatedDrumTempo = {
    ...pulse,
    stemAssetId: "drums",
    sourceChecksumSha256: "a".repeat(64),
    stemChecksumSha256: "b".repeat(64),
    analysisEngine: "isolate",
    analysisEngineVersion: "1.2.0",
  };
  const pick = (bpm: number, bpmConfidence: number) =>
    selectLiveTempoAnalysis({
      bpm,
      bpmConfidence,
      beatConfidence: 0.4,
      beatGridMs: attacks(bpm, 72).map((e) => e.timestampMs),
      isolatedDrumTempo,
    }).evidenceSource;
  assert.equal(pick(72, 0.3), "isolated-drums");
  assert.equal(pick(72, 0.9), "full-mix");
  assert.equal(pick(104, 0.3), "full-mix");
});

test("short, ambiguous, shifting and invalid pulse evidence abstains", () => {
  assert.equal(regularDrumPulse(attacks(110, 16), 110, 25000), null);
  assert.equal(regularDrumPulse(attacks(240, 240), 120, 60000), null);
  assert.equal(regularDrumPulse([...attacks(120, 60), ...attacks(120, 60, 30250)], 120, 61000), null);
  assert.equal(regularDrumPulse(attacks(120, 60), NaN, 31000), null);
  assert.equal(regularDrumPulse([], 120, 31000), null);
});
