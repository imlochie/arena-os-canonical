/**
 * Waveyard DSP & memory stress benchmark.
 * Run:
 *   pnpm --filter @workspace/scripts exec node --expose-gc --import tsx \
 *     /home/runner/workspace/scripts/waveyard-dsp-stress.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { OutputPeakLimiter } from "../lib/arena/src/lib/waveyard/output-peak-limiter";
import { timeStretch, pitchShift } from "../lib/arena/src/lib/waveyard/elastic";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const gc = (globalThis as { gc?: () => void }).gc;

function percentile(values: number[], p: number): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
}

function readMemory() {
  gc?.();
  const m = process.memoryUsage();
  return {
    rssMiB: +(m.rss / 1048576).toFixed(2),
    heapUsedMiB: +(m.heapUsed / 1048576).toFixed(2),
    externalMiB: +(m.external / 1048576).toFixed(2),
    arrayBuffersMiB: +(m.arrayBuffers / 1048576).toFixed(2),
  };
}

function decodePcm16Wav(filePath: string): { sampleRate: number; channels: number; interleaved: Float32Array; durationSeconds: number } {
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
  return { sampleRate, channels, interleaved, durationSeconds: frames / sampleRate };
}

function benchmarkLimiter(sampleRate: number, seconds = 10) {
  const blockSize = 128;
  const totalBlocks = Math.ceil((sampleRate * seconds) / blockSize);
  const budgetMs = (blockSize / sampleRate) * 1000;
  const limiter = new OutputPeakLimiter(sampleRate, 0.98);
  const inL = new Float32Array(blockSize);
  const inR = new Float32Array(blockSize);
  const outL = new Float32Array(blockSize);
  const outR = new Float32Array(blockSize);
  const input = [inL, inR];
  const output = [outL, outR];

  // Fill with hot high-frequency stereo signal that exercises limiting + 4x reconstruction.
  for (let i = 0; i < blockSize; i += 1) {
    inL[i] = 1.45 * Math.sin((2 * Math.PI * 11025 * i) / sampleRate);
    inR[i] = 1.35 * Math.cos((2 * Math.PI * 13500 * i) / sampleRate);
  }

  // Warmup JIT
  for (let b = 0; b < 200; b += 1) limiter.process(input, output);

  const memBefore = readMemory();
  const blockTimes: number[] = new Array(totalBlocks);
  const cpuStart = process.cpuUsage();
  const t0 = performance.now();
  for (let b = 0; b < totalBlocks; b += 1) {
    const bt0 = performance.now();
    limiter.process(input, output);
    blockTimes[b] = performance.now() - bt0;
  }
  const totalWallMs = performance.now() - t0;
  const cpu = process.cpuUsage(cpuStart);
  const memAfter = readMemory();

  const cpuMs = (cpu.user + cpu.system) / 1000;
  const realtimeAudioMs = (totalBlocks * blockSize * 1000) / sampleRate;
  return {
    sampleRate,
    blockSize,
    totalBlocks,
    quantumBudgetMs: +budgetMs.toFixed(3),
    wallTotalMs: +totalWallMs.toFixed(2),
    cpuTotalMs: +cpuMs.toFixed(2),
    realtimeCpuPercent: +((cpuMs / realtimeAudioMs) * 100).toFixed(2),
    p50BlockMs: +percentile(blockTimes, 0.5).toFixed(4),
    p95BlockMs: +percentile(blockTimes, 0.95).toFixed(4),
    p99BlockMs: +percentile(blockTimes, 0.99).toFixed(4),
    maxBlockMs: +Math.max(...blockTimes).toFixed(4),
    blocksOverBudget: blockTimes.filter((t) => t > budgetMs).length,
    heapDeltaMiB: +(memAfter.heapUsedMiB - memBefore.heapUsedMiB).toFixed(3),
  };
}

function benchmarkElasticOnStem(
  label: string,
  sampleRate: number,
  interleaved: Float32Array,
  ratio: number,
  semitones?: number,
) {
  const memBefore = readMemory();
  const cpuStart = process.cpuUsage();
  const t0 = performance.now();
  let out = semitones !== undefined
    ? pitchShift(interleaved, semitones, sampleRate)
    : timeStretch(interleaved, ratio, sampleRate);
  const wallMs = performance.now() - t0;
  const cpu = process.cpuUsage(cpuStart);
  const memPeak = {
    rssMiB: +(process.memoryUsage().rss / 1048576).toFixed(2),
    heapUsedMiB: +(process.memoryUsage().heapUsed / 1048576).toFixed(2),
    arrayBuffersMiB: +(process.memoryUsage().arrayBuffers / 1048576).toFixed(2),
  };
  const outFrames = out.length / 2;
  // Release reference and measure post-GC retention
  out = null as unknown as typeof out;
  const memAfterGc = readMemory();
  const durationSeconds = (interleaved.length / 2) / sampleRate;
  return {
    label,
    durationSeconds: +durationSeconds.toFixed(2),
    sampleRate,
    ratio: semitones !== undefined ? null : ratio,
    semitones: semitones ?? null,
    outFrames,
    wallMs: +wallMs.toFixed(1),
    cpuMs: +((cpu.user + cpu.system) / 1000).toFixed(1),
    realtimeFactor: +(durationSeconds / (wallMs / 1000)).toFixed(2),
    memBefore,
    memPeak,
    memAfterGc,
  };
}

const report: Record<string, unknown> = {
  timestamp: new Date().toISOString(),
  environment: {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    cpu: os.cpus()[0]?.model,
    logicalCpus: os.cpus().length,
  },
  limiter: [],
  elastic: [],
};

console.log("=== 1. 4× True-Peak OutputPeakLimiter Real-Time Block Stress ===");
const limiter44 = benchmarkLimiter(44_100, 10);
const limiter48 = benchmarkLimiter(48_000, 10);
report.limiter = [limiter44, limiter48];
console.log("44.1 kHz:", JSON.stringify(limiter44));
console.log("48.0 kHz:", JSON.stringify(limiter48));

console.log("\n=== 2. Elastic WSOLA Time-Stretch & Pitch-Shift Real-Stem Stress ===");
const realDrumsPath = path.join(workspaceRoot, "generated-artifacts/waveyard-real-world-acceptance/earth-wind-fire-stems/drums-estimate.wav");
if (existsSync(realDrumsPath)) {
  const full = decodePcm16Wav(realDrumsPath);
  const totalFrames = full.interleaved.length / 2;
  const clip15 = Math.min(totalFrames, full.sampleRate * 15) * 2;
  const clip60 = Math.min(totalFrames, full.sampleRate * 60) * 2;
  const clip30 = Math.min(totalFrames, full.sampleRate * 30) * 2;
  const cases = [
    benchmarkElasticOnStem("real-drums-15s-stretch-1.08", full.sampleRate, full.interleaved.subarray(0, clip15), 1.08),
    benchmarkElasticOnStem("real-drums-60s-stretch-1.08", full.sampleRate, full.interleaved.subarray(0, clip60), 1.08),
    benchmarkElasticOnStem("real-drums-full-stretch-1.08", full.sampleRate, full.interleaved, 1.08),
    benchmarkElasticOnStem("real-drums-full-stretch-0.92", full.sampleRate, full.interleaved, 0.92),
    benchmarkElasticOnStem("real-drums-30s-pitch-+2st", full.sampleRate, full.interleaved.subarray(0, clip30), 1, 2),
    benchmarkElasticOnStem("real-drums-full-pitch-+2st", full.sampleRate, full.interleaved, 1, 2),
  ];
  report.elastic = cases;
  for (const c of cases) {
    console.log(`${c.label}: ${c.durationSeconds}s audio -> ${c.wallMs}ms (${c.realtimeFactor}× realtime) | peak RSS ${c.memPeak.rssMiB} MiB, post-GC RSS ${c.memAfterGc.rssMiB} MiB, AB delta ${(c.memAfterGc.arrayBuffersMiB - c.memBefore.arrayBuffersMiB).toFixed(2)} MiB`);
  }
} else {
  console.log("Real drums WAV not found at", realDrumsPath);
}

const outDir = path.join(workspaceRoot, "generated-artifacts/waveyard-stress");
mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, "dsp-stress-report.json");
writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log("\nWrote report to", outPath);
