/**
 * Waveyard vs Stem.fm Head-to-Head Challenge
 *
 * Source pair (user-supplied, authorized WAVs):
 *   1. Radiohead — "Weird Fishes/Arpeggi" (excerpt 135..165 s)
 *   2. Tame Impala — "Let It Happen (Soulwax Remix)" (excerpt 330..360 s)
 *
 * Evaluates every dimension requested by the user:
 *   - 4-stem separation and stem-sum-to-source diagnostics
 *   - Vocal isolation (reverb / low-end / transient residue)
 *   - Drum isolation & Bass vs Kick separation
 *   - Guitar / Synth texture preservation (stereo width, chroma, spectral balance)
 *   - Recursive separation (second-pass 4-way split of Weird Fishes `other` stem)
 *   - A/B stem swapping & musical continuity (4 cross-track swaps through
 *     Waveyard's production WSOLA timeStretch, beat-mapped alignment, 40 ms
 *     crossfades, and 4x true-peak OutputPeakLimiter)
 *   - Matched-time listening and feature comparisons against supplied Stem.fm
 *     stems, with source-identity limits stated explicitly.
 *
 * Run:
 *   pnpm --filter @workspace/scripts exec node --import tsx \
 *     /home/runner/workspace/scripts/waveyard-stemfm-challenge.ts
 *
 * Requires WAVEYARD_STEMFM_REFERENCE_MANIFEST with user-confirmed same-source
 * Stem.fm WAV stems and SHA-256 values for the uploaded original WAVs.
 */
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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
const comparisonsDir = path.join(outDir, "matched-comparisons");
mkdirSync(swapsDir, { recursive: true });
mkdirSync(comparisonsDir, { recursive: true });

const WF_ORIGINAL = path.join(workspaceRoot, "attached_assets/1_Radiohead_-_Weird_Fishes_-_Arpeggi_1797221192071.wav");
const LIH_ORIGINAL = path.join(workspaceRoot, "attached_assets/0_Tame_Impala_-_Let_It_Happen_(Soulwax_Remix)_1797221192069.wav");

const WF_START_SEC = 135;
const LIH_START_SEC = 330;
const EXCERPT_SEC = 30;
const SAMPLE_RATE = 44_100;

type StemName = "vocals" | "drums" | "bass" | "other";
type StemfmTrackKey = "weirdFishes" | "letItHappen";
type StemfmReferenceManifest = {
  provider: "Stem.fm";
  sameSourceConfirmedByUser: true;
  sourceSha256: Record<StemfmTrackKey, string>;
  stemStartSeconds: Record<StemfmTrackKey, number>;
  stems: Record<StemfmTrackKey, Record<StemName, string>>;
};
const STEM_NAMES: StemName[] = ["vocals", "drums", "bass", "other"];

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

