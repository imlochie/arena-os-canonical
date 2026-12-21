#!/usr/bin/env node
/** Offline opt-in A/B: patch one user-selected Standard Bass interval from Deep. */
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeWav16, encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { benchmarkPassage, verifyBenchmarkInputs } from "./waveyard-separated-bank-fidelity.ts";

export type PatchAssessment = { status: "candidate" | "abstain-no-deep-bass-gain" | "abstain-collateral-lane-overlap" | "abstain-standard-bass-at-join" | "abstain-transient-or-decaying-candidate"; reason: string; standardRms: number; deepRms: number; joinBassRms: { left: number; right: number }; candidateMorphology: { activeBinFraction: number; tailToHeadRmsRatio: number }; collateralOverlaps: Array<{ lane: string; similarity: number; rms: number }> };
function rms(samples: Float32Array, start: number, end: number) {
  let power = 0, count = 0;
  for (let frame = start; frame < end; frame++) for (let ch = 0; ch < 2; ch++) { power += samples[frame * 2 + ch]! ** 2; count++; }
  return Math.sqrt(power / Math.max(1, count));
}
function similarity(a: Float32Array, b: Float32Array, start: number, end: number, sampleRate: number) {
  // Permit small relative phase/timing differences: same-pitch keys must not
  // evade the abstention gate merely because the separator changed phase.
  let best = 0;
  const maxLag = Math.round(sampleRate * 0.01), step = Math.max(1, Math.round(sampleRate * 0.002));
  for (let lag = -maxLag; lag <= maxLag; lag += step) {
    let dot = 0, pa = 0, pb = 0;
    for (let f = start; f < end; f++) {
      const g = f + lag;
      if (g < 0 || g >= a.length / 2) continue;
      for (let ch = 0; ch < 2; ch++) { const x = a[f * 2 + ch]!, y = b[g * 2 + ch]!; dot += x * y; pa += x * x; pb += y * y; }
    }
    if (pa > 1e-20 && pb > 1e-20) best = Math.max(best, Math.min(1, dot * dot / (pa * pb)));
  }
  return best;
}
/** Bank-only gate: references are intentionally not accepted by this API. */
export function assessDeepPatch(input: { standardBass: Float32Array; deepBass: Float32Array; deepCollateralLanes: Record<string, Float32Array>; sampleRate: number; startFrame: number; endFrame: number; joinMs?: number }) : PatchAssessment {
  const { standardBass, deepBass, deepCollateralLanes, startFrame, endFrame } = input;
  if (standardBass.length !== deepBass.length || standardBass.length % 2 || Object.values(deepCollateralLanes).some(x => x.length !== deepBass.length) || startFrame < 0 || endFrame > deepBass.length / 2 || endFrame <= startFrame || !Number.isFinite(input.joinMs ?? 35) || (input.joinMs ?? 35) <= 0) throw new Error("Patch candidates must be aligned, the interval inside the audio, and join duration positive");
  const standardRms = rms(standardBass, startFrame, endFrame), deepRms = rms(deepBass, startFrame, endFrame);
  const joinFrames = Math.max(1, Math.round(input.sampleRate * (input.joinMs ?? 35) / 1000));
  const leftStart = Math.max(0, startFrame - joinFrames), leftEnd = Math.min(standardBass.length / 2, startFrame + joinFrames);
  const rightStart = Math.max(0, endFrame - joinFrames), rightEnd = Math.min(standardBass.length / 2, endFrame + joinFrames);
  const joinBassRms = { left: Math.max(rms(standardBass, leftStart, startFrame), rms(standardBass, startFrame, leftEnd)), right: Math.max(rms(standardBass, rightStart, endFrame), rms(standardBass, endFrame, rightEnd)) };
  const binFrames = Math.max(1, Math.round(input.sampleRate * 0.05)), binLevels: number[] = [];
  for (let frame = startFrame; frame < endFrame; frame += binFrames) binLevels.push(rms(deepBass, frame, Math.min(endFrame, frame + binFrames)));
  const peakBin = Math.max(0, ...binLevels), activeBinFraction = binLevels.length ? binLevels.filter(level => level >= Math.max(1e-5, peakBin * 0.2)).length / binLevels.length : 0;
  const tailBins = Math.max(1, Math.ceil(binLevels.length * 0.25));
  const headRms = rms(deepBass, startFrame, Math.min(endFrame, startFrame + tailBins * binFrames));
  const tailRms = rms(deepBass, Math.max(startFrame, endFrame - tailBins * binFrames), endFrame);
  const candidateMorphology = { activeBinFraction: +activeBinFraction.toFixed(3), tailToHeadRmsRatio: +(tailRms / Math.max(1e-8, headRms)).toFixed(3) };
  const overlap = Object.entries(deepCollateralLanes).map(([lane, audio]) => ({ lane, similarity: +similarity(deepBass, audio, startFrame, endFrame, input.sampleRate).toFixed(4), rms: rms(audio, startFrame, endFrame) }))
    .filter(item => item.rms >= deepRms * 0.063 && item.similarity >= 0.8);
  const common = { standardRms, deepRms, joinBassRms, candidateMorphology, collateralOverlaps: overlap };
  if (deepRms < 1e-5 || deepRms < standardRms * 1.4125) return { ...common, status: "abstain-no-deep-bass-gain", reason: "Deep does not provide at least 3 dB more Bass energy than Standard in the requested interval." };
  if (joinBassRms.left > 0.001 || joinBassRms.right > 0.001) return { ...common, status: "abstain-standard-bass-at-join", reason: "Standard contains nearby Bass energy at a proposed join; protect neighboring Standard notes rather than crossfading over them." };
  if (overlap.length) return { ...common, status: "abstain-collateral-lane-overlap", reason: "Deep Bass waveform is strongly shared with a Deep Drums/Other/Guitar/Piano lane; it may import kick or keys." };
  if (activeBinFraction < 0.6 || candidateMorphology.tailToHeadRmsRatio < 0.25) return { ...common, status: "abstain-transient-or-decaying-candidate", reason: "Deep Bass energy is too brief or decays too strongly to distinguish a sustained Bass note from a short kick/plucked-key leak using bank audio alone." };
  return { ...common, status: "candidate", reason: "Bank-only checks show a sustained Deep Bass candidate without a matching collateral lane or nearby Standard note." };
}
export function buildCrossfadedPatch(standardBass: Float32Array, deepBass: Float32Array, sampleRate: number, startSeconds: number, endSeconds: number, joinMs = 35) {
  if (standardBass.length !== deepBass.length || standardBass.length % 2 || !Number.isInteger(sampleRate) || sampleRate < 8_000 || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds) || !Number.isFinite(joinMs) || joinMs <= 0 || startSeconds < 0 || endSeconds <= startSeconds || endSeconds > standardBass.length / (2 * sampleRate)) throw new Error("Patch interval, join duration, or aligned Bass buffers are invalid");
  const start = Math.round(startSeconds * sampleRate), end = Math.round(endSeconds * sampleRate), join = Math.max(1, Math.round(joinMs * sampleRate / 1000));
  if (end - start < join * 2) throw new Error("Patch interval must be at least twice the join duration");
  const out = Float32Array.from(standardBass);
  for (let frame = start; frame < end; frame++) {
    let weight = 1;
    if (frame < start + join) { const t = (frame - start) / join; weight = t * t * (3 - 2 * t); }
    if (frame >= end - join) { const t = (end - 1 - frame) / join; weight = Math.min(weight, t * t * (3 - 2 * t)); }
    for (let ch = 0; ch < 2; ch++) { const i = frame * 2 + ch; out[i] = standardBass[i]! * (1 - weight) + deepBass[i]! * weight; }
  }
  return { samples: out, startFrame: start, endFrame: end, joinFrames: join };
}
function decode(path: string) {
  return readFile(path).then(bytes => {
    const wav = decodeWav16(new Uint8Array(bytes));
    if (!wav || wav.channels !== 2) throw new Error(`Expected stereo PCM WAV: ${path}`);
    return { samples: wav.samples, sampleRate: wav.sampleRate };
  });
}
function db(powerRms: number) { return +(20 * Math.log10(Math.max(1e-12, powerRms))).toFixed(2); }
export function scorePatch(referenceBass: Float32Array, originalDrums: Float32Array, standard: Float32Array, candidate: Float32Array, rate: number, start: number, end: number, joinFrames: number) {
  const result = benchmarkPassage({ passageId: "patch-evaluation", sampleRate: rate, mix: new Float32Array(referenceBass.length), referenceBass, referenceDrums: originalDrums, standardBass: standard, deepBass: candidate });
  const rows = result.windows;
  const targetRows = rows.filter(row => row.startSeconds >= start && row.endSeconds <= end);
  const neighborRows = rows.filter(row => (row.startSeconds < start + 0.2 && row.endSeconds > start - 0.2) || (row.startSeconds < end + 0.2 && row.endSeconds > end - 0.2));
  const recoveries = targetRows.filter(row => row.classification === "active-bass" && row.standardMissedNote && !row.deepMissedNote);
  const rests = targetRows.filter(row => row.classification === "kick-during-bass-rest");
  return {
    patchIntervalSeconds: [start, end], joinDurationMs: +(joinFrames / rate * 1000).toFixed(2),
    noteRecovery: { standardMissedActiveWindows: targetRows.filter(row => row.standardMissedNote).length, candidateRecoveredWindows: recoveries.length, recoveredIntervals: recoveries.map(row => [row.startSeconds, row.endSeconds]) },
    restBleed: { referenceBassRestWithActiveDrumsWindows: rests.length, standardMeanBassDbfs: rests.length ? +(rests.reduce((s, r) => s + r.standard.rmsDbfs, 0) / rests.length).toFixed(2) : null, candidateMeanBassDbfs: rests.length ? +(rests.reduce((s, r) => s + r.deep.rmsDbfs, 0) / rests.length).toFixed(2) : null, intervals: rests.map(r => ({ startSeconds: r.startSeconds, endSeconds: r.endSeconds, standardBassDbfs: r.standard.rmsDbfs, candidateBassDbfs: r.deep.rmsDbfs })) },
    neighboringGoodNotes: { windowCount: neighborRows.filter(row => row.classification === "active-bass").length, standardMissedWindows: neighborRows.filter(row => row.standardMissedNote).length, candidateMissedWindows: neighborRows.filter(row => row.deepMissedNote).length, windows: neighborRows.map(row => ({ startSeconds: row.startSeconds, endSeconds: row.endSeconds, standardRmsDbfs: row.standard.rmsDbfs, candidateRmsDbfs: row.deep.rmsDbfs, standardFidelitySnrDb: row.standard.fidelitySnrDb, candidateFidelitySnrDb: row.deep.fidelitySnrDb })) },
  };
}

