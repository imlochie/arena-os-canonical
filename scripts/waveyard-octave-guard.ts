/**
 * Octave guard v4: static analytic controls and the guard calibration/held-out runner (report-only).
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-octave-guard.ts --dev    [--out <dir>]
 *   node node_modules/tsx/dist/cli.mjs waveyard-octave-guard.ts --heldout [--out <dir>]
 *   node node_modules/tsx/dist/cli.mjs waveyard-octave-guard.ts --recall  [--out <dir>]   (re-score the injected C plateaus)
 *
 * Controls are generated directly (no WSOLA), so ground truth is exact. Each control has a 2 s source and output and one
 * plateau at 0.4 s (three disjoint 0.3 s windows). Truth is the declared semitone shift, or "none" when the output has no
 * relation to the source (unrelated families, noise). The legacy (v3) decision and the v4 guarded decision are both
 * written, so the old false diagnoses are reproduced beside the fixes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { FS } from "./waveyard-vocal-fidelity-fixtures";
import {
  HYPOTHESES, FROZEN_MARGIN, WIN_S, rawWindowAt, decidePlateau, decideGuardedPlateau, type RawWindow,
  buildOctaveCases, rawPlateau, decidePlateau as legacyPlateau, type Case,
} from "./waveyard-octave-hypothesis";

type Truth = number | "none";
type Family = { kind: "harm" | "tone" | "altfilt" | "multi" | "inharm"; f0: number };
type Control = { name: string; src: Family | { kind: "noise"; seed: number }; out: Family | { kind: "noise"; seed: number } | { kind: "same" }; noiseDb?: number; shift: number; truth: Truth; seed: number };

const SR = FS;
const DUR = 2.0;
const PLATEAU_S = 0.4;
const MULTI = [
  { f: 183, a: 0.4 }, { f: 307, a: 0.3 }, { f: 593, a: 0.2 }, { f: 1031, a: 0.3 }, { f: 1867, a: 0.1 }, { f: 2573, a: 0.25 },
];

function lcg(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

function comps(fam: Family, shift: number): { f: number; a: number }[] {
  const r = Math.pow(2, shift / 1200);
  if (fam.kind === "multi") return MULTI.map((m) => ({ f: m.f, a: m.a }));
  if (fam.kind === "tone") return [{ f: fam.f0 * r, a: 0.3 }];
  if (fam.kind === "inharm") return Array.from({ length: 8 }, (_, i) => ({ f: fam.f0 * 1.37 * (i + 1) * r, a: 0.3 / (i + 1) }));
  const n = fam.kind === "altfilt" ? 10 : 8;
  return Array.from({ length: n }, (_, i) => {
    const h = i + 1;
    const a = fam.kind === "altfilt" ? (h % 2 === 1 ? 1 : 0.3) / h : 1 / h;
    return { f: fam.f0 * h * r, a };
  });
}

/** RBJ band-pass biquad (1200 Hz, Q 1.2) for the "filtered alternating harmonics" family. */
function bandpass(x: Float64Array, f0: number, q: number, sr = SR): Float64Array {
  const w = (2 * Math.PI * f0) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const b0 = alpha, b1 = 0, b2 = -alpha;
  const a0 = 1 + alpha, a1 = -2 * Math.cos(w), a2 = 1 - alpha;
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i]! + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    y[i] = v;
    x2 = x1; x1 = x[i]!; y2 = y1; y1 = v;
  }
  return y;
}

export function synth(cs: { f: number; a: number }[], filtered: boolean, noise: { seed: number; db: number } | null, sr = SR): Float32Array {
  const n = Math.round(DUR * sr);
  const x = new Float64Array(n);
  for (const c of cs) {
    const w = (2 * Math.PI * c.f) / sr;
    for (let i = 0; i < n; i++) x[i]! += c.a * Math.sin(w * i);
  }
  const y = filtered ? bandpass(x, 1200, 1.2, sr) : x;
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(y[i]!));
  const g = peak > 0 ? 0.3 / peak : 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = y[i]! * g;
  if (noise) {
    const r = lcg(noise.seed);
    const amp = 0.3 * Math.pow(10, noise.db / 20);
    for (let i = 0; i < n; i++) out[i] = out[i]! + amp * (2 * r() - 1) * Math.sqrt(3);
  }
  return out;
}

function noiseSig(seed: number, sr = SR): Float32Array {
  return synth([], false, { seed, db: 0 }, sr);
}

