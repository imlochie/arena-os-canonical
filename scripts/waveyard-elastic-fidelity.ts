/**
 * Downstream DSP fidelity harness for the production WSOLA / pitch-shift path
 * (lib/arena/src/lib/waveyard/elastic.ts).
 *
 * Synthetic, non-musical calibration signals only: sustained harmonic stacks
 * (optionally with vibrato, drift and stereo phase), quiet-gated rests, and
 * attack trains (sine bursts, noise bursts, crescendo). Every signal has an
 * analytically known ideal output, so each number is measured against ground
 * truth, not against another renderer.
 *
 * The baseline is the module at a pinned git ref (default: the base checkpoint),
 * loaded in the same process, so before/after rows use identical inputs.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-elastic-fidelity.ts [--json] [--baseline-ref <sha>]
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

type Elastic = typeof import("../lib/arena/src/lib/waveyard/elastic");
type Mode = "quality" | "fast" | "bass";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const modulePath = "lib/arena/src/lib/waveyard/elastic.ts";
const argv = process.argv.slice(2);
const json = argv.includes("--json");
const refIndex = argv.indexOf("--baseline-ref");
const baselineRef = refIndex >= 0 ? argv[refIndex + 1]! : "55b7bbef22410efdfd5b9f59a9f317cc1aef14ae";

const FS = 48000;
const TAU = 2 * Math.PI;

// ---- load baseline (pinned ref) and candidate (working tree) ----------------

function loadBaseline(): Promise<Elastic> {
  const dir = mkdtempSync(join(tmpdir(), "elastic-baseline-"));
  const file = join(dir, "elastic.ts");
  writeFileSync(file, execFileSync("git", ["show", `${baselineRef}:${modulePath}`], { cwd: repo, encoding: "utf8" }));
  return import(file).finally(() => rmSync(dir, { recursive: true, force: true })) as Promise<Elastic>;
}
const candidate = (await import("../lib/arena/src/lib/waveyard/elastic")) as Elastic;
const baseline = await loadBaseline();
const variants: { name: string; api: Elastic }[] = [
  { name: "baseline", api: baseline },
  { name: "candidate", api: candidate },
];

// ---- signals -----------------------------------------------------------------

type Opts = { depthCents?: number; vibratoHz?: number; driftCents?: (t: number) => number; stereoPhase?: boolean };

/** Harmonic stack sampled on the OUTPUT clock: local pitch at output t is the input pitch at t / ratio. */
function harmonicStack(f0: number, seconds: number, ratio: number, opts: Opts = {}): { left: Float32Array; right: Float32Array } {
  const n = Math.round(seconds * ratio * FS);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / (FS * ratio);
    const vib = (opts.depthCents ?? 0) / 1200 * Math.sin(TAU * (opts.vibratoHz ?? 0) * t);
    const drift = (opts.driftCents?.(t) ?? 0) / 1200;
    phase += (TAU * f0 * Math.pow(2, vib + drift)) / FS;
    let l = 0;
    let r = 0;
    for (let h = 1; h <= 8; h++) {
      const a = 0.16 / h;
      l += a * Math.sin(h * phase);
      r += a * Math.sin(h * phase + (opts.stereoPhase ? (h * Math.PI) / 2 : 0));
    }
    left[i] = l;
    right[i] = r;
  }
  return { left, right };
}

/** Deterministic noise (LCG) so every run sees identical bursts. */
function noiseSource() {
  let seed = 12345;
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed / 0x7fffffff) * 2 - 1;
  };
}

type Burst = { kind: "sine" | "noise"; periodS: number; offsetS: number; seconds: number; amplitude?: (k: number) => number; sineHz?: number };