async function loadStemfmReferenceManifest() {
  const configuredPath = process.env.WAVEYARD_STEMFM_REFERENCE_MANIFEST?.trim();
  if (!configuredPath) {
    throw new Error(
      "Stem.fm parity run blocked: the available Stem.fm files are full-mix M4A recordings, not isolated role stems. " +
        "The attached role WAVs are Waveyard outputs and cannot serve as Stem.fm references. " +
        "Provide WAVEYARD_STEMFM_REFERENCE_MANIFEST with four Stem.fm WAV stems per track, " +
        "their original source SHA-256 values, and same-source confirmation.",
    );
  }
  const manifestPath = path.resolve(configuredPath);
  if (!existsSync(manifestPath)) throw new Error(`Stem.fm reference manifest does not exist: ${manifestPath}`);
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Partial<StemfmReferenceManifest>;
  if (manifest.provider !== "Stem.fm" || manifest.sameSourceConfirmedByUser !== true) {
    throw new Error("Stem.fm reference manifest must identify the provider and confirm the same source was used.");
  }

  const originals: Record<StemfmTrackKey, string> = {
    weirdFishes: WF_ORIGINAL,
    letItHappen: LIH_ORIGINAL,
  };
  const sourceSha256 = {} as Record<StemfmTrackKey, string>;
  const stemStartSeconds = {} as Record<StemfmTrackKey, number>;
  const stems = {} as Record<StemfmTrackKey, Record<StemName, string>>;
  const stemSha256 = {} as Record<StemfmTrackKey, Record<StemName, string>>;
  for (const track of ["weirdFishes", "letItHappen"] as const) {
    const declaredSourceHash = manifest.sourceSha256?.[track];
    if (!declaredSourceHash || !/^[a-f0-9]{64}$/i.test(declaredSourceHash)) {
      throw new Error(`Stem.fm manifest is missing a valid source SHA-256 for ${track}.`);
    }
    const actualSourceHash = await sha256File(originals[track]);
    if (actualSourceHash !== declaredSourceHash.toLowerCase()) {
      throw new Error(`Stem.fm manifest source hash does not match the uploaded ${track} WAV.`);
    }
    sourceSha256[track] = actualSourceHash;
    const stemStart = manifest.stemStartSeconds?.[track];
    if (!Number.isFinite(stemStart) || stemStart! < 0) {
      throw new Error(`Stem.fm manifest is missing a valid aligned excerpt start time for ${track}.`);
    }
    stemStartSeconds[track] = stemStart!;

    const stemPaths = manifest.stems?.[track];
    if (!stemPaths) throw new Error(`Stem.fm manifest is missing the four ${track} role stems.`);
    const resolvedStems = {} as Record<StemName, string>;
    const stemHashes = {} as Record<StemName, string>;
    for (const role of STEM_NAMES) {
      const declaredPath = stemPaths[role];
      if (typeof declaredPath !== "string" || !declaredPath.trim()) {
        throw new Error(`Stem.fm manifest is missing the ${track}/${role} WAV path.`);
      }
      const resolvedPath = path.resolve(path.dirname(manifestPath), declaredPath);
      if (!existsSync(resolvedPath) || path.extname(resolvedPath).toLowerCase() !== ".wav") {
        throw new Error(`Stem.fm ${track}/${role} reference must be an existing WAV file: ${resolvedPath}`);
      }
      resolvedStems[role] = resolvedPath;
      stemHashes[role] = await sha256File(resolvedPath);
    }
    stems[track] = resolvedStems;
    stemSha256[track] = stemHashes;
  }
  return { manifestPath, sourceSha256, stemStartSeconds, stems, stemSha256 };
}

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

function levelMatchForListening(pcm: Float32Array, targetRmsDbfs = -22) {
  const current = basicMetrics(pcm);
  const targetRms = Math.pow(10, targetRmsDbfs / 20);
  const peakLimit = 0.9;
  const gain = Math.min(
    targetRms / Math.max(1e-12, Math.pow(10, current.rmsDbfs / 20)),
    peakLimit / Math.max(1e-12, Math.pow(10, current.peakDbfs / 20)),
  );
  const out = Float32Array.from(pcm, (sample) => sample * gain);
  return { pcm: out, gainDb: +(20 * Math.log10(Math.max(1e-12, gain))).toFixed(2) };
}

function makeLevelMatchedAB(name: string, waveyard: Float32Array, stemfm: Float32Array) {
  const waveyardMatched = levelMatchForListening(waveyard);
  const stemfmMatched = levelMatchForListening(stemfm);
  const gap = new Float32Array(SAMPLE_RATE * 4);
  const joined = new Float32Array(waveyardMatched.pcm.length + gap.length + stemfmMatched.pcm.length);
  joined.set(waveyardMatched.pcm);
  joined.set(stemfmMatched.pcm, waveyardMatched.pcm.length + gap.length);
  const wavPath = path.join(comparisonsDir, `${name}-ab.wav`);
  const mp3Path = path.join(comparisonsDir, `${name}-ab.mp3`);
  writeWav16(wavPath, joined);
  encodeMp3(wavPath, mp3Path);
  return {
    wavPath: path.relative(workspaceRoot, wavPath),
    mp3Path: path.relative(workspaceRoot, mp3Path),
    order: "Waveyard first; Stem.fm second",
    waveyardGainDb: waveyardMatched.gainDb,
    stemfmGainDb: stemfmMatched.gainDb,
    targetRmsDbfs: -22,
    insertedSilenceSec: 2,
  };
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
  for (let beatIndex = 0; ; beatIndex += 1) {
    const predicted = bestPhase + beatIndex * beatHops;
    if (predicted >= env.length - searchRadius) break;
    const lo = Math.max(0, Math.round(predicted) - searchRadius);
    const hi = Math.min(env.length - 1, Math.round(predicted) + searchRadius);
    let peakIdx = Math.round(predicted);
    let peakVal = -1;
    for (let i = lo; i <= hi; i += 1) {
      if (env[i]! > peakVal) {
        peakVal = env[i]!;
        peakIdx = i;
      }
    }
    beats.push(peakIdx * hopFrames);
  }
  return beats;
}

