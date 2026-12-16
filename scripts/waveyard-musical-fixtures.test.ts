import assert from "node:assert/strict";
import test from "node:test";

import { decodeWav16, encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import {
  MUSICAL_FIXTURE_ROLES,
  generateWaveyardMusicalFixture,
  serializableFixtureTruth,
} from "./waveyard-musical-fixtures.ts";

test("seeded multistem demo is reproducible and carries exact musical truth", () => {
  const first = generateWaveyardMusicalFixture(659);
  const second = generateWaveyardMusicalFixture(659);
  assert.equal(first.quality.status, "coherent");
  assert.equal(first.key, second.key);
  assert.equal(first.bpm, second.bpm);
  assert.deepEqual(first.chords, second.chords);
  assert.deepEqual(first.renderedEvents, second.renderedEvents);
  assert.deepEqual(first.stems.vocals, second.stems.vocals);
  assert.deepEqual(first.stems.drums, second.stems.drums);
  assert.deepEqual(first.sections.map(({ label, startMs, endMs }) => ({ label, startMs, endMs })),
    ["intro", "verse", "chorus", "outro"].map((label, index) => ({
      label,
      startMs: first.sections[index]!.startMs,
      endMs: first.sections[index]!.endMs,
    })));
  assert.deepEqual(Object.keys(first.stems).sort(), [...MUSICAL_FIXTURE_ROLES].sort());
  assert.equal(first.beatGridMs.length, 32);
  assert.equal(first.downbeatGridMs.length, 8);
  assert.equal(first.expectedEvents.length, first.renderedEvents.length);
  assert.equal(serializableFixtureTruth(first).evidenceScope.startsWith("Deterministic synthetic"), true);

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
});

test("whole-passage gates catch deliberately introduced musical defects", () => {
  const cases = [
    { defect: "late-drums" as const, dimension: "timing" as const },
    { defect: "late-vocal-entry" as const, dimension: "phraseEntry" as const },
    { defect: "dissonant-vocal" as const, dimension: "melodyHarmony" as const },
    { defect: "misassigned-vocal" as const, dimension: "roleAssignment" as const },
    { defect: "random-pitched-tone" as const, dimension: "unexpectedPitchedContent" as const },
    { defect: "masked-vocal" as const, dimension: "vocalMasking" as const },
    { defect: "broken-section" as const, dimension: "sectionTransitions" as const },
  ];
  for (const scenario of cases) {
    const fixture = generateWaveyardMusicalFixture(659, scenario.defect);
    assert.equal(fixture.quality.status, "incoherent", scenario.defect);
    assert.equal(fixture.quality.dimensions[scenario.dimension].status, "fail", scenario.defect);
    assert.ok(fixture.quality.dimensions[scenario.dimension].evidence.length > 0);
    assert.equal(fixture.quality.dimensions[scenario.dimension].confidence, 1);
  }
});
