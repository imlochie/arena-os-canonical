/**
 * Source-referenced vocal fidelity comparator (report-only).
 *
 * Compares a source WAV with a rendered WAV on the DECLARED time/pitch map:
 *   output time t_o corresponds to source time t_o / ratio;
 *   expected output pitch = source pitch × 2^(semitones / 12).
 * No analytic ground truth is used. Each side is tracked independently (YIN on a decimated mono mix).
 * A frame is kept or labelled only from its OWN side's confidence. Frames are never rejected because
 * the output disagrees with the source; disagreement is reported as a finding.
 *
 * Frame states per side: voiced (confidence ≥ 0.85), unvoiced (≤ 0.50 or silent), abstain (between).
 * Abstain is reported separately and is never counted as voiced or unvoiced.
 *
 * Output is a report, not a quality score. Findings describe deviations from the declared map and the
 * source, which can be either intentional delivery or a defect. The report cannot tell them apart.
 *
 *   node node_modules/tsx/dist/cli.mjs waveyard-vocal-fidelity-compare.ts \
 *     --source source.wav --output rendered.wav --ratio 1.25 --semitones 2 [--json]
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export type State = "v" | "u" | "a";
export type Frame = { t: number; state: State; hz: number; rmsDb: number };
export type Finding =
  | { kind: "unexplained_modulation"; frequencyHz: number; amplitudeCents: number }
  | { kind: "modulation_mismatch"; frequencyHz: number; outputCents: number; sourceCents: number }
  | { kind: "unexplained_pitch_step"; timeS: number; sizeCents: number }
  | { kind: "missed_voiced_span"; startS: number; endS: number }
  | { kind: "voicing_leak"; startS: number; endS: number; leakEnergyDb: number }
  | { kind: "boundary_timing"; medianOffsetMs: number; maxAbsOffsetMs: number };

export type Report = {
  declared: { ratio: number; semitones: number };
  durations: { sourceS: number; outputS: number; expectedOutputS: number };
  coverage: { sourceVoicedFrames: number; highConfidencePairs: number; highConfidenceCoverage: number };
  abstainFraction: number;
  pitch: { pairs: number; rmsCents: number; medianAbsCents: number; p95AbsCents: number };
  restEnergyDeltaDb: number | null;
  findings: Finding[];
  verdict: "abstain" | "findings" | "no_findings";
  limitations: string[];
};

// ---- WAV ----------------------------------------------------------------------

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

// ---- pitch and voicing ---------------------------------------------------------

/** YIN-style CMND tracker on a decimated mono signal, 40 ms frames, 10 ms hop. */
export function analyse(x: Float32Array, sampleRate: number): { frames: Frame[]; sr2: number; hopS: number } {
  const D = Math.max(1, Math.round(sampleRate / 16000));
  const n = Math.floor(x.length / D);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = 0; k < D; k++) acc += x[i * D + k]!;
    y[i] = acc / D;
  }
  const sr2 = sampleRate / D;
  const win = Math.round(0.04 * sr2);
  const hop = Math.round(0.01 * sr2);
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
      frames.push({ t, state: "u", hz: NaN, rmsDb });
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
    frames.push({ t, state, hz: state === "v" ? sr2 / tauRefined : NaN, rmsDb });
  }
  return { frames, sr2, hopS: hop / sr2 };
}

// ---- comparison ----------------------------------------------------------------

function nearestIndex(frames: Frame[], t: number, hopS: number): number {
  const i = Math.round((t - frames[0]!.t) / hopS);
  return i < 0 || i >= frames.length ? -1 : i;
}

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

/** Subtract a local mean over ±0.25 s so slow intentional movement (glides, steps) is not read as modulation. */
function detrend(ts: number[], ys: number[]): number[] {
  return ys.map((y, i) => {
    let acc = 0;
    let n = 0;
    for (let j = i; j >= 0 && ts[i]! - ts[j]! <= 0.25; j--) { acc += ys[j]!; n++; }
    for (let j = i + 1; j < ys.length && ts[j]! - ts[i]! <= 0.25; j++) { acc += ys[j]!; n++; }
    return y - acc / n;
  });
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
  // 3×3 solve by Cramer's rule.
  const det = (k: number[][]) =>
    k[0]![0]! * (k[1]![1]! * k[2]![2]! - k[1]![2]! * k[2]![1]!) -
    k[0]![1]! * (k[1]![0]! * k[2]![2]! - k[1]![2]! * k[2]![0]!) +
    k[0]![2]! * (k[1]![0]! * k[2]![1]! - k[1]![1]! * k[2]![0]!);
  const D = det(m);
  if (Math.abs(D) < 1e-12) return 0;
  const col = (c: number) => m.map((row, r) => row.map((x, k) => (k === c ? v[r]! : x)));
  const a = det(col(0)) / D;
  const b = det(col(1)) / D;
  return Math.hypot(a, b);
}

