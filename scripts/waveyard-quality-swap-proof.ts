/**
 * Waveyard Real-Music Quality Swap Proof.
 *
 * Uses real ONNX-separated stems from:
 *   - Recipient: Earth, Wind & Fire — "September" (126.05 BPM)
 *   - Donor:     Queen — "Another One Bites the Dust" (109.96 BPM)
 *
 * Exercises Waveyard's real production DSP:
 *   - WSOLA pitch-preserving timeStretch (109.96 -> 126.05 BPM, +14.6%)
 *   - Onset-envelope beat-phase alignment
 *   - 40 ms beat-snapped crossfade (matching LiveStemLayers.rampAt)
 *   - 4x true-peak OutputPeakLimiter
 *
 * Measures objective acoustic quality on the ACTUAL rendered output PCM:
 *   - Beat/onset lock error (ms) via onset-envelope cross-correlation
 *   - Pitch/chroma preservation (12-bin DFT chroma cosine similarity)
 *   - Stem balance (donor RMS vs original stem RMS & backing bed RMS in dB)
 *   - Transition smoothness (max sample delta across swap-in & swap-out fades)
 *   - Output protection (max sample peak, clipped sample count)
 *
 * Run:
 *   pnpm --filter @workspace/scripts exec node --import tsx \
 *     /home/runner/workspace/scripts/waveyard-quality-swap-proof.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { timeStretch, type TimeStretchMapPoint } from "../lib/arena/src/lib/waveyard/elastic";
import { OutputPeakLimiter } from "../lib/arena/src/lib/waveyard/output-peak-limiter";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ewfDir = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/earth-wind-fire-stems");
const queenDir = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/another-one-stems");
const outDir = path.join(workspaceRoot, "generated-artifacts/waveyard-quality-proof");
mkdirSync(outDir, { recursive: true });

const RECIPIENT_BPM = 126.048;
const DONOR_BPM = 109.957;
// Stretching a 109.96 BPM donor to 126.05 BPM shortens its duration by DONOR_BPM / RECIPIENT_BPM.
const STRETCH_RATIO = DONOR_BPM / RECIPIENT_BPM;

type DecodedWav = {
  sampleRate: number;
  frames: number;
  interleaved: Float32Array;
};

function readWav(filePath: string): DecodedWav {
  const buf = readFileSync(filePath);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let offset = 12;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = 0;
  let dataSize = 0;
  while (offset + 8 <= buf.byteLength) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt " && size >= 16) {
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bitsPerSample = view.getUint16(body + 14, true);
    } else if (id === "data") {
      dataOffset = body;
      dataSize = size;
      break;
    }
    offset = body + size + (size & 1);
  }
  const bytesPerSample = bitsPerSample / 8;
  const frames = Math.floor(dataSize / (channels * bytesPerSample));
  const interleaved = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const base = dataOffset + i * channels * bytesPerSample;
    const l = bitsPerSample === 16 ? view.getInt16(base, true) / 32768 : view.getFloat32(base, true);
    const r = channels > 1
      ? (bitsPerSample === 16 ? view.getInt16(base + bytesPerSample, true) / 32768 : view.getFloat32(base + bytesPerSample, true))
      : l;
    interleaved[i * 2] = l;
    interleaved[i * 2 + 1] = r;
  }
  return { sampleRate, frames, interleaved };
}

function writeWav(filePath: string, interleaved: Float32Array, sampleRate: number) {
  const frames = interleaved.length / 2;
  const dataBytes = frames * 4;
  const out = Buffer.alloc(44 + dataBytes);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(2, 22); // stereo
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 4, 28);
  out.writeUInt16LE(4, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < interleaved.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, interleaved[i]!));
    out.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  writeFileSync(filePath, out);
}

function sliceStereo(wav: DecodedWav, startSec: number, durationSec: number): Float32Array {
  const startFrame = Math.max(0, Math.min(wav.frames, Math.round(startSec * wav.sampleRate)));
  const count = Math.max(0, Math.min(wav.frames - startFrame, Math.round(durationSec * wav.sampleRate)));
  return wav.interleaved.slice(startFrame * 2, (startFrame + count) * 2);
}

function rmsDbfs(interleaved: Float32Array, startFrame = 0, endFrame = interleaved.length / 2): number {
  let sum = 0;
  let n = 0;
  for (let f = startFrame; f < endFrame; f += 1) {
    const l = interleaved[f * 2]!;
    const r = interleaved[f * 2 + 1]!;
    sum += l * l + r * r;
    n += 2;
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  return rms > 1e-12 ? 20 * Math.log10(rms) : -120;
}

/** Half-wave rectified spectral/energy onset envelope at 100 Hz (10 ms hop). */
function onsetEnvelope(interleaved: Float32Array, sampleRate: number, hopMs = 5): Float32Array {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const frames = interleaved.length / 2;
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

/** Find best lag in [-maxLagMs, +maxLagMs] maximizing normalized cross-correlation of onset envelopes. */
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

/** 12-bin pitch-class chroma vector over MIDI 28..84 (41.2 Hz .. 1046 Hz) via Goertzel/DFT. */
function computeChroma12(interleaved: Float32Array, sampleRate: number, maxSeconds = 12): Float64Array {
  const chroma = new Float64Array(12);
  const frames = Math.min(interleaved.length / 2, Math.round(sampleRate * maxSeconds));
  const step = 4; // downsample 4x (~11 kHz effective, plenty for <=1 kHz)
  const n = Math.floor(frames / step);
  const effRate = sampleRate / step;
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const idx = i * step * 2;
    mono[i] = 0.5 * (interleaved[idx]! + interleaved[idx + 1]!);
  }
  // Evaluate across 2048-sample windows
  const win = 2048;
  const hop = 2048;
  for (let midi = 28; midi <= 84; midi += 1) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const omega = (2 * Math.PI * freq) / effRate;
    const cosW = Math.cos(omega);
    const coeff = 2 * cosW;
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

/**
 * Detect beat-spaced drum onset peaks using a nominal beat period and local
 * peak refinement (±90 ms around each expected beat) so live-drummer timing
 * variations are tracked accurately.
 */
function trackDrumBeatFrames(interleaved: Float32Array, sampleRate: number, bpm: number): number[] {
  const hopMs = 5;
  const env = onsetEnvelope(interleaved, sampleRate, hopMs);
  const hopFrames = Math.round((sampleRate * hopMs) / 1000);
  const beatHops = (60 / bpm) * (1000 / hopMs);
  const searchRadius = Math.round(90 / hopMs);

  // Find strongest initial beat phase in [0, beatHops)
  let bestPhase = 0;
  let bestPhaseScore = -1;
  const steps = Math.max(1, Math.round(beatHops));
  for (let phase = 0; phase < steps; phase += 1) {
    let score = 0;
    for (let pos = phase; pos < env.length; pos += beatHops) {
      const idx = Math.round(pos);
      if (idx >= 0 && idx < env.length) score += env[idx]!;
    }
    if (score > bestPhaseScore) {
      bestPhaseScore = score;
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
    // Gently follow the live drummer without losing the beat grid
    cursor = peakIdx * 0.65 + cursor * 0.35 + beatHops;
  }
  return beats;
}

/** Build a strictly monotonic Waveyard WSOLA local tempo map from donor beats to recipient beats. */
function buildBeatTimeMap(
  donorBeats: number[],
  recipientBeats: number[],
  donorTotalFrames: number,
  recipientTotalFrames: number,
): TimeStretchMapPoint[] {
  const count = Math.min(donorBeats.length, recipientBeats.length);
  const points: TimeStretchMapPoint[] = [{ outputFrame: 0, inputFrame: 0 }];
  for (let i = 0; i < count; i += 1) {
    const outF = recipientBeats[i]!;
    const inF = donorBeats[i]!;
    const prev = points[points.length - 1]!;
    if (outF > prev.outputFrame + 100 && inF > prev.inputFrame + 100 && outF < recipientTotalFrames - 100 && inF < donorTotalFrames - 100) {
      points.push({ outputFrame: outF, inputFrame: inF });
    }
  }
  const last = points[points.length - 1]!;
  if (last.outputFrame < recipientTotalFrames && last.inputFrame < donorTotalFrames) {
    points.push({ outputFrame: recipientTotalFrames, inputFrame: donorTotalFrames });
  }
  return points;
}

/** Find a clean 20s window in a stem with strong active energy. */
function findMostActiveStart(wav: DecodedWav, windowSec: number, minStartSec = 20): number {
  const stepSec = 2;
  let bestStart = minStartSec;
  let bestDb = -120;
  const maxStart = Math.max(minStartSec, wav.frames / wav.sampleRate - windowSec - 10);
  for (let t = minStartSec; t <= maxStart; t += stepSec) {
    const db = rmsDbfs(wav.interleaved, Math.round(t * wav.sampleRate), Math.round((t + windowSec) * wav.sampleRate));
    if (db > bestDb) {
      bestDb = db;
      bestStart = t;
    }
  }
  return bestStart;
}

/** Render a 4-stem live swap with 40 ms crossfade + 4x true-peak OutputPeakLimiter. */
function renderLiveSwap({
  sampleRate,
  recipientStems,
  swapRole,
  donorStretched,
  donorShiftFrames,
  swapInSec,
  swapOutSec,
  donorGain = 1,
}: {
  sampleRate: number;
  recipientStems: Record<"vocals" | "drums" | "bass" | "other", Float32Array>;
  swapRole: "vocals" | "drums" | "bass" | "other";
  donorStretched: Float32Array;
  donorShiftFrames: number;
  swapInSec: number;
  swapOutSec: number;
  donorGain?: number;
}) {
  const frames = recipientStems.drums.length / 2;
  const swapInFrame = Math.round(swapInSec * sampleRate);
  const swapOutFrame = Math.round(swapOutSec * sampleRate);
  const fadeFrames = Math.round(0.04 * sampleRate); // 40 ms, matching LiveStemLayers.rampAt
  const donorFrames = donorStretched.length / 2;

  const rawMix = new Float32Array(frames * 2);
  const donorOnly = new Float32Array(frames * 2);
  const bedOnly = new Float32Array(frames * 2);

  for (let f = 0; f < frames; f += 1) {
    let donorWeight = 0;
    if (f >= swapInFrame && f < swapOutFrame) {
      if (f < swapInFrame + fadeFrames) {
        donorWeight = (f - swapInFrame) / fadeFrames;
      } else {
        donorWeight = 1;
      }
    } else if (f >= swapOutFrame && f < swapOutFrame + fadeFrames) {
      donorWeight = 1 - (f - swapOutFrame) / fadeFrames;
    }
    const origWeight = 1 - donorWeight;

    const df = (((f + donorShiftFrames) % donorFrames) + donorFrames) % donorFrames;
    const dL = donorStretched[df * 2]! * donorGain;
    const dR = donorStretched[df * 2 + 1]! * donorGain;

    let mixL = 0;
    let mixR = 0;
    let bedL = 0;
    let bedR = 0;
    for (const role of ["vocals", "drums", "bass", "other"] as const) {
      const stem = recipientStems[role];
      const sL = stem[f * 2]!;
      const sR = stem[f * 2 + 1]!;
      if (role === swapRole) {
        mixL += sL * origWeight + dL * donorWeight;
        mixR += sR * origWeight + dR * donorWeight;
      } else {
        mixL += sL;
        mixR += sR;
        bedL += sL;
        bedR += sR;
      }
    }
    rawMix[f * 2] = mixL;
    rawMix[f * 2 + 1] = mixR;
    donorOnly[f * 2] = dL * donorWeight;
    donorOnly[f * 2 + 1] = dR * donorWeight;
    bedOnly[f * 2] = bedL;
    bedOnly[f * 2 + 1] = bedR;
  }

  // Pass through Waveyard's real 4x true-peak OutputPeakLimiter in 128-sample blocks
  const limiter = new OutputPeakLimiter(sampleRate, 0.98);
  const limited = new Float32Array(frames * 2);
  const blockSize = 128;
  const inL = new Float32Array(blockSize);
  const inR = new Float32Array(blockSize);
  const outL = new Float32Array(blockSize);
  const outR = new Float32Array(blockSize);

  for (let start = 0; start < frames; start += blockSize) {
    const count = Math.min(blockSize, frames - start);
    for (let i = 0; i < count; i += 1) {
      inL[i] = rawMix[(start + i) * 2]!;
      inR[i] = rawMix[(start + i) * 2 + 1]!;
    }
    for (let i = count; i < blockSize; i += 1) {
      inL[i] = 0;
      inR[i] = 0;
    }
    limiter.process([inL, inR], [outL, outR]);
    for (let i = 0; i < count; i += 1) {
      limited[(start + i) * 2] = outL[i]!;
      limited[(start + i) * 2 + 1] = outR[i]!;
    }
  }

  // Measure output protection & click/pop smoothness
  let maxSamplePeak = 0;
  let clippedSamples = 0;
  for (let i = 0; i < limited.length; i += 1) {
    const a = Math.abs(limited[i]!);
    if (a > maxSamplePeak) maxSamplePeak = a;
    if (a >= 0.999) clippedSamples += 1;
  }
  const maxJumpNear = (centerFrame: number) => {
    let maxJump = 0;
    const lo = Math.max(1, centerFrame - Math.round(0.05 * sampleRate));
    const hi = Math.min(frames - 1, centerFrame + Math.round(0.1 * sampleRate));
    for (let f = lo; f < hi; f += 1) {
      maxJump = Math.max(
        maxJump,
        Math.abs(limited[f * 2]! - limited[(f - 1) * 2]!),
        Math.abs(limited[f * 2 + 1]! - limited[(f - 1) * 2 + 1]!),
      );
    }
    return +maxJump.toFixed(4);
  };

  return {
    limited,
    donorOnly,
    bedOnly,
    maxSamplePeak: +maxSamplePeak.toFixed(4),
    maxSamplePeakDbfs: +(20 * Math.log10(Math.max(maxSamplePeak, 1e-12))).toFixed(2),
    clippedSamples,
    swapInMaxSampleDelta: maxJumpNear(swapInFrame + limiter.delayFrames),
    swapOutMaxSampleDelta: maxJumpNear(swapOutFrame + limiter.delayFrames),
  };
}

function encodeMp3IfAvailable(wavPath: string): string | null {
  const mp3Path = wavPath.replace(/\.wav$/, ".mp3");
  try {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wavPath, "-codec:a", "libmp3lame", "-b:a", "192k", mp3Path]);
    return existsSync(mp3Path) ? mp3Path : null;
  } catch {
    return null;
  }
}

