/**
 * Source-referenced vocal fidelity comparator (report-only).
 *
 * Maps are piecewise-linear in FRAMES. Knots are (sourceFrame, outputFrame) pairs that must start at (0,0),
 * have strictly increasing output frames, non-decreasing source frames (equal source = inserted gap), and end
 * exactly at the source and output lengths. Invalid or truncated maps throw; nothing is silently cut.
 * The legacy linear map (--ratio) is the two-knot map (0,0)→(srcLen, round(srcLen·ratio)), and must match the
 * output length exactly.
 *
 * Pitch: each segment is analysed with MATCHED TIME SUPPORT. The output window is W (40 ms); the source window is
 * W·(sourceSpan/outputSpan), so both analyses cover the same musical duration. A vibrato's analysis bias scales
 * with (slope × window); matching the windows makes the two biases equal, so the difference cancels instead of
 * reading as wobble.
 *
 * Expected output pitch = source pitch × 2^(semitones/12). Frames are never rejected because the output
 * disagrees with the source. Abstain is reported separately.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-vocal-fidelity-compare.ts --source a.wav --output b.wav \
 *       (--ratio <r> | --knots <knots.json>) [--semitones <n>] [--json]
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type State = "v" | "u" | "a";
export type Frame = { t: number; state: State; hz: number; rmsDb: number; conf: number };
export type Knot = { source: number; output: number };
export type Finding =
  | { kind: "unexplained_modulation"; frequencyHz: number; amplitudeCents: number }
  | { kind: "modulation_mismatch"; frequencyHz: number; outputCents: number; sourceCents: number }
  | { kind: "unexplained_pitch_step"; timeS: number; sizeCents: number }
  | { kind: "ambiguous_octave_step"; timeS: number; sizeCents: number }
  | { kind: "ambiguous_pitch_step"; timeS: number; sizeCents: number; reason: "weak_plateau" | "low_confidence"; persistence: number; matchedVoicing: number; minConfidence: number }
  | { kind: "missed_voiced_span"; startS: number; endS: number }
  | { kind: "voicing_leak"; startS: number; endS: number; leakEnergyDb: number }
  | { kind: "rest_energy_leak"; startS: number; endS: number; excessDb: number }
  | { kind: "boundary_timing"; medianOffsetMs: number; maxAbsOffsetMs: number };

export type Report = {
  declared: { semitones: number; knots: number; mapKind: "linear" | "piecewise" };
  durations: { sourceS: number; outputS: number };
  frames: { outputFrames: number; mappedFrames: number; gapFrames: number; uncoveredOutputFrames: number };
  coverage: { sourceVoicedFrames: number; highConfidencePairs: number; highConfidenceCoverage: number };
  abstainFraction: number;
  pitch: { pairs: number; meanSignedCents: number; rmsCents: number; medianAbsCents: number; p95AbsCents: number };
  restEnergyDeltaDb: number | null;
  /** Raw counts behind the pitch-step findings (candidates before clustering and classification). */
  pitchSteps: { candidates: number; clusters: number; corroborated: number; ambiguousOctave: number; ambiguousLowConfidence: number; transient: number };
  findings: Finding[];
  verdict: "abstain" | "findings" | "no_findings";
  limitations: string[];
};

// ---- maps ----------------------------------------------------------------------

export function validateKnots(knots: Knot[], sourceLength: number, outputLength: number): Knot[] {
  if (!Array.isArray(knots) || knots.length < 2) throw new Error("a map needs at least two knots");
  for (const k of knots) {
    if (!Number.isInteger(k.source) || !Number.isInteger(k.output) || k.source < 0 || k.output < 0) {
      throw new Error(`knot frames must be non-negative integers: ${JSON.stringify(k)}`);
    }
  }
  if (knots[0]!.source !== 0 || knots[0]!.output !== 0) throw new Error("first knot must be (0, 0)");
  for (let i = 1; i < knots.length; i++) {
    const a = knots[i - 1]!;
    const b = knots[i]!;
    if (b.output <= a.output) throw new Error(`output frames must strictly increase (knot ${i})`);
    if (b.source < a.source) throw new Error(`source frames must not decrease (knot ${i})`);
  }
  const last = knots[knots.length - 1]!;
  if (last.source !== sourceLength) throw new Error(`last knot source ${last.source} must equal source length ${sourceLength} (no silent truncation)`);
  if (last.output !== outputLength) throw new Error(`last knot output ${last.output} must equal output length ${outputLength} (no silent truncation)`);
  return knots;
}

