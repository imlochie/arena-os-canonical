/**
 * Diagnostic A/B (report-only): legacy two-pass vocal transform vs a single-pass candidate.
 *
 *   legacy:      timeStretch(stereo, ratio) then pitchShift(·, semitones)
 *   singlePass:  timeStretch(stereo, ratio·2^(semitones/12)) then sinc resample to exactly round(N·ratio) frames
 *
 * Both are scored with the source-referenced comparator on generated, non-musical voices. The engine is not
 * changed. Candidate labels are assigned by a seeded coin flip and revealed only after scoring.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-transform-ab.ts [--out <dir>] [--quick]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pitchShift, resampleBuffer, timeStretch } from "../lib/arena/src/lib/waveyard/elastic";
import { compareVocalFidelity, legacyLinearKnots, type Finding } from "./waveyard-vocal-fidelity-compare";
import { FS, renderFixture, type FixtureSpec } from "./waveyard-vocal-fidelity-fixtures";

export type Candidate = "legacy" | "singlePass";

// ---- transforms --------------------------------------------------------------------------------------------------

export function toStereo(mono: Float32Array, delayFrames = 96, rightGain = 0.9): Float32Array {
  const out = new Float32Array(mono.length * 2);
  for (let i = 0; i < mono.length; i++) {
    out[2 * i] = mono[i]!;
    out[2 * i + 1] = i >= delayFrames ? rightGain * mono[i - delayFrames]! : 0;
  }
  return out;
}

export function legacyTwoPass(stereo: Float32Array, ratio: number, semitones: number): Float32Array {
  const stretched = timeStretch(stereo, ratio, FS);
  return semitones === 0 ? stretched : pitchShift(stretched, semitones, FS);
}

export function singlePass(stereo: Float32Array, ratio: number, semitones: number): Float32Array {
  const frames = stereo.length / 2;
  const outFrames = Math.round(frames * ratio);
  const stretched = timeStretch(stereo, ratio * Math.pow(2, semitones / 12), FS);
  const slen = stretched.length / 2;
  if (semitones === 0 || slen === 0) return stretched;
  // Sinc resample from slen to outFrames exactly. The pitch factor is slen/outFrames ≈ 2^(semitones/12).
  return resampleBuffer(stretched, slen, outFrames);
}

export function runCandidate(c: Candidate, stereo: Float32Array, ratio: number, semitones: number): Float32Array {
  return c === "legacy" ? legacyTwoPass(stereo, ratio, semitones) : singlePass(stereo, ratio, semitones);
}

// ---- envelope events (attack / release displacement) -------------------------------------------------------------

/**
 * Attacks and releases from a 5 ms RMS envelope. An attack is a rise of at least 15 dB from the minimum over the
 * previous 40 ms to the maximum over the following 150 ms (a real move out of quiet, not beating ripple inside a
 * sustained note). A release is the mirror image. Refractory 80 ms. Levels below -55 dBFS are ignored.
 */
export function envelopeEvents(x: Float32Array, sr: number): { onsets: number[]; releases: number[] } {
  const hop = Math.round(0.005 * sr);
  const n = Math.floor(x.length / hop);
  const db = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = 0; j < hop; j++) e += x[i * hop + j]! * x[i * hop + j]!;
    db[i] = 10 * Math.log10(e / hop + 1e-12);
  }
  const onsets: number[] = [];
  const releases: number[] = [];
  const back = 8;
  const fwd = 30;
  let lastOn = -1e9;
  let lastOff = -1e9;
  for (let i = back; i < n - fwd; i++) {
    let mnB = Infinity;
    let mxB = -Infinity;
    for (let j = i - back; j < i; j++) {
      mnB = Math.min(mnB, db[j]!);
      mxB = Math.max(mxB, db[j]!);
    }
    let mnA = Infinity;
    let mxA = -Infinity;
    for (let j = i; j < i + fwd; j++) {
      mnA = Math.min(mnA, db[j]!);
      mxA = Math.max(mxA, db[j]!);
    }
    const t = (i * hop) / sr;
    if (mxA - mnB >= 15 && mxA > -55 && db[i]! - mnB >= 6 && t - lastOn > 0.08) {
      onsets.push(t);
      lastOn = t;
    }
    if (mxB - mnA >= 15 && mxB > -55 && mxB - db[i]! >= 6 && t - lastOff > 0.08) {
      releases.push(t);
      lastOff = t;
    }
  }
  return { onsets, releases };
}