/** Attack train with bursts at input times T_k. The ideal output places each at r·T_k with the same shape. */
function attackTrain(spec: Burst, ratio: number): { left: Float32Array; right: Float32Array; onsetsOut: number[] } {
  const n = Math.round(spec.seconds * ratio * FS);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rnd = noiseSource();
  const onsetsOut: number[] = [];
  for (let k = 0; spec.offsetS + k * spec.periodS < spec.seconds - 0.1; k++) {
    const onset = spec.offsetS + k * spec.periodS;
    const start = Math.round(onset * ratio * FS);
    onsetsOut.push(start);
    const a = spec.amplitude ? spec.amplitude(k) : 0.6;
    for (let i = 0; i < FS * 0.1 && start + i < n; i++) {
      const v = spec.kind === "sine"
        ? a * Math.exp(-i / (FS * 0.006)) * Math.sin((TAU * (spec.sineHz ?? 2000) * i) / FS)
        : 0.5 * a * Math.exp(-i / (FS * 0.005)) * Math.sin((TAU * 1500 * i) / FS) + 0.25 * a * Math.exp(-i / (FS * 0.002)) * rnd();
      left[start + i]! += v;
      right[start + i]! += v;
    }
  }
  return { left, right, onsetsOut };
}

// ---- measurements --------------------------------------------------------------

/** Block-wise fidelity: best lag per 100 ms block (±25 ms); smallest |lag| among ties; median timing and lag-compensated SNR. */
function blockFidelity(out: Float32Array, ideal: Float32Array) {
  const block = Math.round(0.1 * FS);
  const maxLag = Math.round(0.025 * FS);
  const from = Math.round(0.5 * FS);
  const to = Math.min(out.length, ideal.length) - Math.round(0.5 * FS);
  const lags: number[] = [];
  const snrs: number[] = [];
  for (let start = from; start + block <= to; start += block) {
    const corr: number[] = [];
    let best = -Infinity;
    for (let lag = -maxLag; lag <= maxLag; lag++) {
      let xy = 0;
      let yy = 1e-12;
      let xx = 1e-12;
      for (let i = start; i < start + block; i++) {
        const j = i + lag;
        const b = j >= 0 && j < ideal.length ? ideal[j]! : 0;
        xy += out[i]! * b;
        yy += b * b;
        xx += out[i]! * out[i]!;
      }
      const c = xy / Math.sqrt(xx * yy);
      corr.push(c);
      if (c > best) best = c;
    }
    let lag = 0;
    let found = false;
    corr.forEach((c, k) => {
      if (c >= best - 1e-3) {
        const candidate = k - maxLag;
        if (!found || Math.abs(candidate) < Math.abs(lag)) {
          lag = candidate;
          found = true;
        }
      }
    });
    let e = 0;
    let sig = 1e-12;
    for (let i = start; i < start + block; i++) {
      const j = i + lag;
      const b = j >= 0 && j < ideal.length ? ideal[j]! : 0;
      e += (out[i]! - b) ** 2;
      sig += b * b;
    }
    lags.push((Math.abs(lag) * 1000) / FS);
    snrs.push(10 * Math.log10(sig / Math.max(e, 1e-30)));
  }
  return { timingErrMs: round(median(lags), 3), blockSnrDb: round(median(snrs), 2) };
}

/** Rising-crossing cycle track: centre time (s) and instantaneous frequency (Hz) of each cycle. */
function cycleTrack(x: Float32Array, from: number, to: number) {
  const crossings: number[] = [];
  for (let i = from + 1; i < to; i++) {
    const a = x[i - 1]!;
    const b = x[i]!;
    if (a < 0 && b >= 0) crossings.push(i - 1 + -a / (b - a));
  }
  const t: number[] = [];
  const hz: number[] = [];
  for (let k = 1; k < crossings.length; k++) {
    t.push((crossings[k]! + crossings[k - 1]!) / 2 / FS);
    hz.push(FS / (crossings[k]! - crossings[k - 1]!));
  }
  return { t, hz };
}

