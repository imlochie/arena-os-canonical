import assert from "node:assert/strict";
import test from "node:test";

import { bedProfileFromComposition } from "./composition-profile";
import { analyseStereoPcm, type MashupSourceProfile } from "./mashup";
import {
  measuredEvidence,
  MUSICAL_EVIDENCE_PACKET_FORMAT,
  type MusicalEvidenceProvenance,
} from "./musical-evidence";

const RATE = 44_100;

/**
 * A deterministic percussion track. The analyzer reads a real tempo from it,
 * which is what makes the retained-backing reading a genuine second
 * measurement rather than a stub.
 */
function percussionTrack(bpm: number, seconds: number): Float32Array {
  const frames = Math.round(seconds * RATE);
  const out = new Float32Array(frames * 2);
  const beatSec = 60 / bpm;
  const kickFrames = Math.round(0.04 * RATE);
  const snareFrames = Math.round(0.03 * RATE);
  let beatIndex = 0;
  for (let t = 0; t < seconds; t += beatSec) {
    const start = Math.round(t * RATE);
    const isSnare = beatIndex % 2 === 1;
    const len = isSnare ? snareFrames : kickFrames;
    const freq = isSnare ? 220 : 65;
    for (let i = 0; i < len && start + i < frames; i++) {
      const env = Math.exp(-i / (len * 0.3));
      const s = 0.8 * env * Math.sin((2 * Math.PI * freq * i) / RATE);
      out[(start + i) * 2] += s;
      out[(start + i) * 2 + 1] += s;
    }
    beatIndex++;
  }
  return out;
}

function sourceProfile(overrides: Partial<MashupSourceProfile> = {}): MashupSourceProfile {
  const provenance: MusicalEvidenceProvenance = {
    analysisEngine: "test",
    analysisEngineVersion: "1",
    sourceChecksumSha256: "source-checksum",
    persistence: "database",
  };
  const tempo = { bpm: 121.998, confidence: 0.94 };
  const grid = Array.from({ length: 240 }, (_, index) => Math.round(index * 491.8));
  const sections = [{ label: "verse", startMs: 6_000, endMs: 20_000 }];
  return {
    role: "instrumental",
    sourceAssetId: "bed",
    sourceChecksumSha256: "source-checksum",
    durationMs: 118_000,
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    bpmCandidates: [121.998, 60.999],
    musicalKey: "C major",
    keyConfidence: 0.9,
    beatGridMs: grid,
    beatConfidence: 0.91,
    downbeatGridMs: grid.filter((_, index) => index % 4 === 0),
    downbeatConfidence: 0.88,
    sections,
    evidence: {
      format: MUSICAL_EVIDENCE_PACKET_FORMAT,
      source: { assetId: "bed", checksumSha256: "source-checksum", durationMs: 118_000 },
      features: {
        tempo: measuredEvidence(tempo, provenance),
        key: measuredEvidence({ key: "C major", confidence: 0.9 }, provenance),
        beatGrid: measuredEvidence({ beatsMs: grid, confidence: 0.91 }, provenance),
        sections: measuredEvidence(sections, provenance),
        vocalPhrases: measuredEvidence([], provenance),
        harmony: measuredEvidence([], provenance),
        drumEvents: measuredEvidence([], provenance),
        bassAttacks: measuredEvidence([], provenance),
      },
    },
    ...overrides,
  };
}

test("a role change keeps the verified source clock and re-measures the content", () => {
  const retained = percussionTrack(80.75, 20);
  const measured = analyseStereoPcm(retained);
  assert.ok(measured.bpm !== null, "the retained mix must have a measurable tempo");
  assert.ok(Math.abs(measured.bpm! - 80.75) / 80.75 < 0.05,
    `the retained reading should be near 80.75 BPM, got ${measured.bpm}`);

  const profile = bedProfileFromComposition({
    original: sourceProfile(),
    retainedBedPcm: retained,
    replacedStemTypes: ["drums", "bass"],
  });

  assert.equal(profile.bpm, 121.998, "the verified clock must survive the role change");
  assert.equal(profile.bpmConfidence, 0.94);
  assert.equal(profile.tempoEvidenceScope, "source-clock");
  assert.deepEqual(profile.beatGridMs, sourceProfile().beatGridMs);
  assert.equal(profile.beatConfidence, 0.91);
  assert.deepEqual(profile.downbeatGridMs, sourceProfile().downbeatGridMs);
  assert.equal(profile.evidence!.features.tempo.status, "measured");
  assert.equal(profile.evidence!.features.tempo.status === "measured"
    ? profile.evidence!.features.tempo.value.bpm
    : null, 121.998);

  // The content of the mix is a different mix now.
  assert.deepEqual(profile.evidence!.features.sections.status === "measured"
    ? profile.evidence!.features.sections.value
    : null, profile.sections.map((section) => ({
      label: section.label,
      startMs: section.startMs,
      endMs: section.endMs,
    })));
  assert.ok(profile.grooveWarnings!.some((warning) => /re-measured on the retained bed/i.test(warning)));
});

test("a conflicting retained pulse is reported instead of being adopted quietly", () => {
  const retained = percussionTrack(80.75, 20);
  const profile = bedProfileFromComposition({
    original: sourceProfile(),
    retainedBedPcm: retained,
    replacedStemTypes: ["drums", "bass"],
  });
  const warnings = profile.grooveWarnings!.join("\n");
  assert.ok(/80\.75/.test(warnings), `the conflicting reading must be named: ${warnings}`);
  assert.ok(/121\.998/.test(warnings), `the kept clock must be named: ${warnings}`);
  assert.ok(/live Fit/i.test(warnings), `the conflict must be classified with the live Fit policy: ${warnings}`);
  assert.equal(profile.bpm, 121.998);
});

test("without a verified source clock the retained reading supplies the clock, marked as such", () => {
  const retained = percussionTrack(80.75, 20);
  const measured = analyseStereoPcm(retained);
  const profile = bedProfileFromComposition({
    original: sourceProfile({ bpm: null, bpmConfidence: null, beatGridMs: null, beatConfidence: null }),
    retainedBedPcm: retained,
    replacedStemTypes: ["drums"],
  });
  assert.equal(profile.tempoEvidenceScope, "retained-backing");
  assert.equal(profile.bpm, measured.bpm);
  assert.ok(profile.grooveWarnings!.some((warning) => /retained backing/i.test(warning)));
});

test("no role change leaves the profile untouched", () => {
  const original = sourceProfile();
  const same = bedProfileFromComposition({
    original,
    retainedBedPcm: percussionTrack(80.75, 5),
    replacedStemTypes: [],
  });
  assert.equal(same, original);
});