/** Displacement of each planned source event (mapped by ratio) to the nearest output event of the same kind. */
export function displacements(planned: number[], actual: number[], windowS = 0.2): { dispMs: number[]; misses: number } {
  const dispMs: number[] = [];
  let misses = 0;
  for (const p of planned) {
    let best = Infinity;
    for (const a of actual) if (Math.abs(a - p) < Math.abs(best)) best = a - p;
    if (Math.abs(best) <= windowS) dispMs.push(best * 1000);
    else misses++;
  }
  return { dispMs, misses };
}

// ---- spectral corroboration (independent of YIN) ----------------------------------------------------------------

/** Goertzel magnitude of frequency f over x[t0..t1) with a Hann window. */
function goertzel(x: Float32Array, sr: number, t0: number, t1: number, f: number): number {
  const a = Math.max(0, Math.round(t0 * sr));
  const b = Math.min(x.length, Math.round(t1 * sr));
  const N = b - a;
  const w = 2 * Math.PI * f / sr;
  let s1 = 0;
  let s2 = 0;
  const c = 2 * Math.cos(w);
  for (let i = 0; i < N; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const s0 = x[a + i]! * hann + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2));
}

/** Harmonic-sum f0 on a window, with a subharmonic guard (lowest candidate within 10% of the max). */
export function spectralF0(x: Float32Array, sr: number, t0: number, t1: number): number {
  const cands: { f: number; h: number }[] = [];
  for (let f = 80; f <= 800; f *= 1.004) {
    let h = 0;
    for (let k = 1; k <= 6; k++) h += goertzel(x, sr, t0, t1, k * f) / k;
    cands.push({ f, h });
  }
  const max = Math.max(...cands.map((c) => c.h));
  return cands.find((c) => c.h >= 0.9 * max)!.f;
}

export type OctaveVerdict = "spectrum_confirms_octave" | "spectrum_agrees_with_source" | "inconclusive";

export function octaveVerdict(outFrame: { x: Float32Array; t: number }, srcFrame: { x: Float32Array; t: number }, semitones: number, winS = 0.15): { verdict: OctaveVerdict; dOct: number } {
  const fo = spectralF0(outFrame.x, FS, outFrame.t - winS / 2, outFrame.t + winS / 2);
  const fs = spectralF0(srcFrame.x, FS, srcFrame.t - winS / 2, srcFrame.t + winS / 2);
  const d = Math.log2(fo / fs) - semitones / 12;
  const dOct = Math.round(d);
  if (Math.abs(d) < 0.08) return { verdict: "spectrum_agrees_with_source", dOct: 0 };
  if (Math.abs(d - dOct) < 0.08 && Math.abs(dOct) === 1) return { verdict: "spectrum_confirms_octave", dOct };
  return { verdict: "inconclusive", dOct: 0 };
}

// ---- defect controls (applied to the output after transform) --------------------------------------------------

export function injectStep(o: Float32Array, t0: number, t1: number, cents: number, sr = FS) {
  const copy = Float32Array.from(o);
  const a = Math.round(t0 * sr);
  const b = Math.round(t1 * sr);
  const k = Math.pow(2, cents / 1200);
  for (let i = a; i < b; i++) o[i] = copy[a + Math.round((i - a) * k)] ?? 0;
}
export function injectOctave(o: Float32Array, t0: number, t1: number, sr = FS) {
  injectStep(o, t0, t1, 1200, sr);
}
export function dropSpan(o: Float32Array, t0: number, t1: number, sr = FS) {
  for (let i = Math.round(t0 * sr); i < Math.round(t1 * sr) && i < o.length; i++) o[i] = 0;
}

