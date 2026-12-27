import assert from "node:assert/strict";
import test from "node:test";

import { ANALYSIS_PCM_RATE } from "./analysis-engine";
import { matchUpcomingVocalEntry } from "../library/session-logic";
import {
  applyRepeatedPhraseMatches,
  detectRepeatedPhraseMatches,
  labelRepeatedRhythmSections,
  labelSectionEnergyChanges,
  buildPassageFingerprint,
  buildStemActivityProfile,
  detectStemActivityBoundaryChanges,
  detectVocalActivityBoundaryChanges,
  desktopSectionCandidates,
  measureVocalEntryBed,
  passageStemActivityEvidence,
  sectionEnergyChangeDb,
} from "./section-rhythm";
import type { StemActivityProfile } from "./section-rhythm";
import { normalizeSourceSections, sessionSectionDurationMs, sourceSectionsAreValid } from "../types/source-sections";
import { parsePassageFingerprint } from "../types/passage-compatibility";

const beatGridMs = Array.from({ length: 33 }, (_, index) => index * 500);
const frameMs = 10;

function addPulse(envelope: Float32Array, beatIndex: number, subdivision: number, strength = 1) {
  const timeMs = beatGridMs[beatIndex] + subdivision * 125 + 25;
  envelope[Math.floor(timeMs / frameMs)] = strength;
}

function candidates() {
  return [
    { startBeatIndex: 0, endBeatIndex: 8, label: "section", labelConfidence: 0, structuralConfidence: 0.8 },
    { startBeatIndex: 8, endBeatIndex: 16, label: "section", labelConfidence: 0, structuralConfidence: 0.8 },
    { startBeatIndex: 16, endBeatIndex: 24, label: "section", labelConfidence: 0, structuralConfidence: 0.8 },
  ];
}

test("vocal entry backing measurement handles 77.1 BPM and retains 120 BPM support", () => {
  const measureAtBpm = (bpm: number) => {
    const grid = Array.from({ length: 9 }, (_, beat) => beat * 60_000 / bpm);
    const sampleCount = Math.ceil(grid[8]! * ANALYSIS_PCM_RATE / 1000);
    const voice = new Float32Array(sampleCount);
    const source = new Float32Array(sampleCount);
    for (let sample = 0; sample < sampleCount; sample++) {
      const time = sample / ANALYSIS_PCM_RATE;
      voice[sample] = 0.2 * Math.sin(2 * Math.PI * 440 * time);
      source[sample] = voice[sample]! + 0.16 * Math.sin(2 * Math.PI * 110 * time);
    }
    return measureVocalEntryBed(source, voice, grid, 0);
  };

  for (const bpm of [77.1, 120]) {
    const bed = measureAtBpm(bpm);
    assert.ok(bed, `${bpm} BPM backing is measured`);
    assert.equal(bed.energy.length, 32);
    assert.ok(bed.energy.every((value) => Number.isFinite(value) && value >= 0 && value <= 1));
    assert.equal(bed.chroma.length, 48);
    assert.ok(bed.chroma.every(Number.isFinite));
  }
});

test("session uses measured PCM extent without rounding or trusting inconsistent boundaries", () => {
  const grid = Array.from({ length: 16 }, (_, i) => i * 600);
  const provenance = { sourceChecksumSha256: "a".repeat(64), analysisEngine: "test", analysisEngineVersion: "1" };
  for (const duration of [9400, 9600]) {
    const pcm = new Float32Array(ANALYSIS_PCM_RATE * duration / 1000);
    const sections = normalizeSourceSections([0, 8].map((startBeatIndex) => ({
      startBeatIndex, endBeatIndex: startBeatIndex + 8, label: "part", labelConfidence: 0, structuralConfidence: 0.7,
      passageFingerprint: buildPassageFingerprint({
        ...provenance, startBeatIndex, endBeatIndex: startBeatIndex + 8, beatGridMs: grid,
        beatConfidence: 0.8, envelope: new Float32Array(1000), frameMs, pcm,
      }),
    })), grid, provenance, ({ sectionIndex }) => String(sectionIndex), duration);
    const seconds = Math.round(duration / 1000);
    assert.equal(sections.length, 2);
    assert.equal(sessionSectionDurationMs(sections, seconds), duration);
    assert.equal(sourceSectionsAreValid(sections, grid, sessionSectionDurationMs(sections, seconds)), true);
    assert.equal(sessionSectionDurationMs(sections, seconds + 1), (seconds + 1) * 1000);
    sections[1]!.endMs--;
    assert.equal(sourceSectionsAreValid(sections, grid, sessionSectionDurationMs(sections, seconds)), false);
    sections[1]!.passageFingerprint!.decodedDurationMs = duration - 1;
    assert.equal(sessionSectionDurationMs(sections, seconds), seconds * 1000);
    delete sections[1]!.passageFingerprint!.decodedDurationMs;
    assert.equal(sessionSectionDurationMs(sections, seconds), seconds * 1000);
  }
});

