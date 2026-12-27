#!/usr/bin/env node
/** Report-only experiment: compare Bass-only repeated-onset candidates with
 * coincident repeatable high-band transients in the original corpus mix. */
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadVerifiedBank, loadVerifiedCorpus, readPcm, type CorpusManifest } from "./waveyard-separation-benchmark.ts";
import { diagnoseRepeatingKickLikeEvents } from "./waveyard-selective-bass-bleed.ts";

const UPPER_HZ = 300;
const HOP_SECONDS = 0.005;
const COINCIDENCE_SECONDS = 0.025;
const PERIOD_TOLERANCE_SECONDS = 0.05;

type Evidence = { repeatedUpperTransientTimesSeconds: number[]; cadenceSeconds: number | null; baselineBassCandidateTimesSeconds: number[]; candidateComparisons: Array<{ bassCandidateSeconds: number; coincidentMixTransientSeconds: number | null; verdict: "corroborated-upper-transient" | "abstain-no-repeatable-upper-transient" }>; decision: "report-only-never-delete" };

function median(values: number[]) { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : null; }

/** First-order high-pass via subtracting a ~300-Hz moving-average low band.
 * Returns only repeated transient timing; this does not classify source identity. */
export function detectRepeatableUpperBandTransients(mix: Float32Array, sampleRate: number): { timesSeconds: number[]; cadenceSeconds: number | null } {
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || mix.length === 0 || mix.length % 2) throw new Error("Mix detector requires interleaved stereo PCM");
  const frames = mix.length / 2, cutoffWindow = Math.max(2, Math.round(sampleRate / UPPER_HZ)), hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const mono = new Float32Array(frames);
  for (let f = 0; f < frames; f++) mono[f] = (mix[f * 2]! + mix[f * 2 + 1]!) * 0.5;
  const hp = new Float32Array(frames), prefix = new Float64Array(frames + 1);
  for (let f = 0; f < frames; f++) prefix[f + 1] = prefix[f]! + mono[f]!;
  for (let f = 0; f < frames; f++) {
    const a = Math.max(0, f - cutoffWindow), b = f + 1;
    hp[f] = mono[f]! - (prefix[b]! - prefix[a]!) / (b - a);
  }
  const envelope: number[] = [];
  for (let start = 0; start < frames; start += hop) {
    let power = 0, n = 0;
    for (let f = start; f < Math.min(frames, start + hop); f++) { power += hp[f]! ** 2; n++; }
    envelope.push(Math.sqrt(power / Math.max(1, n)));
  }
  const times: number[] = [], refractory = Math.max(1, Math.round(0.08 * sampleRate / hop));
  // A local rise against preceding 25 ms; threshold is relative, so quiet passages do not trigger.
  for (let i = 5; i < envelope.length; i++) {
    let prior = 0; for (let j = i - 5; j < i; j++) prior += envelope[j]! / 5;
    if (envelope[i]! > prior * 2.2 && envelope[i]! > 0.008 && (!times.length || i * hop / sampleRate - times[times.length - 1]! >= refractory * hop / sampleRate)) {
      times.push(+(i * hop / sampleRate).toFixed(3));
    }
  }
  const periods = times.slice(1).map((time, i) => time - times[i]!);
  const p = median(periods);
  const repeating = p !== null && periods.length >= 2 && periods.filter(d => Math.abs(d - p) <= PERIOD_TOLERANCE_SECONDS).length >= 2;
  return { timesSeconds: repeating ? times : [], cadenceSeconds: repeating ? +p.toFixed(3) : null };
}

