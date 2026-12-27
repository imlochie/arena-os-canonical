import assert from "node:assert/strict";
import { test } from "node:test";
import { benchmarkPassage, diagnoseMissingBassDestinations } from "./waveyard-separated-bank-fidelity.ts";

const rate = 44_100;
function tone(frames: number, hz: number, amp: number, active: (frame: number) => boolean) {
  const audio = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame++) if (active(frame)) {
    const value = amp * Math.sin(2 * Math.PI * hz * frame / rate);
    audio[frame * 2] = audio[frame * 2 + 1] = value;
  }
  return audio;
}
test("scores kick bleed during true Bass rests separately from active Bass fidelity", () => {
  const frames = 3 * rate;
  const bassTruth = tone(frames, 55, 0.2, f => f >= rate && f < 2 * rate);
  const drumsTruth = tone(frames, 60, 0.25, f => f < rate || f >= 2 * rate);
  const mix = Float32Array.from(bassTruth, (value, i) => value + drumsTruth[i]!);
  const leaking = Float32Array.from(bassTruth);
  for (let frame = 0; frame < frames; frame++) if (frame < rate || frame >= 2 * rate) {
    leaking[frame * 2] = drumsTruth[frame * 2]!;
    leaking[frame * 2 + 1] = drumsTruth[frame * 2 + 1]!;
  }
  const clean = Float32Array.from(bassTruth);
  const result = benchmarkPassage({ passageId: "control", sampleRate: rate, mix, referenceBass: bassTruth, referenceDrums: drumsTruth, standardBass: leaking, deepBass: clean });
  const standard = result.summary.standard, deep = result.summary.deep;
  assert.equal(standard.kickDuringBassRestWindowCount, 20);
  assert.equal(deep.kickDuringBassRestWindowCount, 20);
  assert.equal(standard.activeBassWindowCount, 10);
  assert.equal(standard.missedBassNoteWindowCount, 0);
  assert.ok(deep.kickDuringBassRestMeanOutputDbfs! < standard.kickDuringBassRestMeanOutputDbfs! - 20);
  assert.equal(result.passageId, "control");
});

test("a clean rest cannot count as a win when the cleaner drops the active bass note", () => {
  const frames = 3 * rate;
  const bassTruth = tone(frames, 55, 0.2, f => f >= rate && f < 2 * rate);
  const drumsTruth = tone(frames, 60, 0.25, f => f < rate || f >= 2 * rate);
  const mix = Float32Array.from(bassTruth, (value, i) => value + drumsTruth[i]!);
  const restCleanNoteMissing = Float32Array.from(bassTruth);
  for (let frame = rate; frame < 2 * rate; frame++) restCleanNoteMissing[frame * 2] = restCleanNoteMissing[frame * 2 + 1] = 0;
  const result = benchmarkPassage({ passageId: "drop-note-control", sampleRate: rate, mix, referenceBass: bassTruth, referenceDrums: drumsTruth, standardBass: restCleanNoteMissing, deepBass: bassTruth });
  const std = result.summary.standard;
  assert.equal(std.kickDuringBassRestMeanOutputDbfs, -240);
  assert.equal(std.missedBassNoteWindowCount, 10);
  assert.deepEqual(std.missedBassNoteIntervals[0], { startSeconds: 1, endSeconds: 1.1 });
  assert.equal(result.summary.deep.missedBassNoteWindowCount, 0);
});

function note(amplitude: number, frequency: number, start: number, end: number) {
  const out = new Float32Array(3 * rate * 2);
  for (let frame = Math.round(start * rate); frame < Math.round(end * rate); frame++) {
    const value = amplitude * Math.sin(2 * Math.PI * frequency * frame / rate);
    out[frame * 2] = out[frame * 2 + 1] = value;
  }
  return out;
}