export function legacyLinearKnots(sourceLength: number, outputLength: number, ratio: number): Knot[] {
  const expected = Math.round(sourceLength * ratio);
  if (outputLength !== expected) {
    throw new Error(`output has ${outputLength} frames; ratio ${ratio} implies ${expected}. Pass --knots for an explicit map.`);
  }
  return [{ source: 0, output: 0 }, { source: sourceLength, output: outputLength }];
}

// ---- WAV -----------------------------------------------------------------------

export function readWavMono(path: string): { sampleRate: number; samples: Float32Array } {
  return decodeWavMono(readFileSync(path));
}

export function decodeWavMono(buf: Buffer): { sampleRate: number; samples: Float32Array } {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a RIFF/WAVE file");
  let off = 12;
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === "fmt ") {
      let format = buf.readUInt16LE(body);
      if (format === 0xfffe) format = buf.readUInt16LE(body + 24);
      fmt = { format, channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === "data") {
      data = buf.subarray(body, Math.min(buf.length, body + size));
    }
    off = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error("missing fmt or data chunk");
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.length / (bytes * fmt.channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let acc = 0;
    for (let c = 0; c < fmt.channels; c++) {
      const p = (i * fmt.channels + c) * bytes;
      let v: number;
      if (fmt.format === 3 && fmt.bits === 32) v = data.readFloatLE(p);
      else if (fmt.bits === 16) v = data.readInt16LE(p) / 32768;
      else if (fmt.bits === 24) v = data.readIntLE(p, 3) / 8388608;
      else if (fmt.bits === 32) v = data.readInt32LE(p) / 2147483648;
      else throw new Error(`unsupported WAV format ${fmt.format}/${fmt.bits}`);
      acc += v;
    }
    samples[i] = acc / fmt.channels;
  }
  return { sampleRate: fmt.sampleRate, samples };
}

// ---- pitch and voicing -----------------------------------------------------------

/** YIN-style CMND tracker. Window and hop in seconds (matched support is set by the caller). */
export function analyse(x: Float32Array, sampleRate: number, winS: number, hopS: number): { frames: Frame[]; sr2: number; hopS: number } {
  const D = Math.max(1, Math.round(sampleRate / 16000));
  const n = Math.floor(x.length / D);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = 0; k < D; k++) acc += x[i * D + k]!;
    y[i] = acc / D;
  }
  const sr2 = sampleRate / D;
  const win = Math.max(16, Math.round(winS * sr2));
  const hop = Math.max(1, Math.round(hopS * sr2));
  const tauMin = Math.max(2, Math.floor(sr2 / 600));
  const tauMax = Math.ceil(sr2 / 60);
  const d = new Float64Array(tauMax + 1);
  const cm = new Float64Array(tauMax + 1);
  const frames: Frame[] = [];
  for (let s = 0; s + win + tauMax < n; s += hop) {
    let e = 0;
    for (let j = 0; j < win; j++) e += y[s + j]! * y[s + j]!;
    const rms = Math.sqrt(e / win);
    const t = (s + win / 2) / sr2;
    const rmsDb = 20 * Math.log10(Math.max(rms, 1e-9));
    if (rms < 1e-3) {
      frames.push({ t, state: "u", hz: NaN, rmsDb, conf: 0 });
      continue;
    }
    for (let tau = 1; tau <= tauMax; tau++) {
      let acc = 0;
      for (let j = 0; j < win; j++) {
        const df = y[s + j]! - y[s + j + tau]!;
        acc += df * df;
      }
      d[tau] = acc;
    }
    let running = 0;
    cm[0] = 1;
    for (let tau = 1; tau <= tauMax; tau++) {
      running += d[tau]!;
      cm[tau] = running > 0 ? (d[tau]! * tau) / running : 1;
    }
    let best = -1;
    for (let tau = tauMin; tau < tauMax; tau++) {
      if (cm[tau]! < 0.15) {
        while (tau + 1 < tauMax && cm[tau + 1]! < cm[tau]!) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) {
      best = tauMin;
      for (let tau = tauMin; tau < tauMax; tau++) if (cm[tau]! < cm[best]!) best = tau;
    }
    const conf = 1 - cm[best]!;
    const a = cm[best - 1] ?? cm[best]!;
    const b = cm[best]!;
    const c = cm[best + 1] ?? cm[best]!;
    const den = a - 2 * b + c;
    const shift = Math.abs(den) > 1e-12 ? (0.5 * (a - c)) / den : 0;
    const tauRefined = best + Math.max(-0.5, Math.min(0.5, shift));
    const state: State = conf >= 0.85 ? "v" : conf <= 0.5 ? "u" : "a";
    frames.push({ t, state, hz: state === "v" ? sr2 / tauRefined : NaN, rmsDb, conf });
  }
  return { frames, sr2, hopS: hop / sr2 };
}

