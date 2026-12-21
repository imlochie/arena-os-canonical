import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeWav16, encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { compareBanks, makePassage, SAMPLE_RATE, writeCorpus, writeDegradedBanks } from "./waveyard-separation-benchmark.ts";

test("synthetic separation benchmark distinguishes recovered bass from kick bleed and reports a trade", async () => {
  const root = await mkdtemp(join(tmpdir(), "waveyard-separation-benchmark-test-"));
  try {
    const corpus = join(root, "corpus");
    await writeCorpus(corpus);
    await writeDegradedBanks(root);
    const sixStemPassage = "vocal-dense-instruments";
    const trueStems = makePassage(sixStemPassage);
    const deepDir = join(root, "deep", sixStemPassage);
    const deepOtherWav = decodeWav16(new Uint8Array(await readFile(join(deepDir, "other.wav"))))!;
    const residual = Float32Array.from(deepOtherWav.samples, (sample) => sample * 0.01);
    const guitar = Float32Array.from(trueStems.other, (sample) => sample * 0.49);
    const piano = Float32Array.from(trueStems.other, (sample) => sample * 0.49);
    await writeFile(join(deepDir, "other.wav"), encodeWav16(residual, SAMPLE_RATE));
    await writeFile(join(deepDir, "guitar.wav"), encodeWav16(guitar, SAMPLE_RATE));
    await writeFile(join(deepDir, "piano.wav"), encodeWav16(piano, SAMPLE_RATE));
    const report = await compareBanks(corpus, join(root, "standard"), join(root, "deep"));
    assert.equal(report.status, "measured-bank-comparison");
    assert.equal(report.passages.length, 3);
    const bassPassage = report.passages.find((item) => item.id === "kick-heavy-bass-rest")!;
    assert.deepEqual(bassPassage.Deep.restBleed.filter((issue) => issue.stem === "bass"), []);
    assert.deepEqual(bassPassage.Deep.tooQuietOrLevelMismatch.filter((issue) => issue.stem === "bass"), []);
    assert.deepEqual(bassPassage.Standard.restBleed.filter((issue) => issue.stem === "bass").map(({ startSeconds, endSeconds }) => [startSeconds, endSeconds]), [[2, 3], [3, 4]]);

    const overlap = report.passages.find((item) => item.id === "bass-register-crossover")!;
    assert.ok(overlap.Standard.tooQuietOrLevelMismatch.some((issue) => issue.stem === "bass" && issue.differenceDb === -24));
    assert.deepEqual(overlap.Deep.tooQuietOrLevelMismatch.filter((issue) => issue.stem === "bass"), []);

    const vocalPassage = report.passages.find((item) => item.id === "vocal-dense-instruments")!;
    assert.deepEqual(vocalPassage.Deep.otherIncludes, ["other", "guitar", "piano"]);
    assert.ok(vocalPassage.Deep.tooQuietOrLevelMismatch.some((issue) => issue.stem === "vocals" && issue.startSeconds === 2 && issue.endSeconds === 3));
    assert.deepEqual(vocalPassage.fullDeepInstrumentalSum.tooQuietOrLevelMismatch, []);
    assert.ok(vocalPassage.playbackEquivalentInstruments.tooQuietOrLevelMismatch.some((issue) =>
      issue.stem === "other" && issue.startSeconds === 0 && issue.endSeconds === 1,
    ), "benchmark flags the under-level playback Instruments target despite a healthy full instrumental sum");
    assert.ok(report.summary.issueDifference.standardOnly.some((issue) => issue.includes("rest-bleed:bass:2.000-3.000")));
    assert.ok(report.summary.issueDifference.deepOnly.some((issue) => issue.includes("vocals:2.000-3.000")));
    assert.equal(report.inferenceClaim.startsWith("None"), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
