import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";

import { truePeakDb } from "../lib/arena/src/lib/waveyard/mixer/meters.ts";
import { measureUnexplainedPitchedContent } from "../lib/arena/src/lib/waveyard/mixer/pitched-artifacts.ts";
import { encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { donorClipTempoMap } from "../lib/arena/src/lib/waveyard/studio/local-tempo-map.ts";
import { planMashup, renderMashupWithBus, type MashupPlan, type MashupSourceProfile } from "../lib/arena/src/lib/waveyard/studio/mashup.ts";
import { generateWaveyardMusicalFixture, serializableFixtureTruth, type WaveyardMusicalFixture } from "./waveyard-musical-fixtures.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const qualityLabCases: Array<Record<string, unknown>> = [];

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function qualityLabReportDirectory(): string | null {
  const reportPath = process.env.WAVEYARD_QUALITY_LAB_REPORT_PATH?.trim();
  if (!reportPath) return null;
  const resolved = resolve(reportPath);
  const generatedRoot = resolve(repoRoot, "generated-artifacts");
  const inside = relative(generatedRoot, resolved);
  if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    throw new Error("Quality-lab report path must be below repository generated-artifacts/.");
  }
  if (existsSync(generatedRoot) && lstatSync(generatedRoot).isSymbolicLink()) {
    throw new Error("Quality-lab output cannot use a symbolic-link generated-artifacts root.");
  }
  let cursor = generatedRoot;
  const generatedRelative = relative(generatedRoot, resolved);
  for (const segment of generatedRelative.split(sep).slice(0, -1)) {
    cursor = resolve(cursor, segment);
    if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) throw new Error("Quality-lab output cannot traverse symlinks.");
  }
  return dirname(resolved);
}

