import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { describeAnalysis, profileFor, realAudioQualityAssessment, verifyPinnedCorpusBytes } from "./waveyard-real-audio-acceptance.ts";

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
  sourceSha256: "a".repeat(64),
  title: "Known track",
  creator: "Known creator",
  itemUrl: "https://example.invalid/track",
  excerptStart: "00:00:00",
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

test("real-audio acceptance refuses cache bytes that differ from the pinned manifest", () => {
  const bytes = Buffer.from("pinned audio bytes");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const track = { file: "track.mp3", bytes: bytes.length, sha256 };

  assert.equal(verifyPinnedCorpusBytes(track, bytes), sha256);
  assert.throws(
    () => verifyPinnedCorpusBytes(track, Buffer.from("substituted audio")),
    /does not match its pinned size and SHA-256/,
  );
});

test("the real robustness report retains the verified source identity and rights link", () => {
  const row = describeAnalysis(measured);
  assert.equal(row.sourceSha256, measured.sourceSha256);
  assert.equal(row.title, measured.title);
  assert.equal(row.creator, measured.creator);
  assert.equal(row.itemUrl, measured.itemUrl);
  assert.equal(row.durationSeconds, 240);
});

test("real mixed-source robustness explicitly abstains from a musical-quality verdict", () => {
  assert.equal(realAudioQualityAssessment().status, "abstain");
  assert.match(realAudioQualityAssessment().reason, /no verified stem or musical-quality ground truth/);
});
