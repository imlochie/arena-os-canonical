/**
 * Vocal-warble diagnostic, v2 (calibrated estimator). Calibration gate: run with --calibrate-only.
 * Phase-continuation A/B: add --ab-continuation (report-only; the prototype is generated and deleted in-process).
 *
 * Pitch: YIN-style cumulative-mean-normalised difference (CMND) per 40 ms frame, parabolic refinement,
 * confidence = 1 − CMND minimum. Frames are accepted only if confident and continuous with the last
 * accepted frame (|Δ| ≤ 120 c). Octave errors are counted explicitly against the analytic target.
 *
 * Ground truth: target-clock copies are synthesised ANALYTICALLY on the output clock:
 *   cents_out(t) = 1200·log2(f0(t/r)/f0(0)) + depth·sin(2π·vibHz·t/r) [+ injected warble A·sin(2π·7Hz·t)]
 * Breath intervals (input time scaled by r) are unvoiced truth.
 *
 * Reports per signal: coverage, false-positive (unvoiced accepted), false-negative (voiced rejected),
 * octave errors, residual RMS (accepted frames), fitted intentional depth vs expected, and fitted warble
 * amplitude at 7 Hz vs injected amplitude.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-vocal-warble-diagnostic.ts --calibrate-only
 *   node node_modules/tsx/dist/cli.mjs waveyard-vocal-warble-diagnostic.ts --ab-continuation   (calibrate first)
 *   options: [--json] [--baseline-ref <sha>]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type Elastic = typeof import("../lib/arena/src/lib/waveyard/elastic");
type Mode = "quality" | "fast";
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const argv = process.argv.slice(2);
const json = argv.includes("--json");
const calibrateOnly = argv.includes("--calibrate-only");
const refIndex = argv.indexOf("--baseline-ref");
const baselineRef = refIndex >= 0 ? argv[refIndex + 1]! : "55b7bbef22410efdfd5b9f59a9f317cc1aef14ae";
const FS = 48000;
const TAU = 2 * Math.PI;

function loadBaseline(): Promise<Elastic> {
  const dir = mkdtempSync(join(tmpdir(), "warble-baseline-"));
  const file = join(dir, "elastic.ts");
  writeFileSync(file, execFileSync("git", ["show", `${baselineRef}:lib/arena/src/lib/waveyard/elastic.ts`], { cwd: repo, encoding: "utf8" }));
  return import(file).finally(() => rmSync(dir, { recursive: true, force: true })) as Promise<Elastic>;
}
const candidate = (await import("../lib/arena/src/lib/waveyard/elastic")) as Elastic;
const baseline = await loadBaseline();
// Report-only prototype for the phase-continuation A/B (--ab-continuation). Generated from elastic.ts in a
// temporary file, imported, then deleted. The engine file itself is never modified.
async function loadContinuationPrototype(): Promise<Elastic> {
  const src = readFileSync(join(repo, "lib/arena/src/lib/waveyard/elastic.ts"), "utf8");
  const old = `        const natural = prevIn + hop;
        const lo = Math.max(nominal - tol, 0);
        const hi = nominal + tol;
        let best = Math.max(nominal, 0);`;
  const neu = `        const natural = prevIn + hop;
        const continues = alignAttacks && r >= 0.95 && r <= 1.05 && searchMode !== "bass";
        const center = continues ? Math.min(Math.max(natural, nominal - tol / 2), nominal + tol / 2) : nominal;
        const lo = Math.max(center - tol, 0);
        const hi = center + tol;
        let best = Math.max(center, 0);`;
  if (src.split(old).length !== 2) throw new Error("continuation patch anchor not found");
  const file = join(repo, "lib/arena/src/lib/waveyard/.continuation-prototype.tmp.ts");
  writeFileSync(file, src.replace(old, neu));
  try {
    return (await import(file)) as Elastic;
  } finally {
    rmSync(file, { force: true });
  }
}
const abContinuation = argv.includes("--ab-continuation");
const prototype = abContinuation ? await loadContinuationPrototype() : null;

// ---- analytic voices -------------------------------------------------------------

type Voice = {
  seconds: number;
  f0: (t: number) => number; // target fundamental (Hz) at input time
  vibDepthCents: number;
  vibHz: number;
  formants: number[];
  breaths: [number, number][]; // unvoiced intervals, input time
  missingFundamental?: boolean;
  clipBreaths?: boolean;
};

/** Target-clock signal for stretch ratio r: input-time functions evaluated at t/r. Optional injected warble (cents). */
function synth(v: Voice, r: number, warbleCents = 0, warbleHz = 7): { x: Float32Array; centsIdeal: (t: number) => number; voiced: (t: number) => boolean } {
  const n = Math.round(v.seconds * r * FS);
  const x = new Float32Array(n);
  let seed = 777;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed / 0x7fffffff) * 2 - 1);
  const tin = (t: number) => t / r;
  const vibCents = (t: number) => v.vibDepthCents * Math.sin(TAU * v.vibHz * tin(t));
  const centsIdeal = (t: number) => 1200 * Math.log2(v.f0(tin(t)) / v.f0(0)) + vibCents(t);
  const voiced = (t: number) => !v.breaths.some(([a, b]) => tin(t) >= a && tin(t) < b);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    const cents = centsIdeal(t) + warbleCents * Math.sin(TAU * warbleHz * t);
    const f = v.f0(0) * Math.pow(2, cents / 1200) * (v.f0(tin(t)) / v.f0(0)) / Math.pow(2, 1200 * Math.log2(v.f0(tin(t)) / v.f0(0)) / 1200);
    phase += (TAU * f) / FS;
    if (!voiced(t)) {
      x[i] = (v.clipBreaths ? 0.6 : 0.03) * Math.max(-0.3, Math.min(0.3, 3 * rnd()));
      continue;
    }
    let s = 0;
    for (let k = 1; k <= 14; k++) {
      const hz = f * k;
      if (hz > 0.45 * FS) break;
      if (v.missingFundamental && k === 1) continue;
      let env = 1 / Math.pow(k, 1.2);
      for (const c of v.formants) env *= 1 + 3 * Math.exp(-Math.pow((hz - c) / 260, 2));
      s += env * Math.sin(k * phase);
    }
    x[i] = 0.12 * s;
  }
  return { x, centsIdeal, voiced };
}

