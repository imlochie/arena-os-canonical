import assert from "node:assert/strict";
import { test } from "node:test";
import { benchmarkPassage } from "./waveyard-separated-bank-fidelity.ts";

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

test("rejects unaligned mix, references, or separator output arrays", () => {
  assert.throws(() => benchmarkPassage({ passageId: "bad", sampleRate: rate, mix: new Float32Array(12), referenceBass: new Float32Array(10), referenceDrums: new Float32Array(12), standardBass: new Float32Array(12), deepBass: new Float32Array(12) }), /equal-length/);
});
