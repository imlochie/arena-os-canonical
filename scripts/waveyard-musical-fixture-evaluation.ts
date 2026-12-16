/**
 * Runs the existing offline harmonic candidate and mashup harmony scorer on
 * exact-truth synthetic fixtures. This is a calibration report only; readiness
 * remains blocked until production import/separation/swap/Studio/export paths
 * and their applicable gates have been exercised.
 *
 *   pnpm --filter @workspace/scripts exec tsx ./waveyard-musical-fixture-evaluation.ts \
 *     --out generated-artifacts/waveyard-quality-lab/evaluation.json --seed=659
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { dirname, relative, resolve, sep } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { scoreVocalChordToneFit } from "../lib/arena/src/lib/waveyard/studio/mashup.ts";
import type { HarmonyEvent } from "../lib/arena/src/lib/waveyard/types/harmony-analysis.ts";
import { analyzeHarmonicCandidate } from "../lib/arena/src/lib/waveyard/worker-local/harmonic-candidate.ts";
import { scoreSong } from "./waveyard-harmonic-ground-truth-evaluation.mjs";
import {
  MUSICAL_FIXTURE_DEFECTS,
  generateWaveyardMusicalFixture,
  serializableFixtureTruth,
  type FixtureDimension,
  type WaveyardMusicalFixture,
} from "./waveyard-musical-fixtures.ts";
import {
  REQUIRED_PRODUCTION_PATHS,
  evaluateReviewReadiness,
  type GateEvidence,
  type QualityScenarioEvidence,
} from "./waveyard-review-readiness.ts";

function monoBed(fixture: WaveyardMusicalFixture): Float32Array {
  const mono = new Float32Array(fixture.stems.bass.length / 2);
  for (let frame = 0; frame < mono.length; frame += 1) {
    const sample = frame * 2;
    mono[frame] = (
      fixture.stems.bass[sample]!
      + fixture.stems.bass[sample + 1]!
      + fixture.stems.other[sample]!
      + fixture.stems.other[sample + 1]!
    ) / 4;
  }
  return mono;
}

function bedChords(fixture: WaveyardMusicalFixture): HarmonyEvent[] {
  return fixture.chords.map((chord) => ({
    startMs: chord.startMs,
    endMs: chord.endMs,
    root: chord.root,
    quality: chord.quality,
    // This is exact synthetic construction truth, not an analyzer confidence.
    confidence: 0.9,
  }));
}

function vocalHarmony(fixture: WaveyardMusicalFixture) {
  const frames = fixture.renderedEvents
    .filter((event) => event.role === "vocals" && event.midi !== undefined)
    .flatMap((event) => {
      const result: Array<{
        timestampMs: number;
        frequencyHz: number;
        midiFloat: number;
        nearestMidiNote: number;
        confidence: number;
        voiced: boolean;
      }> = [];
      for (let timestampMs = event.startMs; timestampMs < event.startMs + event.durationMs; timestampMs += 100) {
        const midi = event.midi!;
        result.push({
          timestampMs,
          frequencyHz: 440 * 2 ** ((midi - 69) / 12),
          midiFloat: midi,
          nearestMidiNote: midi,
          confidence: 0.95,
          voiced: true,
        });
      }
      return result;
    })
    .sort((left, right) => left.timestampMs - right.timestampMs);
  const fit = scoreVocalChordToneFit({
    vocalFrames: frames,
    bedChords: bedChords(fixture),
    donorStartMs: 0,
    donorEndMs: fixture.durationMs,
    bedStartMs: 0,
    bedEndMs: fixture.durationMs,
    stretchRatio: 1,
    pitchShiftSemitones: 0,
  });
  const expected = fixture.defect === "dissonant-vocal" ? "clash" : "fit";
  const threshold = expected === "fit" ? 0.9 : 0.1;
  const passesExpected = fit !== null && (expected === "fit"
    ? fit.similarity >= threshold
    : fit.similarity <= threshold);
  return {
    status: fit === null ? "unavailable" : passesExpected ? "expected-result" : "unexpected-result",
    expected,
    similarity: fit?.similarity ?? null,
    coverage: fit?.coverage ?? null,
    confidence: fit?.confidence ?? null,
    matchedFrames: fit?.matchedFrames ?? 0,
    threshold,
    evidence: "Existing Waveyard mashup chord-tone scorer applied to generated whole-passage note truth.",
  };
}

function asGateEvidence(
  result: FixtureDimension,
  evidenceRef: string,
): GateEvidence {
  return { ...result, evidenceRef };
}

function unavailableEvidence(evidenceRef: string): GateEvidence {
  return { status: "unavailable", confidence: null, value: null, threshold: null, evidenceRef };
}

function scenarioForReadiness(
  fixture: WaveyardMusicalFixture,
  result: ReturnType<typeof evaluateMusicalFixture>,
): QualityScenarioEvidence {
  const expectedFailures: Partial<Record<WaveyardMusicalFixture["defect"], QualityScenarioEvidence["expectedFailures"]>> = {
    "late-drums": ["beatPhraseEntry"],
    "dissonant-vocal": ["melodyHarmonyFit"],
    "misassigned-vocal": ["rolePlacement"],
    "masked-vocal": ["energyMasking"],
    "broken-section": ["sectionTransition"],
  };
  const fixtureId = `waveyard-seed-${fixture.seed}-${fixture.defect}`;
  const construction = fixture.constructionChecks.dimensions;
  const harmony = result.offlineHarmonicCandidate.accuracyGate;
  const vocal = result.existingMashupHarmonyScorer;
  const melodyHarmonyStatus: GateEvidence["status"] = vocal.status === "expected-result" ? "pass"
    : vocal.status === "unavailable" ? "unavailable"
      : "fail";
  const dimensions: QualityScenarioEvidence["dimensions"] = {
    tempoAgreement: unavailableEvidence(`${fixtureId}#tempoAgreement`),
    beatPhraseEntry: asGateEvidence(construction.timing, `${fixtureId}#beatPhraseEntry`),
    localPhaseDrift: unavailableEvidence(`${fixtureId}#localPhaseDrift`),
    harmonyRecognition: {
      status: harmony.status as GateEvidence["status"],
      confidence: null,
      value: harmony.value,
      threshold: harmony.threshold,
      evidenceRef: `${fixtureId}#offlineHarmonicCandidate`,
    },
    melodyHarmonyFit: {
      status: melodyHarmonyStatus,
      confidence: vocal.confidence,
      value: vocal.similarity,
      threshold: vocal.threshold,
      evidenceRef: `${fixtureId}#existingMashupHarmonyScorer`,
    },
    vocalPhraseIntegrity: asGateEvidence(construction.vocalPhrase, `${fixtureId}#vocalPhraseIntegrity`),
    rolePlacement: asGateEvidence(construction.roleAssignment, `${fixtureId}#rolePlacement`),
    sectionTransition: asGateEvidence(construction.sectionTransitions, `${fixtureId}#sectionTransition`),
    energyMasking: asGateEvidence(construction.vocalMasking, `${fixtureId}#energyMasking`),
    sourceFidelity: unavailableEvidence(`${fixtureId}#sourceFidelity`),
    outputSafety: unavailableEvidence(`${fixtureId}#outputSafety`),
    playback: unavailableEvidence(`${fixtureId}#playback`),
    performance: unavailableEvidence(`${fixtureId}#performance`),
  };
  return {
    id: fixtureId,
    kind: fixture.defect === "none" ? "known-good" : "known-bad",
    expectedFailures: expectedFailures[fixture.defect] ?? [],
    source: {
      kind: "synthetic-exact-truth",
      evidenceRef: `${fixtureId}#constructionTruth`,
      rightsVerified: true,
    },
    dimensions,
  };
}

function workspaceRevision(projectRoot: string): { revision: string; committed: boolean } {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: projectRoot, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: projectRoot, encoding: "utf8" }).trim().length > 0;
    return { revision: dirty ? `${head}+working-tree` : head, committed: !dirty };
  } catch {
    return { revision: "", committed: false };
  }
}

export function evaluateMusicalFixture(fixture: WaveyardMusicalFixture) {
  const candidate = analyzeHarmonicCandidate(monoBed(fixture));
  const reference = {
    intervals: fixture.chords.map((chord) => ({
      startMs: chord.startMs,
      endMs: chord.endMs,
      root: chord.root,
      quality: chord.quality,
      certainty: "confident",
    })),
  };
  const candidateMetrics = scoreSong(reference, { events: candidate.events }, fixture.durationMs);
  const expectedHarmony = vocalHarmony(fixture);
  const candidateMacroF1 = candidateMetrics.chord?.macroF1 ?? null;
  const candidateGate = {
    status: candidateMacroF1 === null ? "unavailable" : candidateMacroF1 >= 0.8 ? "pass" : "fail",
    value: candidateMacroF1,
    threshold: 0.8,
    evidence: "Whole-song macro-F1 against exact synthetic chord intervals; this does not represent real-song accuracy.",
  };
  return {
    schemaVersion: 1,
    fixtureId: `waveyard-seed-${fixture.seed}-${fixture.defect}`,
    seed: fixture.seed,
    defect: fixture.defect,
    source: {
      kind: "synthetic-exact-truth",
      key: fixture.key,
      bpm: fixture.bpm,
      durationMs: fixture.durationMs,
    },
    constructionTruth: serializableFixtureTruth(fixture),
    constructionChecks: fixture.constructionChecks,
    existingMashupHarmonyScorer: expectedHarmony,
    offlineHarmonicCandidate: {
      engine: candidate.engine,
      version: candidate.version,
      metrics: candidateMetrics,
      accuracyGate: candidateGate,
      diagnostics: candidate.diagnostics,
      hypotheses: candidate.hypotheses,
      promotionEligible: false,
      limitation: "Experimental offline candidate; these synthetic metrics do not establish production accuracy.",
    },
  };
}

async function main() {
  const outputFlag = process.argv.indexOf("--out");
  const output = outputFlag >= 0 ? process.argv[outputFlag + 1] : undefined;
  assert.ok(output, "Pass --out generated-artifacts/<path>.json");
  const seedArg = process.argv.find((arg) => arg.startsWith("--seed="));
  const seed = seedArg ? Number(seedArg.slice("--seed=".length)) : 659;
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const generatedRoot = resolve(projectRoot, "generated-artifacts");
  const outPath = resolve(projectRoot, output!);
  const relativeOutput = relative(generatedRoot, outPath);
  if (!relativeOutput || relativeOutput === ".." || relativeOutput.startsWith(`..${sep}`)) {
    throw new Error("Evaluation reports must be written under generated-artifacts/.");
  }

  const cases: Array<ReturnType<typeof evaluateMusicalFixture>> = [];
  const fixtureInputs: WaveyardMusicalFixture[] = [];
  for (const defect of MUSICAL_FIXTURE_DEFECTS) {
    const fixture = generateWaveyardMusicalFixture(seed, defect);
    fixtureInputs.push(fixture);
    cases.push(evaluateMusicalFixture(fixture));
  }
  const workspace = workspaceRevision(projectRoot);
  const readinessInput = {
    candidateRevision: workspace.revision,
    evidenceRevision: workspace.revision,
    generatedAt: new Date().toISOString(),
    committed: workspace.committed,
    isolatedEnvironment: {
      database: false,
      storage: false,
      worker: false,
      browser: false,
      userLibraryUntouched: false,
    },
    productionPaths: Object.fromEntries(REQUIRED_PRODUCTION_PATHS.map((path) => [path, "not-run" as const])),
    scenarios: fixtureInputs.map((fixture, index) => scenarioForReadiness(fixture, cases[index]!)),
  };
  const reviewReadiness = evaluateReviewReadiness(readinessInput);
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    evaluation: "waveyard-synthetic-musical-fixture-calibration",
    suite: {
      seed,
      fixtures: cases.map((fixture) => fixture.fixtureId),
      constructionTruth: "Exact deterministic truth from the fixture generator.",
      productionAcceptance: false,
    },
    candidateRevision: workspace.revision,
    reviewEvidence: readinessInput,
    cases,
    reviewReadiness,
  };
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    output: relative(projectRoot, outPath),
    cases: cases.map((fixture) => ({
      id: fixture.fixtureId,
      construction: fixture.constructionChecks.status,
      mashupHarmony: fixture.existingMashupHarmonyScorer.status,
      candidateMacroF1: fixture.offlineHarmonicCandidate.accuracyGate.value,
    })),
    reviewReadiness: {
      status: reviewReadiness.status,
      blockerCount: reviewReadiness.blockers.length,
    },
  }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