// ---- scoring ----------------------------------------------------------------------------------------------------

export type CaseResult = {
  id: string;
  signal: string;
  ratio: number;
  semitones: number;
  candidate: Candidate;
  durationS: number;
  plannedFrames: number;
  outFrames: number;
  frameError: number;
  runtimeMs: number;
  compareMs: number;
  pitch: { pairs: number; medianAbsCents: number; p95AbsCents: number; meanSignedCents: number };
  coverage: number;
  abstain: number;
  findings: Record<string, number>;
  pitchSteps: { candidates: number; corroborated: number; ambiguousOctave: number; ambiguousLowConfidence: number; transient: number };
  attackDispMs: { median: number; p95: number; misses: number; n: number };
  releaseDispMs: { median: number; p95: number; misses: number; n: number };
  restDeltaDb: number | null;
  restLeakFindings: number;
  /** Spectral verdicts for each ambiguous_octave_step event (first 8 per case). */
  octaveSpectral: Record<OctaveVerdict, number>;
};

const pct = (xs: number[], p: number) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
};
const medAbs = (xs: number[]) => pct(xs.map(Math.abs), 0.5);

export function scoreCase(args: {
  id: string;
  signal: string;
  candidate: Candidate;
  source: Float32Array;
  outLeft: Float32Array;
  ratio: number;
  semitones: number;
  runtimeMs: number;
  plannedFrames: number;
}): CaseResult {
  const { source, outLeft, ratio, semitones } = args;
  const t0 = Date.now();
  const rep = compareVocalFidelity({ source, output: outLeft, sampleRate: FS, knots: legacyLinearKnots(source.length, outLeft.length, ratio), semitones });
  const compareMs = Date.now() - t0;
  const findings: Record<string, number> = {};
  for (const f of rep.findings as Finding[]) findings[f.kind] = (findings[f.kind] ?? 0) + 1;
  const octs = (rep.findings as Finding[]).filter((f): f is Extract<Finding, { kind: "ambiguous_octave_step" }> => f.kind === "ambiguous_octave_step").slice(0, 8);
  const octaveSpectral: Record<OctaveVerdict, number> = { spectrum_confirms_octave: 0, spectrum_agrees_with_source: 0, inconclusive: 0 };
  for (const f of octs) {
    const v = octaveVerdict({ x: outLeft, t: f.timeS }, { x: source, t: f.timeS / ratio }, semitones).verdict;
    octaveSpectral[v]++;
  }
  const srcEv = envelopeEvents(source, FS);
  const outEv = envelopeEvents(outLeft, FS);
  const att = displacements(srcEv.onsets.map((t) => t * ratio), outEv.onsets);
  const rel = displacements(srcEv.releases.map((t) => t * ratio), outEv.releases);
  return {
    id: args.id,
    signal: args.signal,
    ratio,
    semitones,
    candidate: args.candidate,
    durationS: round(source.length / FS, 2),
    plannedFrames: args.plannedFrames,
    outFrames: outLeft.length,
    frameError: outLeft.length - args.plannedFrames,
    runtimeMs: args.runtimeMs,
    compareMs,
    pitch: { pairs: rep.pitch.pairs, medianAbsCents: rep.pitch.medianAbsCents, p95AbsCents: rep.pitch.p95AbsCents, meanSignedCents: rep.pitch.meanSignedCents },
    coverage: rep.coverage.highConfidenceCoverage,
    abstain: rep.abstainFraction,
    findings,
    pitchSteps: { ...rep.pitchSteps, candidates: rep.pitchSteps.candidates },
    attackDispMs: { median: round(medAbs(att.dispMs), 1), p95: round(pct(att.dispMs.map(Math.abs), 0.95), 1), misses: att.misses, n: srcEv.onsets.length },
    releaseDispMs: { median: round(medAbs(rel.dispMs), 1), p95: round(pct(rel.dispMs.map(Math.abs), 0.95), 1), misses: rel.misses, n: srcEv.releases.length },
    restDeltaDb: rep.restEnergyDeltaDb,
    restLeakFindings: findings["rest_energy_leak"] ?? 0,
    octaveSpectral,
  };
}

