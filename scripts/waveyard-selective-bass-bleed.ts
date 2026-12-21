#!/usr/bin/env node
/** Offline-only A/B experiment. The reducer sees only separated Bass and Drums.
 * Corpus references are loaded after cleanup, exclusively for scoring. */
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { loadVerifiedBank, loadVerifiedCorpus, readPcm, SAMPLE_RATE, type CorpusManifest } from "./waveyard-separation-benchmark.ts";

const WINDOW_SECONDS = 0.5;
const MIN_COHERENCE = 0.985;
const AMBIGUOUS_COHERENCE = 0.72;
const KICK_RMS_FLOOR = 10 ** (-45 / 20);

export type Abstention = { startSeconds: number; endSeconds: number; reason: "ambiguous-coherence" | "isolated-or-short"; coherence: number };
export type KickPatternDiagnostic = {
  repeatedEventCount: number;
  medianPeriodSeconds: number | null;
  eventTimesSeconds: number[];
  status: "candidate-pattern-only" | "insufficient-evidence";
  action: "abstain";
  indistinguishableFromSamePitchBass: true;
  requiredNonReferenceEvidence: string[];
};
export type BleedReductionResult = {
  samples: Float32Array;
  acceptedWindows: Array<{ startSeconds: number; endSeconds: number; coherence: number; gain: number }>;
  abstainedWindows: Abstention[];
};
type Projection = { coherence: number; gain: number; kickRms: number; bassRms: number };

function projection(bass: Float32Array, drums: Float32Array, start: number, end: number): Projection {
  let dot = 0, bassPower = 0, drumPower = 0;
  for (let frame = start; frame < end; frame += 1) {
    const bl = bass[frame * 2]!, br = bass[frame * 2 + 1]!, dl = drums[frame * 2]!, dr = drums[frame * 2 + 1]!;
    dot += bl * dl + br * dr; bassPower += bl * bl + br * br; drumPower += dl * dl + dr * dr;
  }
  return {
    coherence: bassPower > 1e-15 && drumPower > 1e-15 ? dot * dot / (bassPower * drumPower) : 0,
    gain: drumPower > 1e-15 ? dot / drumPower : 0,
    kickRms: Math.sqrt(drumPower / Math.max(1, (end - start) * 2)),
    bassRms: Math.sqrt(bassPower / Math.max(1, (end - start) * 2)),
  };
}

/** Conservative exact-waveform projection; all decisions use bank Bass+Drums only. */
export function reduceCoherentKickBleed(bass: Float32Array, drums: Float32Array, sampleRate = SAMPLE_RATE): BleedReductionResult {
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || bass.length === 0 || bass.length !== drums.length || bass.length % 2) {
    throw new Error("Bass cleanup needs equal-length interleaved stereo Bass and Drums from one aligned bank");
  }
  const windowFrames = Math.round(sampleRate * WINDOW_SECONDS), totalFrames = bass.length / 2;
  const windowCount = Math.floor(totalFrames / windowFrames), measures: Projection[] = [], candidates = new Array<boolean>(windowCount).fill(false);
  const abstainedWindows: Abstention[] = [];
  for (let w = 0; w < windowCount; w++) {
    const start = w * windowFrames, measure = projection(bass, drums, start, start + windowFrames);
    measures.push(measure);
    if (measure.kickRms < KICK_RMS_FLOOR || measure.bassRms < 1e-5) continue;
    if (measure.coherence >= MIN_COHERENCE && measure.gain > 0 && measure.gain <= 2) candidates[w] = true;
    else if (measure.kickRms >= KICK_RMS_FLOOR && measure.bassRms >= 1e-5) abstainedWindows.push({ startSeconds: start / sampleRate, endSeconds: (start + windowFrames) / sampleRate, reason: "ambiguous-coherence", coherence: +measure.coherence.toFixed(5) });
  }
  const accepted = new Set<number>();
  for (let w = 0; w < windowCount; w++) if (candidates[w]) {
    if (candidates[w - 1] || candidates[w + 1]) accepted.add(w);
    else abstainedWindows.push({ startSeconds: w * WINDOW_SECONDS, endSeconds: (w + 1) * WINDOW_SECONDS, reason: "isolated-or-short", coherence: +measures[w]!.coherence.toFixed(5) });
  }
  const output = Float32Array.from(bass), acceptedWindows: BleedReductionResult["acceptedWindows"] = [], edgeFrames = Math.max(1, Math.round(sampleRate * 0.01));
  for (const w of accepted) {
    const start = w * windowFrames, end = start + windowFrames, gain = measures[w]!.gain;
    for (let frame = start; frame < end; frame++) {
      const fade = Math.min(1, (frame - start) / edgeFrames, (end - frame - 1) / edgeFrames);
      for (let channel = 0; channel < 2; channel++) { const i = frame * 2 + channel; output[i] -= gain * drums[i]! * fade; }
    }
    acceptedWindows.push({ startSeconds: start / sampleRate, endSeconds: end / sampleRate, coherence: +measures[w]!.coherence.toFixed(5), gain: +gain.toFixed(5) });
  }
  return { samples: output, acceptedWindows, abstainedWindows };
}

