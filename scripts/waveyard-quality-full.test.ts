import assert from "node:assert/strict";
import test from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildReadinessInput, type QualityRun } from "./waveyard-quality-full.ts";
import { evaluateReviewReadiness } from "./waveyard-review-readiness.ts";
import { getWaveyardQualityRevision } from "./waveyard-quality-revision.ts";

const allDimensions = {
  tempoAgreement: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#tempo" },
  beatPhraseEntry: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#entry" },
  localPhaseDrift: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#drift" },
  harmonyRecognition: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#harmony" },
  melodyHarmonyFit: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#fit" },
  vocalPhraseIntegrity: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#vocal" },
  rolePlacement: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#role" },
  sectionTransition: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#section" },
  energyMasking: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#masking" },
  sourceFidelity: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#fidelity" },
  outputSafety: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#safety" },
  playback: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#playback" },
  performance: { status: "unavailable" as const, confidence: null, value: null, threshold: null, evidenceRef: "synthetic#performance" },
};

const passingRuns: QualityRun[] = [
  "synthetic",
  "fast-tests",
  "real-audio-planner",
  "restore-route",
  "studio-route",
  "real-separation",
].map((name) => ({
  name,
  script: name,
  status: "passed",
  exitCode: 0,
  signal: null,
  elapsedMs: 1,
  startedAt: "2026-12-16T00:00:00.000Z",
  finishedAt: "2026-12-16T00:00:01.000Z",
  logPath: `generated-artifacts/waveyard-quality-lab/run-logs/${name}.log`,
}));