// ---- comparison ------------------------------------------------------------------

const WIN_S = 0.04;
const HOP_S = 0.01;

type Mapped = { t: number; s: Frame; o: Frame; segment: number };

function runs(flags: boolean[], times: number[], minS: number, hopS: number): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= flags.length; i++) {
    const on = i < flags.length && flags[i];
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const endT = times[i - 1]! + hopS;
      if (endT - times[start]! >= minS) out.push([times[start]!, endT]);
      start = -1;
    }
  }
  return out;
}

function lsqAmplitude(ts: number[], ys: number[], hz: number): number {
  const w = 2 * Math.PI * hz;
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const v = [0, 0, 0];
  for (let i = 0; i < ts.length; i++) {
    const row = [Math.sin(w * ts[i]!), Math.cos(w * ts[i]!), 1];
    for (let a = 0; a < 3; a++) {
      v[a]! += row[a]! * ys[i]!;
      for (let b = 0; b < 3; b++) m[a]![b]! += row[a]! * row[b]!;
    }
  }
  const det = (k: number[][]) =>
    k[0]![0]! * (k[1]![1]! * k[2]![2]! - k[1]![2]! * k[2]![1]!) -
    k[0]![1]! * (k[1]![0]! * k[2]![2]! - k[1]![2]! * k[2]![0]!) +
    k[0]![2]! * (k[1]![0]! * k[2]![1]! - k[1]![1]! * k[2]![0]!);
  const D = det(m);
  if (Math.abs(D) < 1e-12) return 0;
  const col = (c: number) => m.map((row, r) => row.map((x, k) => (k === c ? v[r]! : x)));
  return Math.hypot(det(col(0)) / D, det(col(1)) / D);
}

function detrend(ts: number[], ys: number[]): number[] {
  return ys.map((y, i) => {
    let acc = 0;
    let n = 0;
    for (let j = i; j >= 0 && ts[i]! - ts[j]! <= 0.25; j--) { acc += ys[j]!; n++; }
    for (let j = i + 1; j < ys.length && ts[j]! - ts[i]! <= 0.25; j++) { acc += ys[j]!; n++; }
    return y - acc / n;
  });
}

