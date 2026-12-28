import {readNodeTestSummary,nodeTestRunAccepted,nodeNamedTestPassed} from "./waveyard-node-test-summary";
/**
 * Run the generated song-pair production-render controls and retain replayable
 * WAVs, exact construction truth, checksums, and independent gate results.
 * Outputs are confined to ignored generated-artifacts/.
 */
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createServer as createTcpServer } from "node:net";

import { resolveToolPath } from "../lib/arena/src/lib/waveyard/ffmpeg.ts";
import { separationQualityFailure } from "./waveyard-separation-quality.ts";

const scriptsDirectory = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptsDirectory, "..");
const generatedRoot = resolve(repoRoot, "generated-artifacts");
const runRoot = resolve(generatedRoot, "waveyard-quality-lab", "runs");

function argument(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index < 0 ? null : process.argv[index + 1] ?? null;
}

function verifyNoSymlinkPath(target: string): void {
  const generatedRelative = relative(generatedRoot, target);
  if (!generatedRelative || generatedRelative === ".." || generatedRelative.startsWith(`..${sep}`) || isAbsolute(generatedRelative)) {
    throw new Error("Quality-lab output must be inside ignored generated-artifacts/.");
  }
  let cursor = generatedRoot;
  for (const segment of generatedRelative.split(sep)) {
    cursor = resolve(cursor, segment);
    if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) {
      throw new Error("Quality-lab output cannot traverse symbolic links.");
    }
  }
}

