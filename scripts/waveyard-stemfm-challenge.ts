/**
 * Waveyard vs Stem.fm Head-to-Head Challenge
 *
 * Source pair (user-supplied, authorized WAVs):
 *   1. Radiohead — "Weird Fishes/Arpeggi" (excerpt 135..165 s)
 *   2. Tame Impala — "Let It Happen (Soulwax Remix)" (excerpt 330..360 s)
 *
 * Evaluates every dimension requested by the user:
 *   - 4-stem separation overall fidelity
 *   - Instant Restore (4-stem recombination vs exact original excerpt)
 *   - Vocal isolation (reverb / low-end / transient residue)
 *   - Drum isolation & Bass vs Kick separation
 *   - Guitar / Synth texture preservation (stereo width, chroma, spectral balance)
 *   - Recursive separation (second-pass 4-way split of Weird Fishes `other` stem)
 *   - A/B stem swapping & musical continuity (4 cross-track swaps through
 *     Waveyard's production WSOLA timeStretch, beat-mapped alignment, 40 ms
 *     crossfades, and 4x true-peak OutputPeakLimiter)
 *   - Objective side-by-side metrics against the user's 4 Stem.fm variation
 *     recordings at the matched passages.
 *
 * Run:
 *   pnpm --filter @workspace/scripts exec node --import tsx \
 *     /home/runner/workspace/scripts/waveyard-stemfm-challenge.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { timeStretch, type TimeStretchMapPoint } from "../lib/arena/src/lib/waveyard/elastic";
import { OutputPeakLimiter } from "../lib/arena/src/lib/waveyard/output-peak-limiter";
import { analysePcm } from "../lib/arena/src/lib/waveyard/worker-local/analysis-engine";
import { LIVE_STEM_MIN_DONOR_RMS_DBFS } from "../lib/arena/src/lib/waveyard/live-stem-layers";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(workspaceRoot, "generated-artifacts/waveyard-stemfm-challenge");
const wfStemsDir = path.join(outDir, "weird-fishes-stems");
const lihStemsDir = path.join(outDir, "let-it-happen-stems");
const recursiveDir = path.join(outDir, "weird-fishes-other-recursive");
const swapsDir = path.join(outDir, "swaps");
const stemfmClipsDir = path.join(outDir, "stemfm-matched-clips");
mkdirSync(swapsDir, { recursive: true });
mkdirSync(stemfmClipsDir, { recursive: true });

const WF_ORIGINAL = path.join(workspaceRoot, "attached_assets/1_Radiohead_-_Weird_Fishes_-_Arpeggi_1797221192071.wav");
const LIH_ORIGINAL = path.join(workspaceRoot, "attached_assets/0_Tame_Impala_-_Let_It_Happen_(Soulwax_Remix)_1797221192069.wav");

const STEMFM_WF_STEMS: Record<StemName, string> = {
  vocals: path.join(workspaceRoot, "attached_assets/Radiohead_-_Weird_Fishes_-_Arpeggi_-_Vocals_1797221946731.wav"),
  drums: path.join(workspaceRoot, "attached_assets/Radiohead_-_Weird_Fishes_-_Arpeggi_-_Drums_1797221946731.wav"),
  bass: path.join(workspaceRoot, "attached_assets/Radiohead_-_Weird_Fishes_-_Arpeggi_-_Bass_1797221946731.wav"),
  other: path.join(workspaceRoot, "attached_assets/Radiohead_-_Weird_Fishes_-_Arpeggi_-_Melody_1797221946731.wav"),
};
const STEMFM_LIH_STEMS: Record<StemName, string> = {
  vocals: path.join(workspaceRoot, "attached_assets/Tame_Impala_-_Let_It_Happen_(Soulwax_Remix)_-_Vocals_1797222059794.wav"),
  drums: path.join(workspaceRoot, "attached_assets/Tame_Impala_-_Let_It_Happen_(Soulwax_Remix)_-_Drums_1797222059794.wav"),
  bass: path.join(workspaceRoot, "attached_assets/Tame_Impala_-_Let_It_Happen_(Soulwax_Remix)_-_Bass_1797222059794.wav"),
  other: path.join(workspaceRoot, "attached_assets/Tame_Impala_-_Let_It_Happen_(Soulwax_Remix)_-_Melody_1797222059794.wav"),
};

const WF_START_SEC = 135;
const STEMFM_WF_START_SEC = 137.65;
const LIH_START_SEC = 330;
const EXCERPT_SEC = 30;
const SAMPLE_RATE = 44_100;

const STEMFM_RECORDINGS = [
  {
    id: "stemfm_wf_var_a",
    label: "Stem.fm Weird Fishes Variation A (0_Recording)",
    file: path.join(workspaceRoot, "attached_assets/0_Recording_14-12-26_13-57-51_1797221237064.m4a"),
    track: "weird-fishes" as const,
    lagSec: -0.5,
    startSec: WF_START_SEC,
  },
  {
    id: "stemfm_wf_var_b",
    label: "Stem.fm Weird Fishes Variation B (3_Recording)",
    file: path.join(workspaceRoot, "attached_assets/3_Recording_14-12-26_13-24-50_1797221237065.m4a"),
    track: "weird-fishes" as const,
    lagSec: 3.0,
    startSec: WF_START_SEC,
  },
  {
    id: "stemfm_lih_var_a",
    label: "Stem.fm Let It Happen Variation A (1_Recording)",
    file: path.join(workspaceRoot, "attached_assets/1_Recording_14-12-26_13-46-35_1797221237065.m4a"),
    track: "let-it-happen" as const,
    lagSec: 0.0,
    startSec: LIH_START_SEC,
  },
  {
    id: "stemfm_lih_var_b",
    label: "Stem.fm Let It Happen Variation B (2_Recording)",
    file: path.join(workspaceRoot, "attached_assets/2_Recording_14-12-26_13-30-54_1797221237065.m4a"),
    track: "let-it-happen" as const,
    lagSec: -0.5,
    startSec: LIH_START_SEC,
  },
];

type StemName = "vocals" | "drums" | "bass" | "other";
const STEM_NAMES: StemName[] = ["vocals", "drums", "bass", "other"];

function decodeStereo44100(filePath: string, startSec?: number, durationSec?: number): Float32Array {
  const args = ["-v", "error"];
  if (startSec !== undefined) args.push("-ss", String(Math.max(0, startSec)));
  args.push("-i", filePath);
  if (durationSec !== undefined) args.push("-t", String(durationSec));
  args.push("-ac", "2", "-ar", String(SAMPLE_RATE), "-f", "f32le", "-");
  const stdout = execFileSync("ffmpeg", args, { maxBuffer: 1 << 30 });
  return new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4);
}

function decodeMono22050(filePath: string, startSec?: number, durationSec?: number): Float32Array {
  const args = ["-v", "error"];
  if (startSec !== undefined) args.push("-ss", String(Math.max(0, startSec)));
  args.push("-i", filePath);
  if (durationSec !== undefined) args.push("-t", String(durationSec));
  args.push("-ac", "1", "-ar", "22050", "-f", "f32le", "-");
  const stdout = execFileSync("ffmpeg", args, { maxBuffer: 1 << 30 });
  return new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4);
}

function writeWav16(filePath: string, interleaved: Float32Array, sampleRate = SAMPLE_RATE) {
  const frames = Math.floor(interleaved.length / 2);
  const dataBytes = frames * 4;
  const out = Buffer.alloc(44 + dataBytes);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(2, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frames * 2; i += 1) {
    const clamped = Math.max(-1, Math.min(1, interleaved[i]!));
    out.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  writeFileSync(filePath, out);
}

function encodeMp3(wavPath: string, mp3Path: string) {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wavPath, "-b:a", "192k", mp3Path]);
}

function basicMetrics(interleaved: Float32Array) {
  const frames = Math.floor(interleaved.length / 2);
  let sumSq = 0;
  let peak = 0;
  let clipped = 0;
  let midSq = 0;
  let sideSq = 0;
  for (let f = 0; f < frames; f += 1) {
    const l = interleaved[f * 2]!;
    const r = interleaved[f * 2 + 1]!;
    sumSq += l * l + r * r;
    const al = Math.abs(l);
    const ar = Math.abs(r);
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
    if (al >= 0.999) clipped += 1;
    if (ar >= 0.999) clipped += 1;
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);
    midSq += mid * mid;
    sideSq += side * side;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, frames * 2));
  const rmsDbfs = rms > 1e-12 ? 20 * Math.log10(rms) : -120;
  const peakDbfs = peak > 1e-12 ? 20 * Math.log10(peak) : -120;
  const crestFactorDb = peakDbfs - rmsDbfs;
  const stereoWidthRatio = Math.sqrt(sideSq / Math.max(1e-18, midSq + sideSq));
  return {
    durationSec: +(frames / SAMPLE_RATE).toFixed(2),
    rmsDbfs: +rmsDbfs.toFixed(2),
    peakDbfs: +peakDbfs.toFixed(2),
    crestFactorDb: +crestFactorDb.toFixed(2),
    clippedSamples: clipped,
    stereoWidthRatio: +stereoWidthRatio.toFixed(4),
    aboveLiveSwapFloor: rmsDbfs >= LIVE_STEM_MIN_DONOR_RMS_DBFS,
  };
}

/** 1-pole cascaded band energy breakdown in dBFS and relative share (%). */
function bandEnergies(interleaved: Float32Array) {
  const frames = Math.floor(interleaved.length / 2);
  // Cutoffs: 90 Hz (sub), 250 Hz (bass), 1000 Hz (mid), 3500 Hz (vocal/presence), >3500 Hz (air)
  const cutoffs = [90, 250, 1000, 3500];
  const alphas = cutoffs.map((hz) => 1 - Math.exp((-2 * Math.PI * hz) / SAMPLE_RATE));
  const lp = [0, 0, 0, 0];
  const energy = [0, 0, 0, 0, 0];
  for (let f = 0; f < frames; f += 1) {
    const m = 0.5 * (interleaved[f * 2]! + interleaved[f * 2 + 1]!);
    for (let k = 0; k < 4; k += 1) {
      lp[k] = lp[k]! + alphas[k]! * (m - lp[k]!);
    }
    const b0 = lp[0]!;
    const b1 = lp[1]! - lp[0]!;
    const b2 = lp[2]! - lp[1]!;
    const b3 = lp[3]! - lp[2]!;
    const b4 = m - lp[3]!;
    energy[0] += b0 * b0;
    energy[1] += b1 * b1;
    energy[2] += b2 * b2;
    energy[3] += b3 * b3;
    energy[4] += b4 * b4;
  }
  const total = energy.reduce((a, b) => a + b, 0) || 1e-18;
  const names = ["sub_0_90Hz", "bass_90_250Hz", "mid_250_1000Hz", "presence_1000_3500Hz", "air_3500Hz_plus"] as const;
  const out: Record<string, { rmsDbfs: number; sharePct: number }> = {};
  for (let k = 0; k < 5; k += 1) {
    const rms = Math.sqrt(energy[k]! / Math.max(1, frames));
    out[names[k]!] = {
      rmsDbfs: +(rms > 1e-12 ? 20 * Math.log10(rms) : -120).toFixed(2),
      sharePct: +((energy[k]! / total) * 100).toFixed(1),
    };
  }
  return out;
}