function chordTrack() {
  const pcm = new Float32Array(ANALYSIS_PCM_RATE * 12);
  const progressions = [
    [[261.63, 329.63, 392], [174.61, 220, 261.63], [196, 246.94, 293.66], [261.63, 329.63, 392]],
    [[185, 233.08, 277.18], [246.94, 311.13, 370], [277.18, 349.23, 415.3], [185, 233.08, 277.18]],
    [[261.63, 329.63, 392], [174.61, 220, 261.63], [196, 246.94, 293.66], [261.63, 329.63, 392]],
  ];
  const samplesPerBin = ANALYSIS_PCM_RATE;
  progressions.forEach((progression, binIndex) => {
    progression.forEach((frequencies, chordIndex) => {
      const sectionIndex = binIndex;
      const start = (sectionIndex * 4 + chordIndex) * samplesPerBin;
      const end = Math.min(pcm.length, start + samplesPerBin);
      for (let sample = start; sample < end; sample += 1) {
        const seconds = sample / ANALYSIS_PCM_RATE;
        pcm[sample] = frequencies.reduce(
          (sum, frequency) => sum + Math.sin(2 * Math.PI * frequency * seconds),
          0,
        ) * 0.035;
      }
    });
  });
  return pcm;
}

test("local structure analysis groups repeated rhythmic phrases without calling them verse or chorus", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 16]) {
    for (let beat = 0; beat < 8; beat += 1) {
      addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
    }
  }
  for (let beat = 8; beat < 16; beat += 1) addPulse(envelope, beat, 1);

  const result = labelRepeatedRhythmSections(candidates(), beatGridMs, envelope, frameMs);

  assert.equal(result[0].label, "rhythm-repeat-a");
  assert.equal(result[2].label, "rhythm-repeat-a");
  assert.equal(result[1].label, "section");
  assert.ok(result[0].labelConfidence >= 0.92);
  assert.equal(result[0].structuralConfidence, 0.8);
});

test("combined rhythm and harmonic evidence labels a repeated audio pattern, not a verse or chorus", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 8, 16]) {
    for (let beat = 0; beat < 8; beat += 1) addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
  }

  const result = labelRepeatedRhythmSections(candidates(), beatGridMs, envelope, frameMs, chordTrack());

  assert.equal(result[0].label, "pattern-repeat-a");
  assert.equal(result[2].label, "pattern-repeat-a");
  assert.equal(result[1].label, "section");
  assert.ok(result[0].labelConfidence >= 0.92);
  assert.doesNotMatch(result[0].label, /verse|chorus/i);
});

test("repeated vocal activity strengthens an audio-pattern label without claiming repeated lyrics or chorus", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 8, 16]) {
    for (let beat = 0; beat < 8; beat += 1) addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
  }
  const repeatedContour = [
    { startMs: 100, endMs: 480, confidence: 0.9 },
    { startMs: 2_100, endMs: 2_480, confidence: 0.9 },
    { startMs: 8_100, endMs: 8_480, confidence: 0.9 },
    { startMs: 10_100, endMs: 10_480, confidence: 0.9 },
  ];

  const result = labelRepeatedRhythmSections(
    candidates(),
    beatGridMs,
    envelope,
    frameMs,
    chordTrack(),
    repeatedContour,
  );

  assert.equal(result[0].label, "vocal-pattern-repeat-a");
  assert.equal(result[2].label, "vocal-pattern-repeat-a");
  assert.equal(result[1].label, "section");
  assert.doesNotMatch(result[0].label, /lyrics|verse|chorus/i);
});

test("different vocal activity keeps the measured rhythm-and-chroma pattern label", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 8, 16]) {
    for (let beat = 0; beat < 8; beat += 1) addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
  }
  const result = labelRepeatedRhythmSections(
    candidates(),
    beatGridMs,
    envelope,
    frameMs,
    chordTrack(),
    [
      { startMs: 100, endMs: 480, confidence: 0.9 },
      { startMs: 2_100, endMs: 2_480, confidence: 0.9 },
      { startMs: 8_100, endMs: 8_480, confidence: 0.9 },
      { startMs: 10_100, endMs: 10_480, confidence: 0.9 },
      { startMs: 8_600, endMs: 9_000, confidence: 0.9 },
      { startMs: 9_100, endMs: 9_480, confidence: 0.9 },
      { startMs: 10_600, endMs: 11_000, confidence: 0.9 },
      { startMs: 11_100, endMs: 11_480, confidence: 0.9 },
    ],
  );

  assert.equal(result[0].label, "pattern-repeat-a");
  assert.equal(result[2].label, "pattern-repeat-a");
});