function recordQualityLabScenario(input: {
  id: string;
  expectedOutcome: "accept" | "reject";
  recipient: WaveyardMusicalFixture;
  donor: WaveyardMusicalFixture;
  result: ProductionRenderEvidence;
  roleRenders?: Array<{
    role: string;
    pcm: Float32Array;
    pitchGate: ReturnType<typeof measureUnexplainedPitchedContent>;
  }>;
}): void {
  const reportDirectory = qualityLabReportDirectory();
  const roleCoverage = new Set<string>([
    ...(input.result.render ? ["vocals"] : []),
    ...(input.roleRenders ?? []).map((render) => render.role),
  ]);
  assert.deepEqual([...roleCoverage].sort(), ["bass", "drums", "other", "vocals"],
    "quality-lab evidence must render every Waveyard stem role for this song pair");
  for (const render of input.roleRenders ?? []) {
    assert.equal(render.pitchGate.status, "pass",
      `${render.role} donor-stem swap must not add unexplained pitched content`);
    assert.ok(render.pitchGate.confidence !== null && render.pitchGate.confidence >= 0.8,
      `${render.role} donor-stem swap must retain confident construction note truth`);
  }
  if (!reportDirectory) return;
  const artifactsDirectory = resolve(reportDirectory, input.id);
  mkdirSync(artifactsDirectory, { recursive: true });
  const artifacts: Array<{ role: string; path: string; sha256: string; bytes: number }> = [];
  const writeArtifact = (role: string, filename: string, bytes: Uint8Array) => {
    const absolute = resolve(artifactsDirectory, filename);
    const containment = relative(artifactsDirectory, absolute);
    if (containment === ".." || containment.startsWith(`..${sep}`) || existsSync(absolute) && lstatSync(absolute).isSymbolicLink()) {
      throw new Error("Quality-lab artifacts must be regular files below the run directory.");
    }
    writeFileSync(absolute, bytes);
    artifacts.push({ role, path: relative(repoRoot, absolute).split(sep).join("/"), sha256: sha256(bytes), bytes: bytes.byteLength });
  };
  const writeFixture = (side: "recipient" | "donor", fixture: WaveyardMusicalFixture) => {
    const fullMix = new Float32Array(fixture.stems.vocals.length);
    for (const role of ["vocals", "drums", "bass", "other"] as const) {
      writeArtifact(`${side}-${role}`, `${side}-${role}.wav`, encodeWav16(fixture.stems[role], fixture.sampleRate));
      for (let index = 0; index < fullMix.length; index += 1) fullMix[index] += fixture.stems[role][index]!;
    }
    writeArtifact(`${side}-source-mix`, `${side}-source-mix.wav`, encodeWav16(fullMix, fixture.sampleRate));
    const truth = Buffer.from(`${JSON.stringify(serializableFixtureTruth(fixture), null, 2)}\n`);
    writeArtifact(`${side}-construction-truth`, `${side}-truth.json`, truth);
  };
  writeFixture("recipient", input.recipient);
  writeFixture("donor", input.donor);
  if (input.result.render) {
    writeArtifact("rendered-mashup", "rendered-mashup.wav", encodeWav16(input.result.render.pcm, input.donor.sampleRate));
    // This production render is the donor-vocal swap over the recipient bed.
    // Persist it under the actual Waveyard stem type so the replay bundle has
    // the same four role artifacts the product can swap.
    writeArtifact("donor-vocals-swap", "rendered-vocals-swap.wav", encodeWav16(input.result.render.pcm, input.donor.sampleRate));
  }
  for (const render of input.roleRenders ?? []) {
    writeArtifact(`donor-${render.role}-swap`, `rendered-${render.role}-swap.wav`, encodeWav16(render.pcm, input.donor.sampleRate));
  }
  const pairedTruth = Buffer.from(JSON.stringify({
    donor: serializableFixtureTruth(input.donor),
    recipient: serializableFixtureTruth(input.recipient),
  }));
  writeArtifact("paired-construction-truth", "paired-construction-truth.json", pairedTruth);
  const metrics = input.result.dimensions;
  const truthDigest = sha256(pairedTruth);
  const expectedEvents = new Map(input.donor.expectedEvents.map((event) => [event.id, event]));
  const preservedEvents = input.donor.renderedEvents.filter((event) => {
    const expected = expectedEvents.get(event.id);
    return expected !== undefined && expected.role === event.role && expected.midi === event.midi;
  }).length;
  const sourceEventFidelity = input.donor.expectedEvents.length
    ? preservedEvents / input.donor.expectedEvents.length
    : null;
  const progressionFit = input.donor.chords.length === input.recipient.chords.length && input.donor.chords.length > 0
    ? input.donor.chords.filter((chord, index) =>
      chord.midiNotes.every((midi, noteIndex) => midi === input.recipient.chords[index]!.midiNotes[noteIndex]),
    ).length / input.donor.chords.length
    : null;
  const roleFit = Math.min(
    input.donor.quality.dimensions.roleAssignment.value ?? 0,
    input.recipient.quality.dimensions.roleAssignment.value ?? 0,
  );
  const sectionFit = Math.min(
    input.donor.quality.dimensions.sectionTransitions.value ?? 0,
    input.recipient.quality.dimensions.sectionTransitions.value ?? 0,
  );
  const maskingDb = input.donor.quality.dimensions.vocalMasking.value;
  const dimensions = {
    "tempo-and-local-phase": {
      status: metrics.tempoPhase.passed ? "pass" : "fail",
      measured: metrics.tempoPhase.cumulativeDriftMs,
      threshold: 20,
      operator: "lte",
      confidence: 1,
      reference: "construction-truth:donor-bpm-to-recipient-bpm-full-passage-drift",
      evidenceSha256: truthDigest,
      failureLocation: metrics.tempoPhase.passed ? null : `${input.id}/tempo-phase`,
    },
    "phrase-and-bar-entry": {
      status: metrics.phraseEntry.passed ? "pass" : "fail",
      measured: metrics.phraseEntry.value,
      threshold: 1,
      operator: "eq",
      confidence: 1,
      reference: "construction-truth:whole-vocal-phrase-entry",
      evidenceSha256: truthDigest,
      failureLocation: metrics.phraseEntry.passed ? null : `${input.id}/vocal-phrase-entry`,
    },
    "melody-to-active-harmony": {
      status: metrics.melodyHarmony.passed ? "pass" : "fail",
      measured: metrics.melodyHarmony.value,
      threshold: 0.9,
      operator: "gte",
      confidence: 1,
      reference: "construction-truth:recipient-active-chord-and-donor-note-timeline",
      evidenceSha256: truthDigest,
      failureLocation: metrics.melodyHarmony.passed ? null : `${input.id}/dissonant-donor-notes`,
    },
    "chord-progression": {
      status: progressionFit === 1 ? "pass" : "fail",
      measured: progressionFit,
      threshold: 1,
      operator: "eq",
      confidence: progressionFit === null ? 0 : 1,
      reference: "construction-truth:ordered-full-passage-chord-notes-per-bar",
      evidenceSha256: truthDigest,
      failureLocation: progressionFit === 1 ? null : `${input.id}/chord-progression`,
    },
    "role-aware-arrangement": {
      status: roleFit === 1 ? "pass" : "fail",
      measured: roleFit,
      threshold: 1,
      operator: "eq",
      confidence: 1,
      reference: "construction-truth:source-stem-origin-per-arrangement-role",
      evidenceSha256: truthDigest,
      failureLocation: roleFit === 1 ? null : `${input.id}/stem-role-assignment`,
    },
    "section-transition-continuity": {
      status: sectionFit === 1 ? "pass" : "fail",
      measured: sectionFit,
      threshold: 1,
      operator: "eq",
      confidence: 1,
      reference: "construction-truth:whole-song-bar-aligned-section-boundaries",
      evidenceSha256: truthDigest,
      failureLocation: sectionFit === 1 ? null : `${input.id}/section-boundaries`,
    },
    "energy-and-masking": {
      status: maskingDb !== null && maskingDb >= -30 ? "pass" : "fail",
      measured: maskingDb,
      threshold: -30,
      operator: "gte",
      confidence: input.donor.quality.dimensions.vocalMasking.confidence,
      reference: "construction-truth:generated-vocal-to-bed-rms-in-active-phrase-windows",
      evidenceSha256: truthDigest,
      failureLocation: maskingDb !== null && maskingDb >= -30 ? null : `${input.id}/vocal-masking`,
    },
    "unexplained-pitched-content": {
      status: metrics.unexpectedPitchedContent.passed ? "pass" : "fail",
      measured: metrics.unexpectedPitchedContent.value,
      threshold: 0,
      operator: "eq",
      confidence: metrics.unexpectedPitchedContent.confidence,
      reference: "construction-truth:active-note-harmonic-series-over-rendered-full-passage",
      evidenceSha256: truthDigest,
      suspiciousSegments: metrics.unexpectedPitchedContent.suspiciousSegments,
      failureLocation: metrics.unexpectedPitchedContent.passed ? null : `${input.id}/unexplained-pitched-content`,
    },
    "output-safety": {
      status: metrics.outputSafety.passed ? "pass" : "fail",
      measured: metrics.outputSafety.truePeakDb,
      threshold: -0.9,
      operator: "lte",
      confidence: 1,
      reference: "rendered-pcm:true-peak-and-finite-sample-scan",
      evidenceSha256: truthDigest,
      failureLocation: metrics.outputSafety.passed ? null : `${input.id}/output-peak-or-non-finite-samples`,
    },
    "source-fidelity": {
      status: sourceEventFidelity === 1 ? "pass" : "fail",
      measured: sourceEventFidelity,
      threshold: 1,
      operator: "eq",
      confidence: sourceEventFidelity === null ? 0 : 1,
      reference: "construction-truth:source-event-identity-role-and-pitch-preservation",
      evidenceSha256: truthDigest,
      failureLocation: sourceEventFidelity === 1 ? null : `${input.id}/source-event-content`,
    },
    performance: {
      status: metrics.performance.elapsedMs <= 30_000 ? "pass" : "fail",
      measured: metrics.performance.elapsedMs,
      threshold: 30_000,
      operator: "lte",
      confidence: 1,
      reference: "production-render:wall-clock-for-full-passage-plan-mix-and-gates",
      evidenceSha256: truthDigest,
      failureLocation: metrics.performance.elapsedMs <= 30_000 ? null : `${input.id}/render-exceeded-30s-budget`,
    },
    "source-event-timing": {
      status: metrics.timing.passed ? "pass" : "fail",
      measured: metrics.timing.maximumEventErrorMs,
      threshold: 20,
      operator: "lte",
      confidence: 1,
      reference: "construction-truth:source-event-onset-versus-rendered-event-onset",
      evidenceSha256: truthDigest,
      failureLocation: metrics.timing.passed ? null : `${input.id}/late-source-events`,
    },
  };
  const checksPass = Object.values(dimensions).every((dimension) => dimension.status === "pass");
  assert.equal(checksPass, input.expectedOutcome === "accept", `${input.id} reports the expected full-passage quality verdict`);
  qualityLabCases.push({
    id: input.id,
    pairId: `${input.id}-song-pair`,
    expectedOutcome: input.expectedOutcome,
    observedOutcome: checksPass ? "accept" : "reject",
    status: checksPass === (input.expectedOutcome === "accept") ? "pass" : "fail",
    recipient: { id: `generated-${input.recipient.seed}`, seed: input.recipient.seed, bpm: input.recipient.bpm, key: input.recipient.key },
    donor: { id: `generated-${input.donor.seed}`, seed: input.donor.seed, bpm: input.donor.bpm, key: input.donor.key },
    passage: { durationMs: Math.min(input.recipient.durationMs, input.donor.durationMs), wholePassage: true },
    dimensions,
    roleSwapGates: (input.roleRenders ?? []).map(({ role, pitchGate }) => ({
      role,
      status: pitchGate.status,
      confidence: pitchGate.confidence,
      analyzedWindows: pitchGate.analyzedWindows,
      suspiciousSegments: pitchGate.suspiciousSegments,
      reason: pitchGate.reason,
    })),
    artifacts,
  });
}