export function render(c: Control, sr = SR): { source: Float32Array; output: Float32Array } {
  const famFilt = (f: Family | { kind: "noise"; seed: number } | { kind: "same" }) => (typeof f === "object" && "kind" in f && f.kind === "altfilt");
  let source: Float32Array;
  if (c.src.kind === "noise") source = noiseSig((c.src as { seed: number }).seed, sr);
  else source = synth(comps(c.src as Family, 0), famFilt(c.src), c.noiseDb !== undefined ? { seed: c.seed, db: c.noiseDb } : null, sr);
  let output: Float32Array;
  if (c.out.kind === "same") output = source;
  else if (c.out.kind === "noise") output = noiseSig((c.out as { seed: number }).seed, sr);
  else output = synth(comps(c.out as Family, c.shift), famFilt(c.out), c.noiseDb !== undefined ? { seed: c.seed + 1, db: c.noiseDb } : null, sr);
  return { source, output };
}

/** Named controls. dev and held-out use different f0 values and seeds, so they cannot share a control. */
export function controlsFor(set: "dev" | "heldout"): Control[] {
  const dev = set === "dev";
  const f0s = dev ? [137, 233] : [176, 311, 415];
  const seedBase = dev ? 8100 : 9200;
  const out: Control[] = [];
  f0s.forEach((f0, fi) => {
    const sd = seedBase + fi * 10;
    const H: Family = { kind: "harm", f0 };
    const T: Family = { kind: "tone", f0 };
    const A: Family = { kind: "altfilt", f0 };
    const I: Family = { kind: "inharm", f0 };
    out.push({ name: "exact_harmonic", src: H, out: H, shift: 0, truth: 0, seed: sd });
    out.push({ name: "exact_pure_tone", src: T, out: T, shift: 0, truth: 0, seed: sd });
    out.push({ name: "exact_filtered_alternating", src: A, out: A, shift: 0, truth: 0, seed: sd });
    out.push({ name: "noisy_rest_harmonic", src: H, out: H, noiseDb: -15, shift: 0, truth: 0, seed: sd });
    for (const s of [12, -12, 24, -24]) out.push({ name: `deliberate_${s > 0 ? "+" : ""}${s}_harmonic`, src: H, out: H, shift: s * 100, truth: s, seed: sd });
    out.push({ name: "deliberate_+12_pure_tone", src: T, out: T, shift: 1200, truth: 12, seed: sd });
    out.push({ name: "deliberate_-24_filtered_alternating", src: A, out: A, shift: -2400, truth: -24, seed: sd });
    out.push({ name: "unrelated_multitone_output", src: H, out: { kind: "multi", f0: 0 }, shift: 0, truth: "none", seed: sd });
    out.push({ name: "unrelated_inharmonic_family", src: H, out: I, shift: 0, truth: "none", seed: sd });
    out.push({ name: "broadband_noise_output", src: H, out: { kind: "noise", seed: sd + 5 }, shift: 0, truth: "none", seed: sd });
    out.push({ name: "identical_broadband_noise", src: { kind: "noise", seed: sd + 6 }, out: { kind: "same" }, shift: 0, truth: "none", seed: sd });
  });
  return out;
}

type Stat = { n: number; correct: number; abstain: number; falseLabel: number; octaveWrongSign: number; octaveWrongMagnitude: number; missed: number };

export function classify(truth: Truth, label: string, s: number | null): "correct" | "abstain" | "falseLabel" | "octaveWrongSign" | "octaveWrongMagnitude" | "missed" {
  if (label === "abstain") return "abstain";
  if (truth === "none") return "falseLabel";
  if (label === "octave" && s === truth) return "correct";
  if (label === "expected" && truth === 0) return "correct";
  if (label === "other" && s === truth) return "correct";
  if (label === "octave" && Math.sign(s!) !== Math.sign(truth as number)) return "octaveWrongSign";
  if (label === "octave") return "octaveWrongMagnitude";
  return "missed";
}

function bump(st: Stat, k: ReturnType<typeof classify>) {
  st.n++;
  if (k === "correct") st.correct++;
  else if (k === "abstain") st.abstain++;
  else if (k === "falseLabel") st.falseLabel++;
  else if (k === "octaveWrongSign") st.octaveWrongSign++;
  else if (k === "octaveWrongMagnitude") st.octaveWrongMagnitude++;
  else st.missed++;
}
const blank = (): Stat => ({ n: 0, correct: 0, abstain: 0, falseLabel: 0, octaveWrongSign: 0, octaveWrongMagnitude: 0, missed: 0 });