test("live vocal entry follows an upcoming measured phrase across different song clocks", () => {
  function track(beat: number, fault?: "harmony" | "rhythm" | "quiet") {
    const grid = Array.from({ length: 25 }, (_, i) => i * 500);
    const startMs = grid[beat]! + 20;
    const sourceChecksumSha256 = (beat < 10 ? "a" : "b").repeat(64);
    const voicedPhraseIntervals = [{ startMs, endMs: startMs + 3900, confidence: 0.91 }];
    const vocalPcm = Float32Array.from({ length: ANALYSIS_PCM_RATE * 12 }, (_, i) =>
      fault === "quiet" ? 0 : 0.25 * Math.sin(2 * Math.PI * (beat === 4 ? 330 : 440) * i / ANALYSIS_PCM_RATE));
    const pcm = vocalPcm.map((voice, i) => {
      const t = i / ANALYSIS_PCM_RATE - startMs / 1000;
      const note = fault === "harmony" && t >= 2 && t < 3 ? 155.56 : 110;
      const pulse = (t + (fault === "rhythm" ? 0.25 : 0)) % 0.5 < 0.2 ? 0.5 : 0.1;
      return voice + pulse * Math.sin(2 * Math.PI * note * t);
    });
    const fingerprint = buildPassageFingerprint({
      sourceChecksumSha256, startBeatIndex: 0, endBeatIndex: 24, beatGridMs: grid, beatConfidence: 0.82,
      envelope: new Float32Array(1200), frameMs, pcm, vocalPcm,
      vocalActivity: {
        analysisId: "analysis", stemAssetId: "voice", stemChecksumSha256: "c".repeat(64),
        activityIntervals: [], pitchContinuityRuns: voicedPhraseIntervals,
      },
    });
    return {
      beatGridMs: grid, beatConfidence: 0.82, voicedPhraseIntervals,
      sections: [{ sourceChecksumSha256, sectionIndex: 0, startMs: 0, endMs: 12000,
        label: "section", labelConfidence: 0, structuralConfidence: 0.4,
        startBeatIndex: 0, endBeatIndex: 24, passageFingerprint: fingerprint }],
    };
  }
  const a = track(4);
  const b = track(12);
  const match = (donor: typeof b) => matchUpcomingVocalEntry(a, donor, 1000, 12000);
  assert.equal(match(b)?.offsetMs, 4000);

  // Different two-beat dynamics with the same attacks. Raw power similarity
  // is 0.884. Moving just one backbeat must still reject the entire entry.
  function accents(source: typeof a, gains: number[]) {
    const copy = structuredClone(source);
    const activity = copy.sections[0]!.passageFingerprint.vocalActivity;
    assert.ok(activity.status === "measured" && activity.value.entryBeds?.length);
    const bed = activity.value.entryBeds[0]!;
    bed.energy = gains.flatMap((gain) =>
      [1, 0.35, 0.21, 0.12, 0.45, 0.25, 0.19, 0.12].map((v) => v * gain));
    return { copy, bed };
  }
  const steady = accents(a, [1, 1, 1, 1]);
  const varied = accents(b, [0.5, 1, 0.5, 1]);
  const compare = () => matchUpcomingVocalEntry(steady.copy, varied.copy, 1000, 12000);
  assert.equal(compare()?.offsetMs, 4000);
  varied.bed.energy.splice(12, 2, 0.25, 0.45);
  assert.equal(compare(), null, "a misplaced backbeat cannot be averaged away");
  varied.bed.energy.fill(0.2);
  assert.equal(compare(), null, "no measured pulse");

  assert.equal(matchUpcomingVocalEntry(a, b, 2100, 12000), null, "no mid-phrase entry");
  assert.equal(matchUpcomingVocalEntry(a, b, 1000, 9000), null, "donor ends inside phrase");
  for (const fault of ["harmony", "rhythm", "quiet"] as const) assert.equal(match(track(12, fault)), null, fault);
  assert.equal(match({ ...b, beatConfidence: 0.3 }), null);
  assert.equal(match({ ...b, beatGridMs: [] }), null);
  assert.equal(match({ ...b, voicedPhraseIntervals: [] }), null);
  assert.equal(match({ ...b, beatGridMs: b.beatGridMs.map((t, i) => i === 16 ? t + 180 : t) }), null);
  const shifted = { ...b.voicedPhraseIntervals[0]!, startMs: 6120 };
  assert.equal(match({ ...b, voicedPhraseIntervals: [shifted] }), null, "onsets differ despite beat match");
  const stale = structuredClone(b);
  stale.sections[0]!.sourceChecksumSha256 = "d".repeat(64);
  assert.equal(match(stale), null);
  const vocal = b.sections[0]!.passageFingerprint.vocalActivity;
  assert.ok(vocal.status === "measured" && vocal.value.entryBeds);
  vocal.value.entryBeds[0]!.chroma[6] = NaN;
  assert.equal(match(b), null);
  delete vocal.value.entryBeds;
  assert.equal(match(b), null, "old fingerprints without backing measurements abstain");
  const offCadenceRecipient = track(6);
  const offCadenceDonor = track(14);
  const offCadenceFingerprint = offCadenceRecipient.sections[0]!.passageFingerprint;
  assert.ok(offCadenceFingerprint.rollingWindows?.status === "measured");
  if (offCadenceFingerprint.rollingWindows?.status === "measured") {
    assert.ok(!offCadenceFingerprint.rollingWindows.value.some((window) => window.startBeatIndex === 6));
  }
  const offCadenceVocal = offCadenceFingerprint.vocalActivity;
  assert.ok(offCadenceVocal.status === "measured" && offCadenceVocal.value.entryBeds);
  if (offCadenceVocal.status === "measured") {
    assert.ok(offCadenceVocal.value.entryBeds?.some((bed) => bed.startBeatIndex === 6));
  }
  assert.equal(matchUpcomingVocalEntry(offCadenceRecipient, offCadenceDonor, 1100, 12000)?.offsetMs, 4000);
});

