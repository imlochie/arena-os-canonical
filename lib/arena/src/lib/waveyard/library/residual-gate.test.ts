import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  residualCorrectionLevel,
  residualGateBreakpoints,
  residualGateLevel,
  residualGateReason,
  residualGateStateAt,
  type ResidualGateEvent,
  type ResidualGateState,
} from "./residual-gate";
import { sessionMixCorrectionEnvelope, shouldEnableSessionMixCorrection } from "./session-logic";

const BANK = "bank-A";
const ROLES = ["vocals", "drums", "bass", "other"];
const open: ResidualGateState = { playbackBankId: BANK, correctionBankId: BANK, replaced: new Set() };
const swap = (at: number, role: "vocals" | "drums" | "bass" | "other", bankId = BANK): ResidualGateEvent => ({ at, role, kind: "replace", bankId });
const restore = (at: number, role: "vocals" | "drums" | "bass" | "other", bankId = BANK): ResidualGateEvent => ({ at, role, kind: "restore", bankId });

describe("whole-bank residual gate: timeline rules", () => {
  it("is open only with a matching bank, a correction and every role native", () => {
    assert.equal(residualGateReason(open), "open");
    assert.equal(residualGateLevel(open), 1);
    assert.equal(residualGateReason({ ...open, correctionBankId: null }), "no_correction");
    assert.equal(residualGateReason({ ...open, correctionBankId: "bank-B" }), "bank_mismatch");
    assert.equal(residualGateReason({ ...open, replaced: new Set(["vocals"]) }), "role_replaced");
  });

  it("zero once any replacement is fully active; restored only when all roles are native", () => {
    const events = [swap(2, "vocals"), restore(4, "vocals")];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 1.99)), 1);
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 2.0)), 0);
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 3.99)), 0);
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 4.0)), 1);
  });

  it("overlapping swaps stay closed until the last replaced role is restored", () => {
    const events = [swap(2, "vocals"), swap(2.5, "drums"), restore(3, "vocals")];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 3.5)), 0, "drums still replaced");
    const done = [...events, restore(4, "drums")];
    assert.equal(residualGateLevel(residualGateStateAt(open, done, 4.5)), 1);
  });

  it("a pending or cancelled swap changes nothing before its activation time", () => {
    // A cancelled swap is simply absent from the event list; a future cue has at > t.
    const future = [swap(10, "bass")];
    assert.equal(residualGateLevel(residualGateStateAt(open, future, 5)), 1, "correction stays before the future cue");
    assert.equal(residualGateLevel(residualGateStateAt(open, [], 5)), 1, "cancelled cue leaves the gate open");
  });

  it("seek rebuilds the state from events before the seek point, not from the last ramp", () => {
    const events = [swap(2, "vocals"), restore(4, "vocals")];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 3)), 0);
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 5)), 1, "seek past the restore");
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 0.5)), 1, "seek before the swap");
  });

  it("a different bank fails closed and never inherits this correction", () => {
    const events = [swap(2, "vocals", "bank-B")];
    assert.equal(residualGateLevel(residualGateStateAt(open, events, 3)), 0);
    assert.equal(residualGateReason(residualGateStateAt(open, events, 3)), "bank_mismatch");
  });

  it("fade starts on the same clock as the native removal and ends after one ramp", () => {
    const points = residualGateBreakpoints(open, [swap(2, "vocals"), restore(4, "vocals")], 0, 6, 0.04);
    assert.deepEqual(points, [
      { time: 0, gain: 1 },
      { time: 2, gain: 1 },
      { time: 2.04, gain: 0 },
      { time: 4, gain: 0 },
      { time: 4.04, gain: 1 },
    ]);
  });

  it("breakpoints start from the level at the seek point", () => {
    const points = residualGateBreakpoints(open, [swap(2, "vocals"), restore(4, "vocals")], 3, 6, 0.04);
    assert.equal(points[0]!.gain, 0);
    assert.deepEqual(points.at(-1), { time: 4.04, gain: 1 });
  });
});

describe("current route reproduction (production session-logic functions)", () => {
  it("during a vocal swap the production envelope still returns full correction", () => {
    // SessionExperience.applyStemVolumes passes only the four FADER levels. A swap does not change them.
    const levels = { vocals: 1, drums: 1, bass: 1, other: 1 };
    assert.equal(shouldEnableSessionMixCorrection({
      hasCorrectionAsset: true, isolatedStem: null, temporaryIsolationActive: false, levels,
    }), true);
    assert.equal(sessionMixCorrectionEnvelope(levels, ROLES), 1, "defect: old-role residual stays audible during the swap");
  });

  it("the new gate closes the same route case and keeps the fader rules", () => {
    const levels = { vocals: 1, drums: 1, bass: 1, other: 1 };
    const swapped: ResidualGateState = { ...open, replaced: new Set(["vocals"]) };
    assert.equal(residualCorrectionLevel({ hasCorrectionAsset: true, isolatedStem: null, temporaryIsolationActive: false, levels, stemTypes: ROLES, gate: swapped }), 0);
    assert.equal(residualCorrectionLevel({ hasCorrectionAsset: true, isolatedStem: null, temporaryIsolationActive: false, levels, stemTypes: ROLES, gate: open }), 1);
    const fader = { ...levels, vocals: 0.5 };
    assert.equal(residualCorrectionLevel({ hasCorrectionAsset: true, isolatedStem: null, temporaryIsolationActive: false, levels: fader, stemTypes: ROLES, gate: open }), 0, "existing fader rule unchanged");
  });
});

// ---- synthesized four-role spectral proof -----------------------------------------------------------------------
// Steady integer-Hz tones make 1 s windows contain whole cycles, so the amplitude of each marker is exact.