export function compareVocalFidelity(args: {
  source: Float32Array;
  output: Float32Array;
  sampleRate: number;
  knots: Knot[];
  semitones: number;
  /** true (default): source window scales with the local ratio. false: fixed window (calibration comparison only). */
  matchedSupport?: boolean;
}): Report {
  const { sampleRate: sr, semitones } = args;
  const matched = args.matchedSupport !== false;
  const knots = validateKnots(args.knots, args.source.length, args.output.length);
  const mapKind = knots.length === 2 ? "linear" : "piecewise";

  // Per segment: analyse output and source with matched time support.
  const mapped: Mapped[] = [];
  let gapFrames = 0;
  let outputFrames = 0;
  let uncovered = 0;
  for (let k = 0; k < knots.length - 1; k++) {
    const a = knots[k]!;
    const b = knots[k + 1]!;
    const oLen = b.output - a.output;
    const sLen = b.source - a.source;
    const outSeg = args.output.subarray(a.output, b.output);
    const outA = analyse(outSeg, sr, WIN_S, HOP_S);
    outputFrames += outA.frames.length;
    if (sLen === 0) {
      // Inserted gap: the source holds one point. No pitch comparison; counted separately.
      gapFrames += outA.frames.length;
      uncovered += Math.max(0, oLen - outA.frames.length * Math.round(HOP_S * sr));
      continue;
    }
    const ratioLocal = sLen / oLen;
    const srcSeg = args.source.subarray(a.source, b.source);
    const srcA = matched ? analyse(srcSeg, sr, WIN_S * ratioLocal, HOP_S * ratioLocal) : analyse(srcSeg, sr, WIN_S, HOP_S);
    if (srcA.frames.length === 0 || outA.frames.length === 0) {
      uncovered += oLen;
      continue;
    }
    const srcHopLocal = srcA.hopS;
    const srcFirst = srcA.frames[0]!.t;
    for (const o of outA.frames) {
      const tOutLocal = o.t;
      const tSrcLocal = tOutLocal * ratioLocal;
      const fi = (tSrcLocal - srcFirst) / srcHopLocal;
      const i = Math.round(fi);
      if (i < 0 || i >= srcA.frames.length) {
        uncovered++;
        continue;
      }
      const i0 = Math.floor(fi);
      let s = srcA.frames[i]!;
      if (i0 >= 0 && i0 + 1 < srcA.frames.length && srcA.frames[i0]!.state === "v" && srcA.frames[i0 + 1]!.state === "v") {
        const w = fi - i0;
        s = { ...s, hz: Math.pow(srcA.frames[i0]!.hz, 1 - w) * Math.pow(srcA.frames[i0 + 1]!.hz, w) };
      }
      mapped.push({ t: (a.output + tOutLocal * sr) / sr, s, o: { ...o, t: (a.output + tOutLocal * sr) / sr }, segment: k });
    }
  }

  const hopS = HOP_S;
  let abstain = 0;
  let srcVoiced = 0;
  const pairTimes: number[] = [];
  const pairErr: number[] = [];
  const pairSrcCents: number[] = [];
  for (const m of mapped) {
    if (m.s.state === "a" || m.o.state === "a") abstain++;
    if (m.s.state === "v") srcVoiced++;
    if (m.s.state === "v" && m.o.state === "v") {
      pairTimes.push(m.t);
      pairErr.push(1200 * Math.log2(m.o.hz / (m.s.hz * Math.pow(2, semitones / 12))));
      pairSrcCents.push(1200 * Math.log2(m.s.hz));
    }
  }
  const absErr = pairErr.map(Math.abs).sort((a, b) => a - b);
  const meanSigned = mean(pairErr);
  const rms = Math.sqrt(pairErr.reduce((a, b) => a + b * b, 0) / Math.max(1, pairErr.length));
  const pct = (p: number) => (absErr.length ? absErr[Math.min(absErr.length - 1, Math.floor(p * absErr.length))]! : NaN);

  const findings: Finding[] = [];

  if (pairTimes.length > 50) {
    const dev = detrend(pairTimes, pairErr);
    const srcDev = detrend(pairTimes, pairSrcCents);
    const amps: { f: number; a: number; s: number }[] = [];
    for (let f = 3; f <= 15.001; f += 0.25) amps.push({ f, a: lsqAmplitude(pairTimes, dev, f), s: lsqAmplitude(pairTimes, srcDev, f) });
    const sorted = amps.map((x) => x.a).sort((a, b) => a - b);
    const floor = sorted[Math.floor(sorted.length / 2)]!;
    // A 0.25 Hz grid misses components over a 20–40 s record (resolution ≈ 1/duration). Refine the coarse peak.
    const coarse = amps.reduce((best, x) => (x.a > best.a ? x : best));
    let peak = coarse;
    for (let f = coarse.f - 0.25; f <= coarse.f + 0.25 + 1e-9; f += 0.01) {
      const a = lsqAmplitude(pairTimes, dev, f);
      if (a > peak.a) peak = { f: Math.round(f * 100) / 100, a, s: lsqAmplitude(pairTimes, srcDev, f) };
    }
    if (peak.a >= Math.max(3, 4 * floor)) {
      if (peak.s < 1.5) findings.push({ kind: "unexplained_modulation", frequencyHz: peak.f, amplitudeCents: round(peak.a, 2) });
      else findings.push({ kind: "modulation_mismatch", frequencyHz: peak.f, outputCents: round(peak.a, 2), sourceCents: round(peak.s, 2) });
    }
  }

  // Pitch steps. Raw candidates use the same mean-difference test as before, computed with prefix sums and
  // binary search (O(n log n); the old per-pair filter was O(n²)). Candidates are then clustered and each
  // cluster is classified on robust medians, persistence, matched voicing and per-side confidence.
  const outTimes = mapped.map((m) => m.t);
  const pitchSteps = classifyPitchSteps({ pairTimes, pairErr, mappedTimes: outTimes, mapped });
  for (const f of pitchSteps.findings) findings.push(f);

  const missFlags = mapped.map((m) => m.s.state === "v" && m.o.state === "u");
  for (const [a, b] of runs(missFlags, outTimes, 0.08, hopS)) findings.push({ kind: "missed_voiced_span", startS: round(a, 3), endS: round(b, 3) });

  // Voicing leakage: source confidently unvoiced, output confidently voiced for ≥ 60 ms.
  const leakFlags = mapped.map((m) => m.s.state === "u" && m.o.state === "v");
  for (const [a, b] of runs(leakFlags, outTimes, 0.06, hopS)) {
    const inSpan = mapped.filter((m) => m.t >= a && m.t < b);
    const leakDb = 10 * Math.log10(mean(inSpan.map((m) => Math.pow(10, m.o.rmsDb / 10))) / mean(inSpan.map((m) => Math.pow(10, m.s.rmsDb / 10))));
    findings.push({ kind: "voicing_leak", startS: round(a, 3), endS: round(b, 3), leakEnergyDb: round(leakDb, 1) });
  }

  // Rest energy leakage, independent of voicing: source-rest frames where output is more than 6 dB louder, ≥ 30 ms.
  const restExcess = mapped.map((m) => m.s.state === "u" && m.o.rmsDb - m.s.rmsDb > 6);
  for (const [a, b] of runs(restExcess, outTimes, 0.03, hopS)) {
    const span = mapped.filter((m) => m.t >= a && m.t < b && m.s.state === "u");
    findings.push({ kind: "rest_energy_leak", startS: round(a, 3), endS: round(b, 3), excessDb: round(median(span.map((m) => m.o.rmsDb - m.s.rmsDb)), 1) });
  }

  const restPairs = mapped.filter((m) => m.s.state === "u");
  const restEnergyDeltaDb = restPairs.length > 20 ? round(median(restPairs.map((m) => m.o.rmsDb)) - median(restPairs.map((m) => m.s.rmsDb)), 2) : null;

  const srcEdges = transitions(mapped.map((m) => m.s.state), outTimes);
  const outEdges = transitions(mapped.map((m) => m.o.state), outTimes);
  const offsets: number[] = [];
  for (const e of srcEdges) {
    const cands = outEdges.filter((o) => o.dir === e.dir && Math.abs(o.t - e.t) <= 0.2);
    if (cands.length === 0) continue;
    const nearest = cands.reduce((a, b) => (Math.abs(b.t - e.t) < Math.abs(a.t - e.t) ? b : a));
    offsets.push(nearest.t - e.t);
  }
  if (offsets.length >= 3) {
    const med = median(offsets);
    const maxAbs = Math.max(...offsets.map(Math.abs));
    if (Math.abs(med) > 0.04) findings.push({ kind: "boundary_timing", medianOffsetMs: round(med * 1000, 1), maxAbsOffsetMs: round(maxAbs * 1000, 1) });
  }

  const highConfidenceCoverage = srcVoiced > 0 ? pairTimes.length / srcVoiced : 0;
  const abstainFraction = mapped.length ? abstain / mapped.length : 1;
  const verdict: Report["verdict"] = highConfidenceCoverage < 0.5 || abstainFraction > 0.5 ? "abstain" : findings.length ? "findings" : "no_findings";

  return {
    declared: { semitones, knots: knots.length, mapKind },
    durations: { sourceS: round(args.source.length / sr, 3), outputS: round(args.output.length / sr, 3) },
    frames: { outputFrames, mappedFrames: mapped.length, gapFrames, uncoveredOutputFrames: uncovered },
    coverage: { sourceVoicedFrames: srcVoiced, highConfidencePairs: pairTimes.length, highConfidenceCoverage: round(highConfidenceCoverage, 3) },
    abstainFraction: round(abstainFraction, 3),
    pitch: { pairs: pairTimes.length, meanSignedCents: round(meanSigned, 2), rmsCents: round(rms, 2), medianAbsCents: round(pct(0.5), 2), p95AbsCents: round(pct(0.95), 2) },
    restEnergyDeltaDb,
    pitchSteps: pitchSteps.counts,
    findings,
    verdict,
    limitations: [
      "pitch error is not calibrated for absolute accuracy; see the calibration controls in the test file",
      "report-only: findings are deviations from the declared map, not quality; intentional delivery and defects can look identical",
      "analysis on a decimated mono mix; very high harmonics and stereo image are not tracked",
      "abstain-band breath tails are not reported as voicing leaks (rest energy leakage is reported independently)",
    ],
  };
}