test("passage fingerprint persists measured source features and marks unsupported claims unavailable", () => {
  const envelope = new Float32Array(1_700);
  for (let beat = 0; beat < 16; beat += 1) addPulse(envelope, beat, beat % 2 === 0 ? 0 : 2);
  const fingerprint = buildPassageFingerprint({
    sourceChecksumSha256: "a".repeat(64),
    startBeatIndex: 0,
    endBeatIndex: 16,
    beatGridMs: Array.from({ length: 33 }, (_, index) => index * 500),
    beatConfidence: 0.83,
    envelope,
    frameMs,
    pcm: chordTrack(),
  });
  assert.equal(fingerprint.rhythm.status, "measured");
  assert.equal(fingerprint.chroma.status, "measured");
  assert.equal(fingerprint.beatPhase.status, "measured");
  assert.equal(fingerprint.energy.status, "measured");
  assert.equal(fingerprint.downbeatConfidence.status, "unavailable");
  assert.equal(fingerprint.vocalActivity.status, "unavailable");
  assert.equal(fingerprint.instrumentalDensity.status, "unavailable");
  assert.equal(fingerprint.rollingWindows?.status, "measured");
  if (fingerprint.rollingWindows?.status === "measured") {
    assert.deepEqual(fingerprint.rollingWindows.value.map((window) => window.startBeatIndex), [0, 4, 8]);
    assert.ok(fingerprint.rollingWindows.value.every((window) =>
      window.endBeatIndex - window.startBeatIndex === 8
      && window.rhythm.status === "measured"
      && window.chroma.status === "measured",
    ));
  }
  assert.deepEqual(parsePassageFingerprint(fingerprint, {
    sourceChecksumSha256: "a".repeat(64),
    startBeatIndex: 0,
    endBeatIndex: 16,
  }), fingerprint);
});

test("same rhythm with a different harmonic sequence is not promoted to a repeated audio pattern", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 8]) {
    for (let beat = 0; beat < 8; beat += 1) addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
  }

  const result = labelRepeatedRhythmSections(
    candidates().slice(0, 2),
    beatGridMs,
    envelope,
    frameMs,
    chordTrack(),
  );

  assert.ok(result.every((section) => section.label === "rhythm-repeat-a"));
  assert.ok(result.every((section) => !section.label.startsWith("pattern-repeat-")));
});

test("fixed phrase search finds recurrence hidden inside variable novelty sections", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 16]) {
    for (let beat = 0; beat < 8; beat += 1) addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
  }

  const matches = detectRepeatedPhraseMatches(beatGridMs, envelope, frameMs);
  const recurring = matches.filter((match) => match.label === "rhythm-repeat-a");

  assert.deepEqual(
    recurring.map(({ startBeatIndex, endBeatIndex }) => [startBeatIndex, endBeatIndex]),
    [[0, 16], [16, 32]],
  );
  assert.ok(recurring.every((match) => match.labelConfidence >= 0.92));
});

test("longer eight-bar recurrences take precedence over smaller overlapping loops", () => {
  const longBeatGridMs = Array.from({ length: 65 }, (_, index) => index * 500);
  const envelope = new Float32Array(3_300);
  for (const phraseStart of [0, 32]) {
    for (let beat = 0; beat < 32; beat += 1) {
      const subdivisions = beat % 4 === 0 ? [0] : beat % 4 === 2 ? [2] : beat % 8 === 6 ? [1, 3] : [];
      for (const subdivision of subdivisions) {
        const timeMs = longBeatGridMs[phraseStart + beat]! + subdivision * 125 + 25;
        envelope[Math.floor(timeMs / frameMs)] = 1;
      }
    }
  }

  const matches = detectRepeatedPhraseMatches(longBeatGridMs, envelope, frameMs);

  assert.deepEqual(
    matches.filter((match) => match.label === "rhythm-repeat-a")
      .map(({ startBeatIndex, endBeatIndex }) => [startBeatIndex, endBeatIndex]),
    [[0, 32], [32, 64]],
  );
});

test("fixed phrase search requires chroma agreement before using a pattern label", () => {
  const envelope = new Float32Array(1_700);
  for (const startBeat of [0, 8]) {
    for (let beat = 0; beat < 8; beat += 1) addPulse(envelope, startBeat + beat, beat % 2 === 0 ? 0 : 2);
  }

  const matches = detectRepeatedPhraseMatches(beatGridMs, envelope, frameMs, chordTrack());

  assert.ok(matches.length >= 2);
  assert.ok(matches.every((match) => match.label.startsWith("rhythm-repeat-")));
});

