#!/usr/bin/env node
/** Local-only importer for already-rendered separator outputs. No inference, upload, or edits. */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";

export type Pcm = { samples: Float32Array; sampleRate: number };
const ROLES = ["vocals", "drums", "bass", "other"] as const;
type Bank = "Standard" | "Deep";
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export function decodeStereo16(bytes: Uint8Array, label: string): Pcm {
  const wav = decodeWav16(bytes);
  if (!wav || wav.channels !== 2 || wav.frames * 2 !== wav.samples.length) throw new Error(`${label}: expected stereo 16-bit PCM WAV`);
  return { samples: wav.samples, sampleRate: wav.sampleRate };
}
function sameSamples(a: Float32Array, b: Float32Array) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function correlationAt(a: Float32Array, b: Float32Array, lag: number, stride: number) {
  let dot = 0, aa = 0, bb = 0, count = 0;
  const startA = Math.max(0, -lag), endA = Math.min(a.length / 2, b.length / 2 - lag);
  for (let frame = startA; frame < endA; frame += stride) {
    const other = frame + lag;
    const x = (a[frame * 2]! + a[frame * 2 + 1]!) * 0.5;
    const y = (b[other * 2]! + b[other * 2 + 1]!) * 0.5;
    dot += x * y; aa += x * x; bb += y * y; count++;
  }
  return count && aa > 1e-20 && bb > 1e-20 ? dot / Math.sqrt(aa * bb) : 0;
}
export function assertUnshifted(referenceMix: Float32Array, lane: Float32Array, sampleRate: number, label: string) {
  if (referenceMix.length !== lane.length) throw new Error(`${label}: length mismatch; refusing to pad or infer alignment`);
  const stride = 8, maxLag = Math.min(Math.round(sampleRate * 0.05), Math.floor(referenceMix.length / 2 / 4));
  let bestLag = 0, bestCorrelation = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag += stride) {
    const score = correlationAt(referenceMix, lane, lag, stride);
    if (score > bestCorrelation) { bestCorrelation = score; bestLag = lag; }
  }
  const zero = correlationAt(referenceMix, lane, 0, stride);
  if (bestCorrelation < 0.02) throw new Error(`${label}: cannot establish timing against supplied mix (correlation ${bestCorrelation.toFixed(4)})`);
  if (Math.abs(bestLag) > stride || zero < bestCorrelation - 0.002) {
    throw new Error(`${label}: audio appears shifted by approximately ${bestLag} frames (${(bestLag / sampleRate).toFixed(4)} s); refusing to realign`);
  }
}
export function validateImportAudio(input: {
  mix: Pcm; originalBass: Pcm; originalDrums: Pcm; standardSourceMix: Pcm; deepSourceMix: Pcm;
  standardBass: Pcm; deepBass: Pcm; sourceOffsetSeconds: number;
}) {
  const { mix, sourceOffsetSeconds } = input;
  if (!Number.isFinite(sourceOffsetSeconds) || sourceOffsetSeconds < 0) throw new Error("An explicit nonnegative --source-offset-seconds is required, including 0 for full-source starts");
  const entries = Object.entries(input).filter(([name, value]) => name !== "sourceOffsetSeconds" && value && typeof value === "object") as Array<[string, Pcm]>;
  const frames = mix.samples.length / 2;
  for (const [name, pcm] of entries) {
    if (pcm.sampleRate !== mix.sampleRate) throw new Error(`${name}: sample rate differs from mix`);
    if (pcm.samples.length !== mix.samples.length || pcm.samples.length % 2) throw new Error(`${name}: length differs from mix; refusing padding or guessed alignment`);
  }
  for (const [name, pcm] of [["Standard source mix", input.standardSourceMix], ["Deep source mix", input.deepSourceMix]] as const) {
    if (!sameSamples(mix.samples, pcm.samples)) throw new Error(`${name} is not the same decoded input as the supplied mix; cannot verify common separator source`);
  }
  assertUnshifted(mix.samples, input.originalBass.samples, mix.sampleRate, "original Bass stem");
  assertUnshifted(mix.samples, input.originalDrums.samples, mix.sampleRate, "original Drums stem");
  assertUnshifted(mix.samples, input.standardBass.samples, mix.sampleRate, "Standard Bass output");
  assertUnshifted(mix.samples, input.deepBass.samples, mix.sampleRate, "Deep Bass output");
  return { sampleRate: mix.sampleRate, frameCount: frames, durationSeconds: frames / mix.sampleRate, sourceOffsetSeconds };
}
async function readPcm(path: string) { return decodeStereo16(new Uint8Array(await readFile(path)), path); }
async function copyAndHash(input: string, output: string) {
  const bytes = new Uint8Array(await readFile(input));
  await mkdir(dirname(output), { recursive: true }); await writeFile(output, bytes);
  return digest(bytes);
}
async function importBank(sourceDir: string, outputRoot: string, passageId: string, type: Bank, corpusId: string, alignment: { sampleRate: number; frameCount: number; sourceOffsetSeconds: number; sourceMixWavSha256: string; mixSamples: Float32Array }, provenance?: string) {
  const names = (await readdir(sourceDir)).filter(name => name.toLowerCase().endsWith(".wav")).map(name => name.slice(0, -4).toLowerCase()).sort();
  const required = [...ROLES].sort();
  const allowed = type === "Deep" && names.includes("guitar") && names.includes("piano") ? [...required, "guitar", "piano"].sort() : required;
  if (JSON.stringify(names) !== JSON.stringify(allowed)) throw new Error(`${type} input directory must contain exactly ${allowed.join(", ")} WAV stems${type === "Deep" ? " (guitar+piano optional as a pair)" : ""}`);
  const stems: string[] = [], files: Record<string, string> = {};
  for (const stem of names) {
    const source = join(sourceDir, `${stem}.wav`), pcm = await readPcm(source);
    if (pcm.sampleRate !== alignment.sampleRate || pcm.samples.length / 2 !== alignment.frameCount) throw new Error(`${type}/${stem}: output is not full-length/sample-aligned with source mix`);
    if (stem === "bass") assertUnshifted(alignment.mixSamples, pcm.samples, pcm.sampleRate, `${type} Bass output`);
    const relative = `${passageId}/${stem}.wav`, hash = await copyAndHash(source, join(outputRoot, relative));
    files[`${stem}.wav`] = hash; stems.push(stem);
  }
  const engine = type === "Standard" ? "mdx-stems_4" : "demucs-deep_6s";
  const bankManifest = { schemaVersion: 1, status: "complete", corpusId, sampleRate: alignment.sampleRate, engine,
    modelIdentity: { kind: "local-import", provenanceStatus: provenance ? "user-supplied-unverified" : "unverified", provenance: provenance ?? "No model/checkpoint provenance supplied; engine family reflects user-selected bank type only." },
    provenance: `Imported local existing ${type} outputs; sourceMixWavSha256=${alignment.sourceMixWavSha256}; sourceOffsetSeconds=${alignment.sourceOffsetSeconds}; no model inference performed.`,
    sourceMixWavSha256: alignment.sourceMixWavSha256, sourceOffsetSeconds: alignment.sourceOffsetSeconds,
    passages: [{ id: passageId, sampleRate: alignment.sampleRate, frameCount: alignment.frameCount, stems, files }] };
  await writeFile(join(outputRoot, "manifest.json"), `${JSON.stringify(bankManifest, null, 2)}\n`);
}

