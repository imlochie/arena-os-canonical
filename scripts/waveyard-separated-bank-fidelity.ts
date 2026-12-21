#!/usr/bin/env node
/** Offline report-only benchmark of Standard/Deep Bass against exact aligned corpus truth. */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";

type CorpusPassage = { id: string; durationSeconds: number; sampleRate: number; frameCount: number; files: Record<string, string> };
type CorpusManifest = { schemaVersion: number; corpusId: string; sampleRate: number; passages: CorpusPassage[] };
type BankPassage = { id: string; sampleRate: number; frameCount: number; stems: string[]; files: Record<string, string> };
type BankManifest = { schemaVersion: number; status: string; corpusId: string; sampleRate: number; engine: string; modelIdentity: Record<string, unknown>; passages: BankPassage[] };
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
async function readVerifiedPcm(path: string) {
  const decoded = decodeWav16(new Uint8Array(await readFile(path)));
  if (!decoded || decoded.channels !== 2) throw new Error(`Expected stereo 16-bit PCM WAV: ${path}`);
  return { samples: decoded.samples, sampleRate: decoded.sampleRate };
}
async function loadVerifiedCorpus(root: string): Promise<CorpusManifest> {
  const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as CorpusManifest;
  if (manifest.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(manifest.corpusId) || !Array.isArray(manifest.passages) || !manifest.passages.length) throw new Error(`Invalid verified corpus manifest: ${root}`);
  const rows: Array<{ passage: string; path: string; sha256: string }> = [];
  for (const passage of manifest.passages) {
    const expected = Object.keys(passage.files);
    if (!expected.includes("mix.wav") || !expected.includes("reference/bass.wav") || !expected.includes("reference/drums.wav")) throw new Error(`${passage.id}: corpus manifest must bind mix and Bass/Drums references`);
    for (const relative of expected) {
      const hash = sha256(new Uint8Array(await readFile(join(root, passage.id, relative))));
      if (hash !== passage.files[relative]) throw new Error(`${passage.id}/${relative}: corpus hash mismatch`);
      rows.push({ passage: passage.id, path: relative, sha256: hash });
    }
    for (const relative of ["mix.wav", "reference/bass.wav", "reference/drums.wav"]) {
      const pcm = await readVerifiedPcm(join(root, passage.id, relative));
      if (pcm.sampleRate !== passage.sampleRate || pcm.samples.length / 2 !== passage.frameCount) throw new Error(`${passage.id}/${relative}: manifest alignment mismatch`);
    }
  }
  const identity = sha256(new TextEncoder().encode(JSON.stringify({ schemaVersion: 1, sampleRate: manifest.sampleRate, files: rows })));
  if (identity !== manifest.corpusId) throw new Error("Corpus identity does not match its verified mix/reference hashes");
  return manifest;
}
async function loadVerifiedBank(root: string, corpus: CorpusManifest, type: "Standard" | "Deep"): Promise<BankManifest> {
  const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as BankManifest;
  const engine = type === "Standard" ? "mdx-stems_4" : "demucs-deep_6s";
  if (manifest.schemaVersion !== 1 || manifest.status !== "complete" || manifest.corpusId !== corpus.corpusId || manifest.sampleRate !== corpus.sampleRate || manifest.engine !== engine || !Array.isArray(manifest.passages) || manifest.passages.length !== corpus.passages.length) throw new Error(`${type} bank is incomplete, mismatched, or has wrong engine`);
  const required = ["bass", "drums", "other", "vocals"];
  for (let index = 0; index < corpus.passages.length; index++) {
    const source = corpus.passages[index]!, passage = manifest.passages[index]!;
    if (passage.id !== source.id || passage.sampleRate !== source.sampleRate || passage.frameCount !== source.frameCount) throw new Error(`${type}/${source.id}: bank alignment differs from corpus`);
    const stems = [...passage.stems].sort(), allowed = type === "Deep" && stems.includes("guitar") && stems.includes("piano") ? [...required, "guitar", "piano"].sort() : [...required].sort();
    if (JSON.stringify(stems) !== JSON.stringify(allowed) || !passage.stems.includes("bass")) throw new Error(`${type}/${source.id}: invalid required stem set`);
    const files = (await readdir(join(root, passage.id))).filter(name => name.endsWith(".wav")).map(name => name.slice(0, -4)).sort();
    if (JSON.stringify(files) !== JSON.stringify(stems)) throw new Error(`${type}/${source.id}: bank contains missing or unmanifested stems`);
    for (const [filename, expectedHash] of Object.entries(passage.files)) {
      const bytes = new Uint8Array(await readFile(join(root, passage.id, filename)));
      if (sha256(bytes) !== expectedHash) throw new Error(`${type}/${source.id}/${filename}: bank hash mismatch`);
    }
    for (const stem of stems) {
      const pcm = await readVerifiedPcm(join(root, passage.id, `${stem}.wav`));
      if (pcm.sampleRate !== source.sampleRate || pcm.samples.length / 2 !== source.frameCount) throw new Error(`${type}/${source.id}/${stem}: audio is not aligned`);
    }
  }
  return manifest;
}

