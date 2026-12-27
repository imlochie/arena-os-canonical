import assert from "node:assert/strict";
import { test } from "node:test";
import { compareBassCandidatesWithMix, makeMixEvidenceControls } from "./waveyard-kick-mix-evidence.ts";

test("original-mix upper transients corroborate audible missing-Drums kick events without authorizing edits", () => {
  const control = makeMixEvidenceControls().missingDrumsAudibleKick;
  const report = compareBassCandidatesWithMix(control.bass, control.mix, 44_100);
  assert.equal(report.baselineBassCandidateTimesSeconds.length, 7);
  assert.equal(report.candidateComparisons.filter(item => item.verdict === "corroborated-upper-transient").length, 7);
  assert.equal(report.decision, "report-only-never-delete");
});

test("same-pitch Bass with no distinct mix transient and low-only kick both abstain", () => {
  const controls = makeMixEvidenceControls();
  for (const key of ["genuineSamePitchBassNoKick", "lowOnlyKick"] as const) {
    const result = compareBassCandidatesWithMix(controls[key].bass, controls[key].mix, 44_100);
    assert.ok(result.baselineBassCandidateTimesSeconds.length >= 5, `${key} must challenge the baseline`);
    assert.equal(result.candidateComparisons.filter(item => item.verdict === "corroborated-upper-transient").length, 0, key);
    assert.equal(result.candidateComparisons.length, result.baselineBassCandidateTimesSeconds.length);
  }
});

test("kick coincident with Bass is corroborated as presence only, never as removable content", () => {
  const control = makeMixEvidenceControls().kickAndBassTogether;
  const report = compareBassCandidatesWithMix(control.bass, control.mix, 44_100);
  assert.ok(report.candidateComparisons.every(item => item.verdict === "corroborated-upper-transient"));
  assert.equal(report.decision, "report-only-never-delete");
});

test("a coincident non-kick click is an explicit false positive for kick attribution", () => {
  const control = makeMixEvidenceControls().coincidentNonKickTransientFalsePositive;
  const report = compareBassCandidatesWithMix(control.bass, control.mix, 44_100);
  assert.ok(report.candidateComparisons.every(item => item.verdict === "corroborated-upper-transient"));
  // Detector says only that a repeatable transient coincides; it cannot label it kick.
  assert.equal(report.decision, "report-only-never-delete");
});