/** Least-squares fit of cents(t) = a·sin(ωt) + b·cos(ωt) + c at a known rate: depth (cents) and residual wobble (cents). */
function fitModulation(t: number[], cents: number[], rateHz: number) {
  const w = TAU * rateHz;
  const rows = t.map((time) => [Math.sin(w * time), Math.cos(w * time), 1]);
  const normal = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const rhs = [0, 0, 0];
  rows.forEach((row, i) => {
    for (let a = 0; a < 3; a++) {
      rhs[a]! += row[a]! * cents[i]!;
      for (let b = 0; b < 3; b++) normal[a]![b]! += row[a]! * row[b]!;
    }
  });
  const [a, b, c] = solve3(normal, rhs);
  let sq = 0;
  rows.forEach((row, i) => {
    const e = cents[i]! - (a! * row[0]! + b! * row[1]! + c! * row[2]!);
    sq += e * e;
  });
  return { depthCents: Math.hypot(a!, b!), wobbleCents: Math.sqrt(sq / t.length) };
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

/** Attack arrivals within ±15 ms of an ideal onset: peak, energy centroid (ms), distinct arrivals (1 ms merge). */
function arrivals(y: Float32Array, centre: number) {
  const w = Math.round(0.015 * FS);
  const half = Math.round(0.0005 * FS);
  const env = new Float32Array(2 * w + 1);
  for (let i = -w; i <= w; i++) {
    let acc = 0;
    let n = 0;
    for (let q = -half * 2; q <= half * 2; q++) {
      const j = centre + i + q;
      if (j >= 0 && j < y.length) {
        acc += Math.abs(y[j]!);
        n += 1;
      }
    }
    env[i + w] = n ? acc / n : 0;
  }
  let peak = 0;
  for (const v of env) peak = Math.max(peak, v);
  let c = 0;
  let e = 0;
  for (let i = 0; i < env.length; i++) {
    c += i * env[i]! ** 2;
    e += env[i]! ** 2;
  }
  let count = 0;
  let last = -1e9;
  for (let i = 1; i < env.length - 1; i++) {
    if (env[i]! > 0.4 * peak && env[i]! > env[i - 1]! && env[i]! >= env[i + 1]! && i - last > 2 * half) {
      count += 1;
      last = i;
    }
  }
  return { peak, centroidMs: e > 0 ? (1000 * (c / e - w)) / FS : 0, arrivals: count };
}

function median(values: number[]) {
  const x = values.filter(Number.isFinite).sort((p, q) => p - q);
  return x.length ? x[Math.floor(x.length / 2)]! : NaN;
}
function round(value: number, digits: number) {
  const k = 10 ** digits;
  return Math.round(value * k) / k;
}
function hash(a: Float32Array) {
  return createHash("sha256").update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest("hex").slice(0, 16);
}

// ---- case runners --------------------------------------------------------------

type Row = Record<string, string | number | boolean>;
type Metric = (api: Elastic) => Row;

const F0 = 220;
const seconds = 3;

function stretchRow(label: string, input: { left: Float32Array; right: Float32Array }, ratio: number, mode: Mode, ideal: Float32Array): Metric {
  return (api) => {
    const [out] = api.timeStretchPlanar(input.left, input.right, ratio, FS, undefined, mode);
    return { label, ...blockFidelity(out, ideal) };
  };
}

function vibratoRow(label: string, f0: number, depth: number, rate: number, ratio: number): Metric {
  return (api) => {
    const input = harmonicStack(f0, seconds, 1, { depthCents: depth, vibratoHz: rate, stereoPhase: true });
    const [out] = api.timeStretchPlanar(input.left, input.right, ratio, FS, undefined, "fast");
    const track = cycleTrack(out, Math.round(0.5 * FS), out.length - Math.round(0.5 * FS));
    const fit = fitModulation(track.t, track.hz.map((h) => 1200 * Math.log2(h / f0)), rate / ratio);
    return { label, depthCents: round(fit.depthCents, 2), expectedDepthCents: depth, wobbleCents: round(fit.wobbleCents, 2) };
  };
}

function attackRow(label: string, spec: Burst, ratio: number, mode: Mode, distort?: (ideal: Float32Array, onsets: number[]) => Float32Array, pitchSt?: number): Metric {
  return (api) => {
    // Pitch rows: the ideal bursts sit at the shifted frequency, so envelope counts are comparable.
    const ideal = attackTrain(pitchSt === undefined ? spec : { ...spec, sineHz: (spec.sineHz ?? 2000) * 2 ** (pitchSt / 12) }, ratio);
    const input = attackTrain(spec, 1);
    // Controls pass a known output in place of the stretch, through the same measurement path.
    // pitchSt measures the pitchShift path (time unchanged, so the ideal is the input at unit ratio).
    let l: Float32Array;
    if (distort) l = distort(ideal.left, ideal.onsetsOut);
    else if (pitchSt !== undefined) {
      const stereo = new Float32Array(input.left.length * 2);
      for (let i = 0; i < input.left.length; i++) {
        stereo[i * 2] = input.left[i]!;
        stereo[i * 2 + 1] = input.right[i]!;
      }
      const shifted = api.pitchShift(stereo, pitchSt, FS);
      l = new Float32Array(shifted.length / 2);
      for (let i = 0; i < l.length; i++) l[i] = shifted[i * 2]!;
    } else l = api.timeStretchPlanar(input.left, input.right, ratio, FS, undefined, mode)[0]!;
    const stats = ideal.onsetsOut.map((onset) => {
      const a = arrivals(l, onset);
      const b = arrivals(ideal.left, onset);
      return { peakRatio: a.peak / Math.max(b.peak, 1e-12), centroidErr: a.centroidMs - b.centroidMs, arrivals: a.arrivals, idealArrivals: b.arrivals };
    });
    const ratios = stats.map((s) => s.peakRatio);
    return {
      label,
      peakRetention: round(mean(ratios), 3),
      minHitPeakRetention: round(Math.min(...ratios), 3),
      maxHitPeakRetention: round(Math.max(...ratios), 3),
      maxAbsCentroidErrMs: round(Math.max(...stats.map((s) => Math.abs(s.centroidErr))), 3),
      arrivalsPerHit: round(mean(stats.map((s) => s.arrivals)), 2),
      idealArrivalsPerHit: round(mean(stats.map((s) => s.idealArrivals)), 2),
    };
  };
}

function mean(values: number[]) {
  return values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);
}