after(() => {
  const reportDirectory = qualityLabReportDirectory();
  if (!reportDirectory) return;
  mkdirSync(reportDirectory, { recursive: true });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: repoRoot, encoding: "utf8" }).trim().length > 0;
  const report = {
    schemaVersion: 1,
    runId: relative(resolve(repoRoot, "generated-artifacts"), reportDirectory).split(sep).join("/"),
    generatedAt: new Date().toISOString(),
    candidateRevision: head,
    candidateWorktreeClean: !dirty,
    status: dirty ? "blocked-dirty-candidate" : qualityLabCases.every((scenario) => scenario.status === "pass") ? "controls-passed" : "controls-failed",
    reviewReady: false,
    evidenceScope: "Generated cross-song controls through the production planner and mix-bus renderer. This report is not a complete pre-review workflow bundle.",
    scenarios: qualityLabCases,
    unsupportedCoverage: ["pinned-real-corpus", "production-import-and-separation", "live-swap-restore", "browser-playback"],
  };
  const reportPath = resolve(reportDirectory, "song-pair-quality.json");
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`WAVEYARD_QUALITY_LAB_REPORT ${reportPath}\n`);
});

type ProductionRenderEvidence = {
  plan: ReturnType<typeof planMashup>;
  render: ReturnType<typeof renderMashupWithBus> | null;
  dimensions: {
    timing: { maximumEventErrorMs: number | null; passed: boolean };
    tempoPhase: { cumulativeDriftMs: number | null; passed: boolean };
    melodyHarmony: { value: number | null; passed: boolean };
    phraseEntry: { value: number | null; passed: boolean };
    unexpectedPitchedContent: {
      value: number | null;
      confidence: number | null;
      passed: boolean;
      suspiciousSegments: Array<{ startMs: number; endMs: number; frequencyHz: number; nearestMidi: number; peakShare: number; prominenceDb: number }>;
    };
    outputSafety: { truePeakDb: number | null; finite: boolean; passed: boolean };
    performance: { elapsedMs: number };
  };
};

function sumBed(fixture: WaveyardMusicalFixture, exclude?: "drums" | "bass" | "other"): Float32Array {
  const bed = new Float32Array(fixture.stems.drums.length);
  for (const role of ["drums", "bass", "other"] as const) {
    if (role === exclude) continue;
    for (let index = 0; index < bed.length; index += 1) bed[index] += fixture.stems[role][index]!;
  }
  return bed;
}