function rmsDbfs(samples: Float32Array, start: number, end: number, rate: number) {
  const a = Math.max(0, Math.round(start * rate) * 2), b = Math.min(samples.length, Math.round(end * rate) * 2);
  let power = 0; for (let i = a; i < b; i++) power += samples[i]! ** 2;
  return +(10 * Math.log10(Math.max(1e-24, power / Math.max(1, b - a)))).toFixed(2);
}
function score(reference: Float32Array, before: Float32Array, after: Float32Array, duration: number, rate: number) {
  const windows = [];
  for (let start = 0; start < duration; start++) {
    const end = Math.min(duration, start + 1), truth = rmsDbfs(reference, start, end, rate);
    windows.push({ interval: [start, end], referenceBassDbfs: truth, beforeBassDbfs: rmsDbfs(before, start, end, rate), afterBassDbfs: rmsDbfs(after, start, end, rate) });
  }
  return windows;
}
export function diagnoseRepeatingKickLikeEvents(bass: Float32Array, sampleRate = SAMPLE_RATE): KickPatternDiagnostic {
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || bass.length === 0 || bass.length % 2) throw new Error("Diagnostic needs interleaved stereo Bass audio");
  // Short-time RMS envelope; detect abrupt rises relative to the preceding 40 ms.
  // This is a diagnostic only: neither a Bass edit nor event deletion is allowed.
  const hop = Math.max(1, Math.round(sampleRate * 0.01)), frames = bass.length / 2, envelope: number[] = [];
  for (let start = 0; start < frames; start += hop) {
    let power = 0, count = 0;
    for (let f = start; f < Math.min(frames, start + hop); f++) { power += bass[f * 2]! ** 2 + bass[f * 2 + 1]! ** 2; count += 2; }
    envelope.push(Math.sqrt(power / Math.max(1, count)));
  }
  const refractory = Math.max(1, Math.round(0.09 * sampleRate / hop)), candidates: number[] = [];
  for (let i = 4; i < envelope.length; i++) {
    const prior = envelope.slice(i - 4, i).reduce((a, b) => a + b, 0) / 4;
    const current = envelope[i]!;
    if (current > 1.8 * Math.max(prior, 1e-5) && current > 1e-4 && (!candidates.length || i - candidates[candidates.length - 1]! >= refractory)) candidates.push(i);
  }
  const times = candidates.map(index => +(index * hop / sampleRate).toFixed(3));
  const periods = times.slice(1).map((time, i) => time - times[i]!);
  const plausible = periods.filter(period => period >= 0.25 && period <= 1.2);
  const median = plausible.length ? [...plausible].sort((a, b) => a - b)[Math.floor(plausible.length / 2)]! : null;
  const repeated = plausible.length >= 2 && plausible.filter(period => Math.abs(period - median!) <= 0.04).length >= 2;
  return {
    repeatedEventCount: repeated ? times.length : 0,
    medianPeriodSeconds: repeated ? +median!.toFixed(3) : null,
    eventTimesSeconds: repeated ? times : [],
    status: repeated ? "candidate-pattern-only" : "insufficient-evidence",
    action: "abstain",
    indistinguishableFromSamePitchBass: true,
    requiredNonReferenceEvidence: ["independent kick/onset detector or separated stem with demonstrable kick content", "arrangement or MIDI note-on evidence confirming no Bass note at candidate events"],
  };
}