function lowPassEnvelope(interleaved: Float32Array, cutoffHz: number, hopMs = 10): Float32Array {
  const frames = Math.floor(interleaved.length / 2);
  const alpha = 1 - Math.exp((-2 * Math.PI * cutoffHz) / SAMPLE_RATE);
  const hop = Math.max(1, Math.round((SAMPLE_RATE * hopMs) / 1000));
  const count = Math.floor(frames / hop);
  const env = new Float32Array(count);
  let state = 0;
  for (let i = 0; i < count; i += 1) {
    let e = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j += 1) {
      const m = 0.5 * (interleaved[(base + j) * 2]! + interleaved[(base + j) * 2 + 1]!);
      state += alpha * (m - state);
      e += state * state;
    }
    env[i] = Math.sqrt(e / hop);
  }
  return env;
}

function onsetEnvelope(interleaved: Float32Array, hopMs = 5): Float32Array {
  const hop = Math.max(1, Math.round((SAMPLE_RATE * hopMs) / 1000));
  const frames = Math.floor(interleaved.length / 2);
  const count = Math.floor(frames / hop);
  const env = new Float32Array(count);
  let prev = 0;
  for (let i = 0; i < count; i += 1) {
    let e = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j += 1) {
      const m = 0.5 * (interleaved[(base + j) * 2]! + interleaved[(base + j) * 2 + 1]!);
      e += m * m;
    }
    const rms = Math.sqrt(e / hop);
    env[i] = Math.max(0, rms - prev);
    prev = rms;
  }
  return env;
}

