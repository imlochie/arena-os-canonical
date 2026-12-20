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

test("sparse alternate beats recover a measured double pulse without inventing a clock", () => {
  const period = 60000 / 145;
  const durationMs = 55000;
  const time = (beat: number) => ({ timestampMs: Math.round(95 + beat * period + (beat % 3)) });
  const even = Array.from({ length: 66 }, (_, k) => k)
    .filter(k => k % 5 < 3 || k === 65).map(k => time(k * 2));
  const spread = Array.from({ length: 16 }, (_, k) => time(k * 8 + 3));
  const clustered = Array.from({ length: 16 }, (_, k) => time(k * 2 + 1));
  const sorted = (offbeats: typeof spread) => [...even, ...offbeats].sort((a,b) => a.timestampMs - b.timestampMs);
  const fast = regularDrumPulse(sorted(spread), 72.788, durationMs);
  assert.ok(fast && Math.abs(fast.bpm - 145) < .02);
  assert.ok(fast.bpmConfidence >= .5 && fast.bpmConfidence <= .72);
  assert.ok(Math.abs(fast.beatGridMs[0]! - 95) < 4, "recover the attack phase, not just the tempo");
  const picked = selectLiveTempoAnalysis({
    bpm: 72.788, bpmConfidence: .32, beatConfidence: .532,
    beatGridMs: even.map(event => event.timestampMs),
    isolatedDrumTempo: {
      ...fast, stemAssetId: "exact-deep-drums", sourceChecksumSha256: "a".repeat(64),
      stemChecksumSha256: "b".repeat(64), analysisEngine: "isolate", analysisEngineVersion: "test",
    },
  });
  assert.equal(picked.evidenceSource, "isolated-drums");
  assert.ok(Math.abs(picked.bpm! - 145) < .02);
  for (const offbeats of [[], clustered, spread.map((event, i) =>
    i >= 8 ? { timestampMs: event.timestampMs + 80 } : event)]) {
    const slow = regularDrumPulse(sorted(offbeats), 72.788, durationMs);
    assert.ok(slow && Math.abs(slow.bpm - 72.5) < .02, "unproven subdivisions keep the verified slow pulse");
  }
});

test("a sparse full track needs two nonoverlapping, phase-consistent subdivision proofs", () => {
  const durationMs = 169_000;
  const period = 60_000 / 145;
  function arrangement(mode: "aligned" | "one-section" | "phase-shift") {
    let rng = 3;
    const events: {timestampMs: number}[] = [];
    for (let beat = 0; 100 + beat * period < durationMs - 70; beat++) {
      const t = 100 + beat * period;
      const first = t >= 21_000 && t <= 68_000;
      const second = t >= 99_000 && t <= 145_000;
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const draw = rng / 2 ** 32;
      if (beat % 2 === 0 ? draw < (first || second ? .68 : .32)
        : draw < .24 && (first || second && mode !== "one-section")) {
        events.push({ timestampMs: Math.round(t + beat % 7 - 3 + (second && mode === "phase-shift" ? 65 : 0)) });
      }
    }
    return events;
  }
  const verified = regularDrumPulse(arrangement("aligned"), 72.788, durationMs);
  assert.ok(verified && Math.abs(verified.bpm - 145) < .02);
  assert.ok(verified.bpmConfidence >= .55 && verified.bpmConfidence <= .62);
  assert.ok(Math.abs(verified.beatGridMs[0]! - 100) < 4);
  const isolatedBurst = regularDrumPulse(arrangement("one-section"), 72.788, durationMs);
  assert.ok(isolatedBurst && Math.abs(isolatedBurst.bpm - 72.5) < .02);
  const independentButMoved = regularDrumPulse(arrangement("phase-shift"), 72.788, durationMs);
  assert.ok(!independentButMoved || independentButMoved.bpm < 90);
});