export function compareBassCandidatesWithMix(bass: Float32Array, mix: Float32Array, sampleRate: number): Evidence {
  if (bass.length !== mix.length) throw new Error("Bass and original mix must be aligned and equal length");
  const bassDiagnostic = diagnoseRepeatingKickLikeEvents(bass, sampleRate), upper = detectRepeatableUpperBandTransients(mix, sampleRate);
  const candidates = bassDiagnostic.eventTimesSeconds;
  const comparisons = candidates.map(time => {
    const match = upper.timesSeconds.find(transient => Math.abs(transient - time) <= COINCIDENCE_SECONDS) ?? null;
    return { bassCandidateSeconds: time, coincidentMixTransientSeconds: match, verdict: match === null ? "abstain-no-repeatable-upper-transient" as const : "corroborated-upper-transient" as const };
  });
  return { repeatedUpperTransientTimesSeconds: upper.timesSeconds, cadenceSeconds: upper.cadenceSeconds, baselineBassCandidateTimesSeconds: candidates, candidateComparisons: comparisons, decision: "report-only-never-delete" };
}

export function makeMixEvidenceControls(sampleRate = 44_100) {
  const duration = 4, frames = duration * sampleRate;
  const make = () => ({ bass: new Float32Array(frames * 2), mix: new Float32Array(frames * 2) });
  const set = (buffer: Float32Array, frame: number, value: number) => { buffer[frame * 2] += value; buffer[frame * 2 + 1] += value; };
  const addNote = (buffer: Float32Array, start: number, freq: number, amp: number, length: number, ramp: boolean) => {
    const n = Math.round(sampleRate * length);
    for (let i = 0; i < n && start + i < frames; i++) {
      const x = Math.min(1, i / (sampleRate * (ramp ? 0.18 : 0.01)));
      const e = ramp ? 0.5 - 0.5 * Math.cos(Math.PI * x) : x;
      set(buffer, start + i, amp * e * Math.sin(2 * Math.PI * freq * i / sampleRate));
    }
  };
  const addUpperKick = (mix: Float32Array, start: number) => {
    for (let i = 0; i < Math.round(sampleRate * 0.045); i++) set(mix, start + i, 0.18 * Math.exp(-i / (sampleRate * 0.009)) * Math.sin(2 * Math.PI * 1600 * i / sampleRate));
  };
  const addLowKick = (mix: Float32Array, start: number) => addNote(mix, start, 55, 0.3, 0.16, true);
  const beats = Array.from({ length: 7 }, (_, i) => Math.round(sampleRate * (0.5 + i * 0.5)));
  const cases: Record<string, { bass: Float32Array; mix: Float32Array; explanation: string }> = {};

  const missing = make();
  for (const t of beats) { addUpperKick(missing.bass, t); addUpperKick(missing.mix, t); }
  cases.missingDrumsAudibleKick = { ...missing, explanation: "Repeated upper-band kick transient is present in mix and Bass candidate; corroborated, but never authorize deletion." };

  const genuine = make();
  for (const t of beats) { addNote(genuine.bass, t, 55, 0.25, 0.16, true); addNote(genuine.mix, t, 55, 0.25, 0.16, true); }
  cases.genuineSamePitchBassNoKick = { ...genuine, explanation: "Smooth-onset same-pitch Bass notes recur without a distinct upper transient; abstain." };

  const together = make();
  for (const t of beats) { addNote(together.bass, t, 55, 0.2, 0.16, true); addNote(together.mix, t, 55, 0.2, 0.16, true); addUpperKick(together.mix, t); }
  cases.kickAndBassTogether = { ...together, explanation: "Upper transient corroborates kick presence, while Bass may be genuine at the same onset; abstain from any source assignment or deletion." };

  const lowOnly = make();
  for (const t of beats) { addLowKick(lowOnly.bass, t); addLowKick(lowOnly.mix, t); }
  cases.lowOnlyKick = { ...lowOnly, explanation: "Low-only kick has no distinct upper transient; abstain." };

  const falsePositive = make();
  for (const t of beats) { addNote(falsePositive.bass, t, 55, 0.2, 0.16, true); addNote(falsePositive.mix, t, 55, 0.2, 0.16, true); }
  // Coincident non-kick percussive click: proves upper-band coincidence alone
  // can falsely corroborate kick presence. Use a single repeated click series.
  for (const t of beats) for (let i = 0; i < Math.round(sampleRate * 0.003); i++) set(falsePositive.mix, t + i, i === 0 ? 0.3 : 0);
  cases.coincidentNonKickTransientFalsePositive = { ...falsePositive, explanation: "A coincident repeated click triggers upper-transient corroboration despite no kick: explicit false positive; report-only evidence is not source attribution." };
  return cases;
}

