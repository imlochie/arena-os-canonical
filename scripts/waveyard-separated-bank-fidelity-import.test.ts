import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { importLocalSet, validateImportAudio, type Pcm } from "./waveyard-separated-bank-fidelity-import.ts";
import { runBenchmark } from "./waveyard-separated-bank-fidelity.ts";

const rate = 8_000, frames = rate;
function noise(seed: number, amp: number): Float32Array {
  let state = seed >>> 0; const out = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; const v = ((state / 0xffffffff) * 2 - 1) * amp; out[i * 2] = out[i * 2 + 1] = v; }
  return out;
}
function add(...arrays: Float32Array[]) { const out = new Float32Array(frames * 2); for (const a of arrays) for (let i = 0; i < out.length; i++) out[i] += a[i]!; return out; }
function shift(samples: Float32Array, by: number) { const out = new Float32Array(samples.length); for (let f = 0; f < frames - by; f++) { out[(f + by) * 2] = samples[f * 2]!; out[(f + by) * 2 + 1] = samples[f * 2 + 1]!; } return out; }
function pcm(samples: Float32Array): Pcm { return { samples, sampleRate: rate }; }
async function fixture(root: string) {
  const sourceBass = noise(1, 0.08), sourceDrums = noise(2, 0.07), vocals = noise(3, 0.05), other = noise(4, 0.04);
  const mix = add(sourceBass, sourceDrums, vocals, other);
  const standard = join(root, "standard-input"), deep = join(root, "deep-input"); await mkdir(standard); await mkdir(deep);
  for (const [dir, bass] of [[standard, sourceBass], [deep, sourceBass]] as const) {
    for (const [name, samples] of Object.entries({ bass, drums: sourceDrums, vocals, other })) await writeFile(join(dir, `${name}.wav`), encodeWav16(samples, rate));
  }
  const paths = { mix: join(root, "mix.wav"), bass: join(root, "source-bass.wav"), drums: join(root, "source-drums.wav"), stdMix: join(root, "std-source.wav"), deepMix: join(root, "deep-source.wav") };
  for (const path of Object.values(paths)) await writeFile(path, encodeWav16(mix, rate));
  await writeFile(paths.bass, encodeWav16(sourceBass, rate)); await writeFile(paths.drums, encodeWav16(sourceDrums, rate));
  return { ...paths, standard, deep, mixSamples: mix, sourceBass, sourceDrums };
}

test("valid local fixture imports manifests and runs the verified comparator without model inference", async () => {
  const root = await mkdtemp(join(tmpdir(), "waveyard-local-import-valid-"));
  try {
    const f = await fixture(root), out = join(root, "imported"), comparison = join(root, "comparison");
    const imported = await importLocalSet({ mixPath: f.mix, sourceBassPath: f.bass, sourceDrumsPath: f.drums, standardSourceMixPath: f.stdMix, deepSourceMixPath: f.deepMix, standardDir: f.standard, deepDir: f.deep, sourceOffsetSeconds: 3.25, outDir: out });
    assert.equal(imported.provenanceStatus.standard, "unverified");
    const standardManifest = JSON.parse(await readFile(join(imported.standard, "manifest.json"), "utf8"));
    assert.equal(standardManifest.modelIdentity.provenanceStatus, "unverified");
    assert.equal(standardManifest.sourceOffsetSeconds, 3.25);
    const report = await runBenchmark(imported.corpus, imported.standard, imported.deep, comparison);
    assert.equal(report.status, "offline-separated-bank-fidelity-benchmark");
    assert.equal(report.passages[0].summary.standard.missedBassNoteWindowCount, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("rejects a wrong-master separator source mix", () => {
  const bass = noise(1, 0.08), drums = noise(2, 0.08), mix = add(bass, drums), wrongMaster = Float32Array.from(mix); wrongMaster[10] += 0.1;
  assert.throws(() => validateImportAudio({ mix: pcm(mix), originalBass: pcm(bass), originalDrums: pcm(drums), standardSourceMix: pcm(mix), deepSourceMix: pcm(wrongMaster), standardBass: pcm(bass), deepBass: pcm(bass), sourceOffsetSeconds: 0 }), /not the same decoded input/);
});

test("rejects a shifted original stem rather than padding or correcting it", () => {
  const bass = noise(1, 0.08), drums = noise(2, 0.08), mix = add(bass, drums);
  assert.throws(() => validateImportAudio({ mix: pcm(mix), originalBass: pcm(shift(bass, 80)), originalDrums: pcm(drums), standardSourceMix: pcm(mix), deepSourceMix: pcm(mix), standardBass: pcm(bass), deepBass: pcm(bass), sourceOffsetSeconds: 0 }), /appears shifted/);
});

test("requires an explicit source offset and refuses unequal lengths", () => {
  const bass = noise(1, 0.08), drums = noise(2, 0.08), mix = add(bass, drums);
  assert.throws(() => validateImportAudio({ mix: pcm(mix), originalBass: pcm(bass), originalDrums: pcm(drums), standardSourceMix: pcm(mix), deepSourceMix: pcm(mix), standardBass: pcm(bass), deepBass: pcm(bass), sourceOffsetSeconds: Number.NaN }), /explicit/);
  assert.throws(() => validateImportAudio({ mix: pcm(mix), originalBass: pcm(bass.subarray(0, -2)), originalDrums: pcm(drums), standardSourceMix: pcm(mix), deepSourceMix: pcm(mix), standardBass: pcm(bass), deepBass: pcm(bass), sourceOffsetSeconds: 0 }), /length differs/);
});
