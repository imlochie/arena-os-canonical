/**
 * Independent octave-hypothesis test (report-only diagnostic).
 *
 * Question: at a sustained plateau, is the output an octave (or two) away from the declared pitch, or is the
 * apparent octave a subharmonic/estimator ambiguity? No fundamental is estimated and no lowest-F0 guard is used.
 *
 * Method, per disjoint 0.3 s window on a plateau away from edges:
 *   1. Whitened log harmonic-line spectra (Hann, 16384-point FFT, ±41 Hz local-mean whitening) of the source
 *      window (shifted by a bounded lag search ±15 ms) and of the output window.
 *   2. Source lines are the peaks of the source spectrum. Each explicit hypothesis h (semitone offset s relative to
 *      the declared map: 0, ±0.5, ±1, ±2, ±12, ±24) predicts output lines at source_line × 2^((st+s)/12).
 *   3. Score both GAIN (predicted line matched by an output peak, weighted by its whitened height) and PENALTY
 *      (predicted line with no output peak; output peaks no hypothesis explains). Only lines inside the shared
 *      active band (150–3800 Hz) count; fewer than MIN_ACTIVE active lines means no score.
 *   4. The best hypothesis is accepted only if it beats the runner-up by FROZEN_MARGIN. Otherwise the window
 *      abstains (tie or indistinguishable symmetry). A plateau is accepted when its accepted windows agree.
 *
 * Calibration (development fixtures) sets FROZEN_MARGIN. Held-out fixtures are scored once with it frozen.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-octave-hypothesis.ts --dev   [--out <dir>]
 *   node node_modules/tsx/dist/cli.mjs waveyard-octave-hypothesis.ts --heldout [--out <dir>]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FS, renderFixture, type FixtureSpec, type Injection } from "./waveyard-vocal-fidelity-fixtures";
import { legacyTwoPass, singlePass, toStereo, type Candidate } from "./waveyard-transform-ab";

// ---- frozen parameters -----------------------------------------------------------------------------------------

export const HYPOTHESES = [0, 0.5, -0.5, 1, -1, 2, -2, 12, -12, 24, -24] as const;
export const WIN_S = 0.3;
export const FFT_N = 16384;
export const LAG_MS = [-15, -10, -5, 0, 5, 10, 15];
export const MATCH_DB = 6; // whitened line height needed to count as a line
/** Line match tolerance as a fraction of frequency. Dev calibration: 0.025 (≈43 c) let the ±0.5 st hypothesis match
 *  nearly every line of a clean voice (ties). 0.012 (≈20 c) separates it. Chosen on dev only, before held-out. */
export const MATCH_REL = 0.012;
export const MISS_PEN = 1; // penalty per predicted line with no output peak
export const UNEXPLAINED_PEN = 0.5; // penalty per output peak no hypothesis explains
export const GAIN_CAP_DB = 20;
export const BAND_HZ: [number, number] = [150, 7000]; // widened from 3800 on dev only (+24 st needs lines above 3.8 kHz)
export const MIN_ACTIVE = 4;
/** Frozen after development calibration (see calibrate()). Do not edit after a held-out run. */
/** FROZEN before any held-out run. Chosen on dev only (dev3 grid) by the calibrate() rule below: smallest margin > 0
 *  with zero legitimate-octave false labels and the most correct labels summed over all dev conditions. */
export const FROZEN_MARGIN = 0.05;

// ---- FFT and spectra ----------------------------------------------------------------------------------------------

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      for (let j = 0; j < half; j++) {
        const wr = Math.cos(ang * j);
        const wi = Math.sin(ang * j);
        const a = i + j;
        const b = a + half;
        const vr = re[b]! * wr - im[b]! * wi;
        const vi = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - vr;
        im[b] = im[a]! - vi;
        re[a] = re[a]! + vr;
        im[a] = im[a]! + vi;
      }
    }
  }
}

export type Spectrum = { W: Float64Array; L: Float64Array; peaks: { f: number; w: number }[] };