function round(v: number, d: number) {
  return Math.round(v * 10 ** d) / 10 ** d;
}

// ---- matrix ----------------------------------------------------------------------------------------------------

export const SIGNALS: { name: string; spec: Omit<FixtureSpec, "ratio" | "injections"> }[] = [
  { name: "s5001-20s-swell", spec: { seed: 5001, durationS: 20, missingFundamental: true, jitterMs: 12, leapRepeats: true, breathLeakDb: -30, swellDb: 4 } },
  { name: "s5002-25s-plain", spec: { seed: 5002, durationS: 25, missingFundamental: false, jitterMs: 8, leapRepeats: false, breathLeakDb: null } },
  { name: "s5003-30s-swell", spec: { seed: 5003, durationS: 30, missingFundamental: true, jitterMs: 20, leapRepeats: true, breathLeakDb: -24, swellDb: 6 } },
  { name: "s5004-40s-plain", spec: { seed: 5004, durationS: 40, missingFundamental: true, jitterMs: 12, leapRepeats: true, breathLeakDb: -30, swellDb: 3 } },
];

export const COMBOS: { ratio: number; semitones: number }[] = [
  { ratio: 0.8, semitones: 5 },
  { ratio: 0.8, semitones: -3 },
  { ratio: 0.9, semitones: 0 },
  { ratio: 1.077, semitones: 3 },
  { ratio: 1.2, semitones: -5 },
  { ratio: 1.33, semitones: 3 },
];

// ---- summary (tolerances declared BEFORE any held-out run; not tuned afterwards) --------------------------------

export const TOLERANCES = {
  pitchMedianCents: 0.5,
  pitchP95Cents: 3,
  coverage: 0.01,
  attackMedianMs: 5,
  releaseMedianMs: 5,
  restDeltaDb: 1,
  pitchSteps: 1,
  modulationFindings: 1,
} as const;

type Metric = { name: string; get: (c: CaseResult) => number | null; tol: number; higherIsBetter: boolean };
export const METRICS: Metric[] = [
  { name: "pitch median |err| (c)", get: (c) => c.pitch.medianAbsCents, tol: TOLERANCES.pitchMedianCents, higherIsBetter: false },
  { name: "pitch p95 |err| (c)", get: (c) => c.pitch.p95AbsCents, tol: TOLERANCES.pitchP95Cents, higherIsBetter: false },
  { name: "coverage", get: (c) => c.coverage, tol: TOLERANCES.coverage, higherIsBetter: true },
  { name: "attack |disp| median (ms)", get: (c) => (Number.isFinite(c.attackDispMs.median) ? c.attackDispMs.median : null), tol: TOLERANCES.attackMedianMs, higherIsBetter: false },
  { name: "release |disp| median (ms)", get: (c) => (Number.isFinite(c.releaseDispMs.median) ? c.releaseDispMs.median : null), tol: TOLERANCES.releaseMedianMs, higherIsBetter: false },
  { name: "|rest energy delta| (dB)", get: (c) => (c.restDeltaDb === null ? null : Math.abs(c.restDeltaDb)), tol: TOLERANCES.restDeltaDb, higherIsBetter: false },
  { name: "corroborated pitch steps", get: (c) => c.pitchSteps.corroborated, tol: TOLERANCES.pitchSteps, higherIsBetter: false },
  { name: "modulation findings", get: (c) => (c.findings["unexplained_modulation"] ?? 0) + (c.findings["modulation_mismatch"] ?? 0), tol: TOLERANCES.modulationFindings, higherIsBetter: false },
  { name: "|frame error| (samples)", get: (c) => Math.abs(c.frameError), tol: 0.5, higherIsBetter: false },
];