const signals: { name: string; voice: Voice }[] = [
  { name: "steady ±30c@5.5Hz", voice: { seconds: 4, f0: () => 220, vibDepthCents: 30, vibHz: 5.5, formants: [700, 1200], breaths: [] } },
  { name: "missing fundamental ±30c@5.5Hz", voice: { seconds: 4, f0: () => 220, vibDepthCents: 30, vibHz: 5.5, formants: [700, 1200], breaths: [], missingFundamental: true } },
  { name: "rising 180→260 ±25c@5.2Hz formant-heavy +breath", voice: { seconds: 4, f0: (t) => 180 + (80 * t) / 4, vibDepthCents: 25, vibHz: 5.2, formants: [600, 1300, 2500], breaths: [[1.6, 1.9]], clipBreaths: true } },
  { name: "falling 300→200 ±40c@6.5Hz formant-heavy +2 breaths", voice: { seconds: 4, f0: (t) => 300 - (100 * t) / 4, vibDepthCents: 40, vibHz: 6.5, formants: [500, 1500, 2600], breaths: [[0.9, 1.1], [2.8, 3.0]], clipBreaths: true } },
];

// ---- YIN estimator --------------------------------------------------------------------

const WIN = Math.round(0.04 * FS);
const HOP = Math.round(0.02 * FS);
const TAU_MIN = Math.floor(FS / 600);
const TAU_MAX = Math.ceil(FS / 60);
const CMND_THRESHOLD = 0.15;

type Frame = { t: number; cents: number | null; conf: number };

/** Returns per-frame estimate (Hz) and confidence on a mono signal. Rejection is not applied here. */
function yin(x: Float32Array, refHz: number): Frame[] {
  const out: Frame[] = [];
  const d = new Float64Array(TAU_MAX + 1);
  const cmnd = new Float64Array(TAU_MAX + 1);
  for (let start = 0; start + WIN + TAU_MAX < x.length; start += HOP) {
    for (let tau = 1; tau <= TAU_MAX; tau++) {
      let acc = 0;
      for (let j = 0; j < WIN; j++) {
        const diff = x[start + j]! - x[start + j + tau]!;
        acc += diff * diff;
      }
      d[tau] = acc;
    }
    let running = 0;
    cmnd[0] = 1;
    for (let tau = 1; tau <= TAU_MAX; tau++) {
      running += d[tau]!;
      cmnd[tau] = running > 0 ? (d[tau]! * tau) / running : 1;
    }
    // Smallest lag below threshold at a local minimum; otherwise global minimum in range.
    let tauBest = -1;
    for (let tau = TAU_MIN; tau < TAU_MAX; tau++) {
      if (cmnd[tau]! < CMND_THRESHOLD) {
        while (tau + 1 < TAU_MAX && cmnd[tau + 1]! < cmnd[tau]!) tau++;
        tauBest = tau;
        break;
      }
    }
    let conf = 0;
    if (tauBest < 0) {
      let m = TAU_MIN;
      for (let tau = TAU_MIN; tau < TAU_MAX; tau++) if (cmnd[tau]! < cmnd[m]!) m = tau;
      tauBest = m;
      conf = 1 - cmnd[m]!;
    } else {
      conf = 1 - cmnd[tauBest]!;
    }
    // Parabolic refinement.
    const a = cmnd[tauBest - 1] ?? cmnd[tauBest]!;
    const b = cmnd[tauBest]!;
    const c = cmnd[tauBest + 1] ?? cmnd[tauBest]!;
    const den = a - 2 * b + c;
    const shift = Math.abs(den) > 1e-12 ? (0.5 * (a - c)) / den : 0;
    const tau = tauBest + Math.max(-0.5, Math.min(0.5, shift));
    const hz = FS / tau;
    const t = (start + WIN / 2) / FS;
    out.push({ t, cents: 1200 * Math.log2(hz / refHz), conf: Math.max(0, conf) });
  }
  return out;
}

