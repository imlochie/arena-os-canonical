import assert from "node:assert/strict";
import test from "node:test";
import { invalidateCompositionEvidence, retainFullLengthLeadClock } from "./composition-evidence";
import { planMashup, type MashupSourceProfile } from "./mashup";
import {
  measuredEvidence,
  MUSICAL_EVIDENCE_PACKET_FORMAT,
  type MusicalEvidenceProvenance,
} from "./musical-evidence";

function profile(): MashupSourceProfile {
  const provenance: MusicalEvidenceProvenance = {
    analysisEngine: "test",
    analysisEngineVersion: "1",
    sourceChecksumSha256: "old-mix",
    persistence: "database",
  };
  const tempo = { bpm: 120, confidence: 0.99 };
  const grid = Array.from({ length: 40 }, (_, index) => index * 500);
  const sections = [{ label: "verse", startMs: 6_000, endMs: 20_000 }];
  const attacks = [{ timestampMs: 6_000, strength: 1, confidence: 0.99 }];
  return {
    role: "instrumental",
    sourceAssetId: "bed",
    sourceChecksumSha256: "old-mix",
    durationMs: 20_000,
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    bpmCandidates: [120, 60],
    musicalKey: "C major",
    keyConfidence: 0.99,
    beatGridMs: grid,
    beatConfidence: 0.99,
    downbeatGridMs: grid.filter((_, index) => index % 4 === 0),
    downbeatConfidence: 0.99,
    sections,
    drumEvents: attacks,
    bassEvents: attacks,
    vocalPhrases: [{ startMs: 6_000, endMs: 7_000, confidence: 0.99 }],
    harmonyEvidenceSource: "separated-stem",
    harmonyEvidenceStemType: "bass",
    evidence: {
      format: MUSICAL_EVIDENCE_PACKET_FORMAT,
      source: { assetId: "bed", checksumSha256: "old-mix", durationMs: 20_000 },
      features: {
        tempo: measuredEvidence(tempo, provenance),
        key: measuredEvidence({ key: "C major", confidence: 0.99 }, provenance),
        beatGrid: measuredEvidence({ beatsMs: grid, confidence: 0.99 }, provenance),
        sections: measuredEvidence(sections, provenance),
        vocalPhrases: measuredEvidence([{ startMs: 6_000, endMs: 7_000, confidence: 0.99 }], provenance),
        harmony: measuredEvidence([], provenance),
        drumEvents: measuredEvidence(attacks, provenance),
        bassAttacks: measuredEvidence(attacks, provenance),
      },
    },
  };
}

test("a composition edit invalidates packet and flat measurements without changing source identity", () => {
  const original = profile();
  const before = structuredClone(original);
  const changed = invalidateCompositionEvidence(original, ["drums", "bass"]);
  assert.deepEqual(original, before, "recomputation must not mutate another candidate's evidence");
  assert.equal(changed.sourceAssetId, original.sourceAssetId);
  assert.equal(changed.sourceChecksumSha256, original.sourceChecksumSha256);
  assert.equal(changed.durationMs, original.durationMs);
  for (const value of Object.values(changed.evidence!.features)) {
    assert.equal(value.status, "unavailable", "no original-mix measurement may survive the edit");
  }
  for (const key of ["bpm", "bpmConfidence", "bpmCandidates", "musicalKey", "keyConfidence",
    "beatGridMs", "beatConfidence", "downbeatGridMs", "downbeatConfidence"] as const) {
    assert.equal(changed[key], null, key);
  }
  for (const key of ["sections", "drumEvents", "bassEvents", "vocalPhrases",
    "vocalActivityIntervals", "vocalPitchFrames", "harmonyEvents"] as const) {
    assert.deepEqual(changed[key], [], key);
  }
  assert.equal(changed.harmonyEvidenceSource, undefined);
});

test("no edit preserves existing evidence; legacy sessions without packets are invalidated too", () => {
  const original = profile();
  assert.equal(invalidateCompositionEvidence(original, []), original);
  const legacy = { ...original, evidence: undefined };
  assert.equal(invalidateCompositionEvidence(legacy, ["other"]).beatGridMs, null);
});

