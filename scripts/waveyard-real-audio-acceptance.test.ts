import assert from "node:assert/strict";
import test from "node:test";
import { profileFor } from "./waveyard-real-audio-acceptance.ts";

const measured = {
  file: "known-track.mp3",
  durationMs: 240_000,
  bpm: 120,
  bpmConfidence: 0.9,
  bpmCandidates: [120, 60],
  musicalKey: "C major",
  keyConfidence: 0.8,
  beatGridMs: [0, 500, 1000],
  beatConfidence: 0.85,
  downbeatGridMs: [0, 2000],
  downbeatConfidence: 0.82,
};

test("real-audio profiles preserve measured features without inventing semantic sections", () => {
  const vocals = profileFor("vocals", measured);
  const bed = profileFor("instrumental", measured);

  assert.deepEqual(vocals.sections, []);
  assert.deepEqual(bed.sections, []);
  assert.equal(vocals.role, "vocals");
  assert.equal(bed.role, "instrumental");
  assert.equal(vocals.bpm, measured.bpm);
  assert.equal(vocals.musicalKey, measured.musicalKey);
  assert.deepEqual(vocals.beatGridMs, measured.beatGridMs);
  assert.deepEqual(vocals.downbeatGridMs, measured.downbeatGridMs);
});
