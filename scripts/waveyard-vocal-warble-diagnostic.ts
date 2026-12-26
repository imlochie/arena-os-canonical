/**
 * Vocal-warble diagnostic: residual pitch wobble of the production WSOLA stretch
 * on generated, non-musical vocal-like signals. Compares the baseline module (pinned git ref)
 * with the working-tree module on identical input.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-vocal-warble-diagnostic.ts [--json] [--baseline-ref <sha>]
 *
 * Each signal is defined by an input pitch track p_in(t) in cents (glide + intentional vibrato) and
 * harmonic weights (formant-like bumps). Ideal output pitch at output time t is p_in(t / ratio).
 * Residual = measured output cents − ideal cents, after the intentional vibrato fit.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

type Elastic = typeof import("../lib/arena/src/lib/waveyard/elastic");
type Mode = "quality" | "fast";
const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const argv = process.argv.slice(2);
const json = argv.includes("--json");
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
const variants = [
  { name: "baseline", api: baseline },
  { name: "candidate", api: candidate },
];

// ---- signals --------------------------------------------------------------------

type Voice = {
  seconds: number;
  f0: (t: number) => number; // input Hz before vibrato
  vibDepthCents: number;
  vibHz: number;
  formants: number[]; // Hz centres of formant-like bumps
  breaths: [number, number][]; // rest intervals (input seconds) with breath noise only
};

/** Phase-accumulated harmonic voice on the INPUT clock. */
function voice(v: Voice): { mono: Float32Array; centsIn: (t: number) => number } {
  const n = Math.round(v.seconds * FS);
  const mono = new Float32Array(n);
  let seed = 777;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed / 0x7fffffff) * 2 - 1);
  const pitchCents = (t: number) => v.vibDepthCents * Math.sin(TAU * v.vibHz * t);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    const f = v.f0(t) * Math.pow(2, pitchCents(t) / 1200);
    phase += (TAU * f) / FS;
    const inBreath = v.breaths.some(([a, b]) => t >= a && t < b);
    if (inBreath) {
      mono[i] = 0.02 * rnd();
      continue;
    }
    let s = 0;
    for (let k = 1; k <= 12; k++) {
      const hz = f * k;
      if (hz > 0.45 * FS) break;
      // Formant-like envelope: bumps at the given centres, plus a 1/k^1.2 roll-off.
      let env = 1 / Math.pow(k, 1.2);
      for (const c of v.formants) env *= 1 + 3 * Math.exp(-Math.pow((hz - c) / 260, 2));
      s += env * Math.sin(k * phase);
    }
    mono[i] = 0.12 * s;
  }
  // Ideal glide cents relative to the reference F0 at input time t. Intentional vibrato is fitted, not subtracted.
  const centsIn = (t: number) => 1200 * Math.log2(v.f0(t) / v.f0(0));
  return { mono, centsIn };
}

function stereoFromMono(m: Float32Array) {
  // Stereo phase: right channel is the same voice with a 90-degree phase tilt approximated by a 1-sample delay.
  const right = new Float32Array(m.length);
  for (let i = 1; i < m.length; i++) right[i] = m[i - 1]!;
  return { left: m, right };
}

const signals: { name: string; voice: Voice }[] = [
  {
    name: "steady vibrato ±30c 5.5Hz",
    voice: { seconds: 4, f0: () => 220, vibDepthCents: 30, vibHz: 5.5, formants: [700, 1200], breaths: [] },
  },
  {
    name: "glide 180→260Hz + vibrato ±25c 5.2Hz + breath",
    voice: { seconds: 4, f0: (t) => 180 + (80 * t) / 4, vibDepthCents: 25, vibHz: 5.2, formants: [600, 1000], breaths: [[1.6, 1.9]] },
  },
  {
    name: "falling 300→200Hz + vibrato ±40c 6.5Hz + 2 breaths",
    voice: { seconds: 4, f0: (t) => 300 - (100 * t) / 4, vibDepthCents: 40, vibHz: 6.5, formants: [500, 900], breaths: [[0.9, 1.1], [2.8, 3.0]] },
  },
];

// ---- measurement -----------------------------------------------------------------