test("phrase matches split existing sections without overlapping or inventing semantic roles", () => {
  const splitCandidates = [
    { startBeatIndex: 0, endBeatIndex: 4, label: "section", labelConfidence: 0, structuralConfidence: 0.8 },
    { startBeatIndex: 4, endBeatIndex: 8, label: "section", labelConfidence: 0, structuralConfidence: 0.7 },
    { startBeatIndex: 8, endBeatIndex: 16, label: "section", labelConfidence: 0, structuralConfidence: 0.9 },
    { startBeatIndex: 16, endBeatIndex: 20, label: "section", labelConfidence: 0, structuralConfidence: 0.85 },
    { startBeatIndex: 20, endBeatIndex: 24, label: "section", labelConfidence: 0, structuralConfidence: 0.75 },
  ];
  const result = applyRepeatedPhraseMatches(splitCandidates, [
    { startBeatIndex: 0, endBeatIndex: 8, label: "pattern-repeat-a", labelConfidence: 0.96 },
    { startBeatIndex: 16, endBeatIndex: 24, label: "pattern-repeat-a", labelConfidence: 0.95 },
  ]);

  assert.deepEqual(
    result.map(({ startBeatIndex, endBeatIndex, label }) => [startBeatIndex, endBeatIndex, label]),
    [
      [0, 8, "pattern-repeat-a"],
      [8, 16, "section"],
      [16, 24, "pattern-repeat-a"],
    ],
  );
  assert.equal(result[0]?.structuralConfidence, 0.7);
  assert.equal(result[0]?.labelConfidence, 0.96);
  assert.ok(result.every((section, index) =>
    index === 0 || section.startBeatIndex >= result[index - 1]!.endBeatIndex,
  ));
  assert.ok(result.every((section) => !/verse|chorus/i.test(section.label)));
});

test("large sustained section-energy shifts are labeled as dynamics, never semantic roles", () => {
  const pcm = new Float32Array(ANALYSIS_PCM_RATE * 12);
  for (let sample = 0; sample < pcm.length; sample += 1) {
    const amplitude = sample < ANALYSIS_PCM_RATE * 4 ? 0.05 : 0.2;
    pcm[sample] = amplitude * Math.sin((2 * Math.PI * 220 * sample) / ANALYSIS_PCM_RATE);
  }

  const rise = labelSectionEnergyChanges(candidates(), beatGridMs, pcm);
  assert.equal(rise[0].label, "section");
  assert.equal(rise[1].label, "energy-rise");
  assert.equal(rise[1].labelConfidence, 1);
  assert.equal(rise[2].label, "section");
  assert.ok((sectionEnergyChangeDb(candidates()[0], candidates()[1], beatGridMs, pcm) ?? 0) >= 11);

  const fallingPcm = Float32Array.from(pcm, (_value, index) =>
    (index < ANALYSIS_PCM_RATE * 4 ? 0.2 : 0.05) * Math.sin((2 * Math.PI * 220 * index) / ANALYSIS_PCM_RATE),
  );
  assert.equal(labelSectionEnergyChanges(candidates(), beatGridMs, fallingPcm)[1].label, "energy-drop");
});

test("flat or too-short audio evidence never creates a repeated-rhythm claim", () => {
  const uniformEnvelope = new Float32Array(1_700).fill(0.2);
  const noVariation = labelRepeatedRhythmSections(candidates(), beatGridMs, uniformEnvelope, frameMs);
  assert.ok(noVariation.every((section) => section.label === "section"));

  const short = labelRepeatedRhythmSections(
    [{ startBeatIndex: 0, endBeatIndex: 4, label: "section", labelConfidence: 0, structuralConfidence: 0.8 }],
    beatGridMs,
    new Float32Array(1_700),
    frameMs,
  );
  assert.equal(short[0].label, "section");
  assert.ok(labelSectionEnergyChanges(candidates(), beatGridMs, new Float32Array(ANALYSIS_PCM_RATE * 12))
    .every((section) => section.label === "section"));
});

test("per-stem PCM adds a boundary only for a sustained activity change, not a one-bar fill", () => {
  const longGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const pcm = new Float32Array(ANALYSIS_PCM_RATE * 32);
  for (let sample = 0; sample < pcm.length; sample += 1) {
    const bar = Math.floor(sample / (ANALYSIS_PCM_RATE * 2));
    const amplitude = bar < 4 ? 0.02 : 0.16;
    pcm[sample] = amplitude * Math.sin((2 * Math.PI * 110 * sample) / ANALYSIS_PCM_RATE);
  }
  const profile = buildStemActivityProfile(pcm, longGrid, {
    stemType: "bass",
    stemAssetId: "stem-bass",
    separationJobId: "separation-current",
    stemChecksumSha256: "b".repeat(64),
  });
  assert.ok(profile);
  const changes = detectStemActivityBoundaryChanges([profile]);
  assert.deepEqual(changes.map((change) => change.beatIndex), [16]);
  assert.equal(changes[0]?.kind, "level");
  assert.ok(typeof changes[0]!.deltaDb === "number" && Math.abs(changes[0]!.deltaDb) >= 6);
  const simultaneous = detectStemActivityBoundaryChanges([
    profile,
    { ...profile, stemType: "drums", stemAssetId: "stem-drums" },
  ]);
  assert.deepEqual(simultaneous.map((change) => change.stemType), ["bass", "drums"]);

  const envelope = new Float32Array(3_300);
  const sourcePcm = new Float32Array(ANALYSIS_PCM_RATE * 32);
  const candidatesWithStemEvidence = desktopSectionCandidates(longGrid, envelope, frameMs, sourcePcm, [], changes);
  assert.equal(candidatesWithStemEvidence?.find((candidate) => candidate.startBeatIndex === 16)?.label, "stem-change");
  assert.ok(candidatesWithStemEvidence?.some((candidate) => candidate.startBeatIndex === 0));
  const overlappingRepeat = desktopSectionCandidates(longGrid, envelope, frameMs, sourcePcm, [{
    startBeatIndex: 12,
    endBeatIndex: 20,
    label: "pattern-repeat-test",
    labelConfidence: 0.97,
  }], changes);
  assert.equal(overlappingRepeat?.find((candidate) => candidate.startBeatIndex === 16)?.label, "stem-change");
  assert.ok(overlappingRepeat?.some((candidate) => candidate.endBeatIndex === 16));

  const transient = new Float32Array(ANALYSIS_PCM_RATE * 32);
  for (let sample = 0; sample < transient.length; sample += 1) {
    const bar = Math.floor(sample / (ANALYSIS_PCM_RATE * 2));
    const amplitude = bar === 4 ? 0.16 : 0.02;
    transient[sample] = amplitude * Math.sin((2 * Math.PI * 110 * sample) / ANALYSIS_PCM_RATE);
  }
  const transientProfile = buildStemActivityProfile(transient, longGrid, {
    stemType: "drums",
    stemAssetId: "stem-drums",
    separationJobId: "separation-current",
    stemChecksumSha256: "c".repeat(64),
  });
  assert.ok(transientProfile);
  assert.deepEqual(detectStemActivityBoundaryChanges([transientProfile]), []);
});

