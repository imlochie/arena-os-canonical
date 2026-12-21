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
import { mkdir, readFile, writeFile } from "node:fs/promises";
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

export async function writeCorpus(root: string): Promise<void> {
  await mkdir(root, { recursive: true });
  const manifest = { schemaVersion: 1, sampleRate: SAMPLE_RATE, provenance: "locally generated exact source stems; no downloads", passages: PASSAGES };
  for (const passage of PASSAGES) {
    const directory = join(root, passage.id);
    await mkdir(join(directory, "reference"), { recursive: true });
    const stems = makePassage(passage.id);
    const mix = new Float32Array(stems.bass.length);
    for (const role of ROLES) {
      for (let index = 0; index < mix.length; index += 1) mix[index] += stems[role][index];
      await writeFile(join(directory, "reference", `${role}.wav`), encodeWav16(stems[role], SAMPLE_RATE));
    }
    await writeFile(join(directory, "mix.wav"), encodeWav16(mix, SAMPLE_RATE));
  }
  await writeFile(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

function clone(stems: FourStemSamples): FourStemSamples {
  return Object.fromEntries(ROLES.map((role) => [role, Float32Array.from(stems[role])])) as FourStemSamples;
}

/** Honest negative controls; explicitly synthetic, never presented as model output. */
export async function writeDegradedBanks(root: string): Promise<void> {
  for (const passage of PASSAGES) {
    const truth = makePassage(passage.id);
    const standard = clone(truth);
    const deep = clone(truth);
    if (passage.id === "bass-register-crossover") {
      // Standard keeps the bass shape but loses usable level by 24 dB.
      for (let i = 0; i < standard.bass.length; i += 1) standard.bass[i] *= 10 ** (-24 / 20);
    }
    if (passage.id === "kick-heavy-bass-rest") {
      // A plausible-looking loud bass estimate that fills the rest with kick.
      const drums = truth.drums;
      for (let frame = 2 * SAMPLE_RATE; frame < 4 * SAMPLE_RATE; frame += 1) {
        standard.bass[frame * 2] = drums[frame * 2];
        standard.bass[frame * 2 + 1] = drums[frame * 2 + 1];
      }
    }
    if (passage.id === "vocal-dense-instruments") {
      // Trade: Deep loses vocal level in the dense passage while other roles stay exact.
      for (let frame = 2 * SAMPLE_RATE; frame < 5 * SAMPLE_RATE; frame += 1) {
        deep.vocals[frame * 2] *= 10 ** (-18 / 20);
        deep.vocals[frame * 2 + 1] *= 10 ** (-18 / 20);
      }
    }
    for (const [model, bank] of [["standard", standard], ["deep", deep]] as const) {
      const directory = join(root, model, passage.id);
      await mkdir(directory, { recursive: true });
      for (const role of ROLES) await writeFile(join(directory, `${role}.wav`), encodeWav16(bank[role], SAMPLE_RATE));
    }
  }
}

async function readPcm(path: string): Promise<{ samples: Float32Array; sampleRate: number }> {
  const decoded = decodeWav16(new Uint8Array(await readFile(path)));
  if (!decoded) throw new Error(`Expected a supported stereo PCM WAV: ${path}`);
  return { samples: decoded.samples, sampleRate: decoded.sampleRate };
}

function issueKey(passage: string, issue: StemWindowIssue, kind: string): string {
  return `${passage}:${kind}:${issue.stem}:${issue.startSeconds.toFixed(3)}-${issue.endSeconds.toFixed(3)}`;
}

export async function compareBanks(corpusRoot: string, standardRoot: string, deepRoot: string) {
  const manifest = JSON.parse(await readFile(join(corpusRoot, "manifest.json"), "utf8")) as { schemaVersion: number; sampleRate: number; passages: Passage[] };
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.passages)) throw new Error("Unsupported corpus manifest");
  const passages = [];
  const issueSets = { standard: new Set<string>(), deep: new Set<string>() };
  const aggregateSdr = { standard: {} as Record<string, number>, deep: {} as Record<string, number> };
  for (const passage of manifest.passages) {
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
      try {
        const decoded = await readPcm(join(deepRoot, passage.id, `${extra}.wav`));
        if (decoded.sampleRate !== mix.sampleRate || decoded.samples.length !== mix.samples.length) {
          throw new Error(`${passage.id}/${extra}: Deep lane is not sample-aligned with the full input`);
        }
        deepExtras[extra] = decoded.samples;
        for (let index = 0; index < deep.other.length; index += 1) deep.other[index] += decoded.samples[index]!;
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
      }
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
    input: { corpus: resolve(corpusRoot), standardBank: resolve(standardRoot), deepBank: resolve(deepRoot) },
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

/** Run the production MDX four-model recipe and the production Demucs runner. */
export async function runProductionModels(out: string) {
  const [{ demixMdx, findMdxModel, findSeparationRecipe }, { openMdxEngine, verifyModelFile }, { probeDeepEngine, runDeepSeparation }] = await Promise.all([
    import("../lib/arena/src/lib/waveyard/separation/mdx.ts"),
    import("../lib/arena/src/lib/waveyard/separation/session.ts"),
    import("../lib/arena/src/lib/waveyard/separation/deep.ts"),
  ]);
  const recipe = findSeparationRecipe("stems_4");
  if (!recipe) throw new Error("Production Standard recipe stems_4 is unavailable");
  for (const run of recipe.runs) {
    const spec = findMdxModel(run.model);
    if (!spec) throw new Error(`Production Standard model is not registered: ${run.model}`);
    await verifyModelFile(spec);
  }
  const deepStatus = probeDeepEngine({ modelId: "deep_6s", force: true });
  if (!deepStatus.prepared) throw new Error(`Production Deep model is unavailable: ${deepStatus.reason}`);

  const corpus = join(out, "corpus");
  const standardRoot = join(out, "standard");
  const deepRoot = join(out, "deep");
  await writeCorpus(corpus);
  const inference = { standard: recipe.runs.map((run) => run.model), deep: "deep_6s" as const, deepVersion: deepStatus.demucsVersion };
  for (const passage of PASSAGES) {
    const mixPath = join(corpus, passage.id, "mix.wav");
    const mix = await readPcm(mixPath);
    if (mix.sampleRate !== 44_100) throw new Error("Production separation inputs must be 44.1 kHz");
    const leftRight = planar(mix.samples);
    for (const run of recipe.runs) {
      const spec = findMdxModel(run.model)!;
      const engine = await openMdxEngine(spec, { executionProviders: ["cpu"] });
      try {
        const separated = await demixMdx(leftRight, spec, engine.infer);
        const dir = join(standardRoot, passage.id);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, `${run.stemType}.wav`), encodeWav16(interleave(separated.primary), mix.sampleRate));
      } finally {
        await engine.release();
      }
    }
    const outputDirectory = join(out, "deep-intermediate", passage.id);
    const result = await runDeepSeparation({
      inputPath: mixPath, outputDirectory, modelId: "deep_6s", requestedDevice: "auto", env: process.env,
    });
    const dir = join(deepRoot, passage.id);
    await mkdir(dir, { recursive: true });
    for (const role of ["vocals", "drums", "bass", "other", "guitar", "piano"] as const) {
      const stem = result.stems.find((candidate) => candidate.stemType === role);
      if (!stem) throw new Error(`Deep output bank is missing ${role} in ${passage.id}`);
      const decoded = await readPcm(stem.path);
      if (decoded.sampleRate !== mix.sampleRate || decoded.samples.length !== mix.samples.length) {
        throw new Error(`Production Deep ${role} output is not full-length/aligned for ${passage.id}`);
      }
      await writeFile(join(dir, `${role}.wav`), encodeWav16(decoded.samples, decoded.sampleRate));
    }
  }
  const report = await compareBanks(corpus, standardRoot, deepRoot);
  const result = {
    ...report,
    status: "production-inference",
    inferenceClaim: "Production inference run: MDX stems_4 recipe and Deep htdemucs_6s via the repository runners.",
    modelProvenance: inference,
  };
  await writeFile(join(out, "report.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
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
  if (command === "run") {
    const out = resolve(options.out ?? "generated-artifacts/waveyard-standard-deep-production");
    const report = await runProductionModels(out);
    console.log(JSON.stringify({ output: out, report: join(out, "report.json"), status: report.status }, null, 2));
    return;
  }
  if (command === "demo") {
    const out = resolve(options.out ?? "generated-artifacts/waveyard-standard-deep-demo");
    const corpus = join(out, "corpus");
    await writeCorpus(corpus);
    await writeDegradedBanks(out);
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
  throw new Error("Usage: waveyard-separation-benchmark.ts run --out DIR | demo --out DIR | generate --out CORPUS_DIR | compare --corpus DIR --standard BANK_DIR --deep BANK_DIR [--report FILE]");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