export async function importLocalSet(options: {
  mixPath: string; sourceBassPath: string; sourceDrumsPath: string; standardSourceMixPath: string; deepSourceMixPath: string;
  standardDir: string; deepDir: string; sourceOffsetSeconds: number; outDir: string; passageId?: string; standardProvenance?: string; deepProvenance?: string;
}) {
  const [mixBytes, bass, drums, standardInput, deepInput, standardBass, deepBass] = await Promise.all([
    readFile(options.mixPath), readPcm(options.sourceBassPath), readPcm(options.sourceDrumsPath), readPcm(options.standardSourceMixPath), readPcm(options.deepSourceMixPath),
    readPcm(join(options.standardDir, "bass.wav")), readPcm(join(options.deepDir, "bass.wav")),
  ]);
  const mix = decodeStereo16(new Uint8Array(mixBytes), options.mixPath);
  const validation = validateImportAudio({ mix, originalBass: bass, originalDrums: drums, standardSourceMix: standardInput, deepSourceMix: deepInput,
    standardBass, deepBass, sourceOffsetSeconds: options.sourceOffsetSeconds });
  const passageId = options.passageId ?? "local-excerpt";
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(passageId)) throw new Error("Passage ID must be a lowercase slug of up to 64 characters");
  try { await stat(options.outDir); throw new Error(`Refusing to overwrite existing output: ${options.outDir}`); }
  catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  const corpusRoot = join(options.outDir, "corpus"), standardRoot = join(options.outDir, "standard"), deepRoot = join(options.outDir, "deep");
  await mkdir(join(corpusRoot, passageId, "reference"), { recursive: true });
  const refs = [ ["mix.wav", options.mixPath], ["reference/bass.wav", options.sourceBassPath], ["reference/drums.wav", options.sourceDrumsPath] ] as const;
  const rows: Array<{ passage: string; path: string; sha256: string }> = [], files: Record<string, string> = {};
  for (const [relative, source] of refs) {
    const hash = await copyAndHash(source, join(corpusRoot, passageId, relative)); files[relative] = hash; rows.push({ passage: passageId, path: relative, sha256: hash });
  }
  const corpusId = digest(new TextEncoder().encode(JSON.stringify({ schemaVersion: 1, sampleRate: validation.sampleRate, files: rows })));
  const corpusManifest = { schemaVersion: 1, corpusId, sampleRate: validation.sampleRate, provenance: "Local import; original mix and Bass/Drums references validated for exact decoded alignment; no upload.",
    passages: [{ id: passageId, description: "User-provided aligned local excerpt", durationSeconds: validation.durationSeconds, sampleRate: validation.sampleRate, frameCount: validation.frameCount, files }] };
  await writeFile(join(corpusRoot, "manifest.json"), `${JSON.stringify(corpusManifest, null, 2)}\n`);
  const sourceWavHash = digest(new Uint8Array(mixBytes));
  const alignment = { ...validation, sourceMixWavSha256: sourceWavHash, mixSamples: mix.samples };
  await mkdir(standardRoot, { recursive: true }); await mkdir(deepRoot, { recursive: true });
  await importBank(options.standardDir, standardRoot, passageId, "Standard", corpusId, alignment, options.standardProvenance);
  await importBank(options.deepDir, deepRoot, passageId, "Deep", corpusId, alignment, options.deepProvenance);
  return { output: options.outDir, corpus: corpusRoot, standard: standardRoot, deep: deepRoot, corpusId, alignment: { ...validation, sourceMixWavSha256: sourceWavHash }, provenanceStatus: { standard: options.standardProvenance ? "user-supplied-unverified" : "unverified", deep: options.deepProvenance ? "user-supplied-unverified" : "unverified" } };
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv, options: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) { const key = args[i]; if (!key?.startsWith("--") || !args[i + 1]) throw new Error(`Expected --option VALUE, got ${key ?? "end of arguments"}`); options[key.slice(2)] = args[i + 1]!; }
  const required = ["mix", "source-bass", "source-drums", "standard-source-mix", "deep-source-mix", "standard-dir", "deep-dir", "source-offset-seconds", "out"];
  if (command !== "import" || required.some(key => options[key] === undefined)) throw new Error("Usage: waveyard-separated-bank-fidelity-import.ts import --mix MIX.wav --source-bass BASS.wav --source-drums DRUMS.wav --standard-source-mix STANDARD_INPUT.wav --deep-source-mix DEEP_INPUT.wav --standard-dir STANDARD_STEMS_DIR --deep-dir DEEP_STEMS_DIR --source-offset-seconds OFFSET --out NEW_DIR [--passage-id SLUG] [--standard-provenance TEXT] [--deep-provenance TEXT]");
  const result = await importLocalSet({ mixPath: resolve(options.mix!), sourceBassPath: resolve(options["source-bass"]!), sourceDrumsPath: resolve(options["source-drums"]!), standardSourceMixPath: resolve(options["standard-source-mix"]!), deepSourceMixPath: resolve(options["deep-source-mix"]!), standardDir: resolve(options["standard-dir"]!), deepDir: resolve(options["deep-dir"]!), sourceOffsetSeconds: Number(options["source-offset-seconds"]), outDir: resolve(options.out!), passageId: options["passage-id"], standardProvenance: options["standard-provenance"], deepProvenance: options["deep-provenance"] });
  console.log(JSON.stringify(result, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => { console.error(error); process.exitCode = 1; });
