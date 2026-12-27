import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  applyResidualGateEvent,
  gainAtBreakpoints,
  residualCorrectionLevel,
  residualGateAudioParamEvents,
  residualGateBreakpoints,
  residualGateLevel,
  residualGateReason,
  residualGateSchedule,
  residualGateStateAt,
  type ResidualGateEvent,
  type ResidualGateState,
} from "./residual-gate";
import { sessionMixCorrectionEnvelope, shouldEnableSessionMixCorrection } from "./session-logic";

const BANK = "bank-A";
const ASSET = { vocals: "bank-A:vocals", drums: "bank-A:drums", bass: "bank-A:bass", other: "bank-A:other" } as const;
const ROLES = ["vocals", "drums", "bass", "other"];
const open: ResidualGateState = {
  playbackBankId: BANK,
  correctionBankId: BANK,
  nativeAssetIds: new Set(Object.values(ASSET)),
  removed: new Set(),
  poisoned: false,
};
const remove = (at: number, assetId: string, bankId = BANK): ResidualGateEvent => ({ at, kind: "remove", assetId, bankId });
const restore = (at: number, assetId: string, bankId = BANK): ResidualGateEvent => ({ at, kind: "restore", assetId, bankId });
const RAMP = 0.04;

/** Independent linear interpolation over breakpoints, used to cross-check the controller's own evaluator. */
function linearAt(points: { time: number; gain: number }[], t: number): number {
  if (t <= points[0]!.time) return points[0]!.gain;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (t <= b.time) return b.time === a.time ? b.gain : a.gain + ((t - a.time) / (b.time - a.time)) * (b.gain - a.gain);
  }
  return points[points.length - 1]!.gain;
}

function assertWellFormed(points: { time: number; gain: number }[]) {
  for (let i = 0; i < points.length; i++) {
    assert.ok(points[i]!.gain >= 0 && points[i]!.gain <= 1, `gain ${points[i]!.gain} out of bounds`);
    if (i > 0) assert.ok(points[i]!.time > points[i - 1]!.time, `times not strictly increasing at ${i}: ${points.map((p) => p.time)}`);
  }
}

describe("reviewer edge failures (reproduced, now fixed)", () => {
  it("swap at 2.000 and restore at 2.020 keep strictly increasing times and a continuous gain", () => {
    const events = [remove(2.0, ASSET.vocals), restore(2.02, ASSET.vocals)];
    const schedule = residualGateSchedule(open, events, 6, RAMP);
    assertWellFormed(schedule);
    // Restore lands mid-fade: the ramp reached 0.5 at 2.02, and the restore ramp must start from 0.5, not from 0.
    assert.ok(Math.abs(gainAtBreakpoints(schedule, 2.02) - 0.5) < 1e-12, `gain at restore ${gainAtBreakpoints(schedule, 2.02)}`);
    assert.ok(Math.abs(gainAtBreakpoints(schedule, 2.06) - 1) < 1e-12);
    assert.deepEqual(schedule.map((p) => p.time), [0, 2.0, 2.02, 2.06]);
  });

  it("a seek at 2.010 inside the fade reads the continuous 0.75, not a snap to 0", () => {
    const window = residualGateBreakpoints(open, [remove(2.0, ASSET.vocals)], 2.01, 6, RAMP);
    assertWellFormed(window);
    assert.equal(window[0]!.time, 2.01);
    assert.ok(Math.abs(window[0]!.gain - 0.75) < 1e-12, `seek gain ${window[0]!.gain}`);
    assert.ok(Math.abs(linearAt(window, 2.02) - 0.5) < 1e-12);
    assert.equal(window.at(-1)!.gain, 0);
  });

  it("interrupted ramps start from the value reached, not from the previous target", () => {
    const schedule = residualGateSchedule(open, [remove(2.0, ASSET.vocals), restore(2.02, ASSET.vocals), remove(2.03, ASSET.drums)], 6, RAMP);
    assertWellFormed(schedule);
    const at203 = gainAtBreakpoints(schedule, 2.03);
    // Restore ramp runs 0.5 → 1 over 2.02–2.06; at 2.03 that is 0.5 + 0.5 × 0.25 = 0.625.
    assert.ok(Math.abs(at203 - 0.625) < 1e-12, `gain at 2.03 ${at203}`);
    assert.equal(gainAtBreakpoints(schedule, 2.2), 0);
  });
});