// ---- pitch steps --------------------------------------------------------------------

const STEP_MIN_CENTS = 40; // raw candidate threshold (mean difference), unchanged from the original detector
const STEP_PERSIST_MIN = 0.8;
const STEP_MATCHED_MIN = 0.8; // pairs / mapped frames in each window
const STEP_CONF_MIN = 0.9; // median per-side confidence in the after window, each side on its own
const STEP_WEAK_MIN = 0.6; // plateau persistence in [0.6, 0.8): a real level change under vibrato-scale error, reported as ambiguous
const STEP_OCTAVE_TOL = 60;
const STEP_MIN_PAIRS = 15; // at 10 ms hop, about 150 ms per window
const STEP_CLUSTER_S = 0.2;

/** First index with a[i] >= x (a sorted ascending). */
function lowerBound(a: number[], x: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m]! < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** First index with a[i] > x (a sorted ascending). */
function upperBound(a: number[], x: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m]! <= x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

function classifyPitchSteps(args: { pairTimes: number[]; pairErr: number[]; mappedTimes: number[]; mapped: Mapped[] }): {
  findings: Finding[];
  counts: Report["pitchSteps"];
} {
  const { pairTimes, pairErr, mappedTimes, mapped } = args;
  const n = pairTimes.length;
  // pairTimes is non-decreasing (segments and frames are visited in time order), so bounds are valid.
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + pairErr[i]!;

  // Raw candidates: before window [t-0.3, t-0.05), after window (t+0.05, t+0.3]; |mean difference| >= threshold.
  const raw: { i: number; t: number; size: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = pairTimes[i]!;
    const b0 = lowerBound(pairTimes, t - 0.3);
    const b1 = lowerBound(pairTimes, t - 0.05);
    const a0 = upperBound(pairTimes, t + 0.05);
    const a1 = upperBound(pairTimes, t + 0.3);
    if (b1 - b0 < 5 || a1 - a0 < 5) continue;
    const size = (prefix[a1]! - prefix[a0]!) / (a1 - a0) - (prefix[b1]! - prefix[b0]!) / (b1 - b0);
    if (Math.abs(size) >= STEP_MIN_CENTS) raw.push({ i, t, size });
  }

  // Cluster candidates within STEP_CLUSTER_S of the previous candidate of the same sign. The two edges of a
  // plateau (up, then down) have opposite signs and must stay separate events.
  const clusters: (typeof raw)[] = [];
  const lastBySign: { up?: (typeof raw); down?: (typeof raw) } = {};
  for (const c of raw) {
    const key = c.size > 0 ? "up" : "down";
    const last = lastBySign[key];
    if (last && c.t - last[last.length - 1]!.t < STEP_CLUSTER_S) last.push(c);
    else {
      const fresh = [c];
      clusters.push(fresh);
      lastBySign[key] = fresh;
    }
  }

  const counts: Report["pitchSteps"] = { candidates: raw.length, clusters: clusters.length, corroborated: 0, ambiguousOctave: 0, ambiguousLowConfidence: 0, transient: 0 };
  // ambiguousLowConfidence counts both weak-plateau and low-confidence ambiguous steps.
  const findings: Finding[] = [];
  const rank = { corroborated: 3, ambiguous_octave: 2, ambiguous_low_confidence: 1, ambiguous_weak_plateau: 1, transient: 0 } as const;

  for (const cluster of clusters) {
    let best: { cls: keyof typeof rank; t: number; robust: number; score: number; matched: number; conf: number; reason?: "weak_plateau" | "low_confidence" } | null = null;
    for (const c of cluster) {
      const r = classifyOne(c.i);
      if (!best || rank[r.cls] > rank[best.cls] || (rank[r.cls] === rank[best.cls] && (r.score > best.score || (r.score === best.score && Math.abs(r.robust) > Math.abs(best.robust))))) best = { ...r, t: c.t };
    }
    const b = best!;
    if (b.cls === "corroborated") {
      counts.corroborated++;
      findings.push({ kind: "unexplained_pitch_step", timeS: round(b.t, 3), sizeCents: round(b.robust, 1) });
    } else if (b.cls === "ambiguous_octave") {
      counts.ambiguousOctave++;
      findings.push({ kind: "ambiguous_octave_step", timeS: round(b.t, 3), sizeCents: round(b.robust, 1) });
    } else if (b.cls === "ambiguous_low_confidence" || b.cls === "ambiguous_weak_plateau") {
      counts.ambiguousLowConfidence++;
      findings.push({ kind: "ambiguous_pitch_step", timeS: round(b.t, 3), sizeCents: round(b.robust, 1), reason: b.reason!, persistence: round(b.score, 3), matchedVoicing: round(b.matched, 3), minConfidence: round(b.conf, 3) });
    } else {
      counts.transient++;
    }
  }

  function classifyOne(i: number): { cls: "corroborated" | "ambiguous_octave" | "ambiguous_low_confidence" | "ambiguous_weak_plateau" | "transient"; score: number; robust: number; matched: number; conf: number; reason?: "weak_plateau" | "low_confidence" } {
    const t = pairTimes[i]!;
    const b0 = lowerBound(pairTimes, t - 0.3);
    const b1 = lowerBound(pairTimes, t - 0.05);
    const a0 = upperBound(pairTimes, t + 0.05);
    const a1 = upperBound(pairTimes, t + 0.3);
    const none = { score: 0, robust: 0, matched: 0, conf: 0 };
    if (b1 - b0 < STEP_MIN_PAIRS || a1 - a0 < STEP_MIN_PAIRS) return { cls: "transient", ...none };
    const eB = pairErr.slice(b0, b1);
    const eA = pairErr.slice(a0, a1);
    const mB = median(eB);
    const mA = median(eA);
    // Persistence (plateau) test: pairs in the after window must lie on the after side of the midpoint between the
    // two window medians, and the before window on its side. Vibrato up to about half the step still passes; a
    // ramp or a spike does not. This scales with the step, so no fixed tolerance is needed.
    const robust = mA - mB;
    const sgn = robust >= 0 ? 1 : -1;
    const mid = (mA + mB) / 2;
    const onSide = (xs: number[], side: 1 | -1) => xs.filter((x) => side * sgn * (x - mid) > 0).length / xs.length;
    const score = Math.min(onSide(eA, 1), onSide(eB, -1));
    if (score < STEP_WEAK_MIN || Math.abs(robust) < STEP_MIN_CENTS) return { cls: "transient", score, robust, matched: 0, conf: 0 };
    if (score < STEP_PERSIST_MIN) return { cls: "ambiguous_weak_plateau", score, robust, matched: 0, conf: 0, reason: "weak_plateau" };
    const mb0 = lowerBound(mappedTimes, t - 0.3);
    const mb1 = lowerBound(mappedTimes, t - 0.05);
    const ma0 = upperBound(mappedTimes, t + 0.05);
    const ma1 = upperBound(mappedTimes, t + 0.3);
    const matched = Math.min((b1 - b0) / Math.max(1, mb1 - mb0), (a1 - a0) / Math.max(1, ma1 - ma0));
    // Per-side confidence, each side on its own (not judged against the other side).
    const confS = median(mapped.slice(ma0, ma1).map((m) => m.s.conf));
    const confO = median(mapped.slice(ma0, ma1).map((m) => m.o.conf));
    const conf = Math.min(confS, confO);
    const octave = [1, 2].some((k) => Math.abs(Math.abs(robust) - 1200 * k) <= STEP_OCTAVE_TOL);
    let cls: "corroborated" | "ambiguous_octave" | "ambiguous_low_confidence";
    if (octave) cls = "ambiguous_octave";
    else if (matched < STEP_MATCHED_MIN || !(conf >= STEP_CONF_MIN)) cls = "ambiguous_low_confidence";
    else cls = "corroborated";
    const reason = cls === "ambiguous_low_confidence" ? "low_confidence" : undefined;
    return { cls, score, robust, matched, conf, reason };
  }

  return { findings, counts };
}