/** Accept frames that are confident and continuous; a rejected frame is kept with cents = null. */
function gate(frames: Frame[]): Frame[] {
  let last: number | null = null;
  return frames.map((f) => {
    if (f.cents === null || f.conf < 1 - CMND_THRESHOLD) return { ...f, cents: null };
    if (last !== null && Math.abs(f.cents - last) > 120) return { ...f, cents: null };
    last = f.cents;
    return f;
  });
}

function solve3(m: number[][], v: number[]): number[] {
  const a = m.map((row, i) => [...row, v[i]!]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!)) p = r;
    [a[c], a[p]] = [a[p]!, a[c]!];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = a[r]![c]! / a[c]![c]!;
      for (let k = c; k < 4; k++) a[r]![k]! -= f * a[c]![k]!;
    }
  }
  return [a[0]![3]! / a[0]![0]!, a[1]![3]! / a[1]![1]!, a[2]![3]! / a[2]![2]!];
}

/** LSQ fit of y(t) = a·sin(ωt) + b·cos(ωt) + c. Returns amplitude and RMS residual. */
function fit(ts: number[], ys: number[], hz: number) {
  const w = TAU * hz;
  const rows = ts.map((t) => [Math.sin(w * t), Math.cos(w * t), 1]);
  const normal = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const rhs = [0, 0, 0];
  rows.forEach((row, i) => {
    for (let a = 0; a < 3; a++) {
      rhs[a]! += row[a]! * ys[i]!;
      for (let b = 0; b < 3; b++) normal[a]![b]! += row[a]! * row[b]!;
    }
  });
  const [a, b, c] = solve3(normal, rhs);
  let sq = 0;
  rows.forEach((row, i) => {
    const e = ys[i]! - (a! * row[0]! + b! * row[1]! + c! * row[2]!);
    sq += e * e;
  });
  return { amp: Math.hypot(a!, b!), residualRms: Math.sqrt(sq / ts.length) };
}

// ---- measurement -----------------------------------------------------------------------

type Stats = {
  frames: number;
  voicedTruth: number;
  unvoicedTruth: number;
  coverage: number; // accepted / voiced truth
  falsePositive: number; // unvoiced truth accepted / unvoiced truth
  falseNegative: number; // voiced truth rejected / voiced truth
  octaveErrors: number; // accepted frames within ±50 c of a ±1200 c error (reporting only)
  residualRmsCents: number; // accepted voiced frames, error vs analytic ideal, constant removed
  intentionalDepthCents: number;
  expectedDepthCents: number;
  warbleAmpCents: number; // fitted at 7 Hz on accepted frames
  warbleInjectedCents: number;
};

function measure(out: Float32Array, v: Voice, r: number, warbleCents: number, mode: string): Stats {
  const ideal = synth(v, r, 0);
  const glideCents = (t: number) => 1200 * Math.log2(v.f0(t / r) / v.f0(0));
  const frames = gate(yin(out, v.f0(0)));
  let voicedTruth = 0;
  let unvoicedTruth = 0;
  let accepted = 0;
  let fp = 0;
  let fn = 0;
  let octave = 0;
  const ts: number[] = [];
  const err: number[] = [];
  for (const f of frames) {
    const truthVoiced = ideal.voiced(f.t);
    if (truthVoiced) voicedTruth++;
    else unvoicedTruth++;
    if (f.cents !== null) {
      if (!truthVoiced) fp++;
      else {
        accepted++;
        const e = f.cents - ideal.centsIdeal(f.t);
        if (Math.abs(Math.abs(e) - 1200) < 50) octave++;
        ts.push(f.t);
        err.push(e);
      }
    } else if (truthVoiced) fn++;
  }
  // Intentional depth: measured cents minus the glide only (vibrato kept), fitted at its output rate.
  const withVib = ts.map((t, i) => err[i]! + ideal.centsIdeal(t) - glideCents(t));
  const mean = err.reduce((a, b) => a + b, 0) / Math.max(1, err.length);
  const centred = err.map((e) => e - mean);
  const resid = Math.sqrt(centred.reduce((a, b) => a + b * b, 0) / Math.max(1, centred.length));
  const depthFit = fit(ts, withVib, v.vibHz / r);
  const warbleFit = fit(ts, err, 7);
  return {
    frames: frames.length,
    voicedTruth,
    unvoicedTruth,
    coverage: round(accepted / Math.max(1, voicedTruth), 3),
    falsePositive: round(fp / Math.max(1, unvoicedTruth), 3),
    falseNegative: round(fn / Math.max(1, voicedTruth), 3),
    octaveErrors: octave,
    residualRmsCents: round(resid, 2),
    intentionalDepthCents: round(depthFit.amp / windowGain(v.vibHz / r), 2),
    expectedDepthCents: v.vibDepthCents,
    warbleAmpCents: round(warbleFit.amp / windowGain(7), 2),
    warbleInjectedCents: warbleCents,
  };
}
/** Amplitude response of the 40 ms analysis window at frequency f: sinc(f·W). Corrects fitted amplitudes analytically. */
function windowGain(hz: number): number {
  const x = Math.PI * hz * (WIN / FS);
  return Math.sin(x) / x;
}
function round(v: number, d: number) {
  return Math.round(v * 10 ** d) / 10 ** d;
}

