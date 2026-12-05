/**
 * Real-PCM controls for saved fader silence and source-continuous clip splits.
 * Uses existing stems only. Not a cross-song mix or semantic-form evaluation.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { positiveVolumeWindows } from "../lib/arena/src/lib/waveyard/types/arrangement-audibility";
import { atempoFilterChain, ffmpegAutomationExpression } from "../lib/arena/src/lib/waveyard/worker-local/render-helpers";

const root = fileURLToPath(new URL("../", import.meta.url));
const stemDir = `${root}generated-artifacts/waveyard-user-demos/allstar-stems`;
const outputDir = `${root}generated-artifacts/waveyard-vocal-placement`;

function ffmpeg(args: string[]) {
  const result = spawnSync("ffmpeg", ["-v", "error", ...args], { maxBuffer: 16 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr?.toString());
  return result.stdout;
}

function rms(pcm: Buffer, startMs: number, endMs: number, rate = 16_000) {
  const first = Math.round(startMs * rate / 1000);
  const last = Math.min(Math.round(endMs * rate / 1000), pcm.length / 2);
  let squared = 0;
  for (let index = first; index < last; index += 1) squared += (pcm.readInt16LE(index * 2) / 32768) ** 2;
  assert.ok(last > first);
  return Math.sqrt(squared / (last - first));
}

test("real vocal rendering follows the same explicit fader silence as placement at two tempo ratios", async (t) => {
  const vocalPath = `${stemDir}/vocals-estimate.wav`;
  if (!existsSync(vocalPath)) { t.skip("Existing isolated vocal absent; no regeneration requested."); return; }
  const sha256 = createHash("sha256").update(readFileSync(vocalPath)).digest("hex");
  assert.equal(sha256, "3207831a27f66b20a9a496f5d591a6be78f6f3159877291c44b7ca8750f32c92");
  const points = [
    { timelineMs: 0, value: 1 }, { timelineMs: 2_000, value: 0 },
    { timelineMs: 6_000, value: 0 }, { timelineMs: 6_500, value: 1 },
  ];
  const cases: unknown[] = [];
  for (const ratio of [1, 0.8]) {
    const durationMs = Math.floor(16_000 / ratio);
    const common = [
      "atrim=start=20.25:end=36.25", "asetpts=PTS-STARTPTS",
      atempoFilterChain(ratio), `apad=whole_dur=${durationMs / 1000}`, `atrim=duration=${durationMs / 1000}`,
    ];
    const render = (volume: string) => ffmpeg([
      "-i", vocalPath, "-af", [...common, `volume='${volume}':eval=frame`].join(","),
      "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1",
    ]);
    const reference = render("1");
    // Static zero would silence this lane without automation. The real track
    // expression overrides it, exactly as positiveVolumeWindows must do.
    const automated = render(ffmpegAutomationExpression(points, 0));
    assert.equal(reference.length, Math.round(durationMs * 16) * 2);
    assert.equal(automated.length, reference.length);
    const windows = positiveVolumeWindows({ timelineStartMs: 0, durationMs, staticVolume: 0, points });
    assert.deepEqual(windows, [{ startMs: 0, endMs: 2_000 }, { startMs: 6_000, endMs: durationMs }]);
    // FFmpeg evaluates per audio frame; inspect well inside the zero plateau,
    // not the millisecond boundary. Do not claim sample-exact envelope edges.
    const mutedRms = rms(automated, 3_000, 5_000);
    const referenceRms = rms(reference, 3_000, 5_000);
    const restoredRms = rms(automated, 8_000, 12_000);
    assert.equal(mutedRms, 0);
    assert.ok(referenceRms > 0.001, "the control vocal must have actual signal where automation silenced it");
    assert.ok(restoredRms > 0.001, "the automated vocal must return, despite static fader zero");
    cases.push({ ratio, durationMs, windows, mutedRms, referenceRms, restoredRms });
  }
  await mkdir(outputDir, { recursive: true });
  await writeFile(`${outputDir}/real-fader-silence-report.json`, JSON.stringify({
    sourceSha256: sha256, cases,
    evidenceScope: "Existing isolated vocal PCM, shared render volume expression and explicit test tempo ratios. Not a full export-job or browser test, a new separation, or evidence of mashup musical quality.",
  }, null, 2));
});

test("a source-continuous split of existing drum PCM preserves the unsplit source at native rate", async (t) => {
  const drumPath = `${stemDir}/drums-estimate.wav`;
  if (!existsSync(drumPath)) { t.skip("Existing drum stem absent; no regeneration requested."); return; }
  const probe = spawnSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate",
    "-of", "json", drumPath], { encoding: "utf8" });
  assert.equal(probe.status, 0, probe.stderr);
  const sampleRate = Number(JSON.parse(probe.stdout).streams[0].sample_rate);
  assert.ok(Number.isSafeInteger(sampleRate) && sampleRate > 0);
  const output = ["-ac", "1", "-ar", String(sampleRate), "-f", "s16le", "pipe:1"];
  const unsplit = ffmpeg(["-i", drumPath, "-af", "atrim=start=20.25:end=36.25,asetpts=PTS-STARTPTS", ...output]);
  const split = ffmpeg(["-i", drumPath, "-filter_complex", [
    "[0:a]asplit=2[leftin][rightin]",
    "[leftin]atrim=start=20.25:end=28.25,asetpts=PTS-STARTPTS[left]",
    "[rightin]atrim=start=28.25:end=36.25,asetpts=PTS-STARTPTS[right]",
    "[left][right]concat=n=2:v=0:a=1[out]",
  ].join(";"), "-map", "[out]", ...output]);
  assert.equal(split.length, unsplit.length);
  assert.deepEqual(split, unsplit);
  assert.ok(rms(split, 0, 16_000, sampleRate) > 0.001);
  await mkdir(outputDir, { recursive: true });
  await writeFile(`${outputDir}/real-backing-split-report.json`, JSON.stringify({
    sourceSha256: createHash("sha256").update(readFileSync(drumPath)).digest("hex"),
    sampleRate, sourceRangeMs: [20_250, 36_250], splitSourceMs: 28_250, exactPcm: true,
    evidenceScope: "Native-rate, unchanged-tempo drum source continuity control. Does not prove arbitrary independently time-stretched clip seams, browser playback or a cross-song mashup.",
  }, null, 2));
});
