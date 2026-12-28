import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compareBanks,
  main,
  writeCorpus,
  writeSyntheticBank,
} from "./waveyard-separation-benchmark.ts";

async function setup(root: string) {
  const corpus = join(root, "corpus");
  const standard = join(root, "standard");
  const deep = join(root, "deep");
  await writeCorpus(corpus);
  // Model-independent, separate bank writes mimic different model machines.
  await writeSyntheticBank(corpus, standard, "standard");
  await writeSyntheticBank(corpus, deep, "deep");
  return { corpus, standard, deep };
}

test("resumed synthetic banks preserve corpus/model identity and actionable passage findings", async () => {
  const root = await mkdtemp(join(tmpdir(), "waveyard-separation-benchmark-test-"));
  try {
    const paths = await setup(root);
    const report = await compareBanks(paths.corpus, paths.standard, paths.deep);
    assert.equal(report.status, "measured-bank-comparison");
    assert.match(report.corpus.corpusId, /^[a-f0-9]{64}$/);
    assert.equal(report.corpus.sampleRate, 44_100);
    assert.ok(report.corpus.passages.every((passage) => passage.frameCount === 44_100 * 6));
    assert.match(String(report.banks.standard.modelIdentity.recipe), /synthetic-standard/);
    assert.match(String(report.banks.deep.modelIdentity.modelId), /synthetic-deep/);
    assert.equal(report.passages.length, 3);

    const bassPassage = report.passages.find((item) => item.id === "kick-heavy-bass-rest")!;
    assert.deepEqual(bassPassage.Deep.restBleed.filter((issue) => issue.stem === "bass"), []);
    assert.deepEqual(bassPassage.Deep.tooQuietOrLevelMismatch.filter((issue) => issue.stem === "bass"), []);
    assert.deepEqual(bassPassage.Standard.restBleed.filter((issue) => issue.stem === "bass").map(({ startSeconds, endSeconds }) => [startSeconds, endSeconds]), [[2, 3], [3, 4]]);

    const overlap = report.passages.find((item) => item.id === "bass-register-crossover")!;
    assert.ok(overlap.Standard.tooQuietOrLevelMismatch.some((issue) => issue.stem === "bass" && issue.differenceDb === -24));
    assert.deepEqual(overlap.Deep.tooQuietOrLevelMismatch.filter((issue) => issue.stem === "bass"), []);

    const dense = report.passages.find((item) => item.id === "vocal-dense-instruments")!;
    assert.deepEqual(dense.Deep.otherIncludes, ["other", "guitar", "piano"]);
    assert.ok(dense.Deep.tooQuietOrLevelMismatch.some((issue) => issue.stem === "vocals" && issue.startSeconds === 2 && issue.endSeconds === 3));
    assert.deepEqual(dense.fullDeepInstrumentalSum.tooQuietOrLevelMismatch, []);
    assert.ok(dense.playbackEquivalentInstruments.tooQuietOrLevelMismatch.some((issue) =>
      issue.stem === "other" && issue.startSeconds === 0 && issue.endSeconds === 1,
    ), "the playback Instruments lane is flagged even though guitar+piano+other sum is healthy");
    assert.ok(report.summary.issueDifference.standardOnly.some((issue) => issue.includes("kick-heavy-bass-rest:rest-bleed:bass:2.000-3.000")));
    assert.ok(report.summary.issueDifference.deepOnly.some((issue) => issue.includes("vocal-dense-instruments:too-quiet-or-level-mismatch:vocals:2.000-3.000")));
    assert.equal(report.inferenceClaim.startsWith("None"), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refuses to pair a bank recorded against a different corpus identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "waveyard-benchmark-corpus-mismatch-"));
  try {
    const paths = await setup(root);
    const deepManifestPath = join(paths.deep, "manifest.json");
    const manifest = JSON.parse(await readFile(deepManifestPath, "utf8"));
    manifest.corpusId = "0".repeat(64);
    await writeFile(deepManifestPath, JSON.stringify(manifest));
    await assert.rejects(
      compareBanks(paths.corpus, paths.standard, paths.deep),
      /Deep bank belongs to corpus .* refusing to pair different corpora/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("refuses partial banks and never silently reuses an existing output directory", async () => {
  const root = await mkdtemp(join(tmpdir(), "waveyard-benchmark-partial-"));
  try {
    const paths = await setup(root);
    await assert.rejects(writeSyntheticBank(paths.corpus, paths.standard, "standard"), /Refusing to reuse existing output/);
    await unlink(join(paths.deep, "bass-register-crossover", "bass.wav"));
    await assert.rejects(
      compareBanks(paths.corpus, paths.standard, paths.deep),
      /Deep bank passage bass-register-crossover is partial or contains unmanifested WAVs/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Deep CLI rejects an invalid device before opening the corpus or creating output", async () => {
  await assert.rejects(
    main(["run-deep", "--corpus", "missing-corpus", "--out-bank", "missing-bank", "--device", "gpu"]),
    /Deep --device must be auto, cpu, or cuda/,
  );
  await assert.rejects(main(["run", "--out", "missing-bank", "--device", "gpu"]),
    /Deep --device must be auto, cpu, or cuda/);
});
