import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseRepeatingKickLikeEvents, generatedSelectivityControls, reduceCoherentKickBleed } from "./waveyard-selective-bass-bleed.ts";

const rate = 44_100;
function rms(samples: Float32Array, start: number, end: number) {
  let power = 0;
  for (let frame = start; frame < end; frame++) power += samples[frame * 2]! ** 2 + samples[frame * 2 + 1]! ** 2;
  return Math.sqrt(power / Math.max(1, (end - start) * 2));
}
function db(value: number) { return 20 * Math.log10(Math.max(1e-12, value)); }

test("reduces the synthetic two-second kick-only Bass residue", () => {
  const frames = 6 * rate, drums = new Float32Array(frames * 2), bass = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame++) {
    const kick = frame % (rate / 2) < rate / 12 ? Math.sin(2 * Math.PI * 55 * frame / rate) * 0.25 : 0;
    drums[frame * 2] = drums[frame * 2 + 1] = kick;
    if (frame >= 2 * rate && frame < 4 * rate) bass[frame * 2] = bass[frame * 2 + 1] = kick * 0.5;
  }
  const result = reduceCoherentKickBleed(bass, drums);
  const before = rms(bass, 2 * rate, 4 * rate), after = rms(result.samples, 2 * rate, 4 * rate);
  assert.ok(after < before * 0.2, `${db(before)} -> ${db(after)} dBFS`);
  assert.ok(result.acceptedWindows.some(window => window.startSeconds >= 2 && window.endSeconds <= 4));
  assert.ok(Number.isFinite(db(before)) && Number.isFinite(db(after)));
});

test("preserves independently estimated bass during kick overlap", () => {
  const { sameBeat } = generatedSelectivityControls();
  const result = reduceCoherentKickBleed(sameBeat.bass, sameBeat.drums);
  const beforeError = rms(Float32Array.from(sameBeat.bass, (v, i) => v - sameBeat.truth[i]!), 0, 3 * rate);
  const afterError = rms(Float32Array.from(result.samples, (v, i) => v - sameBeat.truth[i]!), 0, 3 * rate);
  assert.ok(afterError <= beforeError, `bank estimate error worsened ${beforeError} -> ${afterError}`);
  assert.ok(Math.abs(db(rms(result.samples, 0, 3 * rate)) - db(rms(sameBeat.truth, 0, 3 * rate))) < 3);
});

test("abstains when same-frequency bass and kick cannot be distinguished", () => {
  const { sameFrequency } = generatedSelectivityControls();
  const result = reduceCoherentKickBleed(sameFrequency.bass, sameFrequency.drums);
  assert.equal(result.acceptedWindows.length, 0);
  assert.ok(result.abstainedWindows.length > 0);
  assert.ok(Math.abs(db(rms(result.samples, 0, 3 * rate)) - db(rms(sameFrequency.truth, 0, 3 * rate))) < 3);
});

test("does not duck a short bass-note control", () => {
  const { shortAmbiguousNote } = generatedSelectivityControls();
  const result = reduceCoherentKickBleed(shortAmbiguousNote.bass, shortAmbiguousNote.drums);
  assert.equal(result.acceptedWindows.length, 0);
  assert.ok(result.abstainedWindows.some(window => window.reason === "isolated-or-short"));
  assert.deepEqual(result.samples, shortAmbiguousNote.bass);
});

test("diagnostic shows missing-Drums kick bleed and same-pattern real Bass are confusable, then abstains", () => {
  const rate = 44_100, frames = 4 * rate, leaked = new Float32Array(frames * 2), genuine = new Float32Array(frames * 2);
  for (let beat = 0; beat < 8; beat++) {
    const start = beat * rate / 2;
    for (let offset = 0; offset < rate * 0.12; offset++) {
      const frame = start + offset, value = 0.2 * Math.sin(2 * Math.PI * 55 * frame / rate) * (1 - offset / (rate * 0.12));
      leaked[frame * 2] = leaked[frame * 2 + 1] = value;
      // Genuine same-pitch Bass note has exactly the same onset and envelope.
      genuine[frame * 2] = genuine[frame * 2 + 1] = value;
    }
  }
  const bleedDiagnostic = diagnoseRepeatingKickLikeEvents(leaked);
  const bassDiagnostic = diagnoseRepeatingKickLikeEvents(genuine);
  assert.equal(bleedDiagnostic.status, "candidate-pattern-only");
  assert.equal(bassDiagnostic.status, "candidate-pattern-only");
  assert.deepEqual(bleedDiagnostic.eventTimesSeconds, bassDiagnostic.eventTimesSeconds);
  assert.equal(bleedDiagnostic.action, "abstain");
  assert.equal(bassDiagnostic.action, "abstain");
  assert.equal(bleedDiagnostic.indistinguishableFromSamePitchBass, true);
  assert.ok(bleedDiagnostic.requiredNonReferenceEvidence.length >= 1);
});

test("validates aligned interleaved stereo input", () => {
  assert.throws(() => reduceCoherentKickBleed(new Float32Array(10), new Float32Array(8)), /equal-length/);
  assert.throws(() => reduceCoherentKickBleed(new Float32Array(9), new Float32Array(9)), /equal-length/);
});
