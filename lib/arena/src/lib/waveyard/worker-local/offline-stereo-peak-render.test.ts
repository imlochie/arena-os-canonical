import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { OutputPeakLimiter } from "../output-peak-limiter";
import { renderOfflineStereoPeak } from "./offline-stereo-peak-render";

function bytes(pcm: Float32Array): Buffer {
  const out = Buffer.alloc(pcm.length * 4);
  for (let i = 0; i < pcm.length; i++) out.writeFloatLE(pcm[i]!, i * 4);
  return out;
}
function memoryReference(pcm: Float32Array, sampleRate: number, ceiling = .98): Float32Array {
  const limiter = new OutputPeakLimiter(sampleRate, ceiling);
  const frames = pcm.length / 2;
  const left = new Float32Array(frames + limiter.delayFrames), right = new Float32Array(left.length);
  for (let i = 0; i < frames; i++) { left[i] = pcm[i * 2]!; right[i] = pcm[i * 2 + 1]!; }
  const outL = new Float32Array(left.length), outR = new Float32Array(left.length);
  limiter.process([left, right], [outL, outR]);
  return Float32Array.from({ length: pcm.length }, (_, i) =>
    (i % 2 ? outR : outL)[Math.floor(i / 2) + limiter.delayFrames]!);
}
async function fixture(run: (inputPath: string, outputPath: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "waveyard-offline-peak-"));
  try { await run(join(dir, "input.f32"), join(dir, "output.f32")); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

for (const sampleRate of [44100, 48000]) {
  test(`bounded offline limiter equals one-call shared limiter exactly: ${sampleRate} Hz`, async () => fixture(async (inputPath, outputPath) => {
    const frames = 12007;
    const pcm = new Float32Array(frames * 2);
    for (let i = 0; i < frames; i++) {
      const x = Math.sin(i * .116) * (i < 5000 ? .24 : 1.7);
      pcm[i * 2] = x;
      pcm[i * 2 + 1] = -x;
    }
    // Overload on both sides of a chunk boundary and final frame.
    pcm[2 * 4095] = 3; pcm[2 * 4096 + 1] = -4;
    pcm[pcm.length - 2] = 2; pcm[pcm.length - 1] = -.8;
    await writeFile(inputPath, bytes(pcm));
    const result = await renderOfflineStereoPeak({ inputPath, outputPath, frames, sampleRate });
    assert.deepEqual(result, { frames, sampleRate, delayFrames: new OutputPeakLimiter(sampleRate).delayFrames, ceiling: .98 });
    const actual = await readFile(outputPath);
    assert.deepEqual(actual, bytes(memoryReference(pcm, sampleRate)));
    assert.equal(actual.length, frames * 8);
    for (let i = 0; i < actual.length; i += 4) assert.ok(Math.abs(actual.readFloatLE(i)) <= .98);
    assert.equal(actual.readFloatLE(16), pcm[4]); // lower-level opening stays unity.
    assert.notEqual(actual.readFloatLE(actual.length - 8), 0); // tail retained.
  }));
}

test("tiny source shorter than delay, fragmented drain and empty source preserve exact length", async () => {
  for (const frames of [0, 1, 12]) await fixture(async(inputPath, outputPath) => {
    const pcm = new Float32Array(frames * 2).fill(.23);
    if (frames) pcm[pcm.length - 1] = -.77;
    await writeFile(inputPath, bytes(pcm));
    await renderOfflineStereoPeak({ inputPath, outputPath, frames, sampleRate: 44100, chunkFrames: 19, ceiling: .86 });
    assert.deepEqual(await readFile(outputPath), bytes(memoryReference(pcm, 44100, .86)));
  });
});

test("invalid geometry, short/overlong byte lengths and partial frame fail without output", async () => fixture(async(inputPath, outputPath) => {
  await writeFile(inputPath, Buffer.alloc(8));
  for (const invalid of [{frames:-1}, {frames:1.1}, {frames:0}, {frames:2}, {sampleRate:Infinity}, {sampleRate:0}, {chunkFrames:0}, {chunkFrames:1e7}, {ceiling:1}]) {
    await assert.rejects(renderOfflineStereoPeak({ inputPath, outputPath, frames:1, sampleRate:44100, ...invalid }));
    await assert.rejects(stat(outputPath), { code: "ENOENT" });
  }
  await writeFile(inputPath, Buffer.alloc(9));
  await assert.rejects(renderOfflineStereoPeak({ inputPath, outputPath, frames:1, sampleRate:44100 }), /length/);
  await assert.rejects(stat(outputPath), { code: "ENOENT" });
}));

test("mid-source nonfinite samples remove partial output; existing files never overwritten", async () => fixture(async(inputPath, outputPath) => {
  for (const invalid of [NaN, Infinity, -Infinity]) {
    const pcm = new Float32Array(1000).fill(.1); pcm[999] = invalid;
    await writeFile(inputPath, bytes(pcm));
    await assert.rejects(renderOfflineStereoPeak({inputPath,outputPath,frames:500,sampleRate:44100,chunkFrames:64}), /Nonfinite/);
    await assert.rejects(stat(outputPath), { code: "ENOENT" });
  }
  await writeFile(inputPath, Buffer.alloc(8));
  await writeFile(outputPath, "preserve");
  await assert.rejects(renderOfflineStereoPeak({inputPath,outputPath,frames:1,sampleRate:44100}), { code:"EEXIST" });
  assert.equal((await readFile(outputPath)).toString(), "preserve");
  await assert.rejects(renderOfflineStereoPeak({inputPath,outputPath:inputPath,frames:1,sampleRate:44100}), { code:"EEXIST" });
  assert.equal((await readFile(inputPath)).length, 8);
}));

test("aborted render deletes only new scratch output", async () => fixture(async(inputPath, outputPath) => {
  const frames = 8000;
  await writeFile(inputPath, Buffer.alloc(frames * 8));
  const controller = new AbortController();
  const render = renderOfflineStereoPeak({inputPath,outputPath,frames,sampleRate:44100,chunkFrames:32, signal:controller.signal});
  const timer = setTimeout(() => controller.abort(), 5);
  try { await assert.rejects(render, { name:"AbortError" }); } finally { clearTimeout(timer); }
  await assert.rejects(stat(outputPath), {code:"ENOENT"});
}));
