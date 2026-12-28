#!/usr/bin/env node
/**
 * Repeatable Standard-vs-Deep separation quality benchmark.
 *
 * `demo` generates a local exact-truth corpus plus deliberately degraded
 * banks; `compare` scores existing Standard and Deep banks against that
 * corpus using the production separation quality evaluator. This script does
 * not claim to run inference. Replace either bank with outputs from the
 * production separation runner to measure actual models.
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeWav16, encodeWav16 } from "../lib/arena/src/lib/waveyard/mixer/synth.ts";
import { evaluateFourStemSeparation, type FourStemSamples, type StemWindowIssue } from "../lib/arena/src/lib/waveyard/separation/quality.ts";

export const SAMPLE_RATE = 44_100;
export const ROLES = ["vocals", "drums", "bass", "other"] as const;
export type Role = (typeof ROLES)[number];
export type Passage = { id: string; description: string; durationSeconds: number };
export const PASSAGES: Passage[] = [
  { id: "bass-register-crossover", description: "bass line rises into the keys register", durationSeconds: 6 },
  { id: "kick-heavy-bass-rest", description: "kick remains active through a two-second bass rest", durationSeconds: 6 },
  { id: "vocal-dense-instruments", description: "sustained vocal over dense instruments", durationSeconds: 6 },
];

const TAU = Math.PI * 2;
const BASE_AMPLITUDE = 0.12;
const sec = (t: number, a: number, b: number) => t >= a && t < b;

function tone(frequency: number, t: number, amplitude = BASE_AMPLITUDE): number {
  return amplitude * Math.sin(TAU * frequency * t);
}

/** Exact deterministic four-stem source truth with stereo WAVs and summed mix. */
export function makePassage(id: string): FourStemSamples {
  const passage = PASSAGES.find((item) => item.id === id);
  if (!passage) throw new Error(`Unknown passage: ${id}`);
  const frames = passage.durationSeconds * SAMPLE_RATE;
  const result = Object.fromEntries(ROLES.map((role) => [role, new Float32Array(frames * 2)])) as FourStemSamples;
  for (let frame = 0; frame < frames; frame += 1) {
    const t = frame / SAMPLE_RATE;
    let vocal = 0;
    let drums = 0;
    let bass = 0;
    let other = 0;
    if (id === "bass-register-crossover") {
      vocal = tone(311, t, 0.075) + tone(467, t, 0.035);
      drums = tone(58, t, 0.09) * (Math.sin(TAU * 2 * t) > -0.4 ? 1 : 0.12);
      bass = t < 3 ? tone(73, t, 0.15) : tone(196, t, 0.15);
      other = tone(523, t, 0.12) + tone(196, t, 0.035);
    } else if (id === "kick-heavy-bass-rest") {
      vocal = tone(293, t, 0.07);
      // Kick pattern stays busy in the 2-4 s bass rest.
      drums = tone(55, t, 0.28) * (Math.sin(TAU * 3 * t) > -0.25 ? 1 : 0.08) + tone(145, t, 0.035);
      bass = sec(t, 0, 2) || sec(t, 4, 6) ? tone(82, t, 0.16) : 0;
      other = tone(659, t, 0.12) + tone(880, t, 0.08) + tone(1175, t, 0.045);
    } else {
      vocal = tone(220, t, 0.12) + tone(329.63, t, 0.045);
      drums = tone(52, t, 0.12) + tone(181, t, 0.06);
      bass = tone(82, t, 0.14);
      other = tone(440, t, 0.13) + tone(554, t, 0.1) + tone(659, t, 0.08) + tone(880, t, 0.06);
    }
    const values: Record<Role, number> = { vocals: vocal, drums, bass, other };
    for (const role of ROLES) {
      result[role][frame * 2] = values[role];
      result[role][frame * 2 + 1] = values[role] * 0.87;
    }
  }
  return result;
}

type CorpusPassageManifest = Passage & { sampleRate: number; frameCount: number; files: Record<string, string> };
export type CorpusManifest = {
  schemaVersion: 1;
  corpusId: string;
  sampleRate: number;
  provenance: string;
  passages: CorpusPassageManifest[];
};
type BankPassageManifest = { id: string; sampleRate: number; frameCount: number; stems: string[]; files: Record<string, string> };
export type BankManifest = {
  schemaVersion: 1;
  status: "complete";
  corpusId: string;
  sampleRate: number;
  engine: string;
  modelIdentity: Record<string, unknown>;
  provenance: string;
  passages: BankPassageManifest[];
};

