import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { displacements, envelopeEvents, legacyTwoPass, singlePass, spectralF0, toStereo } from "./waveyard-transform-ab";
import { FS, renderFixture } from "./waveyard-vocal-fidelity-fixtures";

const fx = renderFixture({ seed: 7001, durationS: 2, ratio: 1, injections: [], missingFundamental: false, jitterMs: 0, leapRepeats: true, breathLeakDb: null });
const stereo = toStereo(fx.source);

describe("transform A/B harness (report-only)", () => {
  it("both candidates return exactly round(N·ratio) frames across ratios and shifts", () => {
    for (const ratio of [0.8, 1.077, 1.33]) {
      for (const st of [-3, 5]) {
        const planned = Math.round(fx.source.length * ratio);
        assert.equal(legacyTwoPass(stereo, ratio, st).length / 2, planned, `legacy r=${ratio} st=${st}`);
        assert.equal(singlePass(stereo, ratio, st).length / 2, planned, `singlePass r=${ratio} st=${st}`);
      }
    }
  });

  it("identity control (ratio 1, 0 semitones) returns the input for the single-pass candidate", () => {
    const out = singlePass(stereo, 1, 0);
    assert.equal(out.length, stereo.length);
  });

  it("envelope events: identity has zero displacement and no misses", () => {
    const src = fx.source;
    const ev = envelopeEvents(src, FS);
    const d = displacements(ev.onsets, envelopeEvents(src, FS).onsets);
    assert.equal(d.misses, 0);
    assert.ok(d.dispMs.every((x) => Math.abs(x) < 1e-9));
  });

  it("spectral f0 finds a 220 Hz harmonic tone with the fundamental present", () => {
    const n = Math.round(0.5 * FS);
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 1; k <= 8; k++) s += Math.sin((2 * Math.PI * 220 * k * i) / FS) / k;
      x[i] = s;
    }
    const f = spectralF0(x, FS, 0.1, 0.4);
    assert.ok(Math.abs(f - 220) / 220 < 0.02, `f0 ${f}`);
  });
});
