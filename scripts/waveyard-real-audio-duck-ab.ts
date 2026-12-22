/**
 * Real-audio A/B for the mashup duck.
 *
 * The question this answers is narrow and measurable: when the bed is
 * ducked under the vocal, does it follow the VOCAL or the PLAN?
 *
 *   A (before)  duck: "plan"  — the bed gives way for the whole planned
 *                                  vocal segment, including every rest,
 *                                  breath and count-in inside it.
 *   B (after)   duck: "vocal" — the bed gives way only where something is
 *                                  actually sung.
 *
 * Both renders come from the same production renderer with the same plan,
 * the same real vocal and the same real bed. The only difference is the
 * duck's driver, so any measured difference is attributable to it.
 *
 * Measurement, per 400 ms window of the render:
 *
 *   - the vocal's own level in that window (from the vocal as the mix
 *     plays it), which decides whether the window counts as ACTIVE or
 *     SILENT;
 *   - the render's bed band (100-400 Hz) level against the SAME source bed
 *     at the SAME timestamp.
 *
 * A plan-driven duck reads the full duck depth in every window of the
 * segment, so the SILENT windows come out ducked. A vocal-driven duck reads
 * roughly 0 dB in the SILENT windows and the full depth in the ACTIVE ones.
 *
 *   tsx scripts/waveyard-real-audio-duck-ab.ts --vocals <wav> --bed <file> --out <dir>
 *
 * No synthetic audio is used: the vocal and the bed are real recordings and
 * the numbers below are measurements of the rendered PCM.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  planMashup,
  renderMashupWithBus,
  type MashupPlan,
  type MashupSourceProfile,
} from "../lib/arena/src/lib/waveyard/studio/mashup.ts";
import { analysePcm } from "../lib/arena/src/lib/waveyard/worker-local/analysis-engine.ts";
import { bandRmsDb } from "../lib/arena/src/lib/waveyard/mixer/meters.ts";
import { timeStretch } from "../lib/arena/src/lib/waveyard/elastic.ts";

const ANALYSIS_RATE = 22_050;
const RENDER_RATE = 44_100;
const WINDOW_MS = 400;
const BED_BAND = [100, 400] as const;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function decode(path: string, channels: 1 | 2, rate: number): Float32Array {
  const ffmpeg = process.env.ARENA_FFMPEG_PATH ?? "ffmpeg";
  const out = execFileSync(ffmpeg, [
    "-v", "error", "-i", path, "-ac", String(channels), "-ar", String(rate), "-f", "f32le", "-",
  ], { maxBuffer: 1 << 30 });
  return new Float32Array(out.buffer, out.byteOffset, out.byteLength / 4);
}

function writeWav(path: string, samples: Float32Array, sampleRate: number): void {
  const frames = Math.floor(samples.length / 2);
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + frames * 4, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(frames * 4, 40);
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < 2; channel += 1) {
      const value = Math.max(-1, Math.min(1, samples[frame * 2 + channel] ?? 0));
      buffer.writeInt16LE(Math.round(value * 32767), 44 + (frame * 2 + channel) * 2);
    }
  }
  writeFileSync(path, buffer);
}

function sections(durationMs: number) {
  const count = Math.max(1, Math.round(durationMs / 30_000));
  return Array.from({ length: count }, (_, index) => ({
    label: index === 0 ? "intro" : `part-${index}`,
    startMs: Math.round((durationMs / count) * index),
    endMs: Math.round((durationMs / count) * (index + 1)),
  }));
}

function median(values: number[]): number {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

function bandLevel(pcm: Float32Array, fromFrame: number, toFrame: number): number {
  const slice = pcm.subarray(fromFrame * 2, toFrame * 2);
  if (slice.length < 8) return Number.NaN;
  return bandRmsDb(slice, RENDER_RATE, BED_BAND[0], BED_BAND[1]);
}

/** The vocal as the mix plays it: the planned segment's PCM, faded, gained. */
function vocalBus(
  plan: MashupPlan,
  vocalPcm: Float32Array,
  totalFrames: number,
  vocalGain: number,
): Float32Array {
  const bus = new Float32Array(totalFrames);
  for (const segment of plan.segments) {
    const fromFrame = Math.max(0, Math.round((segment.vocalsFromMs / 1000) * RENDER_RATE) * 2);
    const toFrame = Math.min(
      vocalPcm.length,
      Math.max(fromFrame, Math.round((segment.vocalsToMs / 1000) * RENDER_RATE) * 2),
    );
    const span = vocalPcm.slice(fromFrame, toFrame);
    const startFrame = Math.round((segment.mashupStartMs / 1000) * RENDER_RATE);
    const stretch = plan.vocalsStretchRatio;
    for (let frame = startFrame; frame < totalFrames; frame += 1) {
      const atMs = (frame / RENDER_RATE) * 1000;
      if (atMs > segment.mashupEndMs) break;
      const sourceFrame = Math.round(((atMs - segment.mashupStartMs) / 1000) * RENDER_RATE * stretch);
      const index = sourceFrame * 2;
      if (index + 1 >= span.length) continue;
      const into = atMs - segment.mashupStartMs;
      const remaining = segment.mashupEndMs - atMs;
      let gain = 1;
      if (into < segment.crossfadeMs) gain = into / segment.crossfadeMs;
      else if (remaining < segment.crossfadeMs) gain = remaining / segment.crossfadeMs;
      bus[frame] = (span[index]! + span[index + 1]!) * 0.5 * gain * vocalGain;
    }
  }
  return bus;
}

