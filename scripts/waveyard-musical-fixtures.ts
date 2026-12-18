/**
 * Deterministic, exact-truth multistem audio for Waveyard quality-lab tests.
 *
 * These fixtures calibrate musical gates; they are not realistic song
 * acceptance or evidence that the production analyzer recognizes the truth.
 * Generate assets only into generated-artifacts:
 *
 *   pnpm --filter @workspace/scripts exec tsx ./waveyard-musical-fixtures.ts \
 *     --out generated-artifacts/waveyard-quality-lab-fixtures --seed=659
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  encodeWav16,
  renderNotes,
  type NoteEvent,
  type SynthInstrument,
} from "../lib/arena/src/lib/waveyard/mixer/synth.ts";

export const MUSICAL_FIXTURE_ROLES = ["vocals", "drums", "bass", "other"] as const;
export type MusicalFixtureRole = (typeof MUSICAL_FIXTURE_ROLES)[number];
export const MUSICAL_FIXTURE_DEFECTS = [
  "none",
  "late-drums",
  "phase-drift",
  "late-vocal-entry",
  "dissonant-vocal",
  "misassigned-vocal",
  "random-pitched-tone",
  "masked-vocal",
  "broken-section",
] as const;
export type MusicalFixtureDefect = (typeof MUSICAL_FIXTURE_DEFECTS)[number];

const SAMPLE_RATE = 22_050;
const BARS = 8;
const BEATS_PER_BAR = 4;
const PITCH_CLASSES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];
const SECTION_BAR_PATTERNS = [
  [2, 2, 2, 2],
  [1, 3, 2, 2],
  [2, 1, 3, 2],
  [1, 2, 3, 2],
] as const;
const DRUM_GROOVES = [
  {
    id: "straight-backbeat",
    hits: [
      { kind: "kick", beatOffset: 0, duration: 0.18 },
      { kind: "kick", beatOffset: 2, duration: 0.18 },
      { kind: "snare", beatOffset: 1, duration: 0.16 },
      { kind: "snare", beatOffset: 3, duration: 0.16 },
      ...Array.from({ length: 8 }, (_, index) => ({ kind: "hat" as const, beatOffset: index / 2, duration: 0.07 })),
    ],
  },
  {
    id: "half-time",
    hits: [
      { kind: "kick", beatOffset: 0, duration: 0.2 },
      { kind: "kick", beatOffset: 2.75, duration: 0.16 },
      { kind: "snare", beatOffset: 2, duration: 0.18 },
      ...Array.from({ length: 8 }, (_, index) => ({ kind: "hat" as const, beatOffset: index / 2, duration: 0.06 })),
    ],
  },
  {
    id: "syncopated-break",
    hits: [
      { kind: "kick", beatOffset: 0, duration: 0.18 },
      { kind: "kick", beatOffset: 1.5, duration: 0.15 },
      { kind: "kick", beatOffset: 2.75, duration: 0.16 },
      { kind: "snare", beatOffset: 1, duration: 0.15 },
      { kind: "snare", beatOffset: 3.5, duration: 0.16 },
      ...[0.5, 1.25, 2, 2.5, 3, 3.25, 3.75].map((beatOffset) => ({
        kind: "hat" as const,
        beatOffset,
        duration: 0.06,
      })),
    ],
  },
] as const;
export type FixtureGroovePattern = (typeof DRUM_GROOVES)[number]["id"];
const PROGRESSIONS = {
  major: [[0, 4, 5, 3], [0, 5, 3, 4], [1, 4, 0, 0]],
  minor: [[0, 5, 2, 6], [0, 3, 6, 5], [1, 6, 4, 5]],
} as const;

export type FixtureMusicalEvent = {
  id: string;
  role: MusicalFixtureRole;
  startMs: number;
  durationMs: number;
  midi?: number;
  drumKind?: "kick" | "snare" | "hat";
};

export type FixtureChord = {
  bar: number;
  startMs: number;
  endMs: number;
  root: string;
  quality: "major" | "minor" | "diminished";
  rootMidi: number;
  midiNotes: [number, number, number];
};

export type FixtureSection = {
  label: "intro" | "verse" | "chorus" | "outro";
  startBeat: number;
  endBeat: number;
  startMs: number;
  endMs: number;
};

export type FixtureDimension = {
  status: "pass" | "fail" | "unavailable";
  value: number | null;
  threshold: number | null;
  confidence: number | null;
  evidence: string;
};

export type MusicalFixtureQuality = {
  status: "coherent" | "incoherent" | "unavailable";
  dimensions: {
    timing: FixtureDimension;
    localPhaseDrift: FixtureDimension;
    melodyHarmony: FixtureDimension;
    vocalPhrase: FixtureDimension;
    phraseEntry: FixtureDimension;
    roleAssignment: FixtureDimension;
    unexpectedPitchedContent: FixtureDimension;
    sectionTransitions: FixtureDimension;
    vocalMasking: FixtureDimension;
  };
};

export type WaveyardMusicalFixture = {
  schemaVersion: 1;
  seed: number;
  defect: MusicalFixtureDefect;
  sampleRate: number;
  bpm: number;
  key: string;
  groovePatternId: FixtureGroovePattern;
  sectionBarLengths: number[];
  otherInstrument: Exclude<SynthInstrument, "choir" | "sub-bass">;
  durationMs: number;
  beatGridMs: number[];
  downbeatGridMs: number[];
  expectedSections: FixtureSection[];
  sections: FixtureSection[];
  vocalPhrases: Array<{ startMs: number; endMs: number }>;
  chords: FixtureChord[];
  expectedEvents: FixtureMusicalEvent[];
  renderedEvents: FixtureMusicalEvent[];
  stemOrigins: Record<MusicalFixtureRole, MusicalFixtureRole>;
  stems: Record<MusicalFixtureRole, Float32Array>;
  constructionChecks: MusicalFixtureQuality;
  quality: MusicalFixtureQuality;
};

function makeRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

function db(value: number): number {
  return 20 * Math.log10(Math.max(value, 1e-12));
}

function rmsInIntervals(samples: Float32Array, intervals: readonly { startMs: number; endMs: number }[]): number {
  let energy = 0;
  let count = 0;
  for (const interval of intervals) {
    const start = Math.max(0, Math.floor((interval.startMs / 1000) * SAMPLE_RATE));
    const end = Math.min(samples.length / 2, Math.ceil((interval.endMs / 1000) * SAMPLE_RATE));
    for (let frame = start; frame < end; frame += 1) {
      const left = samples[frame * 2]!;
      const right = samples[frame * 2 + 1]!;
      energy += left * left + right * right;
      count += 2;
    }
  }
  return Math.sqrt(energy / Math.max(1, count));
}

function sumStems(stems: Record<MusicalFixtureRole, Float32Array>): Float32Array {
  const length = stems.vocals.length;
  const mix = new Float32Array(length);
  for (const role of MUSICAL_FIXTURE_ROLES) {
    const stem = stems[role];
    for (let index = 0; index < length; index += 1) mix[index] += stem[index]!;
  }
  return mix;
}

function makeDrumStem(
  hits: readonly FixtureMusicalEvent[],
  durationSeconds: number,
  seed: number,
): Float32Array {
  const frames = Math.round(durationSeconds * SAMPLE_RATE);
  const out = new Float32Array(frames * 2);
  const random = makeRandom(seed ^ 0x6d2b79f5);
  for (const hit of hits) {
    const start = Math.round((hit.startMs / 1000) * SAMPLE_RATE);
    const length = Math.min(
      frames - start,
      Math.max(1, Math.round((hit.durationMs / 1000) * SAMPLE_RATE)),
    );
    if (start < 0 || start >= frames || length <= 0) continue;
    let previousNoise = 0;
    for (let offset = 0; offset < length; offset += 1) {
      const t = offset / SAMPLE_RATE;
      const envelope = Math.exp(-t * (hit.drumKind === "hat" ? 65 : hit.drumKind === "snare" ? 30 : 18));
      let value: number;
      if (hit.drumKind === "kick") {
        const frequency = 105 - 48 * Math.min(1, t / 0.12);
        value = Math.sin(2 * Math.PI * frequency * t) * envelope * 0.34;
      } else {
        const noise = random() * 2 - 1;
        value = hit.drumKind === "snare"
          ? (noise * 0.18 + Math.sin(2 * Math.PI * 190 * t) * 0.12) * envelope
          : (noise - previousNoise * 0.82) * envelope * 0.13;
        previousNoise = noise;
      }
      const frame = start + offset;
      out[frame * 2] += value;
      out[frame * 2 + 1] += value * 0.91;
    }
  }
  return out;
}

function dimension(
  status: FixtureDimension["status"],
  value: number | null,
  threshold: number | null,
  evidence: string,
): FixtureDimension {
  return { status, value, threshold, confidence: 1, evidence };
}

function evaluateFixture(
  input: Pick<WaveyardMusicalFixture,
    "beatGridMs" | "expectedSections" | "sections" | "vocalPhrases" | "chords" | "expectedEvents" | "renderedEvents" | "stemOrigins" | "stems">,
): MusicalFixtureQuality {
  const renderedById = new Map(input.renderedEvents.map((event) => [event.id, event]));
  const timingErrors = [...input.expectedEvents].map((expected) => {
    const actual = renderedById.get(expected.id);
    return actual ? Math.abs(actual.startMs - expected.startMs) : Infinity;
  });
  const timingCoverage = input.expectedEvents.length
    ? timingErrors.filter((error) => error <= 20).length / input.expectedEvents.length
    : null;
  const timing = timingCoverage === null
    ? dimension("unavailable", null, null, "No construction-truth events were supplied.")
    : dimension(timingCoverage >= 0.98 ? "pass" : "fail", timingCoverage, 0.98,
      "Fraction of whole-passage events within 20 ms of their exact construction-truth onset.");

  const drumPhaseOffsets = input.expectedEvents
    .filter((event) => event.drumKind !== undefined)
    .map((expected) => {
      const actual = renderedById.get(expected.id);
      return actual ? actual.startMs - expected.startMs : null;
    })
    .filter((offset): offset is number => offset !== null);
  const midpoint = Math.floor(drumPhaseOffsets.length / 2);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const phaseDriftMs = drumPhaseOffsets.length >= 2
    ? Math.abs(mean(drumPhaseOffsets.slice(midpoint)) - mean(drumPhaseOffsets.slice(0, midpoint)))
    : null;
  const localPhaseDrift = phaseDriftMs === null
    ? dimension("unavailable", null, null, "Fewer than two drum onsets have construction-truth timing.")
    : dimension(phaseDriftMs <= 20 ? "pass" : "fail", phaseDriftMs, 20,
      "Difference between early- and late-passage median phase offset for exact drum onsets; constant latency is not counted as drift.");

  const vocalNotes = input.renderedEvents.filter((event) => event.role === "vocals" && event.midi !== undefined);
  let harmonicMatches = 0;
  for (const note of vocalNotes) {
    const middle = note.startMs + note.durationMs / 2;
    const chord = input.chords.find((candidate) => candidate.startMs <= middle && middle < candidate.endMs);
    if (chord && chord.midiNotes.some((midi) => ((midi % 12) + 12) % 12 === ((note.midi! % 12) + 12) % 12)) {
      harmonicMatches += 1;
    }
  }
  const harmonyFit = vocalNotes.length ? harmonicMatches / vocalNotes.length : null;
  const melodyHarmony = harmonyFit === null
    ? dimension("unavailable", null, null, "No vocal note truth was supplied.")
    : dimension(harmonyFit >= 0.9 ? "pass" : "fail", harmonyFit, 0.9,
      "Fraction of generated vocal notes landing on the active bar chord's triad tones.");

  const vocalInsidePhrase = vocalNotes.filter((note) => input.vocalPhrases.some((phrase) =>
    note.startMs >= phrase.startMs && note.startMs + note.durationMs <= phrase.endMs,
  )).length;
  const phraseFit = vocalNotes.length ? vocalInsidePhrase / vocalNotes.length : null;
  const vocalPhrase = phraseFit === null
    ? dimension("unavailable", null, null, "No vocal notes or phrase intervals were supplied.")
    : dimension(phraseFit === 1 ? "pass" : "fail", phraseFit, 1,
      "Fraction of vocal notes fully contained in the declared whole-passage vocal phrases.");

  const phraseEntryErrors = input.vocalPhrases.flatMap((phrase) => {
    const expected = input.expectedEvents
      .filter((event) => event.role === "vocals" && event.startMs >= phrase.startMs && event.startMs < phrase.endMs)
      .sort((left, right) => left.startMs - right.startMs)[0];
    if (!expected) return [];
    const actual = renderedById.get(expected.id);
    return actual ? [Math.abs(actual.startMs - expected.startMs)] : [Number.POSITIVE_INFINITY];
  });
  const phraseEntryFit = phraseEntryErrors.length
    ? phraseEntryErrors.filter((error) => error <= 20).length / phraseEntryErrors.length
    : null;
  const phraseEntry = phraseEntryFit === null
    ? dimension("unavailable", null, null, "No generated vocal phrase entry events were available.")
    : dimension(phraseEntryFit === 1 ? "pass" : "fail", phraseEntryFit, 1,
      "Fraction of vocal phrase starts whose first note is within 20 ms of its exact construction-truth entry.");

  const roleFit = MUSICAL_FIXTURE_ROLES.filter((role) => input.stemOrigins[role] === role).length / MUSICAL_FIXTURE_ROLES.length;
  const roleAssignment = dimension(roleFit === 1 ? "pass" : "fail", roleFit, 1,
    "Fraction of rendered stem channels whose origin role matches the required arrangement role.");

  const expectedPitchedEvents = new Map(input.expectedEvents
    .filter((event) => event.midi !== undefined)
    .map((event) => [event.id, event]));
  const renderedPitchedEvents = input.renderedEvents.filter((event) => event.midi !== undefined);
  const unexpectedPitchCount = renderedPitchedEvents.filter((event) => {
    const expected = expectedPitchedEvents.get(event.id);
    return !expected || expected.midi !== event.midi || expected.role !== event.role;
  }).length;
  const unexpectedPitchRatio = renderedPitchedEvents.length
    ? unexpectedPitchCount / renderedPitchedEvents.length
    : null;
  const unexpectedPitchedContent = unexpectedPitchRatio === null
    ? dimension("unavailable", null, null, "No rendered pitches or construction truth were available.")
    : dimension(unexpectedPitchRatio === 0 ? "pass" : "fail", unexpectedPitchRatio, 0,
      "Fraction of rendered pitches without an exact source-note and role counterpart.");

  const expectedBoundaries = input.expectedSections.slice(1).map((section) => section.startMs);
  const actualBoundaries = input.sections.slice(1).map((section) => section.startMs);
  const boundaryFit = expectedBoundaries.length
    ? expectedBoundaries.filter((time, index) => Math.abs(time - actualBoundaries[index]!) <= 20).length / expectedBoundaries.length
    : null;
  const sectionTransitions = boundaryFit === null
    ? dimension("unavailable", null, null, "No section-transition truth was supplied.")
    : dimension(boundaryFit === 1 ? "pass" : "fail", boundaryFit, 1,
      "Fraction of whole-song section transitions on their exact bar boundary.");

  const activeIntervals = vocalNotes.map((note) => ({ startMs: note.startMs, endMs: note.startMs + note.durationMs }));
  const vocalRms = rmsInIntervals(input.stems.vocals, activeIntervals);
  const bed = new Float32Array(input.stems.vocals.length);
  for (const role of ["drums", "bass", "other"] as const) {
    for (let index = 0; index < bed.length; index += 1) bed[index] += input.stems[role][index]!;
  }
  const bedRms = rmsInIntervals(bed, activeIntervals);
  const vocalToBedDb = activeIntervals.length ? db(vocalRms / Math.max(bedRms, 1e-12)) : null;
  const vocalMasking = vocalToBedDb === null
    ? dimension("unavailable", null, null, "No vocal phrase audio was available for a masking estimate.")
    : dimension(vocalToBedDb >= -30 ? "pass" : "fail", vocalToBedDb, -30,
      "Vocal-to-accompaniment RMS during generated vocal note intervals; this permissive synthetic-fixture threshold only distinguishes the injected masking fault and is not a mix target.");

  const dimensions = { timing, localPhaseDrift, melodyHarmony, vocalPhrase, phraseEntry, roleAssignment, unexpectedPitchedContent, sectionTransitions, vocalMasking };
  const statuses = Object.values(dimensions).map((result) => result.status);
  return {
    status: statuses.includes("unavailable") ? "unavailable"
      : statuses.includes("fail") ? "incoherent"
        : "coherent",
    dimensions,
  };
}

export function generateWaveyardMusicalFixture(
  seed: number,
  defect: MusicalFixtureDefect = "none",
  matchHarmonyTo?: Pick<WaveyardMusicalFixture, "bpm" | "key" | "chords" | "sectionBarLengths">,
  tempoOverride?: number,
): WaveyardMusicalFixture {
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0x7fffffff, "seed must be a non-negative 31-bit integer");
  assert.ok((MUSICAL_FIXTURE_DEFECTS as readonly string[]).includes(defect), "unsupported fixture defect");
  const random = makeRandom(seed);
  const matchedKey = matchHarmonyTo?.key.split(" ");
  const matchedRootPc = matchedKey ? PITCH_CLASSES.indexOf(matchedKey[0]!) : -1;
  assert.ok(!matchHarmonyTo || (matchedRootPc >= 0 && (matchedKey?.[1] === "major" || matchedKey?.[1] === "minor")),
    "matched fixture must carry a supported key and mode");
  const rootPc = matchHarmonyTo ? matchedRootPc : Math.floor(random() * 12);
  const mode = matchHarmonyTo ? matchedKey![1] as "major" | "minor" : random() < 0.5 ? "major" : "minor";
  const scale = mode === "major" ? MAJOR_SCALE : MINOR_SCALE;
  const progression = PROGRESSIONS[mode][Math.floor(random() * PROGRESSIONS[mode].length)]!;
  const bpm = tempoOverride ?? matchHarmonyTo?.bpm ?? 92 + Math.floor(random() * 37);
  assert.ok(Number.isFinite(bpm) && bpm >= 60 && bpm <= 180, "tempo must stay in the supported 60–180 BPM range");
  const beatMs = 60_000 / bpm;
  const totalBeats = BARS * BEATS_PER_BAR;
  const durationMs = Math.round(totalBeats * beatMs);
  const durationSeconds = durationMs / 1000;
  const groove = DRUM_GROOVES[seed % DRUM_GROOVES.length]!;
  const sectionBarLengths = matchHarmonyTo
    ? [...matchHarmonyTo.sectionBarLengths]
    : [...SECTION_BAR_PATTERNS[seed % SECTION_BAR_PATTERNS.length]!];
  assert.ok(sectionBarLengths.length === 4 && sectionBarLengths.every((bars) => Number.isInteger(bars) && bars > 0)
    && sectionBarLengths.reduce((sum, bars) => sum + bars, 0) === BARS,
  "section pattern must contain four positive lengths summing to the fixture's eight bars");
  const beatGridMs = Array.from({ length: totalBeats }, (_, beat) => Math.round(beat * beatMs));
  const downbeatGridMs = Array.from({ length: BARS }, (_, bar) => Math.round(bar * BEATS_PER_BAR * beatMs));
  const sectionLabels = ["intro", "verse", "chorus", "outro"] as const;
  let sectionCursorBar = 0;
  const sections: FixtureSection[] = sectionLabels.map((label, index) => {
    const startBeat = sectionCursorBar * BEATS_PER_BAR;
    sectionCursorBar += sectionBarLengths[index]!;
    const endBeat = sectionCursorBar * BEATS_PER_BAR;
    return {
      label,
      startBeat,
      endBeat,
      startMs: Math.round(startBeat * beatMs),
      endMs: Math.round(endBeat * beatMs),
    };
  });
  const expectedSections = sections;
  const vocalPhrases = sections
    .filter((section) => section.label !== "intro")
    .map((section) => ({ startMs: section.startMs, endMs: section.endMs }));

  const chords: FixtureChord[] = [];
  const expectedEvents: FixtureMusicalEvent[] = [];
  const renderedEvents: FixtureMusicalEvent[] = [];
  const vocalNotes: NoteEvent[] = [];
  const bassNotes: NoteEvent[] = [];
  const otherNotes: NoteEvent[] = [];
  const expectedDrums: FixtureMusicalEvent[] = [];
  const renderedDrums: FixtureMusicalEvent[] = [];
  const firstVocalEventBySection = new Set<string>();

  for (let bar = 0; bar < BARS; bar += 1) {
    const degree = progression[bar % progression.length]!;
    const chordDegrees = [degree, (degree + 2) % 7, (degree + 4) % 7];
    const rootDegreeMidi = 48 + rootPc + scale[degree]!;
    const chordMidis = chordDegrees.map((chordDegree, index) => {
      let midi = 48 + rootPc + scale[chordDegree]!;
      if (index > 0 && midi <= rootDegreeMidi) midi += 12;
      return midi;
    }) as [number, number, number];
    const normalizedChord = matchHarmonyTo?.chords[bar]?.midiNotes ?? chordMidis;
    const startMs = Math.round(bar * BEATS_PER_BAR * beatMs);
    const endMs = Math.round((bar + 1) * BEATS_PER_BAR * beatMs);
    const thirdInterval = (normalizedChord[1] - normalizedChord[0]) % 12;
    const fifthInterval = (normalizedChord[2] - normalizedChord[0]) % 12;
    const quality = thirdInterval === 4 && fifthInterval === 7 ? "major"
      : thirdInterval === 3 && fifthInterval === 7 ? "minor"
        : "diminished";
    chords.push({
      bar,
      startMs,
      endMs,
      root: PITCH_CLASSES[((normalizedChord[0] % 12) + 12) % 12]!,
      quality,
      rootMidi: normalizedChord[0],
      midiNotes: normalizedChord,
    });

    const barStartBeat = bar * BEATS_PER_BAR;
    const bassPattern = [normalizedChord[0] - 24, normalizedChord[2] - 24];
    for (const [hitIndex, offset] of [0, 2].entries()) {
      const startBeat = barStartBeat + offset;
      const event: FixtureMusicalEvent = {
        id: `bass-${bar}-${hitIndex}`,
        role: "bass",
        startMs: Math.round(startBeat * beatMs),
        durationMs: Math.round(beatMs * 1.7),
        midi: bassPattern[hitIndex]!,
      };
      expectedEvents.push(event);
      renderedEvents.push(event);
      bassNotes.push({ startMs: event.startMs, durationMs: event.durationMs, midi: event.midi!, velocity: 0.72 });
    }

    const padNotes = normalizedChord.map((midi, tone) => {
      const event: FixtureMusicalEvent = {
        id: `other-${bar}-${tone}`,
        role: "other",
        startMs,
        durationMs: Math.round(beatMs * 3.8),
        midi: midi + (tone === 2 ? 12 : 0),
      };
      expectedEvents.push(event);
      renderedEvents.push(event);
      return { startMs: event.startMs, durationMs: event.durationMs, midi: event.midi!, velocity: 0.36 };
    });
    otherNotes.push(...padNotes);

    const drumPattern = groove.hits;
    for (const [hitIndex, hit] of drumPattern.entries()) {
      const startBeat = barStartBeat + hit.beatOffset;
      const expected: FixtureMusicalEvent = {
        id: `drums-${bar}-${hitIndex}`,
        role: "drums",
        startMs: Math.round(startBeat * beatMs),
        durationMs: Math.round(beatMs * hit.duration),
        drumKind: hit.kind,
      };
      const phaseOffsetMs = defect === "late-drums"
        ? Math.round(beatMs / 2)
        : defect === "phase-drift"
          ? Math.round((bar / Math.max(1, BARS - 1)) * beatMs * 0.3)
          : 0;
      const actual: FixtureMusicalEvent = phaseOffsetMs
        ? { ...expected, startMs: expected.startMs + phaseOffsetMs }
        : expected;
      expectedDrums.push(expected);
      renderedDrums.push(actual);
    }

    const section = sections.find((item) => barStartBeat >= item.startBeat && barStartBeat < item.endBeat)!;
    if (section.label !== "intro") {
      const chordToneOrder = [0, 1, 2];
      for (let beat = 0; beat < BEATS_PER_BAR; beat += 1) {
        if (random() < 0.18) continue;
        const tone = chordToneOrder[Math.floor(random() * chordToneOrder.length)]!;
        const midi = normalizedChord[tone]! + 12;
        const expected: FixtureMusicalEvent = {
          id: `vocals-${bar}-${beat}`,
          role: "vocals",
          startMs: Math.round((barStartBeat + beat + 0.25) * beatMs),
          durationMs: Math.round(beatMs * 0.72),
          midi,
        };
        const actual: FixtureMusicalEvent = defect === "dissonant-vocal"
          ? { ...expected, midi: midi + 6 }
          : defect === "late-vocal-entry" && !firstVocalEventBySection.has(section.label)
            ? { ...expected, startMs: expected.startMs + Math.round(beatMs * 0.4) }
            : expected;
        firstVocalEventBySection.add(section.label);
        expectedEvents.push(expected);
        renderedEvents.push(actual);
        vocalNotes.push({
          startMs: actual.startMs,
          durationMs: actual.durationMs,
          midi: actual.midi!,
          velocity: 0.76,
        });
      }
    }
  }

  if (defect === "random-pitched-tone") {
    const unexpectedNote: FixtureMusicalEvent = {
      id: "artifact-random-pitched-tone",
      role: "other",
      startMs: Math.round(beatMs * 4),
      durationMs: Math.round(beatMs * 8),
      midi: 94,
    };
    renderedEvents.push(unexpectedNote);
    otherNotes.push({
      startMs: unexpectedNote.startMs,
      durationMs: unexpectedNote.durationMs,
      midi: unexpectedNote.midi!,
      velocity: 0.82,
    });
  }

  const vocals = renderNotes(
    vocalNotes,
    "choir",
    SAMPLE_RATE,
    durationSeconds,
    defect === "masked-vocal" ? 0.018 : 0.3,
  );
  const bass = renderNotes(bassNotes, "sub-bass", SAMPLE_RATE, durationSeconds, 0.48);
  const otherInstrument: Exclude<SynthInstrument, "choir" | "sub-bass"> =
    seed % 3 === 0 ? "strings" : seed % 3 === 1 ? "pad" : "pluck";
  const other = renderNotes(otherNotes, otherInstrument, SAMPLE_RATE, durationSeconds, 0.1);
  const drums = makeDrumStem(renderedDrums, durationSeconds, seed);
  let stems: Record<MusicalFixtureRole, Float32Array> = { vocals, drums, bass, other };
  let stemOrigins: Record<MusicalFixtureRole, MusicalFixtureRole> = {
    vocals: "vocals",
    drums: "drums",
    bass: "bass",
    other: "other",
  };
  if (defect === "misassigned-vocal") {
    stems = { ...stems, vocals: other, other: vocals };
    stemOrigins = { ...stemOrigins, vocals: "other", other: "vocals" };
  }

  let actualSections = sections;
  if (defect === "broken-section") {
    actualSections = sections.map((section, index) => index === 2
      ? { ...section, startMs: section.startMs + Math.round(beatMs / 2), startBeat: section.startBeat + 0.5 }
      : section);
  }

  const fixtureBase = {
    beatGridMs,
    expectedSections,
    sections: actualSections,
    vocalPhrases,
    chords,
    expectedEvents: [...expectedEvents, ...expectedDrums],
    renderedEvents: [...renderedEvents, ...renderedDrums],
    stemOrigins,
    stems,
  };
  const constructionChecks = evaluateFixture(fixtureBase);
  return {
    schemaVersion: 1,
    seed,
    defect,
    sampleRate: SAMPLE_RATE,
    bpm,
    key: `${PITCH_CLASSES[rootPc]} ${mode}`,
    groovePatternId: groove.id,
    sectionBarLengths,
    otherInstrument,
    durationMs,
    beatGridMs,
    downbeatGridMs,
    expectedSections,
    sections: actualSections,
    vocalPhrases,
    chords,
    expectedEvents: fixtureBase.expectedEvents,
    renderedEvents: fixtureBase.renderedEvents,
    stemOrigins,
    stems,
    constructionChecks,
    quality: constructionChecks,
  };
}

export function serializableFixtureTruth(fixture: WaveyardMusicalFixture) {
  return {
    schemaVersion: fixture.schemaVersion,
    fixtureId: `waveyard-seed-${fixture.seed}-${fixture.defect}`,
    seed: fixture.seed,
    defect: fixture.defect,
    sampleRate: fixture.sampleRate,
    bpm: fixture.bpm,
    key: fixture.key,
    groovePatternId: fixture.groovePatternId,
    sectionBarLengths: fixture.sectionBarLengths,
    otherInstrument: fixture.otherInstrument,
    durationMs: fixture.durationMs,
    beatGridMs: fixture.beatGridMs,
    downbeatGridMs: fixture.downbeatGridMs,
    expectedSections: fixture.expectedSections,
    sections: fixture.sections,
    vocalPhrases: fixture.vocalPhrases,
    chords: fixture.chords,
    expectedEvents: fixture.expectedEvents,
    renderedEvents: fixture.renderedEvents,
    stemOrigins: fixture.stemOrigins,
    constructionChecks: fixture.constructionChecks,
    reviewReadiness: {
      status: "blocked",
      blockers: [
        "This fixture run validates generated construction truth only; it does not run production analysis, separation, live swap/restore, Studio render, or export.",
      ],
    },
    evidenceScope: "Deterministic synthetic audio with exact construction truth; calibration fixture only, not real-song quality evidence.",
  };
}

async function main() {
  const outputFlag = process.argv.indexOf("--out");
  const output = outputFlag >= 0 ? process.argv[outputFlag + 1] : undefined;
  if (!output) throw new Error("Pass --out generated-artifacts/<directory> to write fixture audio.");
  const seedArg = process.argv.find((arg) => arg.startsWith("--seed="));
  const seed = seedArg ? Number(seedArg.slice("--seed=".length)) : 659;
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const generatedRoot = resolve(projectRoot, "generated-artifacts");
  const outRoot = resolve(projectRoot, output);
  const relativeOutput = relative(generatedRoot, outRoot);
  if (!relativeOutput || relativeOutput === ".." || relativeOutput.startsWith(`..${sep}`)) {
    throw new Error("Fixture audio must be written under generated-artifacts/.");
  }
  const defects = MUSICAL_FIXTURE_DEFECTS;
  for (const defect of defects) {
    const fixture = generateWaveyardMusicalFixture(seed, defect);
    const directory = resolve(outRoot, defect);
    mkdirSync(directory, { recursive: true });
    for (const role of MUSICAL_FIXTURE_ROLES) {
      writeFileSync(resolve(directory, `${role}.wav`), encodeWav16(fixture.stems[role], fixture.sampleRate));
    }
    writeFileSync(resolve(directory, "truth.json"), `${JSON.stringify(serializableFixtureTruth(fixture), null, 2)}\n`);
    console.log(`${defect}: construction=${fixture.constructionChecks.status}, review=blocked (${Object.entries(fixture.constructionChecks.dimensions).map(([name, result]) => `${name}=${result.status}`).join(", ")})`);
  }
  writeFileSync(resolve(outRoot, "suite.json"), `${JSON.stringify({
    schemaVersion: 1,
    seed,
    fixtures: defects.map((defect) => ({ id: `waveyard-seed-${seed}-${defect}`, defect, path: defect, truthFile: `${defect}/truth.json` })),
  }, null, 2)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
