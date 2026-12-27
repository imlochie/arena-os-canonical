import assert from "node:assert/strict";
import test from "node:test";
import { analyzePocket, comparePocket, rankPockets } from "./phrase-pocket";
import {
  compareMashupAlignmentCandidates,
  planMashup,
  measuredIsolatedDrumPhaseGrid,
  type MashupSourceProfile,
} from "./mashup";

function performance(length: number, start: number, pickup: number) {
  const grid = Array.from({ length: length + 1 }, (_, i) => i * 500);
  const size = 11025 * length;
  const music = new Float32Array(size),
    drums = new Float32Array(size),
    bass = new Float32Array(size),
    voice = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const t = i / 22050,
      beat = Math.floor(t * 2);
    const local = t * 2 - beat;
    const note = [220, 330, 392, 294][beat % 4]!;
    music[i] =
      Math.sin(t * note * 2 * Math.PI) *
      (local < ((beat % 4) + 1) / 4 ? 0.3 : 0.04);
    bass[i] = 0.3 * Math.sin(t * 110 * Math.PI);
    drums[i] = 0.3 * Math.sin(t * 700 * Math.PI) * Math.exp(-local * 6);
    const phrase = t * 2 - start - pickup;
    if (phrase >= 0 && phrase % 8 < 5 && phrase < 48)
      voice[i] = Math.sin(t * 440 * Math.PI) * 0.35;
  }
  const pocket = analyzePocket(grid, music, drums, bass, voice);
  assert.ok(pocket);
  return { grid, pocket };
}

const donor = performance(64, 8, 0.1),
  lead = performance(88, 24, 0.3);
test("equal tempo still distinguishes the wrong phrase and keeps syncopation and rests", () => {
  const choices = rankPockets(donor.pocket, lead.pocket, 10);
  assert.equal(choices[0]?.index, 12);
  assert.ok(choices.find((c) => c.index === 10)!.cost > choices[0]!.cost);
  const profile = (
    song: typeof donor,
    role: MashupSourceProfile["role"],
  ): MashupSourceProfile => ({
    role,
    bpm: 120,
    bpmConfidence: 0.95,
    beatGridMs: song.grid,
    beatConfidence: 0.95,
    durationMs: song.grid.at(-1)!,
    musicalKey: null,
    sections: [],
    pocket: song.pocket,
    grooveOpening: { atMs: 5000, bassLiftDb: 10, instrumentLiftDb: 10 },
  });
  const result = planMashup(
    profile(donor, "vocals"),
    profile(lead, "instrumental"),
    { strategy: "full-length", jointTempo: false },
  );
  assert.ok(result.ok);
  const s = result.plan.segments[0]!;
  assert.ok(Math.abs(s.mashupStartMs - 2100) < 30);
  assert.equal(s.vocalsFromMs, 0);
  assert.equal(s.vocalsToMs, 32000);
  assert.equal(s.mashupEndMs - s.mashupStartMs, 32000);
  assert.equal(result.plan.bedStretchRatio ?? 1, 1);
  assert.equal(s.localTempoMap, undefined);
  const vocals = profile(donor, "vocals"),
    bed = profile(lead, "instrumental");
  const candidates = compareMashupAlignmentCandidates(
    { ...vocals, pocket: undefined },
    { ...bed, pocket: undefined },
    { jointTempo: true, fullLength: { vocals, bed } },
  );
  assert.deepEqual(
    candidates.find((c) => c.id === "full-length")?.plan?.segments,
    result.plan.segments,
  );
  assert.ok(
    candidates.every((c) => c.id === "full-length" || !c.plan?.phrasePocket),
  );
  assert.deepEqual(
    rankPockets(donor.pocket, { ...lead.pocket, recurrence: 0 }, 10),
    [],
  );
});

test("later verse overcrowding and loss of groove are localized independently", () => {
  const altered = structuredClone(lead.pocket);
  for (const beat of altered.beats.slice(36, 52)) beat.level += 0.7;
  const check = (d: typeof donor.pocket) =>
    comparePocket(d, altered, 4)!.windows.find((w) => w.start === 32)!;
  const original = check(donor.pocket);
  assert.ok(original.crowd > 0.6);
  assert.equal(original.missing, 0);
  for (const beat of altered.beats.slice(36, 52)) beat.groove = 0;
  assert.equal(check(donor.pocket).missing, 1);
  const packed = structuredClone(donor.pocket);
  for (const beat of packed.beats.slice(32, 48)) beat.voice = 1;
  assert.ok(check(packed).density > original.density);
  assert.ok(
    comparePocket(packed, altered, 4)!.cost >
      comparePocket(donor.pocket, altered, 4)!.cost,
  );
  assert.ok(comparePocket(donor.pocket, altered, 4)!.windows[0]!.crowd < 0.01);
  assert.equal(comparePocket(donor.pocket, altered, 30), null);
});
test("an accumulating clock slip cannot masquerade as a stable pickup", () => {
  const common = {
    bpm: 120,
    bpmConfidence: 0.95,
    beatConfidence: 0.95,
    sections: [],
    musicalKey: null,
  };
  const vocals: MashupSourceProfile = {
    ...common,
    role: "vocals",
    beatGridMs: donor.grid,
    durationMs: 32000,
    pocket: donor.pocket,
  };
  // Same advertised tempo, but the donor runs out of correspondence
  // halfway through the song. Never use the opening as the only proof.
  const bed: MashupSourceProfile = {
    ...common,
    role: "instrumental",
    beatGridMs: lead.grid.map((t, i) => t + Math.max(0, i - 32) * 32),
    durationMs: 46000,
    pocket: lead.pocket,
    grooveOpening: { atMs: 5000, bassLiftDb: 10, instrumentLiftDb: 10 },
  };
  const plan = (source: MashupSourceProfile) => {
    const result = planMashup(vocals, source, {
      strategy: "full-length",
      jointTempo: false,
    });
    assert.ok(result.ok);
    return result.plan;
  };
  const fallback = plan({ ...bed, pocket: null });
  assert.equal(plan(bed).phrasePocket, undefined);
  assert.deepEqual(plan(bed).segments, fallback.segments);
});


test("strong separated drum phase corroborates a weak tempo without weakening the evidence gate", () => {
  const grid = Array.from({ length: 50 }, (_, i) => i * 780);
  const evidence = { bpm: 77, bpmConfidence: 0.402, beatConfidence: 1, beatGridMs: grid };
  assert.deepEqual(measuredIsolatedDrumPhaseGrid(evidence, 39000), grid);
  assert.equal(measuredIsolatedDrumPhaseGrid({ ...evidence, beatConfidence: 0.79 }, 39000), null);
  assert.equal(measuredIsolatedDrumPhaseGrid({ ...evidence, bpm: 94 }, 39000), null);
  assert.equal(measuredIsolatedDrumPhaseGrid({ ...evidence, beatGridMs: grid.map((t, i) => t + (i % 2 ? 220 : 0)) }, 39000), null);
  assert.equal(measuredIsolatedDrumPhaseGrid(evidence, 20000), null);
});