function transitions(states: State[], times: number[]): { t: number; dir: "vu" | "uv" }[] {
  const out: { t: number; dir: "vu" | "uv" }[] = [];
  for (let i = 1; i < states.length; i++) {
    const a = states[i - 1];
    const b = states[i];
    if (a === "v" && b === "u") out.push({ t: times[i]!, dir: "vu" });
    if (a === "u" && b === "v") out.push({ t: times[i]!, dir: "uv" });
  }
  return out;
}
function mean(xs: number[]) {
  return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
}
function median(xs: number[]) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}
function round(v: number, d: number) {
  return Math.round(v * 10 ** d) / 10 ** d;
}

// ---- CLI ---------------------------------------------------------------------------

export function main(argv: string[]) {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const src = get("--source");
  const out = get("--output");
  const ratioArg = get("--ratio");
  const knotsPath = get("--knots");
  const semitones = Number(get("--semitones") ?? "0");
  if (!src || !out || (!ratioArg && !knotsPath) || (ratioArg && knotsPath)) {
    console.error("usage: --source <wav> --output <wav> (--ratio <r> | --knots <knots.json>) [--semitones <n>] [--json]");
    process.exit(2);
  }
  const a = readWavMono(src);
  const b = readWavMono(out);
  if (a.sampleRate !== b.sampleRate) {
    console.error(`sample rates differ: ${a.sampleRate} vs ${b.sampleRate}; resample first`);
    process.exit(2);
  }
  let knots: Knot[];
  if (knotsPath) {
    const parsed = JSON.parse(readFileSync(knotsPath, "utf8"));
    knots = (Array.isArray(parsed) ? parsed : parsed.knots) as Knot[];
  } else {
    knots = legacyLinearKnots(a.samples.length, b.samples.length, Number(ratioArg));
  }
  const report = compareVocalFidelity({ source: a.samples, output: b.samples, sampleRate: a.sampleRate, knots, semitones });
  if (argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`verdict: ${report.verdict}  (report-only, not a quality score)`);
    console.log(`coverage ${report.coverage.highConfidenceCoverage}  abstain ${report.abstainFraction}  pitch mean ${report.pitch.meanSignedCents} c, rms ${report.pitch.rmsCents} c  rest Δ ${report.restEnergyDeltaDb} dB  uncovered ${report.frames.uncoveredOutputFrames} frames`);
    for (const f of report.findings) console.log("  " + JSON.stringify(f));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
