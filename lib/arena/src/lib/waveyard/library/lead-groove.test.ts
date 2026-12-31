import assert from "node:assert/strict";
import test from "node:test";
import { defaultTransitionConfig, normalizeTransitionConfig } from "./session-logic";
import type { SourceSection } from "../types/source-sections";
import { constantLeadSpan, firstRhythmGap, planLeadGroove, type GrooveRoute } from "./lead-groove";

const mix = Array.from({ length: 112 }, (_, i) => i * 450);
const b = mix.map((_, i) => i * 500 + (i % 2 ? 15 : 0));
const parts: GrooveRoute[] = [
  { role: "vocals", stretch: .9, offsetMs: 3600, startMs: 9000, durationMs: 56000 },
  { role: "drums", stretch: .9, offsetMs: 18000, startMs: 7200, durationMs: 56000 },
  { role: "bass", stretch: .9, offsetMs: 7200, startMs: 7200, durationMs: 56000 },
];
const fit = (routes = parts, grid = b) => planLeadGroove(mix, grid, 7200, .9, routes, .8, 1.2);

test("lead follows selected drums and retains other phrases on distinct verses", () => {
  const pins = structuredClone(parts);
  const { groove } = fit();
  assert.ok(groove);
  assert.equal(groove.leadAt(7200), 28000);
  assert.equal(groove.anchor, "drums");
  for (let beat = 16; beat < 32; beat++) {
    const ms = mix[beat]!;
    assert.equal(groove.leadAt(ms), b[beat + 40]);
    assert.equal(groove.rateAt(ms), 450 / (beat % 2 ? 485 : 515));
    assert.ok(Math.abs(groove.mixAt(groove.leadAt(ms + 57)) - (ms + 57)) < 1e-6);
  }
  assert.deepEqual(parts, pins);
  assert.equal(fit([parts[0]!]).groove?.leadAt(9000), 14000);
});

test("preflight rejects an off-beat vocal, a missing pulse and truncated bass", () => {
  const bad = structuredClone(parts);
  bad[0]!.offsetMs += 122;
  assert.match(fit(bad).problem!, /vocals/);
  assert.match(fit(parts, b.filter((_, i) => i !== 61)).problem!, /drums/);
  assert.match(fit(parts.map(r => r.role === "bass" ? {...r,durationMs:17500} : r)).problem!, /bass/);
  assert.ok(fit([]).problem);
  assert.ok(fit(parts, b.map((v,i) => i === 62 ? NaN : v)).problem);
});

test("a pinned pickup before the first beat keeps its exact source position", () => {
  const grid = mix.map(ms => ms + 225);
  const guest = mix.map(ms => ms / .9 + 250);
  const drums = { ...parts[1]!, startMs: 0, offsetMs: 1800 };
  const result = planLeadGroove(grid, guest, 0, .9, [drums], .8, 1.2);
  assert.ok(result.groove);
  assert.equal(result.groove.leadAt(0), 2000);
  assert.equal(result.groove.mixAt(2000), 0);
  assert.ok(planLeadGroove(grid.slice(1), guest, 0, .9, [drums], .8, 1.2).problem);
});

test("all stems must last through the vocal, even when the first sixteen beats fit", () => {
  const shortened = parts.map(p => p.role === "bass" ? { ...p, durationMs: 24600 } : p);
  assert.match(fit(shortened).problem!, /bass/);
  assert.equal(fit().groove?.phraseEndMs, 16200);
});

test("playable range crosses the entry phrase and ends at the first exhausted take", () => {
  const limited = parts.map(r => r.role === "vocals" ? { ...r, durationMs: 29200 } : r);
  const { groove } = fit(limited);
  assert.ok(groove);
  assert.equal(groove.phraseEndMs, 16200);
  assert.equal(groove.endMs, mix[50]);
  assert.match(groove.limit, /vocals/);
  assert.equal(groove.mixAt(groove.leadAt(groove.endMs)), groove.endMs);
  const broken = b.slice();
  broken[86]! += 200;
  const halted = fit(parts, broken).groove;
  assert.equal(halted?.endMs, mix[45]);
  assert.match(halted!.limit, /drums/);
});

test("reopening and restoring the clock anchor keeps the same take on the same B timeline", () => {
  const original = fit().groove!;
  const pin = JSON.parse(JSON.stringify(original.pin));
  for (const routes of [parts, parts.filter(r => r.role !== "drums"), [], parts.slice().reverse()]) {
    const next = planLeadGroove(mix, b, 7200, .9, routes, .8, 1.2, undefined, pin).groove;
    assert.ok(next);
    for (let at = 7200; at < original.endMs; at += 321) {
      assert.equal(next.leadAt(at), original.leadAt(at));
      assert.equal(next.rateAt(at), original.rateAt(at));
    }
  }
  assert.equal(fit([parts[0]!]).groove!.leadAt(7200), 12000);
  assert.equal(original.leadAt(7200), 28000);
});

