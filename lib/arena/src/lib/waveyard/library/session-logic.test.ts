/**
 * Session-logic tests — the P3 control contract: transition config
 * validation, crossfade envelopes (incl. hard cut + deterministic cancel),
 * tempo/key compatibility on the engine's own musical primitives, beat/bar
 * alignment from verified grids, session advancement, and stem-swap
 * validation. Pure logic; no browser audio fabricated.
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  bindIsolatedDrumTempoToStem,
  liveStemBeatOffsetSeconds,
  liveStemDownbeatOffsetSeconds,
  projectLiveStemGridToCommonClock,
  projectLiveStemSectionsToCommonClock,
  resolveLiveStemSectionClock,
  liveStemDonorEntryOffsetSeconds,
  liveStemSectionAlignment,
  liveStemSectionAlignmentCandidates,
  liveStemCandidateDonorEntryMs,
  liveStemAutomaticEntryChoice,
  projectLiveVocalIntervalsFromSwap,
  projectLiveVocalStartsFromSwap,
  resolveLiveRecipientVocalTiming,
  liveStemSectionOffsetSeconds,
  liveStemGrooveCorrection,
  liveStemTempoStretchRatio,
  resolveLiveStemDonorOffset,
  nearestEntryEvidenceMs,
  completeInstrumentalBedDonorTrackId,
  resolveLiveDrumTempoMaster,
  savedLeadFitPinsClock,
  resolveSavedFitStretchRatio,
  validSavedFitStretchRatio,
  validSavedFitGain,
  selectLiveTempoAnalysis,
  hasUsableLiveDrumTempoDonor,
  shouldEnableSessionMixCorrection,
  sessionMixCorrectionEnvelope,
} from "./session-logic";
import {
  PASSAGE_FINGERPRINT_ENGINE,
  PASSAGE_FINGERPRINT_ENGINE_VERSION,
  type PassageFingerprint,
  type PassageRollingWindow,
} from "../types/passage-compatibility";
import type { SourceSection } from "../types/source-sections";
import { measureStemGroove } from "../types/stem-groove";

const testEvidence = <T>(value: T) => ({
  status: "measured" as const,
  value,
  method: "test PCM evidence",
  confidence: 0.95,
});
const testUnavailable = (reason: string) => ({ status: "unavailable" as const, reason });

test("native vocal speed needs stable matching measured pulses despite BPM quantization", () => {
  const grid = (step: number) => Array.from({ length: 65 }, (_, i) => 127 + step * i + 4 * (i % 2));
  const ratio = (donor: number[], confidence = 0.9) => liveStemTempoStretchRatio(99.5, 100.5, {
    recipientBpmConfidence: 0.85, donorBpmConfidence: 0.85,
    recipientBeatConfidence: 0.9, donorBeatConfidence: confidence,
    vocalPulseGrids: [grid(600), donor],
  });
  const normal = 100.5 / 99.5;
  assert.equal(ratio(grid(600).map(t => t + 480)), 1);
  assert.equal(ratio(grid(598)), normal);
  assert.equal(ratio(grid(600).map((t, i) => i === 30 ? t + 60 : t)), normal);
  assert.equal(ratio(grid(600).slice(0, 16)), normal);
  assert.equal(ratio(grid(600), 0.25), normal);
  assert.equal(liveStemTempoStretchRatio(99.5, 100.5), normal);
});

test("hidden mix correction stays out of solo and fully muted playback", () => {
  const base = {
    hasCorrectionAsset: true,
    isolatedStem: null,
    temporaryIsolationActive: false,
    levels: { vocals: 1, drums: 1, bass: 1, other: 1 },
  };
  assert.equal(shouldEnableSessionMixCorrection(base), true);
  assert.equal(shouldEnableSessionMixCorrection({ ...base, isolatedStem: "vocals" }), false);
  assert.equal(shouldEnableSessionMixCorrection({ ...base, temporaryIsolationActive: true }), false);
  assert.equal(shouldEnableSessionMixCorrection({
    ...base,
    levels: { vocals: 0, drums: 0, bass: 0, other: 0 },
  }), false);
  assert.equal(shouldEnableSessionMixCorrection({
    ...base,
    levels: { vocals: 0, drums: 1, bass: 1, other: 1 },
  }), false, "the residual must never restore a stem the user muted");
  assert.equal(shouldEnableSessionMixCorrection({
    ...base,
    levels: { vocals: 0.8, drums: 1, bass: 1, other: 1 },
  }), false, "the residual is valid only for the original unity mix");
  assert.equal(shouldEnableSessionMixCorrection({ ...base, hasCorrectionAsset: false }), false);
  assert.equal(sessionMixCorrectionEnvelope(
    { vocals: 0.4, drums: 0.4, bass: 0.4, other: 0.4 },
    ["vocals", "drums", "bass", "other"],
  ), 0.4, "the correction follows the deck's fade envelope");
  assert.equal(sessionMixCorrectionEnvelope(
    { vocals: 1, drums: 0.4, bass: 0.4, other: 0.4 },
    ["vocals", "drums", "bass", "other"],
  ), 0.4, "the residual cannot outlast the most faded original layer");
});

test("live groove correction uses measured same-role onsets and preserves unlike-role timing", () => {
  const beatGridMs = Array.from({ length: 17 }, (_, index) => index * 500);
  const recipient = measureStemGroove("drums", beatGridMs.slice(0, -1).map((timestampMs) => ({
    timestampMs, strength: 1, confidence: 0.95,
  })), beatGridMs, 0.95);
  const donor = measureStemGroove("drums", beatGridMs.slice(0, -1).map((timestampMs) => ({
    timestampMs: timestampMs + 20, strength: 1, confidence: 0.95,
  })), beatGridMs, 0.95);
  const timing = { bedRatio: 1, donorRatio: 1, sourceOffsetMs: 0, entryMs: 0, endMs: 8_000 };

  const aligned = liveStemGrooveCorrection(recipient, donor, timing);
  assert.equal(aligned.status, "measured");
  if (aligned.status === "measured") {
    assert.equal(aligned.correctionMs, -20);
    assert.equal(aligned.comparedOnsets, 16);
    assert.ok(aligned.afterErrorMs < aligned.beforeErrorMs);
  }

  const unlikeRole = liveStemGrooveCorrection(
    measureStemGroove("bass", beatGridMs.slice(0, -1).map((timestampMs) => ({
      timestampMs, strength: 1, confidence: 0.95,
    })), beatGridMs, 0.95),
    donor,
    timing,
  );
  assert.equal(unlikeRole.status, "unavailable");
  assert.equal(unlikeRole.correctionMs, 0);
  assert.match(unlikeRole.reason, /matching stem roles/i);

  const lowConfidence = liveStemGrooveCorrection(
    measureStemGroove("drums", beatGridMs.slice(0, -1).map((timestampMs) => ({
      timestampMs, strength: 1, confidence: 0.95,
    })), beatGridMs, 0.65),
    donor,
    timing,
  );
  assert.equal(lowConfidence.status, "unavailable");
  assert.equal(lowConfidence.correctionMs, 0);
});

test("live swap applies the measured groove nudge only as a bounded beat fallback", () => {
  const base = {
    explicitOffsetSeconds: null,
    sectionOffsetSeconds: null,
    beatOffsetSeconds: 0.125,
    sameRoleGrooveCorrectionMs: -20,
    manualTempoOverride: false,
  };
  assert.deepEqual(resolveLiveStemDonorOffset(base), {
    offsetSeconds: 0.105,
    basis: "same-role-stem-groove",
  });
  assert.deepEqual(resolveLiveStemDonorOffset({ ...base, sectionOffsetSeconds: 0.4 }), {
    offsetSeconds: 0.4,
    basis: "section",
  });
  assert.deepEqual(resolveLiveStemDonorOffset({ ...base, explicitOffsetSeconds: 1.2 }), {
    offsetSeconds: 1.2,
    basis: "explicit",
  });
  assert.deepEqual(resolveLiveStemDonorOffset({ ...base, manualTempoOverride: true }), {
    offsetSeconds: 0.125,
    basis: "beat",
  });
  assert.deepEqual(resolveLiveStemDonorOffset({
    ...base,
    beatOffsetSeconds: 0.5,
    beatOffsetBasis: "downbeat",
    sameRoleGrooveCorrectionMs: null,
  }), {
    offsetSeconds: 0.5,
    basis: "downbeat",
  });
  assert.deepEqual(resolveLiveStemDonorOffset({ ...base, sameRoleGrooveCorrectionMs: 80 }), {
    offsetSeconds: 0.125,
    basis: "beat",
  });
  assert.deepEqual(resolveLiveStemDonorOffset({ ...base, beatOffsetSeconds: null }), {
    offsetSeconds: null,
    basis: "unavailable",
  });
});

function testRhythm(pattern: 0 | 1 | 2): number[] {
  return Array.from({ length: 32 }, (_, index) => {
    if (pattern === 0) return index % 8 === 0 ? 1 : index % 8 === 2 ? 0.25 : 0;
    if (pattern === 1) return index % 8 === 4 ? 1 : index % 8 === 6 ? 0.25 : 0;
    return index % 8 === 1 ? 1 : index % 8 === 3 ? 0.25 : 0;
  });
}

function testChroma(semitoneShift = 0): number[] {
  const pitches = [0, 3, 7, 5];
  return Array.from({ length: 48 }, (_, index) => {
    const timeBin = Math.floor(index / 12);
    const pitchClass = index % 12;
    return pitchClass === (pitches[timeBin]! + semitoneShift + 12) % 12 ? 1 : 0;
  });
}

function testRollingWindow(
  startBeatIndex: number,
  rhythmPattern: 0 | 1 | 2,
  semitoneShift = 0,
): PassageRollingWindow {
  return {
    startBeatIndex,
    endBeatIndex: startBeatIndex + 8,
    rhythm: testEvidence(testRhythm(rhythmPattern)),
    chroma: testEvidence(testChroma(semitoneShift)),
    beatPhase: testEvidence({ subdivisionProfile: [1, 0, 0, 0], beatPeriodMs: 500 }),
  };
}

function testRollingWindowWithRoleActivity(
  startBeatIndex: number,
  relativeRmsByBeat: number[],
): PassageRollingWindow {
  return {
    ...testRollingWindow(startBeatIndex, 0),
    stemActivityByRole: testEvidence([{
      stemType: "drums",
      stemAssetId: `drums-${startBeatIndex}`,
      separationJobId: `separation-${startBeatIndex}`,
      stemChecksumSha256: "c".repeat(64),
      relativeRmsByBeat,
    }]),
  };
}

function testPassageFingerprint(
  sourceChecksumSha256: string,
  windows: PassageRollingWindow[],
): PassageFingerprint {
  return {
    schemaVersion: 3,
    engine: PASSAGE_FINGERPRINT_ENGINE,
    engineVersion: PASSAGE_FINGERPRINT_ENGINE_VERSION,
    sourceChecksumSha256,
    startBeatIndex: 0,
    endBeatIndex: 16,
    rhythm: testEvidence([...testRhythm(0), ...testRhythm(0)]),
    chroma: testEvidence(testChroma()),
    beatPhase: testEvidence({ subdivisionProfile: [1, 0, 0, 0], beatPeriodMs: 500 }),
    energy: testEvidence({ rmsDb: -12 }),
    downbeatConfidence: testUnavailable("No independent downbeat measurement."),
    vocalActivity: testUnavailable("No vocal measurement."),
    instrumentalDensity: testUnavailable("No instrumental measurement."),
    stemActivity: testUnavailable("No stem measurement."),
    rollingWindows: testEvidence(windows),
  };
}

function testSourceSection(
  sectionIndex: number,
  checksum: string,
  windows: PassageRollingWindow[],
  label = "section",
): SourceSection {
  return {
    id: `section-${sectionIndex}`,
    sectionIndex,
    startMs: 0,
    endMs: 8_000,
    startBeatIndex: 0,
    endBeatIndex: 16,
    startBar: 0,
    endBar: 4,
    label,
    labelConfidence: 0.95,
    structuralConfidence: 0.95,
    analysisEngine: "test",
    analysisEngineVersion: "1",
    sourceChecksumSha256: checksum,
    passageFingerprint: testPassageFingerprint(checksum, windows),
  };
}

function testLongSourceSection(
  checksum: string,
  windows: PassageRollingWindow[],
): SourceSection {
  const fingerprint = testPassageFingerprint(checksum, windows);
  return {
    ...testSourceSection(0, checksum, windows),
    endMs: 24_000,
    endBeatIndex: 48,
    passageFingerprint: { ...fingerprint, endBeatIndex: 48 },
  };
}

const testLiveStemEvidence = (overrides: Record<string, unknown> = {}) => ({
  recipientBeatGridMs: Array.from({ length: 17 }, (_, index) => index * 500),
  donorBeatGridMs: Array.from({ length: 17 }, (_, index) => index * 500),
  recipientBpm: 120,
  donorBpm: 120,
  recipientBpmConfidence: 0.95,
  donorBpmConfidence: 0.95,
  recipientBeatConfidence: 0.95,
  donorBeatConfidence: 0.95,
  recipientKey: "C major",
  donorKey: "C major",
  recipientKeyConfidence: 0.95,
  donorKeyConfidence: 0.95,
  ...overrides,
});

test("vocal-entry snap selects the nearest valid measured start and leaves missing evidence alone", () => {
  assert.equal(nearestEntryEvidenceMs(1_420, [{ startMs: 1_000 }, { startMs: 1_500 }, { startMs: -1 }]), 1_500);
  assert.equal(nearestEntryEvidenceMs(1_250, [{ startMs: 1_000 }, { startMs: 1_500 }]), 1_000);
  assert.equal(nearestEntryEvidenceMs(500, []), null);
  assert.equal(nearestEntryEvidenceMs(-1, [{ startMs: 0 }]), null);
  assert.equal(nearestEntryEvidenceMs(500, [{ startMs: Number.NaN }]), null);
});

test("active vocal timing is mapped from the persisted donor entry onto the session clock", () => {
  const intervals = projectLiveVocalIntervalsFromSwap([
    { startMs: 500, endMs: 900, confidence: 0.9 },
    { startMs: 1_000, endMs: 1_400, confidence: 0.8 },
    { startMs: 2_000, endMs: 1_900, confidence: 0.9 },
    { startMs: 1_500, endMs: 1_800, confidence: 1.2 },
  ], 750, 10, 0.5);
  assert.deepEqual(intervals, [
    { startMs: 10_000, endMs: 10_075, confidence: 0.9 },
    { startMs: 10_125, endMs: 10_325, confidence: 0.8 },
  ], "pre-entry audio is clipped and later donor intervals keep the live stretch mapping");
  assert.deepEqual(projectLiveVocalStartsFromSwap([
    { startMs: 700, confidence: 0.9 },
    { startMs: 750, confidence: 0.8 },
    { startMs: 1_000, confidence: 0.7 },
  ], 750, 10, 0.5), [
    { startMs: 10_000, confidence: 0.8 },
    { startMs: 10_125, confidence: 0.7 },
  ]);
  assert.equal(projectLiveVocalIntervalsFromSwap([], null, 10, 1), null,
    "missing saved entry points cannot be guessed");
});

test("live vocal comparison switches evidence sources at the saved swap time", () => {
  const originalEvidence = {
    vocalActivityStartsMs: [{ startMs: 100, confidence: 0.9 }],
    vocalActivityIntervals: [{ startMs: 100, endMs: 300, confidence: 0.9 }],
    voicedPhraseStartsMs: [{ startMs: 200, confidence: 0.8 }],
    voicedPhraseIntervals: [{ startMs: 200, endMs: 500, confidence: 0.8 }],
  };
  const activeDonorEvidence = {
    vocalActivityStartsMs: [{ startMs: 1_000, confidence: 0.9 }],
    vocalActivityIntervals: [{ startMs: 900, endMs: 1_200, confidence: 0.9 }],
    voicedPhraseStartsMs: [{ startMs: 1_050, confidence: 0.8 }],
    voicedPhraseIntervals: [{ startMs: 1_000, endMs: 1_400, confidence: 0.8 }],
  };
  const beforeSwap = resolveLiveRecipientVocalTiming({
    currentPositionSeconds: 9.5,
    originalEvidence,
    activeSwap: { atSeconds: 10, donorEntryOffsetMs: 950 },
    activeDonorEvidence,
    stretchRatio: 0.5,
  });
  assert.deepEqual(beforeSwap, { ...originalEvidence, unavailableAfterSwap: false },
    "the original vocal remains the evidence before its saved replacement begins");
  const afterSwap = resolveLiveRecipientVocalTiming({
    currentPositionSeconds: 11,
    originalEvidence,
    activeSwap: { atSeconds: 10, donorEntryOffsetMs: 950 },
    activeDonorEvidence,
    stretchRatio: 0.5,
  });
  assert.deepEqual(afterSwap.vocalActivityIntervals, [
    { startMs: 10_000, endMs: 10_125, confidence: 0.9 },
  ]);
  assert.deepEqual(afterSwap.voicedPhraseIntervals, [
    { startMs: 10_025, endMs: 10_225, confidence: 0.8 },
  ]);
  assert.equal(afterSwap.unavailableAfterSwap, false);

  const unavailable = resolveLiveRecipientVocalTiming({
    currentPositionSeconds: 11,
    originalEvidence,
    activeSwap: { atSeconds: 10, donorEntryOffsetMs: null },
    activeDonorEvidence,
    stretchRatio: 0.5,
  });
  assert.equal(unavailable.unavailableAfterSwap, true);
  assert.equal(unavailable.vocalActivityIntervals, null,
    "the old source-vocal evidence is never reused after replacement when mapping is missing");
});

test("manual donor vocal entry survives native or measured tempo alignment", () => {
  assert.equal(liveStemDonorEntryOffsetSeconds(20_000, 12.5, 1.1), 9.5);
  assert.equal(liveStemDonorEntryOffsetSeconds(20_000, 12.5, null), 7.5);
  assert.equal(liveStemDonorEntryOffsetSeconds(null, 12.5, 1.1), null);
  assert.equal(liveStemDonorEntryOffsetSeconds(-1, 12.5, 1.1), null);
});

test("live stem phase projects measured donor beats into tempo-stretched recipient time", () => {
  // 120 BPM recipient begins at 100ms; 100 BPM donor begins at 420ms.
  const ratio = 100 / 120;
  const offset = liveStemBeatOffsetSeconds([100, 600, 1100], [420, 1020, 1620], ratio)!;
  assert.ok(Math.abs(offset - 0.25) < 1e-10);
  for (let beat = 0; beat < 3; beat++) {
    assert.ok(Math.abs((0.1 + beat * 0.5 + offset) / ratio - (0.42 + beat * 0.6)) < 1e-10);
  }
  assert.equal(liveStemBeatOffsetSeconds(null, [0, 500], 1), null);
  assert.equal(liveStemBeatOffsetSeconds([0, 500], [0, 500], NaN), null);
});

test("live stem phase uses measured bar downbeats when beat-grid origins differ mid-bar", () => {
  const recipientBeats = [0, 500, 1_000, 1_500, 2_000, 2_500];
  const donorBeats = [0, 500, 1_000, 1_500, 2_000, 2_500];
  const recipientDownbeats = [0, 2_000, 4_000];
  const donorDownbeats = [1_000, 3_000, 5_000];
  const ratio = 1;
  const beatOriginOffset = liveStemBeatOffsetSeconds(recipientBeats, donorBeats, ratio);
  const barOriginOffset = liveStemDownbeatOffsetSeconds(recipientDownbeats, donorDownbeats, ratio);

  assert.equal(beatOriginOffset, 0, "first-beat alignment would preserve a mid-bar mismatch");
  assert.equal(barOriginOffset, 1, "downbeat alignment places the donor's first bar on the bed's bar");
  assert.equal(liveStemDownbeatOffsetSeconds([0, 2_000], [1_000], ratio), null);
  assert.equal(liveStemDownbeatOffsetSeconds([0, 2_000], [2_000, 1_000], ratio), null);
  assert.equal(liveStemDownbeatOffsetSeconds([0, 2_000], [1_000, 3_000], 0), null);
});

test("active drum clock projects its measured grid and sections into the shared playback timeline", () => {
  const activeDrumClock = projectLiveStemGridToCommonClock([250, 750, 1_250], 1.1);
  assert.deepEqual(activeDrumClock, [275, 825, 1_375]);
  assert.deepEqual(projectLiveStemGridToCommonClock([0, 500, 1_000], 0), null);
  assert.equal(
    liveStemBeatOffsetSeconds(activeDrumClock, [0, 500, 1_000], 1.1),
    -0.275,
    "incoming layers align to the active drum donor's transformed clock, not the stale original beat zero",
  );
  const sections = [{
    sectionIndex: 0,
    startMs: 0,
    endMs: 8_000,
    startBeatIndex: 0,
    endBeatIndex: 16,
    label: "verse",
    labelConfidence: 0.9,
    structuralConfidence: 0.85,
  }];
  assert.deepEqual(projectLiveStemSectionsToCommonClock(sections, 0.9), [{
    ...sections[0],
    endMs: 7_200,
  }]);
  assert.equal(projectLiveStemSectionsToCommonClock(sections, Number.NaN), null);
});

test("isolated drum tempo keeps recipient sections in source time while its beat grid remains separate", () => {
  const recipientSections = [{
    sectionIndex: 0,
    startMs: 500,
    endMs: 4_500,
    startBeatIndex: 1,
    endBeatIndex: 9,
    label: "section",
    labelConfidence: 0.4,
    structuralConfidence: 0.8,
  }];
  const clock = resolveLiveStemSectionClock({
    mode: "isolated-drum",
    stretchRatio: 0.9,
    recipientBeatGridMs: [500, 1_000, 1_500, 2_000],
    recipientBeatConfidence: 0.72,
    recipientSections,
    activeDrumBeatGridMs: [0, 550, 1_100, 1_650],
    activeDrumBeatConfidence: 0.96,
    activeDrumSections: null,
  });

  assert.equal(clock.basis, "recipient-structure");
  assert.deepEqual(clock.beatGridMs, [500, 1_000, 1_500, 2_000]);
  assert.equal(clock.beatConfidence, 0.72, "confidence must describe the grid carrying the section fingerprints");
  assert.deepEqual(clock.sections, [{
    ...recipientSections[0],
    startMs: 500,
    endMs: 4_500,
  }]);
});

test("full-track drum structure is used only with its own measured grid", () => {
  const drumSections = [{
    sectionIndex: 0,
    startMs: 0,
    endMs: 8_000,
    startBeatIndex: 0,
    endBeatIndex: 16,
    label: "verse",
    labelConfidence: 0.9,
    structuralConfidence: 0.85,
  }];
  const clock = resolveLiveStemSectionClock({
    mode: "active-drum",
    stretchRatio: 0.8,
    recipientBeatGridMs: [100, 600, 1_100],
    recipientBeatConfidence: 0.7,
    recipientSections: drumSections,
    activeDrumBeatGridMs: [200, 700, 1_200],
    activeDrumBeatConfidence: 0.88,
    activeDrumSections: drumSections,
  });

  assert.equal(clock.basis, "active-drum-structure");
  assert.deepEqual(clock.beatGridMs, [160, 560, 960]);
  assert.equal(clock.beatConfidence, 0.88);
  assert.deepEqual(clock.sections?.[0], { ...drumSections[0], endMs: 6_400 });
});

test("live section clock uses exact worker ordinal witness, never the newer transport grid", () => {
  const sections = [{sectionIndex:0,startMs:50,endMs:2_010,startBeatIndex:0,endBeatIndex:4,
    label:"section",labelConfidence:0.4,structuralConfidence:0.8}];
  const workerGrid=[50,540,1030,1520,2010,2500];
  const input = {mode:"recipient" as const,stretchRatio:1,recipientBeatGridMs:[0,500,1000,1500,2000,2500],
    recipientBeatConfidence:0.99,recipientSections:sections,
    activeDrumBeatGridMs:[0,600,1200,1800],activeDrumBeatConfidence:0.99,activeDrumSections:null};
  const witnessed=resolveLiveStemSectionClock({...input,recipientSectionOrdinalClock:{
    sourceChecksumSha256:"a".repeat(64),beatsMs:workerGrid,durationMs:3000,confidence:0.8}});
  assert.deepEqual(witnessed.beatGridMs,workerGrid);
  assert.equal(witnessed.beatConfidence,0.8);
  assert.deepEqual(witnessed.sections,sections);
  const legacy=resolveLiveStemSectionClock({...input,recipientSectionOrdinalClock:null});
  assert.equal(legacy.beatGridMs,null);
  assert.equal(legacy.beatConfidence,null);
  assert.equal(legacy.sections,null,"legacy markers remain available in the analysis payload, not to ordinal placement");
});

test("live stem section phase aligns corresponding, structurally compatible sections", () => {
  const recipient = [
    { sectionIndex: 0, startMs: 0, endMs: 8_000, startBeatIndex: 0, endBeatIndex: 16, label: "chorus", labelConfidence: 0.92, structuralConfidence: 0.9 },
    { sectionIndex: 1, startMs: 8_000, endMs: 16_000, startBeatIndex: 16, endBeatIndex: 32, label: "chorus", labelConfidence: 0.9, structuralConfidence: 0.85 },
  ];
  const donor = [
    { sectionIndex: 0, startMs: 1_000, endMs: 9_000, startBeatIndex: 0, endBeatIndex: 16, label: "chorus", labelConfidence: 0.88, structuralConfidence: 0.8 },
    { sectionIndex: 1, startMs: 9_000, endMs: 17_000, startBeatIndex: 16, endBeatIndex: 32, label: "chorus", labelConfidence: 0.88, structuralConfidence: 0.8 },
  ];

  assert.equal(liveStemSectionOffsetSeconds(recipient, donor, 4, 1.1), 1.1);
  assert.equal(liveStemSectionOffsetSeconds(recipient, donor, 12, 1.1), 1.9);
  assert.equal(liveStemSectionAlignment(recipient, donor, 4, 1.1)?.basis, "trusted-section-role");
  const vocalRoleOnly = liveStemSectionAlignmentCandidates(recipient, donor, 4, 1.1, {
    stemType: "vocals",
  });
  assert.ok(vocalRoleOnly.length > 0, "the user can still audition same-role section options");
  assert.ok(vocalRoleOnly.every((candidate) => !candidate.automaticEligible
    && candidate.auditionOnlyReason?.includes("not proof of vocal phrase timing")),
  "section labels alone cannot auto-place a lead vocal");
});

test("live stem section mapping matches a confident role, not the same ordinal", () => {
  const recipient = [
    { sectionIndex: 0, startMs: 0, endMs: 8_000, startBeatIndex: 0, endBeatIndex: 16, label: "verse", labelConfidence: 0.9, structuralConfidence: 0.9 },
    { sectionIndex: 1, startMs: 8_000, endMs: 16_000, startBeatIndex: 16, endBeatIndex: 32, label: "chorus", labelConfidence: 0.92, structuralConfidence: 0.9 },
  ];
  const donor = [
    { sectionIndex: 0, startMs: 0, endMs: 4_000, startBeatIndex: 0, endBeatIndex: 8, label: "intro", labelConfidence: 0.9, structuralConfidence: 0.9 },
    { sectionIndex: 1, startMs: 4_000, endMs: 12_000, startBeatIndex: 8, endBeatIndex: 24, label: "chorus", labelConfidence: 0.88, structuralConfidence: 0.9 },
    { sectionIndex: 2, startMs: 12_000, endMs: 20_000, startBeatIndex: 24, endBeatIndex: 40, label: "verse", labelConfidence: 0.9, structuralConfidence: 0.9 },
    { sectionIndex: 3, startMs: 20_000, endMs: 28_000, startBeatIndex: 40, endBeatIndex: 56, label: "chorus", labelConfidence: 0.9, structuralConfidence: 0.9 },
  ];

  assert.equal(liveStemSectionOffsetSeconds(recipient, donor, 12, 1), 12);
  const stemBounded = liveStemSectionAlignmentCandidates(
    recipient,
    donor,
    12,
    1,
    { donorStemDurationMs: 15_000 },
  );
  assert.equal(stemBounded.length, 1);
  assert.equal(stemBounded[0]?.donorWindowEndMs, 12_000,
    "trusted role matches are also limited to the separated vocal's recorded duration");
});

test("live stem section phase refuses weak, mismatched, or out-of-range maps", () => {
  const recipient = [
    { sectionIndex: 0, startMs: 0, endMs: 8_000, startBeatIndex: 0, endBeatIndex: 16, label: "verse", labelConfidence: 0.9, structuralConfidence: 0.9 },
  ];
  const donor = [
    { sectionIndex: 0, startMs: 1_000, endMs: 9_000, startBeatIndex: 0, endBeatIndex: 24, label: "chorus", labelConfidence: 0.9, structuralConfidence: 0.8 },
  ];
  const weak = [{ ...donor[0], structuralConfidence: 0.4 }];
  const generic = [{ ...recipient[0], label: "section", labelConfidence: 0 }];
  const rhythmGroups = [{
    ...recipient[0],
    label: "rhythm-repeat-a",
    labelConfidence: 0.98,
  }];

  assert.equal(liveStemSectionOffsetSeconds(recipient, donor, 4, 1), null);
  assert.equal(liveStemSectionOffsetSeconds(recipient, weak, 4, 1), null);
  assert.equal(liveStemSectionOffsetSeconds(recipient, generic, 4, 1), null);
  assert.equal(liveStemSectionOffsetSeconds(rhythmGroups, rhythmGroups, 4, 1), null);
  assert.equal(liveStemSectionOffsetSeconds(recipient, donor, 8, 1), null);
  assert.equal(liveStemSectionOffsetSeconds(recipient, donor, 4, Number.NaN), null);
});

test("live stem mapping selects the strongest checksum-bound local rhythm and harmony phrase", () => {
  const recipient = testSourceSection(0, "a".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(4, 0),
    testRollingWindow(8, 0),
  ]);
  const donor = testSourceSection(0, "b".repeat(64), [
    testRollingWindow(0, 1, 6),
    testRollingWindow(4, 2, 6),
    testRollingWindow(8, 0),
  ]);
  const stretchRatio = 109.0909090909 / 120;
  const evidence = testLiveStemEvidence({
    donorBeatGridMs: Array.from({ length: 17 }, (_, index) => index * 550),
    donorBpm: 109.0909090909,
  });

  // At 5 seconds, the active recipient phrase is the 4–12 beat window.
  // The best donor phrase begins at beat 8 (4 seconds), so the donor clock
  // is tempo-stretched to the same four-second phrase duration and aligned
  // with a 2-second offset.
  const offset = liveStemSectionOffsetSeconds([recipient], [donor], 5, stretchRatio, evidence);
  assert.ok(offset !== null && Math.abs(offset - 2) < 0.001);
  const alignment = liveStemSectionAlignment([recipient], [donor], 5, stretchRatio, evidence);
  assert.equal(alignment?.basis, "rhythm-harmony-phrase");
});

test("live stem entry alternatives expose distinct measured windows and their evidence", () => {
  const checksum = "a".repeat(64);
  const recipient = testLongSourceSection(checksum, [
    testRollingWindow(0, 1),
    testRollingWindow(4, 0),
    testRollingWindow(8, 2),
  ]);
  const donor = testLongSourceSection("b".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(4, 1),
    testRollingWindow(8, 2),
    testRollingWindow(16, 0),
    testRollingWindow(20, 1),
    testRollingWindow(24, 2),
    testRollingWindow(32, 0),
    testRollingWindow(36, 1),
    testRollingWindow(40, 2),
  ]);
  const evidence = testLiveStemEvidence({
    recipientBeatGridMs: Array.from({ length: 49 }, (_, index) => index * 500),
    donorBeatGridMs: Array.from({ length: 49 }, (_, index) => index * 500),
  });
  const alternatives = liveStemSectionAlignmentCandidates([recipient], [donor], 5, 1, evidence);

  assert.equal(alternatives.length, 3, "overlapping four-beat hops collapse to distinct eight-beat windows");
  assert.ok(alternatives.every((candidate) => candidate.basis === "rhythm-harmony-phrase"));
  assert.ok(alternatives.every((candidate) => candidate.automaticEligible && candidate.auditionOnlyReason === null));
  assert.deepEqual(alternatives.map((candidate) => candidate.donorWindowStartMs), [0, 8_000, 16_000]);
  assert.ok(alternatives.every((candidate) =>
    candidate.rhythmSimilarity !== null
    && candidate.harmonySimilarity !== null
    && candidate.durationSimilarity !== null
    && candidate.rhythmMeasurementConfidence === 0.95
    && candidate.harmonyMeasurementConfidence === 0.95
    && candidate.recipientBeatConfidence === 0.95
    && candidate.donorBeatConfidence === 0.95,
  ));
  assert.equal(alternatives[0]?.donorEntryMs, 3_000);
  const stemBoundedAlternatives = liveStemSectionAlignmentCandidates(
    [recipient],
    [donor],
    5,
    1,
    { ...evidence, donorStemDurationMs: 16_000 },
  );
  assert.deepEqual(
    stemBoundedAlternatives.map((candidate) => candidate.donorWindowEndMs),
    [4_000, 12_000],
    "candidate windows that run beyond the actual separated vocal file are not offered",
  );
  assert.deepEqual(
    liveStemSectionAlignmentCandidates(
      [recipient],
      [donor],
      5,
      1,
      { ...evidence, donorStemDurationMs: 3_999 },
    ),
    [],
    "a donor file shorter than the measured window has no automatic entry",
  );
  const first = alternatives[0]!;
  assert.equal(
    liveStemAutomaticEntryChoice(alternatives, 5, 1),
    first,
    "direct vocal selection must use the strongest measured window instead of starting at donor time zero",
  );
  assert.equal(liveStemAutomaticEntryChoice(alternatives, 5, 1.1), null,
    "direct selection rejects candidates after a tempo change");
  assert.equal(liveStemCandidateDonorEntryMs(first, 5.5, 1), 3_500,
    "applying a reviewed choice follows the live clock within the same window");
  assert.equal(liveStemCandidateDonorEntryMs(first, 6, 1), null, "the window end is exclusive");
  assert.equal(liveStemCandidateDonorEntryMs(first, 1, 1), null, "seeking before the window invalidates the choice");
  assert.equal(liveStemCandidateDonorEntryMs(first, 5, 1.1), null, "a changed tempo match needs fresh evidence");
  assert.equal(liveStemCandidateDonorEntryMs(first, Number.NaN, 1), null);
  assert.deepEqual(
    liveStemSectionAlignment([recipient], [donor], 5, 1, evidence),
    { offsetSeconds: alternatives[0]?.offsetSeconds, basis: alternatives[0]?.basis },
    "legacy automatic alignment still selects the strongest alternative",
  );
  assert.equal(liveStemSectionAlignmentCandidates([recipient], [donor], 5, 1, evidence, 2).length, 2);
});

test("same-role stem activity resolves otherwise-equal live swap windows without rejecting the fallback", () => {
  const recipient = testLongSourceSection("a".repeat(64), [
    testRollingWindowWithRoleActivity(0, [1, 1, 1, 1, 0, 0, 0, 0]),
  ]);
  const donor = testLongSourceSection("b".repeat(64), [
    testRollingWindowWithRoleActivity(8, [1, 1, 1, 1, 1, 1, 1, 1]),
    testRollingWindowWithRoleActivity(32, [1, 1, 1, 1, 0, 0, 0, 0]),
  ]);
  const evidence = testLiveStemEvidence({
    recipientBeatGridMs: Array.from({ length: 49 }, (_, index) => index * 500),
    donorBeatGridMs: Array.from({ length: 49 }, (_, index) => index * 500),
    stemType: "drums",
  });

  const candidates = liveStemSectionAlignmentCandidates([recipient], [donor], 1, 1, evidence);
  assert.equal(candidates.length, 2, "both musically qualifying source windows remain available");
  assert.equal(candidates[0]?.donorWindowStartMs, 16_000,
    "when rhythm, harmony, duration and vocal evidence tie, prefer the window whose isolated drum drop matches the host");
  assert.equal(candidates[0]?.roleActivityType, "drums");
  assert.equal(candidates[0]?.roleActivitySimilarity, 1);
  assert.equal(candidates[1]?.roleActivitySimilarity, 0.5);

  const withoutRoleRequest = liveStemSectionAlignmentCandidates(
    [recipient],
    [donor],
    1,
    1,
    { ...evidence, stemType: undefined },
  );
  assert.equal(withoutRoleRequest.length, 2);
  assert.ok(withoutRoleRequest.every((candidate) => candidate.roleActivitySimilarity === null),
    "missing role intent leaves the established candidate ordering evidence untouched");
});

test("vocal replacements rank confident vocal timing ahead of small music-score differences", () => {
  const checksum = "a".repeat(64);
  const recipient = testLongSourceSection(checksum, [
    testRollingWindow(0, 0),
  ]);
  const slightlyDifferentDonorWindow: PassageRollingWindow = {
    ...testRollingWindow(8, 0),
    rhythm: testEvidence(testRhythm(0).map((value) => value === 0 ? 0.177 : value)),
    chroma: testEvidence(testChroma().map((value) => value === 0 ? 0.127 : value)),
  };
  const donor = testLongSourceSection("b".repeat(64), [
    testRollingWindow(0, 0),
    slightlyDifferentDonorWindow,
  ]);
  const recipientBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 500);
  const donorBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 500);
  const evidence = testLiveStemEvidence({
    recipientBeatGridMs,
    donorBeatGridMs,
    stemType: "vocals",
    recipientVoicedPhraseStartsMs: [
      { startMs: 500, confidence: 0.9 },
      { startMs: 1_500, confidence: 0.9 },
      { startMs: 2_500, confidence: 0.9 },
      { startMs: 3_500, confidence: 0.9 },
    ],
    donorVoicedPhraseStartsMs: [
      { startMs: 500, confidence: 0.9 },
      { startMs: 1_500, confidence: 0.9 },
      { startMs: 2_500, confidence: 0.9 },
      { startMs: 3_900, confidence: 0.9 },
      { startMs: 4_500, confidence: 0.9 },
      { startMs: 5_500, confidence: 0.9 },
      { startMs: 6_500, confidence: 0.9 },
      { startMs: 7_500, confidence: 0.9 },
      { startMs: 7_900, confidence: 0.7 },
    ],
  });

  const candidates = liveStemSectionAlignmentCandidates([recipient], [donor], 1, 1, evidence);
  assert.equal(candidates.length, 2);
  assert.ok((candidates[0]?.rhythmSimilarity ?? 1) < (candidates[1]?.rhythmSimilarity ?? 0),
    "the later donor window has a slightly weaker but still eligible music fingerprint");
  assert.equal(candidates[0]?.donorWindowStartMs, 4_000,
    "a vocal donor with the stronger voice-run timing match ranks first after music eligibility gates pass");
  assert.ok(Math.abs((candidates[0]?.vocalTimingSimilarity ?? 0) - (7.2 / 7.9)) < 1e-9,
    `confidence-weighted event matching gives the low-confidence unmatched onset less influence: ${
      JSON.stringify(candidates.map((candidate) => ({
        start: candidate.donorWindowStartMs,
        similarity: candidate.vocalTimingSimilarity,
        count: candidate.vocalTimingDonorEventCount,
      })))
    }`);

  const withoutVocalEvidence = liveStemSectionAlignmentCandidates(
    [recipient],
    [donor],
    1,
    1,
    { ...evidence, recipientVoicedPhraseStartsMs: undefined, donorVoicedPhraseStartsMs: undefined },
  );
  assert.equal(withoutVocalEvidence[0]?.donorWindowStartMs, 0,
    "without paired vocal timing, the established musical score remains the ranking basis");
});

test("vocal donor ranking uses voiced-run duration and rests after matched phrase starts", () => {
  const checksum = "a".repeat(64);
  const recipient = testLongSourceSection(checksum, [testRollingWindow(0, 0)]);
  const donor = testLongSourceSection("b".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(8, 0),
  ]);
  const recipientBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 500);
  const donorBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 500);
  const recipientVoicedPhraseStartsMs = [500, 1_500, 2_500, 3_500]
    .map((startMs) => ({ startMs, confidence: 0.9 }));
  const donorVoicedPhraseStartsMs = [500, 1_500, 2_500, 3_500, 4_500, 5_500, 6_500, 7_500]
    .map((startMs) => ({ startMs, confidence: 0.9 }));
  const evidence = testLiveStemEvidence({
    recipientBeatGridMs,
    donorBeatGridMs,
    stemType: "vocals",
    recipientVoicedPhraseStartsMs,
    donorVoicedPhraseStartsMs,
    recipientVoicedPhraseIntervals: [
      { startMs: 500, endMs: 900, confidence: 0.9 },
      { startMs: 1_500, endMs: 1_900, confidence: 0.9 },
      { startMs: 2_500, endMs: 2_900, confidence: 0.9 },
      { startMs: 3_500, endMs: 3_900, confidence: 0.9 },
    ],
    donorVoicedPhraseIntervals: [
      { startMs: 500, endMs: 550, confidence: 0.9 },
      { startMs: 1_500, endMs: 1_550, confidence: 0.9 },
      { startMs: 2_500, endMs: 2_550, confidence: 0.9 },
      { startMs: 3_500, endMs: 3_550, confidence: 0.9 },
      { startMs: 4_500, endMs: 4_900, confidence: 0.9 },
      { startMs: 5_500, endMs: 5_900, confidence: 0.9 },
      { startMs: 6_500, endMs: 6_900, confidence: 0.9 },
      { startMs: 7_500, endMs: 7_900, confidence: 0.9 },
    ],
  });

  const candidates = liveStemSectionAlignmentCandidates([recipient], [donor], 1, 1, evidence);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0]?.vocalTimingSimilarity, candidates[1]?.vocalTimingSimilarity,
    "both alternatives have matching phrase entries");
  assert.equal(candidates[0]?.donorWindowStartMs, 4_000,
    "the entry-tied donor that preserves voiced extents and rests ranks ahead");
  assert.equal(candidates[0]?.vocalPhraseShapeSimilarity, 1);
  assert.ok((candidates[1]?.vocalPhraseShapeSimilarity ?? 1) < 1,
    "the first donor passage sustains only 50 ms after each otherwise matching start");
  assert.equal(candidates[0]?.vocalPhraseShapeBasis, "voiced-run");

  const withoutIntervals = liveStemSectionAlignmentCandidates(
    [recipient],
    [donor],
    1,
    1,
    {
      ...evidence,
      recipientVoicedPhraseIntervals: undefined,
      donorVoicedPhraseIntervals: undefined,
    },
  );
  assert.equal(withoutIntervals[0]?.donorWindowStartMs, 0,
    "unavailable interval extents do not manufacture a duration-based preference");
});

test("low-confidence vocal entry leads remain audition-only and never auto-apply", () => {
  const checksum = "a".repeat(64);
  const recipient = testLongSourceSection(checksum, [testRollingWindow(0, 0)]);
  const donor = testLongSourceSection("b".repeat(64), [
    testRollingWindow(0, 0, 3),
    testRollingWindow(8, 0, 3),
  ]);
  const recipientBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 500);
  const donorBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 550);
  const evidence = testLiveStemEvidence({
    stemType: "vocals",
    recipientBeatGridMs,
    donorBeatGridMs,
    recipientKeyConfidence: 0.2,
    donorKeyConfidence: 0.2,
    recipientVoicedPhraseIntervals: [
      { startMs: 500, endMs: 900, confidence: 0.9 },
      { startMs: 1_500, endMs: 1_900, confidence: 0.9 },
      { startMs: 2_500, endMs: 2_900, confidence: 0.9 },
      { startMs: 3_500, endMs: 3_900, confidence: 0.9 },
    ],
    donorVoicedPhraseIntervals: [
      { startMs: 500, endMs: 550, confidence: 0.9 },
      { startMs: 1_500, endMs: 1_550, confidence: 0.9 },
      { startMs: 2_500, endMs: 2_550, confidence: 0.9 },
      { startMs: 3_500, endMs: 3_550, confidence: 0.9 },
      { startMs: 4_900, endMs: 5_300, confidence: 0.9 },
      { startMs: 5_900, endMs: 6_300, confidence: 0.9 },
      { startMs: 6_900, endMs: 7_300, confidence: 0.9 },
      { startMs: 7_900, endMs: 8_300, confidence: 0.9 },
    ],
  });

  const candidates = liveStemSectionAlignmentCandidates([recipient], [donor], 1, 1, evidence);
  assert.ok(candidates.length > 0, "measured timing leads remain available for a person to audition");
  assert.ok(candidates.every((candidate) => !candidate.automaticEligible));
  assert.match(candidates[0]?.auditionOnlyReason ?? "", /harmony fit is below/i);
  assert.equal(candidates[0]?.donorWindowStartMs, 4_400,
    "the longer donor vocal runs rank ahead of the same-entry short runs");
  assert.equal(liveStemAutomaticEntryChoice(candidates, 1, 1), null,
    "an uncertain harmonic pairing is never selected automatically");
  assert.equal(liveStemSectionAlignment([recipient], [donor], 1, 1, evidence), null,
    "persisted playback does not silently apply an audition-only lead");
});

test("live vocal alternatives rank beat-mapped phrase timing without replacing music evidence", () => {
  const checksum = "a".repeat(64);
  const recipient = testLongSourceSection(checksum, [
    testRollingWindow(0, 0),
    testRollingWindow(4, 0),
    testRollingWindow(8, 0),
  ]);
  const donor = testLongSourceSection("b".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(8, 0),
    testRollingWindow(16, 0),
    testRollingWindow(24, 0),
  ]);
  const recipientBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 500);
  const donorBeatGridMs = Array.from({ length: 49 }, (_, index) => index * 600);
  const evidence = testLiveStemEvidence({
    stemType: "vocals",
    recipientBeatGridMs,
    donorBeatGridMs,
    recipientVoicedPhraseStartsMs: [
      { startMs: 3_000, confidence: 0.9 },
      { startMs: 3_200, confidence: 0.9 },
    ],
    donorVoicedPhraseStartsMs: [
      { startMs: 1_344, confidence: 0.9 },
      { startMs: 1_452, confidence: 0.9 },
      { startMs: 6_144, confidence: 0.9 },
      { startMs: 6_252, confidence: 0.9 },
      { startMs: 10_000, confidence: 0.9 },
      { startMs: 10_200, confidence: 0.9 },
      { startMs: 15_800, confidence: 0.9 },
      { startMs: 16_000, confidence: 0.9 },
    ],
  });

  const candidates = liveStemSectionAlignmentCandidates([recipient], [donor], 5, 5 / 6, evidence);
  assert.ok(candidates.length >= 3);
  assert.deepEqual(
    candidates.slice(0, 2).map((candidate) => candidate.donorWindowStartMs),
    [0, 4_800],
    "cross-tempo windows with matching phrase starts rank above mismatched starts",
  );
  assert.ok(candidates.slice(0, 2).every((candidate) =>
    candidate.vocalTimingSimilarity === 1
    && candidate.vocalTimingBasis === "voiced-phrase"
    && candidate.vocalTimingMatchedEvents === 2
    && candidate.rhythmSimilarity !== null
    && candidate.harmonySimilarity !== null,
  ), "both close phrase starts must receive distinct recipient matches");
  assert.ok(candidates.some((candidate) =>
    candidate.vocalTimingSimilarity === 0
    && candidate.vocalTimingBasis === "voiced-phrase",
  ));
  assert.ok(candidates.filter((candidate) => candidate.vocalTimingSimilarity === 0)
    .every((candidate) => !candidate.automaticEligible
      && candidate.auditionOnlyReason?.includes("no aligned phrase or voiced coverage")),
  "a measured absence of matching vocal timing cannot auto-apply");

  const withoutVocalTiming = liveStemSectionAlignmentCandidates(
    [recipient],
    [donor],
    5,
    5 / 6,
    testLiveStemEvidence({ recipientBeatGridMs, donorBeatGridMs, stemType: "vocals" }),
  );
  assert.ok(withoutVocalTiming.length > 0);
  assert.ok(withoutVocalTiming.every((candidate) =>
    candidate.vocalTimingSimilarity === null && candidate.vocalTimingBasis === null,
  ), "missing paired vocal evidence stays unavailable and does not fabricate a score");
  assert.ok(withoutVocalTiming.every((candidate) => !candidate.automaticEligible
    && candidate.auditionOnlyReason?.includes("paired vocal phrase/activity timing is unavailable")),
  "musical-window similarity without vocal timing remains audition-only for lead vocals");

  const activityFallback = liveStemSectionAlignmentCandidates(
    [recipient],
    [donor],
    5,
    5 / 6,
    testLiveStemEvidence({
      recipientBeatGridMs,
      donorBeatGridMs,
      recipientVocalActivityStartsMs: [
        { startMs: 3_000, confidence: 0.9 },
        { startMs: 3_200, confidence: 0.9 },
      ],
      donorVocalActivityStartsMs: [
        { startMs: 1_344, confidence: 0.9 },
        { startMs: 1_452, confidence: 0.9 },
        { startMs: 6_144, confidence: 0.9 },
        { startMs: 6_252, confidence: 0.9 },
        { startMs: 10_000, confidence: 0.9 },
        { startMs: 10_200, confidence: 0.9 },
        { startMs: 15_800, confidence: 0.9 },
        { startMs: 16_000, confidence: 0.9 },
      ],
    }),
  );
  assert.ok(activityFallback.some((candidate) =>
    candidate.vocalTimingSimilarity === 1
      && candidate.vocalTimingBasis === "vocal-activity",
  ), "paired vocal-activity starts remain useful when voiced phrase starts are unavailable");
});

test("one weak section elsewhere does not block a confident live phrase match", () => {
  const recipientChecksum = "a".repeat(64);
  const donorChecksum = "b".repeat(64);
  const recipient = testSourceSection(0, recipientChecksum, [
    testRollingWindow(0, 0),
    testRollingWindow(4, 0),
    testRollingWindow(8, 0),
  ]);
  const donor = testSourceSection(0, donorChecksum, [
    testRollingWindow(0, 1, 6),
    testRollingWindow(4, 2, 6),
    testRollingWindow(8, 0),
  ]);
  const weakSection = (sectionIndex: number, checksum: string) => ({
    ...testSourceSection(sectionIndex, checksum, []),
    sectionIndex,
    startMs: 8_000,
    endMs: 16_000,
    startBeatIndex: 16,
    endBeatIndex: 32,
    labelConfidence: 0,
    structuralConfidence: 0.2,
  });
  const recipientSections = [recipient, weakSection(1, recipientChecksum)];
  const donorSections = [donor, weakSection(1, donorChecksum)];
  const ratio = 109.0909090909 / 120;
  const evidence = testLiveStemEvidence({
    donorBeatGridMs: Array.from({ length: 17 }, (_, index) => index * 550),
    donorBpm: 109.0909090909,
  });

  const confidentMatch = liveStemSectionAlignment(recipientSections, donorSections, 5, ratio, evidence);
  assert.equal(confidentMatch?.basis, "rhythm-harmony-phrase");
  assert.ok(confidentMatch !== null && Math.abs(confidentMatch.offsetSeconds - 2) < 0.001);
  assert.equal(
    liveStemSectionAlignment(recipientSections, donorSections, 10, ratio, evidence),
    null,
    "a weak active section must remain ineligible even when other sections have fingerprints",
  );
});

test("strong local phrase evidence can align at native pace when global BPM confidence is weak", () => {
  const recipient = testSourceSection(0, "a".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(4, 0),
    testRollingWindow(8, 0),
  ]);
  const donor = testSourceSection(0, "b".repeat(64), [
    testRollingWindow(0, 1, 6),
    testRollingWindow(4, 2, 6),
    testRollingWindow(8, 0),
  ]);
  const donorBpm = 60_000 / 505;
  const evidence = testLiveStemEvidence({
    recipientBeatGridMs: Array.from({ length: 17 }, (_, index) => index * 500),
    donorBeatGridMs: Array.from({ length: 17 }, (_, index) => index * 505),
    donorBpm,
    recipientBpmConfidence: 0.42,
    donorBpmConfidence: 0.38,
    recipientBeatConfidence: 0.81,
    donorBeatConfidence: 0.67,
  });

  const ratio = liveStemTempoStretchRatio(120, donorBpm, evidence);
  assert.equal(ratio, 1, "uncertain global tempo must not authorize stretching");
  const alignment = liveStemSectionAlignment([recipient], [donor], 5, ratio!, evidence);
  assert.equal(alignment?.basis, "rhythm-harmony-phrase");
  assert.ok(alignment !== null && Math.abs(alignment.offsetSeconds - 2.04) < 0.001);
});

test("live stem phrase mapping rejects conflicting fingerprints and stale provenance", () => {
  const recipient = testSourceSection(0, "a".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(4, 0),
    testRollingWindow(8, 0),
  ], "chorus");
  const conflictingDonor = testSourceSection(0, "b".repeat(64), [
    testRollingWindow(0, 1, 6),
    testRollingWindow(4, 1, 6),
    testRollingWindow(8, 1, 6),
  ], "chorus");
  const staleDonor = {
    ...conflictingDonor,
    passageFingerprint: testPassageFingerprint("c".repeat(64), [
      testRollingWindow(0, 0),
      testRollingWindow(4, 0),
      testRollingWindow(8, 0),
    ]),
  };
  const evidence = testLiveStemEvidence();

  assert.equal(liveStemSectionOffsetSeconds([recipient], [conflictingDonor], 5, 1, evidence), null,
    "a same-name section cannot override conflicting measured rhythm and harmony");
  assert.equal(liveStemSectionOffsetSeconds([recipient], [staleDonor], 5, 1, evidence), null,
    "a fingerprint from a different source checksum cannot align a live stem");
  assert.equal(
    liveStemBeatOffsetSeconds(evidence.recipientBeatGridMs, evidence.donorBeatGridMs, 1),
    0,
    "the caller still has a verified beat-phase fallback when phrase evidence fails",
  );
});

test("live stem phrase mapping permits only key-authorized small chroma transpositions", () => {
  const recipient = testSourceSection(0, "a".repeat(64), [
    testRollingWindow(0, 0),
    testRollingWindow(4, 0),
    testRollingWindow(8, 0),
  ]);
  const transposedDonor = testSourceSection(0, "b".repeat(64), [
    testRollingWindow(0, 1, 6),
    testRollingWindow(4, 2, 6),
    testRollingWindow(8, 0, 1),
  ]);
  const evidence = testLiveStemEvidence({
    donorKey: "C# major",
    donorKeyConfidence: 0.95,
  });

  assert.equal(liveStemSectionOffsetSeconds([recipient], [transposedDonor], 5, 1, evidence), 2);
  assert.equal(liveStemSectionOffsetSeconds(
    [recipient],
    [transposedDonor],
    5,
    1,
    { ...evidence, donorKeyConfidence: 0.4 },
  ), null, "untrusted key labels cannot authorize a fingerprint transposition");
});

import {
  MAX_CROSSFADE_SECONDS,
  automaticCueTiming,
  automaticTransitionCue,
  beatAlignedTransitionStart,
  crossfadeCancel,
  crossfadeEnvelope,
  scaleCrossfadeStemVolumes,
  defaultTransitionConfig,
  hasReliableLiveStemBeatEvidence,
  hasReliableLiveStemTempoEvidence,
  keyCompatibility,
  keyCompatibilityEvidence,
  liveStemTempoStretchRatio,
  nextSessionTrack,
  normalizeManualTempoBpm,
  normalizeTransitionConfig,
  tempoCompatibility,
  validateStemSwap,
  compatibilityEvidence,
  TRANSITION_MODES,
} from "./session-logic";
import {
  defaultPerformance,
  normalizePerformance,
  nextPerformanceBoundary,
  planLiveStemSwapBoundary,
  performMix,
  performanceTick,
} from "./performance";

// ------------------------------------------------------------ transitions

test("transition config: valid modes round-trip, invalid rejected", () => {
  const manual = normalizeTransitionConfig({ mode: "manual", crossfadeSeconds: 4, keepStems: ["drums"] });
  assert.deepEqual(manual, { mode: "manual", crossfadeSeconds: 4, keepStems: ["drums"] });
  const beat = normalizeTransitionConfig({ mode: "beat", crossfadeSeconds: 0, keepStems: [] });
  assert.deepEqual(beat, { mode: "beat", crossfadeSeconds: 0, keepStems: [] });
  assert.equal(normalizeTransitionConfig({ mode: "timecode", crossfadeSeconds: 4 }), null);
  assert.equal(normalizeTransitionConfig({ mode: "manual", crossfadeSeconds: -1 }), null);
  assert.equal(normalizeTransitionConfig({ mode: "manual", crossfadeSeconds: MAX_CROSSFADE_SECONDS + 1 }), null);
  assert.equal(normalizeTransitionConfig(null), null);
  assert.equal(normalizeTransitionConfig("manual"), null);
  assert.deepEqual(
    normalizeTransitionConfig({ mode: "meeting-point", crossfadeSeconds: 6, keepStems: ["vocals"] }),
    { mode: "manual", crossfadeSeconds: 6, keepStems: ["vocals"] },
    "legacy stored meeting-point settings use the supported current-position crossfade",
  );
  // junk keepStems entries are dropped, duplicates deduped
  const cleaned = normalizeTransitionConfig({ mode: "manual", crossfadeSeconds: 1, keepStems: ["drums", "drums", "", 42, "bass"] });
  assert.deepEqual(cleaned?.keepStems, ["drums", "bass"]);
  assert.deepEqual(defaultTransitionConfig(), { mode: "manual", crossfadeSeconds: 4, keepStems: [] });
});

test("performance mix restores an exact pre-isolation fader state", () => {
  const before = { vocals: 0.43, drums: 0, bass: 1.25, other: 0.72 };
  const isolated = performMix(before, defaultPerformance(), { kind: "isolate", stem: "vocals" }, Object.keys(before));
  assert.deepEqual(isolated.mix, { vocals: 0.43, drums: 0, bass: 0, other: 0 });
  assert.equal(isolated.performance.isolatedStem, "vocals");

  const restored = performMix(
    isolated.mix,
    isolated.performance,
    { kind: "isolate", stem: "vocals" },
    Object.keys(before),
  );
  assert.deepEqual(restored.mix, before);
  assert.equal(restored.performance.isolatedStem, null);
});

test("performance mute remembers and restores the last fader level", () => {
  const muted = performMix({ vocals: 0.61, drums: 1 }, defaultPerformance(), { kind: "mute", stem: "vocals" }, ["vocals", "drums"]);
  assert.equal(muted.mix.vocals, 0);
  const restored = performMix(muted.mix, muted.performance, { kind: "mute", stem: "vocals" }, ["vocals", "drums"]);
  assert.equal(restored.mix.vocals, 0.61);
});

test("muting during isolate restores the previous layers before muting", () => {
  const before = { vocals: 0.7, drums: 0.3, bass: 1.2 };
  const isolated = performMix(before, defaultPerformance(), { kind: "isolate", stem: "vocals" }, Object.keys(before));
  const muted = performMix(isolated.mix, isolated.performance, { kind: "mute", stem: "drums" }, Object.keys(before));
  assert.deepEqual(muted.mix, { vocals: 0.7, drums: 0, bass: 1.2 });
  assert.equal(muted.performance.isolatedStem, null);
});

test("performance config validates bounded recall and paired isolation state", () => {
  const config = { ...defaultPerformance(), snap: "beat" as const, recall: { vocals: 0.5 } };
  assert.deepEqual(normalizePerformance(config), config);
  assert.equal(normalizePerformance({ ...config, recall: { vocals: 3 } }), null);
  assert.equal(normalizePerformance({ ...config, isolatedStem: "vocals" }), null);
});

test("performance snap requires a measured grid and never guesses bar downbeats", () => {
  const grid = [0, 500, 1000, 1500, 2000];
  assert.equal(nextPerformanceBoundary(0.1, grid, "beat"), 0.5);
  assert.equal(nextPerformanceBoundary(0.1, grid, "half"), 0.25);
  assert.equal(nextPerformanceBoundary(0.1, grid, "quarter"), 0.125);
  assert.equal(nextPerformanceBoundary(0.1, grid, "bar"), null);
  assert.equal(nextPerformanceBoundary(0.1, grid, "bar", [0, 2000, 4000]), 2);
  assert.equal(nextPerformanceBoundary(0.1, null, "beat"), null);
  assert.equal(nextPerformanceBoundary(0.1, [0, 500, 450], "beat"), null);
});

test("performance snap leaves enough lead for the scheduled audio callback", () => {
  const grid = [0, 1000, 2000, 3000];
  assert.equal(nextPerformanceBoundary(0.9, grid, "beat", undefined, 0.18), 2);
  assert.equal(nextPerformanceBoundary(0.75, grid, "beat", undefined, 0.18), 1);
  assert.equal(nextPerformanceBoundary(0.41, grid, "half", undefined, 0.12), 1);
});

test("live donor snap plans against the verified receiving beat and leaves snap-off immediate", () => {
  const off = planLiveStemSwapBoundary({
    snap: "off",
    playing: true,
    beatEvidenceReliable: true,
    downbeatEvidenceReliable: false,
    positionSeconds: 0.9,
    beatGridMs: [0, 500, 1000, 1500],
    downbeatGridMs: null,
    contextTimeAtPosition: () => 12,
  });
  assert.deepEqual(off, {
    requested: false,
    status: "off",
    targetPositionSeconds: null,
    activationTime: null,
  });

  const planned = planLiveStemSwapBoundary({
    snap: "beat",
    playing: true,
    beatEvidenceReliable: true,
    downbeatEvidenceReliable: false,
    positionSeconds: 0.9,
    beatGridMs: [0, 500, 1000, 1500],
    downbeatGridMs: null,
    contextTimeAtPosition: target => 12 + (target - 0.9),
  });
  assert.deepEqual(planned, {
    requested: true,
    status: "scheduled",
    targetPositionSeconds: 1.5,
    activationTime: 12.6,
  });
});

test("live donor snap refuses unreliable, missing, or unmappable beat evidence", () => {
  const makePlan = (overrides: Partial<Parameters<typeof planLiveStemSwapBoundary>[0]>) =>
    planLiveStemSwapBoundary({
      snap: "beat",
      playing: true,
      beatEvidenceReliable: true,
    downbeatEvidenceReliable: false,
      positionSeconds: 0.9,
      beatGridMs: [0, 500, 1000, 1500],
    downbeatGridMs: null,
      contextTimeAtPosition: () => 12,
      ...overrides,
    });
  assert.equal(makePlan({ beatEvidenceReliable: false }).status, "unavailable");
  assert.equal(makePlan({ beatGridMs: null }).status, "unavailable");
  assert.equal(makePlan({ contextTimeAtPosition: () => null }).status, "unavailable");
});

test("bar donor snap requires verified downbeats and schedules on a measured bar boundary", () => {
  const input = {
    snap: "bar" as const,
    playing: true,
    beatEvidenceReliable: true,
    downbeatEvidenceReliable: true,
    positionSeconds: 1.1,
    beatGridMs: Array.from({ length: 17 }, (_, index) => index * 500),
    downbeatGridMs: [0, 2000, 4000, 6000, 8000],
    contextTimeAtPosition: (target: number) => 4 + (target - 1.1),
  };
  assert.deepEqual(planLiveStemSwapBoundary(input), {
    requested: true,
    status: "scheduled",
    targetPositionSeconds: 2,
    activationTime: 4.9,
  });
  assert.equal(planLiveStemSwapBoundary({
    ...input,
    downbeatEvidenceReliable: false,
  }).status, "unavailable");
  assert.equal(planLiveStemSwapBoundary({
    ...input,
    downbeatGridMs: null,
  }).status, "unavailable");
});

test("performance boundary rejects late or interrupted source-clock callbacks", () => {
  assert.equal(performanceTick(1, 0.8, 0.9, true), "wait");
  assert.equal(performanceTick(1, 0.9, 1, true), "apply");
  assert.equal(performanceTick(1, 0.9, 1.2, true), "cancel");
  assert.equal(performanceTick(1, 1, 0.7, true), "cancel");
  assert.equal(performanceTick(1, 0.9, 1, false), "cancel");
});

test("crossfade envelope: equal-power throughout with exact endpoints", () => {
  assert.deepEqual(crossfadeEnvelope(0, 4), { fromGain: 1, toGain: 0, done: false });
  const midpoint = crossfadeEnvelope(2, 4);
  assert.ok(Math.abs(midpoint.fromGain - Math.SQRT1_2) < 1e-12);
  assert.ok(Math.abs(midpoint.toGain - Math.SQRT1_2) < 1e-12);
  for (const progress of [0.1, 0.25, 0.5, 0.75, 0.9]) {
    const state = crossfadeEnvelope(progress * 4, 4);
    assert.ok(Math.abs(state.fromGain ** 2 + state.toGain ** 2 - 1) < 1e-12,
      `crossfade power stays constant at ${progress * 100}%`);
  }
  const end = crossfadeEnvelope(4, 4);
  assert.deepEqual(end, { fromGain: 0, toGain: 1, done: true });
  assert.deepEqual(crossfadeEnvelope(9, 4), { fromGain: 0, toGain: 1, done: true }, "stays done after the end");
  assert.deepEqual(crossfadeEnvelope(-3, 4), { fromGain: 1, toGain: 0, done: false }, "negative elapsed = not started");
});

test("crossfade envelope: zero duration is an immediate hard cut", () => {
  assert.deepEqual(crossfadeEnvelope(0.001, 0), { fromGain: 0, toGain: 1, done: true });
  assert.deepEqual(crossfadeEnvelope(0, 0), { fromGain: 0, toGain: 1, done: true });
});

test("crossfade stem levels preserve balance and explicit keeps", () => {
  const source = { vocals: 0.42, drums: 0.78, bass: 0.31, other: 1 };
  assert.deepEqual(scaleCrossfadeStemVolumes(source, [], 0.5), {
    vocals: 0.21,
    drums: 0.39,
    bass: 0.155,
    other: 0.5,
  });
  assert.deepEqual(scaleCrossfadeStemVolumes(source, ["vocals"], 0.5), {
    vocals: 0.42,
    drums: 0.39,
    bass: 0.155,
    other: 0.5,
  });
});

for (const kind of ["source-to-stems", "stems-to-stems"] as const) {
  test(`${kind}: unequal stem levels receive exactly one equal-power envelope`, () => {
    const outgoing: Record<string, number> = kind === "source-to-stems"
      ? { source: 1 }
      : { vocals: 0.42, drums: 0.78, bass: 0, other: 0.31 };
    const incoming = { vocals: 0.63, drums: 0.29, bass: 0.81, other: 0 };
    const energy = (mix: Record<string, number>) =>
      Object.values(mix).reduce((sum, gain) => sum + gain * gain, 0);
    for (const master of [0, 0.37, 1]) {
      const fromPower = energy(outgoing) * master * master;
      const toPower = energy(incoming) * master * master;
      for (let step = 0; step <= 100; step++) {
        const envelope = crossfadeEnvelope(step / 25, 4);
        const from = scaleCrossfadeStemVolumes(outgoing, [], envelope.fromGain);
        // Incoming playback uses its unchanged faders and a deck master
        // envelope. Outgoing stems instead receive the envelope at each fader.
        const fromOutput = Object.fromEntries(Object.entries(from).map(([stem, gain]) => [stem, gain * master]));
        const toOutput = Object.fromEntries(Object.entries(incoming).map(([stem, gain]) => [stem, gain * master * envelope.toGain]));
        for (const [stem, level] of Object.entries(outgoing)) {
          assert.ok(Math.abs(fromOutput[stem] - level * master * envelope.fromGain) < 1e-12,
            `${stem} must not receive a squared fade or lose its saved balance`);
        }
        const expectedPower = fromPower * envelope.fromGain ** 2 + toPower * envelope.toGain ** 2;
        const actualPower = energy(fromOutput) + energy(toOutput);
        assert.ok(Math.abs(actualPower - expectedPower) < 1e-12);
        // Unequal source/stem baselines need not have identical RMS. Their
        // uncorrelated power must interpolate between those measured baselines.
        assert.ok(actualPower >= Math.min(fromPower, toPower) - 1e-12);
        assert.ok(actualPower <= Math.max(fromPower, toPower) + 1e-12);
        assert.equal(toOutput.other, 0, "a muted incoming layer stays muted");
        if ("bass" in outgoing) assert.equal(fromOutput.bass, 0, "a muted outgoing layer stays muted");
      }
    }
  });
}

test("crossfade cancel: freezes both decks at the cancel point, never advances", () => {
  const at = crossfadeCancel(1, 4);
  assert.ok(Math.abs(at.fromGain - Math.cos(Math.PI / 8)) < 1e-12);
  assert.ok(Math.abs(at.toGain - Math.sin(Math.PI / 8)) < 1e-12);
  assert.equal(at.done, false);
  assert.equal(at.advanced, false);
  const beforeStart = crossfadeCancel(0, 4);
  assert.deepEqual(beforeStart, { fromGain: 1, toGain: 0, done: false, advanced: false });
  const hardCut = crossfadeCancel(0.01, 0);
  assert.deepEqual(hardCut, { fromGain: 0, toGain: 1, done: true, advanced: false });
});

// ---------------------------------------------------------- tempo / key

test("tempo compatibility: close BPMs are compatible with a real ratio", () => {
  const near = tempoCompatibility(120, 122);
  assert.equal(near.compatible, true);
  assert.equal(near.ratio, 122 / 120);
  assert.match(near.reason, /close/i);
});

test("tempo compatibility: double/half locks are compatible, drift is not", () => {
  const half = tempoCompatibility(120, 61);
  assert.equal(half.compatible, true, "61 ≈ half of 120 (ratio 0.5083)");
  assert.match(half.reason, /half/i);
  const drift = tempoCompatibility(120, 140);
  assert.equal(drift.compatible, false);
  assert.match(drift.reason, /not be beat-locked/);
});

test("tempo compatibility: missing analysis is honest, never guessed", () => {
  const missing = tempoCompatibility(120, null);
  assert.equal(missing.compatible, false);
  assert.equal(missing.ratio, null);
  assert.match(missing.reason, /not complete/);
  assert.deepEqual(tempoCompatibility(null, null).ratio, null);
});

test("live stem tempo sync only stretches compatible analyzed tempos", () => {
  assert.equal(liveStemTempoStretchRatio(120, 124), 124 / 120);
  assert.equal(liveStemTempoStretchRatio(120, 60), 1, "half/double BPM locks keep donor pace instead of forcing a 2× vocal warp");
  assert.equal(liveStemTempoStretchRatio(60, 120), 1, "the inverse half/double lock also keeps native pace");
  assert.equal(liveStemTempoStretchRatio(103.359, 52.202), 1, "the tested low-confidence 2:1 estimate must not be stretched to half duration");
  assert.equal(liveStemTempoStretchRatio(120, 140), 140 / 120, "different tempos are processed rather than left unsynchronised");
  assert.equal(liveStemTempoStretchRatio(126, 101), 101 / 126);
  assert.equal(liveStemTempoStretchRatio(101, 126), 126 / 101);
  assert.equal(liveStemTempoStretchRatio(120, 90), null, "a 25%+ change is not forced automatically");
  assert.equal(liveStemTempoStretchRatio(120, 150), 1.25, "the safe automatic boundary is inclusive");
  assert.equal(liveStemTempoStretchRatio(120, 55), null, "a tempo ratio too far from a half-time lock is not stretched automatically");
  assert.equal(liveStemTempoStretchRatio(120, 250), null, "a tempo ratio too far from a double-time lock is not stretched automatically");
  assert.equal(liveStemTempoStretchRatio(0, 120), null);
  assert.equal(liveStemTempoStretchRatio(120, NaN), null);
  assert.equal(liveStemTempoStretchRatio(120, null), null, "missing donor analysis is not guessed");
});

test("only a complete single-donor drums, bass and other set defines an instrumental bed", () => {
  const complete = [
    { stemType: "drums", donorTrackId: "queen" },
    { stemType: "bass", donorTrackId: "queen" },
    { stemType: "other", donorTrackId: "queen" },
  ];
  assert.equal(completeInstrumentalBedDonorTrackId(complete), "queen");
  assert.equal(completeInstrumentalBedDonorTrackId(complete.slice(0, 2)), null);
  assert.equal(completeInstrumentalBedDonorTrackId([
    ...complete.slice(0, 2),
    { stemType: "other", donorTrackId: "another-track" },
  ]), null);
  assert.equal(completeInstrumentalBedDonorTrackId([
    ...complete,
    { stemType: "drums", donorTrackId: "queen" },
  ]), null, "duplicate role selection is not treated as a complete bed");
});

test("a drum donor becomes the live tempo master only with reliable paired tempo and beat evidence", () => {
  const confidentPair = {
    recipientBpmConfidence: 0.8,
    donorBpmConfidence: 0.8,
    recipientBeatConfidence: 0.75,
    donorBeatConfidence: 0.75,
  };
  const fitted = resolveLiveDrumTempoMaster(126, 110, confidentPair, true);
  assert.equal(fitted.master, "current-track");
  assert.equal(fitted.playbackRate, 1);
  const matched = resolveLiveDrumTempoMaster(126, 110, confidentPair);
  assert.equal(matched.master, "donor-drums");
  assert.equal(matched.playbackRate, 110 / 126);
  assert.match(matched.reason, /all receiving source stems/);

  const lowQueenTempoConfidence = resolveLiveDrumTempoMaster(126.048, 109.957, {
    recipientBpmConfidence: 0.697,
    donorBpmConfidence: 0.426,
    recipientBeatConfidence: 0.83,
    donorBeatConfidence: 0.642,
  });
  assert.equal(lowQueenTempoConfidence.master, "current-track");
  assert.equal(lowQueenTempoConfidence.playbackRate, 1);
  assert.match(lowQueenTempoConfidence.reason, /at least 0\.50/);

  assert.equal(resolveLiveDrumTempoMaster(120, 60, confidentPair).master, "current-track");
  assert.equal(resolveLiveDrumTempoMaster(120, 90, confidentPair).master, "current-track");
  assert.equal(resolveLiveDrumTempoMaster(120, null, confidentPair).master, "current-track");
});

test("real separated-drum confidence can safely unlock September-to-Queen tempo adaptation", () => {
  const grid = (bpm: number, count: number) =>
    Array.from({ length: count }, (_, index) => Math.round(index * 60_000 / bpm));
  // These measurements were obtained from the existing full-song separated
  // WAVs, not generated test audio: September 126.048 BPM and Queen 109.957 BPM.
  const september = selectLiveTempoAnalysis({
    bpm: 126.048,
    bpmConfidence: 0.697,
    beatConfidence: 0.938,
    beatGridMs: grid(126.048, 452),
    isolatedDrumTempo: {
      bpm: 126.048,
      bpmConfidence: 0.891,
      beatGridMs: grid(126.048, 452),
      beatConfidence: 0.975,
      stemAssetId: "september-drums",
      sourceChecksumSha256: "a".repeat(64),
      stemChecksumSha256: "b".repeat(64),
      analysisEngine: "arena-js-stem-analysis",
      analysisEngineVersion: "1.1.0",
    },
  });
  const queenInput = {
    bpm: 109.957,
    bpmConfidence: 0.426,
    beatConfidence: 0.642,
    beatGridMs: grid(109.957, 410),
    isolatedDrumTempo: {
      bpm: 109.957,
      bpmConfidence: 0.737,
      beatGridMs: grid(109.957, 410),
      beatConfidence: 0.744,
      stemAssetId: "queen-drums",
      sourceChecksumSha256: "c".repeat(64),
      stemChecksumSha256: "d".repeat(64),
      analysisEngine: "arena-js-stem-analysis",
      analysisEngineVersion: "1.1.0",
    },
  };
  const queen = selectLiveTempoAnalysis(queenInput);

  assert.equal(september.evidenceSource, "isolated-drums");
  assert.equal(queen.evidenceSource, "isolated-drums",
    "the stronger isolated drum evidence can replace the low-confidence full-mix BPM");
  assert.equal(
    selectLiveTempoAnalysis(bindIsolatedDrumTempoToStem(queenInput, "queen-drums")).evidenceSource,
    "isolated-drums",
    "the measured timing remains usable for the exact separated drum asset",
  );
  assert.equal(
    selectLiveTempoAnalysis(bindIsolatedDrumTempoToStem(queenInput, "queen-drums-v2")).evidenceSource,
    "full-mix",
    "a replacement drum asset cannot inherit another version's timing evidence",
  );
  assert.equal(
    selectLiveTempoAnalysis(bindIsolatedDrumTempoToStem(queenInput, null)).evidenceSource,
    "full-mix",
    "unknown selected stem identity does not authorize isolated-drum evidence",
  );
  const resolved = resolveLiveDrumTempoMaster(september.bpm, queen.bpm, {
    recipientBpmConfidence: september.bpmConfidence,
    donorBpmConfidence: queen.bpmConfidence,
    recipientBeatConfidence: september.beatConfidence,
    donorBeatConfidence: queen.beatConfidence,
  });
  assert.equal(resolved.master, "donor-drums");
  assert.ok(Math.abs(resolved.playbackRate - (109.957 / 126.048)) < 0.001);

  const conflict = selectLiveTempoAnalysis({
    bpm: 126,
    bpmConfidence: 0.72,
    beatConfidence: 0.7,
    beatGridMs: grid(126, 16),
    isolatedDrumTempo: {
      bpm: 110,
      bpmConfidence: 0.9,
      beatGridMs: grid(110, 16),
      beatConfidence: 0.9,
      stemAssetId: "conflicting-drums",
      sourceChecksumSha256: "e".repeat(64),
      stemChecksumSha256: "f".repeat(64),
      analysisEngine: "arena-js-stem-analysis",
      analysisEngineVersion: "1.1.0",
    },
  });
  assert.equal(conflict.evidenceSource, "full-mix",
    "material disagreement between full mix and isolated drums remains unresolved");
});

test("only a present separated drum asset can become the live tempo master", () => {
  assert.equal(hasUsableLiveDrumTempoDonor({ stemType: "drums", engine: "waveyard-four-stem-local" }), true);
  assert.equal(hasUsableLiveDrumTempoDonor(null), false);
  assert.equal(hasUsableLiveDrumTempoDonor({ stemType: "drums", engine: "passthrough-unseparated" }), false);
  assert.equal(hasUsableLiveDrumTempoDonor({ stemType: "bass", engine: "waveyard-four-stem-local" }), false);
});

test("manual tempo corrections are range checked and can resolve an uncertain half-time reading", () => {
  assert.equal(normalizeManualTempoBpm("126.1"), 126.1);
  assert.equal(normalizeManualTempoBpm("40"), 40);
  assert.equal(normalizeManualTempoBpm("300"), 300);
  assert.equal(normalizeManualTempoBpm(""), null);
  assert.equal(normalizeManualTempoBpm("39.9"), null);
  assert.equal(normalizeManualTempoBpm("300.1"), null);
  assert.equal(normalizeManualTempoBpm(Number.NaN), null);

  const uncertainAutoEvidence = {
    recipientBpmConfidence: 0.296,
    donorBpmConfidence: 0.8,
    recipientBeatConfidence: 0.2,
    donorBeatConfidence: 0.8,
  };
  assert.equal(
    liveStemTempoStretchRatio(71.777, 126, uncertainAutoEvidence),
    1,
    "an uncertain half-time-like automatic reading must not authorize stretching",
  );
  const userConfirmedTempoEvidence = {
    ...uncertainAutoEvidence,
    recipientBpmConfidence: 1,
  };
  assert.equal(
    liveStemTempoStretchRatio(normalizeManualTempoBpm("143.554"), 126, userConfirmedTempoEvidence),
    126 / 143.554,
    "a confirmed BPM can enable tempo matching without pretending the beat grid is reliable",
  );
  assert.equal(
    hasReliableLiveStemBeatEvidence(userConfirmedTempoEvidence),
    false,
    "manual BPM correction must not promote the independently measured beat grid",
  );
});

test("low-confidence timing analysis keeps swaps at native pace", () => {
  const reliable = {
    recipientBpmConfidence: 0.8,
    donorBpmConfidence: 0.7,
    recipientBeatConfidence: 0.6,
    donorBeatConfidence: 0.5,
  };
  const weakBeat = { ...reliable, recipientBeatConfidence: 0.197 };
  const testedTracks = {
    recipientBpmConfidence: 0.154,
    donorBpmConfidence: 0.437,
    recipientBeatConfidence: 0.156,
    donorBeatConfidence: 0.197,
  };

  assert.equal(hasReliableLiveStemTempoEvidence(reliable), true);
  assert.equal(hasReliableLiveStemBeatEvidence(reliable), true);
  assert.equal(hasReliableLiveStemTempoEvidence(weakBeat), true);
  assert.equal(hasReliableLiveStemBeatEvidence(weakBeat), false);
  assert.equal(hasReliableLiveStemTempoEvidence(testedTracks), false);
  assert.equal(hasReliableLiveStemBeatEvidence(testedTracks), false);
  assert.equal(hasReliableLiveStemTempoEvidence({ ...reliable, donorBpmConfidence: null }), false);
  assert.equal(liveStemTempoStretchRatio(120, 108, reliable), 0.9);
  assert.equal(liveStemTempoStretchRatio(120, 108, weakBeat), 0.9);
  assert.equal(liveStemTempoStretchRatio(103.359, 52.202, testedTracks), 1);
});

test("key compatibility: same key, fifth, and relative relationships", () => {
  assert.equal(keyCompatibility("A minor", "A minor").compatible, true);
  assert.equal(keyCompatibility("A minor", "A minor").relationship, "same");
  const fifth = keyCompatibility("A minor", "E minor");
  assert.equal(fifth.compatible, true);
  assert.equal(fifth.relationship, "fifth");
  const relative = keyCompatibility("A minor", "C major");
  assert.equal(relative.compatible, true);
  assert.equal(relative.relationship, "relative");
  assert.equal(keyCompatibility("C major", "A minor").relationship, "relative");
});

test("key compatibility: unrelated keys are honestly flagged", () => {
  const clash = keyCompatibility("C major", "F# minor");
  assert.equal(clash.compatible, false);
  assert.equal(clash.relationship, "other");
  assert.match(clash.reason, /no simple relationship/);
});

test("key compatibility: missing or malformed keys say so", () => {
  const missing = keyCompatibility(null, "C major");
  assert.equal(missing.relationship, "unknown");
  assert.match(missing.reason, /not complete/);
  const malformed = keyCompatibility("definitely not a key", "C major");
  assert.equal(malformed.relationship, "unknown");
});

test("harmonic fit is tentative when either analyzed key is ambiguous", () => {
  const confident = keyCompatibilityEvidence("A minor", 0.82, "E minor", 0.74);
  assert.equal(confident.relationship, "fifth");
  assert.equal(confident.confidenceLevel, "confident");

  const ambiguous = keyCompatibilityEvidence("A minor", 0.82, "E minor", 0.31);
  assert.equal(ambiguous.compatible, true, "the theory relationship remains available");
  assert.equal(ambiguous.confidenceLevel, "tentative", "a low-confidence estimate must not be advertised as a proven fit");

  const oldAnalysis = keyCompatibilityEvidence("A minor", null, "E minor", 0.74);
  assert.equal(oldAnalysis.confidenceLevel, "unavailable", "legacy or missing confidence is not silently treated as reliable");
});

// ------------------------------------------------------------ beat alignment

const gridA = [0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000];
const gridB = [120, 620, 1120];

test("beat alignment: next beat at/after the current position, incoming snapped to its first beat", () => {
  const beat = beatAlignedTransitionStart(gridA, gridB, 1600, "beat");
  assert.equal(beat.ok, true);
  assert.equal(beat.startInCurrentMs, 2000);
  assert.equal(beat.incomingOffsetMs, 120);
  assert.equal(beat.approximate, true, "start-time alignment only — stated honestly");
  assert.match(beat.reason, /not ongoing phase sync/);
});

test("beat alignment: bar mode lands on every 4th beat from the grid's first beat", () => {
  const bar = beatAlignedTransitionStart(gridA, gridB, 1600, "bar");
  assert.equal(bar.ok, true);
  assert.equal(bar.startInCurrentMs, 2000, "bar boundaries are grid indices 0/4/8 → 0, 2000, 4000ms; next at/after 1600 is 2000");
  const fromStart = beatAlignedTransitionStart(gridA, gridB, 0, "bar");
  assert.equal(fromStart.startInCurrentMs, 0, "position 0 is ON the first bar boundary");
  const midBar = beatAlignedTransitionStart(gridA, gridB, 2100, "bar");
  assert.equal(midBar.startInCurrentMs, 4000, "past the 2000ms bar → the next bar boundary is 4000");
});

test("beat alignment: position before the grid, at the end, and missing grids", () => {
  const before = beatAlignedTransitionStart(gridA, gridB, -50, "beat");
  assert.equal(before.startInCurrentMs, 0);
  const past = beatAlignedTransitionStart(gridA, gridB, 99999, "beat");
  assert.equal(past.startInCurrentMs, 4000, "past the end clamps to the last beat");
  const noGrid = beatAlignedTransitionStart(null, gridB, 100, "beat");
  assert.equal(noGrid.ok, false);
  assert.match(noGrid.reason, /Beat grids are not available/);
  const junk = beatAlignedTransitionStart([0, "x", 500], gridB, 100, "beat");
  assert.equal(junk.ok, false, "unusable (non-integer) grids are rejected, never guessed");
});

// ------------------------------------------------------------- advancement

test("automatic fades choose the last verified beat or bar that fits before the end", () => {
  const grid = Array.from({ length: 24 }, (_, i) => 120 + i * 500);
  for (const [mode, expected] of [["beat", 9620], ["bar", 8120]] as const) {
    const cue = automaticTransitionCue({ ...defaultTransitionConfig(), mode, crossfadeSeconds: 2 }, 12, grid, gridB);
    assert.equal(cue.ok, true);
    assert.equal(cue.startInCurrentMs, expected);
    assert.equal(cue.incomingOffsetMs, 120);
    assert.ok(cue.startInCurrentMs! + 2000 <= 12000);
  }
});

test("automatic alignment refuses missing, invalid, or too-late grids rather than guessing", () => {
  for (const mode of ["beat", "bar"] as const) {
    const cfg = { ...defaultTransitionConfig(), mode, crossfadeSeconds: 2 };
    for (const [outgoing, incoming] of [[null, gridB], [gridA, null], [[], gridB], [[0, "bad"], gridB], [[11000, 11500], gridB]]) {
      assert.equal(automaticTransitionCue(cfg, 12, outgoing, incoming).ok, false);
    }
    assert.equal(automaticTransitionCue({ ...cfg, crossfadeSeconds: 20 }, 12, gridA, gridB).ok, false);
  }
});

test("automatic manual crossfade keeps its duration-based cue without beat grids", () => {
  const cue = automaticTransitionCue({ ...defaultTransitionConfig(), crossfadeSeconds: 2 }, 12, null, null);
  assert.equal(cue.startInCurrentMs, 10000);
  assert.equal(cue.incomingOffsetMs, 0);
});

test("automatic cue timing waits before the cue and refuses a late off-beat start", () => {
  assert.equal(automaticCueTiming(9749, 9750), "wait");
  assert.equal(automaticCueTiming(9750, 9750), "start");
  assert.equal(automaticCueTiming(10100, 9750), "start");
  assert.equal(automaticCueTiming(10101, 9750), "missed");
});

test("live fade edits recompute safe cues without moving a late clock onto a beat", () => {
  const grid = Array.from({ length: 24 }, (_, i) => 250 + i * 500);
  for (const [mode, length, cueMs] of [
    ["beat", 2, 9750], ["beat", 3, 8750], ["bar", 2, 8250], ["bar", 4, 6250],
  ] as const) {
    const cue = automaticTransitionCue({ ...defaultTransitionConfig(), mode, crossfadeSeconds: length }, 12, grid, grid);
    assert.equal(cue.startInCurrentMs, cueMs);
    assert.equal(automaticCueTiming(cueMs - 1, cue.startInCurrentMs!), "wait", "a pre-cue edit waits instead of seeking forward");
    assert.equal(automaticCueTiming(cueMs + 200, cue.startInCurrentMs!), "start", "a slightly late callback stays within the control window");
    assert.equal(automaticCueTiming(cueMs + 351, cue.startInCurrentMs!), "missed", "a post-cue edit cannot cause an off-beat start");
    assert.equal(automaticCueTiming(11200, cue.startInCurrentMs!), "missed", "backgrounded clocks must not start a guessed fade");
    assert.ok(cue.startInCurrentMs! + length * 1000 <= 12000);
  }
});

test("session advancement: ordered, stops at the end, no wrap", () => {
  const order = [
    { id: "st-1", trackId: "t-a" },
    { id: "st-2", trackId: "t-b" },
    { id: "st-3", trackId: "t-c" },
  ];
  assert.deepEqual(nextSessionTrack(order, "st-1"), { action: "play", sessionTrackId: "st-2", trackId: "t-b" });
  assert.deepEqual(nextSessionTrack(order, "st-3"), { action: "stop", reason: "end-of-session" });
  assert.deepEqual(nextSessionTrack(order, "not-there"), { action: "stop", reason: "end-of-session" });
  assert.deepEqual(nextSessionTrack(order, null), { action: "play", sessionTrackId: "st-1", trackId: "t-a" });
  assert.deepEqual(nextSessionTrack([], null), { action: "stop", reason: "empty-session" });
});

// --------------------------------------------------------------- stem swap

const realStems = (types: string[]) => types.map((stemType) => ({ stemType, engine: "demucs" }));

test("stem swap: valid when both tracks really have the stem", () => {
  assert.deepEqual(
    validateStemSwap(realStems(["vocals", "drums", "bass", "other"]), realStems(["vocals", "drums"]), "vocals"),
    { ok: true },
  );
});

test("stem swap: refuses when the current track lacks the layer", () => {
  const result = validateStemSwap(realStems(["drums", "bass"]), realStems(["vocals", "drums"]), "vocals");
  assert.equal(result.ok, false);
  assert.match((result as { reason: string }).reason, /current track has no real/);
});

test("stem swap: refuses when the donor cannot lend a REAL stem of that type", () => {
  const missing = validateStemSwap(realStems(["vocals", "drums"]), realStems(["drums", "bass"]), "vocals");
  assert.equal(missing.ok, false);
  assert.match((missing as { reason: string }).reason, /donor track has no separated/);
  const passthroughOnly = validateStemSwap(
    realStems(["vocals", "drums"]),
    [{ stemType: "source", engine: "passthrough-unseparated" }],
    "vocals",
  );
  assert.equal(passthroughOnly.ok, false, "a passthrough full-source row is not a lendable stem layer");
  assert.match((passthroughOnly as { reason: string }).reason, /donor track has no separated/);
});

// ------------------------------------------------- evidence labeling (P5) --

test("evidence: REAL tempo/key only when both analyses are confident", () => {
  const full = {
    bpm: 124, bpmConfidence: 0.82, musicalKey: "A minor", keyConfidence: 0.78,
    beatGridMs: [0, 480, 960], beatConfidence: 0.88,
  };
  const evidence = compatibilityEvidence(full, full, "manual");
  assert.equal(evidence.tempo.level, "real");
  assert.equal(evidence.key.level, "real");
});

test("evidence: UNAVAILABLE tempo/key when either analysis is missing", () => {
  const full = {
    bpm: 124, bpmConfidence: 0.82, musicalKey: "A minor", keyConfidence: 0.78,
    beatGridMs: [0, 480, 960], beatConfidence: 0.88,
  };
  const none = {
    bpm: null, bpmConfidence: null, musicalKey: null, keyConfidence: null,
    beatGridMs: null, beatConfidence: null,
  };
  const one = compatibilityEvidence(full, none, "manual");
  assert.equal(one.tempo.level, "unavailable");
  assert.equal(one.key.level, "unavailable");
  const other = compatibilityEvidence(null, full, "manual");
  assert.equal(other.tempo.level, "unavailable");
  assert.equal(other.key.level, "unavailable");
});

test("evidence: low or missing confidence stays APPROXIMATE, not REAL", () => {
  const uncertain = {
    bpm: 124, bpmConfidence: 0.3, musicalKey: "A minor", keyConfidence: 0.2,
    beatGridMs: [0, 480, 960], beatConfidence: null,
  };
  const evidence = compatibilityEvidence(uncertain, uncertain, "bar");
  assert.equal(evidence.tempo.level, "approximate");
  assert.equal(evidence.key.level, "approximate");
  assert.equal(evidence.alignment?.level, "approximate");
});

test("evidence: manual mode has no alignment concept (null)", () => {
  const full = {
    bpm: 124, bpmConfidence: 0.82, musicalKey: "A minor", keyConfidence: 0.78,
    beatGridMs: [0, 480, 960], beatConfidence: 0.88,
  };
  assert.equal(compatibilityEvidence(full, full, "manual").alignment, null);
});

test("evidence: beat/bar alignment REAL on verified grids, UNAVAILABLE without", () => {
  const full = {
    bpm: 124, bpmConfidence: 0.82, musicalKey: "A minor", keyConfidence: 0.78,
    beatGridMs: [0, 480, 960], beatConfidence: 0.88,
  };
  assert.equal(compatibilityEvidence(full, full, "bar").alignment?.level, "real");
  assert.match(compatibilityEvidence(full, full, "bar").alignment?.label ?? "", /start-time alignment/);
  const partial = { ...full, beatGridMs: null };
  assert.equal(compatibilityEvidence(full, partial, "beat").alignment?.level, "unavailable");
});

test("evidence: never claims phase-locked sync in any label", () => {
  const full = {
    bpm: 124, bpmConfidence: 0.82, musicalKey: "A minor", keyConfidence: 0.78,
    beatGridMs: [0, 480, 960], beatConfidence: 0.88,
  };
  for (const mode of TRANSITION_MODES) {
    const evidence = compatibilityEvidence(full, full, mode);
    const text = [evidence.tempo.label, evidence.key.label, evidence.alignment?.label ?? ""].join(" ");
    assert.equal(/phase-locked/i.test(text), false, mode);
  }
});

test("a valid saved role Fit reserves the recipient clock across a separate raw drum selection",()=>{
 const evidence={recipientBpmConfidence:1,donorBpmConfidence:1,recipientBeatConfidence:1,donorBeatConfidence:1};
 const original={id:"lead-voice",stemType:"vocals",engine:"demucs",durationSeconds:180};
 const donor={id:"donor-voice",stemType:"vocals",engine:"demucs",durationSeconds:200};
 const swap={stemType:"vocals",fromStemAssetId:original.id,toStemAssetId:donor.id,atSeconds:8,donorEntryOffsetMs:5400,passageShift:0};
 assert(savedLeadFitPinsClock(swap,[original],donor));
 const locked=resolveLiveDrumTempoMaster(120,108,evidence,"saved-role-fit");
 assert.equal(locked.master,"current-track");assert.equal(locked.playbackRate,1);
 assert.match(locked.reason,/saved fitted passage/);
 assert.equal(resolveLiveDrumTempoMaster(120,108,evidence).playbackRate,.9);
 for(const change of [{passageShift:null},{passageShift:1.5},{donorEntryOffsetMs:null},{donorEntryOffsetMs:200000},{fromStemAssetId:null},{toStemAssetId:"stale"},{atSeconds:180}])assert(!savedLeadFitPinsClock({...swap,...change},[original],donor));
 assert(!savedLeadFitPinsClock(swap,[original],{...donor,engine:"passthrough-unseparated"}));
 assert(!savedLeadFitPinsClock(swap,[{...original,id:"new-bank"}],donor));
 assert(!savedLeadFitPinsClock(swap,[original],null));
 for(const role of ["bass","other"]){
  assert(savedLeadFitPinsClock({...swap,stemType:role},[{...original,stemType:role}],{...donor,stemType:role}));
 }
});


test("accepted Fit stretch stays exact when analysis changes; legacy/raw values are not invented",()=>{
 assert.equal(resolveSavedFitStretchRatio({passageShift:0,fittedStretchRatio:.95},.9),.95);
 assert.equal(resolveSavedFitStretchRatio({passageShift:0,fittedStretchRatio:.95},null),.95);
 assert.equal(resolveSavedFitStretchRatio({passageShift:0,fittedStretchRatio:null},.9),.9);
 assert.equal(resolveSavedFitStretchRatio({passageShift:null,fittedStretchRatio:.95},.9),.9);
 for(const bad of [null,Infinity,NaN,0,.79,1.26,".95"])assert(!validSavedFitStretchRatio(bad));
});


test("accepted Fit gain is bounded numeric trim, not an inferred legacy value",()=>{
  for(const valid of [.5,Math.pow(10,-4/20),.8,1,2])assert(validSavedFitGain(valid));
  for(const invalid of [undefined,null,0,.49,2.01,NaN,Infinity,".8"])assert(!validSavedFitGain(invalid));
});

import {sessionMediaBankReachedEnd} from "./session-logic";
test("only a complete current bank at its endpoint may advance the session",()=>{
 const ids=["v","d","b","o"],full=ids.map(assetId=>({assetId,ended:false,currentTime:59.92}));
 const input={durationSeconds:60,endedAssetId:"v",activeAssetIds:ids,current:full.map(x=>x.assetId==="v"?{...x,ended:true}:x)};
 assert.equal(sessionMediaBankReachedEnd(input),true);
 assert.equal(sessionMediaBankReachedEnd({...input,endedAssetId:"staged"}),false);
 assert.equal(sessionMediaBankReachedEnd({...input,current:input.current.map(x=>x.assetId==="d"?{...x,currentTime:2}:x)}),false);
 assert.equal(sessionMediaBankReachedEnd({...input,current:input.current.filter(x=>x.assetId!=="b")}),false);
 assert.equal(sessionMediaBankReachedEnd({...input,current:input.current.map(x=>x.assetId==="v"?{...x,currentTime:8}:x)}),false);
 // A legitimately shorter retained lane can already be ended; the full
 // source event still must be at the end and all others caught up.
 assert.equal(sessionMediaBankReachedEnd({...input,current:input.current.map(x=>x.assetId==="d"?{...x,currentTime:8,ended:true}:x)}),true);
 assert.equal(sessionMediaBankReachedEnd({...input,endedAssetId:"d",current:input.current.map(x=>x.assetId==="d"?{...x,currentTime:8,ended:true}:x)}),true);
});