async function runBank(corpusRoot: string, bankRoot: string, bankType: "Standard" | "Deep", outRoot: string) {
  const corpus: CorpusManifest = await loadVerifiedCorpus(corpusRoot), bank = await loadVerifiedBank(bankRoot, corpus, bankType);
  const requiredEngine = bankType === "Standard" ? "mdx-stems_4" : "demucs-deep_6s";
  if (bank.engine !== requiredEngine) throw new Error(`${bankType} bank engine mismatch: expected ${requiredEngine}, got ${bank.engine}`);
  await mkdir(dirname(outRoot), { recursive: true });
  try { await stat(outRoot); throw new Error(`Refusing to reuse existing output directory: ${outRoot}`); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  await mkdir(outRoot);
  const passages = [];
  for (const passage of corpus.passages) {
    const [bass, mix] = await Promise.all([readPcm(join(bankRoot, passage.id, "bass.wav")), readPcm(join(corpusRoot, passage.id, "mix.wav"))]);
    if (bass.sampleRate !== mix.sampleRate || bass.samples.length !== mix.samples.length) throw new Error(`${passage.id}: bank Bass and original mix are not aligned`);
    const evidence = compareBassCandidatesWithMix(bass.samples, mix.samples, bass.sampleRate);
    // References only score the report after detector output is final; never passed into either detector.
    const reference = await readPcm(join(corpusRoot, passage.id, "reference", "bass.wav"));
    passages.push({ id: passage.id, baseline: { bassCandidateTimesSeconds: evidence.baselineBassCandidateTimesSeconds }, mixEvidence: evidence, scoringOnly: { referenceBassRmsDbfs: referenceRmsDbfs(reference.samples, bass.sampleRate) } });
  }
  const report = { schemaVersion: 1, status: "offline-report-only", detector: { upperBandApproximation: `moving-average high-pass with ${UPPER_HZ} Hz cutoff`, coincidenceToleranceSeconds: COINCIDENCE_SECONDS, requiresRepeatableTransients: true }, inputBoundary: "detectors received bank Bass and original corpus mix only; references loaded afterward for scoring only", bank: { type: bankType, engine: bank.engine, modelIdentity: bank.modelIdentity, corpusId: corpus.corpusId }, passages };
  await writeFile(join(outRoot, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
function referenceRmsDbfs(samples: Float32Array, rate: number) {
  let power = 0; for (const sample of samples) power += sample * sample;
  return +(10 * Math.log10(Math.max(1e-24, power / Math.max(1, samples.length)))).toFixed(2);
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv, options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) { const key = args[i]; if (!key?.startsWith("--") || !args[i + 1]) throw new Error(`Expected --option VALUE, got ${key ?? "end of arguments"}`); options[key.slice(2)] = args[i + 1]!; }
  if (command !== "compare" || !options.type || !["Standard", "Deep"].includes(options.type) || !options.corpus || !options.bank || !options.out) throw new Error("Usage: waveyard-kick-mix-evidence.ts compare --type Standard|Deep --corpus CORPUS_DIR --bank BANK_DIR --out NEW_OUTPUT_DIR");
  const report = await runBank(resolve(options.corpus), resolve(options.bank), options.type as "Standard" | "Deep", resolve(options.out));
  console.log(JSON.stringify({ status: report.status, bank: report.bank, output: resolve(options.out) }, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error); process.exitCode = 1; });