describe("no reopen until the last native asset is actually restored", () => {
  it("restoring one of two removed assets keeps the gate closed", () => {
    const events = [remove(2, ASSET.vocals), remove(2.5, ASSET.drums), restore(3, ASSET.vocals)];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 3.5)), 0);
    assert.equal(residualGateReason(residualGateStateAt(open, events, 3.5)), "native_removed");
    const done = [...events, restore(4, ASSET.drums)];
    assert.equal(residualGateLevel(residualGateStateAt(open, done, 4.5)), 1);
  });

  it("restore of an asset that was never removed is a no-op", () => {
    const { outcome, state } = applyResidualGateEvent(open, restore(1, ASSET.bass));
    assert.equal(outcome, "noop");
    assert.equal(residualGateLevel(state), 1);
  });

  it("removing the same asset twice needs only one restore", () => {
    const events = [remove(2, ASSET.vocals), remove(2.5, ASSET.vocals), restore(3, ASSET.vocals)];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 3.5)), 1);
  });

  it("same-time group: a remove and a restore of the same asset fail closed", () => {
    const events = [remove(2, ASSET.vocals), restore(2, ASSET.vocals)];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 2)), 0);
  });

  it("same-time group is order independent for the target", () => {
    const a = residualGateSchedule(open, [remove(2, ASSET.vocals), remove(2, ASSET.drums)], 3, RAMP);
    const b = residualGateSchedule(open, [remove(2, ASSET.drums), remove(2, ASSET.vocals)], 3, RAMP);
    assert.deepEqual(a, b);
    assert.equal(gainAtBreakpoints(a, 2.5), 0);
  });
});

describe("stale callbacks, unknown identities, bank change", () => {
  it("a stale callback for an old bank cannot reopen or close the gate", () => {
    const closed = { ...open, removed: new Set([ASSET.vocals]) };
    const { outcome, state } = applyResidualGateEvent(closed, restore(1, ASSET.vocals, "bank-OLD"));
    assert.equal(outcome, "stale_bank");
    assert.equal(residualGateLevel(state), 0);
    const { outcome: o2 } = applyResidualGateEvent(open, remove(1, ASSET.vocals, "bank-OLD"));
    assert.equal(o2, "stale_bank");
  });

  it("an event for a foreign asset poisons the gate until a new bank state is built", () => {
    const { outcome, state } = applyResidualGateEvent(open, remove(1, "donor:someone-else"));
    assert.equal(outcome, "unknown_asset");
    assert.equal(residualGateReason(state), "unknown_asset");
    assert.equal(residualGateLevel(state), 0);
  });

  it("a bank change closes the gate: the old bank's correction is not this bank's", () => {
    const next: ResidualGateState = { ...open, playbackBankId: "bank-B", nativeAssetIds: new Set(["bank-B:vocals"]) };
    assert.equal(residualGateReason(next), "bank_mismatch");
    assert.equal(residualGateLevel(next), 0);
  });
});

describe("cancelled and future cues", () => {
  it("a cancelled cue is absent from the events and changes nothing", () => {
    assert.equal(residualGateLevel(residualGateStateAt(open, [], 5)), 1);
  });
  it("a future cue leaves the correction intact until its activation time", () => {
    const events = [remove(10, ASSET.bass)];
    assert.equal(gainAtBreakpoints(residualGateSchedule(open, events, 12, RAMP), 9.9), 1);
    assert.equal(gainAtBreakpoints(residualGateSchedule(open, events, 12, RAMP), 10.04), 0);
  });
});

describe("continuous bounded schedules (deterministic property test)", () => {
  it("random event sequences give strictly increasing times and gains in [0, 1]", () => {
    let seed = 12345;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const assets = Object.values(ASSET);
    for (let trial = 0; trial < 400; trial++) {
      const events: ResidualGateEvent[] = [];
      const count = 1 + Math.floor(rand() * 12);
      for (let k = 0; k < count; k++) {
        // Quantised times produce equal-time groups and interrupted ramps often.
        const at = Math.round(rand() * 40) / 10;
        events.push({ at, kind: rand() < 0.5 ? "remove" : "restore", assetId: assets[Math.floor(rand() * assets.length)]!, bankId: BANK });
      }
      const schedule = residualGateSchedule(open, events, 6, RAMP);
      assertWellFormed(schedule);
      const window = residualGateBreakpoints(open, events, 1.234, 5.678, RAMP);
      assertWellFormed(window);
      // A seek must read the same continuous value as the schedule at its start.
      assert.ok(Math.abs(window[0]!.gain - gainAtBreakpoints(schedule, 1.234)) < 1e-12);
    }
  });
});