export function runControls(set: "dev" | "heldout") {
  const legacy: Record<string, Stat> = {};
  const guarded: Record<string, Stat> = {};
  const reasons: Record<string, Record<string, number>> = {};
  const rows: { name: string; seed: number; truth: Truth; legacy: string; guarded: string; s: number | null; gReasons: string[] }[] = [];
  for (const c of controlsFor(set)) {
    const { source, output } = render(c);
    const raws: RawWindow[] = [0, 1, 2].map((k) => {
      const t = PLATEAU_S + k * WIN_S;
      return rawWindowAt(source, output, t, t + WIN_S / 2, 0, SR);
    });
    const L = decidePlateau(raws);
    const G = decideGuardedPlateau(raws);
    const lk = classify(c.truth, L.label, L.s);
    const gk = classify(c.truth, G.label, G.s);
    const lst = (legacy[c.name] ??= blank());
    const gst = (guarded[c.name] ??= blank());
    bump(lst, lk);
    bump(gst, gk);
    const rr = (reasons[c.name] ??= {});
    for (const w of G.windows) rr[w.reason] = (rr[w.reason] ?? 0) + 1;
    rows.push({ name: c.name, seed: c.seed, truth: c.truth, legacy: `${L.label}${L.s === null ? "" : ":" + L.s}`, guarded: `${G.label}${G.s === null ? "" : ":" + G.s}`, s: G.s, gReasons: G.windows.map((w) => w.reason) });
  }
  return { legacy, guarded, reasons, rows };
}

/** Re-score the injected C plateaus (dev or held-out fixtures) under the guard. No A/B transform renders. */
export function runRecall(set: "dev" | "heldout") {
  const signals = set === "dev"
    ? [{ name: "dev6001-30s", spec: { seed: 6001, durationS: 30, missingFundamental: false, jitterMs: 10, leapRepeats: true, breathLeakDb: -30 } }, { name: "dev6002-25s", spec: { seed: 6002, durationS: 25, missingFundamental: true, jitterMs: 12, leapRepeats: false, breathLeakDb: null, swellDb: 4 } }, { name: "dev6003-20s", spec: { seed: 6003, durationS: 20, missingFundamental: true, jitterMs: 8, leapRepeats: true, breathLeakDb: -24 } }]
    : [{ name: "held7001-20s", spec: { seed: 7001, durationS: 20, missingFundamental: true, jitterMs: 12, leapRepeats: true, breathLeakDb: -30, swellDb: 4 } }, { name: "held7002-30s", spec: { seed: 7002, durationS: 30, missingFundamental: false, jitterMs: 20, leapRepeats: true, breathLeakDb: -24 } }, { name: "held7003-35s", spec: { seed: 7003, durationS: 35, missingFundamental: true, jitterMs: 10, leapRepeats: false, breathLeakDb: null, swellDb: 3 } }, { name: "held7004-40s", spec: { seed: 7004, durationS: 40, missingFundamental: true, jitterMs: 12, leapRepeats: true, breathLeakDb: -30 } }];
  const legacy = blank();
  const guarded = blank();
  const byCond: Record<string, { n: number; legacyCorrect: number; guardedCorrect: number; guardedAbstain: number }> = {};
  for (const sig of signals) {
    for (const c of buildOctaveCases(sig as never) as Case[]) {
      for (const p of c.plateaus) {
        const raws = rawPlateau(c.source, c.output, p.outStartS, c.ratio, c.st);
        const L = legacyPlateau(raws);
        const G = decideGuardedPlateau(raws);
        const truth: Truth = p.truth === "octave" ? (p.truthS as number) : p.truthS === 0 ? 0 : "none";
        const tk = p.truth === "other" ? null : classify(truth, L.label, L.s);
        const gk = p.truth === "other" ? null : classify(truth, G.label, G.s);
        bump(legacy, tk ?? "correct");
        bump(guarded, gk ?? "correct");
        const bc = (byCond[c.condition] ??= { n: 0, legacyCorrect: 0, guardedCorrect: 0, guardedAbstain: 0 });
        bc.n++;
        if (tk === "correct") bc.legacyCorrect++;
        if (gk === "correct") bc.guardedCorrect++;
        if (gk === "abstain") bc.guardedAbstain++;
      }
    }
  }
  return { legacy, guarded, byCond };
}

export function main(argv: string[]) {
  const outIdx = argv.indexOf("--out");
  const outDir = outIdx >= 0 ? argv[outIdx + 1]! : "/tmp/guard/octave-v4";
  mkdirSync(outDir, { recursive: true });
  const mode = argv.includes("--heldout") ? "heldout" : argv.includes("--recall") ? "recall" : "dev";
  const report: Record<string, unknown> = { mode, frozenMargin: FROZEN_MARGIN, hypotheses: HYPOTHESES };
  if (mode === "recall") {
    report.recallDev = runRecall("dev");
    report.recallHeldout = runRecall("heldout");
  } else {
    report.controls = runControls(mode);
  }
  writeFileSync(join(outDir, `${mode}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