function roleSwapPitchTruth(
  recipient: WaveyardMusicalFixture,
  donor: WaveyardMusicalFixture,
  plan: MashupPlan,
  swappedRole: "drums" | "bass" | "other",
): Array<{ startMs: number; endMs: number; midi: number; confidence: number }> {
  const entry = plan.segments[0];
  const recipientRatio = plan.bedStretchRatio ?? 1;
  const donorRatio = plan.vocalsStretchRatio;
  const donorLeadMs = entry?.vocalsFromMs ?? 0;
  const donorOutputOffsetMs = entry?.mashupStartMs ?? 0;
  const donorTempoMap = donorClipTempoMap(
    Math.max(0, donor.durationMs - donorLeadMs),
    Math.max(0, plan.durationMs - donorOutputOffsetMs),
    donorRatio,
    entry?.localTempoMap,
  );
  const mapDonorStemTime = (sourceMs: number): number | null => {
    if (!donorTempoMap) return null;
    for (let index = 1; index < donorTempoMap.points.length; index += 1) {
      const left = donorTempoMap.points[index - 1]!;
      const right = donorTempoMap.points[index]!;
      if (sourceMs <= right.sourceMs) {
        const fraction = (sourceMs - left.sourceMs) / Math.max(1, right.sourceMs - left.sourceMs);
        return donorOutputOffsetMs + left.outputMs + fraction * (right.outputMs - left.outputMs);
      }
    }
    const last = donorTempoMap.points.at(-1)!;
    return donorOutputOffsetMs + last.outputMs + (sourceMs - last.sourceMs) * donorRatio;
  };
  const truth = recipient.expectedEvents
    .filter((event) => event.midi !== undefined && event.role !== "vocals" && event.role !== swappedRole)
    .map((event) => ({
      startMs: event.startMs * recipientRatio,
      endMs: (event.startMs + event.durationMs) * recipientRatio,
      midi: event.midi!,
      confidence: 1,
    }));
  for (const event of donor.expectedEvents) {
    if (event.midi === undefined || event.role !== swappedRole && event.role !== "vocals") continue;
    const sourceStart = event.role === "vocals" ? event.startMs : Math.max(0, event.startMs - donorLeadMs);
    const sourceEnd = event.role === "vocals"
      ? event.startMs + event.durationMs
      : Math.max(sourceStart, event.startMs + event.durationMs - donorLeadMs);
    const map = (sourceMs: number) => event.role === "vocals"
      ? mapVocalTimeToOutput(plan, sourceMs)
      : mapDonorStemTime(sourceMs);
    const startMs = map(sourceStart);
    const endMs = map(sourceEnd);
    if (startMs === null || endMs === null || endMs <= startMs) continue;
    truth.push({ startMs, endMs, midi: event.midi, confidence: 1 });
  }
  return truth;
}

function assertRoleSwapPitchTruth(
  pcm: Float32Array,
  sampleRate: number,
  truth: ReturnType<typeof roleSwapPitchTruth>,
  role: string,
): ReturnType<typeof measureUnexplainedPitchedContent> {
  const result = measureUnexplainedPitchedContent(pcm, sampleRate, truth);
  const nearbyTruth = result.suspiciousSegments.map((segment) => ({
    segment,
    notes: truth.filter((event) => event.startMs <= segment.endMs && segment.startMs <= event.endMs),
  }));
  assert.equal(result.status, "pass", `${role} role-swap pitch gate: ${JSON.stringify({ ...result, nearbyTruth })}`);
  assert.ok(result.confidence !== null && result.confidence >= 0.8,
    `${role} role-swap pitch gate must carry confident note-level truth`);
  return result;
}

function profile(fixture: WaveyardMusicalFixture, role: MashupSourceProfile["role"]): MashupSourceProfile {
  const pitchClassNames = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const harmonyEvents = fixture.chords.map((chord) => {
    const intervals = chord.midiNotes.slice(1).map((midi) => ((midi - chord.rootMidi) % 12 + 12) % 12);
    return {
      startMs: chord.startMs,
      endMs: chord.endMs,
      root: pitchClassNames[((chord.rootMidi % 12) + 12) % 12]!,
      quality: intervals.includes(4) ? "major" as const : "minor" as const,
      confidence: 0.99,
    };
  });
  const vocalPitchFrames = fixture.renderedEvents
    .filter((event) => event.role === "vocals" && event.midi !== undefined)
    .sort((left, right) => left.startMs - right.startMs)
    .map((event) => {
      const midi = event.midi!;
      return {
        timestampMs: event.startMs,
        frequencyHz: 440 * 2 ** ((midi - 69) / 12),
        midiFloat: midi,
        nearestMidiNote: midi,
        confidence: 0.99,
        voiced: true,
      };
    });
  return {
    role,
    bpm: fixture.bpm,
    bpmConfidence: 0.99,
    musicalKey: fixture.key,
    keyConfidence: 0.99,
    beatGridMs: fixture.beatGridMs,
    beatConfidence: 0.99,
    downbeatGridMs: fixture.downbeatGridMs,
    downbeatConfidence: 0.99,
    durationMs: fixture.durationMs,
    sections: fixture.sections.map((section, index) => ({
      id: `fixture-section-${index}`,
      label: section.label,
      startMs: section.startMs,
      endMs: section.endMs,
      startBeatIndex: section.startBeat,
      endBeatIndex: section.endBeat,
    })),
    ...(role === "vocals" ? {
      vocalPitchFrames,
      vocalPhrases: fixture.vocalPhrases.map((phrase) => ({ ...phrase, confidence: 0.99 })),
      vocalActivityIntervals: fixture.vocalPhrases.map((phrase) => ({ ...phrase, confidence: 0.99 })),
    } : {
      harmonyEvents,
      harmonyEvidenceSource: "separated-stem" as const,
      harmonyEvidenceStemType: "other",
    }),
  };
}