const SR = 44100;
const SECONDS = 6;
const N = SR * SECONDS;
const tone = (f: number, a: number) => {
  const x = new Float64Array(N);
  for (let i = 0; i < N; i++) x[i] = a * Math.sin((2 * Math.PI * f * i) / SR);
  return x;
};
const VOCAL = 1000; // markers: vocal 1000, donor vocal 2000, drums 180, bass 110, other 550, backing 1500
const sources = {
  vocals: tone(VOCAL, 0.3),
  drums: tone(180, 0.25),
  bass: tone(110, 0.3),
  other: tone(550, 0.15),
};
const backing = tone(1500, 0.1);
const donorVocal = tone(2000, 0.3);
const source = new Float64Array(N);
for (let i = 0; i < N; i++) source[i] = sources.vocals[i]! + sources.drums[i]! + sources.bass[i]! + sources.other[i]! + backing[i]!;
// Deliberately deficient native estimates: vocal keeps 60%, bass keeps 85%, backing is unassigned.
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
const RAMP = 0.04;

/** Linear automation from breakpoints, evaluated per sample. */
function automation(points: { time: number; gain: number }[]): Float64Array {
  const g = new Float64Array(N).fill(points[0]!.gain);
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    let value = points[0]!.gain;
    for (let k = 1; k < points.length; k++) {
      const a = points[k - 1]!;
      const b = points[k]!;
      if (t >= b.time) value = b.gain;
      else if (t >= a.time) {
        value = b.time === a.time ? b.gain : a.gain + ((t - a.time) / (b.time - a.time)) * (b.gain - a.gain);
        break;
      } else break;
    }
    g[i] = value;
  }
  return g;
}

/** Playback: native roles with a per-role swap, plus the correction at the given gain curve. */
function playback(gated: boolean): Float64Array {
  const events = [swap(SWAP_AT, "vocals"), restore(RESTORE_AT, "vocals")];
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

/** Exact amplitude of a steady integer-Hz tone over whole cycles in [from, to) seconds. */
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

const sha = (x: Float64Array) => createHash("sha256").update(Buffer.from(new Float32Array(x).buffer)).digest("hex");

describe("synthesized four-role proof (deficient vocal and bass, unassigned backing)", () => {
  const ungated = playback(false);
  const gated = playback(true);

  it("the correction really carries old-role residual and backing before any swap", () => {
    assert.ok(amplitude(correction, VOCAL, 0.5, 1.5) > 0.11, "vocal residual 0.4 × 0.3 = 0.12 is in the correction");
    assert.ok(amplitude(correction, 110, 0.5, 1.5) > 0.04, "bass residual 0.15 is in the correction");
    assert.ok(Math.abs(amplitude(correction, 1500, 0.5, 1.5) - 0.1) < 1e-6, "backing 0.1 is unassigned");
  });

  it("ungated swap leaves old-role vocal residual audible; gated swap removes it", () => {
    const ungatedOld = amplitude(ungated, VOCAL, 2.5, 3.5);
    const gatedOld = amplitude(gated, VOCAL, 2.5, 3.5);
    assert.ok(Math.abs(ungatedOld - 0.12) < 1e-6, `ungated old-role residual ${ungatedOld}`);
    assert.ok(gatedOld < 1e-9, `gated old-role residual ${gatedOld}`);
    assert.ok(Math.abs(amplitude(gated, 2000, 2.5, 3.5) - 0.3) < 1e-6, "donor vocal present while swapped");
  });

  it("the gated swap removes the whole residual: backing and bass residual go with it", () => {
    assert.ok(amplitude(ungated, 1500, 2.5, 3.5) > 0.0999);
    assert.ok(amplitude(gated, 1500, 2.5, 3.5) < 1e-9, "trade-off: unassigned backing is lost while swapped");
    assert.ok(amplitude(gated, 110, 2.5, 3.5) < amplitude(ungated, 110, 2.5, 3.5) - 0.03, "bass residual also lost");
    const powerOf = (f: number) => amplitude(ungated, f, 2.5, 3.5) ** 2;
    const powerUngated = powerOf(1500);
    const totalUngated = [1000, 2000, 180, 110, 550, 1500].reduce((sum, f) => sum + powerOf(f), 0);
    const share = powerUngated / totalUngated; // backing share of the ungated swapped mix power
    // Analytic swapped-window amplitudes (ungated): 1000→0.12, 2000→0.30, 180→0.25, 110→0.30, 550→0.15, 1500→0.10.
    const analytic = 0.1 ** 2 / (0.12 ** 2 + 0.3 ** 2 + 0.25 ** 2 + 0.3 ** 2 + 0.15 ** 2 + 0.1 ** 2);
    assert.ok(Math.abs(share - analytic) < 1e-6, `backing share ${share} vs analytic ${analytic}`);
  });

  it("restore is exact native full reconstruction (output equals the source) once every role is native", () => {
    let maxErr = 0;
    for (let i = Math.round(4.1 * SR); i < N; i++) maxErr = Math.max(maxErr, Math.abs(gated[i]! - source[i]!));
    assert.ok(maxErr < 1e-12, `restored max error ${maxErr}`);
    let maxErrBefore = 0;
    for (let i = 0; i < Math.round(1.9 * SR); i++) maxErrBefore = Math.max(maxErrBefore, Math.abs(gated[i]! - source[i]!));
    assert.ok(maxErrBefore < 1e-12, `pre-swap max error ${maxErrBefore}`);
  });

  it("writes the synthesized WAVs and records hashes when RESIDUAL_WAV_DIR is set", { skip: !process.env.RESIDUAL_WAV_DIR }, () => {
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
    assert.ok(sha(source).length === 64);
  });
});