export const WINDOW_SECONDS = 0.1;
export const ACTIVE_BASS_DBFS = -55;
export const ACTIVE_DRUMS_DBFS = -50;
export const MISSED_NOTE_DROP_DB = 12;

type LaneScore = { rmsDbfs: number; errorDbfs: number; fidelitySnrDb: number; levelDeltaDb: number };
export type ComparisonWindow = {
  startSeconds: number;
  endSeconds: number;
  classification: "active-bass" | "kick-during-bass-rest" | "bass-rest-no-active-drums";
  truthBassDbfs: number;
  truthDrumsDbfs: number;
  standard: LaneScore;
  deep: LaneScore;
  standardMissedNote: boolean;
  deepMissedNote: boolean;
};
function powers(samples: Float32Array, startFrame: number, endFrame: number) {
  let signal = 0, error = 0, n = 0;
  for (let frame = startFrame; frame < endFrame; frame++) {
    for (let channel = 0; channel < 2; channel++) {
      const i = frame * 2 + channel, value = samples[i]!;
      signal += value * value; n++;
    }
  }
  return { signal, n, error };
}
function levelDb(power: number, n: number) { return 10 * Math.log10(Math.max(1e-24, power / Math.max(1, n))); }
function windowScore(reference: Float32Array, estimate: Float32Array, start: number, end: number): LaneScore {
  const truth = powers(reference, start, end), actual = powers(estimate, start, end);
  let errorPower = 0;
  for (let frame = start; frame < end; frame++) for (let ch = 0; ch < 2; ch++) {
    const i = frame * 2 + ch, delta = estimate[i]! - reference[i]!; errorPower += delta * delta;
  }
  const rmsDbfs = levelDb(actual.signal, actual.n), errorDbfs = levelDb(errorPower, truth.n);
  return {
    rmsDbfs: +rmsDbfs.toFixed(2),
    errorDbfs: +errorDbfs.toFixed(2),
    fidelitySnrDb: +(10 * Math.log10(Math.max(1e-24, truth.signal) / Math.max(1e-24, errorPower))).toFixed(2),
    levelDeltaDb: +(rmsDbfs - levelDb(truth.signal, truth.n)).toFixed(2),
  };
}
function intervals(rows: ComparisonWindow[], predicate: (row: ComparisonWindow) => boolean, key: "standardMissedNote" | "deepMissedNote" | null = null) {
  return rows.filter(row => predicate(row) && (!key || row[key])).map(row => ({ startSeconds: row.startSeconds, endSeconds: row.endSeconds }));
}
export function benchmarkPassage(input: {
  passageId: string;
  sampleRate: number;
  mix: Float32Array;
  referenceBass: Float32Array;
  referenceDrums: Float32Array;
  standardBass: Float32Array;
  deepBass: Float32Array;
  windowSeconds?: number;
}) {
  const { sampleRate, mix, referenceBass, referenceDrums, standardBass, deepBass } = input;
  const arrays = [mix, referenceBass, referenceDrums, standardBass, deepBass];
  if (!Number.isInteger(sampleRate) || sampleRate < 8_000 || arrays.some(array => array.length === 0 || array.length % 2 || array.length !== mix.length)) {
    throw new Error(`${input.passageId}: mix, references, and Standard/Deep estimates must be equal-length interleaved stereo PCM`);
  }
  const windowSeconds = input.windowSeconds ?? WINDOW_SECONDS, hopFrames = Math.round(sampleRate * windowSeconds), totalFrames = mix.length / 2;
  if (!Number.isInteger(hopFrames) || hopFrames <= 0) throw new Error("Invalid benchmark window duration");
  const rows: ComparisonWindow[] = [];
  for (let start = 0; start < totalFrames; start += hopFrames) {
    const end = Math.min(totalFrames, start + hopFrames), bassRef = windowScore(referenceBass, referenceBass, start, end), drumRef = windowScore(referenceDrums, referenceDrums, start, end);
    const truthBassDbfs = bassRef.rmsDbfs, truthDrumsDbfs = drumRef.rmsDbfs;
    const classification = truthBassDbfs > ACTIVE_BASS_DBFS ? "active-bass" : truthDrumsDbfs > ACTIVE_DRUMS_DBFS ? "kick-during-bass-rest" : "bass-rest-no-active-drums";
    const standard = windowScore(referenceBass, standardBass, start, end), deep = windowScore(referenceBass, deepBass, start, end);
    rows.push({
      startSeconds: +(start / sampleRate).toFixed(3), endSeconds: +(end / sampleRate).toFixed(3), classification,
      truthBassDbfs, truthDrumsDbfs, standard, deep,
      standardMissedNote: classification === "active-bass" && standard.rmsDbfs < truthBassDbfs - MISSED_NOTE_DROP_DB,
      deepMissedNote: classification === "active-bass" && deep.rmsDbfs < truthBassDbfs - MISSED_NOTE_DROP_DB,
    });
  }
  const active = rows.filter(row => row.classification === "active-bass"), kickRest = rows.filter(row => row.classification === "kick-during-bass-rest");
  const summarize = (lane: "standard" | "deep") => ({
    activeBassWindowCount: active.length,
    activeBassMeanFidelitySnrDb: active.length ? +(active.reduce((sum, row) => sum + row[lane].fidelitySnrDb, 0) / active.length).toFixed(2) : null,
    activeBassMeanLevelDeltaDb: active.length ? +(active.reduce((sum, row) => sum + row[lane].levelDeltaDb, 0) / active.length).toFixed(2) : null,
    missedBassNoteWindowCount: active.filter(row => row[`${lane}MissedNote`]).length,
    missedBassNoteIntervals: intervals(rows, row => row.classification === "active-bass", `${lane}MissedNote`),
    kickDuringBassRestWindowCount: kickRest.length,
    kickDuringBassRestMeanOutputDbfs: kickRest.length ? +(kickRest.reduce((sum, row) => sum + row[lane].rmsDbfs, 0) / kickRest.length).toFixed(2) : null,
    kickDuringBassRestPeakOutputDbfs: kickRest.length ? +Math.max(...kickRest.map(row => row[lane].rmsDbfs)).toFixed(2) : null,
    kickDuringBassRestIntervals: kickRest.map(row => ({ startSeconds: row.startSeconds, endSeconds: row.endSeconds, outputBassDbfs: row[lane].rmsDbfs, truthBassDbfs: row.truthBassDbfs, truthDrumsDbfs: row.truthDrumsDbfs })),
    allBassRestWindowCount: rows.filter(row => row.classification !== "active-bass").length,
  });
  return { passageId: input.passageId, windowSeconds, thresholds: { activeBassDbfs: ACTIVE_BASS_DBFS, activeDrumsDbfs: ACTIVE_DRUMS_DBFS, missedNoteDropDb: MISSED_NOTE_DROP_DB }, summary: { standard: summarize("standard"), deep: summarize("deep") }, windows: rows };
}