function mapVocalTimeToOutput(
  plan: Extract<ReturnType<typeof planMashup>, { ok: true }>["plan"],
  sourceMs: number,
): number | null {
  const segment = plan.segments.find((item) => sourceMs >= item.vocalsFromMs && sourceMs <= item.vocalsToMs);
  if (!segment) return null;
  const localSourceMs = sourceMs - segment.vocalsFromMs;
  const points = segment.localTempoMap?.points;
  if (!points?.length) return segment.mashupStartMs + localSourceMs * plan.vocalsStretchRatio;
  for (let index = 1; index < points.length; index += 1) {
    const left = points[index - 1]!;
    const right = points[index]!;
    if (localSourceMs <= right.sourceMs) {
      const fraction = (localSourceMs - left.sourceMs) / Math.max(1, right.sourceMs - left.sourceMs);
      return segment.mashupStartMs + left.outputMs + fraction * (right.outputMs - left.outputMs);
    }
  }
  const last = points.at(-1)!;
  return segment.mashupStartMs + last.outputMs + (localSourceMs - last.sourceMs) * plan.vocalsStretchRatio;
}

function evaluateProductionRender(
  fixture: WaveyardMusicalFixture,
  recipient: WaveyardMusicalFixture = fixture,
): ProductionRenderEvidence {
  const startedAt = performance.now();
  const planned = planMashup(profile(fixture, "vocals"), profile(recipient, "instrumental"), { strategy: "full-length" });
  if (!planned.ok) {
    return {
      plan: planned,
      render: null,
      dimensions: {
        timing: { maximumEventErrorMs: null, passed: false },
        tempoPhase: { cumulativeDriftMs: null, passed: false },
        melodyHarmony: { value: null, passed: false },
        phraseEntry: { value: null, passed: false },
        unexpectedPitchedContent: { value: null, confidence: null, passed: false },
        outputSafety: { truePeakDb: null, finite: false, passed: false },
        performance: { elapsedMs: performance.now() - startedAt },
      },
    };
  }

  const rendered = renderMashupWithBus(planned.plan, {
    vocals: fixture.stems.vocals,
    bed: sumBed(recipient),
    sampleRate: fixture.sampleRate,
    mix: { matchVocalLoudness: false },
  });
  const vocalEvents = fixture.renderedEvents.filter((event) => event.role === "vocals" && event.midi !== undefined);
  const outputNotes = vocalEvents.flatMap((event) => {
    const segment = planned.plan.segments.find((item) => event.startMs >= item.vocalsFromMs && event.startMs < item.vocalsToMs);
    if (!segment) return [];
    const outputMs = mapVocalTimeToOutput(planned.plan, event.startMs);
    if (outputMs === null) return [];
    const chord = recipient.chords.find((item) => item.startMs <= outputMs && outputMs < item.endMs);
    return chord ? [{ event, outputMs, chord }] : [];
  });
  const fit = outputNotes.length
    ? outputNotes.filter(({ event, chord }) => chord.midiNotes.some((midi) =>
      ((midi % 12) + 12) % 12 === (((event.midi! + planned.plan.vocalsPitchSemitones) % 12) + 12) % 12,
    )).length / outputNotes.length
    : null;

  const entryErrors = fixture.vocalPhrases.flatMap((phrase) => {
    const expectedFirst = fixture.expectedEvents
      .filter((event) => event.role === "vocals" && event.startMs >= phrase.startMs && event.startMs < phrase.endMs)
      .sort((left, right) => left.startMs - right.startMs)[0];
    if (!expectedFirst) return [];
    const actual = fixture.renderedEvents.find((event) => event.id === expectedFirst.id);
    if (!actual) return [Number.POSITIVE_INFINITY];
    const segment = planned.plan.segments.find((item) => actual.startMs >= item.vocalsFromMs && actual.startMs < item.vocalsToMs);
    if (!segment) return [Number.POSITIVE_INFINITY];
    const expectedSegment = planned.plan.segments.find((item) => expectedFirst.startMs >= item.vocalsFromMs && expectedFirst.startMs < item.vocalsToMs);
    if (!expectedSegment) return [Number.POSITIVE_INFINITY];
    const expectedOutputMs = mapVocalTimeToOutput(planned.plan, expectedFirst.startMs);
    const actualOutputMs = mapVocalTimeToOutput(planned.plan, actual.startMs);
    if (expectedOutputMs === null || actualOutputMs === null) return [Number.POSITIVE_INFINITY];
    return [Math.abs(actualOutputMs - expectedOutputMs)];
  });
  const phraseEntryFit = entryErrors.length
    ? entryErrors.filter((error) => error <= 20).length / entryErrors.length
    : null;
  const expectedById = new Map(fixture.expectedEvents.map((event) => [event.id, event]));
  const eventTimingErrors = fixture.renderedEvents.flatMap((event) => {
    const expected = expectedById.get(event.id);
    if (!expected) return [Number.POSITIVE_INFINITY];
    const isVocal = event.role === "vocals";
    const actualStart = isVocal ? mapVocalTimeToOutput(planned.plan, event.startMs) : event.startMs * planned.plan.vocalsStretchRatio;
    const expectedStart = isVocal ? mapVocalTimeToOutput(planned.plan, expected.startMs) : expected.startMs * planned.plan.vocalsStretchRatio;
    if (actualStart === null || expectedStart === null) return [Number.POSITIVE_INFINITY];
    return [Math.abs(actualStart - expectedStart)];
  });
  const maximumEventErrorMs = eventTimingErrors.length ? Math.max(...eventTimingErrors) : null;
  const donorBeatMs = (60_000 / fixture.bpm) * planned.plan.vocalsStretchRatio;
  const recipientBeatMs = (60_000 / recipient.bpm) * (planned.plan.bedStretchRatio ?? 1);
  const comparedBeats = Math.min(fixture.beatGridMs.length, recipient.beatGridMs.length);
  const cumulativeDriftMs = Number.isFinite(donorBeatMs) && Number.isFinite(recipientBeatMs) && comparedBeats > 0
    ? Math.abs(donorBeatMs - recipientBeatMs) * (comparedBeats - 1)
    : null;
  const finite = rendered.pcm.every(Number.isFinite);
  const measuredPeak = truePeakDb(rendered.pcm, fixture.sampleRate);
  const bedPitchTruth = recipient.expectedEvents
    .filter((event) => event.midi !== undefined && event.role !== "vocals")
    .map((event) => ({
      // The renderer keeps the recipient bed on its source timeline; only the
      // donor vocal is time-stretched and placed onto it.
      startMs: event.startMs,
      endMs: event.startMs + event.durationMs,
      midi: event.midi!,
      confidence: 1,
    }));
  const vocalPitchTruth = fixture.expectedEvents
    .filter((event) => event.midi !== undefined && event.role === "vocals")
    .flatMap((event) => {
      const startMs = mapVocalTimeToOutput(planned.plan, event.startMs);
      const endMs = mapVocalTimeToOutput(planned.plan, event.startMs + event.durationMs);
      return startMs === null || endMs === null ? [] : [{
        startMs,
        endMs,
        midi: event.midi! + planned.plan.vocalsPitchSemitones,
        confidence: 1,
      }];
    });
  const pitchedArtifactCheck = measureUnexplainedPitchedContent(
    rendered.pcm,
    fixture.sampleRate,
    [...bedPitchTruth, ...vocalPitchTruth],
  );
  const expectedPitchById = new Map(fixture.expectedEvents
    .filter((event) => event.midi !== undefined)
    .map((event) => [event.id, event]));
  const renderedPitches = fixture.renderedEvents.filter((event) => event.midi !== undefined);
  const unexplainedPitchFraction = pitchedArtifactCheck.status === "unavailable" || renderedPitches.length === 0
    ? null
    : (renderedPitches.filter((event) => {
      const expected = expectedPitchById.get(event.id);
      return !expected || expected.role !== event.role || expected.midi !== event.midi;
    }).length / renderedPitches.length) + (pitchedArtifactCheck.status === "fail" ? 1 : 0);
  return {
    plan: planned,
    render: rendered,
    dimensions: {
      timing: { maximumEventErrorMs, passed: maximumEventErrorMs !== null && maximumEventErrorMs <= 20 },
      tempoPhase: { cumulativeDriftMs, passed: cumulativeDriftMs !== null && cumulativeDriftMs <= 20 },
      melodyHarmony: { value: fit, passed: fit !== null && fit >= 0.9 },
      phraseEntry: { value: phraseEntryFit, passed: phraseEntryFit === 1 },
      unexpectedPitchedContent: {
        value: unexplainedPitchFraction,
        confidence: pitchedArtifactCheck.confidence,
        passed: unexplainedPitchFraction === 0,
        suspiciousSegments: pitchedArtifactCheck.suspiciousSegments,
      },
      outputSafety: { truePeakDb: measuredPeak, finite, passed: finite && measuredPeak <= -0.9 },
      performance: { elapsedMs: performance.now() - startedAt },
    },
  };
}