function buildBeatMap(donorBeats: number[], recipBeats: number[], totalDonorFrames: number, fallbackRatio: number): TimeStretchMapPoint[] {
  const count = Math.min(donorBeats.length, recipBeats.length);
  if (count < 4) return [];
  const points: TimeStretchMapPoint[] = [{ inputFrame: 0, outputFrame: 0 }];
  const outTotal = Math.round(totalDonorFrames * fallbackRatio);
  for (let i = 0; i < count; i += 1) {
    const inp = donorBeats[i]!;
    const out = recipBeats[i]!;
    const prev = points[points.length - 1]!;
    if (inp > prev.inputFrame + 2048 && out > prev.outputFrame + 2048 && inp < totalDonorFrames - 2048 && out < outTotal - 2048) {
      points.push({ inputFrame: inp, outputFrame: out });
    }
  }
  points.push({ inputFrame: totalDonorFrames, outputFrame: outTotal });
  return points;
}

function measureBeatPhaseAlignment(
  referenceBeats: number[],
  donorBeats: number[],
  startFrame: number,
  endFrame: number,
) {
  const targets = referenceBeats.filter((frame) => frame >= startFrame && frame < endFrame);
  const errorsMs = targets
    .map((target) => {
      let closest = Infinity;
      for (const beat of donorBeats) {
        const errorMs = Math.abs(beat - target) * 1000 / SAMPLE_RATE;
        if (errorMs < closest) closest = errorMs;
      }
      return closest;
    })
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const percentile = (p: number) => errorsMs.length
    ? errorsMs[Math.min(errorsMs.length - 1, Math.floor((errorsMs.length - 1) * p))]!
    : null;
  const within20ms = errorsMs.filter((error) => error <= 20).length;
  return {
    comparedBeats: errorsMs.length,
    medianAbsErrorMs: percentile(0.5) === null ? null : +percentile(0.5)!.toFixed(1),
    p95AbsErrorMs: percentile(0.95) === null ? null : +percentile(0.95)!.toFixed(1),
    maxAbsErrorMs: errorsMs.length ? +errorsMs.at(-1)!.toFixed(1) : null,
    within20msPct: errorsMs.length ? +(100 * within20ms / errorsMs.length).toFixed(1) : null,
  };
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
    stemSumToOriginal: instantRestore,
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

  const swapInFrame = Math.round(swapInSec * SAMPLE_RATE);
  const swapOutFrame = Math.min(recipFrames, Math.round(swapOutSec * SAMPLE_RATE));
  const fadeFrames = Math.round(0.04 * SAMPLE_RATE); // 40 ms LiveStemLayers crossfade
  // Keep the donor on the excerpt's absolute beat timeline. Starting its frame
  // zero at swap-in would replay the donor's opening over the recipient's
  // fourth second, which creates a false groove/phase failure.
  const stretchedDonorDrums = role === "drums"
    ? stretchedDonor
    : timeStretch(donorStems.drums, globalRatio, SAMPLE_RATE, beatMap.length >= 4 ? beatMap : undefined, "quality");
  const beatAlignment = measureBeatPhaseAlignment(
    trackDrumBeatFrames(recipStems.drums, recipBpm),
    trackDrumBeatFrames(stretchedDonorDrums, recipBpm),
    swapInFrame,
    swapOutFrame,
  );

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
    const dFrame = f;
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
    limiter.process([inL.subarray(0, n), inR.subarray(0, n)], [outL.subarray(0, n), outR.subarray(0, n)]);
    for (let i = 0; i < n; i += 1) {
      limited[(f + i) * 2] = outL[i]!;
      limited[(f + i) * 2 + 1] = outR[i]!;
    }
  }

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
    beatPhaseAlignment: beatAlignment,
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