function restRow(label: string, ratio: number, mode: Mode): Metric {
  return (api) => {
    // Phrases of a steady tone with silent rests; rest energy must stay silent.
    const left = new Float32Array(Math.round(seconds * FS));
    let phase = 0;
    for (let i = 0; i < left.length; i++) {
      if ((i / FS) % 0.9 >= 0.55) continue;
      phase += (TAU * F0) / FS;
      left[i] = 0.25 * Math.sin(phase);
    }
    const [out] = api.timeStretchPlanar(left, left, ratio, FS, undefined, mode);
    let restE = 0;
    let restN = 0;
    let phraseE = 0;
    let phraseN = 0;
    for (let i = 0; i < out.length; i++) {
      const cyc = ((i / FS) / ratio) % 0.9;
      const e = out[i]! * out[i]!;
      if (cyc >= 0.6 && cyc < 0.85) {
        restE += e;
        restN += 1;
      } else if (cyc >= 0.1 && cyc < 0.5) {
        phraseE += e;
        phraseN += 1;
      }
    }
    return { label, restLeakDb: round(10 * Math.log10((restE / Math.max(1, restN) + 1e-20) / (phraseE / Math.max(1, phraseN))), 1) };
  };
}

function pitchRow(label: string, f0: number, semitones: number): Metric {
  return (api) => {
    const input = harmonicStack(f0, seconds, 1, { stereoPhase: true });
    const stereo = new Float32Array(input.left.length * 2);
    for (let i = 0; i < input.left.length; i++) {
      stereo[i * 2] = input.left[i]!;
      stereo[i * 2 + 1] = input.right[i]!;
    }
    const out = api.pitchShift(stereo, semitones, FS);
    const left = new Float32Array(input.left.length);
    for (let i = 0; i < left.length; i++) left[i] = out[i * 2]!;
    const ideal = harmonicStack(f0 * 2 ** (semitones / 12), seconds, 1).left;
    return { label, ...blockFidelity(left, ideal) };
  };
}