test("production planner and mix bus preserve a constructed coherent vocal arrangement", () => {
  const result = evaluateProductionRender(generateWaveyardMusicalFixture(659));
  assert.equal(result.plan.ok, true);
  assert.ok(result.render, "production renderer returns PCM");
  assert.equal(result.dimensions.timing.passed, true);
  assert.equal(result.dimensions.melodyHarmony.passed, true);
  assert.equal(result.dimensions.tempoPhase.passed, true);
  assert.equal(result.dimensions.phraseEntry.passed, true);
  assert.equal(result.dimensions.outputSafety.passed, true);
});

test("production song-by-song render keeps donor vocals in time and in harmony with a different recipient song", () => {
  const recipient = generateWaveyardMusicalFixture(659);
  const donor = generateWaveyardMusicalFixture(660, "none", recipient);
  assert.notEqual(donor.seed, recipient.seed);
  assert.equal(donor.bpm, recipient.bpm);
  assert.deepEqual(donor.chords.map((chord) => chord.midiNotes), recipient.chords.map((chord) => chord.midiNotes));
  assert.notDeepEqual(donor.stems.vocals, recipient.stems.vocals, "the two songs have independent vocal melodies");

  const result = evaluateProductionRender(donor, recipient);
  assert.equal(result.plan.ok, true, JSON.stringify(result.plan));
  assert.ok(result.render, "the production renderer returns the cross-song PCM mix");
  assert.equal(result.dimensions.melodyHarmony.passed, true);
  assert.equal(result.dimensions.timing.passed, true);
  assert.equal(result.dimensions.tempoPhase.passed, true);
  assert.equal(result.dimensions.phraseEntry.passed, true);
  assert.equal(result.dimensions.unexpectedPitchedContent.passed, true, JSON.stringify(result.dimensions.unexpectedPitchedContent));
  assert.equal(result.dimensions.outputSafety.passed, true);

  const roleRenders: Array<{ role: string; pcm: Float32Array; pitchGate: ReturnType<typeof measureUnexplainedPitchedContent> }> = [];
  for (const role of ["drums", "bass", "other"] as const) {
    const roleSwap = renderMashupWithBus(result.plan.plan, {
      vocals: donor.stems.vocals,
      bed: sumBed(recipient, role),
      stems: new Map([[`donor_${role}`, donor.stems[role]]]),
      layerStemTypes: [role],
      sampleRate: donor.sampleRate,
      mix: { matchVocalLoudness: false },
    });
    assert.equal(roleSwap.pcm.length, result.render.pcm.length, `${role} swap preserves the same passage window`);
    assert.ok(roleSwap.pcm.every(Number.isFinite), `${role} swap produces finite PCM`);
    assert.ok(truePeakDb(roleSwap.pcm, donor.sampleRate) <= -0.9, `${role} swap remains inside the true-peak ceiling`);
    const pitchGate = assertRoleSwapPitchTruth(roleSwap.pcm, donor.sampleRate,
      roleSwapPitchTruth(recipient, donor, result.plan.plan, role), role);
    roleRenders.push({ role, pcm: roleSwap.pcm, pitchGate });
  }
  recordQualityLabScenario({ id: "cross-song-good-pair", expectedOutcome: "accept", recipient, donor, result, roleRenders });
});