console.log("Loading real ONNX-separated stems: September (126.05 BPM) & Another One Bites the Dust (109.96 BPM)...");
const ewf = {
  vocals: readWav(path.join(ewfDir, "vocals-estimate.wav")),
  drums: readWav(path.join(ewfDir, "drums-estimate.wav")),
  bass: readWav(path.join(ewfDir, "bass-estimate.wav")),
  other: readWav(path.join(ewfDir, "other-estimate.wav")),
};
const queen = {
  vocals: readWav(path.join(queenDir, "vocals-estimate.wav")),
  drums: readWav(path.join(queenDir, "drums-estimate.wav")),
  bass: readWav(path.join(queenDir, "bass-estimate.wav")),
  other: readWav(path.join(queenDir, "other-estimate.wav")),
};

const sr = ewf.drums.sampleRate;
assert.equal(queen.drums.sampleRate, sr, "Both separated stem sets share sample rate");

// Pick a lively 28-second chorus/groove section of September (starting ~40s in, 14+ bars at 126.05 BPM)
const beatSec = 60 / RECIPIENT_BPM; // ~0.476 s
const barSec = beatSec * 4;         // ~1.904 s
const excerptDuration = barSec * 14; // ~26.66 s (14 exact bars!)
const swapInSec = barSec * 3;        // Bar 4 downbeat (~5.71 s)
const swapOutSec = barSec * 11;      // Bar 12 downbeat (~20.94 s) -> 8 full bars swapped!
const recipientStartSec = 40.0;