test("the review bundle credits isolated route execution without claiming untested quality", () => {
  const evidenceInput = {
    candidate: {
      head: "abc123",
      revision: "abc123+working-tree",
      committed: false,
      contentDigest: "f".repeat(64),
      changedPaths: ["scripts/waveyard-quality-full.ts"],
    },
    runs: passingRuns,
    synthetic: {
      candidateRevision: "abc123+working-tree",
      generatedAt: "2026-12-16T00:00:30.000Z",
      reviewEvidence: {
        candidateRevision: "abc123+working-tree",
        evidenceRevision: "abc123+working-tree",
        generatedAt: "2026-12-16T00:00:00.000Z",
        committed: false,
        isolatedEnvironment: {
          database: false,
          storage: false,
          worker: false,
          browser: false,
          userLibraryUntouched: false,
        },
        productionPaths: {},
        scenarios: [{
          id: "seeded-known-good",
          kind: "known-good" as const,
          source: {
            kind: "synthetic-exact-truth" as const,
            evidenceRef: "fixture#truth",
            rightsVerified: true,
          },
          dimensions: allDimensions,
        }],
      },
      cases: [{
        fixtureId: "seeded-known-good",
        defect: "none",
        constructionChecks: { status: "coherent" },
        existingMashupHarmonyScorer: { status: "expected-result", similarity: 0.99 },
        offlineHarmonicCandidate: { accuracyGate: { value: 0, threshold: 0.8 } },
      }],
    },
    corpusAcceptance: {
      candidateRevision: "abc123+working-tree",
      generatedAt: "2026-12-16T00:00:30.000Z",
      corpus: {
        repository: "https://github.com/example/cc0",
        commit: "a".repeat(40),
        catalogSha256: "b".repeat(64),
        licenseSha256: "c".repeat(64),
        license: { id: "CC0-1.0", url: "https://creativecommons.org/publicdomain/zero/1.0/" },
        provenanceVerified: true,
        groundTruth: { status: "unverified", detail: "Full mix; no stem labels.", fields: ["stemContent"] },
        tracks: [{
          id: "test-track",
          title: "Test Track",
          creator: "Example",
          license: "CC0-1.0",
          audioSha256: "d".repeat(64),
          proofSha256: "e".repeat(64),
          verified: true,
        }],
      },
      summary: { tracks: 1, pairs: 0 },
    },
    realSeparation: {
      candidateRevision: "abc123+working-tree",
      generatedAt: "2026-12-16T00:00:30.000Z",
      input: { filename: "test-track.mp3", sha256: "d".repeat(64), durationSeconds: 180, processedDurationSeconds: 20 },
      result: {
        elapsedMs: 100_000,
        realtimeFactor: 5,
        resolvedDevice: "cpu",
        stems: {
          vocals: { rmsDbfs: -70, peakDbfs: -45, clippedSamples: 0 },
          drums: { rmsDbfs: -30, peakDbfs: -9, clippedSamples: 0 },
          bass: { rmsDbfs: -40, peakDbfs: -18, clippedSamples: 0 },
          other: { rmsDbfs: -28, peakDbfs: -10, clippedSamples: 0 },
        },
        objectiveOutputChecks: {
          allFourStemFilesReadablePcm16Stereo44100: true,
          allFourStemsMatchExcerptDuration: true,
          allSamplesFinite: true,
          allSamplesWithinPcmRange: true,
          belowLiveSwapEnergyFloorStems: ["vocals"],
          soundQualityEvaluated: false,
        },
      },
      timings: { measuredInputToStemsMs: 110_000, maxPlaybackTimerGapMs: 168, playbackResponsivenessPassed: true },
      evidenceLimit: "Execution only.",
    },
    freshEvidence: { synthetic: true, realAudio: true, realSeparation: true },
    now: new Date("2026-12-16T00:01:00.000Z"),
  };
  const input = buildReadinessInput(evidenceInput);

  assert.equal(input.productionPaths.localSeparation, "passed");
  assert.equal(input.productionPaths.restore, "passed");
  assert.equal(input.productionPaths.studioRender, "passed");
  assert.equal(input.productionPaths.export, "passed");
  assert.equal(input.productionPaths.importDecode, "not-run");
  assert.equal(input.productionPaths.liveSwap, "not-run");
  assert.equal(input.isolatedEnvironment.database, true);
  assert.equal(input.isolatedEnvironment.worker, true);
  assert.equal(input.isolatedEnvironment.browser, false);
  const realistic = input.scenarios.find((scenario) => scenario.kind === "realistic");
  assert.ok(realistic);
  assert.equal(realistic.source.rightsVerified, true);
  assert.equal(realistic.dimensions.outputSafety?.status, "pass");
  assert.equal(realistic.dimensions.sourceFidelity?.status, "unavailable");
  assert.equal(realistic.dimensions.playback?.status, "unavailable");
  assert.equal(realistic.dimensions.performance?.status, "unavailable");

  const readiness = evaluateReviewReadiness(input, { nowMs: Date.parse("2026-12-16T00:01:00.000Z") });
  assert.equal(readiness.status, "blocked");
  assert.ok(readiness.blockers.some((blocker) => blocker.includes("liveSwap is not-run")));
  assert.ok(readiness.blockers.some((blocker) => blocker.includes("sourceFidelity evidence")));

  const stale = buildReadinessInput({
    ...evidenceInput,
    candidate: { ...evidenceInput.candidate, revision: "different-working-tree" },
  });
  assert.equal(stale.scenarios.length, 0, "reports from an older worktree fingerprint are not admitted");
  assert.equal(stale.productionPaths.localSeparation, "not-run");

  const expired = buildReadinessInput({
    ...evidenceInput,
    now: new Date("2026-12-18T00:01:00.000Z"),
  });
  assert.equal(expired.scenarios.length, 0, "reports older than the evidence window are not admitted");
  assert.equal(expired.productionPaths.localSeparation, "not-run");
});

test("quality revision fingerprints the actual dirty source tree deterministically", () => {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const first = getWaveyardQualityRevision(projectRoot);
  const second = getWaveyardQualityRevision(projectRoot);
  assert.equal(first.revision, second.revision);
  assert.match(first.contentDigest, /^[a-f0-9]{64}$/);
  assert.equal(
    first.revision,
    first.committed ? first.head : `${first.head}+tree:${first.contentDigest}`,
  );
});