test("production song-by-song render tempo-locks an independent donor with an eight-percent tempo difference", () => {
  const recipient = generateWaveyardMusicalFixture(659);
  const donorBpm = Math.round(recipient.bpm * 1.08);
  const donor = generateWaveyardMusicalFixture(660, "none", recipient, donorBpm);
  assert.notEqual(donor.bpm, recipient.bpm);
  assert.deepEqual(donor.chords.map((chord) => chord.midiNotes), recipient.chords.map((chord) => chord.midiNotes));

  const result = evaluateProductionRender(donor, recipient);
  assert.equal(result.plan.ok, true, JSON.stringify(result.plan));
  if (!result.plan.ok) return;
  assert.ok(Math.abs(result.plan.plan.vocalsStretchRatio - donor.bpm / recipient.bpm) < 0.02);
  assert.ok(result.render, "the tempo-locked production renderer returns PCM");
  assert.equal(result.dimensions.tempoPhase.passed, true, JSON.stringify(result.dimensions.tempoPhase));
  assert.equal(result.dimensions.melodyHarmony.passed, true);
  assert.equal(result.dimensions.phraseEntry.passed, true);
  assert.equal(result.dimensions.unexpectedPitchedContent.passed, true, JSON.stringify(result.dimensions.unexpectedPitchedContent));
  assert.equal(result.dimensions.outputSafety.passed, true);
  const roleRenders: Array<{ role: string; pcm: Float32Array; pitchGate: ReturnType<typeof measureUnexplainedPitchedContent> }> = [];
  for (const role of ["drums", "bass", "other"] as const) {
    const roleSwap = renderMashupWithBus(result.plan.plan, {
      vocals: donor.stems.vocals,
      bed: sumBed(recipient, role),
      stems: new Map([[`donor_${role}`, donor.stems[role]]]),
      layerStemTypes: [role],
      sampleRate: donor.sampleRate,
      mix: { matchVocalLoudness: false },
    });
    assert.equal(roleSwap.pcm.length, result.render.pcm.length, `${role} follows the tempo-locked full-passage window`);
    assert.ok(roleSwap.pcm.every(Number.isFinite), `${role} swap produces finite PCM`);
    assert.ok(truePeakDb(roleSwap.pcm, donor.sampleRate) <= -0.9, `${role} swap remains inside the true-peak ceiling`);
    const pitchGate = assertRoleSwapPitchTruth(roleSwap.pcm, donor.sampleRate,
      roleSwapPitchTruth(recipient, donor, result.plan.plan, role), role);
    roleRenders.push({ role, pcm: roleSwap.pcm, pitchGate });
  }
  recordQualityLabScenario({ id: "cross-song-tempo-gap-pair", expectedOutcome: "accept", recipient, donor, result, roleRenders });
});

