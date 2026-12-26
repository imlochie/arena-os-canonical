import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { decideWindow, decidePlateau, FROZEN_MARGIN, HYPOTHESES, type RawWindow, type HypScore } from "./waveyard-octave-hypothesis";

// Logic-only tests (no audio rendering, so they run fast). The calibration and held-out runs are separate CLI runs.

function win(scores: [number, number | null][]): RawWindow {
  const hs: HypScore[] = HYPOTHESES.map((s) => {
    const hit = scores.find(([k]) => k === s);
    return { s, score: hit ? hit[1] : null, gain: 0, penalty: 0, active: 10, lag: 0 } as HypScore;
  });
  const valid = hs.filter((x) => x.score !== null).sort((a, b) => b.score! - a.score!);
  return { scores: hs, lagMs: 0, silent: false, top: valid[0] ?? null, second: valid[1] ?? null };
}

describe("octave hypothesis decision rule", () => {
  it("frozen margin is positive, so exact ties abstain", () => {
    assert.ok(FROZEN_MARGIN > 0);
    const v = decideWindow(win([[0, 0.5], [12, 0.5]]));
    assert.equal(v.label, "abstain");
    assert.equal(v.reason, "tie");
  });

  it("a clear +12 st winner is labelled octave with its sign", () => {
    const v = decideWindow(win([[0, 0.1], [12, 1.0], [-12, 0.2]]));
    assert.equal(v.label, "octave");
    assert.equal(v.s, 12);
  });

  it("a clear expected winner is labelled expected", () => {
    const v = decideWindow(win([[0, 0.9], [12, 0.1]]));
    assert.equal(v.label, "expected");
  });

  it("a silent or line-poor window abstains rather than guessing", () => {
    assert.equal(decideWindow({ scores: [], lagMs: 0, silent: true, top: null, second: null }).reason, "silent");
    assert.equal(decideWindow({ scores: [], lagMs: 0, silent: false, top: null, second: null }).reason, "few_lines");
  });

  it("a plateau needs two accepted windows that agree; otherwise it abstains", () => {
    const oct = win([[0, 0.1], [12, 1.0]]);
    const tie = win([[0, 0.5], [12, 0.5]]);
    assert.equal(decidePlateau([oct, oct, tie]).label, "octave");
    assert.equal(decidePlateau([oct, tie, tie]).label, "abstain");
    const minus = win([[0, 0.1], [-12, 1.0]]);
    assert.equal(decidePlateau([oct, minus, oct]).label, "abstain"); // disagreeing windows abstain
  });
});

describe("octave hypothesis reference mapping", () => {
  it("440 Hz is MIDI 69 and 1200 c is one octave (hz = 440 * 2^(c/1200))", () => {
    const hz = (c: number) => 440 * Math.pow(2, c / 1200);
    assert.ok(Math.abs(hz(0) - 440) < 1e-9);
    assert.ok(Math.abs(hz(1200) - 880) < 1e-9);
    assert.ok(Math.abs(hz(100 * (60 - 69)) - 261.6256) < 1e-3); // MIDI 60 = middle C
  });
});