export function summarise(cases: CaseResult[], reveal: Record<string, Candidate>) {
  const trans = cases.filter((c) => !c.id.includes("|DEFECTS|") && !c.id.includes("|r1|st0"));
  const ids = [...new Set(trans.map((c) => c.id))];
  const rows: Record<string, { wins: number; regressions: number; ties: number; singleMedian: number | null; legacyMedian: number | null }> = {};
  for (const m of METRICS) {
    let wins = 0;
    let regressions = 0;
    let ties = 0;
    const sv: number[] = [];
    const lv: number[] = [];
    for (const id of ids) {
      const leg = trans.find((c) => c.id === id && c.candidate === "legacy");
      const sin = trans.find((c) => c.id === id && c.candidate === "singlePass");
      if (!leg || !sin) continue;
      const a = m.get(leg);
      const b = m.get(sin);
      if (a === null || b === null) continue;
      sv.push(b);
      lv.push(a);
      const d = m.higherIsBetter ? b - a : a - b; // positive = single-pass better
      if (d >= m.tol) wins++;
      else if (d <= -m.tol) regressions++;
      else ties++;
    }
    rows[m.name] = { wins, regressions, ties, singleMedian: sv.length ? round(pct(sv, 0.5), 3) : null, legacyMedian: lv.length ? round(pct(lv, 0.5), 3) : null };
  }
  const defectRows = cases.filter((c) => c.id.includes("|DEFECTS|"));
  const detect = (cand: Candidate) => {
    const out: Record<string, { found: number; total: number }> = {};
    for (const k of ["step", "octave", "drop", "clean"]) {
      const rs = defectRows.filter((c) => c.candidate === cand && c.id.endsWith(`|${k}`));
      const hit = (c: CaseResult) => {
        if (k === "step") return (c.pitchSteps.corroborated + c.pitchSteps.ambiguousLowConfidence) > 0 ? 1 : 0;
        if (k === "octave") return c.pitchSteps.ambiguousOctave > 0 ? 1 : 0;
        if (k === "drop") return (c.findings["missed_voiced_span"] ?? 0) > 0 ? 1 : 0;
        return (c.findings["unexplained_pitch_step"] ?? 0) + (c.findings["ambiguous_octave_step"] ?? 0) + (c.findings["missed_voiced_span"] ?? 0) > 0 ? 1 : 0;
      };
      out[k] = { found: rs.reduce((a, c) => a + hit(c), 0), total: rs.length };
    }
    return out;
  };
  const spectral = (cand: Candidate) => {
    const t: Record<string, number> = { spectrum_confirms_octave: 0, spectrum_agrees_with_source: 0, inconclusive: 0 };
    for (const c of cases.filter((x) => x.candidate === cand)) for (const k of Object.keys(t)) t[k]! += c.octaveSpectral[k as OctaveVerdict];
    return t;
  };
  const runtime = (cand: Candidate) => {
    const xs = trans.filter((c) => c.candidate === cand).map((c) => c.runtimeMs);
    return { medianMs: pct(xs, 0.5), totalMs: xs.reduce((a, b) => a + b, 0) };
  };
  return {
    tolerances: TOLERANCES,
    pairedCases: ids.length,
    metrics: rows,
    defectDetection: { legacy: detect("legacy"), singlePass: detect("singlePass") },
    octaveSpectral: { legacy: spectral("legacy"), singlePass: spectral("singlePass") },
    runtime: { legacy: runtime("legacy"), singlePass: runtime("singlePass") },
    frameErrors: { legacyMax: Math.max(...cases.filter((c) => c.candidate === "legacy").map((c) => Math.abs(c.frameError))), singlePassMax: Math.max(...cases.filter((c) => c.candidate === "singlePass").map((c) => Math.abs(c.frameError))) },
    reveal,
  };
}

