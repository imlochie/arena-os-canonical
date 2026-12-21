import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareBanks, writeCorpus, writeDegradedBanks } from "./waveyard-separation-benchmark.ts";

test("synthetic separation benchmark distinguishes recovered bass from kick bleed and reports a trade", async () => {
  const root = await mkdtemp(join(tmpdir(), "waveyard-separation-benchmark-test-"));
  try {
    const corpus = join(root, "corpus");
    await writeCorpus(corpus);
    await writeDegradedBanks(root);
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
    assert.ok(vocalPassage.Deep.tooQuietOrLevelMismatch.some((issue) => issue.stem === "vocals" && issue.startSeconds === 2 && issue.endSeconds === 3));
    assert.ok(report.summary.issueDifference.standardOnly.some((issue) => issue.includes("rest-bleed:bass:2.000-3.000")));
    assert.ok(report.summary.issueDifference.deepOnly.some((issue) => issue.includes("vocals:2.000-3.000")));
    assert.equal(report.inferenceClaim.startsWith("None"), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