function pearsonCorr(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i += 1) {
    meanA += a[i]!;
    meanB += b[i]!;
  }
  meanA /= n;
  meanB /= n;
  let xy = 0;
  let xx = 1e-18;
  let yy = 1e-18;
  for (let i = 0; i < n; i += 1) {
    const da = a[i]! - meanA;
    const db = b[i]! - meanB;
    xy += da * db;
    xx += da * da;
    yy += db * db;
  }
  return +(xy / Math.sqrt(xx * yy)).toFixed(4);
}

function findBestOnsetLagMs(refEnv: Float32Array, candEnv: Float32Array, hopMs: number, maxLagMs: number) {
  const maxLag = Math.round(maxLagMs / hopMs);
  let bestLag = 0;
  let bestCorr = -Infinity;
  const len = Math.min(refEnv.length, candEnv.length);
  for (let lag = -maxLag; lag <= maxLag; lag += 1) {
    let xy = 0;
    let xx = 1e-12;
    let yy = 1e-12;
    const start = Math.max(0, -lag);
    const end = Math.min(len, len - lag);
    for (let i = start; i < end; i += 1) {
      const a = refEnv[i]!;
      const b = candEnv[i + lag]!;
      xy += a * b;
      xx += a * a;
      yy += b * b;
    }
    const corr = xy / Math.sqrt(xx * yy);
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  return { lagMs: bestLag * hopMs, correlation: +bestCorr.toFixed(4) };
}

function computeChroma12(interleaved: Float32Array, maxSeconds = 15): Float64Array {
  const chroma = new Float64Array(12);
  const frames = Math.min(Math.floor(interleaved.length / 2), Math.round(SAMPLE_RATE * maxSeconds));
  const step = 4;
  const n = Math.floor(frames / step);
  const effRate = SAMPLE_RATE / step;
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const idx = i * step * 2;
    mono[i] = 0.5 * (interleaved[idx]! + interleaved[idx + 1]!);
  }
  const win = 2048;
  const hop = 2048;
  for (let midi = 28; midi <= 84; midi += 1) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const omega = (2 * Math.PI * freq) / effRate;
    const coeff = 2 * Math.cos(omega);
    let energy = 0;
    for (let start = 0; start + win <= n; start += hop) {
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < win; i += 1) {
        s0 = mono[start + i]! + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      energy += s1 * s1 + s2 * s2 - coeff * s1 * s2;
    }
    chroma[midi % 12] += Math.max(0, energy);
  }
  let norm = 0;
  for (let i = 0; i < 12; i += 1) norm += chroma[i]! * chroma[i]!;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < 12; i += 1) chroma[i] /= norm;
  return chroma;
}

function cosineSim(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i]! * b[i]!;
  return +dot.toFixed(4);
}