export function main(argv: string[]) {
  const outIdx = argv.indexOf("--out");
  const outDir = outIdx >= 0 ? argv[outIdx + 1]! : "/tmp/guard/ab";
  const quick = argv.includes("--quick");
  mkdirSync(outDir, { recursive: true });
  const cases: CaseResult[] = [];
  const reveal: Record<string, Candidate> = {};
  const signals = quick ? SIGNALS.slice(0, 1) : SIGNALS;
  const combos = quick ? COMBOS.slice(0, 2) : COMBOS;
  let coin = 7;
  const flip = () => ((coin = (coin * 1103515245 + 12345) & 0x7fffffff), coin & 1);

  for (const sig of signals) {
    const fx = renderFixture({ ...sig.spec, ratio: 1, injections: [] } as FixtureSpec);
    const source = fx.source;
    const stereo = toStereo(source);
    for (const combo of [{ ratio: 1, semitones: 0 }, ...combos]) {
      const id = `${sig.name}|r${combo.ratio}|st${combo.semitones}`;
      const planned = Math.round(source.length * combo.ratio);
      // Blind labels: which engine is "A" is decided by a coin flip before scoring.
      const order: Candidate[] = flip() ? ["legacy", "singlePass"] : ["singlePass", "legacy"];
      for (const cand of order) {
        const t0 = Date.now();
        const out = runCandidate(cand, stereo, combo.ratio, combo.semitones);
        const runtimeMs = Date.now() - t0;
        const L = new Float32Array(out.length / 2);
        for (let i = 0; i < L.length; i++) L[i] = out[2 * i]!;
        cases.push(scoreCase({ id, signal: sig.name, candidate: cand, source, outLeft: L, ratio: combo.ratio, semitones: combo.semitones, runtimeMs, plannedFrames: planned }));
      }
      reveal[id] = order[0] === "legacy" ? "legacy" : "singlePass";
      console.error("done", id);
    }
    // Defect controls on the first non-identity combo of this signal (post-transform, both candidates).
    const combo = combos[0]!;
    const id = `${sig.name}|DEFECTS|r${combo.ratio}|st${combo.semitones}`;
    for (const cand of ["legacy", "singlePass"] as Candidate[]) {
      const out = runCandidate(cand, stereo, combo.ratio, combo.semitones);
      const L = new Float32Array(out.length / 2);
      for (let i = 0; i < L.length; i++) L[i] = out[2 * i]!;
      const dur = L.length / FS;
      const step = Float32Array.from(L); injectStep(step, dur * 0.4, dur * 0.4 + 1.2, 60);
      const oct = Float32Array.from(L); injectOctave(oct, dur * 0.7, dur * 0.7 + 1.2);
      const drop = Float32Array.from(L); dropSpan(drop, dur * 0.2, dur * 0.2 + 0.3);
      const ctrl = { step: step, octave: oct, drop: drop, clean: L };
      for (const [k, v] of Object.entries(ctrl)) {
        cases.push(scoreCase({ id: `${id}|${k}`, signal: sig.name, candidate: cand, source, outLeft: v, ratio: combo.ratio, semitones: combo.semitones, runtimeMs: 0, plannedFrames: Math.round(source.length * combo.ratio) }));
      }
    }
  }

  const result = { generatedAt: new Date().toISOString(), fs: FS, cases, reveal, summary: summarise(cases, reveal) };
  writeFileSync(join(outDir, "results.json"), JSON.stringify(result, null, 2));
  console.log(`wrote ${cases.length} case rows to ${join(outDir, "results.json")}`);
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
