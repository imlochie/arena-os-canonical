import assert from "node:assert/strict";
import test from "node:test";

import {
  REQUIRED_MUSICAL_DIMENSIONS,
  REQUIRED_PRODUCTION_PATHS,
  evaluateReviewReadiness,
  type GateEvidence,
  type QualityScenarioEvidence,
  type ReviewReadinessInput,
} from "./waveyard-review-readiness.ts";

const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const REVISION = "a".repeat(40);
const SOURCE_HASH = "b".repeat(64);

function measurement(status: GateEvidence["status"] = "pass"): GateEvidence {
  return { status, confidence: 0.95, value: 1, threshold: 0.9, evidenceRef: "report.json#gate" };
}

function scenario(kind: QualityScenarioEvidence["kind"], id: string): QualityScenarioEvidence {
  const dimensions = Object.fromEntries(REQUIRED_MUSICAL_DIMENSIONS.map((dimension) => [dimension, measurement()]));
  if (kind === "known-bad") {
    dimensions.melodyHarmonyFit = measurement("fail");
    return {
      id,
      kind,
      expectedFailures: ["melodyHarmonyFit"],
      source: { kind: "synthetic-exact-truth", evidenceRef: "fixture://seed/intentional-clash", rightsVerified: true },
      dimensions,
    };
  }
  return {
    id,
    kind,
    source: kind === "realistic"
      ? { kind: "licensed-real", evidenceRef: "corpus://track-1", rightsVerified: true, assetSha256: SOURCE_HASH, licenseId: "CC0-1.0" }
      : { kind: "synthetic-exact-truth", evidenceRef: "fixture://seed/coherent", rightsVerified: true },
    dimensions,
  };
}

function completeInput(): ReviewReadinessInput {
  return {
    candidateRevision: REVISION,
    evidenceRevision: REVISION,
    generatedAt: new Date(NOW - 1_000).toISOString(),
    committed: true,
    isolatedEnvironment: {
      database: true,
      storage: true,
      worker: true,
      browser: true,
      userLibraryUntouched: true,
    },
    productionPaths: Object.fromEntries(REQUIRED_PRODUCTION_PATHS.map((path) => [path, "passed"])),
    scenarios: [
      scenario("known-good", "clean-control"),
      scenario("known-bad", "intentional-clash"),
      scenario("realistic", "licensed-song"),
    ],
  };
}

test("review readiness opens only with current complete evidence across scenario classes and production paths", () => {
  const result = evaluateReviewReadiness(completeInput(), { nowMs: NOW });
  assert.equal(result.status, "ready-for-review");
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.evidenceSummary.scenarioKinds, {
    "known-good": 1,
    "known-bad": 1,
    realistic: 1,
  });
  assert.equal(result.evidenceSummary.passedProductionPaths, REQUIRED_PRODUCTION_PATHS.length);
});

test("missing scenarios, unproven isolation, and unrun routes block review", () => {
  const input = completeInput();
  input.scenarios = input.scenarios.filter((item) => item.kind !== "realistic");
  input.isolatedEnvironment.storage = false;
  input.productionPaths.export = "not-run";
  const result = evaluateReviewReadiness(input, { nowMs: NOW });
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.some((blocker) => blocker.includes("No realistic scenario")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("storage")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("export is not-run")));
});

test("mismatched revisions, dirty candidates, and stale evidence block review", () => {
  const input = completeInput();
  input.evidenceRevision = "c".repeat(40);
  input.committed = false;
  input.generatedAt = new Date(NOW - 60_000).toISOString();
  const result = evaluateReviewReadiness(input, { nowMs: NOW, maxEvidenceAgeMs: 5_000 });
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.some((blocker) => blocker.includes("different candidate revision")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("not committed")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("stale")));
});

test("known-bad cases must fail only at their declared defect dimensions", () => {
  const input = completeInput();
  const bad = input.scenarios.find((item) => item.kind === "known-bad")!;
  bad.dimensions.melodyHarmonyFit = measurement("pass");
  bad.dimensions.beatPhraseEntry = measurement("fail");
  const result = evaluateReviewReadiness(input, { nowMs: NOW });
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.some((blocker) => blocker.includes("failed to detect its expected melodyHarmonyFit defect")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("unexpected beatPhraseEntry failure")));
});

test("missing, low-confidence, and unavailable evidence cannot silently pass", () => {
  const input = completeInput();
  const good = input.scenarios.find((item) => item.kind === "known-good")!;
  delete good.dimensions.localPhaseDrift;
  good.dimensions.harmonyRecognition = {
    ...measurement("unavailable"),
    confidence: 0.2,
  };
  const result = evaluateReviewReadiness(input, { nowMs: NOW });
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.some((blocker) => blocker.includes("missing localPhaseDrift")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("low or invalid confidence")));
  assert.ok(result.blockers.some((blocker) => blocker.includes("unavailable harmonyRecognition")));
});

test("realistic evidence requires rights, a valid source checksum, and a license identifier", () => {
  const input = completeInput();
  const realistic = input.scenarios.find((item) => item.kind === "realistic")!;
  realistic.source.rightsVerified = false;
  realistic.source.assetSha256 = "not-a-sha";
  realistic.source.licenseId = "";
  const result = evaluateReviewReadiness(input, { nowMs: NOW });
  assert.equal(result.status, "blocked");
  assert.ok(result.blockers.some((blocker) => blocker.includes("lacks pinned, rights-verified source evidence")));
});
