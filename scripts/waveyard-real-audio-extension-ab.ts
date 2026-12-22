/**
 * Real-audio A/B for the song extension's handling of full scale.
 *
 * `renderSongExtension` sums the original passage with the fading-in loop.
 * It used to CLAMP the result per sample, which is a hard clip: it turns
 * the peaks of the ORIGINAL recording into distortion. A lossy decode of a
 * loud master routinely overshoots full scale — measured on the CC0
 * corpus, two of the three tracks peak above 1.0 before anything is done
 * to them.
 *
 *   A (before)  per-sample clamp at full scale
 *   B (after)   one static attenuation so the true peak fits, no clamp
 *
 * Both variants are rendered from the same real recording with the same
 * extension plan. The measurement counts the samples that are pinned at
 * full scale (a clipped sample cannot be distinguished from a clean peak
 * by its value, so the clipped RUNS are what matters) and reports the
 * level cost.
 *
 *   tsx scripts/waveyard-real-audio-extension-ab.ts --bed <file> --out <dir>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  planSongExtension,
  renderSongExtension,
  type MashupSourceProfile,
} from "../lib/arena/src/lib/waveyard/studio/mashup.ts";
import { clippedRegions, truePeakDb } from "../lib/arena/src/lib/waveyard/mixer/meters.ts";

const RATE = 44_100;

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

function decode(path: string): Float32Array {
  const ffmpeg = process.env.ARENA_FFMPEG_PATH ?? "ffmpeg";
  const out = execFileSync(ffmpeg, [
    "-v", "error", "-i", path, "-ac", "2", "-ar", String(RATE), "-f", "f32le", "-",
  ], { maxBuffer: 1 << 30 });
  return new Float32Array(out.buffer, out.byteOffset, out.byteLength / 4);
}

function writeWav(path: string, samples: Float32Array): void {
  const frames = Math.floor(samples.length / 2);
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + frames * 4, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(RATE, 24);
  buffer.writeUInt32LE(RATE * 4, 28);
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

/** How many samples sit exactly at full scale — a hard clip's signature. */
function pinnedSamples(pcm: Float32Array): number {
  let pinned = 0;
  for (const value of pcm) if (Math.abs(value) >= 0.9999) pinned += 1;
  return pinned;
}