async function sha256(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

async function createFreshDirectory(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  let exists = false;
  try {
    await stat(path);
    exists = true;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  if (exists) throw new Error(`Refusing to reuse existing output (possibly partial): ${path}. Choose a new path or remove it explicitly.`);
  await mkdir(path);
}

function identityFor(files: Array<{ passage: string; path: string; sha256: string }>): string {
  const canonical = JSON.stringify({ schemaVersion: 1, sampleRate: SAMPLE_RATE, files });
  return createHash("sha256").update(canonical).digest("hex");
}

export async function writeCorpus(root: string): Promise<void> {
  await createFreshDirectory(root);
  const passages: CorpusPassageManifest[] = [];
  const hashRows: Array<{ passage: string; path: string; sha256: string }> = [];
  for (const passage of PASSAGES) {
    const directory = join(root, passage.id);
    await mkdir(join(directory, "reference"), { recursive: true });
    const stems = makePassage(passage.id);
    const mix = new Float32Array(stems.bass.length);
    for (const role of ROLES) {
      for (let index = 0; index < mix.length; index += 1) mix[index] += stems[role][index];
      const path = join(directory, "reference", `${role}.wav`);
      await writeFile(path, encodeWav16(stems[role], SAMPLE_RATE));
      hashRows.push({ passage: passage.id, path: `reference/${role}.wav`, sha256: await sha256(path) });
    }
    const mixPath = join(directory, "mix.wav");
    await writeFile(mixPath, encodeWav16(mix, SAMPLE_RATE));
    hashRows.push({ passage: passage.id, path: "mix.wav", sha256: await sha256(mixPath) });
    passages.push({ ...passage, sampleRate: SAMPLE_RATE, frameCount: mix.length / 2, files: Object.fromEntries(hashRows.filter((row) => row.passage === passage.id).map((row) => [row.path, row.sha256])) });
  }
  const manifest: CorpusManifest = {
    schemaVersion: 1,
    corpusId: identityFor(hashRows),
    sampleRate: SAMPLE_RATE,
    provenance: "locally generated exact source stems; no downloads",
    passages,
  };
  await writeFile(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

export async function loadVerifiedCorpus(root: string): Promise<CorpusManifest> {
  const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as CorpusManifest;
  if (manifest.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(manifest.corpusId) || !Array.isArray(manifest.passages)
    || manifest.sampleRate !== SAMPLE_RATE || manifest.passages.length !== PASSAGES.length
    || manifest.passages.some((passage, index) => passage.id !== PASSAGES[index]?.id)) {
    throw new Error(`Invalid or incomplete generated corpus manifest: ${root}`);
  }
  const rows: Array<{ passage: string; path: string; sha256: string }> = [];
  for (const passage of manifest.passages) {
    const expectedFiles = ["mix.wav", ...ROLES.map((role) => `reference/${role}.wav`)].sort();
    if (JSON.stringify(Object.keys(passage.files).sort()) !== JSON.stringify(expectedFiles)) {
      throw new Error(`Corpus passage ${passage.id} is missing exact reference evidence; refusing incomplete corpus reuse`);
    }
    if (passage.sampleRate !== manifest.sampleRate || !Number.isSafeInteger(passage.frameCount) || passage.frameCount <= 0) {
      throw new Error(`Invalid sample rate/frame count for corpus passage ${passage.id}`);
    }
    for (const [relative, expected] of Object.entries(passage.files)) {
      const path = join(root, passage.id, relative);
      const actual = await sha256(path);
      if (actual !== expected) throw new Error(`Corpus file changed since generation: ${passage.id}/${relative}`);
      rows.push({ passage: passage.id, path: relative, sha256: actual });
    }
  }
  if (identityFor(rows) !== manifest.corpusId) throw new Error("Corpus identity does not match its exact mix/reference WAV bytes");
  return manifest;
}

async function writeBankManifest(root: string, corpus: CorpusManifest, engine: string, modelIdentity: Record<string, unknown>, provenance: string) {
  const passages: BankPassageManifest[] = [];
  for (const passage of corpus.passages) {
    const directory = join(root, passage.id);
    const entries = await readdir(directory);
    const roleFiles = entries.filter((entry) => entry.endsWith(".wav")).map((entry) => entry.slice(0, -4)).sort();
    if (roleFiles.length === 0) throw new Error(`No stem outputs for passage ${passage.id}`);
    const fileHashes: Record<string, string> = {};
    for (const role of roleFiles) {
      const path = join(directory, `${role}.wav`);
      const decoded = await readPcm(path);
      if (decoded.sampleRate !== passage.sampleRate || decoded.samples.length / 2 !== passage.frameCount) {
        throw new Error(`${passage.id}/${role} output is not full-length and sample-aligned to corpus ${corpus.corpusId}`);
      }
      fileHashes[`${role}.wav`] = await sha256(path);
    }
    passages.push({ id: passage.id, sampleRate: passage.sampleRate, frameCount: passage.frameCount, stems: roleFiles, files: fileHashes });
  }
  const manifest: BankManifest = { schemaVersion: 1, status: "complete", corpusId: corpus.corpusId, sampleRate: corpus.sampleRate, engine, modelIdentity, provenance, passages };
  await writeFile(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

function clone(stems: FourStemSamples): FourStemSamples {
  return Object.fromEntries(ROLES.map((role) => [role, Float32Array.from(stems[role])])) as FourStemSamples;
}

/** Write one explicitly synthetic bank so tests can model different machines. */
export async function writeSyntheticBank(corpusRoot: string, outputRoot: string, model: "standard" | "deep"): Promise<void> {
  const corpus = await loadVerifiedCorpus(corpusRoot);
  await createFreshDirectory(outputRoot);
  for (const passage of corpus.passages) {
    const truth = makePassage(passage.id);
    const bank = clone(truth);
    if (model === "standard" && passage.id === "bass-register-crossover") {
      for (let i = 0; i < bank.bass.length; i += 1) bank.bass[i] *= 10 ** (-24 / 20);
    }
    if (model === "standard" && passage.id === "kick-heavy-bass-rest") {
      const drums = truth.drums;
      for (let frame = 2 * SAMPLE_RATE; frame < 4 * SAMPLE_RATE; frame += 1) {
        bank.bass[frame * 2] = drums[frame * 2];
        bank.bass[frame * 2 + 1] = drums[frame * 2 + 1];
      }
    }
    if (model === "deep" && passage.id === "vocal-dense-instruments") {
      for (let frame = 2 * SAMPLE_RATE; frame < 5 * SAMPLE_RATE; frame += 1) {
        bank.vocals[frame * 2] *= 10 ** (-18 / 20);
        bank.vocals[frame * 2 + 1] *= 10 ** (-18 / 20);
      }
    }
    const directory = join(outputRoot, passage.id);
    await mkdir(directory, { recursive: true });
    for (const role of ROLES) await writeFile(join(directory, `${role}.wav`), encodeWav16(bank[role], SAMPLE_RATE));
    if (model === "deep") {
      // The output `other` is the playback Instruments target; two extra
      // independently routed Deep layers complete a healthy full bed.
      const fullOther = bank.other;
      const residual = Float32Array.from(fullOther, (sample) => sample * 0.05);
      const guitar = Float32Array.from(fullOther, (sample) => sample * 0.45);
      const piano = Float32Array.from(fullOther, (sample) => sample * 0.50);
      await writeFile(join(directory, "other.wav"), encodeWav16(residual, SAMPLE_RATE));
      await writeFile(join(directory, "guitar.wav"), encodeWav16(guitar, SAMPLE_RATE));
      await writeFile(join(directory, "piano.wav"), encodeWav16(piano, SAMPLE_RATE));
    }
  }
  const modelIdentity = model === "standard"
    ? { kind: "deliberately-degraded-control", recipe: "synthetic-standard-control-v1" }
    : { kind: "deliberately-degraded-control", modelId: "synthetic-deep-control-v1" };
  await writeBankManifest(outputRoot, corpus, `synthetic-${model}`, modelIdentity, "synthetic deterministic control; not model inference");
}

export async function writeDegradedBanks(root: string, corpusRoot: string): Promise<void> {
  await mkdir(root, { recursive: true });
  await writeSyntheticBank(corpusRoot, join(root, "standard"), "standard");
  await writeSyntheticBank(corpusRoot, join(root, "deep"), "deep");
}

export async function readPcm(path: string): Promise<{ samples: Float32Array; sampleRate: number }> {
  const decoded = decodeWav16(new Uint8Array(await readFile(path)));
  if (!decoded) throw new Error(`Expected a supported stereo PCM WAV: ${path}`);
  return { samples: decoded.samples, sampleRate: decoded.sampleRate };
}

function issueKey(passage: string, issue: StemWindowIssue, kind: string): string {
  return `${passage}:${kind}:${issue.stem}:${issue.startSeconds.toFixed(3)}-${issue.endSeconds.toFixed(3)}`;
}

export async function loadVerifiedBank(root: string, corpus: CorpusManifest, label: string): Promise<BankManifest> {
  const bank = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as BankManifest;
  if (bank.schemaVersion !== 1 || bank.status !== "complete" || !Array.isArray(bank.passages)
    || typeof bank.engine !== "string" || !bank.engine || typeof bank.provenance !== "string" || !bank.provenance
    || !bank.modelIdentity || Object.keys(bank.modelIdentity).length === 0) {
    throw new Error(`${label} bank is incomplete or unsupported; refusing partial-bank reuse: ${root}`);
  }
  if (bank.corpusId !== corpus.corpusId) {
    throw new Error(`${label} bank belongs to corpus ${bank.corpusId}, not ${corpus.corpusId}; refusing to pair different corpora`);
  }
  if (bank.sampleRate !== corpus.sampleRate || bank.passages.length !== corpus.passages.length) {
    throw new Error(`${label} bank sample rate/passage count does not match corpus ${corpus.corpusId}`);
  }
  for (let index = 0; index < corpus.passages.length; index += 1) {
    const source = corpus.passages[index]!;
    const result = bank.passages[index]!;
    if (result.id !== source.id || result.sampleRate !== source.sampleRate || result.frameCount !== source.frameCount) {
      throw new Error(`${label} bank passage ${result.id} does not match corpus passage ${source.id} (${source.sampleRate} Hz, ${source.frameCount} frames)`);
    }
    const lanes = new Set(result.stems);
    const allowed = label === "Deep" ? [...ROLES, "guitar", "piano"] : [...ROLES];
    if (lanes.size !== result.stems.length || !ROLES.every((role) => lanes.has(role))
      || result.stems.some((role) => !allowed.includes(role as Role | "guitar" | "piano"))
      || (lanes.has("guitar") !== lanes.has("piano"))) {
      throw new Error(`${label} bank passage ${source.id} has an incomplete or unsupported stem set`);
    }
    const files = (await readdir(join(root, source.id))).filter((name) => name.endsWith(".wav")).map((name) => name.slice(0, -4)).sort();
    if (JSON.stringify(files) !== JSON.stringify([...result.stems].sort())
      || JSON.stringify(Object.keys(result.files).sort()) !== JSON.stringify(result.stems.map((stem) => `${stem}.wav`).sort())) {
      throw new Error(`${label} bank passage ${source.id} is partial or contains unmanifested WAVs`);
    }
    for (const [filename, expectedHash] of Object.entries(result.files)) {
      if (await sha256(join(root, source.id, filename)) !== expectedHash) {
        throw new Error(`${label} bank output changed after completion: ${source.id}/${filename}`);
      }
    }
  }
  return bank;
}

export async function compareBanks(corpusRoot: string, standardRoot: string, deepRoot: string) {
  const manifest = await loadVerifiedCorpus(corpusRoot);
  const standardBank = await loadVerifiedBank(standardRoot, manifest, "Standard");
  const deepBank = await loadVerifiedBank(deepRoot, manifest, "Deep");
  const passages = [];
  const issueSets = { standard: new Set<string>(), deep: new Set<string>() };
  const aggregateSdr = { standard: {} as Record<string, number>, deep: {} as Record<string, number> };
  for (const passage of manifest.passages) {
    const standardPassageBank = standardBank.passages.find((entry) => entry.id === passage.id)!;
    const deepPassageBank = deepBank.passages.find((entry) => entry.id === passage.id)!;
    const ref = {} as FourStemSamples;
    const standard = {} as FourStemSamples;
    const deep = {} as FourStemSamples;
    const deepExtras: Partial<Record<"guitar" | "piano", Float32Array>> = {};
    const mix = await readPcm(join(corpusRoot, passage.id, "mix.wav"));
    for (const role of ROLES) {
      const reference = await readPcm(join(corpusRoot, passage.id, "reference", `${role}.wav`));
      const std = await readPcm(join(standardRoot, passage.id, `${role}.wav`));
      const d = await readPcm(join(deepRoot, passage.id, `${role}.wav`));
      for (const [kind, decoded] of [["reference", reference], ["Standard", std], ["Deep", d]] as const) {
        if (decoded.sampleRate !== mix.sampleRate || decoded.samples.length !== mix.samples.length) {
          throw new Error(`${passage.id}/${role}: ${kind} is not sample-aligned with the full input`);
        }
      }
      ref[role] = reference.samples;
      standard[role] = std.samples;
      deep[role] = d.samples;
    }
    // The Library player's `other` role is its Instruments Fit/swap target.
    // Preserve that exact persisted lane before separately aggregating Deep's
    // guitar+piano for an all-melody `other` comparison.
    const deepPlaybackOther = Float32Array.from(deep.other);
    // Deep htdemucs_6s has separate guitar and piano lanes. Fold them into
    // the four-role reference's `other` target for a fair full-instrument score.
    for (const extra of ["guitar", "piano"] as const) {
      if (!deepPassageBank.stems.includes(extra)) continue;
      const decoded = await readPcm(join(deepRoot, passage.id, `${extra}.wav`));
      if (decoded.sampleRate !== mix.sampleRate || decoded.samples.length !== mix.samples.length) {
        throw new Error(`${passage.id}/${extra}: Deep lane is not sample-aligned with the full input`);
      }
      deepExtras[extra] = decoded.samples;
      for (let index = 0; index < deep.other.length; index += 1) deep.other[index] += decoded.samples[index]!;
    }
    const stdMetrics = evaluateFourStemSeparation(mix.samples, ref, standard, 0, mix.sampleRate);
    const deepMetrics = evaluateFourStemSeparation(mix.samples, ref, deep, 0, mix.sampleRate);
    const deepPlaybackMetrics = evaluateFourStemSeparation(
      mix.samples, ref, { ...deep, other: deepPlaybackOther }, 0, mix.sampleRate,
    );
    if (stdMetrics.referenceAlignment.status !== "verified" || deepMetrics.referenceAlignment.status !== "verified"
      || deepPlaybackMetrics.referenceAlignment.status !== "verified") {
      throw new Error(`${passage.id}: references do not have verified alignment; refusing to treat unknown evidence as silence`);
    }
    for (const kind of ["standard", "deep"] as const) {
      const metrics = kind === "standard" ? stdMetrics : deepMetrics;
      for (const issue of metrics.windowChecks.levelIssues) issueSets[kind].add(issueKey(passage.id, issue, "too-quiet-or-level-mismatch"));
      for (const issue of metrics.windowChecks.bleedIssues) issueSets[kind].add(issueKey(passage.id, issue, "rest-bleed"));
      for (const role of ROLES) aggregateSdr[kind][role] = (aggregateSdr[kind][role] ?? 0) + metrics.perStem[role].siSdrDb;
    }
    passages.push({
      id: passage.id, description: passage.description,
      referenceAlignment: stdMetrics.referenceAlignment,
      Standard: { perStem: stdMetrics.perStem, tooQuietOrLevelMismatch: stdMetrics.windowChecks.levelIssues, restBleed: stdMetrics.windowChecks.bleedIssues },
      Deep: {
        perStem: deepMetrics.perStem,
        otherIncludes: deepExtras.guitar || deepExtras.piano ? ["other", ...(deepExtras.guitar ? ["guitar"] : []), ...(deepExtras.piano ? ["piano"] : [])] : ["other"],
        tooQuietOrLevelMismatch: deepMetrics.windowChecks.levelIssues,
        restBleed: deepMetrics.windowChecks.bleedIssues,
      },
      playbackEquivalentInstruments: {
        definition: "the persisted Deep `other` stem only, matching the Library/player `other` swap/Fit target rendered as Instruments; guitar and piano remain separate playback channels",
        siSdr: deepPlaybackMetrics.perStem.other,
        tooQuietOrLevelMismatch: deepPlaybackMetrics.windowChecks.levelIssues.filter((issue) => issue.stem === "other"),
        restBleed: deepPlaybackMetrics.windowChecks.bleedIssues.filter((issue) => issue.stem === "other"),
      },
      fullDeepInstrumentalSum: {
        definition: "Deep `other` residual + separate guitar + piano lanes, evaluated as an aggregate against reference Other",
        sourceLanes: ["other", ...(deepExtras.guitar ? ["guitar"] : []), ...(deepExtras.piano ? ["piano"] : [])],
        siSdr: deepMetrics.perStem.other,
        tooQuietOrLevelMismatch: deepMetrics.windowChecks.levelIssues.filter((issue) => issue.stem === "other"),
        restBleed: deepMetrics.windowChecks.bleedIssues.filter((issue) => issue.stem === "other"),
      },
    });
  }
  const issueDiff = {
    standardOnly: [...issueSets.standard].filter((x) => !issueSets.deep.has(x)),
    deepOnly: [...issueSets.deep].filter((x) => !issueSets.standard.has(x)),
    common: [...issueSets.standard].filter((x) => issueSets.deep.has(x)),
  };
  const sdrAverage = Object.fromEntries(ROLES.map((role) => [role, {
    standardMeanDb: Number((aggregateSdr.standard[role] / passages.length).toFixed(2)),
    deepMeanDb: Number((aggregateSdr.deep[role] / passages.length).toFixed(2)),
    deepMinusStandardDb: Number(((aggregateSdr.deep[role] - aggregateSdr.standard[role]) / passages.length).toFixed(2)),
  }]));
  return {
    schemaVersion: 1,
    status: "measured-bank-comparison",
    inferenceClaim: "None: the supplied banks are scored as-is; inspect provenance to distinguish production inference from synthetic controls.",
    corpus: {
      path: resolve(corpusRoot),
      corpusId: manifest.corpusId,
      sampleRate: manifest.sampleRate,
      passages: manifest.passages.map(({ id, frameCount }) => ({ id, frameCount })),
    },
    banks: {
      standard: { path: resolve(standardRoot), engine: standardBank.engine, modelIdentity: standardBank.modelIdentity, provenance: standardBank.provenance },
      deep: { path: resolve(deepRoot), engine: deepBank.engine, modelIdentity: deepBank.modelIdentity, provenance: deepBank.provenance },
    },
    passages,
    summary: {
      windowIssueCounts: { standard: issueSets.standard.size, deep: issueSets.deep.size },
      issueDifference: issueDiff,
      meanSiSdrByStemAcrossPassages: sdrAverage,
      nextFix: passages.flatMap((passage) => [
        ...passage.Standard.tooQuietOrLevelMismatch.map((x: StemWindowIssue) => ({ model: "Standard", kind: "level", passage: passage.id, ...x })),
        ...passage.Standard.restBleed.map((x: StemWindowIssue) => ({ model: "Standard", kind: "bleed", passage: passage.id, ...x })),
        ...passage.Deep.tooQuietOrLevelMismatch.map((x: StemWindowIssue) => ({ model: "Deep", kind: "level", passage: passage.id, ...x })),
        ...passage.Deep.restBleed.map((x: StemWindowIssue) => ({ model: "Deep", kind: "bleed", passage: passage.id, ...x })),
        ...passage.playbackEquivalentInstruments.tooQuietOrLevelMismatch.map((x: StemWindowIssue) => ({ model: "Deep playback-equivalent Instruments", kind: "level", passage: passage.id, ...x })),
        ...passage.playbackEquivalentInstruments.restBleed.map((x: StemWindowIssue) => ({ model: "Deep playback-equivalent Instruments", kind: "bleed", passage: passage.id, ...x })),
      ]),
    },
  };
}

function planar(stereo: Float32Array): Float32Array[] {
  const left = new Float32Array(stereo.length / 2);
  const right = new Float32Array(stereo.length / 2);
  for (let frame = 0; frame < left.length; frame += 1) {
    left[frame] = stereo[frame * 2]!;
    right[frame] = stereo[frame * 2 + 1]!;
  }
  return [left, right];
}

function interleave(channels: Float32Array[]): Float32Array {
  if (channels.length !== 2 || channels[0]!.length !== channels[1]!.length) throw new Error("Expected aligned planar stereo output");
  const result = new Float32Array(channels[0]!.length * 2);
  for (let frame = 0; frame < channels[0]!.length; frame += 1) {
    result[frame * 2] = channels[0]![frame]!;
    result[frame * 2 + 1] = channels[1]![frame]!;
  }
  return result;
}

/** Run only the production Standard recipe; does not probe or require Deep. */
export async function runStandardBank(corpusRoot: string, outputRoot: string): Promise<void> {
  const corpus = await loadVerifiedCorpus(corpusRoot);
  const [{ demixMdx, findMdxModel, findSeparationRecipe }, { openMdxEngine, verifyModelFile }] = await Promise.all([
    import("../lib/arena/src/lib/waveyard/separation/mdx.ts"),
    import("../lib/arena/src/lib/waveyard/separation/session.ts"),
  ]);
  const recipe = findSeparationRecipe("stems_4");
  if (!recipe) throw new Error("Production Standard recipe stems_4 is unavailable");
  const models = recipe.runs.map((run) => {
    const spec = findMdxModel(run.model);
    if (!spec) throw new Error(`Production Standard model is not registered: ${run.model}`);
    return { run, spec };
  });
  for (const { spec } of models) await verifyModelFile(spec);
  await createFreshDirectory(outputRoot);
  for (const passage of corpus.passages) {
    const mix = await readPcm(join(corpusRoot, passage.id, "mix.wav"));
    if (mix.sampleRate !== passage.sampleRate || mix.samples.length / 2 !== passage.frameCount) {
      throw new Error(`Corpus mix metadata mismatch for ${passage.id}`);
    }
    for (const { run, spec } of models) {
      const engine = await openMdxEngine(spec, { executionProviders: ["cpu"] });
      try {
        const separated = await demixMdx(planar(mix.samples), spec, engine.infer);
        const dir = join(outputRoot, passage.id);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, `${run.stemType}.wav`), encodeWav16(interleave(separated.primary), mix.sampleRate));
      } finally {
        await engine.release();
      }
    }
  }
  await writeBankManifest(outputRoot, corpus, "mdx-stems_4", {
    recipeId: recipe.id,
    models: models.map(({ spec }) => ({ id: spec.id, sha256: spec.sha256 })),
  }, "production inference through demixMdx/openMdxEngine");
}

type DeepDevice = "auto" | "cpu" | "cuda";

function parseDeepDevice(value: string | undefined): DeepDevice {
  if (value === undefined || value === "auto") return "auto";
  if (value === "cpu" || value === "cuda") return value;
  throw new Error("Deep --device must be auto, cpu, or cuda");
}

/** Run only the production Deep engine; does not probe or require Standard. */
export async function runDeepBank(corpusRoot: string, outputRoot: string, requestedDevice: DeepDevice = "auto"): Promise<void> {
  requestedDevice = parseDeepDevice(requestedDevice);
  const corpus = await loadVerifiedCorpus(corpusRoot);
  const { probeDeepEngine, runDeepSeparation } = await import("../lib/arena/src/lib/waveyard/separation/deep.ts");
  const deepStatus = probeDeepEngine({ modelId: "deep_6s", force: true });
  if (!deepStatus.prepared) throw new Error(`Production Deep model is unavailable: ${deepStatus.reason}`);
  await createFreshDirectory(outputRoot);
  const engineOutputRoot = await mkdtemp(join(tmpdir(), "waveyard-deep-bank-"));
  try {
  let modelIdentity: Record<string, unknown> | null = null;
  for (const passage of corpus.passages) {
    const inputPath = join(corpusRoot, passage.id, "mix.wav");
    const outputDirectory = join(engineOutputRoot, passage.id);
    const result = await runDeepSeparation({
      inputPath, outputDirectory, modelId: "deep_6s", requestedDevice, env: process.env,
    });
    if (!result.checkpointSha256) throw new Error("Deep runner did not report the verified checkpoint SHA-256; refusing to label an unidentified bank complete");
    const currentIdentity = {
      modelId: result.model,
      modelName: result.modelName,
      modelVersion: result.modelVersion,
      checkpointSha256: result.checkpointSha256,
      requestedDevice,
      resolvedDevice: result.resolvedDevice,
    };
    if (modelIdentity && JSON.stringify(modelIdentity) !== JSON.stringify(currentIdentity)) {
      throw new Error("Deep checkpoint/model/device identity changed while generating this bank");
    }
    modelIdentity = currentIdentity;
    const dir = join(outputRoot, passage.id);
    await mkdir(dir, { recursive: true });
    for (const role of ["vocals", "drums", "bass", "other", "guitar", "piano"] as const) {
      const stem = result.stems.find((candidate) => candidate.stemType === role);
      if (!stem) throw new Error(`Deep output bank is missing ${role} in ${passage.id}`);
      const decoded = await readPcm(stem.path);
      const source = await readPcm(inputPath);
      const expected = corpus.passages.find((entry) => entry.id === passage.id)!;
      if (decoded.sampleRate !== expected.sampleRate || decoded.samples.length / 2 !== expected.frameCount
        || source.sampleRate !== expected.sampleRate || source.samples.length / 2 !== expected.frameCount) {
        throw new Error(`Production Deep ${role} output is not full-length/aligned for corpus ${corpus.corpusId}/${passage.id}`);
      }
      await writeFile(join(dir, `${role}.wav`), encodeWav16(decoded.samples, decoded.sampleRate));
    }
  }
  await writeBankManifest(outputRoot, corpus, "demucs-deep_6s", modelIdentity ?? {}, "production inference through runDeepSeparation");
  } finally {
    await rm(engineOutputRoot, { recursive: true, force: true });
  }
}

export async function runProductionModels(out: string, deepDevice: DeepDevice = "auto") {
  deepDevice = parseDeepDevice(deepDevice);
  const corpus = join(out, "corpus");
  await writeCorpus(corpus);
  await runStandardBank(corpus, join(out, "standard"));
  await runDeepBank(corpus, join(out, "deep"), deepDevice);
  const report = await compareBanks(corpus, join(out, "standard"), join(out, "deep"));
  await writeFile(join(out, "report.json"), `${JSON.stringify({ ...report, status: "production-inference" }, null, 2)}\n`);
  return report;
}

function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  const options: Record<string, string> = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i];
    if (!key?.startsWith("--") || !rest[i + 1]) throw new Error(`Expected --option VALUE, got ${key ?? "end of arguments"}`);
    options[key.slice(2)] = rest[i + 1]!;
  }
  return { command, options };
}

export async function main(argv = process.argv.slice(2)) {
  const { command, options } = parseArgs(argv);
  if (command === "run-standard") {
    if (!options.corpus || !options["out-bank"]) throw new Error("run-standard requires --corpus and --out-bank");
    const bank = resolve(options["out-bank"]);
    await runStandardBank(resolve(options.corpus), bank);
    console.log(JSON.stringify({ bank, engine: "mdx-stems_4", status: "complete" }, null, 2));
    return;
  }
  if (command === "run-deep") {
    if (!options.corpus || !options["out-bank"]) throw new Error("run-deep requires --corpus and --out-bank");
    const bank = resolve(options["out-bank"]);
    await runDeepBank(resolve(options.corpus), bank, parseDeepDevice(options.device));
    console.log(JSON.stringify({ bank, engine: "demucs-deep_6s", status: "complete" }, null, 2));
    return;
  }
  if (command === "run") {
    const out = resolve(options.out ?? "generated-artifacts/waveyard-standard-deep-production");
    const report = await runProductionModels(out, parseDeepDevice(options.device));
    console.log(JSON.stringify({ output: out, report: join(out, "report.json"), status: report.status }, null, 2));
    return;
  }
  if (command === "demo") {
    const out = resolve(options.out ?? "generated-artifacts/waveyard-standard-deep-demo");
    await createFreshDirectory(out);
    const corpus = join(out, "corpus");
    await writeCorpus(corpus);
    await writeDegradedBanks(out, corpus);
    const report = await compareBanks(corpus, join(out, "standard"), join(out, "deep"));
    await writeFile(join(out, "report.json"), `${JSON.stringify({ ...report, bankProvenance: "deliberately degraded synthetic controls, not model inference" }, null, 2)}\n`);
    console.log(JSON.stringify({ output: out, report: join(out, "report.json"), status: "synthetic-controls-only" }, null, 2));
    return;
  }
  if (command === "generate") {
    const out = resolve(options.out ?? "generated-artifacts/waveyard-standard-deep-corpus");
    await writeCorpus(out);
    console.log(`Generated exact-truth corpus at ${out}`);
    return;
  }
  if (command === "compare") {
    const corpus = resolve(options.corpus ?? "");
    const standard = resolve(options.standard ?? "");
    const deep = resolve(options.deep ?? "");
    if (!options.corpus || !options.standard || !options.deep) throw new Error("compare requires --corpus, --standard and --deep");
    const report = await compareBanks(corpus, standard, deep);
    const output = options.report ? resolve(options.report) : undefined;
    if (output) {
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
    }
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  throw new Error("Usage: waveyard-separation-benchmark.ts generate --out CORPUS_DIR | run-standard --corpus DIR --out-bank BANK_DIR | run-deep --corpus DIR --out-bank BANK_DIR [--device auto|cpu|cuda] | run --out DIR [--device auto|cpu|cuda] | compare --corpus DIR --standard BANK_DIR --deep BANK_DIR [--report FILE] | demo --out DIR");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
