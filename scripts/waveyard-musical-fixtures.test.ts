import assert from "node:assert/strict";
import test from "node:test";

import { decodeWav16, encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { scoreVocalChordToneFit } from "../lib/arena/src/lib/waveyard/studio/mashup.ts";
import type { HarmonyEvent } from "../lib/arena/src/lib/waveyard/types/harmony-analysis.ts";
import {
  MUSICAL_FIXTURE_ROLES,
  generateWaveyardMusicalFixture,
  serializableFixtureTruth,
} from "./waveyard-musical-fixtures.ts";
import { evaluateMusicalFixture } from "./waveyard-musical-fixture-evaluation.ts";

test("seeded multistem demo is reproducible and carries exact musical truth", () => {
  const first = generateWaveyardMusicalFixture(659);
  const second = generateWaveyardMusicalFixture(659);
  assert.equal(first.constructionChecks.status, "coherent");
  assert.equal(first.key, second.key);
  assert.equal(first.bpm, second.bpm);
  assert.deepEqual(first.chords, second.chords);
  assert.deepEqual(first.renderedEvents, second.renderedEvents);
  assert.deepEqual(first.stems.vocals, second.stems.vocals);
  assert.deepEqual(first.stems.drums, second.stems.drums);
  assert.deepEqual(first.sections.map(({ label, startMs, endMs }) => ({ label, startMs, endMs })),
    first.expectedSections.map(({ label, startMs, endMs }) => ({ label, startMs, endMs })));
  assert.deepEqual(Object.keys(first.stems).sort(), [...MUSICAL_FIXTURE_ROLES].sort());
  assert.equal(first.beatGridMs.length, 32);
  assert.equal(first.downbeatGridMs.length, 8);
  assert.equal(first.sectionBarLengths.reduce((total, bars) => total + bars, 0), 8);
  assert.equal(first.expectedEvents.length, first.renderedEvents.length);
  assert.equal(serializableFixtureTruth(first).evidenceScope.startsWith("Deterministic synthetic"), true);
  assert.equal(serializableFixtureTruth(first).reviewReadiness.status, "blocked");

  const wav = encodeWav16(first.stems.vocals, first.sampleRate);
  const decoded = decodeWav16(wav);
  assert.ok(decoded);
  assert.equal(decoded.sampleRate, first.sampleRate);
  assert.equal(decoded.channels, 2);
  assert.equal(decoded.frames, first.stems.vocals.length / 2);
});

test("seed changes the musical material rather than only the fixture label", () => {
  const first = generateWaveyardMusicalFixture(659);
  const other = generateWaveyardMusicalFixture(660);
  assert.ok(
    first.key !== other.key
    || first.bpm !== other.bpm
    || first.renderedEvents.some((event, index) => event.midi !== other.renderedEvents[index]?.midi),
    "a distinct seed should change the key, tempo or note sequence",
  );
  const fixtures = [659, 660, 661, 662].map((seed) => generateWaveyardMusicalFixture(seed));
  assert.ok(new Set(fixtures.map((fixture) => fixture.groovePatternId)).size > 1);
  assert.ok(new Set(fixtures.map((fixture) => fixture.sectionBarLengths.join(","))).size > 1);
  assert.ok(new Set(fixtures.map((fixture) => fixture.otherInstrument)).size > 1);
});

test("whole-passage gates catch deliberately introduced musical defects", () => {
  const cases = [
    { defect: "late-drums" as const, dimension: "timing" as const },
    { defect: "phase-drift" as const, dimension: "localPhaseDrift" as const },
    { defect: "late-vocal-entry" as const, dimension: "phraseEntry" as const },
    { defect: "dissonant-vocal" as const, dimension: "melodyHarmony" as const },
    { defect: "misassigned-vocal" as const, dimension: "roleAssignment" as const },
    { defect: "random-pitched-tone" as const, dimension: "unexpectedPitchedContent" as const },
    { defect: "masked-vocal" as const, dimension: "vocalMasking" as const },
    { defect: "broken-section" as const, dimension: "sectionTransitions" as const },
  ];
  for (const scenario of cases) {
    const fixture = generateWaveyardMusicalFixture(659, scenario.defect);
    assert.equal(fixture.constructionChecks.status, "incoherent", scenario.defect);
    assert.equal(fixture.constructionChecks.dimensions[scenario.dimension].status, "fail", scenario.defect);
    assert.ok(fixture.constructionChecks.dimensions[scenario.dimension].evidence.length > 0);
    assert.equal(fixture.constructionChecks.dimensions[scenario.dimension].confidence, 1);
  }
  assert.equal(
    generateWaveyardMusicalFixture(659, "late-drums").constructionChecks.dimensions.localPhaseDrift.status,
    "pass",
    "a constant late offset is a beat-entry defect, not local drift",
  );
  assert.equal(
    generateWaveyardMusicalFixture(659, "phase-drift").constructionChecks.dimensions.timing.status,
    "fail",
    "gradual drift also moves whole-passage onsets outside the timing tolerance",
  );
});

test("generated note truth exercises existing Waveyard harmony scoring", () => {
  const coherent = generateWaveyardMusicalFixture(659);
  const clash = generateWaveyardMusicalFixture(659, "dissonant-vocal");
  const chords = (fixture: typeof coherent): HarmonyEvent[] => fixture.chords.map((chord) => ({
    startMs: chord.startMs,
    endMs: chord.endMs,
    root: chord.root,
    quality: chord.quality,
    confidence: 0.9,
  }));
  const vocalFrames = (fixture: typeof coherent) => fixture.renderedEvents
    .filter((event) => event.role === "vocals" && event.midi !== undefined)
    .flatMap((event) => {
      const frames = [];
      for (let timestampMs = event.startMs; timestampMs < event.startMs + event.durationMs; timestampMs += 100) {
        const midi = event.midi!;
        frames.push({
          timestampMs,
          frequencyHz: 440 * 2 ** ((midi - 69) / 12),
          midiFloat: midi,
          nearestMidiNote: midi,
          confidence: 0.95,
          voiced: true,
        });
      }
      return frames;
    })
    .sort((left, right) => left.timestampMs - right.timestampMs);
  const fit = (fixture: typeof coherent) => scoreVocalChordToneFit({
    vocalFrames: vocalFrames(fixture),
    bedChords: chords(fixture),
    donorStartMs: 0,
    donorEndMs: fixture.durationMs,
    bedStartMs: 0,
    bedEndMs: fixture.durationMs,
    stretchRatio: 1,
    pitchShiftSemitones: 0,
  });

  const coherentFit = fit(coherent);
  const clashFit = fit(clash);
  assert.ok(coherentFit, "the whole generated vocal passage should have measurable chord coverage");
  assert.ok(clashFit, "the deliberately clashing passage should remain measurable");
  assert.ok(coherentFit.similarity > clashFit.similarity);
  assert.ok(coherentFit.similarity >= 0.95);
  assert.ok(clashFit.similarity <= 0.05);
});

test("the existing harmonic candidate scorer reports generated whole-song evidence without implying acceptance", () => {
  const fixture = generateWaveyardMusicalFixture(659);
  const report = evaluateMusicalFixture(fixture);
  assert.equal(report.offlineHarmonicCandidate.engine, "waveyard-multires-overtone-context-candidate");
  assert.equal(report.offlineHarmonicCandidate.metrics.referenceCoverageFraction, 1);
  assert.ok(report.offlineHarmonicCandidate.metrics.chord, "known construction truth must produce a machine-readable chord score");
  assert.equal(report.offlineHarmonicCandidate.promotionEligible, false);
  assert.equal(report.existingMashupHarmonyScorer.status, "expected-result");
});