async function main(): Promise<void> {
  const runId = argument("--run") ?? `run-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/i.test(runId)) throw new Error("--run must be a simple 1–64 character filename slug.");
  const outputDirectory = resolve(runRoot, runId);
  verifyNoSymlinkPath(outputDirectory);
  mkdirSync(outputDirectory, { recursive: true });
  if (process.argv.includes("--browser-only")) {
    const sourceReportPath = argument("--report");
    if (!sourceReportPath) throw new Error("--browser-only requires --report <generated song-pair-quality.json>.");
    const sourceReport = JSON.parse(readFileSync(resolve(sourceReportPath), "utf8")) as Record<string, any>;
    const browser = await runBrowserSwapAcceptance(sourceReport, outputDirectory);
    console.log(JSON.stringify({ outputDirectory, browser: browser.result }, null, 2));
    if (browser.result?.status !== "pass") process.exitCode = 1;
    return;
  }
  if (process.argv.includes("--separation-only")) {
    const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
    const separation = await runLocalSeparationAcceptance(outputDirectory, tsxCli, true);
    console.log(JSON.stringify({ outputDirectory, localSeparationAcceptance: separation.result }, null, 2));
    if (separation.result.status !== "pass") process.exitCode = 1;
    return;
  }
  const reportPath = resolve(outputDirectory, "song-pair-quality.json");
  const testFile = resolve(scriptsDirectory, "waveyard-production-render-quality.test.ts");
  const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
  const result = spawnSync(process.execPath, [tsxCli, "--test", testFile], {
    cwd: repoRoot,
    env: { ...process.env, WAVEYARD_QUALITY_LAB_REPORT_PATH: reportPath },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    return;
  }
  const report = JSON.parse(readFileSync(reportPath, "utf8")) as { status: string; reviewReady: boolean; scenarios: unknown[] };
  const corpus = await runPinnedCorpus(outputDirectory, tsxCli);
  const routeAcceptance = runRouteAcceptance(outputDirectory, tsxCli);
  const browserAcceptance = await runBrowserSwapAcceptance(report, outputDirectory);
  const localAnalysisAcceptance = runLocalAnalysisAcceptance(outputDirectory, tsxCli);
  const localSeparationAcceptance = await runLocalSeparationAcceptance(outputDirectory, tsxCli, process.argv.includes("--with-local-separation"));
  const completeReport = { ...report, realisticRobustness: corpus.result, productionRouteAcceptance: routeAcceptance.result,
    browserSwapAcceptance: browserAcceptance.result, productionImportDecodeAcceptance: browserAcceptance.importDecode,
    localAnalysisAcceptance: localAnalysisAcceptance.result, localSeparationAcceptance: localSeparationAcceptance.result,
    unsupportedCoverage: [
    ...((report as { unsupportedCoverage?: string[] }).unsupportedCoverage ?? []).filter((item) =>
      !new Set([
        "pinned-real-corpus", "production-import-and-separation", "import-decode", "local-analysis", "local-separation",
        "live-swap-restore", "browser-playback", "studio-render", "export",
      ]).has(item)),
    ...(corpus.result?.status === "pass" ? [] : ["pinned-real-corpus"]),
    ...(routeAcceptance.result?.status === "pass" ? [] : ["studio-render", "export"]),
    ...(browserAcceptance.result?.status === "pass" ? [] : ["live-swap-restore", "browser-playback"]),
    ...(browserAcceptance.importDecode?.status === "pass" ? [] : ["import-decode"]),
    ...(localAnalysisAcceptance.result?.status === "pass" ? [] : ["local-analysis"]),
    ...(localSeparationAcceptance.result.status === "pass" ? [] : ["local-separation"]),
  ] };
  writeFileSync(reportPath, `${JSON.stringify(completeReport, null, 2)}\n`);
  const candidateEvidencePath = resolve(outputDirectory, "candidate-evidence.json");
  writeReviewEvidence(completeReport, outputDirectory, candidateEvidencePath);
  const reviewGatePath = resolve(outputDirectory, "review-gate.json");
  const gateRun = spawnSync(process.execPath, [tsxCli, resolve(scriptsDirectory, "waveyard-review-gate.ts"),
    "--evidence", candidateEvidencePath, "--out", reviewGatePath], {
    cwd: repoRoot,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (gateRun.error) throw gateRun.error;
  const gate = existsSync(reviewGatePath)
    ? JSON.parse(readFileSync(reviewGatePath, "utf8")) as { status: string; blockers: string[] }
    : { status: "blocked", blockers: ["Review-gate command did not produce its result file."] };
  console.log(JSON.stringify({
    reportPath,
    candidateEvidencePath,
    reviewGatePath,
    status: report.status,
    reviewReady: report.reviewReady,
    scenarios: report.scenarios.length,
    pinnedCorpus: corpus.result?.status ?? "unavailable",
    productionRouteAcceptance: routeAcceptance.result?.status ?? "unavailable",
    browserSwapAcceptance: browserAcceptance.result?.status ?? "unavailable",
    localAnalysisAcceptance: localAnalysisAcceptance.result,
    localSeparationAcceptance: {status: localSeparationAcceptance.result.status, reason: localSeparationAcceptance.result.reason},
    gateStatus: gate.status,
    blockers: gate.blockers,
  }, null, 2));
  if (report.status !== "controls-passed" || routeAcceptance.result?.status !== "pass"
    || browserAcceptance.result?.status !== "pass" || browserAcceptance.importDecode?.status !== "pass"
    || localAnalysisAcceptance.result?.status !== "pass"
    || localSeparationAcceptance.result.status !== "pass"
    || gate.status !== "ready-for-review") process.exitCode = 1;
}

function writeReviewEvidence(report: Record<string, any>, runDirectory: string, evidencePath: string): void {
  const scenarios = report.scenarios as Array<Record<string, any>>;
  const accepted = scenarios.filter((scenario) => scenario.expectedOutcome === "accept" && scenario.artifacts);
  const good = accepted.find((scenario) => String(scenario.id).includes("tempo-gap")) ?? accepted[0];
  const bad = scenarios.find((scenario) => scenario.expectedOutcome === "reject" && scenario.artifacts);
  const realistic = report.realisticRobustness as Record<string, any> | null;
  const route = report.productionRouteAcceptance as Record<string, any> | null;
  const browser = report.browserSwapAcceptance as Record<string, any> | null;
  const importAcceptance = report.productionImportDecodeAcceptance as Record<string, any> | null;
  const localAnalysis = report.localAnalysisAcceptance as Record<string, any> | null;
  const platform = `${process.platform}-${process.arch}-node${process.versions.node}`;
  const relativeArtifact = (artifactPath: string) => relative(runDirectory, resolve(repoRoot, artifactPath)).split(sep).join("/");
  const artifactFor = (scenario: Record<string, any>, role: string) => scenario.artifacts.find((item: Record<string, any>) => item.role === role) as Record<string, any> | undefined;
  const trackPair = (scenario: Record<string, any>) => {
    const recipient = artifactFor(scenario, "recipient-source-mix");
    const donor = artifactFor(scenario, "donor-source-mix");
    if (!recipient || !donor) throw new Error(`Quality-lab scenario ${scenario.id} is missing source-mix evidence.`);
    return {
      recipientTrackId: scenario.recipient.id as string,
      recipientTrackEvidence: relativeArtifact(recipient.path),
      recipientTrackSha256: recipient.sha256 as string,
      donorTrackId: scenario.donor.id as string,
      donorTrackEvidence: relativeArtifact(donor.path),
      donorTrackSha256: donor.sha256 as string,
    };
  };
  const roleScenarioEvidence = (scenario: Record<string, any>, kind: "known-good" | "known-bad") => {
    const pair = trackPair(scenario);
    return ["vocals", "drums", "bass", "other"].map((stemRole) => {
      const rendered = artifactFor(scenario, `donor-${stemRole}-swap`);
      if (!rendered) throw new Error(`${scenario.id} has no ${stemRole} role render artifact.`);
      const durationMs = scenario.passage.durationMs as number;
      const outcome = scenario.observedOutcome as "accept" | "reject";
      return {
        id: `${scenario.id}-${stemRole}`,
        pairId: scenario.pairId,
        kind,
        source: "generated",
        ...pair,
        stemRole,
        passageStartMs: 0,
        passageDurationMs: durationMs,
        expectedOutcome: scenario.expectedOutcome,
        observedOutcome: outcome,
        status: scenario.status,
        evidence: relativeArtifact(rendered.path),
        sha256: rendered.sha256,
      };
    });
  };
  const coverageEvidence = (scenario: Record<string, any>, artifact: Record<string, any>) => ({
    pairId: scenario.pairId as string,
    status: "pass",
    evidence: relativeArtifact(artifact.path),
    sha256: artifact.sha256 as string,
    platform,
  });
  const unsupported = [
    ...(!importAcceptance || importAcceptance.status !== "pass" ? ["import-decode"] : []),
    ...(!localAnalysis || localAnalysis.status !== "pass" ? ["local-analysis"] : []),
    ...(!report.localSeparationAcceptance || report.localSeparationAcceptance.status !== "pass" ? ["local-separation"] : []),
    ...(!browser || browser.status !== "pass" ? ["live-swap-restore", "browser-playback"] : []),
    ...(!route || route.status !== "pass" ? ["studio-render", "export"] : []),
  ];
  const unavailablePath = resolve(runDirectory, "unsupported-workflows.json");
  const unavailableBytes = Buffer.from(`${JSON.stringify({
    reason: "This generated quality-lab command does not execute these production workflows; their evidence is unavailable and blocks review readiness.",
    workflows: unsupported,
  }, null, 2)}\n`);
  writeFileSync(unavailablePath, unavailableBytes);
  const unavailable = createHash("sha256").update(unavailableBytes).digest("hex");
  const goodRoleEvidence = roleScenarioEvidence(good, "known-good");
  const badRoleEvidence = roleScenarioEvidence(bad, "known-bad");
  const candidates = goodRoleEvidence;
  const candidatePair = {
    id: good.pairId as string,
    ...trackPair(good),
    stemRenders: candidates.map((item) => {
      const artifact = artifactFor(good, `donor-${item.stemRole}-swap`)!;
      return {
        role: item.stemRole,
        evidence: relativeArtifact(artifact.path),
        sha256: artifact.sha256,
        passageStartMs: item.passageStartMs,
        passageDurationMs: item.passageDurationMs,
      };
    }),
  };
  const realisticScenario = realistic ? {
    id: realistic.id as string,
    pairId: realistic.pairId as string,
    kind: "realistic",
    source: "pinned-corpus",
    recipientTrackId: realistic.recipient.id as string,
    recipientTrackEvidence: relative(runDirectory, resolve(runDirectory, "realistic-pair", realistic.recipient.artifact)).split(sep).join("/"),
    recipientTrackSha256: realistic.recipient.sha256 as string,
    donorTrackId: realistic.donor.id as string,
    donorTrackEvidence: relative(runDirectory, resolve(runDirectory, "realistic-pair", realistic.donor.artifact)).split(sep).join("/"),
    donorTrackSha256: realistic.donor.sha256 as string,
    stemRole: null,
    passageStartMs: realistic.passage.startMs as number,
    passageDurationMs: realistic.passage.durationMs as number,
    expectedOutcome: "abstain",
    observedOutcome: realistic.observedOutcome,
    status: realistic.status,
    evidence: relative(runDirectory, resolve(runDirectory, realistic.evidence as string)).split(sep).join("/"),
    sha256: realistic.evidenceSha256 as string,
  } : null;
  const coverage: Record<string, unknown> = {
    "generated-known-good": coverageEvidence(good, artifactFor(good, "paired-construction-truth")!),
    "generated-known-bad": coverageEvidence(bad, artifactFor(bad, "paired-construction-truth")!),
    "pinned-real-corpus-robustness": realistic && realisticScenario
      ? { pairId: realistic.pairId, status: "pass", evidence: realisticScenario.evidence, sha256: realisticScenario.sha256, platform }
      : { pairId: "pinned-corpus-unavailable", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "import-decode": importAcceptance?.evidence
      ? { pairId: importAcceptance.pairId, status: importAcceptance.status === "pass" ? "pass" : "fail", evidence: importAcceptance.evidence, sha256: importAcceptance.sha256, platform }
      : { pairId: "import-decode-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "local-analysis": localAnalysis?.evidence
      ? { pairId: localAnalysis.pairId, status: localAnalysis.status === "pass" ? "pass" : "fail", evidence: localAnalysis.evidence, sha256: localAnalysis.sha256, platform }
      : { pairId: "local-analysis-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "local-separation": report.localSeparationAcceptance?.evidence
      ? { pairId: report.localSeparationAcceptance.pairId, status: report.localSeparationAcceptance.status, evidence: report.localSeparationAcceptance.evidence, sha256: report.localSeparationAcceptance.sha256, platform }
      : { pairId: "local-separation-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "live-swap-restore": browser
      ? { pairId: browser.pairId, status: browser.status === "pass" ? "pass" : "fail", evidence: browser.evidence, sha256: browser.sha256, platform }
      : { pairId: "live-swap-restore-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "studio-render": route
      ? { pairId: route.pairId, status: route.status === "pass" ? "pass" : "fail", evidence: route.evidence, sha256: route.sha256, platform }
      : { pairId: "studio-render-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    export: route
      ? { pairId: route.pairId, status: route.status === "pass" ? "pass" : "fail", evidence: route.evidence, sha256: route.sha256, platform }
      : { pairId: "export-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "browser-playback": browser
      ? { pairId: browser.pairId, status: browser.status === "pass" ? "pass" : "fail", evidence: browser.evidence, sha256: browser.sha256, platform }
      : { pairId: "browser-playback-not-run", status: "unavailable", evidence: "unsupported-workflows.json", sha256: unavailable, platform },
    "output-safety": coverageEvidence(good, artifactFor(good, "rendered-mashup")!),
    "performance-budget": coverageEvidence(good, artifactFor(good, "paired-construction-truth")!),
  };
  const goodTruth = artifactFor(good, "paired-construction-truth")!;
  const metrics = good.dimensions as Record<string, Record<string, unknown>>;
  const dimensions: Record<string, unknown> = Object.fromEntries([
    "tempo-and-local-phase",
    "phrase-and-bar-entry",
    "chord-progression",
    "melody-to-active-harmony",
    "unexplained-pitched-content",
    "role-aware-arrangement",
    "section-transition-continuity",
    "energy-and-masking",
    "source-fidelity",
    "output-safety",
    "performance",
  ].map((id) => {
    const metric = metrics[id];
    if (!metric) throw new Error(`Generated candidate is missing measured dimension ${id}.`);
    return [id, {
      pairId: candidatePair.id,
      status: metric.status,
      operator: metric.operator,
      reference: `${good.id}/paired-construction-truth.json`,
      evidenceSha256: goodTruth.sha256,
      measured: metric.measured,
      threshold: metric.threshold,
      confidence: metric.confidence,
      failureLocation: metric.failureLocation,
    }];
  }));
  const roleSwapGates = good.roleSwapGates as Array<Record<string, any>>;
  for (const role of ["vocals", "drums", "bass", "other"] as const) {
    const artifact = artifactFor(good, `donor-${role}-swap`)!;
    const gate = role === "vocals"
      ? metrics["unexplained-pitched-content"]
      : roleSwapGates.find((item) => item.role === role);
    if (!gate) throw new Error(`Generated candidate is missing a full-passage ${role} swap pitch gate.`);
    const measured = role === "vocals"
      ? gate.measured
      : Array.isArray(gate.suspiciousSegments) ? gate.suspiciousSegments.length : null;
    const threshold = role === "vocals" ? gate.threshold : 0;
    dimensions[`role-swap-pitched-content-${role}`] = {
      pairId: candidatePair.id,
      status: gate.status,
      operator: "eq",
      reference: `${good.id}/rendered-${role}-swap.wav`,
      evidenceSha256: artifact.sha256,
      measured,
      threshold,
      confidence: gate.confidence,
      failureLocation: gate.status === "pass" ? null : `${good.id}/${role}-swap-pitched-content`,
    };
  }
  dimensions.playback = {
    pairId: candidatePair.id,
    status: browser?.status === "pass" ? "pass" : "unavailable",
    operator: "observed",
    reference: browser?.status === "pass" ? browser.evidence : "unsupported-workflows.json",
    evidenceSha256: browser?.status === "pass" ? browser.sha256 : unavailable,
    measured: browser?.status === "pass" ? "four-role browser playback and swap/restore passed" : null,
    threshold: "browser playback and audible swap/restore across all four roles",
    confidence: browser?.status === "pass" ? 1 : 0,
    failureLocation: browser?.status === "pass" ? null : "browser-playback-not-run-or-failed",
  };
  const evidence = {
    schemaVersion: 2,
    candidateRevision: report.candidateRevision,
    generatedAt: new Date().toISOString(),
    candidatePair,
    scenarios: [...goodRoleEvidence, ...badRoleEvidence, ...(realisticScenario ? [realisticScenario] : [])],
    coverage,
    dimensions,
    unsupportedCases: unsupported,
  };
  writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
}

function runRouteAcceptance(runDirectory: string, tsxCli: string): {
  result: Record<string, unknown> | null;
} {
  const routeDirectory = resolve(runDirectory, "production-route");
  verifyNoSymlinkPath(routeDirectory);
  mkdirSync(routeDirectory, { recursive: true });
  const routeEvidencePath = resolve(routeDirectory, "acceptance-evidence.json");
  const routeTest = resolve(scriptsDirectory, "waveyard-mashup-route-acceptance.test.ts");
  const run = spawnSync(process.execPath, [tsxCli, "--test", routeTest], {
    cwd: repoRoot,
    env: { ...process.env, WAVEYARD_ACCEPTANCE_ARTIFACT_DIR: routeDirectory },
    stdio: "inherit",
  });
  if (run.error) throw run.error;
  if (run.status !== 0 || !existsSync(routeEvidencePath)) {
    const failurePath = resolve(routeDirectory, "workflow-evidence.json");
    const failed = {
      schemaVersion: 1,
      pairId: "isolated-production-route-synthetic-pair",
      status: "fail",
      exitCode: run.status,
      reason: run.status === 0 ? "Route test passed but did not emit its required artifact report." : "Isolated production route acceptance did not pass.",
      platform: `${process.platform}-${process.arch}-node${process.versions.node}`,
    };
    const bytes = Buffer.from(`${JSON.stringify(failed, null, 2)}\n`);
    writeFileSync(failurePath, bytes);
    return { result: { ...failed, evidence: relative(runDirectory, failurePath).split(sep).join("/"), sha256: createHash("sha256").update(bytes).digest("hex") } };
  }

  const routeReport = JSON.parse(readFileSync(routeEvidencePath, "utf8")) as {
    render?: { pitchedArtifacts?: { status?: string; confidence?: number | null; suspiciousSegments?: unknown[] } };
    export?: { checksumSha256?: string; pitchedArtifacts?: { status?: string; confidence?: number | null; suspiciousSegments?: unknown[] } };
  };
  const renderPath = resolve(routeDirectory, "acceptance-render.wav");
  const exportPath = resolve(routeDirectory, "acceptance-export.wav");
  if (!existsSync(renderPath) || !existsSync(exportPath)) {
    throw new Error("Production route acceptance passed without preserving both exact render and export WAV artifacts.");
  }
  const artifactDigest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const renderSha256 = artifactDigest(renderPath);
  const exportSha256 = artifactDigest(exportPath);
  const pitchScansPass = [routeReport.render?.pitchedArtifacts, routeReport.export?.pitchedArtifacts]
    .every((scan) => scan?.status === "pass" && typeof scan.confidence === "number" && scan.confidence >= 0.8
      && Array.isArray(scan.suspiciousSegments) && scan.suspiciousSegments.length === 0);
  const exportChecksumMatches = routeReport.export?.checksumSha256 === exportSha256;
  const wrapperPath = resolve(routeDirectory, "workflow-evidence.json");
  const wrapper = {
    schemaVersion: 1,
    pairId: "isolated-production-route-synthetic-pair",
    status: pitchScansPass && exportChecksumMatches ? "pass" : "fail",
    testCommand: "waveyard-mashup-route-acceptance.test.ts",
    platform: `${process.platform}-${process.arch}-node${process.versions.node}`,
    acceptanceReport: "acceptance-evidence.json",
    acceptanceReportSha256: artifactDigest(routeEvidencePath),
    render: { path: "acceptance-render.wav", sha256: renderSha256, pitchedArtifacts: routeReport.render?.pitchedArtifacts ?? null },
    export: { path: "acceptance-export.wav", sha256: exportSha256, checksumMatchesPersistedAsset: exportChecksumMatches, pitchedArtifacts: routeReport.export?.pitchedArtifacts ?? null },
  };
  const wrapperBytes = Buffer.from(`${JSON.stringify(wrapper, null, 2)}\n`);
  writeFileSync(wrapperPath, wrapperBytes);
  return {
    result: {
      ...wrapper,
      evidence: relative(runDirectory, wrapperPath).split(sep).join("/"),
      sha256: createHash("sha256").update(wrapperBytes).digest("hex"),
    },
  };
}

async function reserveLoopbackPort(): Promise<number> {
  const server = createTcpServer();
  await new Promise<void>((resolveServer, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolveServer());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve a local browser-fixture port.");
  const port = address.port;
  await new Promise<void>((resolveServer, reject) => server.close((error) => error ? reject(error) : resolveServer()));
  return port;
}

async function runBrowserSwapAcceptance(
  report: Record<string, any>,
  runDirectory: string,
): Promise<{ result: Record<string, unknown> | null; importDecode: Record<string, unknown> | null }> {
  const accepted = (report.scenarios as Array<Record<string, any>>)
    .filter((scenario) => scenario.expectedOutcome === "accept" && scenario.artifacts);
  const good = accepted.find((scenario) => String(scenario.id).includes("tempo-gap")) ?? accepted[0];
  if (!good) return { result: null, importDecode: null };
  const browserDirectory = resolve(runDirectory, "production-browser");
  verifyNoSymlinkPath(browserDirectory);
  mkdirSync(browserDirectory, { recursive: true });
  const artifactFor = (role: string) => good.artifacts.find((item: Record<string, any>) => item.role === role) as Record<string, any> | undefined;
  const truthArtifact = artifactFor("paired-construction-truth");
  if (!truthArtifact) throw new Error("The browser playback case is missing paired musical construction truth.");
  const pairTruth = JSON.parse(readFileSync(resolve(repoRoot, truthArtifact.path), "utf8")) as {
    recipient: Record<string, any>;
    donor: Record<string, any>;
  };
  const roleNames = ["vocals", "drums", "bass", "other"] as const;
  const trackFor = (side: "recipient" | "donor", id: string) => {
    const truth = pairTruth[side];
    const stems = Object.fromEntries(roleNames.map((role) => {
      const artifact = artifactFor(`${side}-${role}`);
      if (!artifact) throw new Error(`Browser playback case is missing the generated ${side} ${role} stem.`);
      return [role, { path: resolve(repoRoot, artifact.path) }];
    }));
    return {
      id,
      title: `${side} generated seed ${truth.seed}`,
      artist: "Waveyard seeded musical fixture",
      album: "",
      excerpt: { startSeconds: 0, durationSeconds: truth.durationMs / 1000 },
      stems,
      analysis: {
        bpm: truth.bpm,
        bpmConfidence: 1,
        musicalKey: truth.key,
        keyConfidence: 1,
        beatGridMs: truth.beatGridMs,
        beatConfidence: 1,
        downbeatGridMs: truth.downbeatGridMs,
        downbeatConfidence: 1,
        voicedPhraseStartsMs: truth.vocalPhrases.map((phrase: Record<string, number>) => ({ ...phrase, confidence: 1 })),
      },
    };
  };
  const manifestPath = resolve(browserDirectory, "mashup-manifest.json");
  const manifest = {
    evidenceDescription: "Generated cross-song known-good pair; exact construction truth; production SessionExperience browser playback, all four live stem swaps, and restore.",
    outputDirectory: "captures",
    captureSeconds: 3,
    tracks: [trackFor("recipient", "generated-recipient"), trackFor("donor", "generated-donor")],
    combinations: roleNames.map((stemType) => ({
      id: `generated-${stemType}-swap`,
      leadTrackId: "generated-recipient",
      donorTrackId: "generated-donor",
      stemType,
      startPositionSeconds: 0,
      restoreAtSeconds: 1.5,
      keyMatchMode: "off",
      expectedTempoStretchRatio: pairTruth.donor.bpm / pairTruth.recipient.bpm,
      ...(stemType === "vocals" ? {} : { expectedBeatOffsetSeconds: 0 }),
      ...(stemType === "vocals" ? { manualVocalEntrySnap: "voiced-phrase" } : {}),
    })),
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const platform = `${process.platform}-${process.arch}-node${process.versions.node}`;
  const wrapperPath = resolve(browserDirectory, "workflow-evidence.json");
  const port = await reserveLoopbackPort();
  const appBaseUrl = `http://127.0.0.1:${port}`;
  const appRoot = resolve(repoRoot, "artifacts/arenaforge");
  const viteCli = resolve(appRoot, "node_modules/vite/bin/vite.js");
  if (!existsSync(viteCli)) throw new Error("The local Vite CLI is not installed in artifacts/arenaforge.");
  const viteEnvironment = { ...process.env, PORT: String(port), BASE_PATH: "/", NODE_ENV: "production" };
  delete viteEnvironment.REPL_ID;
  const vite = spawn(process.execPath, [viteCli, "--config", "vite.config.ts", "--host", "127.0.0.1"], {
    cwd: appRoot,
    env: viteEnvironment,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let viteOutput = "";
  const appendViteOutput = (chunk: Buffer) => {
    viteOutput = `${viteOutput}${chunk.toString("utf8")}`.slice(-12_000);
  };
  vite.stdout.on("data", appendViteOutput);
  vite.stderr.on("data", appendViteOutput);
  let status: "pass" | "fail" = "fail";
  let failure: string | null = null;
  let captureReport: Record<string, any> | null = null;
  let importDecode: Record<string, unknown> | null = null;
  try {
    const deadline = Date.now() + 60_000;
    let appReady = false;
    while (Date.now() < deadline) {
      if (vite.exitCode !== null) throw new Error(`Disposable Vite server exited with ${vite.exitCode}: ${viteOutput.slice(-2_000)}`);
      try {
        const response = await fetch(`${appBaseUrl}/waveyard`);
        if (response.ok && (await response.text()).includes("/src/main.tsx")) {
          appReady = true;
          break;
        }
      } catch {
        // The local development server has not bound its disposable port yet.
      }
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 250));
    }
    if (!appReady) throw new Error(`Disposable Vite server did not become ready: ${viteOutput.slice(-2_000)}`);

    const browserRequire = createRequire(resolve(repoRoot, "artifacts/api-server/package.json"));
    const chromium = browserRequire("playwright-core").chromium as { executablePath(): string };
    const chromiumCandidates = [
      process.env.CHROMIUM_PATH?.trim(),
      chromium.executablePath(),
      ...(process.platform === "win32" ? [
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
      ] : []),
    ].filter((candidate): candidate is string => Boolean(candidate));
    const chromiumPath = chromiumCandidates.find((candidate) => existsSync(candidate));
    if (!chromiumPath) throw new Error("No installed Chromium, Chrome, or Edge executable is available for browser acceptance.");
    const importDirectory = resolve(browserDirectory, "production-import-decode");
    verifyNoSymlinkPath(importDirectory);
    mkdirSync(importDirectory, { recursive: true });
    const importEvidencePath = resolve(importDirectory, "workflow-evidence.json");
    const restoreTest = spawnSync(process.execPath, [createRequire(import.meta.url).resolve("tsx/cli"), "--test",
      resolve(scriptsDirectory, "waveyard-audio-restore.integration.test.ts")], {
      cwd: repoRoot,
      env: {
        ...process.env,
        WAVEYARD_APP_BASE_URL: appBaseUrl,
        WAVEYARD_AUDIO_RESTORE_EVIDENCE_PATH: importEvidencePath,
        CHROMIUM_PATH: chromiumPath,
      },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    if (restoreTest.error) throw restoreTest.error;
    if (restoreTest.status === 0 && existsSync(importEvidencePath)) {
      const importEvidence = JSON.parse(readFileSync(importEvidencePath, "utf8")) as Record<string, any>;
      const restoredTracks = importEvidence.restoredTracks as Array<Record<string, any>>;
      const validFormats = new Set(restoredTracks?.map((track) => track.format));
      if (importEvidence.status === "pass" && ["mp3", "flac", "m4a"].every((format) => validFormats.has(format))) {
        const evidenceBytes = readFileSync(importEvidencePath);
        importDecode = {
          ...importEvidence,
          evidence: relative(runDirectory, importEvidencePath).split(sep).join("/"),
          sha256: createHash("sha256").update(evidenceBytes).digest("hex"),
        };
      }
    }
    if (!importDecode) {
      const importFailure = {
        schemaVersion: 1,
        status: "fail",
        pairId: "isolated-generated-audio-import",
        platform,
        reason: restoreTest.status === 0
          ? "Restore integration completed without valid MP3, FLAC, and M4A decode/playback evidence."
          : `Restore integration exited with status ${String(restoreTest.status)}.`,
        outputTail: `${restoreTest.stdout ?? ""}${restoreTest.stderr ?? ""}`.slice(-6_000),
      };
      writeFileSync(importEvidencePath, `${JSON.stringify(importFailure, null, 2)}\n`);
      const evidenceBytes = readFileSync(importEvidencePath);
      importDecode = {
        ...importFailure,
        evidence: relative(runDirectory, importEvidencePath).split(sep).join("/"),
        sha256: createHash("sha256").update(evidenceBytes).digest("hex"),
      };
    }
    const browserScript = resolve(scriptsDirectory, "waveyard-live-stems.mjs");
    const browserRun = spawnSync(process.execPath, [browserScript, "--mashup-evaluation-only"], {
      cwd: repoRoot,
      env: {
        ...process.env,
        WAVEYARD_APP_BASE_URL: appBaseUrl,
        WAVEYARD_MASHUP_MANIFEST: manifestPath,
        CHROMIUM_PATH: chromiumPath,
      },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    const browserOutput = `${browserRun.stdout ?? ""}${browserRun.stderr ?? ""}`;
    if (browserRun.error) throw browserRun.error;
    const captureReportPath = resolve(browserDirectory, "captures/browser-live-swap-captures.json");
    if (browserRun.status !== 0 || !existsSync(captureReportPath)) {
      throw new Error(`Live browser stem-swap acceptance failed (exit ${browserRun.status}): ${browserOutput.slice(-4_000)}`);
    }
    captureReport = JSON.parse(readFileSync(captureReportPath, "utf8")) as Record<string, any>;
    const captures = captureReport.captures as Array<Record<string, any>>;
    const observedRoles = new Set(captures.map((capture) => capture.stemType));
    for (const role of roleNames) {
      if (!observedRoles.has(role)) throw new Error(`Browser evidence is missing a ${role} swap.`);
    }
    for (const capture of captures) {
      for (const version of ["baseline", "swapped"] as const) {
        const item = capture[version] as Record<string, any>;
        const artifactPath = resolve(browserDirectory, "captures", item.filename as string);
        const expected = createHash("sha256").update(readFileSync(artifactPath)).digest("hex");
        if (expected !== item.sha256 || item.bytes !== readFileSync(artifactPath).byteLength) {
          throw new Error(`Browser ${version} capture checksum mismatch: ${item.filename}`);
        }
      }
      const restored = capture.swapped?.liveSwap?.restoredPlayback as Array<{ paused: boolean }> | undefined;
      if (!restored?.length || restored.some((channel) => channel.paused)) {
        throw new Error(`Browser did not retain playback after restoring ${capture.stemType}.`);
      }
    }
    status = "pass";
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  } finally {
    vite.kill();
    await new Promise<void>((resolveExit) => {
      if (vite.exitCode !== null || vite.signalCode !== null) return resolveExit();
      vite.once("exit", () => resolveExit());
      setTimeout(resolveExit, 5_000).unref();
    });
  }
  const captureReportPath = resolve(browserDirectory, "captures/browser-live-swap-captures.json");
  const wrapper = {
    schemaVersion: 1,
    pairId: good.pairId as string,
    status,
    platform,
    browserEngine: captureReport?.browserEngine ?? "chromium",
    browserVersion: captureReport?.browserVersion ?? null,
    appBaseUrl,
    captureReport: existsSync(captureReportPath) ? relative(runDirectory, captureReportPath).split(sep).join("/") : null,
    captureReportSha256: existsSync(captureReportPath)
      ? createHash("sha256").update(readFileSync(captureReportPath)).digest("hex")
      : null,
    rolesVerified: captureReport?.captures?.map((capture: Record<string, any>) => capture.stemType) ?? [],
    capturedSwapCount: captureReport?.captures?.length ?? 0,
    failure,
    viteLogTail: status === "pass" ? null : viteOutput.slice(-3_000),
  };
  const wrapperBytes = Buffer.from(`${JSON.stringify(wrapper, null, 2)}\n`);
  writeFileSync(wrapperPath, wrapperBytes);
  return {
    result: {
      ...wrapper,
      evidence: relative(runDirectory, wrapperPath).split(sep).join("/"),
      sha256: createHash("sha256").update(wrapperBytes).digest("hex"),
    },
    importDecode,
  };
}

async function runLocalSeparationAcceptance(
  runDirectory: string,
  tsxCli: string,
  enabled: boolean,
): Promise<{ result: Record<string, any> }> {
  const directory = resolve(runDirectory, "production-local-separation");
  verifyNoSymlinkPath(directory);
  mkdirSync(directory, { recursive: true });
  const cacheDirectory = resolve(generatedRoot, "waveyard-quality-lab", "model-cache");
  verifyNoSymlinkPath(cacheDirectory);
  mkdirSync(cacheDirectory, { recursive: true });
  const evidencePath = resolve(directory, "workflow-evidence.json");
  const qualityReportPath = resolve(directory, "separation-quality.json");
  const { MDX_MODELS } = await import("../lib/arena/src/lib/waveyard/separation/mdx.ts");
  const { getModelFileStatus, seedModelFile } = await import("../lib/arena/src/lib/waveyard/separation/seed.ts");
  const totalModelBytes = MDX_MODELS.reduce((sum, model) => sum + model.sizeBytes, 0);
  let status: "pass" | "fail" | "unavailable" = enabled ? "fail" : "unavailable";
  let reason: string | null = enabled
    ? null
    : "Heavy model inference tier is opt-in: pass --with-local-separation to fetch checksum-pinned public weights and run the production worker.";
  const modelEvidence: Array<{ id: string; sha256: string; sizeBytes: number; state: string }> = [];
  let testOutput = "";
  if (totalModelBytes > 160 * 1024 * 1024) {
    reason = `Pinned model cache exceeds the 160 MiB disk budget (${totalModelBytes} bytes).`;
  } else if (enabled) {
    try {
      for (const spec of MDX_MODELS) {
        let modelStatus = await getModelFileStatus(spec, cacheDirectory);
        if (modelStatus.provisioning.state !== "ready") {
          // A transient transport failure must not discard the entire
          // evidence tier. The production seeder checks the same pinned hash
          // and resumes safely; retry only network errors, never bad bytes.
          const seed = () => seedModelFile(spec, {
            dir: cacheDirectory,
            permissionReviewed: true,
            signal: AbortSignal.timeout(120_000),
          });
          try {
            await seed();
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (!/could not be downloaded|HTTP (?:429|5\d\d)|fetch failed|network/.test(message)
              || /digest|checksum|oversized|not the registered|encoded|changed representation/i.test(message)) throw error;
            console.warn(`Transient model download for ${spec.id}; retrying exact pinned identity once.`);
            await new Promise(resolve => setTimeout(resolve, 2000));
            await seed();
          }
          modelStatus = await getModelFileStatus(spec, cacheDirectory);
        }
        modelEvidence.push({ id: spec.id, sha256: modelStatus.acquisition?.sha256 ?? "", sizeBytes: modelStatus.sizeBytes ?? 0, state: modelStatus.provisioning.state });
        if (!modelStatus.verified || modelStatus.acquisition?.sha256 !== spec.sha256) {
          throw new Error(`Pinned model ${spec.id} did not reach checksum-verified ready state.`);
        }
      }
      const testPath = resolve(repoRoot, "lib/arena/src/lib/waveyard/worker-local/separation-real-ort.test.ts");
      const execution = spawnSync(process.execPath, [tsxCli, "--test", "--test-name-pattern=the pinned four-model recipe completes through the production worker on retry", testPath], {
        cwd: repoRoot,
        env: {
          ...process.env,
          DATABASE_URL: "postgresql://quality-lab:quality-lab@127.0.0.1:1/quality-lab-unused",
          WAVEYARD_MODELS_DIR: cacheDirectory,
          WAVEYARD_STORAGE_DIR: resolve(directory, "storage"),
          WAVEYARD_SEPARATION_QUALITY_REPORT_PATH: qualityReportPath,
          WAVEYARD_ORT_EXECUTION_MODE: "sequential",
          WAVEYARD_ORT_INTRA_OP_THREADS: "2",
          WAVEYARD_ORT_DEVICE: "cpu",
        },
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
        timeout: 12 * 60 * 1000,
        windowsHide: true,
      });
      if (execution.error) throw execution.error;
      testOutput = `${execution.stdout ?? ""}${execution.stderr ?? ""}`;
      const summary = readNodeTestSummary(testOutput);
      if (execution.status === 0 && summary && summary.passed >= 1 && summary.failed === 0
        && summary.cancelled === 0 && summary.todo === 0
        && nodeNamedTestPassed(testOutput,"the pinned four-model recipe completes through the production worker on retry")
        && existsSync(qualityReportPath)) {
        const qualityReport: unknown = JSON.parse(readFileSync(qualityReportPath, "utf8"));
        const qualityFailure = separationQualityFailure(qualityReport);
        if (qualityFailure === null) status = "pass";
        else reason = qualityFailure;
      } else {
        throw new Error(`Pinned four-model production worker or exact-truth report did not pass (exit ${String(execution.status)}).`);
      }
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
  }
  const evidenceBytes = Buffer.from(`${JSON.stringify({
    schemaVersion: 1,
    pairId: "isolated-generated-four-stem-separation",
    status,
    platform: `${process.platform}-${process.arch}-node${process.versions.node}`,
    cacheDirectory: relative(repoRoot, cacheDirectory).split(sep).join("/"),
    cacheDiskBudgetBytes: 160 * 1024 * 1024,
    modelBytes: totalModelBytes,
    source: "generated eight-second four-stem probe; no library or user media",
    modelLicenseEvidence: {
      kuielab: "MIT source and pretrained models: https://github.com/kuielab/mdx-net-submission",
      kimVocal2: "Author use permission including commercial use: https://github.com/KimberleyJensen/kmdx-net_music-source-separation/issues/3",
    },
    models: modelEvidence,
    qualityReport: existsSync(qualityReportPath) ? {
      path: relative(runDirectory, qualityReportPath).split(sep).join("/"),
      sha256: createHash("sha256").update(readFileSync(qualityReportPath)).digest("hex"),
    } : null,
    reason,
    productionTestOutput: testOutput,
  }, null, 2)}\n`);
  writeFileSync(evidencePath, evidenceBytes);
  return {
    result: {
      schemaVersion: 1,
      pairId: "isolated-generated-four-stem-separation",
      status,
      evidence: relative(runDirectory, evidencePath).split(sep).join("/"),
      sha256: createHash("sha256").update(evidenceBytes).digest("hex"),
      platform: `${process.platform}-${process.arch}-node${process.versions.node}`,
      models: modelEvidence,
      reason,
    },
  };
}

function runLocalAnalysisAcceptance(runDirectory: string, tsxCli: string): { result: Record<string, unknown> } {
  const directory = resolve(runDirectory, "production-local-analysis");
  verifyNoSymlinkPath(directory);
  mkdirSync(directory, { recursive: true });
  const testFile = resolve(repoRoot, "lib/arena/src/lib/waveyard/worker-local/stem-analysis.test.ts");
  const execution = spawnSync(process.execPath, [tsxCli, "--test", testFile], {
    cwd: repoRoot,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 12 * 1024 * 1024,
  });
  if (execution.error) throw execution.error;
  const output = `${execution.stdout ?? ""}${execution.stderr ?? ""}`;
  const summary = readNodeTestSummary(output);
  const { tests, passed, failed } = summary ?? { tests: 0, passed: 0, failed: 1 };
  const status = nodeTestRunAccepted(summary, execution.status, 3) ? "pass" : "fail";
  const evidencePath = resolve(directory, "workflow-evidence.json");
  const evidenceBytes = Buffer.from(`${JSON.stringify({
    schemaVersion: 1,
    pairId: "isolated-generated-local-analysis",
    status,
    platform: `${process.platform}-${process.arch}-node${process.versions.node}`,
    isolatedDatabase: "in-memory PGlite",
    isolatedStorage: "temporary LocalStorageProvider root, removed by the test",
    testedProductionWorker: "worker-local/stem-analysis.ts",
    testCommand: "tsx --test lib/arena/src/lib/waveyard/worker-local/stem-analysis.test.ts",
    tests,
    passed,
    failed,
    summary,
    output,
  }, null, 2)}\n`);
  writeFileSync(evidencePath, evidenceBytes);
  return {
    result: {
      schemaVersion: 1,
      pairId: "isolated-generated-local-analysis",
      status,
      evidence: relative(runDirectory, evidencePath).split(sep).join("/"),
      sha256: createHash("sha256").update(evidenceBytes).digest("hex"),
      platform: `${process.platform}-${process.arch}-node${process.versions.node}`,
      tests,
      passed,
      failed,
    },
  };
}

async function runPinnedCorpus(runDirectory: string, tsxCli: string): Promise<{
  result: Record<string, unknown> | null;
}> {
  const corpusFailure = (stage:string, reason:string, output?:string) => {
    const diagnostic={stage,reason,...(output?{output:output.slice(-5000)}:{})};
    writeFileSync(resolve(runDirectory,"pinned-real-corpus-failure.json"),JSON.stringify(diagnostic,null,2)+"\n");
    console.error("PINNED_REAL_CORPUS_UNAVAILABLE",JSON.stringify(diagnostic));
    return {result:null};
  };
  const corpusFetch = spawnSync(process.execPath, [tsxCli, resolve(scriptsDirectory, "waveyard-real-audio-corpus.ts")], {
    cwd: repoRoot,
    env: process.env,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (corpusFetch.status !== 0) return corpusFailure("verify-corpus",`exit=${corpusFetch.status}, signal=${corpusFetch.signal ?? "none"}`,`${corpusFetch.stdout ?? ""}${corpusFetch.stderr ?? ""}`);

  const resolvedFfmpeg = await resolveToolPath("ffmpeg");
  if (!resolvedFfmpeg) return corpusFailure("decode","No verified FFmpeg executable resolved.");
  const ffmpeg = process.env.ARENA_FFMPEG_PATH?.trim() || resolvedFfmpeg.path;
  const acceptancePath = resolve(runDirectory, "real-audio-acceptance.json");
  const acceptance = spawnSync(process.execPath, [tsxCli, resolve(scriptsDirectory, "waveyard-real-audio-acceptance.ts"), "--out", acceptancePath], {
    cwd: repoRoot,
    env: { ...process.env, ARENA_FFMPEG_PATH: ffmpeg },
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (acceptance.status !== 0 || !existsSync(acceptancePath)) return corpusFailure("analysis",`exit=${acceptance.status}, signal=${acceptance.signal ?? "none"}, report=${existsSync(acceptancePath)}`,`${acceptance.stdout ?? ""}${acceptance.stderr ?? ""}`);

  const report = JSON.parse(readFileSync(acceptancePath, "utf8")) as {
    qualityAssessment?: { status?: string; reason?: string };
    analysis?: Array<{ file: string; title: string; creator: string; itemUrl: string; sourceSha256: string; durationSeconds: number }>;
    corpus?: { repository?: string; revision?: string; license?: string; licenseUrl?: string };
  };
  if (report.qualityAssessment?.status !== "abstain" || !report.analysis || report.analysis.length < 2) return corpusFailure("report","Report lacked required honest abstention or at least two measured tracks.");

  const manifestPath = resolve(scriptsDirectory, "fixtures/waveyard-real-audio/corpus.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { tracks: Array<{ file: string; sha256: string }> };
  const trackByFile = new Map(manifest.tracks.map((track) => [track.file, track]));
  const eligible = report.analysis.filter((track) => track.durationSeconds >= 8 && trackByFile.get(track.file)?.sha256 === track.sourceSha256);
  if (eligible.length < 2) return corpusFailure("identity","Fewer than two measured tracks matched the pinned source identity and minimum duration.");
  const [recipient, donor] = eligible.slice(0, 2);
  const scenarioDirectory = resolve(runDirectory, "realistic-pair");
  verifyNoSymlinkPath(scenarioDirectory);
  mkdirSync(scenarioDirectory, { recursive: true });
  const corpusDirectory = resolve(repoRoot, "generated-artifacts", "waveyard-real-audio");
  const recipientFile = "recipient-source.mp3";
  const donorFile = "donor-source.mp3";
  copyFileSync(resolve(corpusDirectory, recipient.file), resolve(scenarioDirectory, recipientFile));
  copyFileSync(resolve(corpusDirectory, donor.file), resolve(scenarioDirectory, donorFile));
  const scenario = {
    id: "pinned-realistic-abstention",
    pairId: `pinned-${recipient.sourceSha256.slice(0, 12)}-${donor.sourceSha256.slice(0, 12)}`,
    kind: "realistic",
    status: "pass",
    expectedOutcome: "abstain",
    observedOutcome: report.qualityAssessment.status,
    stemRole: null,
    passage: { startMs: 0, durationMs: Math.floor(Math.min(recipient.durationSeconds, donor.durationSeconds) * 1000) },
    corpus: report.corpus,
    reference: report.qualityAssessment.reason,
    recipient: { id: recipient.file, title: recipient.title, creator: recipient.creator, rightsPage: recipient.itemUrl, sha256: recipient.sourceSha256, artifact: recipientFile },
    donor: { id: donor.file, title: donor.title, creator: donor.creator, rightsPage: donor.itemUrl, sha256: donor.sourceSha256, artifact: donorFile },
  };
  const scenarioBytes = Buffer.from(`${JSON.stringify(scenario, null, 2)}\n`);
  writeFileSync(resolve(scenarioDirectory, "scenario.json"), scenarioBytes);
  const digest = (file: string) => createHash("sha256").update(readFileSync(resolve(scenarioDirectory, file))).digest("hex");
  return {
    result: {
      ...scenario,
      evidence: relative(runDirectory, resolve(scenarioDirectory, "scenario.json")).split(sep).join("/"),
      evidenceSha256: createHash("sha256").update(scenarioBytes).digest("hex"),
      artifacts: [
        { path: `realistic-pair/${recipientFile}`, sha256: digest(recipientFile) },
        { path: `realistic-pair/${donorFile}`, sha256: digest(donorFile) },
      ],
    },
  };
}

await main();