export async function runBenchmark(corpusRoot: string, standardRoot: string, deepRoot: string, outputRoot: string) {
  const corpus: CorpusManifest = await loadVerifiedCorpus(corpusRoot);
  const standard = await loadVerifiedBank(standardRoot, corpus, "Standard"), deep = await loadVerifiedBank(deepRoot, corpus, "Deep");
  if (standard.engine !== "mdx-stems_4") throw new Error(`Standard output engine mismatch: ${standard.engine}`);
  if (deep.engine !== "demucs-deep_6s") throw new Error(`Deep output engine mismatch: ${deep.engine}`);
  await mkdir(dirname(outputRoot), { recursive: true });
  try { await stat(outputRoot); throw new Error(`Refusing to reuse existing output directory: ${outputRoot}`); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  await mkdir(outputRoot);
  const passages = [];
  for (const passage of corpus.passages) {
    const id = passage.id;
    const [mix, referenceBass, referenceDrums, standardBass, deepBass] = await Promise.all([
      readVerifiedPcm(join(corpusRoot, id, "mix.wav")), readVerifiedPcm(join(corpusRoot, id, "reference", "bass.wav")),
      readVerifiedPcm(join(corpusRoot, id, "reference", "drums.wav")), readVerifiedPcm(join(standardRoot, id, "bass.wav")),
      readVerifiedPcm(join(deepRoot, id, "bass.wav")),
    ]);
    if ([referenceBass, referenceDrums, standardBass, deepBass].some(audio => audio.sampleRate !== mix.sampleRate || audio.samples.length !== mix.samples.length)
      || mix.sampleRate !== corpus.sampleRate || mix.samples.length / 2 !== passage.frameCount) throw new Error(`${id}: mix, aligned references, and verified banks do not share sample alignment`);
    passages.push(benchmarkPassage({ passageId: id, sampleRate: mix.sampleRate, mix: mix.samples, referenceBass: referenceBass.samples,
      referenceDrums: referenceDrums.samples, standardBass: standardBass.samples, deepBass: deepBass.samples }));
  }
  const report = {
    schemaVersion: 1, status: "offline-separated-bank-fidelity-benchmark",
    provenance: { corpusId: corpus.corpusId, standard: { engine: standard.engine, modelIdentity: standard.modelIdentity }, deep: { engine: deep.engine, modelIdentity: deep.modelIdentity } },
    alignment: "verified corpus manifest SHA-256 binds original mix and exact Bass/Drums references; both bank manifests must match the same corpus ID, sample rate, frame count, and file hashes",
    noAudioEdits: true,
    passages,
  };
  await writeFile(join(outputRoot, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  return report;
}
export async function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv, options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) { const key = args[i]; if (!key?.startsWith("--") || !args[i + 1]) throw new Error(`Expected --option VALUE, got ${key ?? "end of arguments"}`); options[key.slice(2)] = args[i + 1]!; }
  if (command !== "compare" || !options.corpus || !options.standard || !options.deep || !options.out) throw new Error("Usage: waveyard-separated-bank-fidelity.ts compare --corpus VERIFIED_CORPUS --standard VERIFIED_STANDARD_BANK --deep VERIFIED_DEEP_BANK --out NEW_REPORT_DIR");
  const report = await runBenchmark(resolve(options.corpus), resolve(options.standard), resolve(options.deep), resolve(options.out));
  console.log(JSON.stringify({ status: report.status, corpusId: report.provenance.corpusId, output: resolve(options.out) }, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error); process.exitCode = 1; });
