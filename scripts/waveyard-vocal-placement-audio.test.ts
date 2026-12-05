/**
 * Opt-in real-PCM regression for phrase-sized placement windows. Uses an
 * existing isolated stem only; no model downloads or source separation.
 *
 * Run from the scripts workspace with this file's absolute path. This proves
 * source-window/tempo/delay rendering, NOT musical form or mashup quality.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  discoverMusicalMeetingPoints,
  manualVocalPlacementWindows,
  projectVocalActivityToTimeline,
  type MeetingPointSourceRegion,
  type MeetingPointTargetRegion,
} from "../lib/arena/src/lib/waveyard/types/musical-meeting-points";
import { compareVocalActivityCollision } from "../lib/arena/src/lib/waveyard/types/vocal-collision";
import { decodeMonoPcm, detectVocalActivityIntervals } from "../lib/arena/src/lib/waveyard/worker-local/analysis-engine";
import {
  atempoFilterChain,
  padToTimeline,
  requiredSourceDurationMs,
} from "../lib/arena/src/lib/waveyard/worker-local/render-helpers";

const root = fileURLToPath(new URL("../", import.meta.url));
const stemPath = `${root}generated-artifacts/waveyard-user-demos/allstar-stems/vocals-estimate.wav`;
const outputDir = `${root}generated-artifacts/waveyard-vocal-placement`;

test("paired collision agrees with an independent millisecond mask from existing real vocal activity at two tempos", async (t) => {
  if (!existsSync(stemPath)) {
    t.skip("The existing isolated vocal fixture is absent; no audio will be regenerated.");
    return;
  }
  const pcm = await decodeMonoPcm(stemPath);
  const intervals = detectVocalActivityIntervals(pcm);
  const sourceOffsetMs = 20_250;
  const sourceSpanMs = 16_000;
  assert.ok(intervals.some((interval) => interval.confidence >= 0.5
    && interval.startMs < sourceOffsetMs + sourceSpanMs && interval.endMs > sourceOffsetMs),
  "real-source activity is required; do not replace missing evidence with generated intervals");
  const cases: unknown[] = [];
  for (const ratio of [1, 0.8]) {
    const durationMs = Math.floor(sourceSpanMs / ratio);
    const donor = projectVocalActivityToTimeline({
      timelineStartMs: 0, durationMs, sourceOffsetMs,
      sourceDurationMs: sourceOffsetMs + sourceSpanMs, tempoRatio: ratio, intervals,
    });
    for (const hostDelayMs of [0, 3_500, durationMs]) {
      const host = projectVocalActivityToTimeline({
        timelineStartMs: hostDelayMs, durationMs, sourceOffsetMs,
        sourceDurationMs: sourceOffsetMs + sourceSpanMs, tempoRatio: ratio, intervals,
      });
      const result = compareVocalActivityCollision({ timelineStartMs: 0, durationMs, donor, host });
      assert.equal(result.status, "measured");
      if (result.status !== "measured") throw new Error("Real-source paired activity is unavailable");
      // Independent reference: invert each test clock directly into the original
      // detector intervals. This does not call projection or intersection helpers.
      const activeAt = (timeMs: number) => timeMs >= sourceOffsetMs && timeMs < sourceOffsetMs + sourceSpanMs
        && intervals.some((interval) => interval.confidence >= 0.5 && timeMs >= interval.startMs && timeMs < interval.endMs);
      let activeMs = 0;
      let collisionMs = 0;
      for (let timelineMs = 0; timelineMs < durationMs; timelineMs += 1) {
        if (!activeAt(sourceOffsetMs + (timelineMs + 0.5) * ratio)) continue;
        activeMs += 1;
        if (timelineMs >= hostDelayMs && activeAt(sourceOffsetMs + (timelineMs + 0.5 - hostDelayMs) * ratio)) collisionMs += 1;
      }
      const expected = collisionMs / activeMs;
      assert.ok(Math.abs(result.overlapRatio - expected) < 0.002,
        `paired score ${result.overlapRatio} must agree with independent sample-clock reference ${expected}`);
      if (hostDelayMs === 0) assert.equal(result.overlapRatio, 1);
      if (hostDelayMs === durationMs) assert.equal(result.overlapRatio, 0);
      cases.push({ ratio, hostDelayMs, ...result, referenceOverlapRatio: expected });
    }
  }
  await mkdir(outputDir, { recursive: true });
  await writeFile(`${outputDir}/real-paired-activity-report.json`, JSON.stringify({
    sourceSha256: createHash("sha256").update(readFileSync(stemPath)).digest("hex"),
    detectedIntervals: intervals.length, cases,
    evidenceScope: "Same real vocal performance shifted as a timing control; validates paired-activity arithmetic, not cross-song musical compatibility or semantic phrases.",
  }, null, 2));
});

test("existing isolated vocal PCM renders the complete selected range at interior placements and two tempos", async (t) => {
  if (!existsSync(stemPath)) {
    t.skip("The existing owner-provided isolated vocal fixture is absent; no audio will be regenerated.");
    return;
  }
  const sampleRate = 16_000;
  const sourceHash = createHash("sha256").update(readFileSync(stemPath)).digest("hex");
  const seconds = (ms: number) => (ms / 1000).toFixed(3);
  const source: MeetingPointSourceRegion = {
    sourceAssetId: "real-audio-regression", stemAssetId: "existing-isolated-vocal",
    sourceChecksumSha256: sourceHash, sectionId: "manual-range",
    sectionEvidence: "manual", stemType: "vocals",
    startBeatIndex: 40, endBeatIndex: 72, startMs: 20_250, endMs: 36_250,
    phraseBoundaryStart: false, phraseBoundaryEnd: false,
    // Explicit test clock, not a claim about the recording's measured tempo.
    analysis: {
      status: "complete", sourceChecksumSha256: sourceHash, bpm: 120,
      musicalKey: null, beatGridMs: Array.from({ length: 161 }, (_, i) => i * 500),
    },
  };
  const backing: MeetingPointTargetRegion = {
    targetClipId: "long-backing", sourceAssetId: "test-clock", sourceChecksumSha256: "test-clock",
    timelineStartMs: 0, durationMs: 60_000, barCount: 30, sectionId: null, beatAligned: true,
    analysis: { ...source.analysis!, sourceChecksumSha256: "test-clock" },
  };
  function render(durationMs: number, sourceDurationMs: number, ratio: number, startMs: number) {
    const timelineSamples = Math.round((startMs + durationMs) * sampleRate / 1000);
    // Same trim -> tempo -> delay -> timeline padding order as the local export
    // worker. No alternative timing renderer or newly separated audio.
    const filter = [
      `atrim=start=${seconds(source.startMs)}:duration=${seconds(sourceDurationMs)}`,
      "asetpts=PTS-STARTPTS",
      atempoFilterChain(ratio),
      `atrim=duration=${seconds(durationMs)}`,
      `aresample=${sampleRate}`,
      `adelay=${startMs}|${startMs}`,
      padToTimeline(sampleRate, timelineSamples, startMs + durationMs),
    ].join(",");
    const result = spawnSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-i", stemPath,
      "-af", filter, "-ar", String(sampleRate), "-ac", "1", "-f", "s16le", "-",
    ], { maxBuffer: 16_000_000 });
    assert.equal(result.status, 0, result.stderr.toString());
    return result.stdout;
  }
  const cases: unknown[] = [];
  for (const bpm of [120, 96]) {
    const previous = discoverMusicalMeetingPoints({ source, targets: [backing], remixBpm: bpm, targetKey: null });
    assert.equal(previous[0].state, "experimental", "whole-clip comparison cannot place this shorter phrase");
    const windows = manualVocalPlacementWindows({ source, targets: [backing], remixBpm: bpm });
    const points = discoverMusicalMeetingPoints({ source, targets: windows, remixBpm: bpm, targetKey: null });
    assert.ok(points.length > 1 && points.every((point) => point.state === "possible"));
    const point = points.find((candidate) => candidate.target.timelineStartMs >= 10_000)!;
    assert.ok(point);
    const { durationMs, timelineStartMs } = point.target;
    const ratio = point.tempoRatio!;
    const consumedMs = requiredSourceDurationMs(durationMs, ratio);
    assert.equal(consumedMs, source.endMs - source.startMs);
    const placed = render(durationMs, consumedMs, ratio, timelineStartMs);
    const reference = render(durationMs, consumedMs, ratio, 0);
    const delayBytes = Math.round(timelineStartMs * sampleRate / 1000) * 2;
    assert.equal(placed.length, delayBytes + reference.length);
    assert.ok(placed.subarray(0, delayBytes).every((value) => value === 0), "audio must not start before its selected slot");
    assert.deepEqual(placed.subarray(delayBytes), reference, "the selected clip must survive placement without truncation or source-offset drift");
    let squared = 0;
    for (let index = 0; index < reference.length; index += 2) squared += (reference.readInt16LE(index) / 32768) ** 2;
    const rms = Math.sqrt(squared / (reference.length / 2));
    assert.ok(rms > 0.001, "a silent render is not evidence of vocal placement");
    cases.push({
      testClockBpm: bpm, sourceClockBpm: 120, ratio, candidateCount: points.length,
      timelineStartMs, durationMs, sourceStartMs: source.startMs, consumedMs,
      rms, exactPcmAfterDelay: true, sourceBeatSnapEnabled: point.beatSnapEnabled,
    });
  }
  await mkdir(outputDir, { recursive: true });
  await writeFile(`${outputDir}/real-vocal-window-report.json`, JSON.stringify({
    sourceSha256: sourceHash,
    evidenceScope: "Real isolated PCM with explicit test clocks; not inferred beat/section accuracy, live-browser playback, full export-route acceptance or musical quality.",
    cases,
  }, null, 2));
});