async function runBankAB(corpusRoot: string, bankRoot: string, outputRoot: string, bankType: "Standard" | "Deep") {
  const corpus: CorpusManifest = await loadVerifiedCorpus(corpusRoot), bank = await loadVerifiedBank(bankRoot, corpus, bankType);
  const expectedEngine = bankType === "Standard" ? "mdx-stems_4" : "demucs-deep_6s";
  if (bank.engine !== expectedEngine) throw new Error(`${bankType} bank engine mismatch: expected ${expectedEngine}, got ${bank.engine}`);
  const expectedStems = bankType === "Standard" ? ["vocals", "drums", "bass", "other"] : ["vocals", "drums", "bass", "other"];
  for (const passage of bank.passages) {
    const actual = [...passage.stems].sort();
    const required = [...expectedStems].sort();
    if (bankType === "Deep" && actual.includes("guitar") && actual.includes("piano")) required.push("guitar", "piano");
    required.sort();
    if (JSON.stringify(actual) !== JSON.stringify(required)) throw new Error(`${bankType} bank passage ${passage.id} has the wrong stem set: ${actual.join(", ")}`);
  }
  await mkdir(dirname(outputRoot), { recursive: true });
  try { await stat(outputRoot); throw new Error(`Refusing to reuse existing output directory: ${outputRoot}`); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  await mkdir(outputRoot);
  const passages = [];
  for (const passage of corpus.passages) {
    const bass = await readPcm(join(bankRoot, passage.id, "bass.wav")), drums = await readPcm(join(bankRoot, passage.id, "drums.wav"));
    if (bass.sampleRate !== drums.sampleRate || bass.samples.length !== drums.samples.length) throw new Error(`${passage.id}: bank Bass and Drums are not aligned`);
    const result = reduceCoherentKickBleed(bass.samples, drums.samples, bass.sampleRate);
    const folder = join(outputRoot, passage.id); await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "bass-before.wav"), encodeWav16(bass.samples, bass.sampleRate));
    await writeFile(join(folder, "bass-after.wav"), encodeWav16(result.samples, bass.sampleRate));
    // Truth enters only after the bank-only cleanup decision has completed.
    const truth = await readPcm(join(corpusRoot, passage.id, "reference", "bass.wav"));
    passages.push({ id: passage.id, windows: score(truth.samples, bass.samples, result.samples, passage.durationSeconds, bass.sampleRate), acceptedWindows: result.acceptedWindows, abstainedWindows: result.abstainedWindows, repeatingKickLikeBassDiagnostic: diagnoseRepeatingKickLikeEvents(bass.samples, bass.sampleRate) });
  }
  const report = { schemaVersion: 1, status: "offline-selective-experiment", inputBoundary: "cleaner received only aligned Bass and Drums WAVs from the separated bank; exact truth used only after cleanup for scoring", provenance: { engine: bank.engine, modelIdentity: bank.modelIdentity, corpusId: corpus.corpusId }, algorithm: { name: "coherent-kick-projection-v1", windowSeconds: WINDOW_SECONDS, minimumCoherence: MIN_COHERENCE, minimumAdjacentWindows: 2 }, passages };
  await writeFile(join(outputRoot, "report.json"), `${JSON.stringify(report, null, 2)}\n`); return report;
}

function tone(frames: number, frequency: number, amplitude: number, envelope: (frame: number) => number) {
  const out = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame++) { const v = amplitude * Math.sin(2 * Math.PI * frequency * frame / SAMPLE_RATE) * envelope(frame); out[frame * 2] = v; out[frame * 2 + 1] = v; }
  return out;
}
export function generatedSelectivityControls() {
  const frames = 3 * SAMPLE_RATE, beat = SAMPLE_RATE / 2;
  const drums = tone(frames, 55, 0.25, (f) => f % beat < SAMPLE_RATE / 12 ? 1 : 0);
  const truthOnBeat = tone(frames, 82, 0.12, (f) => ((f + SAMPLE_RATE / 30) % beat < SAMPLE_RATE / 3) ? 1 : 0);
  const sameBeatBass = Float32Array.from(truthOnBeat, (v, i) => v + drums[i]! * 0.35);
  const truthSameFrequency = tone(frames, 55, 0.1, () => 1), sameFrequencyBass = Float32Array.from(truthSameFrequency, (v, i) => v + drums[i]! * 0.4);
  const shortDrums = tone(2 * SAMPLE_RATE, 55, 0.22, (f) => f >= SAMPLE_RATE / 2 && f < SAMPLE_RATE / 2 + SAMPLE_RATE * 0.18 ? 1 : 0);
  return { sameBeat: { bass: sameBeatBass, drums, truth: truthOnBeat }, sameFrequency: { bass: sameFrequencyBass, drums, truth: truthSameFrequency }, shortAmbiguousNote: { bass: Float32Array.from(shortDrums, v => v * 0.7), drums: shortDrums } };
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv, options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) { const key = args[i]; if (!key?.startsWith("--") || !args[i + 1]) throw new Error(`Expected --option VALUE, got ${key ?? "end of arguments"}`); options[key.slice(2)] = args[i + 1]!; }
  if (command !== "clean" || !options.corpus || !options.bank || !options.type || !options.out || !["Standard", "Deep"].includes(options.type)) throw new Error("Usage: waveyard-selective-bass-bleed.ts clean --type Standard|Deep --corpus CORPUS_DIR --bank BANK_DIR --out OUTPUT_DIR");
  const out = resolve(options.out), result = await runBankAB(resolve(options.corpus), resolve(options.bank), out, options.type as "Standard" | "Deep");
  console.log(JSON.stringify({ output: out, status: result.status, corpusId: result.provenance.corpusId }, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error); process.exitCode = 1; });