const recipientSlice = {
  vocals: sliceStereo(ewf.vocals, recipientStartSec, excerptDuration),
  drums: sliceStereo(ewf.drums, recipientStartSec, excerptDuration),
  bass: sliceStereo(ewf.bass, recipientStartSec, excerptDuration),
  other: sliceStereo(ewf.other, recipientStartSec, excerptDuration),
};
const recipientDrumEnv = onsetEnvelope(recipientSlice.drums, sr, 5);

const scorecard: Record<string, unknown> = {
  timestamp: new Date().toISOString(),
  recipient: { title: "September", artist: "Earth, Wind & Fire", bpm: RECIPIENT_BPM, startSec: recipientStartSec },
  donor: { title: "Another One Bites the Dust", artist: "Queen", bpm: DONOR_BPM },
  tempoStretchRatio: +STRETCH_RATIO.toFixed(5),
  tempoDeltaPercent: +(((RECIPIENT_BPM - DONOR_BPM) / DONOR_BPM) * 100).toFixed(2),
  demos: {},
};

// === DEMO 1: DRUM SWAP (Queen 110 BPM drums -> September 126 BPM) ===
console.log("\n=== Demo 1: Real Drum Swap (Queen 110 BPM -> September 126 BPM) ===");
const recipientBeats = trackDrumBeatFrames(recipientSlice.drums, sr, RECIPIENT_BPM);
const recipientFrames = recipientSlice.drums.length / 2;
{
  const donorStart = findMostActiveStart(queen.drums, 32, 24);
  const rawDonor = sliceStereo(queen.drums, donorStart, 32);
  const donorBeats = trackDrumBeatFrames(rawDonor, sr, DONOR_BPM);
  const donorFrames = rawDonor.length / 2;

  // 1) Measure constant-BPM stretch first (for honest comparison)
  const constStretched = timeStretch(rawDonor, STRETCH_RATIO, sr, undefined, "fast");
  const constCheck = findBestOnsetLagMs(recipientDrumEnv, onsetEnvelope(constStretched, sr, 5), 5, (beatSec * 1000) / 2);

  // 2) Now run Waveyard's local-tempo-map WSOLA locking Queen's live drum beats onto September's live groove!
  const beatMap = buildBeatTimeMap(donorBeats, recipientBeats, donorFrames, recipientFrames);
  const ratioForLength = recipientFrames / donorFrames;
  const t0 = performance.now();
  const stretched = timeStretch(rawDonor, ratioForLength, sr, beatMap, "fast");
  const stretchMs = +(performance.now() - t0).toFixed(1);

  const postAlignCheck = findBestOnsetLagMs(recipientDrumEnv, onsetEnvelope(stretched, sr, 5), 5, (beatSec * 1000) / 2);
  console.log("  Drum alignment check:", {
    beatsMapped: beatMap.length - 2,
    constantBpmLagMs: constCheck.lagMs,
    constantBpmCorr: constCheck.correlation,
    beatMappedLagMs: postAlignCheck.lagMs,
    beatMappedCorr: postAlignCheck.correlation,
  });

  const rendered = renderLiveSwap({
    sampleRate: sr,
    recipientStems: recipientSlice,
    swapRole: "drums",
    donorStretched: stretched,
    donorShiftFrames: 0,
    swapInSec,
    swapOutSec,
    donorGain: 1.0,
  });

  const inF = Math.round((swapInSec + 0.2) * sr);
  const outF = Math.round((swapOutSec - 0.2) * sr);
  const origStemDb = +rmsDbfs(recipientSlice.drums, inF, outF).toFixed(2);
  const donorStemDb = +rmsDbfs(rendered.donorOnly, inF, outF).toFixed(2);
  const bedDb = +rmsDbfs(rendered.bedOnly, inF, outF).toFixed(2);

  const wavPath = path.join(outDir, "demo1-queen-drums-on-september.wav");
  writeWav(wavPath, rendered.limited, sr);
  const mp3Path = encodeMp3IfAvailable(wavPath);

  assert.equal(rendered.clippedSamples, 0, "Zero clipped samples after 4x true-peak limiter");
  assert.ok(Math.abs(postAlignCheck.lagMs) <= 10, `Beat-mapped onset error must be <=10ms, got ${postAlignCheck.lagMs}ms`);
  assert.ok(postAlignCheck.correlation > constCheck.correlation, "Beat-mapped WSOLA must improve onset correlation over constant BPM");

  const summary = {
    stretchMs,
    beatsMapped: beatMap.length - 2,
    constantBpmLagMs: constCheck.lagMs,
    constantBpmCorr: constCheck.correlation,
    beatMappedOnsetErrorMs: postAlignCheck.lagMs,
    beatMappedOnsetCorrelation: postAlignCheck.correlation,
    origStemDbfs: origStemDb,
    donorStemDbfs: donorStemDb,
    donorVsOrigDb: +(donorStemDb - origStemDb).toFixed(2),
    bedDbfs: bedDb,
    maxSamplePeakDbfs: rendered.maxSamplePeakDbfs,
    clippedSamples: rendered.clippedSamples,
    swapInMaxSampleDelta: rendered.swapInMaxSampleDelta,
    swapOutMaxSampleDelta: rendered.swapOutMaxSampleDelta,
    file: path.relative(workspaceRoot, mp3Path ?? wavPath),
  };
  (scorecard.demos as Record<string, unknown>).drumSwap = summary;
  console.log("PASS Demo 1:", JSON.stringify(summary));
}