test("identifies a high bass note sent to Standard Instruments with confidence and timestamps", () => {
  const bass = note(0.2, 240, 1, 2), silent = new Float32Array(bass.length);
  const result = diagnoseMissingBassDestinations({ sampleRate: rate, referenceBass: bass, referenceParts: { drums: silent, vocals: silent, other: silent }, bassEstimate: silent,
    outputLanes: { drums: silent, vocals: silent, "Instruments (other)": bass } });
  assert.equal(result.missedBassWindowCount, 10);
  assert.equal(result.destinationReports[0]!.startSeconds, 1);
  assert.equal(result.destinationReports[0]!.destinationLane, "Instruments (other)");
  assert.equal(result.destinationReports[0]!.status, "destination-lane");
  assert.ok(result.destinationReports[0]!.confidence > 0.99);
  const deepResult = diagnoseMissingBassDestinations({ sampleRate: rate, referenceBass: bass, referenceParts: { drums: silent, vocals: silent, other: silent }, bassEstimate: silent,
    outputLanes: { other: silent, guitar: bass, piano: silent } });
  assert.equal(deepResult.destinationReports[0]!.destinationLane, "guitar");
});

test("reports none-detected when the active note is genuinely absent from every output", () => {
  const bass = note(0.2, 240, 1, 2), silent = new Float32Array(bass.length);
  const result = diagnoseMissingBassDestinations({ sampleRate: rate, referenceBass: bass, referenceParts: { drums: silent, vocals: silent, other: silent }, bassEstimate: silent,
    outputLanes: { drums: silent, vocals: silent, "Instruments (other)": silent } });
  assert.equal(result.missedBassWindowCount, 10);
  assert.ok(result.destinationReports.every(row => row.status === "none-detected" && row.destinationLane === null));
});

test("marks same-note keys overlap ambiguous instead of guessing the destination", () => {
  const bass = note(0.2, 240, 1, 2), silent = new Float32Array(bass.length), keys = Float32Array.from(bass);
  const result = diagnoseMissingBassDestinations({ sampleRate: rate, referenceBass: bass, referenceParts: { drums: silent, vocals: silent, other: keys }, bassEstimate: silent,
    outputLanes: { drums: silent, vocals: silent, "Instruments (other)": keys } });
  assert.equal(result.destinationReports[0]!.status, "ambiguous");
  assert.equal(result.destinationReports[0]!.destinationLane, null);
  assert.deepEqual(result.destinationReports[0]!.referenceOverlaps, [{ referenceLane: "other", bassWaveformSimilarity: 1 }]);
});

test("marks a same-signal kick/Bass overlap ambiguous instead of assigning Drums", () => {
  const bass = note(0.2, 55, 1, 2), silent = new Float32Array(bass.length), kick = Float32Array.from(bass);
  const result = diagnoseMissingBassDestinations({ sampleRate: rate, referenceBass: bass, referenceParts: { drums: kick, vocals: silent, other: silent }, bassEstimate: silent,
    outputLanes: { drums: kick, vocals: silent, "Instruments (other)": silent } });
  assert.equal(result.destinationReports[0]!.status, "ambiguous");
  assert.equal(result.destinationReports[0]!.destinationLane, null);
  assert.deepEqual(result.destinationReports[0]!.referenceOverlaps, [{ referenceLane: "drums", bassWaveformSimilarity: 1 }]);
});

test("reports unavailable reference overlap rather than assigning a confident lane", () => {
  const bass = note(0.2, 240, 1, 2), silent = new Float32Array(bass.length);
  const result = diagnoseMissingBassDestinations({ sampleRate: rate, referenceBass: bass, referenceParts: { drums: silent }, bassEstimate: silent,
    outputLanes: { vocals: silent, other: bass } });
  assert.equal(result.destinationReports[0]!.status, "reference-overlap-unavailable");
  assert.equal(result.destinationReports[0]!.destinationLane, null);
});

test("rejects unaligned mix, references, or separator output arrays", () => {
  assert.throws(() => benchmarkPassage({ passageId: "bad", sampleRate: rate, mix: new Float32Array(12), referenceBass: new Float32Array(10), referenceDrums: new Float32Array(12), standardBass: new Float32Array(12), deepBass: new Float32Array(12) }), /equal-length/);
});