test("closely spaced stem changes stay as fingerprint evidence instead of fragmenting sections", () => {
  const longGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const result = desktopSectionCandidates(
    longGrid,
    new Float32Array(3_300),
    frameMs,
    new Float32Array(ANALYSIS_PCM_RATE * 32),
    [],
    [
      { beatIndex: 16, stemType: "drums", kind: "spectrum", spectralDistance: 0.3, evidenceStrength: 0.7 },
      { beatIndex: 20, stemType: "vocals", kind: "spectral-flux", spectralFluxRatio: 2.1, evidenceStrength: 0.8 },
    ],
  );
  assert.ok(result);
  assert.ok(result.some((candidate) => candidate.startBeatIndex === 16));
  assert.equal(result.some((candidate) => candidate.startBeatIndex === 20), false,
    "second nearby measurement is preserved for passage fingerprints without creating a one-bar section");
});

test("stem texture changes are detected at steady loudness, while isolated fills do not become boundaries", () => {
  const longGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const pcm = new Float32Array(ANALYSIS_PCM_RATE * 32);
  for (let sample = 0; sample < pcm.length; sample += 1) {
    const frequency = sample < ANALYSIS_PCM_RATE * 8 ? 110 : 4_000;
    pcm[sample] = 0.08 * Math.sin((2 * Math.PI * frequency * sample) / ANALYSIS_PCM_RATE);
  }
  const profile = buildStemActivityProfile(pcm, longGrid, {
    stemType: "drums",
    stemAssetId: "stem-drums",
    separationJobId: "separation-current",
    stemChecksumSha256: "e".repeat(64),
  });
  assert.ok(profile);
  assert.ok(Math.abs(profile.rmsDbByBar[3]! - profile.rmsDbByBar[4]!) < 0.2,
    "the test transition changes spectrum, not average loudness");
  const changes = detectStemActivityBoundaryChanges([profile]);
  const spectrumChange = changes.find((change) => change.kind === "spectrum");
  assert.equal(spectrumChange?.beatIndex, 16);
  assert.ok((spectrumChange?.spectralDistance ?? 0) >= 0.18);
  assert.equal(changes.some((change) => change.kind === "level"), false);

  const oneBarFill = new Float32Array(pcm.length);
  for (let sample = 0; sample < oneBarFill.length; sample += 1) {
    const bar = Math.floor(sample / (ANALYSIS_PCM_RATE * 2));
    const frequency = bar === 4 ? 4_000 : 110;
    oneBarFill[sample] = 0.08 * Math.sin((2 * Math.PI * frequency * sample) / ANALYSIS_PCM_RATE);
  }
  const fillProfile = buildStemActivityProfile(oneBarFill, longGrid, {
    stemType: "drums",
    stemAssetId: "stem-drums-fill",
    separationJobId: "separation-current",
    stemChecksumSha256: "f".repeat(64),
  });
  assert.ok(fillProfile);
  assert.deepEqual(detectStemActivityBoundaryChanges([fillProfile]), [],
    "a single-bar fill is not persistent on both sides of the boundary");
});

test("persistent sampled spectral-flux changes expose rhythmic texture shifts without claiming beat counts", () => {
  const longGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const pcm = new Float32Array(ANALYSIS_PCM_RATE * 32);
  for (let sample = 0; sample < pcm.length; sample += 1) {
    const bar = Math.floor(sample / (ANALYSIS_PCM_RATE * 2));
    const timeSeconds = sample / ANALYSIS_PCM_RATE;
    // Equal-RMS sine before; equal-RMS, regularly gated sine after.
    const gate = bar < 4 ? 1 : (timeSeconds * 8) % 1 < 0.5 ? Math.SQRT2 : 0;
    pcm[sample] = 0.08 * gate * Math.sin((2 * Math.PI * 110 * sample) / ANALYSIS_PCM_RATE);
  }
  const profile = buildStemActivityProfile(pcm, longGrid, {
    stemType: "drums",
    stemAssetId: "stem-drums-rhythm",
    separationJobId: "separation-current",
    stemChecksumSha256: "1".repeat(64),
  });
  assert.ok(profile);
  assert.ok(Math.abs(profile.rmsDbByBar[3]! - profile.rmsDbByBar[4]!) < 0.2,
    "the change is rhythmic texture, not mean loudness");
  const event = detectStemActivityBoundaryChanges([profile])
    .find((change) => change.beatIndex === 16 && change.kind === "spectral-flux");
  assert.ok(event);
  assert.ok((event.spectralFluxRatio ?? 0) >= 1.8);
  assert.ok((profile.sampledSpectralFluxByBar[4] ?? 0) > (profile.sampledSpectralFluxByBar[3] ?? 0));
});