test("keeping the source clock separates timing from the content the edit invalidated", () => {
  const original = profile();
  const changed = invalidateCompositionEvidence(original, ["drums", "bass"], { keepSourceClock: true });
  // The retained stems are part of the same recording, so the source clock
  // still describes when they play.
  assert.equal(changed.bpm, original.bpm);
  assert.equal(changed.bpmConfidence, original.bpmConfidence);
  assert.deepEqual(changed.beatGridMs, original.beatGridMs);
  assert.equal(changed.beatConfidence, original.beatConfidence);
  assert.deepEqual(changed.downbeatGridMs, original.downbeatGridMs);
  assert.equal(changed.evidence!.features.tempo.status, "measured");
  assert.equal(changed.evidence!.features.beatGrid.status, "measured");
  // The content of the mix is not the same mix any more.
  assert.equal(changed.musicalKey, null);
  assert.deepEqual(changed.sections, []);
  assert.deepEqual(changed.harmonyEvents, []);
  for (const feature of ["key", "sections", "harmony", "drumEvents", "bassAttacks"] as const) {
    assert.equal(changed.evidence!.features[feature].status, "unavailable", feature);
  }
});

test("a kept source clock is not a licence to restore the old mix's content", () => {
  const original = profile();
  const changed = invalidateCompositionEvidence(original, ["drums"], { keepSourceClock: true });
  const donor: MashupSourceProfile = {
    role: "vocals", durationMs: 10_000, bpm: null, musicalKey: null, sections: [],
  };
  const before = planMashup(donor, original, { strategy: "continuous" });
  const after = planMashup(donor, changed, { strategy: "continuous" });
  assert.ok(before.ok && after.ok);
  assert.notEqual(after.plan.segments[0]!.mashupStartMs, 6_000,
    "the original-mix verse boundary is not a valid entry for the changed mix");
  assert.equal(after.plan.masterBpm, before.plan.masterBpm,
    "the source clock is unchanged by a role change");
});

test("planner cannot revive the previous section entry or confident tempo after an edit", () => {
  const original = profile();
  const donor: MashupSourceProfile = {
    role: "vocals", durationMs: 10_000, bpm: null, musicalKey: null, sections: [],
  };
  const before = planMashup(donor, original, { strategy: "continuous" });
  const changed = invalidateCompositionEvidence(original, ["drums"]);
  const after = planMashup(donor, changed, { strategy: "continuous" });
  assert.ok(before.ok && after.ok, "missing measurements must not block creation");
  assert.equal(before.plan.segments[0]!.mashupStartMs, 6_000);
  assert.notEqual(after.plan.segments[0]!.mashupStartMs, 6_000,
    "the original-mix verse boundary is not a valid entry for the changed mix");
  assert.ok(after.plan.warnings.some((warning) => /tempo|BPM/i.test(warning)));
});

test("fresh measurements can replace invalidated values without restoring other old evidence", () => {
  const changed = invalidateCompositionEvidence(profile(), ["bass"]);
  changed.bpm = 100;
  changed.bpmConfidence = 0.95;
  changed.evidence!.features.tempo = measuredEvidence({ bpm: 100, confidence: 0.95 }, {
    analysisEngine: "composition-test",
    analysisEngineVersion: "1",
    sourceChecksumSha256: changed.sourceChecksumSha256!,
    persistence: "request",
  });
  const result = planMashup({
    role: "vocals", durationMs: 5_000, bpm: 100, bpmConfidence: 0.95,
    musicalKey: null, sections: [],
  }, changed, { strategy: "continuous" });
  assert.ok(result.ok);
  assert.equal(result.plan.masterBpm, 100);
  assert.equal(changed.evidence!.features.harmony.status, "unavailable");
  assert.equal(changed.downbeatGridMs, null);
});