function exactnessRows(api: Elastic): Row[] {
  const steady = harmonicStack(F0, 2, 1, { stereoPhase: true });
  const tr = attackTrain({ kind: "sine", periodS: 0.37, offsetS: 0.2, seconds: 2 }, 1);
  const bass = new Float32Array(FS * 3);
  for (let i = 0; i < bass.length; i++) bass[i] = 0.3 * Math.exp(-Math.pow((i / FS) % 0.5 - 0.25, 2) / (2 * 0.045 * 0.045)) * Math.sin((TAU * 55 * i) / FS);
  const timeMap = [
    { outputFrame: 0, inputFrame: 0 },
    { outputFrame: Math.round(FS * 1.5), inputFrame: FS },
    { outputFrame: Math.round(FS * 2.5), inputFrame: Math.round(FS * 2) },
  ];
  const interleaved = (x: { left: Float32Array; right: Float32Array }) => {
    const out = new Float32Array(x.left.length * 2);
    for (let i = 0; i < x.left.length; i++) {
      out[i * 2] = x.left[i]!;
      out[i * 2 + 1] = x.right[i]!;
    }
    return out;
  };
  return [
    { label: "steady stretch 0.83 quality (must match)", hash: hash(api.timeStretch(interleaved(steady), 0.83, FS, undefined, "quality")) },
    { label: "steady stretch 1.7 fast (must match)", hash: hash(api.timeStretch(interleaved(steady), 1.7, FS, undefined, "fast")) },
    { label: "fitted-bass transients 1.2 (must match)", hash: hash(api.timeStretchPlanar(tr.left, tr.right, 1.2, FS, undefined, "bass")[0]) },
    { label: "ratio 1 copy, transients (must match)", hash: hash(api.timeStretch(interleaved(tr), 1, FS)) },
    { label: "timeMap transients 1.25 (must match)", hash: hash(api.timeStretch(interleaved(tr), 1.25, FS, timeMap)) },
    { label: "transients live fast 0.9 (expected to change)", hash: hash(api.timeStretchPlanar(tr.left, tr.right, 0.9, FS, undefined, "fast")[0]) },
    { label: "transients quality 0.9 (expected to change)", hash: hash(api.timeStretch(interleaved(tr), 0.9, FS)) },
  ];
}

// ---- run -------------------------------------------------------------------------

type Section = { section: string; rows: Record<string, Row[]> };
const cases: { section: string; metric: Metric }[] = [];

// Development set (informed the attack diagnosis; the steady/vibrato rows were the controls).
const steady = (ratio: number) => harmonicStack(F0, seconds, ratio, { stereoPhase: true });
for (const ratio of [1.0005, 1.02, 0.8, 1.25]) {
  const idealSteady = harmonicStack(F0, seconds, ratio, { stereoPhase: true }).left;
  cases.push({ section: "dev", metric: stretchRow(`steady r=${ratio} [quality]`, steady(1), ratio, "quality", idealSteady) });
  cases.push({ section: "dev", metric: stretchRow(`steady r=${ratio} [fast]`, steady(1), ratio, "fast", idealSteady) });
}
for (const ratio of [1.0005, 1.02, 0.8, 1.25]) cases.push({ section: "dev", metric: vibratoRow(`vibrato ±30c@5.5Hz r=${ratio} (must survive)`, F0, 30, 5.5, ratio) });
for (const st of [2, -5]) cases.push({ section: "dev", metric: pitchRow(`pitch ${st > 0 ? "+" : ""}${st}st`, F0, st) });
for (const ratio of [0.8, 1.02, 1.25]) cases.push({ section: "dev", metric: attackRow(`attack train 0.25s r=${ratio} [quality]`, { kind: "sine", periodS: 0.25, offsetS: 0.1, seconds }, ratio, "quality") });
for (const ratio of [0.8, 1.25]) cases.push({ section: "dev", metric: restRow(`rests r=${ratio} [fast]`, ratio, "fast") });