function main(): void {
  const vocalPath = arg("vocals");
  const bedPath = arg("bed");
  const outDirectory = arg("out");
  if (!vocalPath || !bedPath || !outDirectory) {
    console.error("usage: --vocals <wav> --bed <file> --out <dir>");
    process.exit(1);
  }
  const out = resolve(outDirectory);
  mkdirSync(out, { recursive: true });

  const vocalMono = decode(vocalPath, 1, ANALYSIS_RATE);
  const bedMono = decode(bedPath, 1, ANALYSIS_RATE);
  const vocalStereo = decode(vocalPath, 2, RENDER_RATE);
  const bedStereo = decode(bedPath, 2, RENDER_RATE);
  const vocalDurationMs = Math.round((vocalMono.length / ANALYSIS_RATE) * 1000);
  const bedDurationMs = Math.round((bedMono.length / ANALYSIS_RATE) * 1000);
  const vocalAnalysis = analysePcm(vocalMono);
  const bedAnalysis = analysePcm(bedMono);

  const vocalProfile: MashupSourceProfile = {
    role: "vocals",
    bpm: vocalAnalysis.bpm,
    bpmConfidence: vocalAnalysis.bpmConfidence,
    bpmCandidates: vocalAnalysis.bpmCandidates,
    musicalKey: vocalAnalysis.musicalKey,
    keyConfidence: vocalAnalysis.keyConfidence,
    beatGridMs: vocalAnalysis.beatGridMs,
    beatConfidence: vocalAnalysis.beatConfidence,
    durationMs: vocalDurationMs,
    sections: sections(vocalDurationMs),
  };
  const bedProfile: MashupSourceProfile = {
    role: "instrumental",
    bpm: bedAnalysis.bpm,
    bpmConfidence: bedAnalysis.bpmConfidence,
    bpmCandidates: bedAnalysis.bpmCandidates,
    musicalKey: bedAnalysis.musicalKey,
    keyConfidence: bedAnalysis.keyConfidence,
    beatGridMs: bedAnalysis.beatGridMs,
    beatConfidence: bedAnalysis.beatConfidence,
    downbeatGridMs: bedAnalysis.downbeatGridMs,
    downbeatConfidence: bedAnalysis.downbeatConfidence,
    durationMs: bedDurationMs,
    sections: sections(bedDurationMs),
  };

  const planned = planMashup(vocalProfile, bedProfile, { strategy: "continuous" });
  if (!planned.ok) {
    console.error("the plan could not be built", planned);
    process.exit(1);
  }
  const plan = planned.plan;
  if (Math.abs(plan.vocalsStretchRatio - 1) > 1e-6) {
    console.warn(
      `warning: the plan stretches the vocal by ${plan.vocalsStretchRatio.toFixed(4)}; ` +
      "the vocal-activity reconstruction below assumes a unit ratio, so the ACTIVE/SILENT " +
      "split is approximate for this pair.",
    );
  }
  // The bed reference has to be the material the render actually plays, so
  // the same stretch the renderer applies is applied here too.
  const bedReference = plan.bedStretchRatio && Math.abs(plan.bedStretchRatio - 1) > 0.001
    ? timeStretch(bedStereo, plan.bedStretchRatio, RENDER_RATE)
    : bedStereo;

  const cases = [
    { label: "01-duck-plan", duck: "plan" as const, note: "before: the bed ducks across the whole planned vocal segment" },
    { label: "02-duck-vocal", duck: "vocal" as const, note: "after: the bed ducks only where the vocal is sounding" },
  ];
  const entries: Array<Record<string, unknown>> = [];

  for (const entry of cases) {
    const rendered = renderMashupWithBus(plan, {
      vocals: vocalStereo,
      bed: bedStereo,
      sampleRate: RENDER_RATE,
      mix: { duck: entry.duck },
    });
    const file = join(out, `${entry.label}.wav`);
    writeWav(file, rendered.pcm, RENDER_RATE);

    const totalFrames = rendered.pcm.length / 2;
    const vocalGain = rendered.mix.balance.vocalGainDb === 0
      ? 1
      : 10 ** (rendered.mix.balance.vocalGainDb / 20);
    const bus = vocalBus(plan, vocalStereo, totalFrames, vocalGain);

    const hop = Math.round((WINDOW_MS / 1000) * RENDER_RATE);
    const windows: Array<{ vocalDb: number; delta: number }> = [];
    // Only windows INSIDE the planned vocal segment are measured. Outside
    // it there is no vocal at all, so the bed is not ducked under anything
    // and those windows would dilute the result.
    const segmentStart = Math.round((plan.segments[0]?.mashupStartMs ?? 0) / 1000) * RENDER_RATE;
    const segmentEnd = Math.round((plan.segments.at(-1)?.mashupEndMs ?? 0) / 1000) * RENDER_RATE;
    for (let frame = 0; frame + hop <= totalFrames; frame += hop) {
      if (frame < segmentStart || frame + hop > segmentEnd) continue;
      let sum = 0;
      for (let i = 0; i < hop; i += 1) sum += bus[frame + i]! ** 2;
      const vocalDb = 20 * Math.log10(Math.max(Math.sqrt(sum / hop), 1e-9));
      const renderedLevel = bandLevel(rendered.pcm, frame, frame + hop);
      const sourceLevel = bandLevel(bedReference, frame, frame + hop);
      if (!Number.isFinite(renderedLevel) || !Number.isFinite(sourceLevel)) continue;
      windows.push({ vocalDb, delta: renderedLevel - sourceLevel });
    }
    const peakDb = Math.max(...windows.map((window) => window.vocalDb));
    const activeThreshold = peakDb - 18;
    const silentThreshold = peakDb - 45;
    const active = windows.filter((window) => window.vocalDb >= activeThreshold);
    const silent = windows.filter((window) => window.vocalDb <= silentThreshold);

    const record = {
      label: entry.label,
      file,
      duck: entry.duck,
      note: entry.note,
      seconds: Number((totalFrames / RENDER_RATE).toFixed(2)),
      integratedLufs: rendered.mix.postLimit.lufsIntegrated,
      truePeakDb: rendered.mix.postLimit.truePeakDb,
      samplePeakDb: rendered.mix.postLimit.samplePeakDb,
      staticGainDb: rendered.mix.staticGainDb,
      limiterApplied: rendered.mix.limiter.applied,
      vocalGainDb: rendered.mix.balance.vocalGainDb,
      bedBandHz: BED_BAND,
      windowMs: WINDOW_MS,
      vocalPeakDb: Number(peakDb.toFixed(2)),
      activeWindowDb: Number(median(active.map((window) => window.delta)).toFixed(2)),
      activeWindows: active.length,
      silentWindowDb: Number(median(silent.map((window) => window.delta)).toFixed(2)),
      silentWindows: silent.length,
      // The same figures with the mix bus's static attenuation added back,
      // so they read as the bed's own duck: 0 dB is an untouched bed and
      // -2.85 dB is the full duck depth.
      activeWindowDuckDb: Number((median(active.map((window) => window.delta)) - rendered.mix.staticGainDb).toFixed(2)),
      silentWindowDuckDb: Number((median(silent.map((window) => window.delta)) - rendered.mix.staticGainDb).toFixed(2)),
      silentWindowSpreadDb: silent.length
        ? Number((Math.max(...silent.map((window) => window.delta)) - Math.min(...silent.map((window) => window.delta))).toFixed(2))
        : 0,
    };
    entries.push(record);
    console.log(
      `${entry.label.padEnd(16)} duck=${entry.duck.padEnd(6)} ` +
      `silent windows ${String(record.silentWindows).padStart(3)} @ ${String(record.silentWindowDuckDb).padStart(6)} dB duck | ` +
      `active windows ${String(record.activeWindows).padStart(3)} @ ${String(record.activeWindowDuckDb).padStart(6)} dB duck`,
    );
  }

  const before = entries[0]!;
  const after = entries[1]!;
  writeFileSync(join(out, "manifest.json"), `${JSON.stringify({
    purpose: "Real-audio A/B of the mashup duck: plan-driven versus vocal-driven.",
    vocals: vocalPath,
    bed: bedPath,
    plan: {
      masterBpm: plan.masterBpm,
      stretchRatio: plan.vocalsStretchRatio,
      bedStretchRatio: plan.bedStretchRatio,
      pitchSemitones: plan.vocalsPitchSemitones,
      durationMs: plan.durationMs,
      segments: plan.segments.map((segment) => ({
        mashupStartMs: Math.round(segment.mashupStartMs),
        mashupEndMs: Math.round(segment.mashupEndMs),
        vocalsFromMs: Math.round(segment.vocalsFromMs),
        vocalsToMs: Math.round(segment.vocalsToMs),
      })),
    },
    measurement: "Bed band level in the render against the same source bed at the same timestamp, per 400 ms window, split by the vocal's own level in that window.",
    result: {
      silentWindowDuckDb: { before: before.silentWindowDuckDb, after: after.silentWindowDuckDb },
      activeWindowDuckDb: { before: before.activeWindowDuckDb, after: after.activeWindowDuckDb },
      note: "The silent-window figure is the bed's own duck depth where the vocal is NOT sounding. A plan-driven duck holds it at the full duck depth (-2.85 dB); a vocal-driven duck leaves the bed alone there.",
    },
    entries,
  }, null, 2)}\n`);
  console.log(`\nmanifest: ${join(out, "manifest.json")}`);
}

main();