describe("AudioParam form (semantic check of the schedule; no WebAudio runtime in this sandbox)", () => {
  it("emits setValueAtTime and linearRampToValueAtTime with non-decreasing times", () => {
    const points = residualGateSchedule(open, [remove(2, ASSET.vocals), restore(2.02, ASSET.vocals)], 6, RAMP);
    const automation = residualGateAudioParamEvents(points);
    for (let i = 1; i < automation.length; i++) assert.ok(automation[i]!.time >= automation[i - 1]!.time);
    assert.equal(automation[0]!.type, "setValueAtTime");
    assert.ok(automation.slice(1).every((e) => e.type === "linearRampToValueAtTime"));
    assert.deepEqual(automation.map((e) => e.time), [0, 2, 2.02, 2.06]);
  });
});

describe("current route reproduction (production session-logic functions)", () => {
  it("during a vocal swap the production envelope still returns full correction", () => {
    const levels = { vocals: 1, drums: 1, bass: 1, other: 1 };
    assert.equal(shouldEnableSessionMixCorrection({ hasCorrectionAsset: true, isolatedStem: null, temporaryIsolationActive: false, levels }), true);
    assert.equal(sessionMixCorrectionEnvelope(levels, ROLES), 1, "defect: old-role residual stays audible during the swap");
  });

  it("the identity gate closes the same case and keeps the fader rules", () => {
    const levels = { vocals: 1, drums: 1, bass: 1, other: 1 };
    const swapped = residualGateStateAt(open, [remove(0, ASSET.vocals)], 1);
    const base = { hasCorrectionAsset: true, isolatedStem: null, temporaryIsolationActive: false, stemTypes: ROLES };
    assert.equal(residualCorrectionLevel({ ...base, levels, gain: residualGateLevel(swapped) }), 0);
    assert.equal(residualCorrectionLevel({ ...base, levels, gain: 1 }), 1);
    assert.equal(residualCorrectionLevel({ ...base, levels: { ...levels, vocals: 0.5 }, gain: 1 }), 0, "existing fader rule unchanged");
  });
});

// ---- synthesized four-role spectral proof -----------------------------------------------------------------------
// Steady integer-Hz tones make 1 s windows contain whole cycles, so each marker's amplitude is exact.

const SR = 44100;
const SECONDS = 6;
const N = SR * SECONDS;
const tone = (f: number, a: number) => {
  const x = new Float64Array(N);
  for (let i = 0; i < N; i++) x[i] = a * Math.sin((2 * Math.PI * f * i) / SR);
  return x;
};
const VOCAL = 1000;
const sources = { vocals: tone(VOCAL, 0.3), drums: tone(180, 0.25), bass: tone(110, 0.3), other: tone(550, 0.15) };
const backing = tone(1500, 0.1);
const donorVocal = tone(2000, 0.3);
const source = new Float64Array(N);
for (let i = 0; i < N; i++) source[i] = sources.vocals[i]! + sources.drums[i]! + sources.bass[i]! + sources.other[i]! + backing[i]!;
const native = {
  vocals: sources.vocals.map((v) => 0.6 * v),
  drums: sources.drums,
  bass: sources.bass.map((v) => 0.85 * v),
  other: sources.other,
};
const correction = new Float64Array(N);
for (let i = 0; i < N; i++) correction[i] = source[i]! - (native.vocals[i]! + native.drums[i]! + native.bass[i]! + native.other[i]!);

const SWAP_AT = 2.0;
const RESTORE_AT = 4.0;

/** Per-sample automation from breakpoints (independent of the controller's own evaluator). */
function automation(points: { time: number; gain: number }[]): Float64Array {
  const g = new Float64Array(N);
  for (let i = 0; i < N; i++) g[i] = linearAt(points, i / SR);
  return g;
}

function playback(gated: boolean): Float64Array {
  const events = [remove(SWAP_AT, ASSET.vocals), restore(RESTORE_AT, ASSET.vocals)];
  const nativeVocalGain = automation([{ time: 0, gain: 1 }, { time: SWAP_AT, gain: 1 }, { time: SWAP_AT + RAMP, gain: 0 }, { time: RESTORE_AT, gain: 0 }, { time: RESTORE_AT + RAMP, gain: 1 }]);
  const donorGain = automation([{ time: 0, gain: 0 }, { time: SWAP_AT, gain: 0 }, { time: SWAP_AT + RAMP, gain: 1 }, { time: RESTORE_AT, gain: 1 }, { time: RESTORE_AT + RAMP, gain: 0 }]);
  const correctionGain = gated
    ? automation(residualGateBreakpoints(open, events, 0, SECONDS, RAMP))
    : automation([{ time: 0, gain: 1 }]);
  const out = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    out[i] = native.vocals[i]! * nativeVocalGain[i]! + donorVocal[i]! * donorGain[i]!
      + native.drums[i]! + native.bass[i]! + native.other[i]! + correction[i]! * correctionGain[i]!;
  }
  return out;
}

