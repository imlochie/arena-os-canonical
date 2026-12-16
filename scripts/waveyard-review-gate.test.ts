import assert from "node:assert/strict";
import test from "node:test";

import {
  REQUIRED_WAVEYARD_COVERAGE,
  REQUIRED_WAVEYARD_DIMENSIONS,
  REQUIRED_WAVEYARD_STEM_ROLES,
  candidateWorkingTreeBlocker,
  evaluateWaveyardReviewGate,
  type WaveyardCandidateEvidence,
} from "./waveyard-review-gate.ts";

const revision = "1f92d41fbf1e78529ca6a68283670561f144fc5a";
const now = Date.parse("2026-12-15T12:00:00.000Z");

function evidence(overrides: Partial<WaveyardCandidateEvidence> = {}): WaveyardCandidateEvidence {
  return {
    schemaVersion: 2,
    candidateRevision: revision,
    generatedAt: new Date(now - 60_000).toISOString(),
    candidatePair: {
      id: "candidate-song-pair-01",
      recipientTrackId: "candidate-recipient",
      recipientTrackEvidence: "source:candidate:recipient",
      recipientTrackSha256: "1".repeat(64),
      donorTrackId: "candidate-donor",
      donorTrackEvidence: "source:candidate:donor",
      donorTrackSha256: "2".repeat(64),
      stemRenders: REQUIRED_WAVEYARD_STEM_ROLES.map((role) => ({
        role,
        evidence: `candidate-render:${role}`,
        sha256: "3".repeat(64),
        passageStartMs: 30_000,
        passageDurationMs: 16_000,
      })),
    },
    scenarios: [
      { kind: "known-good" as const, source: "generated" as const, expectedOutcome: "accept" as const, observedOutcome: "accept" as const, id: "seed-659-known-good", hash: "a".repeat(64) },
      { kind: "known-bad" as const, source: "generated" as const, expectedOutcome: "reject" as const, observedOutcome: "reject" as const, id: "seed-659-dissonant", hash: "b".repeat(64) },
      { kind: "realistic" as const, source: "pinned-corpus" as const, expectedOutcome: "abstain" as const, observedOutcome: "abstain" as const, id: "cc0-audio-01", hash: "c".repeat(64) },
    ].flatMap((scenario) => REQUIRED_WAVEYARD_STEM_ROLES.map((stemRole) => ({
      id: `${scenario.id}-${stemRole}`,
      pairId: `${scenario.id}-pair`,
      kind: scenario.kind,
      source: scenario.source,
      recipientTrackId: `${scenario.id}-recipient`,
      recipientTrackEvidence: `source:${scenario.id}:recipient`,
      recipientTrackSha256: scenario.hash,
      donorTrackId: `${scenario.id}-donor`,
      donorTrackEvidence: `source:${scenario.id}:donor`,
      donorTrackSha256: scenario.hash,
      stemRole,
      passageStartMs: 24_000,
      passageDurationMs: 16_000,
      expectedOutcome: scenario.expectedOutcome,
      observedOutcome: scenario.observedOutcome,
      status: "pass" as const,
      evidence: `render:${scenario.id}:${stemRole}`,
      sha256: "d".repeat(64),
    }))),
    coverage: Object.fromEntries(REQUIRED_WAVEYARD_COVERAGE.map((id) => [id, {
      pairId: "candidate-song-pair-01",
      status: "pass",
      evidence: `artifact:${id}`,
      sha256: "d".repeat(64),
      platform: "windows-latest",
    }])),
    dimensions: Object.fromEntries(REQUIRED_WAVEYARD_DIMENSIONS.map((id) => [id, {
      pairId: "candidate-song-pair-01",
      status: "pass",
      operator: "gte",
      reference: `fixture-truth:${id}`,
      evidenceSha256: "e".repeat(64),
      measured: 0.99,
      threshold: 0.95,
      confidence: 1,
      failureLocation: null,
    }])),
    unsupportedCases: [],
    ...overrides,
  };
}

function evaluate(input: unknown, timestamp = now, verifier: (reference: string, sha256: string) => boolean = () => true) {
  return evaluateWaveyardReviewGate(revision, input, timestamp, verifier);
}