export async function runPatchAB(options: { corpus: string; standard: string; deep: string; passage: string; startSeconds: number; endSeconds: number; joinMs?: number; out: string }) {
  // Manifest/hash/alignment validation only. Do not run reference scoring until
  // after the bank-only candidate decision and crossfade have been finalized.
  const { corpus } = await verifyBenchmarkInputs(options.corpus, options.standard, options.deep);
  const passage = corpus.passages.find(item => item.id === options.passage);
  if (!passage) throw new Error(`Unknown passage in verified corpus: ${options.passage}`);
  const [standardBass, deepBass, deepDrums, deepVocals, deepOther] = await Promise.all([
    decode(join(options.standard, options.passage, "bass.wav")), decode(join(options.deep, options.passage, "bass.wav")),
    decode(join(options.deep, options.passage, "drums.wav")), decode(join(options.deep, options.passage, "vocals.wav")), decode(join(options.deep, options.passage, "other.wav")),
  ]);
  if ([deepBass, deepDrums, deepVocals, deepOther, originalBass, originalDrums].some(audio => audio.sampleRate !== standardBass.sampleRate || audio.samples.length !== standardBass.samples.length)) throw new Error("Patch source lanes do not match the verified bank alignment");
  const deepManifest = JSON.parse(await readFile(join(options.deep, "manifest.json"), "utf8"));
  const deepStems: string[] = deepManifest.passages.find((item: { id: string }) => item.id === options.passage)?.stems ?? [];
  const extra = await Promise.all(deepStems.filter(stem => stem === "guitar" || stem === "piano").map(async stem => [stem, (await decode(join(options.deep, options.passage, `${stem}.wav`))).samples] as const));
  const startFrame = Math.round(options.startSeconds * standardBass.sampleRate), endFrame = Math.round(options.endSeconds * standardBass.sampleRate);
  const joinMs = options.joinMs ?? 35;
  const assessment = assessDeepPatch({ standardBass: standardBass.samples, deepBass: deepBass.samples, deepCollateralLanes: { drums: deepDrums.samples, vocals: deepVocals.samples, other: deepOther.samples, ...Object.fromEntries(extra) }, sampleRate: standardBass.sampleRate, startFrame, endFrame, joinMs });
  const patched = buildCrossfadedPatch(standardBass.samples, assessment.status === "candidate" ? deepBass.samples : standardBass.samples, standardBass.sampleRate, options.startSeconds, options.endSeconds, joinMs);
  await mkdir(dirname(options.out), { recursive: true });
  for (const path of [options.out, `${options.out}.report.json`]) {
    try { await stat(path); throw new Error(`Refusing to overwrite existing patch output: ${path}`); }
    catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  }
  await writeFile(options.out, encodeWav16(patched.samples, standardBass.sampleRate));
  // References are opened only after the bank-only selection and candidate WAV write.
  const [originalBass, originalDrums] = await Promise.all([
    decode(join(options.corpus, options.passage, "reference", "bass.wav")),
    decode(join(options.corpus, options.passage, "reference", "drums.wav")),
  ]);
  const scoring = scorePatch(originalBass.samples, originalDrums.samples, standardBass.samples, patched.samples, standardBass.sampleRate, options.startSeconds, options.endSeconds, patched.joinFrames);
  const report = { schemaVersion: 1, status: assessment.status, selectionBoundary: "user supplied interval plus bank-only Standard/Deep Bass and Deep collateral-lane checks; reference stems were not available to selection", gatePolicy: { minimumDeepBassLiftDb: 3, joinProtectionDbfs: -60, collateralSimilaritySquaredThreshold: 0.8, morphologyBinMs: 50, minimumActiveBinFraction: 0.6, minimumTailToHeadRmsRatio: 0.25 }, passageId: options.passage, assessment: { ...assessment, standardRmsDb: db(assessment.standardRms), deepRmsDb: db(assessment.deepRms) }, scoring, candidateWav: options.out };
  await writeFile(`${options.out}.report.json`, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
export async function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv, o: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) { const k = args[i]; if (!k?.startsWith("--") || !args[i + 1]) throw new Error(`Expected --option VALUE, got ${k ?? "end of arguments"}`); o[k.slice(2)] = args[i + 1]!; }
  if (command !== "patch" || !o.corpus || !o.standard || !o.deep || !o.passage || !o.start || !o.end || !o.out) throw new Error("Usage: waveyard-deep-bass-patch-ab.ts patch --corpus VERIFIED_CORPUS --standard STANDARD_BANK --deep DEEP_BANK --passage PASSAGE_ID --start SECONDS --end SECONDS --out CANDIDATE.wav [--join-ms 35]");
  const report = await runPatchAB({ corpus: resolve(o.corpus), standard: resolve(o.standard), deep: resolve(o.deep), passage: o.passage, startSeconds: Number(o.start), endSeconds: Number(o.end), joinMs: o["join-ms"] ? Number(o["join-ms"]) : 35, out: resolve(o.out) });
  console.log(JSON.stringify({ status: report.status, candidateWav: report.candidateWav, report: `${resolve(o.out)}.report.json` }, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error); process.exitCode = 1; });
