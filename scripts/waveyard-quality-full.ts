/**
 * Run the bounded Waveyard quality tiers and write one fail-closed review bundle.
 *
 * This runner distinguishes a passing execution check from musical quality
 * evidence. It intentionally reports blocked when a production path or quality
 * dimension has not been verified.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  evaluateReviewReadiness,
  REQUIRED_MUSICAL_DIMENSIONS,
  type GateEvidence,
  type QualityScenarioEvidence,
  type ReviewReadinessInput,
} from "./waveyard-review-readiness.ts";
import {
  getWaveyardQualityRevision,
  type WaveyardQualityRevision,
} from "./waveyard-quality-revision.ts";

export type QualityRun = {
  name: string;
  script: string;
  status: "passed" | "failed";
  exitCode: number | null;
  signal: string | null;
  elapsedMs: number;
  startedAt: string;
  finishedAt: string;
  logPath: string;
  error?: string;
};

type CorpusAcceptance = {
  candidateRevision: string;
  generatedAt: string;
  corpus?: {
    repository: string;
    commit: string;
    catalogSha256: string;
    licenseSha256: string;
    license: { id: string; url: string };
    provenanceVerified: boolean;
    groundTruth: { status: string; detail: string; fields: string[] };
    tracks: Array<{
      id: string;
      title: string;
      creator: string;
      license: string;
      audioSha256: string;
      proofSha256: string;
      verified: boolean;
    }>;
  };
  summary?: Record<string, unknown>;
  scope?: Record<string, unknown>;
};

type RealSeparationReport = {
  candidateRevision: string | null;
  generatedAt: string;
  input?: { filename: string; sha256: string; durationSeconds: number; processedDurationSeconds: number };
  result?: {
    elapsedMs: number;
    realtimeFactor: number;
    resolvedDevice: string;
    stems: Record<string, { rmsDbfs: number; peakDbfs: number; clippedSamples: number }>;
    objectiveOutputChecks: {
      allFourStemFilesReadablePcm16Stereo44100: boolean;
      allFourStemsMatchExcerptDuration: boolean;
      allSamplesFinite: boolean;
      allSamplesWithinPcmRange: boolean;
      belowLiveSwapEnergyFloorStems: string[];
      soundQualityEvaluated: boolean;
    };
  };
  timings?: {
    measuredInputToStemsMs: number;
    maxPlaybackTimerGapMs: number;
    playbackResponsivenessPassed: boolean;
  };
  evidenceLimit?: string;
};

type SyntheticEvaluation = {
  candidateRevision: string;
  generatedAt: string;
  reviewEvidence: ReviewReadinessInput;
  cases: Array<{
    fixtureId: string;
    defect: string;
    constructionChecks: { status: string };
    existingMashupHarmonyScorer: { status: string; similarity: number | null };
    offlineHarmonicCandidate: { accuracyGate: { value: number | null; threshold: number } };
  }>;
};

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scriptsRoot = resolve(projectRoot, "scripts");
const generatedRoot = resolve(projectRoot, "generated-artifacts");
const labRoot = resolve(generatedRoot, "waveyard-quality-lab");
const relativeArtifacts = {
  evaluation: "generated-artifacts/waveyard-quality-lab/evaluation.json",
  realAudio: "generated-artifacts/waveyard-quality-lab/real-audio-acceptance.json",
  realSeparation: "generated-artifacts/waveyard-quality-lab/real-separation-report.json",
  bundle: "generated-artifacts/waveyard-quality-lab/review-bundle.json",
  runManifest: "generated-artifacts/waveyard-quality-lab/runs.json",
};

const stages: Array<{ name: string; script: string; timeoutMs: number }> = [
  { name: "synthetic", script: "waveyard-quality-synthetic", timeoutMs: 120_000 },
  { name: "fast-tests", script: "waveyard-quality-fast", timeoutMs: 180_000 },
  { name: "real-audio-planner", script: "waveyard-quality-real-audio", timeoutMs: 240_000 },
  { name: "restore-route", script: "waveyard-audio-restore-integration", timeoutMs: 300_000 },
  { name: "studio-route", script: "waveyard-quality-studio-route", timeoutMs: 300_000 },
  { name: "real-separation", script: "waveyard-quality-real-separation", timeoutMs: 600_000 },
];

function gateEvidence(
  status: GateEvidence["status"],
  evidenceRef: string,
  value: number | null = null,
  threshold: number | null = null,
  confidence: number | null = null,
): GateEvidence {
  return {
    status,
    confidence: status === "unavailable" ? null : confidence,
    value,
    threshold,
    evidenceRef,
  };
}

function runStatus(runs: QualityRun[], name: string): "passed" | "failed" | "not-run" {
  return runs.find((run) => run.name === name)?.status ?? "not-run";
}

function pathStatus(runs: QualityRun[], name: string): "passed" | "failed" | "not-run" {
  const result = runStatus(runs, name);
  return result === "passed" ? "passed" : result === "failed" ? "failed" : "not-run";
}

export function buildReadinessInput(input: {
  candidate: WaveyardQualityRevision;
  runs: QualityRun[];
  synthetic?: SyntheticEvaluation;
  corpusAcceptance?: CorpusAcceptance;
  realSeparation?: RealSeparationReport;
  freshEvidence: { synthetic: boolean; realAudio: boolean; realSeparation: boolean };
  now?: Date;
}): ReviewReadinessInput {
  const { candidate, runs, synthetic, corpusAcceptance, realSeparation, freshEvidence } = input;
  const nowMs = (input.now ?? new Date()).getTime();
  const isFreshTimestamp = (value?: string) => {
    const timestamp = value ? Date.parse(value) : Number.NaN;
    return Number.isFinite(timestamp) && timestamp <= nowMs && nowMs - timestamp <= 24 * 60 * 60 * 1000;
  };
  const syntheticRevisionMatches = Boolean(
    synthetic
    && synthetic.candidateRevision === candidate.revision
    && synthetic.reviewEvidence.candidateRevision === candidate.revision
    && synthetic.reviewEvidence.evidenceRevision === candidate.revision
    && synthetic.reviewEvidence.committed === candidate.committed,
  );
  const realAudioRevisionMatches = corpusAcceptance?.candidateRevision === candidate.revision;
  const realSeparationRevisionMatches = realSeparation?.candidateRevision === candidate.revision;
  const syntheticRunPassed = runStatus(runs, "synthetic") === "passed"
    && freshEvidence.synthetic
    && syntheticRevisionMatches
    && isFreshTimestamp(synthetic?.generatedAt)
    && isFreshTimestamp(synthetic?.reviewEvidence.generatedAt);
  const realAudioRunPassed = runStatus(runs, "real-audio-planner") === "passed"
    && freshEvidence.realAudio
    && realAudioRevisionMatches
    && isFreshTimestamp(corpusAcceptance?.generatedAt);
  const separationRunPassed = runStatus(runs, "real-separation") === "passed"
    && freshEvidence.realSeparation
    && realSeparationRevisionMatches
    && isFreshTimestamp(realSeparation?.generatedAt);
  const restoreRunPassed = runStatus(runs, "restore-route") === "passed";
  const scenarios: QualityScenarioEvidence[] = syntheticRunPassed && synthetic
    ? [...synthetic.reviewEvidence.scenarios]
    : [];

  const realTrack = corpusAcceptance?.corpus?.tracks.find(
    (track) => track.audioSha256 === realSeparation?.input?.sha256,
  ) ?? corpusAcceptance?.corpus?.tracks[0];
  const hasPinnedRealSource = Boolean(
    realAudioRunPassed
    && corpusAcceptance?.corpus?.provenanceVerified
    && realTrack?.verified
    && realTrack.license === corpusAcceptance.corpus?.license.id,
  );
  if (hasPinnedRealSource && realTrack && corpusAcceptance?.corpus) {
    const id = `licensed-real-${realTrack.id}-four-model`;
    const dimensions = Object.fromEntries(
      REQUIRED_MUSICAL_DIMENSIONS.map((dimension) => [
        dimension,
        gateEvidence("unavailable", `${relativeArtifacts.realSeparation}#${id}.${dimension}`),
      ]),
    ) as Record<(typeof REQUIRED_MUSICAL_DIMENSIONS)[number], GateEvidence>;
    const matchingSeparation = separationRunPassed
      && realSeparation?.input?.sha256 === realTrack.audioSha256
      ? realSeparation
      : undefined;
    const stems = matchingSeparation?.result?.stems;
    const clippedSamples = stems
      ? Object.values(stems).reduce((sum, stem) => sum + stem.clippedSamples, 0)
      : null;
    const outputSafe = matchingSeparation?.result?.objectiveOutputChecks.allSamplesFinite === true
      && matchingSeparation.result.objectiveOutputChecks.allSamplesWithinPcmRange === true
      && clippedSamples === 0;
    dimensions.outputSafety = gateEvidence(
      matchingSeparation?.result ? (outputSafe ? "pass" : "fail") : "unavailable",
      `${relativeArtifacts.realSeparation}#${id}.outputSafety`,
      clippedSamples,
      0,
      matchingSeparation?.result ? (outputSafe ? 1 : 0.5) : null,
    );
    scenarios.push({
      id,
      kind: "realistic",
      expectedFailures: [],
      source: {
        kind: "licensed-real",
        evidenceRef: `${relativeArtifacts.realAudio}#corpus.tracks.${realTrack.id}`,
        rightsVerified: realTrack.verified && realTrack.license === corpusAcceptance.corpus.license.id,
        assetSha256: realTrack.audioSha256,
        licenseId: realTrack.license,
      },
      dimensions,
    });
  }

  const isolationWasExercised = separationRunPassed && restoreRunPassed;
  const localSeparationStatus = separationRunPassed
    ? "passed"
    : runStatus(runs, "real-separation") === "failed" ? "failed" : "not-run";
  return {
    candidateRevision: candidate.revision,
    evidenceRevision: candidate.revision,
    generatedAt: (input.now ?? new Date()).toISOString(),
    committed: candidate.committed,
    isolatedEnvironment: {
      database: isolationWasExercised,
      storage: isolationWasExercised,
      worker: separationRunPassed,
      browser: false,
      userLibraryUntouched: isolationWasExercised,
    },
    productionPaths: {
      importDecode: "not-run",
      productionAnalysis: "not-run",
      localSeparation: localSeparationStatus,
      liveSwap: "not-run",
      restore: pathStatus(runs, "restore-route"),
      studioRender: pathStatus(runs, "studio-route"),
      export: pathStatus(runs, "studio-route"),
    },
    scenarios,
  };
}

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

async function runStage(
  stage: (typeof stages)[number],
  candidateRevision: string,
): Promise<QualityRun> {
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const result = spawnSync("pnpm", ["run", stage.script], {
    cwd: scriptsRoot,
    env: { ...process.env, WAVEYARD_QUALITY_REVISION: candidateRevision },
    encoding: "utf8",
    timeout: stage.timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  const elapsedMs = Date.now() - started;
  const finishedAt = new Date().toISOString();
  const logPath = resolve(labRoot, "run-logs", `${stage.name}.log`);
  await mkdir(dirname(logPath), { recursive: true });
  const output = [
    `$ pnpm run ${stage.script}`,
    result.stdout ?? "",
    result.stderr ? `\n--- stderr ---\n${result.stderr}` : "",
    result.error ? `\n--- process error ---\n${result.error.message}` : "",
  ].join("\n");
  await writeFile(logPath, output);
  return {
    name: stage.name,
    script: stage.script,
    status: result.status === 0 ? "passed" : "failed",
    exitCode: result.status,
    signal: result.signal,
    elapsedMs,
    startedAt,
    finishedAt,
    logPath: relative(projectRoot, logPath),
    ...(result.error ? { error: result.error.message } : {}),
  };
}

function timestampFallsWithinRun(generatedAt: string | undefined, run: QualityRun | undefined) {
  if (!run || run.status !== "passed" || !generatedAt) return false;
  const generatedAtMs = Date.parse(generatedAt);
  const startedAtMs = Date.parse(run.startedAt);
  const finishedAtMs = Date.parse(run.finishedAt);
  if (!Number.isFinite(generatedAtMs) || !Number.isFinite(startedAtMs) || !Number.isFinite(finishedAtMs)) {
    return false;
  }
  const toleranceMs = 1_000;
  return generatedAtMs >= startedAtMs - toleranceMs && generatedAtMs <= finishedAtMs + toleranceMs;
}

async function artifactFreshForRun(
  path: string,
  generatedAtValues: Array<string | undefined>,
  run: QualityRun | undefined,
) {
  if (!run || run.status !== "passed" || generatedAtValues.length === 0
    || generatedAtValues.some((value) => !timestampFallsWithinRun(value, run))) return false;
  const startedAtMs = Date.parse(run.startedAt);
  const finishedAtMs = Date.parse(run.finishedAt);
  try {
    const file = await stat(path);
    const toleranceMs = 1_000;
    return file.mtimeMs >= startedAtMs - toleranceMs
      && file.mtimeMs <= finishedAtMs + toleranceMs;
  } catch {
    return false;
  }
}

async function artifactSha256(path: string): Promise<string | null> {
  try {
    return createHash("sha256").update(await readFile(path)).digest("hex");
  } catch {
    return null;
  }
}

async function main() {
  const runs: QualityRun[] = [];
  const candidateAtStart = getWaveyardQualityRevision(projectRoot);
  for (const stage of stages) {
    console.log(`Running ${stage.name} (${stage.script})`);
    const result = await runStage(stage, candidateAtStart.revision);
    runs.push(result);
    console.log(`${result.status.toUpperCase()}: ${stage.name} (${result.elapsedMs} ms)`);
  }

  await mkdir(labRoot, { recursive: true });
  const synthetic = await readJson<SyntheticEvaluation>(resolve(projectRoot, relativeArtifacts.evaluation));
  const corpusAcceptance = await readJson<CorpusAcceptance>(resolve(projectRoot, relativeArtifacts.realAudio));
  const realSeparation = await readJson<RealSeparationReport>(resolve(projectRoot, relativeArtifacts.realSeparation));
  const candidate = getWaveyardQualityRevision(projectRoot);
  const candidateStable = candidateAtStart.revision === candidate.revision;
  const stageByName = (name: string) => runs.find((run) => run.name === name);
  const artifactHashes = {
    syntheticEvaluation: await artifactSha256(resolve(projectRoot, relativeArtifacts.evaluation)),
    realAudioAcceptance: await artifactSha256(resolve(projectRoot, relativeArtifacts.realAudio)),
    realSeparationReport: await artifactSha256(resolve(projectRoot, relativeArtifacts.realSeparation)),
    stageLogs: Object.fromEntries(await Promise.all(runs.map(async (run) => [
      run.name,
      await artifactSha256(resolve(projectRoot, run.logPath)),
    ]))),
  };
  const freshEvidence = {
    synthetic: candidateStable
      && artifactHashes.syntheticEvaluation !== null
      && synthetic?.candidateRevision === candidateAtStart.revision
      && synthetic?.reviewEvidence.candidateRevision === candidateAtStart.revision
      && synthetic?.reviewEvidence.evidenceRevision === candidateAtStart.revision
      && await artifactFreshForRun(
        resolve(projectRoot, relativeArtifacts.evaluation),
        [synthetic.generatedAt, synthetic.reviewEvidence.generatedAt],
        stageByName("synthetic"),
      ),
    realAudio: candidateStable
      && artifactHashes.realAudioAcceptance !== null
      && corpusAcceptance?.candidateRevision === candidateAtStart.revision
      && await artifactFreshForRun(
        resolve(projectRoot, relativeArtifacts.realAudio),
        [corpusAcceptance.generatedAt],
        stageByName("real-audio-planner"),
      ),
    realSeparation: candidateStable
      && artifactHashes.realSeparationReport !== null
      && realSeparation?.candidateRevision === candidateAtStart.revision
      && await artifactFreshForRun(
        resolve(projectRoot, relativeArtifacts.realSeparation),
        [realSeparation.generatedAt],
        stageByName("real-separation"),
      ),
  };
  const readinessInput = buildReadinessInput({
    candidate,
    runs,
    synthetic,
    corpusAcceptance,
    realSeparation,
    freshEvidence,
  });
  const readiness = evaluateReviewReadiness(readinessInput);
  const plannerSummary = corpusAcceptance?.summary ?? null;
  const licensedSourceCount = corpusAcceptance?.corpus?.tracks.filter((track) => track.verified).length ?? 0;
  const separatedCorpusTrack = corpusAcceptance?.corpus?.tracks.find(
    (track) => track.audioSha256 === realSeparation?.input?.sha256,
  );
  const realQualityMeasured = realSeparation?.result?.objectiveOutputChecks.soundQualityEvaluated === true;
  const studioRoutePassed = runStatus(runs, "studio-route") === "passed";
  const stageFailures = runs.filter((run) => run.status !== "passed");
  const bundle = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    candidate,
    execution: {
      status: stageFailures.length === 0 ? "all-stages-passed" : "stage-failure",
      candidateStable,
      passedStages: runs.filter((run) => run.status === "passed").length,
      totalStages: runs.length,
      stageFailures: stageFailures.map(({ name, exitCode, signal, error }) => ({ name, exitCode, signal, error })),
      runs,
    },
    evidence: {
      freshness: freshEvidence,
      artifactHashes,
      bindings: {
        syntheticScenarios: synthetic?.cases.map((testCase) => ({
          id: testCase.fixtureId,
          artifact: relativeArtifacts.evaluation,
          sha256: artifactHashes.syntheticEvaluation,
        })) ?? [],
        realisticSource: corpusAcceptance?.corpus?.tracks.map((track) => ({
          id: track.id,
          assetSha256: track.audioSha256,
          proofSha256: track.proofSha256,
          artifact: relativeArtifacts.realAudio,
          reportSha256: artifactHashes.realAudioAcceptance,
        })) ?? [],
        separationScenario: realSeparation?.input ? {
          id: separatedCorpusTrack ? `licensed-real-${separatedCorpusTrack.id}-four-model` : null,
          artifact: relativeArtifacts.realSeparation,
          sha256: artifactHashes.realSeparationReport,
        } : null,
      },
      synthetic: {
        artifact: relativeArtifacts.evaluation,
        caseCount: synthetic?.cases.length ?? 0,
        cases: synthetic?.cases.map((testCase) => ({
          fixtureId: testCase.fixtureId,
          defect: testCase.defect,
          construction: testCase.constructionChecks.status,
          mashupHarmony: testCase.existingMashupHarmonyScorer.status,
          mashupSimilarity: testCase.existingMashupHarmonyScorer.similarity,
          harmonicCandidateMacroF1: testCase.offlineHarmonicCandidate.accuracyGate.value,
        })) ?? [],
      },
      corpus: {
        artifact: relativeArtifacts.realAudio,
        repository: corpusAcceptance?.corpus?.repository ?? null,
        commit: corpusAcceptance?.corpus?.commit ?? null,
        license: corpusAcceptance?.corpus?.license ?? null,
        provenanceVerified: corpusAcceptance?.corpus?.provenanceVerified ?? false,
        verifiedTracks: licensedSourceCount,
        groundTruth: corpusAcceptance?.corpus?.groundTruth ?? null,
        plannerSummary,
      },
      realSeparation: {
        artifact: relativeArtifacts.realSeparation,
        runPassed: runStatus(runs, "real-separation") === "passed",
        source: realSeparation?.input ?? null,
        device: realSeparation?.result?.resolvedDevice ?? null,
        separationElapsedMs: realSeparation?.result?.elapsedMs ?? null,
        inputToStemsMs: realSeparation?.timings?.measuredInputToStemsMs ?? null,
        realtimeFactor: realSeparation?.result?.realtimeFactor ?? null,
        maxPlaybackTimerGapMs: realSeparation?.timings?.maxPlaybackTimerGapMs ?? null,
        outputChecks: realSeparation?.result?.objectiveOutputChecks ?? null,
        soundQualityMeasured: realQualityMeasured,
        limitation: realSeparation?.evidenceLimit ?? "The pinned-model real-audio run did not produce a report.",
      },
    },
    coverage: readinessInput.productionPaths,
    reviewReadiness: readiness,
    readinessEvidence: readinessInput,
    limitations: [
      "The pinned realistic corpus contains full mixes without verified reference stems; it cannot score source leakage, role purity, or clean recombination.",
      "The real four-model run verifies local worker execution and file integrity, not subjective or objective separation quality.",
      "The isolated restore, Studio route, and local separation checks use disposable environments separately; no single browser-backed journey covers import through live swap and Studio export.",
      ...(studioRoutePassed
        ? ["Studio render and export passed on synthetic tones; production import/decode and live stem swap remain unrun."]
        : ["Studio render/export did not pass; production import/decode and live stem swap also remain unrun."]),
      ...(realQualityMeasured ? [] : ["The real-audio run explicitly reports soundQualityEvaluated=false."]),
    ],
    artifacts: {
      syntheticEvaluation: relativeArtifacts.evaluation,
      realAudioAcceptance: relativeArtifacts.realAudio,
      realSeparationReport: relativeArtifacts.realSeparation,
      runManifest: relativeArtifacts.runManifest,
    },
  };
  await writeFile(resolve(projectRoot, relativeArtifacts.runManifest), `${JSON.stringify(runs, null, 2)}\n`);
  await writeFile(resolve(projectRoot, relativeArtifacts.bundle), `${JSON.stringify(bundle, null, 2)}\n`);
  console.log(JSON.stringify({
    bundle: relativeArtifacts.bundle,
    execution: bundle.execution.status,
    readiness: readiness.status,
    blockerCount: readiness.blockers.length,
    coveredProductionPaths: readiness.evidenceSummary.passedProductionPaths,
    requiredProductionPaths: readiness.evidenceSummary.requiredProductionPaths,
  }, null, 2));

  if (stageFailures.length > 0) process.exitCode = 1;
  else if (readiness.status !== "ready-for-review") process.exitCode = 3;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