test("song-by-song production render rejects a dissonant donor even when pulse and chord grid match", () => {
  const recipient = generateWaveyardMusicalFixture(659);
  const donor = generateWaveyardMusicalFixture(660, "dissonant-vocal", recipient);
  const result = evaluateProductionRender(donor, recipient);
  assert.equal(result.plan.ok, true, JSON.stringify(result.plan));
  assert.ok(result.render);
  assert.equal(result.dimensions.melodyHarmony.passed, false);
  assert.equal(result.dimensions.timing.passed, true);
  assert.equal(result.dimensions.tempoPhase.passed, true);
  const roleRenders: Array<{ role: string; pcm: Float32Array; pitchGate: ReturnType<typeof measureUnexplainedPitchedContent> }> = [];
  for (const role of ["drums", "bass", "other"] as const) {
    const roleSwap = renderMashupWithBus(result.plan.plan, {
      vocals: donor.stems.vocals,
      bed: sumBed(recipient, role),
      stems: new Map([[`donor_${role}`, donor.stems[role]]]),
      layerStemTypes: [role],
      sampleRate: donor.sampleRate,
      mix: { matchVocalLoudness: false },
    });
    assert.ok(roleSwap.pcm.every(Number.isFinite), `${role} swap produces finite PCM`);
    assert.ok(truePeakDb(roleSwap.pcm, donor.sampleRate) <= -0.9, `${role} swap remains inside the true-peak ceiling`);
    const pitchGate = assertRoleSwapPitchTruth(roleSwap.pcm, donor.sampleRate,
      roleSwapPitchTruth(recipient, donor, result.plan.plan, role), role);
    roleRenders.push({ role, pcm: roleSwap.pcm, pitchGate });
  }
  recordQualityLabScenario({ id: "cross-song-dissonant-pair", expectedOutcome: "reject", recipient, donor, result, roleRenders });
});

test("quality-lab rejects a donor whose vocal energy is masked across its generated passage", () => {
  const recipient = generateWaveyardMusicalFixture(659);
  const donor = generateWaveyardMusicalFixture(660, "masked-vocal", recipient);
  const result = evaluateProductionRender(donor, recipient);
  assert.equal(result.plan.ok, true, JSON.stringify(result.plan));
  assert.ok(result.render);
  assert.equal(donor.quality.dimensions.vocalMasking.status, "fail");
  const roleRenders: Array<{ role: string; pcm: Float32Array; pitchGate: ReturnType<typeof measureUnexplainedPitchedContent> }> = [];
  for (const role of ["drums", "bass", "other"] as const) {
    const roleSwap = renderMashupWithBus(result.plan.plan, {
      vocals: donor.stems.vocals,
      bed: sumBed(recipient, role),
      stems: new Map([[`donor_${role}`, donor.stems[role]]]),
      layerStemTypes: [role],
      sampleRate: donor.sampleRate,
      mix: { matchVocalLoudness: false },
    });
    assert.ok(roleSwap.pcm.every(Number.isFinite), `${role} swap produces finite PCM`);
    const pitchGate = assertRoleSwapPitchTruth(roleSwap.pcm, donor.sampleRate,
      roleSwapPitchTruth(recipient, donor, result.plan.plan, role), role);
    roleRenders.push({ role, pcm: roleSwap.pcm, pitchGate });
  }
  recordQualityLabScenario({ id: "cross-song-masked-vocal-pair", expectedOutcome: "reject", recipient, donor, result, roleRenders });
});

test("production-render oracle rejects dissonance and late phrase entry", () => {
  const dissonant = evaluateProductionRender(generateWaveyardMusicalFixture(659, "dissonant-vocal"));
  assert.equal(dissonant.plan.ok, true);
  assert.ok(dissonant.render);
  assert.equal(dissonant.dimensions.melodyHarmony.passed, false);

  const lateEntry = evaluateProductionRender(generateWaveyardMusicalFixture(659, "late-vocal-entry"));
  assert.equal(lateEntry.plan.ok, true);
  assert.ok(lateEntry.render);
  assert.equal(lateEntry.dimensions.phraseEntry.passed, false);
  assert.equal(lateEntry.dimensions.timing.passed, false);

  const lateDrums = evaluateProductionRender(generateWaveyardMusicalFixture(659, "late-drums"));
  assert.equal(lateDrums.plan.ok, true);
  assert.ok(lateDrums.render);
  assert.equal(lateDrums.dimensions.timing.passed, false);

  const pitchArtifact = evaluateProductionRender(generateWaveyardMusicalFixture(659, "random-pitched-tone"));
  assert.equal(pitchArtifact.plan.ok, true);
  assert.ok(pitchArtifact.render);
  assert.equal(pitchArtifact.dimensions.unexpectedPitchedContent.passed, false);
});

test("a role-swap render with an injected sustained pitched artifact fails its own gate", () => {
  const recipient = generateWaveyardMusicalFixture(659);
  const donor = generateWaveyardMusicalFixture(660, "none", recipient);
  const result = evaluateProductionRender(donor, recipient);
  assert.equal(result.plan.ok, true);
  if (!result.plan.ok) return;
  const roleSwap = renderMashupWithBus(result.plan.plan, {
    vocals: donor.stems.vocals,
    bed: sumBed(recipient, "drums"),
    stems: new Map([["donor_drums", donor.stems.drums]]),
    layerStemTypes: ["drums"],
    sampleRate: donor.sampleRate,
    mix: { matchVocalLoudness: false },
  });
  const contaminated = new Float32Array(roleSwap.pcm);
  const injectedFrequencyHz = 997;
  for (let frame = 0; frame < contaminated.length / 2; frame += 1) {
    const sample = Math.sin((2 * Math.PI * injectedFrequencyHz * frame) / donor.sampleRate) * 0.35;
    contaminated[frame * 2] += sample;
    contaminated[frame * 2 + 1] += sample;
  }
  const gate = measureUnexplainedPitchedContent(
    contaminated,
    donor.sampleRate,
    roleSwapPitchTruth(recipient, donor, result.plan.plan, "drums"),
  );
  assert.equal(gate.status, "fail", JSON.stringify(gate));
  assert.ok(gate.suspiciousSegments.some((segment) => Math.abs(segment.frequencyHz - injectedFrequencyHz) < 3));
});