/** Whitened log-magnitude spectrum and line peaks of x[startS, startS + WIN_S). Null if out of range or silent. */
export function lineSpectrum(x: Float32Array, startS: number, sr = FS): Spectrum | null {
  const n = Math.round(WIN_S * sr);
  const a = Math.round(startS * sr);
  if (a < 0 || a + n > x.length) return null;
  const re = new Float64Array(FFT_N);
  const im = new Float64Array(FFT_N);
  for (let i = 0; i < n; i++) re[i] = x[a + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const half = FFT_N / 2;
  const L = new Float64Array(half);
  let maxL = -Infinity;
  for (let k = 0; k < half; k++) {
    L[k] = 20 * Math.log10(Math.hypot(re[k]!, im[k]!) + 1e-12);
    maxL = Math.max(maxL, L[k]!);
  }
  if (maxL < 0) return null; // silence (no energy above unit amplitude floor)
  const binHz = sr / FFT_N;
  const WH = Math.round(41 / binHz);
  const pre = new Float64Array(half + 1);
  for (let k = 0; k < half; k++) pre[k + 1] = pre[k]! + L[k]!;
  const W = new Float64Array(half);
  for (let k = 0; k < half; k++) {
    const lo = Math.max(0, k - WH);
    const hi = Math.min(half - 1, k + WH);
    W[k] = L[k]! - (pre[hi + 1]! - pre[lo]!) / (hi - lo + 1);
  }
  const peaks: { f: number; w: number }[] = [];
  const kLo = Math.ceil(80 / binHz);
  const kHi = Math.min(half - 2, Math.floor(BAND_HZ[1] / binHz));
  for (let k = Math.max(1, kLo); k <= kHi; k++) {
    if (W[k]! >= MATCH_DB && W[k]! >= W[k - 1]! && W[k]! > W[k + 1]! && L[k]! > maxL - 60) peaks.push({ f: k * binHz, w: W[k]! });
  }
  return { W, L, peaks };
}

// ---- hypothesis scoring ---------------------------------------------------------------------------------------------

export type HypScore = { s: number; score: number | null; gain: number; penalty: number; active: number };

/** Gain and penalty for hypothesis shift `shiftRatio` (relative to the declared map), source lines vs output spectrum. */
export function scoreHypothesis(src: Spectrum, out: Spectrum, shiftRatio: number, binHz: number): { score: number | null; gain: number; penalty: number; active: number } {
  let gain = 0;
  let penalty = 0;
  let active = 0;
  const predicted: number[] = [];
  const tolHz = (f: number) => Math.max(binHz, MATCH_REL * f);
  for (const g of src.peaks) {
    const p = g.f * shiftRatio;
    if (p < BAND_HZ[0] || p > BAND_HZ[1]) continue;
    active++;
    predicted.push(p);
    const t = Math.ceil(tolHz(p) / binHz);
    const k0 = Math.round(p / binHz);
    let m = -Infinity;
    for (let k = Math.max(0, k0 - t); k <= Math.min(out.W.length - 1, k0 + t); k++) m = Math.max(m, out.W[k]!);
    if (m >= MATCH_DB) gain += Math.min(m, GAIN_CAP_DB) / GAIN_CAP_DB;
    else penalty += MISS_PEN;
  }
  for (const q of out.peaks) {
    if (q.f < BAND_HZ[0] || q.f > BAND_HZ[1]) continue;
    const explained = predicted.some((p) => Math.abs(p - q.f) <= tolHz(q.f));
    if (!explained) penalty += UNEXPLAINED_PEN;
  }
  if (active < MIN_ACTIVE) return { score: null, gain, penalty, active };
  return { score: (gain - penalty) / active, gain, penalty, active };
}

export type RawWindow = { scores: HypScore[]; lagMs: number; silent: boolean; top: HypScore | null; second: HypScore | null };

/** Raw window evaluation: per-hypothesis best score over the bounded lag search. No decision is made here. */
export function rawWindow(src: Float32Array, out: Float32Array, outStartS: number, ratio: number, st: number): RawWindow {
  const binHz = FS / FFT_N;
  const o = lineSpectrum(out, outStartS);
  if (!o) return { scores: [], lagMs: 0, silent: true, top: null, second: null };
  const srcCenter = (outStartS + WIN_S / 2) / ratio;
  const best = new Map<number, { score: number | null; gain: number; penalty: number; active: number; lag: number }>();
  for (const s of HYPOTHESES) best.set(s, { score: null, gain: 0, penalty: 0, active: 0, lag: 0 });
  for (const lag of LAG_MS) {
    const sp = lineSpectrum(src, srcCenter - WIN_S / 2 + lag / 1000);
    if (!sp) continue;
    for (const s of HYPOTHESES) {
      const shift = Math.pow(2, (st + s) / 12);
      const r = scoreHypothesis(sp, o, shift, binHz);
      const cur = best.get(s)!;
      if (r.score !== null && (cur.score === null || r.score > cur.score)) best.set(s, { ...r, lag });
    }
  }
  const scores: HypScore[] = HYPOTHESES.map((s) => ({ s, ...best.get(s)! }) as HypScore);
  const valid = scores.filter((x) => x.score !== null).sort((a, b) => b.score! - a.score!);
  return { scores, lagMs: valid[0]?.lag ?? 0, silent: false, top: valid[0] ?? null, second: valid[1] ?? null };
}

export type WindowVerdict = {
  label: "expected" | "octave" | "other" | "abstain";
  s: number | null;
  margin: number;
  reason: "ok" | "silent" | "few_lines" | "tie";
};

/** Decision with an explicit margin (frozen value by default). */
export function decideWindow(raw: RawWindow, margin = FROZEN_MARGIN): WindowVerdict {
  if (raw.silent) return { label: "abstain", s: null, margin: 0, reason: "silent" };
  if (!raw.top) return { label: "abstain", s: null, margin: 0, reason: "few_lines" };
  const m = raw.second ? raw.top.score! - raw.second.score! : Infinity;
  if (m < margin) return { label: "abstain", s: null, margin: round(m, 3), reason: "tie" };
  const s = raw.top.s;
  const label = s === 0 ? "expected" : Math.abs(s) === 12 || Math.abs(s) === 24 ? "octave" : "other";
  return { label, s, margin: round(m, 3), reason: "ok" };
}

/** Plateau: three disjoint windows from outStartS; the accepted windows (≥ 2) must agree on the hypothesis. */
export function decidePlateau(raws: RawWindow[], margin = FROZEN_MARGIN) {
  const windows = raws.map((r) => decideWindow(r, margin));
  const acc = windows.filter((w) => w.label !== "abstain");
  let label: "expected" | "octave" | "other" | "abstain" = "abstain";
  let s: number | null = null;
  if (acc.length >= 2 && acc.every((w) => w.s === acc[0]!.s)) {
    label = acc[0]!.label;
    s = acc[0]!.s;
  }
  return { label, s, windows };
}

/** Raw plateau evaluation (three disjoint windows) for a given output plateau start. */
export function rawPlateau(src: Float32Array, out: Float32Array, outStartS: number, ratio: number, st: number): RawWindow[] {
  return [0, 1, 2].map((k) => rawWindow(src, out, outStartS + k * WIN_S, ratio, st));
}

export function evalPlateau(src: Float32Array, out: Float32Array, outStartS: number, ratio: number, st: number, margin = FROZEN_MARGIN) {
  return decidePlateau(rawPlateau(src, out, outStartS, ratio, st), margin);
}

// ---- cases and conditions -------------------------------------------------------------------------------------------

export type Case = { condition: string; signal: string; truth: "expected" | "octave" | "other"; truthS: number | null; ratio: number; st: number; source: Float32Array; output: Float32Array; plateaus: { outStartS: number; truthS: number | null; truth: "expected" | "octave" | "other" }[] };

const PLATEAU_LEAD_S = 0.2;

function plateausFrom(notes: { a: number; b: number; breath: boolean }[], ratio: number, maxN: number): { srcStart: number; outStartS: number }[] {
  const out: { srcStart: number; outStartS: number }[] = [];
  for (const n of notes) {
    if (n.breath || n.b - n.a < 1.6) continue;
    const srcStart = n.a + PLATEAU_LEAD_S;
    out.push({ srcStart, outStartS: srcStart * ratio });
    if (out.length >= maxN) break;
  }
  return out;
}

const OCT_CYCLE = [1200, -1200, 2400, -2400]; // cents (the cycle must be cents, not semitones)

export function buildSignalCases(set: "dev" | "heldout", sig: { name: string; spec: Omit<FixtureSpec, "ratio" | "injections"> }): Case[] {
  const cases: Case[] = [];
  const ratioA = 1.077;
  const longSpec = { ...sig.spec, longNotes: true };
  // A: legitimate WSOLA transforms, declared shift applies (truth: expected).
  const combos = set === "dev" ? [{ ratio: 1.077, st: 3 }, { ratio: 0.8, st: -5 }] : [{ ratio: 0.8, st: 5 }, { ratio: 0.8, st: -3 }, { ratio: 0.9, st: 0 }, { ratio: 1.077, st: 3 }, { ratio: 1.2, st: -5 }, { ratio: 1.33, st: 3 }];
  const base = renderFixture({ ...longSpec, ratio: 1, injections: [] } as FixtureSpec);
  for (const c of combos) {
    const stereo = toStereo(base.source);
    for (const cand of ["legacy", "singlePass"] as Candidate[]) {
      const out = cand === "legacy" ? legacyTwoPass(stereo, c.ratio, c.st) : singlePass(stereo, c.ratio, c.st);
      const L = new Float32Array(out.length / 2);
      for (let i = 0; i < L.length; i++) L[i] = out[2 * i]!;
      const pl = plateausFrom(base.notes, c.ratio, 3).map((p) => ({ outStartS: p.outStartS, truthS: 0 as number | null, truth: "expected" as const }));
      cases.push({ condition: `A_wsola_${cand}`, signal: sig.name, truth: "expected", truthS: 0, ratio: c.ratio, st: c.st, source: base.source, output: L, plateaus: pl });
    }
  }
  // B: analytic clean controls (ground truth independent of WSOLA). Variants differ in the listed conditions.
  const variants: { condition: string; spec: Partial<FixtureSpec>; dropout?: boolean }[] = [
    { condition: "B_analytic_clean", spec: {} },
    { condition: "B_missing_fundamental", spec: { missingFundamental: true } },
    { condition: "B_even_dominant", spec: { evenBoostDb: 12, missingFundamental: true } },
    { condition: "B_jitter_25ms", spec: { jitterMs: 25 } },
    { condition: "B_dropout_60ms", spec: {}, dropout: true },
  ];
  for (const v of variants) {
    const ratio = 1.077;
    const fx = renderFixture({ ...longSpec, ratio, injections: [], ...v.spec } as FixtureSpec);
    const out = Float32Array.from(fx.output);
    const pl = plateausFrom(fx.notes, ratio, 3);
    if (v.dropout) for (const p of pl) for (let i = Math.round((p.outStartS + 0.45) * FS); i < Math.round((p.outStartS + 0.51) * FS); i++) out[i] = 0;
    cases.push({ condition: v.condition, signal: sig.name, truth: "expected", truthS: 0, ratio, st: 0, source: fx.source, output: out, plateaus: pl.map((p) => ({ outStartS: p.outStartS, truthS: 0, truth: "expected" as const })) });
  }
  // C: analytic injected plateaus at +12, -12, +24, -24 st (and +60 c as a non-octave control).
  for (const [condition, cycle] of [["C_octave_plateaus", OCT_CYCLE], ["C_step60c_plateaus", [60]]] as const) {
    const ratio = 1.077;
    const fx0 = renderFixture({ ...longSpec, ratio, injections: [], missingFundamental: true } as FixtureSpec);
    const pl = plateausFrom(fx0.notes, ratio, 4);
    const injections: Injection[] = [];
    const plateaus: Case["plateaus"] = [];
    pl.forEach((p, k) => {
      const cents = cycle[k % cycle.length]!;
      const startS = (p.srcStart - 0.1) * ratio;
      const endS = startS + 1.2 * ratio + 0.2;
      injections.push({ kind: "step", startS, endS, cents });
      const truth = cents === 60 ? ("other" as const) : ("octave" as const);
      plateaus.push({ outStartS: p.outStartS, truthS: cents === 60 ? null : cents / 100, truth });
    });
    const fx = renderFixture({ ...longSpec, ratio, injections, missingFundamental: true } as FixtureSpec);
    cases.push({ condition, signal: sig.name, truth: "octave", truthS: null, ratio, st: 0, source: fx.source, output: fx.output, plateaus });
  }
  return cases;
}

// ---- scoring --------------------------------------------------------------------------------------------------------

export type ConditionStats = { plateaus: number; correct: number; octaveFalsePositive: number; wrongDirection: number; wrongMagnitude: number; missedOctave: number; abstain: number; otherShift: number };

export type PlateauRaw = { condition: string; truth: "expected" | "octave" | "other"; truthS: number | null; raws: RawWindow[] };

/** Raw window scores for every plateau, computed once. Margins are then applied offline (see scoreRaw). */
export function collectRaw(cases: Case[]): PlateauRaw[] {
  const rows: PlateauRaw[] = [];
  for (const c of cases) {
    for (const p of c.plateaus) rows.push({ condition: c.condition, truth: p.truth, truthS: p.truthS, raws: rawPlateau(c.source, c.output, p.outStartS, c.ratio, c.st) });
  }
  return rows;
}

export function scoreRaw(rows: PlateauRaw[], margin = FROZEN_MARGIN): Record<string, ConditionStats> {
  const stats: Record<string, ConditionStats> = {};
  for (const r of rows) {
    const st = (stats[r.condition] ??= { plateaus: 0, correct: 0, octaveFalsePositive: 0, wrongDirection: 0, wrongMagnitude: 0, missedOctave: 0, abstain: 0, otherShift: 0 });
    const v = decidePlateau(r.raws, margin);
    st.plateaus++;
    if (v.label === "abstain") {
      st.abstain++;
      continue;
    }
    if (v.label === "other") st.otherShift++;
    if (r.truth === "expected") {
      if (v.label === "expected") st.correct++;
      else if (v.label === "octave") st.octaveFalsePositive++;
    } else if (r.truth === "octave") {
      if (v.label === "octave" && v.s === r.truthS) st.correct++;
      else if (v.label === "octave" && Math.sign(v.s!) !== Math.sign(r.truthS!)) st.wrongDirection++;
      else if (v.label === "octave") st.wrongMagnitude++;
      else if (v.label === "expected") st.missedOctave++;
    } else {
      // +60 c control: a non-octave step. Only octave labels are false positives.
      if (v.label === "octave") st.octaveFalsePositive++;
      else st.correct++;
    }
  }
  return stats;
}

export function scoreCases(cases: Case[], margin = FROZEN_MARGIN): Record<string, ConditionStats> {
  return scoreRaw(collectRaw(cases), margin);
}

function round(v: number, d: number) {
  return Math.round(v * 10 ** d) / 10 ** d;
}

// ---- runs -----------------------------------------------------------------------------------------------------------

export const DEV_SIGNALS: { name: string; spec: Omit<FixtureSpec, "ratio" | "injections"> }[] = [
  { name: "dev6001-30s", spec: { seed: 6001, durationS: 30, missingFundamental: false, jitterMs: 10, leapRepeats: true, breathLeakDb: -30 } },
  { name: "dev6002-25s", spec: { seed: 6002, durationS: 25, missingFundamental: true, jitterMs: 12, leapRepeats: false, breathLeakDb: null, swellDb: 4 } },
  { name: "dev6003-20s", spec: { seed: 6003, durationS: 20, missingFundamental: true, jitterMs: 8, leapRepeats: true, breathLeakDb: -24 } },
];
export const HELDOUT_SIGNALS: { name: string; spec: Omit<FixtureSpec, "ratio" | "injections"> }[] = [
  { name: "held7001-20s", spec: { seed: 7001, durationS: 20, missingFundamental: true, jitterMs: 12, leapRepeats: true, breathLeakDb: -30, swellDb: 4 } },
  { name: "held7002-30s", spec: { seed: 7002, durationS: 30, missingFundamental: false, jitterMs: 20, leapRepeats: true, breathLeakDb: -24 } },
  { name: "held7003-35s", spec: { seed: 7003, durationS: 35, missingFundamental: true, jitterMs: 10, leapRepeats: false, breathLeakDb: null, swellDb: 3 } },
  { name: "held7004-40s", spec: { seed: 7004, durationS: 40, missingFundamental: true, jitterMs: 12, leapRepeats: true, breathLeakDb: -30 } },
];

export function runSet(set: "dev" | "heldout") {
  const signals = set === "dev" ? DEV_SIGNALS : HELDOUT_SIGNALS;
  const all: Case[] = [];
  for (const sig of signals) all.push(...buildSignalCases(set, sig));
  const rows = collectRaw(all);
  const stats = scoreRaw(rows, FROZEN_MARGIN);
  const grid = MARGIN_GRID.map((m) => ({ margin: m, stats: scoreRaw(rows, m) }));
  return { stats, grid };
}

/** Development calibration rule (declared before running): the smallest margin in MARGIN_GRID with zero octave false
 *  positives on all legitimate and clean conditions; among those, the most correct injected-octave labels. */
export const MARGIN_GRID = [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5];
export function calibrate(grid: { margin: number; stats: Record<string, ConditionStats> }[]) {
  const summary = grid.map((g) => {
    const legitOctave = Object.entries(g.stats).filter(([k]) => !k.startsWith("C_")).reduce((a, [, v]) => a + v.octaveFalsePositive + v.wrongDirection, 0);
    const totalCorrect = Object.values(g.stats).reduce((a, v) => a + v.correct, 0);
    const totalPlateaus = Object.values(g.stats).reduce((a, v) => a + v.plateaus, 0);
    return { margin: g.margin, legitOctaveFalseLabels: legitOctave, totalCorrect, totalPlateaus, totalAbstain: Object.values(g.stats).reduce((a, v) => a + v.abstain, 0) };
  });
  // Rule: margin > 0 only (ties must abstain), zero legitimate-octave false labels, maximise total correct, then smaller margin.
  const eligible = summary.filter((x) => x.margin > 0 && x.legitOctaveFalseLabels === 0).sort((a, b) => b.totalCorrect - a.totalCorrect || a.margin - b.margin);
  return { rule: "margin>0; zero legitimate-octave false labels; maximise total correct; tie -> smaller margin", summary, chosenMargin: eligible[0]?.margin ?? null };
}

export function main(argv: string[]) {
  const outIdx = argv.indexOf("--out");
  const outDir = outIdx >= 0 ? argv[outIdx + 1]! : "/tmp/guard/octave";
  mkdirSync(outDir, { recursive: true });
  const set = argv.includes("--heldout") ? "heldout" : "dev";
  const { stats, grid } = runSet(set);
  const report = {
    set,
    frozenMargin: FROZEN_MARGIN,
    parameters: { HYPOTHESES, WIN_S, LAG_MS, MATCH_DB, MATCH_REL, MISS_PEN, UNEXPLAINED_PEN, BAND_HZ, MIN_ACTIVE, FFT_N },
    stats,
    marginGrid: set === "dev" ? grid : null,
    calibration: set === "dev" ? calibrate(grid) : null,
  };
  writeFileSync(join(outDir, `${set}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