function siSdrDb(reference: Float32Array, estimate: Float32Array): {
  siSdrDb: number;
  residualSdrDb: number;
  residualRmsDbfs: number;
  maxSampleError: number;
} {
  const n = Math.min(reference.length, estimate.length);
  let dot = 0;
  let refSq = 1e-18;
  let resSq = 0;
  let maxErr = 0;
  for (let i = 0; i < n; i += 1) {
    const r = reference[i]!;
    const e = estimate[i]!;
    dot += r * e;
    refSq += r * r;
    const diff = e - r;
    resSq += diff * diff;
    const ad = Math.abs(diff);
    if (ad > maxErr) maxErr = ad;
  }
  const alpha = dot / refSq;
  let targetSq = 1e-18;
  let noiseSq = 1e-18;
  for (let i = 0; i < n; i += 1) {
    const t = alpha * reference[i]!;
    const err = estimate[i]! - t;
    targetSq += t * t;
    noiseSq += err * err;
  }
  const siSdr = 10 * Math.log10(targetSq / noiseSq);
  const residualSdr = 10 * Math.log10(refSq / Math.max(1e-18, resSq));
  const resRms = Math.sqrt(resSq / Math.max(1, n));
  return {
    siSdrDb: +siSdr.toFixed(2),
    residualSdrDb: +residualSdr.toFixed(2),
    residualRmsDbfs: +(resRms > 1e-12 ? 20 * Math.log10(resRms) : -120).toFixed(2),
    maxSampleError: +maxErr.toFixed(5),
  };
}

function sumStems(stems: Record<StemName, Float32Array>, exclude?: StemName): Float32Array {
  const len = Math.min(...STEM_NAMES.map((s) => stems[s].length));
  const out = new Float32Array(len);
  for (const name of STEM_NAMES) {
    if (name === exclude) continue;
    const buf = stems[name];
    for (let i = 0; i < len; i += 1) out[i] += buf[i]!;
  }
  return out;
}

function trackDrumBeatFrames(interleaved: Float32Array, bpm: number): number[] {
  const hopMs = 5;
  const env = onsetEnvelope(interleaved, hopMs);
  const hopFrames = Math.round((SAMPLE_RATE * hopMs) / 1000);
  const beatHops = (60 / bpm) * (1000 / hopMs);
  const searchRadius = Math.round(90 / hopMs);
  let bestPhase = 0;
  let bestScore = -1;
  const steps = Math.max(1, Math.round(beatHops));
  for (let phase = 0; phase < steps; phase += 1) {
    let score = 0;
    for (let pos = phase; pos < env.length; pos += beatHops) {
      const idx = Math.round(pos);
      if (idx >= 0 && idx < env.length) score += env[idx]!;
    }
    if (score > bestScore) {
      bestScore = score;
      bestPhase = phase;
    }
  }
  const beats: number[] = [];
  let cursor = bestPhase;
  while (cursor < env.length - searchRadius) {
    const lo = Math.max(0, Math.round(cursor) - searchRadius);
    const hi = Math.min(env.length - 1, Math.round(cursor) + searchRadius);
    let peakIdx = Math.round(cursor);
    let peakVal = -1;
    for (let i = lo; i <= hi; i += 1) {
      if (env[i]! > peakVal) {
        peakVal = env[i]!;
        peakIdx = i;
      }
    }
    beats.push(peakIdx * hopFrames);
    cursor = peakIdx + beatHops;
  }
  return beats;
}

function buildBeatMap(donorBeats: number[], recipBeats: number[], totalDonorFrames: number, fallbackRatio: number): TimeStretchMapPoint[] {
  const count = Math.min(donorBeats.length, recipBeats.length);
  if (count < 4) return [];
  const points: TimeStretchMapPoint[] = [{ inputFrame: 0, outputFrame: 0 }];
  const outTotal = Math.round(totalDonorFrames * fallbackRatio);
  const firstD = donorBeats[0]!;
  const firstR = recipBeats[0]!;
  for (let i = 0; i < count; i += 1) {
    const inp = donorBeats[i]!;
    const out = Math.max(0, Math.min(outTotal, Math.round((recipBeats[i]! - firstR) + firstD * fallbackRatio)));
    const prev = points[points.length - 1]!;
    if (inp > prev.inputFrame + 2048 && out > prev.outputFrame + 2048 && inp < totalDonorFrames - 2048 && out < outTotal - 2048) {
      points.push({ inputFrame: inp, outputFrame: out });
    }
  }
  points.push({ inputFrame: totalDonorFrames, outputFrame: outTotal });
  return points;
}

