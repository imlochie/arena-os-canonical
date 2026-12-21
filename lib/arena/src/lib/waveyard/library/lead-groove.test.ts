import assert from "node:assert/strict";
import test from "node:test";
import { planLeadGroove, type GrooveRoute } from "./lead-groove";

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
