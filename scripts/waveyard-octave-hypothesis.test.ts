import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decideWindow, decidePlateau, decideGuarded, decideGuardedPlateau, evaluatePlateauReal, FROZEN_MARGIN, ABS_MIN,
  HYPOTHESES, rawWindowAt, WIN_S, type RawWindow, type HypScore,
} from "./waveyard-octave-hypothesis";
import { controlsFor, render } from "./waveyard-octave-guard";

// Fast tests: logic on synthetic windows, plus a few static analytic controls (no WSOLA renders).

function win(scores: [number, number | null][]): RawWindow {
  const hs: HypScore[] = HYPOTHESES.map((s) => {
    const hit = scores.find(([k]) => k === s);
    return { s, score: hit ? hit[1] : null, gain: 0, penalty: 0, active: 10 } as HypScore;
  });
  const valid = hs.filter((x) => x.score !== null).sort((a, b) => b.score! - a.score!);
  return { scores: hs, lagMs: 0, silent: false, top: valid[0] ?? null, second: valid[1] ?? null };
}
const GOOD_SUPPORT = { validCount: 3, srcConc: 0.9, outConc: 0.9, mutual: 8, activeSrc: 8, outBand: 8, outExpl: 1 };
const withSupport = (w: RawWindow, patch: Partial<NonNullable<RawWindow["support"]>> = {}): RawWindow => ({ ...w, support: { ...GOOD_SUPPORT, ...patch } });

describe("legacy decision (v3, preserved unchanged)", () => {
  it("still accepts a sole valid hypothesis with infinite margin (the reported case)", () => {
    const v = decideWindow(win([[12, -2]]));
    assert.equal(v.label, "octave");
    assert.equal(v.margin, Infinity);
  });
  it("tie abstains; clear winner labels", () => {
    assert.equal(decideWindow(win([[0, 0.5], [12, 0.5]])).reason, "tie");
    assert.equal(decideWindow(win([[0, 0.1], [12, 1.0], [-12, 0.2]])).s, 12);
    assert.equal(decidePlateau([win([[0, 0.1], [12, 1.0]]), win([[0, 0.1], [12, 1.0]]), win([[0, 0.5], [12, 0.5]])]).label, "octave");
  });
});

describe("v4 guard", () => {
  it("frozen constants are declared and sane", () => {
    assert.ok(FROZEN_MARGIN > 0);
    assert.ok(ABS_MIN > 0 && ABS_MIN < 0.2);
  });
  it("insufficient absolute support abstains even when it is the best of its window", () => {
    const w = withSupport(win([[24, -0.2], [12, -0.6], [0, -0.9]]));
    assert.equal(decideGuarded(w).reason, "insufficient_absolute");
  });
  it("a sole valid hypothesis (+12 score -2) abstains with reason sole_hypothesis", () => {
    const w = withSupport(win([[12, -2]]));
    assert.equal(decideGuarded(w).reason, "sole_hypothesis");
    assert.equal(decideGuarded(w).label, "abstain");
  });
  it("ties abstain; a clear, supported winner is labelled with its sign", () => {
    assert.equal(decideGuarded(withSupport(win([[0, 0.5], [12, 0.5]]))).reason, "tie");
    const v = decideGuarded(withSupport(win([[-12, 0.9], [0, 0.1]])));
    assert.equal(v.label, "octave");
    assert.equal(v.s, -12);
  });
  it("noise-like source or output (no tonal concentration) abstains", () => {
    assert.equal(decideGuarded(withSupport(win([[0, 0.9], [12, 0.1]]), { srcConc: 0.04 })).reason, "no_source_tone");
    assert.equal(decideGuarded(withSupport(win([[0, 0.9], [12, 0.1]]), { outConc: 0.05 })).reason, "no_output_tone");
  });
  it("too few reciprocal one-to-one matches, or output peaks not shared, abstain", () => {
    assert.equal(decideGuarded(withSupport(win([[0, 0.9], [12, 0.1]]), { mutual: 1, activeSrc: 8 })).reason, "insufficient_mutual");
    assert.equal(decideGuarded(withSupport(win([[0, 0.9], [12, 0.1]]), { outExpl: 0.1 })).reason, "unshared_output");
  });
  it("a plateau needs two agreeing accepted windows", () => {
    const oct = withSupport(win([[0, 0.1], [12, 1.0]]));
    const abst = withSupport(win([[0, 0.9], [12, 0.1]]), { srcConc: 0.01 });
    assert.equal(decideGuardedPlateau([oct, oct, abst]).label, "octave");
    assert.equal(decideGuardedPlateau([oct, abst, abst]).label, "abstain");
  });
});

describe("v4 guard on static analytic controls (no transform renders)", () => {
  const ctl = (name: string, seed?: number) => {
    const c = controlsFor("dev").find((x) => x.name === name && (seed === undefined || x.seed === seed))!;
    const { source, output } = render(c);
    return [0, 1, 2].map((k) => { const t = 0.4 + k * WIN_S; return rawWindowAt(source, output, t, t + WIN_S / 2, 0, 48000); });
  };
  it("unrelated multitone output gets no octave label (legacy v3 labelled it +24)", () => {
    assert.notEqual(decideGuardedPlateau(ctl("unrelated_multitone_output")).label, "octave");
  });
  it("identical broadband noise and independent noise get no label", () => {
    assert.equal(decideGuardedPlateau(ctl("identical_broadband_noise")).label, "abstain");
    assert.equal(decideGuardedPlateau(ctl("broadband_noise_output")).label, "abstain");
  });
  it("exact harmonic is expected and deliberate +12 st is octave +12", () => {
    assert.equal(decideGuardedPlateau(ctl("exact_harmonic")).label, "expected");
    const d = decideGuardedPlateau(ctl("deliberate_+12_harmonic"));
    assert.equal(d.label, "octave");
    assert.equal(d.s, 12);
  });
});

describe("v4 real-input entry point", () => {
  const sr = 44100;
  const harmonic = render(controlsFor("dev").find((x) => x.name === "exact_harmonic")!, sr);
  it("requires an explicit sample rate and a timing map", () => {
    assert.throws(() => evaluatePlateauReal({ source: harmonic.source, output: harmonic.output, sampleRate: 0, timeMap: [{ outS: 0, srcS: 0 }, { outS: 2, srcS: 2 }], plateauStartsOutS: [0.4] }));
    assert.throws(() => evaluatePlateauReal({ source: harmonic.source, output: harmonic.output, sampleRate: sr, timeMap: [{ outS: 0, srcS: 0 }], plateauStartsOutS: [0.4] }));
  });
  it("evaluates at the declared sample rate (44.1 kHz) and abstains where the timing map does not cover the window", () => {
    const map = [{ outS: 0, srcS: 0 }, { outS: 2, srcS: 2 }];
    const ok = evaluatePlateauReal({ source: harmonic.source, output: harmonic.output, sampleRate: sr, timeMap: map, plateauStartsOutS: [0.4] });
    assert.equal(ok[0]!.label, "expected");
    const short = evaluatePlateauReal({ source: harmonic.source, output: harmonic.output, sampleRate: sr, timeMap: [{ outS: 0, srcS: 0 }, { outS: 1, srcS: 1 }], plateauStartsOutS: [0.4] });
    assert.equal(short[0]!.label, "abstain");
    assert.equal(short[0]!.reason, "map_uncovered");
  });
});