function evaluateStemSet(opts: {
  label: string;
  originalPath: string | null;
  origStartSec: number;
  stemPaths: Record<StemName, string>;
  stemStartSec?: number;
  stemDurationSec?: number;
}) {
  const { label, originalPath, origStartSec, stemPaths, stemStartSec, stemDurationSec } = opts;
  const orig = originalPath ? decodeStereo44100(originalPath, origStartSec, EXCERPT_SEC) : null;
  const stems = {} as Record<StemName, Float32Array>;
  const perStem: Record<string, unknown> = {};
  const stemAnalyses: Record<string, unknown> = {};

  for (const name of STEM_NAMES) {
    const stemPath = stemPaths[name];
    const pcm = decodeStereo44100(stemPath, stemStartSec, stemDurationSec);
    stems[name] = pcm;
    perStem[name] = {
      ...basicMetrics(pcm),
      bands: bandEnergies(pcm),
    };
    const mono = decodeMono22050(stemPath, stemStartSec, stemDurationSec);
    const a = analysePcm(mono);
    stemAnalyses[name] = {
      bpm: a.bpm,
      bpmConfidence: a.bpmConfidence,
      bpmCandidates: a.bpmCandidates,
      musicalKey: a.musicalKey,
      keyConfidence: a.keyConfidence,
      beatConfidence: a.beatConfidence,
    };
  }

  const recombined = sumStems(stems);
  const recombinedMetrics = basicMetrics(recombined);
  const recBands = bandEnergies(recombined);

  let instantRestore: Record<string, unknown> | null = null;
  let origMetrics: ReturnType<typeof basicMetrics> | null = null;
  let origBands: ReturnType<typeof bandEnergies> | null = null;
  if (orig) {
    origMetrics = basicMetrics(orig);
    origBands = bandEnergies(orig);
    const restoreFidelity = siSdrDb(orig, recombined);
    const bandDeltaDb: Record<string, number> = {};
    for (const k of Object.keys(origBands)) {
      bandDeltaDb[k] = +(recBands[k]!.rmsDbfs - origBands[k]!.rmsDbfs).toFixed(2);
    }
    instantRestore = {
      ...restoreFidelity,
      recombinedRmsDbfs: recombinedMetrics.rmsDbfs,
      recombinedPeakDbfs: recombinedMetrics.peakDbfs,
      bandDeltaDb,
    };
  }

  // Isolation diagnostics:
  const backing = sumStems(stems, "vocals");
  const vocalOnsetCorrWithBacking = pearsonCorr(onsetEnvelope(stems.vocals, 10), onsetEnvelope(backing, 10));
  const vocalLowLeakPct = bandEnergies(stems.vocals).sub_0_90Hz!.sharePct;

  const drumsLowEnv = lowPassEnvelope(stems.drums, 180, 10);
  const bassLowEnv = lowPassEnvelope(stems.bass, 180, 10);
  const bassVsKickLowFreqCorr = pearsonCorr(drumsLowEnv, bassLowEnv);

  const refForChroma = orig ?? recombined;
  const refChroma = computeChroma12(refForChroma);
  const otherChroma = computeChroma12(stems.other);
  const otherPlusBassChroma = computeChroma12(sumStems({ ...stems, vocals: new Float32Array(stems.vocals.length), drums: new Float32Array(stems.drums.length) }));

  return {
    label,
    excerptStartSec: stemStartSec ?? origStartSec,
    excerptDurationSec: EXCERPT_SEC,
    original: origMetrics ? { ...origMetrics, bands: origBands } : null,
    recombinedMetrics,
    instantRestore,
    perStem,
    stemAnalyses,
    isolationDiagnostics: {
      vocalOnsetCorrWithBacking,
      vocalSubBassLeakPct: vocalLowLeakPct,
      bassVsKickLowFreqCorr,
      drumCrestFactorDb: basicMetrics(stems.drums).crestFactorDb,
      bassCrestFactorDb: basicMetrics(stems.bass).crestFactorDb,
      otherStereoWidthRatio: basicMetrics(stems.other).stereoWidthRatio,
      referenceStereoWidthRatio: (origMetrics ?? recombinedMetrics).stereoWidthRatio,
      otherChromaSimilarityToMix: cosineSim(refChroma, otherChroma),
      otherPlusBassChromaSimilarityToMix: cosineSim(refChroma, otherPlusBassChroma),
    },
    _stems: stems,
    _orig: orig,
  };
}

function evaluateTrackSeparation(label: string, originalPath: string, startSec: number, stemsDir: string) {
  return evaluateStemSet({
    label,
    originalPath,
    origStartSec: startSec,
    stemPaths: {
      vocals: path.join(stemsDir, "vocals-estimate.wav"),
      drums: path.join(stemsDir, "drums-estimate.wav"),
      bass: path.join(stemsDir, "bass-estimate.wav"),
      other: path.join(stemsDir, "other-estimate.wav"),
    },
  });
}

