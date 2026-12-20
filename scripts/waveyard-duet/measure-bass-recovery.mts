import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeWav16 } from "../../lib/arena/src/lib/waveyard/mixer/synth";
import { recoverWeakMdxBass } from "../../lib/arena/src/lib/waveyard/separation/bass-recovery";
import { siSdrDb } from "../../lib/arena/src/lib/waveyard/separation/quality";

const [estimateDirectory, referencePath, referenceStart = "0"] = process.argv.slice(2);
if (!estimateDirectory || !referencePath || !Number.isFinite(Number(referenceStart)) || Number(referenceStart) < 0) {
  throw new Error("Usage: measure-bass-recovery.mts <estimate-directory> <aligned-reference-bass.wav> [reference-start-seconds]");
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
const reference = pcm(referencePath).slice(offset, offset + residual.length);
if (reference.length !== residual.length) throw new Error("The reference does not cover the whole excerpt.");

const source = residual.map((sample, i) => originals.reduce((sum, stem) => sum + stem[i]!, sample));
const stems = originals.map((audio, i) => ({
  stemType: roles[i]!,
  sampleCount: audio.length / 2,
  channels: [audio.filter((_, s) => s % 2 === 0), audio.filter((_, s) => s % 2 === 1)],
}));
const recoveredWindows = recoverWeakMdxBass(source, stems);
const bass = originals[0]!;
const candidate = bass.map((_, i) => stems[0]!.channels[i % 2]![i >> 1]!);
const rmsDbfs = (values: Float32Array) => 10 * Math.log10(values.reduce((sum, sample) => sum + sample ** 2, 0) / values.length);
console.log(JSON.stringify({
  evaluatedSeconds: residual.length / 88_200,
  recoveredWindows,
  referenceRmsDbfs: rmsDbfs(reference),
  baselineRmsDbfs: rmsDbfs(bass),
  candidateRmsDbfs: rmsDbfs(candidate),
  baselineSiSdrDb: siSdrDb(reference, bass),
  candidateSiSdrDb: siSdrDb(reference, candidate),
}, null, 2));