function main(): void {
  const bedPath = arg("bed");
  const outDirectory = arg("out");
  if (!bedPath || !outDirectory) {
    console.error("usage: --bed <file> --out <dir>");
    process.exit(1);
  }
  const out = resolve(outDirectory);
  mkdirSync(out, { recursive: true });

  const pcm = decode(bedPath);
  const durationMs = Math.round((pcm.length / 2 / RATE) * 1000);
  const profile: MashupSourceProfile = {
    role: "instrumental",
    bpm: 120,
    bpmConfidence: 0.8,
    musicalKey: "C minor",
    keyConfidence: 0.8,
    beatGridMs: null,
    beatConfidence: 0.8,
    durationMs,
    sections: sections(durationMs),
  };

  const plan = planSongExtension(profile, { repeats: 3 });
  if (!plan) {
    console.error("this recording has no section to loop");
    process.exit(1);
  }

  // Before: the per-sample clamp. Reconstructed here from the same plan and
  // the same source, so the comparison is against what the renderer did.
  const totalFrames = Math.max(1, Math.round((plan.durationMs / 1000) * RATE));
  const clamped = new Float32Array(totalFrames * 2);
  const sourceFrames = Math.floor(pcm.length / 2);
  const sectionFrom = Math.round((plan.section.startMs / 1000) * RATE);
  const sectionMs = plan.section.endMs - plan.section.startMs;
  const sectionFrames = Math.max(1, Math.round((sectionMs / 1000) * RATE));
  const sectionEndMs = plan.section.endMs;
  for (let frame = 0; frame < totalFrames; frame += 1) {
    const atMs = (frame / RATE) * 1000;
    if (frame < sourceFrames) {
      const originalGain = atMs <= sectionEndMs
        ? 1
        : Math.max(0, 1 - (atMs - sectionEndMs) / plan.crossfadeMs);
      clamped[frame * 2] += pcm[frame * 2]! * originalGain;
      clamped[frame * 2 + 1] += pcm[frame * 2 + 1]! * originalGain;
    }
    if (atMs >= sectionEndMs) {
      const loopIndex = Math.floor((atMs - sectionEndMs) / sectionMs);
      if (loopIndex < plan.repeats) {
        const loopStartMs = sectionEndMs + loopIndex * sectionMs;
        const loopEndMs = loopStartMs + sectionMs;
        const fadeIn = Math.min(1, (atMs - loopStartMs) / plan.crossfadeMs);
        const fadeOut = Math.min(1, (loopEndMs - atMs) / plan.crossfadeMs);
        const gain = Math.min(fadeIn, fadeOut);
        const sourceFrame = sectionFrom + (frame - Math.round((loopStartMs / 1000) * RATE));
        if (sourceFrame >= 0 && sourceFrame < sectionFrames && sourceFrame < sourceFrames) {
          clamped[frame * 2] += pcm[sourceFrame * 2]! * gain;
          clamped[frame * 2 + 1] += pcm[sourceFrame * 2 + 1]! * gain;
        }
      }
    }
    clamped[frame * 2] = Math.max(-1, Math.min(1, clamped[frame * 2]!));
    clamped[frame * 2 + 1] = Math.max(-1, Math.min(1, clamped[frame * 2 + 1]!));
  }

  const after = renderSongExtension(plan, pcm, RATE);

  const beforeFile = join(out, "01-extension-clamped.wav");
  const afterFile = join(out, "02-extension-limited.wav");
  writeWav(beforeFile, clamped);
  writeWav(afterFile, after);

  const sourcePinned = pinnedSamples(pcm);
  const beforePinned = pinnedSamples(clamped);
  const afterPinned = pinnedSamples(after);
  const beforeClipped = clippedRegions(clamped, RATE);
  const afterClipped = clippedRegions(after, RATE);
  const beforePeak = truePeakDb(clamped, RATE);
  const afterPeak = truePeakDb(after, RATE);

  const entry = {
    bed: bedPath,
    section: {
      label: plan.section.label,
      startMs: plan.section.startMs,
      endMs: plan.section.endMs,
    },
    repeats: plan.repeats,
    crossfadeMs: plan.crossfadeMs,
    durationMs: plan.durationMs,
    source: {
      peakDb: Number(truePeakDb(pcm, RATE).toFixed(2)),
      pinnedSamples: sourcePinned,
    },
    before: {
      file: beforeFile,
      pinnedSamples: beforePinned,
      clippedRegions: beforeClipped.regions,
      clippedSeconds: beforeClipped.clippedSeconds,
      truePeakDb: Number(beforePeak.toFixed(2)),
    },
    after: {
      file: afterFile,
      pinnedSamples: afterPinned,
      clippedRegions: afterClipped.regions,
      clippedSeconds: afterClipped.clippedSeconds,
      truePeakDb: Number(afterPeak.toFixed(2)),
    },
    levelCostDb: Number((afterPeak - beforePeak).toFixed(2)),
  };

  writeFileSync(join(out, "manifest.json"), `${JSON.stringify({
    purpose: "Real-audio A/B of the song extension's full-scale handling: per-sample clamp versus one static attenuation.",
    measurement: "Samples pinned at full scale (a hard clip's signature) and clipped regions, measured on the rendered PCM.",
    entries: [entry],
  }, null, 2)}\n`);

  console.log(`${bedPath.split("/").pop()}: source peak ${entry.source.peakDb} dBTP with ${sourcePinned} pinned samples`);
  console.log(`  before (clamp)  : ${beforePinned} pinned samples, ${beforeClipped.regions} clipped regions (${beforeClipped.clippedSeconds.toFixed(3)} s), true peak ${beforePeak.toFixed(2)} dBTP`);
  console.log(`  after (attenuate): ${afterPinned} pinned samples, ${afterClipped.regions} clipped regions (${afterClipped.clippedSeconds.toFixed(3)} s), true peak ${afterPeak.toFixed(2)} dBTP`);
  console.log(`  level cost: ${entry.levelCostDb} dB`);
  console.log(`  manifest: ${join(out, "manifest.json")}`);
}

main();