test("sustained vocal entrances and dropouts add explicit event boundaries without semantic section labels", () => {
  const longGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const intervals = [{ startMs: 8_000, endMs: 20_000, confidence: 0.8 }];
  const changes = detectVocalActivityBoundaryChanges(intervals, longGrid);
  assert.deepEqual(changes.map((change) => change.beatIndex), [16, 40]);
  assert.ok(changes.every((change) => Math.abs(change.deltaCoverage) >= 0.65));

  const candidates = desktopSectionCandidates(
    longGrid,
    new Float32Array(3_300),
    frameMs,
    new Float32Array(ANALYSIS_PCM_RATE * 32),
    [],
    [],
    intervals,
  );
  assert.equal(candidates?.find((candidate) => candidate.startBeatIndex === 16)?.label, "vocal-change");
  assert.equal(candidates?.find((candidate) => candidate.startBeatIndex === 40)?.label, "vocal-change");
  assert.ok(candidates?.every((candidate) => !/verse|chorus|bridge|breakdown/i.test(candidate.label)));
});

test("vocal event coverage sorts intervals once and closes the final full bar when the beat endpoint is exclusive", () => {
  const grid = Array.from({ length: 20 }, (_, index) => index * 500);
  const changes = detectVocalActivityBoundaryChanges([
    { startMs: 7_000, endMs: 8_000, confidence: 0.8 },
    { startMs: 4_000, endMs: 7_000, confidence: 0.7 },
    { startMs: Number.NaN, endMs: 12_000, confidence: 1 },
  ], grid);
  assert.deepEqual(changes.map((change) => change.beatIndex), [8]);
  assert.equal(changes[0]?.deltaCoverage, 1);
});

test("stem activity is persisted as source-linked signal evidence, not a semantic label", () => {
  const longGrid = Array.from({ length: 65 }, (_, index) => index * 500);
  const pcm = new Float32Array(ANALYSIS_PCM_RATE * 32).fill(0.1);
  const profile = buildStemActivityProfile(pcm, longGrid, {
    stemType: "vocals",
    stemAssetId: "stem-vocals",
    separationJobId: "separation-current",
    stemChecksumSha256: "d".repeat(64),
  }) as StemActivityProfile;
  const envelope = new Float32Array(3_300);
  const fingerprint = buildPassageFingerprint({
    sourceChecksumSha256: "a".repeat(64),
    startBeatIndex: 0,
    endBeatIndex: 16,
    beatGridMs: longGrid,
    beatConfidence: 0.8,
    envelope,
    frameMs,
    pcm,
    stemActivityProfiles: [profile],
    stemActivityBoundaryChanges: [{
      beatIndex: 4,
      stemType: "vocals",
      kind: "level",
      deltaDb: -9.2,
      evidenceStrength: 0.511,
    }],
  });
  assert.equal(fingerprint.stemActivity.status, "measured");
  if (fingerprint.stemActivity.status === "measured") {
    assert.equal(fingerprint.stemActivity.value[0]?.stemType, "vocals");
    assert.equal(fingerprint.stemActivity.value[0]?.stemAssetId, "stem-vocals");
    assert.equal(fingerprint.stemActivity.value[0]?.separationJobId, "separation-current");
    assert.deepEqual(fingerprint.stemActivity.value[0]?.boundaryChanges, [{ beatIndex: 4, kind: "level", deltaDb: -9.2 }]);
    assert.equal(fingerprint.stemActivity.value[0]?.spectralShape?.length, 4);
    assert.ok((fingerprint.stemActivity.value[0]?.sampledSpectralFlux ?? -1) >= 0);
  }
  assert.doesNotMatch(JSON.stringify(fingerprint), /chorus|verse/i);
});

