import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as candidate from "./elastic";
import { GUARD_FS, fallbackCases, guardTrain, hitRetention, interleave, type Api } from "./elastic.guard-fixtures";

/**
 * Release guard for the attack-alignment change. Attack alignment applies only to
 * output/input ratios in [0.8, 1.4], and pitchShift keeps the baseline path.
 * Golden hashes are the exact float32 output of the baseline module at 55b7bbef
 * on the generated fixtures, so "fallback" means bit-identical to baseline.
 */

// Baseline output hashes at 55b7bbef22410efdfd5b9f59a9f317cc1aef14ae (generated).
const GOLDEN: Record<string, { length: number; sha256: string }> = {
  "pitchShift +5st": { length: 288000, sha256: "cfcd1055ba7727f24c1755509231c7ec100cc904f5c5084d8eee9a98e90ff37b" },
  "pitchShift -7st": { length: 288000, sha256: "dbea92ba07636cb1f1271d5eb15f6a68e3498e76396bbd14c1812603ee7d34ec" },
  "pitchShift +2st": { length: 288000, sha256: "04582551a04ce360221e12e4ee0a0b445083c2845f68a3bf6aa80eb6055627e6" },
  "timeStretchPlanar r=0.7 quality (compression outside scope)": { length: 100800, sha256: "c21322a8cef82ff1f7898c071dfb7b63010421346ec3627f3a2ec44b08bdda47" },
  "timeStretch r=0.67 fast (compression outside scope)": { length: 192960, sha256: "b036a242108d987475b907f4936d8a3e3d4a3ead860722162d7ac3632a360630" },
  "timeStretchPlanar r=1.5 quality (expansion outside scope)": { length: 216000, sha256: "d57c9f10c64ef27587ffb71f65f3ce338c5fada52da26b7c1b7ea28d2bfa918f" },
  "timeStretchPlanar r=1.25 bass (bass path unchanged)": { length: 180000, sha256: "df728813b55c540b57c8869e27592f2acd162ceef35ddab61534728b8d4ca872" }
};

// Baseline per-hit peak retention on the same fixtures (mean, min), measured at 55b7bbef.
const BASE: Record<string, [number, number]> = {
  "mixed r=0.8 q": [0.746, 0.513],
  "mixed r=0.93 f": [0.886, 0.676],
  "mixed r=1.08 f": [0.824, 0.71],
  "mixed r=1.25 q": [0.937, 0.858],
  "mixed r=1.4 q": [0.893, 0.718],
  "sine-only r=1.25 q": [0.944, 0.885],
  "noise-only r=1.08 f": [0.78, 0.653],
  "mono-phase r=0.93 f": [0.886, 0.676],
  "no-rests r=1.25 q": [0.939, 0.871],
  "equal-spacing r=1.25 q": [0.984, 0.671],
};

const api = candidate as unknown as Api;

describe("elastic attack-alignment scope guard", () => {
  it("keeps exact output length for in-scope and out-of-scope ratios", () => {
    const input = guardTrain(1);
    const frames = input.left.length;
    for (const r of [0.7, 0.8, 0.93, 1.08, 1.25, 1.4, 1.5]) {
      const [l, rr] = api.timeStretchPlanar(input.left, input.right, r, GUARD_FS, undefined, "quality");
      assert.equal(l.length, Math.round(frames * r), `planar length at r=${r}`);
      assert.equal(rr.length, l.length, `channel length at r=${r}`);
      const inter = api.timeStretch(interleave(input), r, GUARD_FS, undefined, "fast");
      assert.equal(inter.length, 2 * Math.round(frames * r), `interleaved length at r=${r}`);
    }
  });

  it("keeps pitchShift and out-of-scope ratios bit-identical to baseline", async () => {
    const got = await fallbackCases(api);
    assert.deepEqual(Object.keys(got).sort(), Object.keys(GOLDEN).sort());
    for (const [name, want] of Object.entries(GOLDEN)) {
      assert.equal(got[name]!.length, want.length, `length: ${name}`);
      assert.equal(got[name]!.sha256, want.sha256, `bytes: ${name}`);
    }
  });

  it("keeps the attack benefit on in-scope mixed trains (no regression vs baseline)", () => {
    const cases: [string, number, "quality" | "fast", Parameters<typeof guardTrain>[1]][] = [
      ["mixed r=0.8 q", 0.8, "quality", {}],
      ["mixed r=0.93 f", 0.93, "fast", {}],
      ["mixed r=1.08 f", 1.08, "fast", {}],
      ["mixed r=1.25 q", 1.25, "quality", {}],
      ["mixed r=1.4 q", 1.4, "quality", {}],
    ];
    for (const [name, r, mode, v] of cases) {
      const input = guardTrain(1, v);
      const [l] = api.timeStretchPlanar(input.left, input.right, r, GUARD_FS, undefined, mode);
      const m = hitRetention(l, guardTrain(r, v).left, r);
      const [bMean, bMin] = BASE[name]!;
      assert.ok(m.mean >= 0.94, `${name} mean ${m.mean.toFixed(3)}`);
      assert.ok(m.mean >= bMean, `${name} mean ${m.mean.toFixed(3)} vs base ${bMean}`);
      assert.ok(m.min >= bMin, `${name} min ${m.min.toFixed(3)} vs base ${bMin}`);
    }
  });

  it("keeps held-out varied in-scope inputs no worse than baseline", () => {
    const cases: [string, number, "quality" | "fast", Parameters<typeof guardTrain>[1]][] = [
      ["sine-only r=1.25 q", 1.25, "quality", { wNoise: 0 }],
      ["noise-only r=1.08 f", 1.08, "fast", { wSine: 0 }],
      ["mono-phase r=0.93 f", 0.93, "fast", { stereo: false }],
      ["no-rests r=1.25 q", 1.25, "quality", { rests: false }],
      ["equal-spacing r=1.25 q", 1.25, "quality", { onsetsS: [0.1, 0.35, 0.6, 0.85, 1.1, 1.35, 1.6, 1.85, 2.1, 2.35, 2.6] }],
    ];
    for (const [name, r, mode, v] of cases) {
      const input = guardTrain(1, v);
      const [l] = api.timeStretchPlanar(input.left, input.right, r, GUARD_FS, undefined, mode);
      const m = hitRetention(l, guardTrain(r, v).left, r);
      const [bMean, bMin] = BASE[name]!;
      assert.ok(m.mean >= bMean - 0.001, `${name} mean ${m.mean.toFixed(3)} vs base ${bMean}`);
      assert.ok(m.min >= bMin, `${name} min ${m.min.toFixed(3)} vs base ${bMin}`);
    }
  });
});