test("matching, fresh, complete evidence is the only ready-for-review outcome", () => {
  const report = evaluate(evidence());
  assert.equal(report.status, "ready-for-review");
  assert.deepEqual(report.blockers, []);
  assert.ok(report.coverage.every((item) => item.status === "pass" && item.evidence && item.platform));
  assert.ok(report.dimensions.every((item) => item.status === "pass" && item.evidence !== null));
});

test("review readiness requires evidence for the clean checked-out commit", () => {
  assert.equal(candidateWorkingTreeBlocker(revision, revision, ""), null);
  assert.match(candidateWorkingTreeBlocker(revision, revision, " M scripts/waveyard-review-gate.ts\n") ?? "", /uncommitted or untracked/);
  assert.match(candidateWorkingTreeBlocker("2".repeat(40), revision, "") ?? "", /does not match the checked-out Git revision/);
});

test("missing, stale, future, and wrong-revision evidence fail closed", () => {
  const missing = evaluate(null);
  assert.equal(missing.status, "blocked");
  assert.ok(missing.blockers.some((item) => item.includes("schemaVersion")));
  assert.ok(missing.blockers.some((item) => item.includes("actual candidate recipient/donor song pair")));
  assert.ok(missing.blockers.some((item) => item.includes("coverage is missing")));

  const wrongRevision = evaluate(evidence({ candidateRevision: "2".repeat(40) }));
  assert.equal(wrongRevision.status, "blocked");
  assert.ok(wrongRevision.blockers.includes("Evidence revision does not match the candidate revision."));

  const stale = evaluate(evidence({
    generatedAt: new Date(now - 25 * 60 * 60 * 1000).toISOString(),
  }));
  assert.ok(stale.blockers.includes("Evidence is stale (older than 24 hours)."));

  const future = evaluate(evidence({
    generatedAt: new Date(now + 2 * 60 * 1000).toISOString(),
  }));
  assert.ok(future.blockers.includes("Evidence timestamp is in the future."));
});

test("unavailable and failed musical dimensions block without collapsing into a score", () => {
  const input = evidence();
  input.dimensions["melody-to-active-harmony"] = {
    pairId: "candidate-song-pair-01",
    status: "unavailable",
    operator: "observed",
    reference: "fixture-truth:chords-and-vocal-notes",
    evidenceSha256: "e".repeat(64),
    measured: null,
    threshold: 0.9,
    confidence: 0.2,
    failureLocation: "scenario:seed-659-known-bad/rendered-vocals",
  };
  input.dimensions["tempo-and-local-phase"] = {
    pairId: "candidate-song-pair-01",
    status: "fail",
    operator: "gte",
    reference: "fixture-truth:beat-grid",
    evidenceSha256: "e".repeat(64),
    measured: 0.7,
    threshold: 0.95,
    confidence: 1,
    failureLocation: "scenario:seed-659-late-drums/whole-passage",
  };

  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("melody-to-active-harmony (unavailable)")));
  assert.ok(report.blockers.some((item) => item.includes("tempo-and-local-phase (fail)")));
  assert.equal(report.dimensions.find((item) => item.id === "melody-to-active-harmony")?.status, "unavailable");
  assert.equal(report.dimensions.find((item) => item.id === "tempo-and-local-phase")?.evidence?.measured, 0.7);
});

test("missing path coverage, low confidence, unsupported cases, and malformed evidence block", () => {
  const input = evidence({
    coverage: Object.fromEntries(REQUIRED_WAVEYARD_COVERAGE
      .filter((id) => id !== "live-swap-restore")
      .map((id) => [id, { status: "pass", evidence: `artifact:${id}`, sha256: "d".repeat(64), platform: "windows-latest" }])),
    unsupportedCases: ["Safari playback is not covered"],
  });
  input.dimensions.playback = {
    pairId: "candidate-song-pair-01",
    status: "pass",
    operator: "observed",
    reference: "generated-browser-run",
    evidenceSha256: "e".repeat(64),
    measured: "played",
    threshold: "audible within budget",
    confidence: 0.49,
    failureLocation: null,
  };
  input.dimensions.performance = { status: "pass" } as never;

  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("live-swap-restore")));
  assert.ok(report.blockers.some((item) => item.includes("confidence must be at least 0.8")));
  assert.ok(report.blockers.some((item) => item.includes("unsupported case(s) remain")));
  assert.ok(report.blockers.some((item) => item.includes("missing or malformed: performance")));
});