// ---- runs ----------------------------------------------------------------------------------

const cal: Record<string, Stats> = {};
// Calibration on untouched r=1 target copies (no stretch): estimator must be exact here.
for (const sig of signals) {
  const target = synth(sig.voice, 1, 0);
  cal[`${sig.name} | r=1 untouched`] = measure(target.x, sig.voice, 1, 0, "none");
}
// Positive controls: injected warble on the target (no stretch), 5–30 c.
for (const A of [0, 5, 10, 20, 30]) {
  const sig = signals[0]!;
  const warbled = synth(sig.voice, 1, A);
  cal[`steady ±30c | injected warble ${A}c @7Hz`] = measure(warbled.x, sig.voice, 1, A, "none");
}

const results: Record<string, Record<string, Stats>> = {};
if (!calibrateOnly) {
  for (const sig of signals) {
    for (const r of [0.95, 1.02]) {
      for (const mode of ["quality", "fast"] as Mode[]) {
        const key = `${sig.name} | r=${r} [${mode}]`;
        results[key] = {};
        const variantList: [string, Elastic][] = [["baseline", baseline], ["candidate", candidate]];
        if (prototype) variantList.push(["continuation", prototype]);
        for (const [name, api] of variantList) {
          const input = synth(sig.voice, 1, 0);
          const [out] = api.timeStretchPlanar(input.x, input.x, r, FS, undefined, mode);
          results[key]![name] = measure(out, sig.voice, r, 0, mode);
        }
      }
    }
  }
}

if (json) {
  console.log(JSON.stringify({ baselineRef, calibration: cal, results }, null, 1));
} else {
  console.log(`warble diagnostic v2 (YIN, continuity-gated). baseline ${baselineRef.slice(0, 9)}\n`);
  console.log("CALIBRATION (estimator on untouched target copies)");
  const calPass = Object.entries(cal).filter(([k]) => k.includes("r=1")).every(([, s]) => s.falsePositive <= 0.01 && s.octaveErrors === 0 && s.falseNegative <= 0.02 && s.residualRmsCents <= 4 && Math.abs(s.intentionalDepthCents - s.expectedDepthCents) <= 3);
  console.log(`calibration pass: ${calPass}`);
  for (const [k, s] of Object.entries(cal)) {
    console.log(`  ${k}\n    cov ${s.coverage} FP ${s.falsePositive} FN ${s.falseNegative} oct ${s.octaveErrors} resid ${s.residualRmsCents} c  depth ${s.intentionalDepthCents}/${s.expectedDepthCents} c  warble7Hz ${s.warbleAmpCents}/${s.warbleInjectedCents} c`);
  }
  for (const [k, pair] of Object.entries(results)) {
    const b = pair.baseline!;
    const c = pair.candidate!;
    const p = pair.continuation;
    if (p) console.log(`${k}\n    cont: cov ${p.coverage} FP ${p.falsePositive} FN ${p.falseNegative} oct ${p.octaveErrors} resid ${p.residualRmsCents} depth ${p.intentionalDepthCents}/${p.expectedDepthCents}`);
    console.log(`${k}\n    base: cov ${b.coverage} FP ${b.falsePositive} FN ${b.falseNegative} oct ${b.octaveErrors} resid ${b.residualRmsCents} depth ${b.intentionalDepthCents}/${b.expectedDepthCents} warble ${b.warbleAmpCents}\n    cand: cov ${c.coverage} FP ${c.falsePositive} FN ${c.falseNegative} oct ${c.octaveErrors} resid ${c.residualRmsCents} depth ${c.intentionalDepthCents}/${c.expectedDepthCents} warble ${c.warbleAmpCents}`);
  }
}