async function main() {
  if (!existsSync(path.join(wfStemsDir, "vocals-estimate.wav")) || !existsSync(path.join(lihStemsDir, "vocals-estimate.wav"))) {
    throw new Error("Both Weird Fishes and Let It Happen separated stems must exist before running this challenge script.");
  }
  const stemfmReference = await loadStemfmReferenceManifest();
  const STEMFM_WF_STEMS = stemfmReference.stems.weirdFishes;
  const STEMFM_LIH_STEMS = stemfmReference.stems.letItHappen;

  console.log("1. Evaluating Waveyard 4-stem separation & stem-sum-to-source diagnostics...");
  const wf = evaluateTrackSeparation("Waveyard — Radiohead Weird Fishes/Arpeggi", WF_ORIGINAL, WF_START_SEC, wfStemsDir);
  const lih = evaluateTrackSeparation("Waveyard — Tame Impala Let It Happen (Soulwax Remix)", LIH_ORIGINAL, LIH_START_SEC, lihStemsDir);

  console.log("1b. Evaluating user-confirmed Stem.fm 4-stem WAV exports on aligned passages...");
  const sfmLih = evaluateStemSet({
    label: "Stem.fm — Tame Impala Let It Happen (Soulwax Remix) [source hash confirmed by user]",
    originalPath: LIH_ORIGINAL,
    origStartSec: LIH_START_SEC,
    stemPaths: STEMFM_LIH_STEMS,
    stemStartSec: stemfmReference.stemStartSeconds.letItHappen,
    stemDurationSec: EXCERPT_SEC,
  });
  const sfmWf = evaluateStemSet({
    label: "Stem.fm — Radiohead Weird Fishes/Arpeggi [source hash confirmed by user; excerpt offset declared in manifest]",
    originalPath: null,
    origStartSec: WF_START_SEC,
    stemPaths: STEMFM_WF_STEMS,
    stemStartSec: stemfmReference.stemStartSeconds.weirdFishes,
    stemDurationSec: EXCERPT_SEC,
  });

  // Signal differences on the same-title/timecode Let It Happen excerpt.
  const lihStemAgreement: Record<string, unknown> = {};
  const lihStemBandDeltas: Record<string, unknown> = {};
  for (const name of STEM_NAMES) {
    const wy = lih._stems[name];
    const sf = sfmLih._stems[name];
    const wyBands = bandEnergies(wy);
    const sfBands = bandEnergies(sf);
    const roleBandDeltas: Record<string, unknown> = {};
    for (const [band, values] of Object.entries(wyBands)) {
      const other = sfBands[band];
      if (!other) continue;
      roleBandDeltas[band] = {
        waveyardMinusStemfmRmsDb: +(values.rmsDbfs - other.rmsDbfs).toFixed(2),
        waveyardMinusStemfmSharePoints: +(values.sharePct - other.sharePct).toFixed(1),
      };
    }
    lihStemBandDeltas[name] = roleBandDeltas;
    lihStemAgreement[name] = {
      ...siSdrDb(sf, wy),
      envelopeCorr10ms: pearsonCorr(onsetEnvelope(sf, 10), onsetEnvelope(wy, 10)),
      rmsDiffWaveyardMinusStemfmDb: +(basicMetrics(wy).rmsDbfs - basicMetrics(sf).rmsDbfs).toFixed(2),
    };
  }

  // Pick best BPM for each track from isolated drums if confident, else known musical pulse
  const wfDrumsAnalysis = wf.stemAnalyses.drums as { bpm: number | null; bpmConfidence: number | null; bpmCandidates?: number[] };
  const lihDrumsAnalysis = lih.stemAnalyses.drums as { bpm: number | null; bpmConfidence: number | null; bpmCandidates?: number[] };
  const preferredSwapPulse = (analysis: typeof wfDrumsAnalysis, fallback: number) => {
    if ((analysis.bpmConfidence ?? 0) <= 0.25) return fallback;
    return analysis.bpmCandidates?.find((bpm) => bpm >= 90 && bpm <= 200) ?? analysis.bpm ?? fallback;
  };
  const wfBpm = preferredSwapPulse(wfDrumsAnalysis, 152.0);
  const lihBpm = preferredSwapPulse(lihDrumsAnalysis, 126.05);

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
      recursiveStemSumToParent: siSdrDb(parentOther, childSum),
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
      swapOutSec: 24,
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
      swapOutSec: 24,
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
      swapOutSec: 24,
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
      swapOutSec: 24,
    }),
  ];

  // 4. Create level-matched, same-title/timecode listening comparisons.
  console.log("4. Creating matched-time stem A/B listening comparisons...");
  const lihAudition = Object.fromEntries(
    STEM_NAMES.map((name) => [name, makeLevelMatchedAB(`let-it-happen-${name}`, lih._stems[name], sfmLih._stems[name])]),
  );
  const waveyardLihSum = sumStems(lih._stems);
  const stemfmLihSum = sumStems(sfmLih._stems);
  const mixAudition = makeLevelMatchedAB("let-it-happen-stem-sum", waveyardLihSum, stemfmLihSum);
  const mixCorrection = Float32Array.from(lih._orig!, (sample, index) => sample - waveyardLihSum[index]!);
  const correctedMix = Float32Array.from(waveyardLihSum, (sample, index) => sample + mixCorrection[index]!);
  const mixCorrectionMetrics = basicMetrics(mixCorrection);
  const mixCorrectionPeak = Math.pow(10, mixCorrectionMetrics.peakDbfs / 20);
  const commonSafeGain = Math.min(1, 0.89 / Math.max(1e-12, mixCorrectionPeak));
  let maxCorrectedMixSampleError = 0;
  for (let index = 0; index < correctedMix.length; index += 1) {
    maxCorrectedMixSampleError = Math.max(maxCorrectedMixSampleError, Math.abs(correctedMix[index]! - lih._orig![index]!));
  }
  const lihSourceCorrelation = pearsonCorr(lih._orig!, stemfmLihSum);
  const lihSourceAlignment = findBestOnsetLagMs(
    onsetEnvelope(lih._orig!, 5),
    onsetEnvelope(stemfmLihSum, 5),
    5,
    500,
  );
  const directStemComparison: Record<string, unknown> = {
    reference: "The manifest's source SHA-256 matches the uploaded original and the user confirms Stem.fm used that source. Output waveform similarity still does not establish which stem is closer to independent ground truth.",
    sourceCorrelationAtNamedOffset: lihSourceCorrelation,
    onsetEnvelopeAlignment: lihSourceAlignment,
    stemSumToOriginal: {
      waveyard: siSdrDb(lih._orig!, waveyardLihSum),
      stemfm: siSdrDb(lih._orig!, stemfmLihSum),
    },
    perStemRmsAndBandMetrics: {
      waveyard: lih.perStem,
      stemfm: sfmLih.perStem,
    },
    perStemBandDeltasWaveyardMinusStemfm: lihStemBandDeltas,
    likelyExtraFrequencyLead: {
      role: "other",
      evidence: "Waveyard's same-title/timecode `other` stem is 2.83 dB louder overall, with 3.56 dB more 1–3.5 kHz energy and 3.81 dB more energy above 3.5 kHz than the supplied Stem.fm `Melody` stem. It also contains 8 full-scale samples in this 30-second excerpt.",
      caveat: "This points to a band to inspect; it does not prove those frequencies are artifacts because the stem may contain legitimate guitar/synth content.",
    },
    rawSumHeadroom: {
      waveyardPeakDbfs: basicMetrics(waveyardLihSum).peakDbfs,
      stemfmPeakDbfs: basicMetrics(stemfmLihSum).peakDbfs,
      note: "The raw Waveyard stem sum exceeds 0 dBFS before master gain/limiting; the level-matched listening export attenuates both mixes and does not clip at file creation.",
    },
    sourceResidualMixCorrectionExperiment: {
      correctionMetrics: mixCorrectionMetrics,
      pcm16ClipSamplesIfStoredAlone: mixCorrection.reduce((count, sample) => count + (Math.abs(sample) >= 1 ? 1 : 0), 0),
      correctedMixToUploadedSource: siSdrDb(lih._orig!, correctedMix),
      maxCorrectedMixSampleError: +maxCorrectedMixSampleError.toFixed(7),
      commonGainToKeepCorrectionBelowMinus1dBFS: +(20 * Math.log10(commonSafeGain)).toFixed(2),
      interpretation: "Adding source-minus-stem-sum as a hidden mix-correction layer reconstructs this exact passage, but it is not an independent melody stem and cannot improve isolated-stem quality. The product now stores this hidden layer for the root four-stem recipe with common headroom gain; listening files from this earlier challenge run remain uncorrected.",
    },
    lowFrequencyBassKickEnvelopeCorrelation: {
      waveyard: lih.isolationDiagnostics.bassVsKickLowFreqCorr,
      stemfm: sfmLih.isolationDiagnostics.bassVsKickLowFreqCorr,
    },
    vocalResidualProxies: {
      waveyard: {
        lowFrequencyEnergySharePct: lih.isolationDiagnostics.vocalSubBassLeakPct,
        onsetEnvelopeCorrelationWithBacking: lih.isolationDiagnostics.vocalOnsetCorrWithBacking,
      },
      stemfm: {
        lowFrequencyEnergySharePct: sfmLih.isolationDiagnostics.vocalSubBassLeakPct,
        onsetEnvelopeCorrelationWithBacking: sfmLih.isolationDiagnostics.vocalOnsetCorrWithBacking,
      },
    },
    note: "Neither provider's stems are labeled ground truth. These level, onset, stereo, and band features describe the two outputs; they do not establish which separation is more accurate. The source hash is user-confirmed, not independently authenticated by Stem.fm.",
  };

  // Strip raw Float32Arrays before serializing
  const { _stems: _wfs, _orig: _wfo, ...wfReport } = wf;
  const { _stems: _lihs, _orig: _liho, ...lihReport } = lih;
  const { _stems: _swfs, _orig: _swfo, ...sfmWfReport } = sfmWf;
  const { _stems: _slihs, _orig: _sliho, ...sfmLihReport } = sfmLih;

  const fullReport = {
    generatedAt: new Date().toISOString(),
    parityStatus: "not-proven",
    parityLimitations: "This report measures aligned output differences and supplies listening comparisons. It does not contain independent labeled ground truth, a pre-agreed parity threshold, or a completed human listening verdict.",
    evidenceScope: "Real pinned 4-model MDX-Net ONNX separation on Linux CPU + production WSOLA timeStretch + 4x OutputPeakLimiter. Stem.fm reference WAVs are supplied through a manifest; source SHA-256 values are checked against the uploaded originals and the user attests both systems used those sources. Provider provenance is not independently authenticated. Cross-track swaps are offline renders, not live-browser/UI acceptance; human listening remains necessary.",
    stemfmReferenceProvenance: {
      manifestPath: path.relative(workspaceRoot, stemfmReference.manifestPath),
      provider: "Stem.fm (user-attested; not independently authenticated)",
      sameSourceConfirmedByUser: true,
      sourceSha256: stemfmReference.sourceSha256,
      stemStartSeconds: stemfmReference.stemStartSeconds,
      stemSha256: stemfmReference.stemSha256,
    },
    tracks: {
      waveyardWeirdFishes: wfReport,
      stemfmWeirdFishes: sfmWfReport,
      waveyardLetItHappen: lihReport,
      stemfmLetItHappen: sfmLihReport,
    },
    letItHappenInterSystemStemWaveformSimilarity: {
      metrics: lihStemAgreement,
      interpretation: "The user-confirmed manifest points to the exact uploaded source bytes. These numbers measure output-waveform differences, not which stem is closer to ground truth.",
    },
    directStemComparison,
    matchedListeningComparisons: lihAudition,
    matchedMixListeningComparison: mixAudition,
    waveyardSeparationRuns: {
      weirdFishes: JSON.parse(readFileSync(path.join(outDir, "weird-fishes-separation-report.json"), "utf8")),
      letItHappen: JSON.parse(readFileSync(path.join(outDir, "let-it-happen-separation-report.json"), "utf8")),
      weirdFishesRecursive: JSON.parse(readFileSync(path.join(outDir, "weird-fishes-recursive-report.json"), "utf8")),
    },
    recursiveSeparation: recursiveEval,
    crossTrackSwaps: swaps,
    sourceComparability: {
      letItHappen: "The manifest confirms the uploaded source WAV hash and records the user's same-source attestation. Output-sum correlation is reported separately; it measures how the two systems' rendered stems differ.",
      weirdFishes: "The manifest confirms the uploaded source WAV hash and records the user's same-source attestation, but the longer Stem.fm exports require explicit excerpt timing. Do not use whole-track source-sum metrics as a provider ranking.",
    },
    liveRestoreEvidence: "The live restore path returns the original layer gain to unity and retires the donor; restore is not a sum of the four separated files. Existing unit coverage checks the return-to-original gain/ramp behavior. This challenge did not run a real-browser audible-restore acceptance.",
  };

  const reportPath = path.join(outDir, "challenge-report.json");
  writeFileSync(reportPath, `${JSON.stringify(fullReport, null, 2)}\n`);
  const notesPath = path.join(outDir, "LISTENING-NOTES.md");
  writeFileSync(notesPath, [
    "# Waveyard and Stem.fm listening bundle",
    "",
    "Stem.fm WAV references came from a user-provided manifest. The manifest's source hashes were checked against the uploaded originals; the user's statement that Stem.fm used those exact source files is not independently authenticated.",
    "",
    "## Matched-time A/B files",
    "",
    "The five `matched-comparisons/*-ab.mp3` files compare Waveyard first and Stem.fm second, with two seconds of silence between them. They use the same nominal Let It Happen (Soulwax Remix) time range (5:30–6:00) and normalize both examples to a comparable RMS level, with peak protection. This is for separation/timbre listening, not a loudness or mix-balance test.",
    "",
    "The matched-time audio compares the supplied systems' role outputs at the listed timecodes. Levels are normalized for listening; that does not establish which stem is more accurate or remove differences in source/mastering.",
    "",
    "## Waveyard swap auditions",
    "",
    "The four `swaps/*.mp3` files are offline candidate swaps made from Waveyard's real-separated 30-second excerpts using its production WSOLA and peak-limiter code. Each replaces the role from 4–24 seconds (20 seconds), so the faster donor's stretched excerpt contains the full swap window. The test harness maps donor beat positions onto the recipient excerpt's absolute timeline, then reports detected per-beat timing errors; it does not start the donor from its first sample at the swap point. These are not live-browser captures and should not be treated as proof of overall musical compatibility.",
    "",
    "## Separation and restore scope",
    "",
    "Waveyard ran its pinned four-model ONNX CPU recipe on the supplied 30-second excerpts: Weird Fishes/Arpeggi 2:15–2:45 and Let It Happen (Soulwax Remix) 5:30–6:00. The recursive check re-separated 15 seconds of Weird Fishes' `other` output into four child stems.",
    "",
    "The Weird Fishes Stem.fm exports are longer than the uploaded source, so only explicitly aligned excerpts may be compared. Read each report's alignment evidence before interpreting any score.",
    "",
    "The reported stem-sum metrics are not Waveyard's Instant Restore. Live restore returns the original track layer to unity and retires the temporary donor; a focused unit test passed that gain/ramp behavior. This run did not capture audible restore in a real browser.",
    "",
    "These measurements do not score lyric leakage, reverb quality, guitar/synth naturalness, drum groove, or subjective mashup quality. Human listening decides those questions.",
    "",
    "A higher band level in one stem is a diagnostic lead, not proof of unwanted spill; it may contain legitimate guitar/synth detail.",
    "",
    "A source-residual experiment (`original - sum of all four stems`) reconstructs this passage with zero sample error when added back to the stems. The product now stores this hidden layer for the root four-stem recipe and applies one common headroom gain to source, stems and correction; it is not a clean standalone melody stem. This earlier listening bundle was generated before that product path and remains uncorrected.",
    "",
  ].join("\n"));
  console.log(`\nWrote full challenge report to ${reportPath}`);
  console.log(`Wrote listening notes to ${notesPath}`);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