function renderCrossTrackSwap(opts: {
  id: string;
  label: string;
  role: StemName;
  recipStems: Record<StemName, Float32Array>;
  donorStems: Record<StemName, Float32Array>;
  recipBpm: number;
  donorBpm: number;
  swapInSec: number;
  swapOutSec: number;
}) {
  const { id, label, role, recipStems, donorStems, recipBpm, donorBpm, swapInSec, swapOutSec } = opts;
  const recipFrames = Math.floor(recipStems[role].length / 2);
  const donorFrames = Math.floor(donorStems[role].length / 2);

  // Resolve octave/half-time so we stay within a natural stretch ratio (0.78..1.28)
  let effectiveDonorBpm = donorBpm;
  if (recipBpm / effectiveDonorBpm > 1.45) effectiveDonorBpm *= 2;
  if (recipBpm / effectiveDonorBpm < 0.68) effectiveDonorBpm /= 2;
  const globalRatio = effectiveDonorBpm / recipBpm;

  // Build beat map from isolated drums of both tracks
  const recipBeats = trackDrumBeatFrames(recipStems.drums, recipBpm);
  const donorBeats = trackDrumBeatFrames(donorStems.drums, effectiveDonorBpm);
  const beatMap = buildBeatMap(donorBeats, recipBeats, donorFrames, globalRatio);

  const t0 = performance.now();
  const stretchedDonor = timeStretch(
    donorStems[role],
    globalRatio,
    SAMPLE_RATE,
    beatMap.length >= 4 ? beatMap : undefined,
    "quality",
  );
  const stretchMs = +(performance.now() - t0).toFixed(1);

  // Align onset phase against recipient drums (for drums/bass) or recipient stem
  const swapInFrame = Math.round(swapInSec * SAMPLE_RATE);
  const swapOutFrame = Math.min(recipFrames, Math.round(swapOutSec * SAMPLE_RATE));
  const fadeFrames = Math.round(0.04 * SAMPLE_RATE); // 40 ms LiveStemLayers crossfade

  const refForAlign = role === "drums" || role === "bass" ? recipStems.drums : recipStems[role];
  const refWindow = refForAlign.subarray(swapInFrame * 2, swapOutFrame * 2);
  const candWindowLen = Math.min(stretchedDonor.length, (swapOutFrame - swapInFrame) * 2);
  const preAlign = findBestOnsetLagMs(onsetEnvelope(refWindow, 5), onsetEnvelope(stretchedDonor.subarray(0, candWindowLen), 5), 5, 250);
  const shiftFrames = Math.round((preAlign.lagMs / 1000) * SAMPLE_RATE);

  const backing = sumStems(recipStems, role);
  const rawMix = new Float32Array(recipFrames * 2);
  const alignedDonorSlice = new Float32Array((swapOutFrame - swapInFrame) * 2);

  for (let f = 0; f < recipFrames; f += 1) {
    let donorWeight = 0;
    if (f >= swapInFrame && f < swapOutFrame) {
      if (f < swapInFrame + fadeFrames) {
        donorWeight = (f - swapInFrame) / fadeFrames;
      } else if (f >= swapOutFrame - fadeFrames) {
        donorWeight = (swapOutFrame - f) / fadeFrames;
      } else {
        donorWeight = 1;
      }
    }
    const recipWeight = 1 - donorWeight;
    const dFrame = f - swapInFrame + shiftFrames;
    const dL = dFrame >= 0 && dFrame * 2 + 1 < stretchedDonor.length ? stretchedDonor[dFrame * 2]! : 0;
    const dR = dFrame >= 0 && dFrame * 2 + 1 < stretchedDonor.length ? stretchedDonor[dFrame * 2 + 1]! : 0;
    if (f >= swapInFrame && f < swapOutFrame) {
      const idx = (f - swapInFrame) * 2;
      alignedDonorSlice[idx] = dL;
      alignedDonorSlice[idx + 1] = dR;
    }
    rawMix[f * 2] = backing[f * 2]! + recipStems[role][f * 2]! * recipWeight + dL * donorWeight;
    rawMix[f * 2 + 1] = backing[f * 2 + 1]! + recipStems[role][f * 2 + 1]! * recipWeight + dR * donorWeight;
  }

  // Pass through production 4x true-peak OutputPeakLimiter
  const limiter = new OutputPeakLimiter(SAMPLE_RATE);
  const limited = new Float32Array(rawMix.length);
  const blockSize = 128;
  const inL = new Float32Array(blockSize);
  const inR = new Float32Array(blockSize);
  const outL = new Float32Array(blockSize);
  const outR = new Float32Array(blockSize);
  for (let f = 0; f < recipFrames; f += blockSize) {
    const n = Math.min(blockSize, recipFrames - f);
    for (let i = 0; i < n; i += 1) {
      inL[i] = rawMix[(f + i) * 2]!;
      inR[i] = rawMix[(f + i) * 2 + 1]!;
    }
    limiter.processBlock(inL.subarray(0, n), inR.subarray(0, n), outL.subarray(0, n), outR.subarray(0, n));
    for (let i = 0; i < n; i += 1) {
      limited[(f + i) * 2] = outL[i]!;
      limited[(f + i) * 2 + 1] = outR[i]!;
    }
  }

  const postAlign = findBestOnsetLagMs(onsetEnvelope(refWindow, 5), onsetEnvelope(alignedDonorSlice, 5), 5, 250);
  const chromaSim = cosineSim(computeChroma12(donorStems[role]), computeChroma12(stretchedDonor));
  const donorRms = basicMetrics(alignedDonorSlice).rmsDbfs;
  const replacedRms = basicMetrics(recipStems[role].subarray(swapInFrame * 2, swapOutFrame * 2)).rmsDbfs;
  const backingRms = basicMetrics(backing.subarray(swapInFrame * 2, swapOutFrame * 2)).rmsDbfs;
  const finalMetrics = basicMetrics(limited);

  // Max sample delta across swap-in and swap-out boundaries
  let maxTransitionDelta = 0;
  for (const edge of [swapInFrame, swapOutFrame]) {
    const lo = Math.max(1, edge - fadeFrames);
    const hi = Math.min(recipFrames - 1, edge + fadeFrames);
    for (let f = lo; f < hi; f += 1) {
      const dL = Math.abs(limited[f * 2]! - limited[(f - 1) * 2]!);
      const dR = Math.abs(limited[f * 2 + 1]! - limited[(f - 1) * 2 + 1]!);
      if (dL > maxTransitionDelta) maxTransitionDelta = dL;
      if (dR > maxTransitionDelta) maxTransitionDelta = dR;
    }
  }

  const wavPath = path.join(swapsDir, `${id}.wav`);
  const mp3Path = path.join(swapsDir, `${id}.mp3`);
  writeWav16(wavPath, limited);
  encodeMp3(wavPath, mp3Path);

  return {
    id,
    label,
    role,
    recipBpm: +recipBpm.toFixed(2),
    donorBpm: +donorBpm.toFixed(2),
    effectiveDonorBpm: +effectiveDonorBpm.toFixed(2),
    stretchRatio: +globalRatio.toFixed(4),
    beatMapPoints: beatMap.length,
    stretchMs,
    preAlignLagMs: preAlign.lagMs,
    postAlignLagMs: postAlign.lagMs,
    postAlignOnsetCorr: postAlign.correlation,
    chromaPreservation: chromaSim,
    donorRmsDbfs: donorRms,
    replacedStemRmsDbfs: replacedRms,
    donorVsReplacedDb: +(donorRms - replacedRms).toFixed(2),
    donorVsBackingDb: +(donorRms - backingRms).toFixed(2),
    maxTransitionDelta: +maxTransitionDelta.toFixed(4),
    ...finalMetrics,
    wavPath: path.relative(workspaceRoot, wavPath),
    mp3Path: path.relative(workspaceRoot, mp3Path),
  };
}

