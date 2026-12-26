import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareVocalFidelity, decodeWavMono, type Finding } from "./waveyard-vocal-fidelity-compare";
import { pitchShift, timeStretch } from "../lib/arena/src/lib/waveyard/elastic";

/**
 * Validation on generated, non-musical 25 s voiced/unvoiced signals. The source has intentional vibrato,
 * an intentional pitch step and breath rests. The clean render applies only the declared ratio and
 * semitones with the existing engine. Each defect is injected separately into that clean render.
 * The comparator never sees the generator's ground truth; the test expectations are the defects' times.
 */
const FS = 48000;
const RATIO = 1.2;
const SEMITONES = 2;
const TAU = 2 * Math.PI;

type Seg = { a: number; b: number; f0?: number; vib?: number; vibHz?: number };
const SEGMENTS: Seg[] = [
  { a: 0.5, b: 4.0, f0: 220, vib: 30, vibHz: 5.5 },
  { a: 4.8, b: 8.5, f0: 247, vib: 40, vibHz: 6.0 },
  { a: 8.5, b: 10.0, f0: 262, vib: 0, vibHz: 0 }, // intentional pitch step
  { a: 10.8, b: 14.0, f0: 196, vib: 25, vibHz: 5.0 },
  { a: 15.0, b: 19.0, f0: 220, vib: 30, vibHz: 5.5 },
  { a: 19.7, b: 24.0, f0: 233, vib: 35, vibHz: 6.2 },
];
const DURATION = 25;

function lcg(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff), (s / 0x7fffffff) * 2 - 1);
}

/** Source: harmonic voice on voiced segments, white breath noise elsewhere. */
function synthSource(): Float32Array {
  const n = Math.round(DURATION * FS);
  const x = new Float32Array(n);
  const rnd = lcg(99);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    const seg = SEGMENTS.find((s) => t >= s.a && t < s.b);
    if (!seg) {
      x[i] = 0.02 * rnd();
      continue;
    }
    const cents = (seg.vib ?? 0) * Math.sin(TAU * (seg.vibHz ?? 0) * t);
    const f = seg.f0! * Math.pow(2, cents / 1200);
    phase += (TAU * f) / FS;
    const fade = Math.min(1, (t - seg.a) / 0.02, (seg.b - t) / 0.02);
    let s = 0;
    for (let k = 1; k <= 12; k++) {
      const hz = f * k;
      let env = 1 / Math.pow(k, 1.2);
      for (const c of [700, 1200]) env *= 1 + 3 * Math.exp(-Math.pow((hz - c) / 260, 2));
      s += env * Math.sin(k * phase);
    }
    x[i] = 0.12 * s * fade;
  }
  return x;
}