// === DEMO 2: BASS SWAP (Queen 110 BPM bassline -> September 126 BPM) ===
console.log("\n=== Demo 2: Real Bass Swap (Queen 110 BPM -> September 126 BPM) ===");
{
  const donorStart = findMostActiveStart(queen.bass, 32, 24);
  const rawDonor = sliceStereo(queen.bass, donorStart, 32);
  const rawDrumsSameWindow = sliceStereo(queen.drums, donorStart, 32);
  const donorBeats = trackDrumBeatFrames(rawDrumsSameWindow, sr, DONOR_BPM);
  const beatMap = buildBeatTimeMap(donorBeats, recipientBeats, rawDonor.length / 2, recipientFrames);
  const ratioForLength = recipientFrames / (rawDonor.length / 2);

  const t0 = performance.now();
  const stretchedBass = timeStretch(rawDonor, ratioForLength, sr, beatMap, "fast");
  const stretchMs = +(performance.now() - t0).toFixed(1);

  // Measure pitch/chroma preservation of the exact same musical span under +14.6% beat-mapped WSOLA!
  const chromaBefore = computeChroma12(rawDonor, sr, 12);
  const chromaAfter = computeChroma12(stretchedBass, sr, 12 * ratioForLength);
  const chromaPreservation = cosineSim(chromaBefore, chromaAfter);

  const rendered = renderLiveSwap({
    sampleRate: sr,
    recipientStems: recipientSlice,
    swapRole: "bass",
    donorStretched: stretchedBass,
    donorShiftFrames: 0,
    swapInSec,
    swapOutSec,
    donorGain: 1.0,
  });

  const inF = Math.round((swapInSec + 0.2) * sr);
  const outF = Math.round((swapOutSec - 0.2) * sr);
  const origStemDb = +rmsDbfs(recipientSlice.bass, inF, outF).toFixed(2);
  const donorStemDb = +rmsDbfs(rendered.donorOnly, inF, outF).toFixed(2);
  const bedDb = +rmsDbfs(rendered.bedOnly, inF, outF).toFixed(2);

  const wavPath = path.join(outDir, "demo2-queen-bass-on-september.wav");
  writeWav(wavPath, rendered.limited, sr);
  const mp3Path = encodeMp3IfAvailable(wavPath);

  assert.equal(rendered.clippedSamples, 0, "Zero clipped samples after 4x true-peak limiter");
  assert.ok(chromaPreservation >= 0.90, `Bass pitch/chroma must be preserved under +14.6% WSOLA (got ${chromaPreservation})`);

  const summary = {
    stretchMs,
    beatsMapped: beatMap.length - 2,
    chromaPreservation,
    origStemDbfs: origStemDb,
    donorStemDbfs: donorStemDb,
    donorVsOrigDb: +(donorStemDb - origStemDb).toFixed(2),
    bedDbfs: bedDb,
    maxSamplePeakDbfs: rendered.maxSamplePeakDbfs,
    clippedSamples: rendered.clippedSamples,
    swapInMaxSampleDelta: rendered.swapInMaxSampleDelta,
    swapOutMaxSampleDelta: rendered.swapOutMaxSampleDelta,
    file: path.relative(workspaceRoot, mp3Path ?? wavPath),
  };
  (scorecard.demos as Record<string, unknown>).bassSwap = summary;
  console.log("PASS Demo 2:", JSON.stringify(summary));
}