test("Full Length keeps a verified low-autocorrelation isolated drum phase clock through replacement",()=>{
  const lead=profile();const bpm=77.134,confidence=.402,phase=1;
  lead.durationMs=338129;lead.bpm=bpm;lead.bpmConfidence=confidence;
  const grid=Array.from({length:430},(_,i)=>Math.round(i*60000/bpm));
  lead.beatGridMs=grid;lead.beatConfidence=phase;lead.beatGridAlignmentConfidence=phase;
  const provenance:MusicalEvidenceProvenance={analysisEngine:"test-drums",analysisEngineVersion:"1",
    sourceChecksumSha256:lead.sourceChecksumSha256!,subject:"separated-stem",stemType:"drums",stemAssetId:"drums",stemChecksumSha256:"a".repeat(64),persistence:"request"};
  lead.evidence!.features.tempo=measuredEvidence({bpm,confidence},provenance);
  lead.evidence!.features.beatGrid=measuredEvidence({beatsMs:grid,confidence:phase},provenance);
  const composition=invalidateCompositionEvidence(lead,["other"]);
  composition.tempoEvidenceScope="retained-backing";
  composition.grooveWarnings=["No verified tempo is available for this composition; beat synchronisation cannot be guaranteed."];
  const restored=retainFullLengthLeadClock(lead,composition);
  assert.equal(restored.bpm,bpm);assert.equal(restored.bpmConfidence,confidence);assert.deepEqual(restored.beatGridMs,grid);
  assert.equal(restored.tempoEvidenceScope,"source-clock");
  assert.ok(!restored.grooveWarnings!.some(w=>w.startsWith("No verified tempo")));
  assert.equal(restored.evidence!.features.key.status,"unavailable");
  const donor:MashupSourceProfile={role:"vocals",durationMs:221240,bpm:92.285,bpmConfidence:.95,musicalKey:null,sections:[]};
  const planned=planMashup(donor,restored,{strategy:"full-length",jointTempo:false});
  assert.ok(planned.ok);assert.ok(Math.abs(planned.plan.vocalsStretchRatio-92.285/bpm)<.03);
  // Same source is not enough if the weak measurements have different stems.
  lead.evidence!.features.beatGrid=measuredEvidence({beatsMs:grid,confidence:phase},{...provenance,stemChecksumSha256:"b".repeat(64)});
  assert.equal(retainFullLengthLeadClock(lead,composition),composition);
  lead.evidence!.features.beatGrid=measuredEvidence({beatsMs:grid,confidence:phase},provenance);
  assert.equal(retainFullLengthLeadClock({...lead,beatGridAlignmentConfidence:.3},composition),composition);
});

test("full length preserves measured lead clock, not the retained instrument's conflicting pulse", () => {
  for (const [leadBpm, retainedBpm] of [[145, 73], [122, 81]]) {
    const lead = profile();
    const src = lead.evidence!.features.tempo;
    assert.equal(src.status,"measured");
    if (src.status !== "measured") throw new Error("fixture");
    const provenance = src.provenance;
    const grid = Array.from({length: 35}, (_, i) => Math.round(i * 60000 / leadBpm));
    lead.bpm = leadBpm;
    lead.bpmCandidates = [leadBpm];
    lead.beatGridMs = grid;
    lead.evidence!.features.tempo = measuredEvidence({bpm:leadBpm,confidence:.99},provenance);
    lead.evidence!.features.beatGrid = measuredEvidence({beatsMs:grid,confidence:.99},provenance);
    const composition = invalidateCompositionEvidence(lead, ["drums","bass"]);
    composition.evidence!.features.tempo = measuredEvidence({bpm:retainedBpm,confidence:.99},provenance);
    composition.evidence!.features.key = measuredEvidence({key:"D minor",confidence:.99},provenance);
    const restored = retainFullLengthLeadClock(lead, composition);
    assert.equal(restored.bpm, leadBpm);
    assert.deepEqual(restored.beatGridMs,grid);
    assert.deepEqual(restored.evidence!.features.key,composition.evidence!.features.key);
    assert.equal(restored.evidence!.features.drumEvents.status,"unavailable");
    assert.equal(restored.downbeatGridMs,null);
    const result = planMashup({role:"vocals",durationMs:12_000,bpm:leadBpm,bpmConfidence:.99,musicalKey:null,sections:[]},restored,{strategy:"full-length",jointTempo:false});
    assert.ok(result.ok);
    assert.equal(result.plan.masterBpm,leadBpm);
    assert.equal(result.plan.bedStretchRatio ?? 1,1);
    assert.equal(retainFullLengthLeadClock({...lead, sourceChecksumSha256:"stale"},composition),composition);
  }
});