/** The existing engine applies only the declared ratio and semitones. */
function renderClean(x: Float32Array): Float32Array {
  const stereo = new Float32Array(x.length * 2);
  for (let i = 0; i < x.length; i++) {
    stereo[2 * i] = x[i]!;
    stereo[2 * i + 1] = x[i]!;
  }
  const stretched = timeStretch(stereo, RATIO, FS);
  const shifted = pitchShift(stretched, SEMITONES, FS);
  const out = new Float32Array(shifted.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = shifted[2 * i]!;
  return out;
}

function smearBreathOnsets(o: Float32Array) {
  // A decaying voiced tail bleeds into each breath that follows a voiced segment (0.15 s).
  for (let k = 0; k < SEGMENTS.length - 1; k++) {
    const start = Math.round(SEGMENTS[k]!.b * RATIO * FS);
    for (let i = 0; i < 0.15 * FS && start + i < o.length; i++) {
      o[start + i]! += 0.08 * Math.exp(-i / (0.05 * FS)) * Math.sin((TAU * 220 * i) / FS);
    }
  }
}

function injectPitchJump(o: Float32Array) {
  // Output-only +60 c over 0.35 s in the middle of the first voiced phrase (source 5.5–5.85 s).
  const copy = Float32Array.from(o);
  const a = Math.round(5.5 * RATIO * FS);
  const b = Math.round(5.85 * RATIO * FS);
  const k = Math.pow(2, 60 / 1200);
  for (let i = a; i < b; i++) o[i] = copy[a + Math.round((i - a) * k)] ?? 0;
}

function dropSyllable(o: Float32Array) {
  // Silence 0.3 s of voiced output (source 5.9–6.2 s).
  for (let i = Math.round(5.9 * RATIO * FS); i < Math.round(6.2 * RATIO * FS); i++) o[i] = 0;
}

function injectWarble(o: Float32Array) {
  // Output-only 7 Hz warble, ±10 c, by time-varying read position.
  const copy = Float32Array.from(o);
  const k = Math.pow(2, 10 / 1200) - 1;
  const w = TAU * 7;
  for (let i = 0; i < o.length; i++) {
    const t = i / FS;
    const tau = (t - (k / w) * Math.cos(w * t) + k / w) * FS;
    const j = Math.floor(tau);
    const frac = tau - j;
    if (j < 0 || j + 1 >= copy.length) continue;
    o[i] = copy[j]! * (1 - frac) + copy[j + 1]! * frac;
  }
}

const source = synthSource();
const clean = renderClean(source);

const cache = new Map<string, ReturnType<typeof compareVocalFidelity>>();
function run(name: string, out: Float32Array) {
  if (!cache.has(name)) cache.set(name, compareVocalFidelity({ source, output: out, sampleRate: FS, ratio: RATIO, semitones: SEMITONES }));
  return cache.get(name)!;
}
// Opt-in summary table (VOCAL_FIDELITY_SUMMARY=1): per-case coverage, abstain, pitch error and findings.
after(() => {
  if (!process.env.VOCAL_FIDELITY_SUMMARY) return;
  for (const [name, r] of cache) {
    const kinds = r.findings.map((f) => (f.kind === "unexplained_modulation" ? `${f.kind}@${f.frequencyHz}Hz ${f.amplitudeCents}c` : f.kind === "modulation_mismatch" ? `${f.kind}@${f.frequencyHz}Hz out ${f.outputCents}c src ${f.sourceCents}c` : f.kind === "voicing_leak" ? `${f.kind} ${f.startS}-${f.endS}s ${f.leakEnergyDb}dB` : f.kind === "missed_voiced_span" ? `${f.kind} ${f.startS}-${f.endS}s` : f.kind === "unexplained_pitch_step" ? `${f.kind} @${f.timeS}s ${f.sizeCents}c` : `${f.kind} ${f.medianOffsetMs}ms`));
    console.log(`${name.padEnd(8)} verdict=${r.verdict} coverage=${r.coverage.highConfidenceCoverage} abstain=${r.abstainFraction} pitchRms=${r.pitch.rmsCents}c medianAbs=${r.pitch.medianAbsCents}c p95=${r.pitch.p95AbsCents}c pairs=${r.pitch.pairs} restΔ=${r.restEnergyDeltaDb}dB`);
    for (const k of kinds) console.log(`           ${k}`);
  }
});

const has = (findings: Finding[], kind: Finding["kind"]) => findings.filter((f) => f.kind === kind);

describe("source-referenced vocal fidelity comparator", () => {
  it("clean render with only the declared ratio and pitch: no unexplained defects, high coverage", () => {
    const r = run("clean", clean);
    const defects = r.findings.filter((f) => f.kind !== "modulation_mismatch");
    assert.deepEqual(defects, [], JSON.stringify(r.findings));
    assert.ok(r.coverage.highConfidenceCoverage >= 0.7, `coverage ${r.coverage.highConfidenceCoverage}`);
    assert.ok(r.pitch.medianAbsCents < 10, `median |err| ${r.pitch.medianAbsCents}`);
    assert.ok(Math.abs(r.durations.outputS - r.durations.expectedOutputS) < 0.01, "exact expected length");
  });

  it("breath onset smear is reported as voicing leakage at the smeared breaths (abstain tails are not counted)", () => {
    const o = Float32Array.from(clean);
    smearBreathOnsets(o);
    const leaks = has(run("smear", o).findings, "voicing_leak") as Extract<Finding, { kind: "voicing_leak" }>[];
    // Smears were injected at the breath onsets after segments 0–4 (4 breaths). Tails that fall into the
    // abstain band (confidence 0.5–0.85) are not reported. Expect at least 2 of the 4 smears.
    const onsets = SEGMENTS.slice(0, -1).map((s) => s.b * RATIO);
    const matched = onsets.filter((on) => leaks.some((l) => l.startS >= on - 0.1 && l.startS <= on + 0.2));
    assert.ok(matched.length >= 2, `matched ${matched.length} of ${onsets.length}: ${JSON.stringify(leaks)}`);
  });

  it("output-only pitch jump is reported as an unexplained pitch step near its time", () => {
    const o = Float32Array.from(clean);
    injectPitchJump(o);
    const steps = has(run("jump", o).findings, "unexplained_pitch_step") as Extract<Finding, { kind: "unexplained_pitch_step" }>[];
    assert.ok(steps.some((s) => Math.abs(s.timeS - 5.5 * RATIO) < 0.3), JSON.stringify(steps));
  });

  it("dropped voiced syllable is reported as a missed voiced span", () => {
    const o = Float32Array.from(clean);
    dropSyllable(o);
    const misses = has(run("drop", o).findings, "missed_voiced_span") as Extract<Finding, { kind: "missed_voiced_span" }>[];
    assert.ok(misses.some((m) => m.startS < 6.2 * RATIO && m.endS > 5.9 * RATIO), JSON.stringify(misses));
  });

  it("output-only 7 Hz warble is reported as unexplained modulation at about its rate and depth", () => {
    const o = Float32Array.from(clean);
    injectWarble(o);
    const mods = has(run("warble", o).findings, "unexplained_modulation") as Extract<Finding, { kind: "unexplained_modulation" }>[];
    assert.ok(mods.length === 1, JSON.stringify(run("warble", o).findings));
    assert.ok(Math.abs(mods[0]!.frequencyHz - 7) <= 0.5, `frequency ${mods[0]!.frequencyHz}`);
    assert.ok(mods[0]!.amplitudeCents >= 6, `amplitude ${mods[0]!.amplitudeCents}`);
  });

  it("abstains when the source has no confident voicing", () => {
    const noise = new Float32Array(10 * FS);
    const rnd = lcg(7);
    for (let i = 0; i < noise.length; i++) noise[i] = 0.1 * rnd();
    const r = compareVocalFidelity({ source: noise, output: noise, sampleRate: FS, ratio: 1, semitones: 0 });
    assert.equal(r.verdict, "abstain");
  });

  it("CLI runs end to end on WAV files and emits JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "vocal-fidelity-"));
    try {
      const wav = (x: Float32Array) => {
        const n = x.length;
        const b = Buffer.alloc(44 + n * 2);
        b.write("RIFF", 0);
        b.writeUInt32LE(36 + n * 2, 4);
        b.write("WAVE", 8);
        b.write("fmt ", 12);
        b.writeUInt32LE(16, 16);
        b.writeUInt16LE(1, 20);
        b.writeUInt16LE(1, 22);
        b.writeUInt32LE(FS, 24);
        b.writeUInt32LE(FS * 2, 28);
        b.writeUInt16LE(2, 32);
        b.writeUInt16LE(16, 34);
        b.write("data", 36);
        b.writeUInt32LE(n * 2, 40);
        for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i]! * 32767))), 44 + i * 2);
        return b;
      };
      const srcPath = join(dir, "source.wav");
      const outPath = join(dir, "rendered.wav");
      const o = Float32Array.from(clean);
      smearBreathOnsets(o);
      writeFileSync(srcPath, wav(source));
      writeFileSync(outPath, wav(o));
      const stdout = execFileSync(
        process.execPath,
        ["node_modules/tsx/dist/cli.mjs", "waveyard-vocal-fidelity-compare.ts", "--source", srcPath, "--output", outPath, "--ratio", String(RATIO), "--semitones", String(SEMITONES), "--json"],
        { cwd: join(import.meta.dirname, "."), encoding: "utf8" },
      );
      const report = JSON.parse(stdout);
      assert.equal(report.declared.ratio, RATIO);
      assert.ok(report.findings.some((f: Finding) => f.kind === "voicing_leak"));
      assert.equal(decodeWavMono(readFileSync(srcPath)).samples.length, source.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