// === DEMO 3: VOCAL SWAP (Queen 110 BPM vocals -> September 126 BPM bed) ===
console.log("\n=== Demo 3: Real Vocal Swap (Queen 110 BPM -> September 126 BPM) ===");
{
  const donorStart = findMostActiveStart(queen.vocals, 32, 30);
  const rawDonor = sliceStereo(queen.vocals, donorStart, 32);
  const rawDrumsSameWindow = sliceStereo(queen.drums, donorStart, 32);
  const donorBeats = trackDrumBeatFrames(rawDrumsSameWindow, sr, DONOR_BPM);
  const beatMap = buildBeatTimeMap(donorBeats, recipientBeats, rawDonor.length / 2, recipientFrames);
  const ratioForLength = recipientFrames / (rawDonor.length / 2);

  const t0 = performance.now();
  const stretchedVocals = timeStretch(rawDonor, ratioForLength, sr, beatMap, "fast");
  const stretchMs = +(performance.now() - t0).toFixed(1);

  // Measure vocal pitch/chroma preservation of the exact same musical span under +14.6% beat-mapped WSOLA!
  const chromaBefore = computeChroma12(rawDonor, sr, 12);
  const chromaAfter = computeChroma12(stretchedVocals, sr, 12 * ratioForLength);
  const chromaPreservation = cosineSim(chromaBefore, chromaAfter);

  const rendered = renderLiveSwap({
    sampleRate: sr,
    recipientStems: recipientSlice,
    swapRole: "vocals",
    donorStretched: stretchedVocals,
    donorShiftFrames: 0,
    swapInSec,
    swapOutSec,
    donorGain: 1.0,
  });

  const inF = Math.round((swapInSec + 0.2) * sr);
  const outF = Math.round((swapOutSec - 0.2) * sr);
  const origStemDb = +rmsDbfs(recipientSlice.vocals, inF, outF).toFixed(2);
  const donorStemDb = +rmsDbfs(rendered.donorOnly, inF, outF).toFixed(2);
  const bedDb = +rmsDbfs(rendered.bedOnly, inF, outF).toFixed(2);

  const wavPath = path.join(outDir, "demo3-queen-vocals-on-september.wav");
  writeWav(wavPath, rendered.limited, sr);
  const mp3Path = encodeMp3IfAvailable(wavPath);

  assert.equal(rendered.clippedSamples, 0, "Zero clipped samples after 4x true-peak limiter");
  assert.ok(chromaPreservation >= 0.90, `Vocal pitch/chroma must be preserved under +14.6% WSOLA (got ${chromaPreservation})`);

  const summary = {
    stretchMs,
    beatsMapped: beatMap.length - 2,
    chromaPreservation,
    origStemDbfs: origStemDb,
    donorStemDbfs: donorStemDb,
    donorVsOrigDb: +(donorStemDb - origStemDb).toFixed(2),
    bedDbfs: bedDb,
    vocalVsBedDb: +(donorStemDb - bedDb).toFixed(2),
    maxSamplePeakDbfs: rendered.maxSamplePeakDbfs,
    clippedSamples: rendered.clippedSamples,
    swapInMaxSampleDelta: rendered.swapInMaxSampleDelta,
    swapOutMaxSampleDelta: rendered.swapOutMaxSampleDelta,
    file: path.relative(workspaceRoot, mp3Path ?? wavPath),
  };
  (scorecard.demos as Record<string, unknown>).vocalSwap = summary;
  console.log("PASS Demo 3:", JSON.stringify(summary));
}

const scorecardPath = path.join(outDir, "quality-swap-scorecard.json");
writeFileSync(scorecardPath, JSON.stringify(scorecard, null, 2));
console.log("\nALL 3 REAL-MUSIC QUALITY SWAP DEMOS PASSED! Scorecard:", scorecardPath);