function amplitude(x: Float64Array, f: number, from: number, to: number): number {
  let re = 0;
  let im = 0;
  const a = Math.round(from * SR);
  const b = Math.round(to * SR);
  for (let i = a; i < b; i++) {
    re += x[i]! * Math.cos((2 * Math.PI * f * i) / SR);
    im += x[i]! * Math.sin((2 * Math.PI * f * i) / SR);
  }
  return (2 / (b - a)) * Math.hypot(re, im);
}

describe("synthesized four-role proof (deficient vocal and bass, unassigned backing)", () => {
  const ungated = playback(false);
  const gated = playback(true);

  it("the correction carries old-role residual and unassigned backing before any swap", () => {
    assert.ok(Math.abs(amplitude(correction, VOCAL, 0.5, 1.5) - 0.12) < 1e-6);
    assert.ok(Math.abs(amplitude(correction, 110, 0.5, 1.5) - 0.045) < 1e-6);
    assert.ok(Math.abs(amplitude(correction, 1500, 0.5, 1.5) - 0.1) < 1e-6);
  });

  it("ungated swap leaves old-role vocal residual audible; gated swap removes it", () => {
    assert.ok(Math.abs(amplitude(ungated, VOCAL, 2.5, 3.5) - 0.12) < 1e-6);
    assert.ok(amplitude(gated, VOCAL, 2.5, 3.5) < 1e-9);
    assert.ok(Math.abs(amplitude(gated, 2000, 2.5, 3.5) - 0.3) < 1e-6, "donor vocal present while swapped");
  });

  it("the gated swap also removes unassigned backing and the bass residual (trade-off)", () => {
    assert.ok(amplitude(gated, 1500, 2.5, 3.5) < 1e-9);
    assert.ok(amplitude(ungated, 110, 2.5, 3.5) - amplitude(gated, 110, 2.5, 3.5) > 0.044);
    const powerOf = (f: number) => amplitude(ungated, f, 2.5, 3.5) ** 2;
    const share = powerOf(1500) / [1000, 2000, 180, 110, 550, 1500].reduce((sum, f) => sum + powerOf(f), 0);
    const analytic = 0.1 ** 2 / (0.12 ** 2 + 0.3 ** 2 + 0.25 ** 2 + 0.3 ** 2 + 0.15 ** 2 + 0.1 ** 2);
    assert.ok(Math.abs(share - analytic) < 1e-6, `backing share ${share} vs analytic ${analytic}`);
  });

  it("restore is exact native reconstruction once every asset is audible again", () => {
    let maxErr = 0;
    for (let i = Math.round(4.1 * SR); i < N; i++) maxErr = Math.max(maxErr, Math.abs(gated[i]! - source[i]!));
    assert.ok(maxErr < 1e-12, `restored max error ${maxErr}`);
    let maxErrBefore = 0;
    for (let i = 0; i < Math.round(1.9 * SR); i++) maxErrBefore = Math.max(maxErrBefore, Math.abs(gated[i]! - source[i]!));
    assert.ok(maxErrBefore < 1e-12, `pre-swap max error ${maxErrBefore}`);
  });

  it("writes synthesized WAVs and hashes when RESIDUAL_WAV_DIR is set", { skip: !process.env.RESIDUAL_WAV_DIR }, () => {
    const dir = process.env.RESIDUAL_WAV_DIR!;
    mkdirSync(dir, { recursive: true });
    const hashes: Record<string, string> = {};
    for (const [name, x] of [["source", source], ["ungated-swap", ungated], ["gated-swap", gated]] as const) {
      const pcm = new Int16Array(N);
      for (let i = 0; i < N; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(x[i]! * 32767)));
      const header = Buffer.alloc(44);
      header.write("RIFF", 0); header.writeUInt32LE(36 + N * 2, 4); header.write("WAVE", 8);
      header.write("fmt ", 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
      header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
      header.write("data", 36); header.writeUInt32LE(N * 2, 40);
      const file = Buffer.concat([header, Buffer.from(pcm.buffer)]);
      writeFileSync(join(dir, `${name}.wav`), file);
      hashes[name] = createHash("sha256").update(file).digest("hex");
    }
    writeFileSync(join(dir, "hashes.json"), JSON.stringify(hashes, null, 2));
    assert.equal(Object.keys(hashes).length, 3);
  });
});
