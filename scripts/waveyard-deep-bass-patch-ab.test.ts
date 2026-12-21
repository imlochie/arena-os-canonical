import assert from "node:assert/strict";
import { test } from "node:test";
import { assessDeepPatch, buildCrossfadedPatch, scorePatch } from "./waveyard-deep-bass-patch-ab.ts";

const rate = 8_000, frames = 3 * rate;
function note(start: number, end: number, hz = 220, amplitude = 0.2, envelope: (progress: number) => number = () => 1) {
  const out = new Float32Array(frames * 2);
  for (let f = Math.round(start * rate); f < Math.round(end * rate); f++) {
    const progress = (f - Math.round(start * rate)) / Math.max(1, Math.round((end - start) * rate));
    const value = amplitude * envelope(progress) * Math.sin(2 * Math.PI * hz * f / rate);
    out[f * 2] = out[f * 2 + 1] = value;
  }
  return out;
}
const silent = () => new Float32Array(frames * 2);

test("candidate: Deep cleanly rescues the suspect Bass note without a matching collateral lane", () => {
  const standard = silent(), deep = note(0.8, 1.4, 146.8, 0.2, progress => Math.min(1, progress / 0.15) * (0.9 + 0.1 * progress)), collateral = { drums: silent(), other: silent(), guitar: silent(), piano: silent() };
  const decision = assessDeepPatch({ standardBass: standard, deepBass: deep, deepCollateralLanes: collateral, sampleRate: rate, startFrame: rate * 0.6, endFrame: rate * 1.6 });
  assert.equal(decision.status, "candidate");
  assert.equal(decision.collateralOverlaps.length, 0);
  const built = buildCrossfadedPatch(standard, deep, rate, 0.6, 1.6, 35);
  assert.ok(built.samples.some(value => Math.abs(value) > 0.1));
  const scored = scorePatch(deep, silent(), standard, built.samples, rate, 0.6, 1.6, built.joinFrames);
  assert.ok(scored.noteRecovery.candidateRecoveredWindows > 0);
  assert.equal(scored.restBleed.referenceBassRestWithActiveDrumsWindows, 0);
});

test("abstains: the Deep Bass candidate matches same-pitch piano in Deep output", () => {
  const standard = silent(), piano = note(0.8, 1.4), deepBass = Float32Array.from(piano);
  const decision = assessDeepPatch({ standardBass: standard, deepBass, deepCollateralLanes: { drums: silent(), vocals: silent(), other: piano, piano }, sampleRate: rate, startFrame: rate * 0.6, endFrame: rate * 1.6 });
  assert.equal(decision.status, "abstain-collateral-lane-overlap");
  assert.ok(decision.collateralOverlaps.some(item => item.lane === "piano"));
  const unchanged = buildCrossfadedPatch(standard, standard, rate, 0.6, 1.6, 35);
  assert.deepEqual(unchanged.samples, standard);
  const scored = scorePatch(piano, silent(), standard, unchanged.samples, rate, 0.6, 1.6, unchanged.joinFrames);
  assert.equal(scored.noteRecovery.candidateRecoveredWindows, 0);
});

test("held-out decaying piano leak in Deep Bass abstains even when Piano and Other are empty", () => {
  const standard = silent(), pianoLeak = note(0.72, 1.12, 349.2, 0.24, progress => Math.exp(-4 * progress));
  const decision = assessDeepPatch({ standardBass: standard, deepBass: pianoLeak, deepCollateralLanes: { drums: silent(), other: silent(), guitar: silent(), piano: silent() }, sampleRate: rate, startFrame: rate * 0.6, endFrame: rate * 1.6 });
  assert.equal(decision.status, "abstain-transient-or-decaying-candidate");
  assert.ok(decision.candidateMorphology.activeBinFraction < 0.6 || decision.candidateMorphology.tailToHeadRmsRatio < 0.25);
});

test("held-out short kick burst with extra sub energy abstains as transient", () => {
  const standard = silent(), kick = note(0.84, 0.96, 43.5, 0.3, progress => Math.exp(-7 * progress));
  const decision = assessDeepPatch({ standardBass: standard, deepBass: kick, deepCollateralLanes: { drums: silent(), other: silent(), guitar: silent(), piano: silent() }, sampleRate: rate, startFrame: rate * 0.6, endFrame: rate * 1.6 });
  assert.equal(decision.status, "abstain-transient-or-decaying-candidate");
});

test("held-out genuine Standard Bass sustained through the join abstains without changing it", () => {
  const standard = note(0.48, 0.82, 110, 0.16), deep = note(0.7, 1.3, 155.6, 0.2);
  const decision = assessDeepPatch({ standardBass: standard, deepBass: deep, deepCollateralLanes: { drums: silent(), other: silent(), guitar: silent(), piano: silent() }, sampleRate: rate, startFrame: rate * 0.65, endFrame: rate * 1.35 });
  assert.equal(decision.status, "abstain-standard-bass-at-join");
  const output = buildCrossfadedPatch(standard, standard, rate, 0.65, 1.35, 35);
  assert.deepEqual(output.samples, standard);
});

test("abstains: both banks miss the note, so Deep offers no Bass gain", () => {
  const standard = silent(), deep = silent();
  const decision = assessDeepPatch({ standardBass: standard, deepBass: deep, deepCollateralLanes: { drums: silent(), other: silent(), guitar: silent(), piano: silent() }, sampleRate: rate, startFrame: rate * 0.6, endFrame: rate * 1.6 });
  assert.equal(decision.status, "abstain-no-deep-bass-gain");
});

test("click-free bounded patch leaves neighboring Standard good notes bit-identical", () => {
  const leftNeighbor = note(0.45, 0.65), rightNeighbor = note(1.35, 1.55);
  const standard = Float32Array.from(leftNeighbor, (value, index) => value + rightNeighbor[index]!);
  const deep = note(0.7, 1.3);
  const decision = assessDeepPatch({ standardBass: standard, deepBass: deep, deepCollateralLanes: { drums: silent(), other: silent(), guitar: silent(), piano: silent() }, sampleRate: rate, startFrame: Math.round(0.65 * rate), endFrame: Math.round(1.35 * rate), joinMs: 40 });
  assert.equal(decision.status, "abstain-standard-bass-at-join");
  const built = buildCrossfadedPatch(standard, standard, rate, 0.65, 1.35, 40);
  assert.deepEqual(built.samples.slice(0, built.startFrame * 2), standard.slice(0, built.startFrame * 2));
  assert.deepEqual(built.samples.slice(built.endFrame * 2), standard.slice(built.endFrame * 2));
  for (let f = Math.round(0.45 * rate); f < Math.round(0.65 * rate); f++) {
    assert.equal(built.samples[f * 2], standard[f * 2]);
    assert.equal(built.samples[f * 2 + 1], standard[f * 2 + 1]);
  }
  assert.ok(Math.abs(built.samples[built.startFrame * 2]!) < 1e-8);
  assert.ok(Math.abs(built.samples[(built.endFrame - 1) * 2]!) < 1e-8);
  const scored = scorePatch(standard, silent(), standard, built.samples, rate, 0.65, 1.35, built.joinFrames);
  assert.equal(scored.neighboringGoodNotes.candidateMissedWindows, scored.neighboringGoodNotes.standardMissedWindows);
  assert.ok(scored.neighboringGoodNotes.windows.every(window => Math.abs(window.candidateRmsDbfs - window.standardRmsDbfs) < 1e-9));
});