function main() {
  if (!existsSync(path.join(wfStemsDir, "vocals-estimate.wav")) || !existsSync(path.join(lihStemsDir, "vocals-estimate.wav"))) {
    throw new Error("Both Weird Fishes and Let It Happen separated stems must exist before running this challenge script.");
  }

  console.log("1. Evaluating Waveyard 4-stem separation & Instant Restore fidelity...");
  const wf = evaluateTrackSeparation("Waveyard — Radiohead Weird Fishes/Arpeggi", WF_ORIGINAL, WF_START_SEC, wfStemsDir);
  const lih = evaluateTrackSeparation("Waveyard — Tame Impala Let It Happen (Soulwax Remix)", LIH_ORIGINAL, LIH_START_SEC, lihStemsDir);

  console.log("1b. Evaluating Stem.fm 4-stem WAV exports on matched passages...");
  const sfmLih = evaluateStemSet({
    label: "Stem.fm — Tame Impala Let It Happen (Soulwax Remix) [exact sample-aligned source]",
    originalPath: LIH_ORIGINAL,
    origStartSec: LIH_START_SEC,
    stemPaths: STEMFM_LIH_STEMS,
    stemStartSec: LIH_START_SEC,
    stemDurationSec: EXCERPT_SEC,
  });
  const sfmWf = evaluateStemSet({
    label: "Stem.fm — Radiohead Weird Fishes/Arpeggi [matched passage 137.65..167.65s; 355.65s export vs 338.13s uploaded WAV]",
    originalPath: null,
    origStartSec: WF_START_SEC,
    stemPaths: STEMFM_WF_STEMS,
    stemStartSec: STEMFM_WF_START_SEC,
    stemDurationSec: EXCERPT_SEC,
  });

  // Direct Waveyard vs Stem.fm per-stem agreement on exact sample-aligned Let It Happen 330..360s
  const lihStemAgreement: Record<string, unknown> = {};
  for (const name of STEM_NAMES) {
    const wy = lih._stems[name];
    const sf = sfmLih._stems[name];
    lihStemAgreement[name] = {
      ...siSdrDb(sf, wy),
      envelopeCorr10ms: pearsonCorr(onsetEnvelope(sf, 10), onsetEnvelope(wy, 10)),
      rmsDiffWaveyardMinusStemfmDb: +(basicMetrics(wy).rmsDbfs - basicMetrics(sf).rmsDbfs).toFixed(2),
    };
  }

  // Pick best BPM for each track from isolated drums if confident, else known musical pulse
  const wfDrumsAnalysis = wf.stemAnalyses.drums as { bpm: number | null; bpmConfidence: number | null };
  const lihDrumsAnalysis = lih.stemAnalyses.drums as { bpm: number | null; bpmConfidence: number | null };
  const wfBpm = wfDrumsAnalysis.bpm && (wfDrumsAnalysis.bpmConfidence ?? 0) > 0.25 ? wfDrumsAnalysis.bpm : 152.0;
  const lihBpm = lihDrumsAnalysis.bpm && (lihDrumsAnalysis.bpmConfidence ?? 0) > 0.25 ? lihDrumsAnalysis.bpm : 126.05;

  console.log(`   Detected isolated-drum BPMs: Weird Fishes=${wfDrumsAnalysis.bpm} (conf ${wfDrumsAnalysis.bpmConfidence}), Let It Happen=${lihDrumsAnalysis.bpm} (conf ${lihDrumsAnalysis.bpmConfidence})`);

  // 2. Recursive separation evaluation (if present)
  let recursiveEval: Record<string, unknown> | null = null;
  if (existsSync(path.join(recursiveDir, "vocals-estimate.wav"))) {
    console.log("2. Evaluating recursive second-pass separation on Weird Fishes `other` stem...");
    const parentOther = decodeStereo44100(path.join(wfStemsDir, "other-estimate.wav"), 0, 15);
    const childStems = {} as Record<StemName, Float32Array>;
    const childMetrics: Record<string, unknown> = {};
    for (const name of STEM_NAMES) {
      const p = decodeStereo44100(path.join(recursiveDir, `${name}-estimate.wav`));
      childStems[name] = p;
      childMetrics[`other/${name}`] = basicMetrics(p);
    }
    const childSum = sumStems(childStems);
    recursiveEval = {
      parentStem: "weird-fishes/other (first 15 s)",
      parentMetrics: basicMetrics(parentOther),
      childLayers: childMetrics,
      recursiveRestoreFidelity: siSdrDb(parentOther, childSum),
    };
  }

  // 3. Render 4 cross-track A/B swaps
  console.log("3. Rendering 4 cross-track A/B stem swaps...");
  const swaps = [
    renderCrossTrackSwap({
      id: "swap1-weird-fishes-vocals-on-let-it-happen",
      label: "Weird Fishes vocals over Let It Happen (Soulwax Remix) bed",
      role: "vocals",
      recipStems: lih._stems,
      donorStems: wf._stems,
      recipBpm: lihBpm,
      donorBpm: wfBpm,
      swapInSec: 4,
      swapOutSec: 26,
    }),
    renderCrossTrackSwap({
      id: "swap2-let-it-happen-drums-on-weird-fishes",
      label: "Let It Happen (Soulwax Remix) drums onto Weird Fishes",
      role: "drums",
      recipStems: wf._stems,
      donorStems: lih._stems,
      recipBpm: wfBpm,
      donorBpm: lihBpm,
      swapInSec: 4,
      swapOutSec: 26,
    }),
    renderCrossTrackSwap({
      id: "swap3-let-it-happen-bass-on-weird-fishes",
      label: "Let It Happen (Soulwax Remix) bass onto Weird Fishes",
      role: "bass",
      recipStems: wf._stems,
      donorStems: lih._stems,
      recipBpm: wfBpm,
      donorBpm: lihBpm,
      swapInSec: 4,
      swapOutSec: 26,
    }),
    renderCrossTrackSwap({
      id: "swap4-let-it-happen-vocals-on-weird-fishes",
      label: "Let It Happen (Soulwax Remix) vocals over Weird Fishes bed",
      role: "vocals",
      recipStems: wf._stems,
      donorStems: lih._stems,
      recipBpm: wfBpm,
      donorBpm: lihBpm,
      swapInSec: 4,
      swapOutSec: 26,
    }),
  ];

  // 3b. Render identical A/B swaps using Stem.fm's exported stems through the exact same Waveyard swap engine
  // so the user can directly compare separation quality in a recombined mix!
  console.log("3b. Rendering matched A/B swaps using Stem.fm's exported stems for direct listening comparison...");
  const stemfmStemSwaps = [
    renderCrossTrackSwap({
      id: "stemfm-swap1-weird-fishes-vocals-on-let-it-happen",
      label: "[Stem.fm stems] Weird Fishes vocals over Let It Happen (Soulwax Remix) bed",
      role: "vocals",
      recipStems: sfmLih._stems,
      donorStems: sfmWf._stems,
      recipBpm: lihBpm,
      donorBpm: wfBpm,
      swapInSec: 4,
      swapOutSec: 26,
    }),
    renderCrossTrackSwap({
      id: "stemfm-swap2-let-it-happen-drums-on-weird-fishes",
      label: "[Stem.fm stems] Let It Happen (Soulwax Remix) drums onto Weird Fishes",
      role: "drums",
      recipStems: sfmWf._stems,
      donorStems: sfmLih._stems,
      recipBpm: wfBpm,
      donorBpm: lihBpm,
      swapInSec: 4,
      swapOutSec: 26,
    }),
  ];

  // 4. Extract & measure matched 30s clips from the user's 4 Stem.fm recordings
  console.log("4. Measuring matched 30s passages from the user's Stem.fm recordings...");
  const stemfmComparisons = STEMFM_RECORDINGS.map((rec) => {
    const recStart = Math.max(0, rec.startSec - rec.lagSec);
    const clip = decodeStereo44100(rec.file, recStart, EXCERPT_SEC);
    const refOrig = (rec.track === "weird-fishes" ? wf._orig : lih._orig)!;
    const origChroma = computeChroma12(refOrig);
    const clipChroma = computeChroma12(clip);
    const onsetMatch = findBestOnsetLagMs(onsetEnvelope(refOrig, 5), onsetEnvelope(clip, 5), 5, 500);
    const wavPath = path.join(stemfmClipsDir, `${rec.id}.wav`);
    const mp3Path = path.join(stemfmClipsDir, `${rec.id}.mp3`);
    writeWav16(wavPath, clip);
    encodeMp3(wavPath, mp3Path);
    return {
      id: rec.id,
      label: rec.label,
      track: rec.track,
      matchedStartSec: +recStart.toFixed(2),
      ...basicMetrics(clip),
      bands: bandEnergies(clip),
      chromaSimilarityToOriginal: cosineSim(origChroma, clipChroma),
      onsetCorrToOriginal: onsetMatch.correlation,
      mp3Path: path.relative(workspaceRoot, mp3Path),
    };
  });

  // Strip raw Float32Arrays before serializing
  const { _stems: _wfs, _orig: _wfo, ...wfReport } = wf;
  const { _stems: _lihs, _orig: _liho, ...lihReport } = lih;
  const { _stems: _swfs, _orig: _swfo, ...sfmWfReport } = sfmWf;
  const { _stems: _slihs, _orig: _sliho, ...sfmLihReport } = sfmLih;

  const fullReport = {
    generatedAt: new Date().toISOString(),
    evidenceScope: "Real pinned 4-model MDX-Net ONNX separation on Linux CPU + production WSOLA timeStretch + 4x OutputPeakLimiter on user-supplied authorized WAVs, compared head-to-head against user-supplied Stem.fm 4-stem WAV exports. Objective metrics accompany listening files; human listening remains the final verdict on musical quality.",
    tracks: {
      waveyardWeirdFishes: wfReport,
      stemfmWeirdFishes: sfmWfReport,
      waveyardLetItHappen: lihReport,
      stemfmLetItHappen: sfmLihReport,
    },
    letItHappenDirectStemAgreement: lihStemAgreement,
    recursiveSeparation: recursiveEval,
    crossTrackSwaps: swaps,
    stemfmStemSwaps,
    stemfmVariations: stemfmComparisons,
  };

  const reportPath = path.join(outDir, "challenge-report.json");
  writeFileSync(reportPath, `${JSON.stringify(fullReport, null, 2)}\n`);
  console.log(`\nWrote full challenge report to ${reportPath}`);
}

main();