test("measured rhythm gaps end the blend before an active section loses a part", () => {
  const grid = Array.from({ length: 81 }, (_, i) => i * 500);
  const measured = (id: string, levels: (number | null)[]) => ({
    beatGridMs: grid,
    sections: [{
      startBeatIndex: 0, endBeatIndex: 80, sourceChecksumSha256: id,
      passageFingerprint: {
        startBeatIndex: 0, endBeatIndex: 80, sourceChecksumSha256: id,
        stemActivity: { status: "measured", value: [{
          stemAssetId: id, stemType: "bass", bassBeatRmsDb: levels,
        }] },
      },
    }] as unknown as SourceSection[],
  });
  const route = { role: "bass", offsetMs: 4000, stretch: 1, startMs: 0, durationMs: 40000 };
  const original = measured("a", Array(80).fill(-24));
  const donor = measured("b", Array(80).fill(-22).fill(-90, 48, 52));
  const gapMs = firstRhythmGap(grid, route, 0, original, "a", donor, "b");
  assert.equal(gapMs, 20000);
  const differentTransport={...donor,beatGridMs:grid.map(ms=>ms+1000),sectionOrdinalClock:{beatsMs:grid,confidence:.9}};
  assert.equal(firstRhythmGap(grid,route,0,original,"a",differentTransport,"b"),20000);
  assert.equal(firstRhythmGap(grid,route,0,original,"a",{...differentTransport,sectionOrdinalClock:null},"b"),undefined);
  const check = (cue: number) => planLeadGroove(grid, grid, cue, 1, [{ ...route, gapMs }], .8, 1.2);
  assert.equal(check(0).groove?.endMs, 20000);
  assert.match(check(15000).problem!, /bass.*20.00/);
  assert.equal(firstRhythmGap(grid, route, 0, original, "a", donor, "wrong-id"), undefined);
  const shared = measured("a", Array(80).fill(-24).fill(-80, 40, 44));
  assert.equal(firstRhythmGap(grid, route, 0, shared, "a", donor, "b"), undefined);
  const incomplete = measured("b", Array(80).fill(-22).fill(-90, 48, 52).fill(null, 49, 50));
  assert.equal(firstRhythmGap(grid, route, 0, original, "a", incomplete, "b"), undefined);
});

test("the lead clock survives a transition round trip and rejects invalid values", () => {
  const leadClock = { trackId: "track-b", start: 7.2, ...fit().groove!.pin };
  const config = { ...defaultTransitionConfig(), leadClock };
  assert.deepEqual(normalizeTransitionConfig(JSON.parse(JSON.stringify(config))), config);
  for (const field of [{ trackId: "" }, { start: -1 }, { stretch: 0 }, { offsetMs: NaN }]) {
    assert.deepEqual(normalizeTransitionConfig({ ...config, leadClock: { ...leadClock, ...field } }),
      defaultTransitionConfig());
  }
});

test("Studio span is constant only on the actual selected measured clock", () => {
  const variable = fit().groove!;
  assert.equal(constantLeadSpan(variable, 7200, mix), null);
  const uniformGrid = mix.map(ms => ms / .9);
  const stable = fit(parts, uniformGrid).groove!;
  assert.deepEqual(constantLeadSpan(stable, 7200, mix), {startMs:7200,endMs:stable.endMs,rate:.9});
  assert.equal(constantLeadSpan(stable, stable.endMs, mix), null);
  const laterChange = { ...stable, rateAt: (ms: number) => ms >= 9000 ? .91 : .9 };
  assert.equal(constantLeadSpan(laterChange, 7200, mix), null);
  const malformed = { ...stable, rateAt: (ms: number) => ms >= 9000 ? NaN : .9 };
  assert.equal(constantLeadSpan(malformed, 7200, mix), null);
});

test("nominal browser rate snapping cannot disguise non-affine accepted geometry",()=>{
 const jitter=fit(parts,mix.map((ms,i)=>ms/.9+i*.4)).groove;
 assert.ok(jitter);
 assert.equal(jitter.rateAt(7200),.9);assert.equal(jitter.rateAt(7650),.9);
 assert.ok(Math.abs(jitter.leadAt(jitter.endMs)-jitter.leadAt(7200)-(jitter.endMs-7200)/.9)>8);
 assert.equal(constantLeadSpan(jitter,7200,mix),null);
});
