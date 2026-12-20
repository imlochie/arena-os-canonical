import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeWav16 } from "../../lib/arena/src/lib/waveyard/mixer/synth";
import { recoverWeakMdxBass, trimBassMidrangeBleed } from "../../lib/arena/src/lib/waveyard/separation/bass-recovery";
import { siSdrDb } from "../../lib/arena/src/lib/waveyard/separation/quality";

const args = process.argv.slice(2);
const cleanup = args[0] === "--cleanup";
if (cleanup) args.shift();
const compare = args[0] === "--compare";
if (compare) args.shift();
const candidatePath = compare ? args.shift() : undefined;
const [estimateDirectory, referencePath, referenceStart = "0", measureStart, measureEnd] = args;
const hasReference = referencePath !== "--bass-free" && referencePath !== "--no-reference";
const bassFreeControl = referencePath === "--bass-free";
if ((compare && (cleanup || !candidatePath)) || !estimateDirectory || !referencePath || !Number.isFinite(Number(referenceStart)) || Number(referenceStart) < 0
  || (measureStart !== undefined && (!Number.isFinite(Number(measureStart)) || Number(measureStart) < 0
    || !Number.isFinite(Number(measureEnd)) || Number(measureEnd) <= Number(measureStart)))) {
  throw new Error("Usage: measure-bass-recovery.mts [--cleanup | --compare CANDIDATE_BASS.wav] <estimate-directory> <aligned-bass.wav|--bass-free|--no-reference> [reference-start-seconds [measurement-start-seconds measurement-end-seconds]]");
}
function pcm(file: string) {
  const audio = decodeWav16(readFileSync(file));
  if (!audio || audio.channels !== 2 || audio.sampleRate !== 44_100) throw new Error("Expected stereo PCM16/44.1 kHz: " + file);
  return audio.samples;
}
const roles = ["bass", "vocals", "drums", "other"];
const originals = roles.map(role => pcm(join(estimateDirectory, role + "-estimate.wav")));
const residual = pcm(join(estimateDirectory, "mix-correction.wav"));
if (originals.some(s => s.length !== residual.length)) throw new Error("Stem and residual lengths differ.");
const offset = 2 * Math.round(Number(referenceStart) * 44_100);
const reference = hasReference ? pcm(referencePath).slice(offset, offset + residual.length) : null;
if (reference && reference.length !== residual.length) throw new Error("The reference does not cover the whole excerpt.");

const bass = originals[0]!;
let changedWindows: number | null = null;
let candidate: Float32Array;
if (candidatePath) {
  // The comparison must come from an independently split copy of the
  // exact same excerpt. A matching length alone does not prove alignment.
  candidate = pcm(candidatePath);
} else {
  const source = residual.map((sample, i) => originals.reduce((sum, stem) => sum + stem[i]!, sample));
  const stems = originals.map((audio, i) => ({
    stemType: roles[i]!,
    sampleCount: audio.length / 2,
    channels: [audio.filter((_, s) => s % 2 === 0), audio.filter((_, s) => s % 2 === 1)],
  }));
  changedWindows = (cleanup ? trimBassMidrangeBleed : recoverWeakMdxBass)(source, stems);
  candidate = bass.map((_, i) => stems[0]!.channels[i % 2]![i >> 1]!);
}
if (candidate.length !== bass.length) throw new Error("The candidate does not share the baseline timeline.");
const rmsDbfs = (values: Float32Array) => {
  const power = values.reduce((sum, sample) => sum + sample ** 2, 0) / values.length;
  return power > 0 ? 10 * Math.log10(power) : null;
};
const lo = measureStart === undefined ? 0 : 2 * Math.round(Number(measureStart) * 44_100);
const hi = measureEnd === undefined ? bass.length : 2 * Math.round(Number(measureEnd) * 44_100);
if (hi > bass.length || lo >= hi) throw new Error("Measurement window does not fit the excerpt.");
const clip = (values: Float32Array) => values.subarray(lo, hi);
const target = reference ? clip(reference) : null;
const targetPower = target?.reduce((sum, x) => sum + x * x, 0) ?? 0;
const referenceIsActive = !!target && targetPower > 1e-20;
// SI-SDR is unchanged if an estimate is scaled down. Retain the
// signed projection as well, so that a quieter or inverted bass line
// can't look equally healthy merely because the waveform still fits.
const referenceGain = (estimate: Float32Array) => referenceIsActive && target
  ? target.reduce((sum, x, i) => sum + x * estimate[lo + i]!, 0) / targetPower
  : null;
console.log(JSON.stringify({
  evaluatedSeconds: (hi - lo) / 88_200,
  ...(compare ? {} : cleanup ? { trimmedWindows: changedWindows } : { recoveredWindows: changedWindows }),
  bassFreeControl,
  referenceRmsDbfs: target ? rmsDbfs(target) : null,
  baselineRmsDbfs: rmsDbfs(clip(bass)),
  candidateRmsDbfs: rmsDbfs(clip(candidate)),
  [compare || cleanup ? "changedBassRmsDbfs" : "addedBassRmsDbfs"]: rmsDbfs(clip(candidate).map((x, i) => x - bass[lo+i]!)),
  referenceGainByStem: referenceIsActive ? Object.fromEntries([
    ...roles.map((role, i) => [role, referenceGain(originals[i]!)] as const),
    ["mix-correction", referenceGain(residual)] as const,
  ]) : null,
  baselineReferenceGain: referenceGain(bass),
  candidateReferenceGain: referenceGain(candidate),
  baselineSiSdrDb: referenceIsActive && target ? siSdrDb(target, clip(bass)) : null,
  candidateSiSdrDb: referenceIsActive && target ? siSdrDb(target, clip(candidate)) : null,
}, null, 2));