test("rolling fingerprints retain isolated-stem beat drops for the same-role live matcher", () => {
  const beatGrid = Array.from({ length: 17 }, (_, index) => index * 500);
  const drums = new Float32Array(ANALYSIS_PCM_RATE * 8);
  for (let beat = 0; beat < 16; beat += 1) {
    const start = beat * ANALYSIS_PCM_RATE / 2;
    const end = (beat + 1) * ANALYSIS_PCM_RATE / 2;
    const amplitude = beat >= 4 && beat < 12 ? 0 : 0.12;
    for (let sample = start; sample < end; sample += 1)
      drums[sample] = amplitude * Math.sin((2 * Math.PI * 90 * sample) / ANALYSIS_PCM_RATE);
  }
  const profile = buildStemActivityProfile(drums, beatGrid, {
    stemType: "drums",
    stemAssetId: "drum-stem",
    separationJobId: "current-separation",
    stemChecksumSha256: "e".repeat(64),
  });
  assert.ok(profile);

  const fingerprint = buildPassageFingerprint({
    sourceChecksumSha256: "f".repeat(64),
    startBeatIndex: 0,
    endBeatIndex: 16,
    beatGridMs: beatGrid,
    beatConfidence: 0.9,
    envelope: new Float32Array(1_600),
    frameMs,
    pcm: drums,
    stemActivityProfiles: [profile],
  });
  assert.equal(fingerprint.rollingWindows?.status, "measured");
  if (fingerprint.rollingWindows?.status !== "measured") return;
  const firstWindow = fingerprint.rollingWindows.value.find((window) => window.startBeatIndex === 0);
  assert.equal(firstWindow?.stemActivityByRole?.status, "measured");
  if (firstWindow?.stemActivityByRole?.status === "measured") {
    const drums = firstWindow.stemActivityByRole.value.find((role) => role.stemType === "drums");
    assert.equal(drums?.stemAssetId, "drum-stem");
    assert.equal(drums?.separationJobId, "current-separation");
    assert.equal(drums?.stemChecksumSha256, "e".repeat(64));
    assert.deepEqual(drums?.relativeRmsByBeat.slice(0, 4), [1, 1, 1, 1]);
    assert.ok(drums?.relativeRmsByBeat.slice(4).every((level) => level < 0.001),
      "the four-beat drum break is represented as low activity, not lost in the full-section average");
  }
  const silentWindow = fingerprint.rollingWindows.value.find((window) => window.startBeatIndex === 4);
  assert.equal(silentWindow?.stemActivityByRole?.status, "unavailable",
    "an effectively silent isolated stem is unavailable, not misrepresented as a measured active pattern");
});

test("measured silence and incomplete bass beats stay distinct in passage evidence", () => {
  const rate = ANALYSIS_PCM_RATE;
  const grid = Array.from({ length: 9 }, (_, k) => 500 * k);
  // Two seconds of bass, one second of digital silence, then an incomplete file.
  const pcm = Float32Array.from({ length: rate * 3 }, (_, i) =>
    i < rate * 2 ? .1 * Math.sin(2 * Math.PI * 55 * i / rate) : 0);
  const profile = buildStemActivityProfile(pcm, grid, {
    stemType: "bass", stemAssetId: "bass", separationJobId: "deep",
    stemChecksumSha256: "b".repeat(64),
  });
  assert.ok(profile);
  const activity = passageStemActivityEvidence([profile], 0, 8, []);
  assert.equal(activity.status, "measured");
  assert.deepEqual(activity.value?.[0]?.bassBeatRmsDb, [-23, -23, -23, -23, -120, -120, null, null]);
  assert.equal(activity.value?.[0]?.beatTones?.[4], null);
  assert.equal(activity.value?.[0]?.beatTones?.[6], null);
});

test("measured silence and incomplete Instruments beats stay distinct in passage evidence", () => {
  const rate = ANALYSIS_PCM_RATE;
  const grid = Array.from({ length: 9 }, (_, k) => 500 * k);
  // Two seconds of instrument tone, one second of digital silence, then an incomplete file.
  const pcm = Float32Array.from({ length: rate * 3 }, (_, i) =>
    i < rate * 2 ? .1 * Math.sin(2 * Math.PI * 55 * i / rate) : 0);
  const profile = buildStemActivityProfile(pcm, grid, {
    stemType: "other", stemAssetId: "other", separationJobId: "deep",
    stemChecksumSha256: "b".repeat(64),
  });
  assert.ok(profile);
  const activity = passageStemActivityEvidence([profile], 0, 8, []);
  assert.equal(activity.status, "measured");
  assert.deepEqual(activity.value?.[0]?.otherBeatRmsDb, [-23, -23, -23, -23, -120, -120, null, null]);
  assert.equal(activity.value?.[0]?.beatTones?.[4], null);
  assert.equal(activity.value?.[0]?.beatTones?.[6], null);
});

test("fine drum measurements preserve a short rest masked by a loud beat", () => {
  const rate = ANALYSIS_PCM_RATE;
  const grid = Array.from({ length: 9 }, (_, k) => 500 * k);
  const pcm = Float32Array.from({ length: rate * 3 }, (_, i) =>
    i < rate / 8 || i >= rate * 3 / 8 ? .2 : 0);
  const profile = buildStemActivityProfile(pcm, grid, {
    stemType: "drums", stemAssetId: "drums", separationJobId: "deep",
    stemChecksumSha256: "d".repeat(64),
  });
  assert.ok(profile);
  const activity = passageStemActivityEvidence([profile], 0, 8, []);
  assert.equal(activity.status, "measured");
  const drums = activity.value?.[0];
  assert.ok((drums?.drumBeatRmsDb?.[0] ?? -120) > -30, "the coarse beat looks active");
  assert.deepEqual(drums?.drumSubBeatRmsDb?.[0]?.slice(4, 8), [-120, -120, -120, -120]);
  assert.equal(drums?.drumSubBeatRmsDb?.[7], null, "unmeasured file tail stays unknown");
});