export function compareVocalFidelity(args: {
  source: Float32Array;
  output: Float32Array;
  sampleRate: number;
  ratio: number;
  semitones: number;
}): Report {
  const { sampleRate, ratio, semitones } = args;
  const src = analyse(args.source, sampleRate);
  const out = analyse(args.output, sampleRate);
  const hopS = src.hopS;
  const sf = src.frames;
  const of = out.frames;
  const limitations: string[] = [
    "linear map only: one ratio and one semitone shift for the whole file",
    "report-only: findings are deviations, not quality; intentional delivery and defects can look identical",
    "analysis at a decimated mono mix; very high harmonics and stereo image are not tracked",
  ];

  // Map each output frame onto the source timeline through the declared ratio.
  const mapped: { t: number; s: Frame; o: Frame }[] = [];
  for (const o of of) {
    const ts = o.t / ratio;
    const i = nearestIndex(sf, ts, hopS);
    if (i < 0) continue;
    // Source pitch at the exact mapped time: interpolate in log-frequency when both neighbours are voiced.
    // Labels still come from the nearest frame's own confidence, so nothing is rejected by agreement.
    const fi = (ts - sf[0]!.t) / hopS;
    const i0 = Math.floor(fi);
    let s = sf[i]!;
    if (i0 >= 0 && i0 + 1 < sf.length && sf[i0]!.state === "v" && sf[i0 + 1]!.state === "v") {
      const w = fi - i0;
      const hz = Math.pow(sf[i0]!.hz, 1 - w) * Math.pow(sf[i0 + 1]!.hz, w);
      s = { ...s, hz };
    }
    mapped.push({ t: o.t, s, o });
  }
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
  const rms = Math.sqrt(pairErr.reduce((a, b) => a + b * b, 0) / Math.max(1, pairErr.length));
  const pct = (p: number) => (absErr.length ? absErr[Math.min(absErr.length - 1, Math.floor(p * absErr.length))]! : NaN);

  const findings: Finding[] = [];

  // Modulation of the deviation from the declared map, detrended (0.5 s), scanned over 3–15 Hz. The source's own
  // modulation at the same frequency decides the label: where the source is steady, output modulation is
  // unexplained; where the source is modulated, a difference is a mismatch with the intentional modulation.
  if (pairTimes.length > 50) {
    const dev = detrend(pairTimes, pairErr);
    const srcDev = detrend(pairTimes, pairSrcCents);
    const amps: { f: number; a: number; s: number }[] = [];
    for (let f = 3; f <= 15.001; f += 0.25) amps.push({ f, a: lsqAmplitude(pairTimes, dev, f), s: lsqAmplitude(pairTimes, srcDev, f) });
    const sorted = amps.map((x) => x.a).sort((a, b) => a - b);
    const floor = sorted[Math.floor(sorted.length / 2)]!;
    const peak = amps.reduce((best, x) => (x.a > best.a ? x : best));
    if (peak.a >= Math.max(3, 4 * floor)) {
      if (peak.s < 1.5) findings.push({ kind: "unexplained_modulation", frequencyHz: peak.f, amplitudeCents: round(peak.a, 2) });
      else findings.push({ kind: "modulation_mismatch", frequencyHz: peak.f, outputCents: round(peak.a, 2), sourceCents: round(peak.s, 2) });
    }
  }

  // Unexplained pitch step: deviation mean changes by ≥ 40 c across a point (windows ±0.05–0.3 s).
  const steps: { t: number; size: number }[] = [];
  for (let k = 0; k < pairTimes.length; k++) {
    const t = pairTimes[k]!;
    const before = pairErr.filter((_, j) => pairTimes[j]! >= t - 0.3 && pairTimes[j]! < t - 0.05);
    const after = pairErr.filter((_, j) => pairTimes[j]! > t + 0.05 && pairTimes[j]! <= t + 0.3);
    if (before.length < 5 || after.length < 5) continue;
    const size = mean(after) - mean(before);
    if (Math.abs(size) >= 40) steps.push({ t, size });
  }
  for (const s of steps) {
    const last = findings.filter((f) => f.kind === "unexplained_pitch_step").at(-1) as { timeS: number } | undefined;
    if (last && s.t - last.timeS < 0.2) continue;
    findings.push({ kind: "unexplained_pitch_step", timeS: round(s.t, 3), sizeCents: round(steps.find((x) => x.t === s.t)!.size, 1) });
  }

  // Missed voiced spans: source confidently voiced, output confidently unvoiced.
  const missFlags = mapped.map((m) => m.s.state === "v" && m.o.state === "u");
  for (const [a, b] of runs(missFlags, mapped.map((m) => m.t), 0.08, hopS)) findings.push({ kind: "missed_voiced_span", startS: round(a, 3), endS: round(b, 3) });

  // Voicing leakage: source confidently unvoiced, output confidently voiced (breath smear).
  const leakFlags = mapped.map((m) => m.s.state === "u" && m.o.state === "v");
  for (const [a, b] of runs(leakFlags, mapped.map((m) => m.t), 0.06, hopS)) {
    const inSpan = mapped.filter((m) => m.t >= a && m.t < b);
    const leakDb = 10 * Math.log10(mean(inSpan.map((m) => Math.pow(10, m.o.rmsDb / 10))) / mean(inSpan.map((m) => Math.pow(10, m.s.rmsDb / 10))));
    findings.push({ kind: "voicing_leak", startS: round(a, 3), endS: round(b, 3), leakEnergyDb: round(leakDb, 1) });
  }

  // Rest energy: median output level minus median source level over source-unvoiced frames.
  const restPairs = mapped.filter((m) => m.s.state === "u");
  const restEnergyDeltaDb = restPairs.length > 20 ? round(median(restPairs.map((m) => m.o.rmsDb)) - median(restPairs.map((m) => m.s.rmsDb)), 2) : null;

  // Boundary timing: source voiced↔unvoiced transitions against output transitions of the same direction.
  const srcEdges = transitions(mapped.map((m) => m.s.state), mapped.map((m) => m.t));
  const outEdges = transitions(mapped.map((m) => m.o.state), mapped.map((m) => m.t));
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
    declared: { ratio, semitones },
    durations: { sourceS: round(args.source.length / sampleRate, 3), outputS: round(args.output.length / sampleRate, 3), expectedOutputS: round((args.source.length / sampleRate) * ratio, 3) },
    coverage: { sourceVoicedFrames: srcVoiced, highConfidencePairs: pairTimes.length, highConfidenceCoverage: round(highConfidenceCoverage, 3) },
    abstainFraction: round(abstainFraction, 3),
    pitch: { pairs: pairTimes.length, rmsCents: round(rms, 2), medianAbsCents: round(pct(0.5), 2), p95AbsCents: round(pct(0.95), 2) },
    restEnergyDeltaDb,
    findings,
    verdict,
    limitations,
  };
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

// ---- CLI -------------------------------------------------------------------------

function main(argv: string[]) {
  const get = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const src = get("--source");
  const out = get("--output");
  const ratio = Number(get("--ratio") ?? "1");
  const semitones = Number(get("--semitones") ?? "0");
  if (!src || !out || !(ratio > 0)) {
    console.error("usage: --source <wav> --output <wav> --ratio <output/source length> [--semitones <n>] [--json]");
    process.exit(2);
  }
  const a = readWavMono(src);
  const b = readWavMono(out);
  if (a.sampleRate !== b.sampleRate) {
    console.error(`sample rates differ: ${a.sampleRate} vs ${b.sampleRate}; resample first`);
    process.exit(2);
  }
  const report = compareVocalFidelity({ source: a.samples, output: b.samples, sampleRate: a.sampleRate, ratio, semitones });
  if (argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`verdict: ${report.verdict}  (report-only, not a quality score)`);
    console.log(`coverage ${report.coverage.highConfidenceCoverage}  abstain ${report.abstainFraction}  pitch rms ${report.pitch.rmsCents} c  rest Δ ${report.restEnergyDeltaDb} dB`);
    for (const f of report.findings) console.log("  " + JSON.stringify(f));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