function cycleTrack(x: Float32Array, from: number, to: number) {
  const crossings: number[] = [];
  for (let i = from + 1; i < to; i++) {
    const a = x[i - 1]!;
    const b = x[i]!;
    if (a < 0 && b >= 0) crossings.push(i - 1 + -a / (b - a));
  }
  // Reject spurious crossings from high formant harmonics: a true cycle changes by under 40% from its neighbour.
  const t: number[] = [];
  const hz: number[] = [];
  let prev = -1;
  for (let k = 1; k < crossings.length; k++) {
    const span = crossings[k]! - crossings[k - 1]!;
    if (prev > 0 && (span < 0.6 * prev || span > 1.4 * prev)) continue;
    t.push((crossings[k]! + crossings[k - 1]!) / 2 / FS);
    hz.push(FS / span);
    prev = span;
  }
  return { t, hz };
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

/** Least-squares fit of cents(t) = a·sin(ωt) + b·cos(ωt) + c at a known rate. Residual = RMS after the fit. */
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

/**
 * Residual wobble: measured output cents minus the ideal output pitch (input pitch at t / ratio),
 * measured on zero-crossing cycles away from the edges. The intentional vibrato is fitted at its
 * output rate, so the residual is what the fit does not explain.
 */
function warbleRow(name: string, s: Voice, ratio: number, mode: Mode): (api: Elastic) => Record<string, number | string> {
  return (api) => {
    const { mono, centsIn } = voice(s);
    const st = stereoFromMono(mono);
    const [out] = api.timeStretchPlanar(st.left, st.right, ratio, FS, undefined, mode);
    const raw = cycleTrack(out, Math.round(0.5 * FS), out.length - Math.round(0.5 * FS));
    // Breath rests are noise, not pitched cycles: drop cycles whose input time falls inside one.
    const voiced = raw.t.map((tOut, k) => ({ t: tOut, hz: raw.hz[k]! })).filter(({ t }) => !s.breaths.some(([a, b]) => t / ratio >= a && t / ratio < b));
    const idealOut = voiced.map(({ t }) => centsIn(t / ratio));
    // Residual input for the fit: measured minus the glide ideal, so the vibrato is what the fit explains.
    const diff = voiced.map(({ hz }, k) => 1200 * Math.log2(hz / s.f0(0)) - idealOut[k]!);
    const fit = fitModulation(voiced.map((v) => v.t), diff, s.vibHz / ratio);
    return { label: name, ratio, mode, depthCents: +fit.depthCents.toFixed(2), expectedDepth: s.vibDepthCents, residualCents: +fit.wobbleCents.toFixed(2) };
  };
}

// ---- run ----------------------------------------------------------------------------

const ratios = [0.95, 1.0005, 1.02, 1.05];
const modes: Mode[] = ["quality", "fast"];
const results: Record<string, Record<string, Record<string, number | string>>> = {};
for (const sig of signals) {
  for (const r of ratios) {
    for (const mode of modes) {
      const key = `${sig.name} r=${r} [${mode}]`;
      results[key] = {};
      for (const { name, api } of variants) results[key]![name] = warbleRow(sig.name, sig.voice, r, mode)(api);
    }
  }
}
// Exactness: outside the candidate scope, output must be bit-identical to baseline.
const exactRows: { label: string; same: boolean }[] = [];
{
  const { mono } = voice(signals[1]!.voice);
  const st = stereoFromMono(mono);
  const hashOf = (a: Float32Array) => createHash("sha256").update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest("hex").slice(0, 16);
  const cases: [string, (api: Elastic) => Float32Array][] = [
    ["ratio 0.7 quality (outside band)", (api) => api.timeStretchPlanar(st.left, st.right, 0.7, FS, undefined, "quality")[0]],
    ["ratio 1.5 fast (outside band)", (api) => api.timeStretchPlanar(st.left, st.right, 1.5, FS, undefined, "fast")[0]],
    ["ratio 1.02 bass (bass unchanged)", (api) => api.timeStretchPlanar(st.left, st.right, 1.02, FS, undefined, "bass")[0]],
    ["pitchShift +2st", (api) => {
      const inter = new Float32Array(mono.length * 2);
      for (let i = 0; i < mono.length; i++) { inter[2 * i] = st.left[i]!; inter[2 * i + 1] = st.right[i]!; }
      return api.pitchShift(inter, 2, FS);
    }],
  ];
  for (const [label, run] of cases) {
    const hb = hashOf(run(baseline));
    const hc = hashOf(run(candidate));
    exactRows.push({ label: `${label} base=${hb} cand=${hc}`, same: hb === hc });
  }
}

if (json) {
  console.log(JSON.stringify({ baselineRef, results, exactRows }, null, 1));
} else {
  console.log(`warble diagnostic: baseline ${baselineRef.slice(0, 9)} vs working tree (same inputs)\n`);
  for (const [key, pair] of Object.entries(results)) {
    const b = pair.baseline!;
    const c = pair.candidate!;
    console.log(`${key}\n    residual ${b.residualCents} -> ${c.residualCents} c  |  depth ${b.depthCents} -> ${c.depthCents} (expected ${b.expectedDepth})`);
  }
  console.log("\nexactness (outside candidate scope must match)");
  for (const r of exactRows) console.log(`  ${r.same ? "identical" : "differs  "}  ${r.label}`);
}
