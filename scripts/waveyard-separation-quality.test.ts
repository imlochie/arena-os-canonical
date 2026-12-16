import assert from "node:assert/strict";
import test from "node:test";

import { separationQualityFailure } from "./waveyard-separation-quality.ts";

const digest = (character: string) => character.repeat(64);

function passingReport() {
  return {
    schemaVersion: 1,
    status: "measured",
    source: { sha256: digest("a") },
    referenceAlignment: { status: "verified" },
    minimumImprovementOverMixtureDb: 0,
    stems: Object.fromEntries(["vocals", "drums", "bass", "other"].map((role, index) => [role, {
      sourceSha256: digest(String(index + 1)),
      estimateSha256: digest(String(index + 5)),
      metrics: { siSdrImprovementDb: 1.25 },
    }])),
  };
}

test("exact-truth separation accepts all four hashed roles above the mixture baseline", () => {
  assert.equal(separationQualityFailure(passingReport()), null);
});

test("a bass regression blocks separation quality even when all other roles pass", () => {
  const report = passingReport();
  report.stems.bass.metrics.siSdrImprovementDb = -6.47;
  assert.match(separationQualityFailure(report) ?? "", /bass=-6\.47 dB/);
});

test("missing role, source alignment, or provenance hashes block separation quality", () => {
  const missingRole = passingReport();
  delete missingRole.stems.bass;
  assert.match(separationQualityFailure(missingRole) ?? "", /bass=missing verified source\/estimate hashes/);

  const misaligned = passingReport();
  misaligned.referenceAlignment.status = "unverified";
  assert.match(separationQualityFailure(misaligned) ?? "", /do not sum and align/);

  const unhashed = passingReport();
  unhashed.stems.vocals.estimateSha256 = "bad";
  assert.match(separationQualityFailure(unhashed) ?? "", /vocals=missing verified source\/estimate hashes/);
});