// Held-out set (not used to design the attack placement): other frequencies, ratios, burst types, drift, pitch.
for (const [f0, ratio, mode] of [[110, 0.93, "fast"], [330, 1.07, "quality"], [587, 0.67, "quality"], [165, 1.5, "fast"], [82.4, 1.04, "fast"]] as const) {
  cases.push({ section: "holdout", metric: stretchRow(`tone f0=${f0} r=${ratio} [${mode}]`, harmonicStack(f0, seconds, 1), ratio, mode, harmonicStack(f0, seconds, ratio).left) });
}
{
  const drift = (t: number) => 25 * Math.sin(TAU * 0.7 * t) + 12 * Math.sin(TAU * 1.9 * t + 1.3);
  for (const ratio of [1.03, 0.86]) {
    cases.push({ section: "holdout", metric: stretchRow(`drifting vocal-like r=${ratio} [fast]`, harmonicStack(196, seconds, 1, { driftCents: drift }), ratio, "fast", harmonicStack(196, seconds, ratio, { driftCents: drift }).left) });
  }
}
for (const ratio of [1.01, 0.9]) cases.push({ section: "holdout", metric: vibratoRow(`vibrato ±60c@6Hz r=${ratio} (must survive)`, 262, 60, 6, ratio) });
for (const st of [7, -3]) cases.push({ section: "holdout", metric: pitchRow(`pitch ${st > 0 ? "+" : ""}${st}st`, 220, st) });
for (const [ratio, mode] of [[0.7, "quality"], [0.93, "fast"], [1.08, "fast"], [1.4, "quality"]] as const) {
  cases.push({ section: "holdout", metric: attackRow(`noise-burst train 0.37s r=${ratio} [${mode}]`, { kind: "noise", periodS: 0.37, offsetS: 0.2, seconds: 4 }, ratio, mode) });
}
// Measurement controls: a known output is fed through the same attack metric. Both variants read the same value.
const controlSpec: Burst = { kind: "sine", periodS: 0.25, offsetS: 0.1, seconds: 3 };
const shiftBy = (x: Float32Array, samples: number) => {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) if (i - samples >= 0 && i - samples < x.length) y[i] = x[i - samples]!;
  return y;
};
const addCopies = (x: Float32Array, onsets: number[], delayS: number, gain: number) => {
  const y = Float32Array.from(x);
  const d = Math.round(delayS * FS);
  for (const on of onsets) for (let i = 0; on + d + i < y.length && i < 0.1 * FS; i++) y[on + d + i] += gain * x[on + i]!;
  return y;
};
cases.push({ section: "control", metric: attackRow("null control: ideal output (expect 1.000, 0 ms, ideal arrivals)", controlSpec, 1.25, "quality", (x) => x) });
cases.push({ section: "control", metric: attackRow("jitter control: every hit +3 ms (expect centroid 3 ms)", controlSpec, 1.25, "quality", (x) => shiftBy(x, Math.round(0.003 * FS))) });
cases.push({ section: "control", metric: attackRow("duplicate control: 0.5x copy +10 ms per hit (expect ~2x arrivals)", controlSpec, 1.25, "quality", (x, on) => addCopies(x, on, 0.01, 0.5)) });

// pitchShift path (stretch-then-resample): attacks at fixed timing, measured against the unshifted ideal envelope.
for (const [kind, st] of [["sine", 5], ["noise", 5], ["sine", -7], ["noise", -7]] as const) {
  cases.push({ section: "dev", metric: attackRow(`pitchShift attack ${kind} ${st > 0 ? "+" : ""}${st}st`, { kind, periodS: 0.25, offsetS: 0.1, seconds: 3 }, 1, "quality", undefined, st) });
}
// Dynamics control: crescendo attack train must keep its per-hit level ramp.
cases.push({ section: "control", metric: attackRow("crescendo attack train r=1.25 [quality] (dynamics kept)", { kind: "sine", periodS: 0.25, offsetS: 0.1, seconds: 3, amplitude: (k) => 0.2 + 0.05 * k }, 1.25, "quality") });

const results: Section[] = [];
const byLabel: Record<string, Record<string, Row>> = {};
for (const { section, metric } of cases) {
  for (const { name, api } of variants) {
    const row = metric(api);
    byLabel[row.label as string] ??= {};
    byLabel[row.label as string]![name] = row;
    const sec = results.find((s) => s.section === section) ?? (results.push({ section, rows: {} }), results.at(-1)!);
    sec.rows[name] ??= [];
    sec.rows[name]!.push(row);
  }
}
const exact: Record<string, Row[]> = {};
for (const { name, api } of variants) exact[name] = exactnessRows(api);

if (json) {
  console.log(JSON.stringify({ baselineRef, byLabel, exact }, null, 1));
} else {
  console.log(`baseline ${baselineRef.slice(0, 9)} vs working tree (same inputs)\n`);
  for (const [label, pair] of Object.entries(byLabel)) {
    const keys = Object.keys(pair.baseline!).filter((k) => k !== "label");
    const parts = keys.map((k) => {
      const b = pair.baseline![k];
      const c = pair.candidate![k];
      return b === c ? `${k} ${b}` : `${k} ${b} -> ${c}`;
    });
    console.log(`${label}\n    ${parts.join("  |  ")}`);
  }
  console.log("\nexactness (sha256/16 of the float output)");
  exact.baseline!.forEach((row, i) => {
    const same = row.hash === exact.candidate![i]!.hash;
    console.log(`  ${same ? "identical" : "differs  "}  ${row.label}`);
  });
}