test("a failed or unavailable dimension must include its failure location", () => {
  const input = evidence();
  input.dimensions["section-transition-continuity"] = {
    pairId: "candidate-song-pair-01",
    status: "fail",
    operator: "gte",
    reference: "construction-truth:section-boundaries",
    evidenceSha256: "e".repeat(64),
    measured: 0.5,
    threshold: 1,
    confidence: 1,
    failureLocation: null,
  };
  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("must identify its failure location: section-transition-continuity")));
});

test("the reported pass cannot contradict a numeric threshold", () => {
  const input = evidence();
  input.dimensions["melody-to-active-harmony"] = {
    pairId: "candidate-song-pair-01",
    status: "pass",
    operator: "gte",
    reference: "truth:active-chord-window",
    evidenceSha256: "f".repeat(64),
    measured: 0.2,
    threshold: 0.9,
    confidence: 1,
    failureLocation: null,
  };
  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("status contradicts the measured threshold: melody-to-active-harmony")));
});

test("a known-bad case must be rejected and realistic unlabelled audio must abstain", () => {
  const input = evidence();
  const badVocalIndex = input.scenarios.findIndex((scenario) => scenario.kind === "known-bad" && scenario.stemRole === "vocals");
  input.scenarios[badVocalIndex] = { ...input.scenarios[badVocalIndex]!, observedOutcome: "accept", status: "fail" };
  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("Scenario did not match its expected verdict: seed-659-dissonant-vocals")));
  assert.equal(report.scenarios.find((item) => item.kind === "realistic")?.expectedOutcome, "abstain");
});

test("generated control pairs cover vocals, drums, bass, and other over full passages", () => {
  const input = evidence();
  input.scenarios = input.scenarios.filter((scenario) => scenario.stemRole !== "other");
  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("known-good song pair seed-659-known-good-pair is missing the other stem swap")));
  assert.ok(report.blockers.some((item) => item.includes("known-bad song pair seed-659-dissonant-pair is missing the other stem swap")));
  assert.ok(!report.blockers.some((item) => item.includes("realistic song pair")));
});

test("unlabelled realistic corpus pair abstains without invented stem-role labels", () => {
  const input = evidence();
  const realistic = input.scenarios.find((scenario) => scenario.kind === "realistic")!;
  input.scenarios = input.scenarios.filter((scenario) => scenario.kind !== "realistic");
  input.scenarios.push({ ...realistic, id: "cc0-unlabelled-pair", stemRole: null });

  const report = evaluate(input);
  assert.equal(report.status, "ready-for-review");
  assert.equal(report.scenarios.find((scenario) => scenario.id === "cc0-unlabelled-pair")?.stemRole, null);
});

test("a song-pair cannot change source audio between stem-role renders", () => {
  const input = evidence();
  const recipientDrums = input.scenarios.find((scenario) => scenario.kind === "known-good" && scenario.stemRole === "drums")!;
  recipientDrums.recipientTrackSha256 = "f".repeat(64);
  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.ok(report.blockers.some((item) => item.includes("changed recipient/donor identity or source bytes")));
});

test("workflow coverage identifies its actual test pair while quality dimensions stay on the candidate pair", () => {
  const input = evidence();
  input.coverage["studio-render"]!.pairId = "some-other-pair";
  input.dimensions["melody-to-active-harmony"]!.pairId = "some-other-pair";
  const report = evaluate(input);
  assert.equal(report.status, "blocked");
  assert.equal(report.coverage.find((item) => item.id === "studio-render")?.pairId, "some-other-pair");
  assert.ok(report.blockers.some((item) => item.includes("not tied to the candidate song pair: melody-to-active-harmony")));
});

test("artifact evidence fails closed when byte verification is absent or mismatches", () => {
  const input = evidence();
  const unverified = evaluateWaveyardReviewGate(revision, input, now);
  assert.equal(unverified.status, "blocked");
  assert.ok(unverified.blockers.some((item) => item.includes("artifact is missing or its bytes do not match")));

  const mismatch = evaluate(input, now, () => false);
  assert.equal(mismatch.status, "blocked");
  assert.ok(mismatch.blockers.length >= REQUIRED_WAVEYARD_COVERAGE.length + REQUIRED_WAVEYARD_DIMENSIONS.length + 3);
});
