/**
 * Waveyard real-audio acceptance benchmark.
 *
 * Takes pairs of real, legally usable recordings (CC0 corpus, see
 * `waveyard-real-audio-corpus.ts`), runs them through the *production* analysis
 * and planning path, and records what the engine actually decided. This is the
 * evidence layer the mashup-generation directive asks for; it is measured
 * behaviour, not a quality claim. No listening test is performed here and none
 * may be inferred from the output (listener count is N=0).
 *
 * Synthetic fixtures are used elsewhere as regressions. They must never be
 * presented as musical evidence, which is why this script refuses to run
 * without real audio.
 *
 * Usage:
 *   tsx scripts/waveyard-real-audio-acceptance.ts
 *   tsx scripts/waveyard-real-audio-acceptance.ts --out report.json
 *
 * Requires ARENA_FFMPEG_PATH and a populated corpus
 * (`tsx scripts/waveyard-real-audio-corpus.ts` first).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { analysePcm } from "../lib/arena/src/lib/waveyard/worker-local/analysis-engine";
import {
  planMashup,
  type MashupSourceProfile,
} from "../lib/arena/src/lib/waveyard/studio/mashup";
import {
  trustedAnalysisBpm,
  hasReliableMixingConfidence,
} from "../lib/arena/src/lib/waveyard/types/analysis-confidence";
import {
  verifyWaveyardRealAudioCorpusCache,
  type CorpusManifest,
} from "./waveyard-real-audio-corpus.ts";
import { getWaveyardQualityRevision } from "./waveyard-quality-revision.ts";

const here = dirname(fileURLToPath(import.meta.url));
const corpusDirectory = resolve(here, "..", "generated-artifacts", "waveyard-real-audio");
const ANALYSIS_RATE = 22_050;

/** Real mixed source files prove executable robustness only. They have
 * neither isolated-stem truth nor a listening verdict, so quality always
 * abstains here regardless of how many planner candidates are returned. */
export function realAudioQualityAssessment() {
  return { status: "abstain" as const, reason: "Pinned full mixes have no verified stem or musical-quality ground truth and no listener verdict; decode, analysis and planner robustness only." };
}

export function verifyPinnedCorpusBytes(track: { file: string; bytes: number; sha256: string }, bytes: Uint8Array): string {
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (bytes.byteLength !== track.bytes || digest !== track.sha256) {
    throw new Error(`Pinned corpus input ${track.file} does not match its pinned size and SHA-256.`);
  }
  return digest;
}

type TrackAnalysis = ReturnType<typeof analysePcm> & {
  file: string;
  durationMs: number;
  sourceSha256: string;
  title: string;
  creator: string;
  itemUrl: string;
};

function decode(file: string, ffmpeg: string): Float32Array {
  const stdout = execFileSync(
    ffmpeg,
    ["-v", "error", "-i", join(corpusDirectory, file), "-ac", "1", "-ar", String(ANALYSIS_RATE), "-f", "f32le", "-"],
    { maxBuffer: 1 << 30 },
  );
  return new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4);
}

export function profileFor(role: "vocals" | "instrumental", analysis: TrackAnalysis): MashupSourceProfile {
  return {
    role,
    bpm: analysis.bpm,
    bpmConfidence: analysis.bpmConfidence,
    bpmCandidates: analysis.bpmCandidates,
    musicalKey: analysis.musicalKey,
    keyConfidence: analysis.keyConfidence,
    beatGridMs: analysis.beatGridMs,
    beatConfidence: analysis.beatConfidence,
    downbeatGridMs: analysis.downbeatGridMs,
    downbeatConfidence: analysis.downbeatConfidence,
    durationMs: analysis.durationMs,
    // The analysis engine does not produce independently verified semantic
    // sections. Keep structure unavailable rather than inventing verse/chorus
    // labels from arbitrary duration fractions in a real-audio acceptance run.
    sections: [],
  };
}

export function describeAnalysis(analysis: TrackAnalysis) {
  return {
    file: analysis.file,
    sourceSha256: analysis.sourceSha256,
    title: analysis.title,
    creator: analysis.creator,
    itemUrl: analysis.itemUrl,
    durationSeconds: Math.round(analysis.durationMs / 100) / 10,
    bpm: analysis.bpm,
    bpmConfidence: analysis.bpmConfidence,
    bpmCandidates: analysis.bpmCandidates,
    bpmTrusted: trustedAnalysisBpm(analysis.bpm, analysis.bpmConfidence) !== null,
    musicalKey: analysis.musicalKey,
    keyConfidence: analysis.keyConfidence,
    keyTrusted: hasReliableMixingConfidence(analysis.keyConfidence),
    beatGridBeats: analysis.beatGridMs?.length ?? 0,
    beatConfidence: analysis.beatConfidence,
    downbeatGridBeats: analysis.downbeatGridMs?.length ?? 0,
    downbeatConfidence: analysis.downbeatConfidence,
    semanticSections: {
      status: "not-produced",
      count: 0,
      reason: "The production analysis engine does not emit verified semantic section labels.",
    },
  };
}

async function main(): Promise<void> {
  const projectRoot = resolve(here, "..");
  const candidate = getWaveyardQualityRevision(projectRoot);
  const generatedAt = new Date().toISOString();
  const ffmpeg = process.env.ARENA_FFMPEG_PATH;
  if (!ffmpeg) {
    console.error("ARENA_FFMPEG_PATH must point at an ffmpeg binary.");
    process.exit(1);
  }
  const manifestPath = join(here, "fixtures", "waveyard-real-audio", "corpus.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  const corpusVerification = verifyWaveyardRealAudioCorpusCache();
  if (!corpusVerification.ok) {
    console.error("Pinned corpus verification failed:");
    for (const failure of corpusVerification.failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  if (!existsSync(corpusDirectory) || manifest.tracks.some((track) => !existsSync(join(corpusDirectory, track.file)))) {
    console.error("Corpus is not populated. Run: tsx scripts/waveyard-real-audio-corpus.ts");
    process.exit(1);
  }

  const analyses = new Map<string, TrackAnalysis>();
  for (const track of manifest.tracks) {
    // Bind the measured PCM to the exact verified recording and its
    // provenance, not only to a filename in the report. Recheck after decode.
    const sourcePath = join(corpusDirectory, track.file);
    const sourceSha256 = verifyPinnedCorpusBytes(track, readFileSync(sourcePath));
    const pcm = decode(track.file, ffmpeg);
    verifyPinnedCorpusBytes(track, readFileSync(sourcePath));
    const analysis = analysePcm(pcm);
    analyses.set(track.file, {
      ...analysis,
      file: track.file,
      sourceSha256,
      title: track.title,
      creator: track.creator,
      itemUrl: track.sourceUrl,
      durationMs: Math.round((pcm.length / ANALYSIS_RATE) * 1000),
    });
  }

  const files = [...analyses.keys()].sort();
  const pairs: Array<Record<string, unknown>> = [];
  for (const vocalsFile of files) {
    for (const bedFile of files) {
      if (vocalsFile === bedFile) continue;
      const vocals = analyses.get(vocalsFile)!;
      const bed = analyses.get(bedFile)!;
      const result = planMashup(profileFor("vocals", vocals), profileFor("instrumental", bed));
      const trustedVocals = trustedAnalysisBpm(vocals.bpm, vocals.bpmConfidence);
      const trustedBed = trustedAnalysisBpm(bed.bpm, bed.bpmConfidence);
      pairs.push({
        vocals: vocalsFile,
        bed: bedFile,
        ok: result.ok,
        reason: result.ok ? undefined : result.reason,
        // What the engine decided, not what it would ideally decide.
        masterBpm: result.ok ? result.plan.masterBpm : undefined,
        stretchRatio: result.ok ? result.plan.vocalsStretchRatio : undefined,
        pitchSemitones: result.ok ? result.plan.vocalsPitchSemitones : undefined,
        keyRelationship: result.ok ? result.plan.keyRelationship : undefined,
        segments: result.ok ? result.plan.segments.length : undefined,
        arrangement: result.ok ? Boolean(result.plan.arrangement) : undefined,
        outputSeconds: result.ok ? Math.round(result.plan.durationMs / 100) / 10 : undefined,
        bothTemposTrusted: trustedVocals !== null && trustedBed !== null,
        octaveResolutionExplained: result.ok
          ? result.plan.rationale.some((line) => /octave resolved from the pulse family/i.test(line))
          : undefined,
        octaveAmbiguous: result.ok
          ? result.plan.warnings.some((line) => /octave is ambiguous/i.test(line))
          : undefined,
        warnings: result.ok ? result.plan.warnings.length : undefined,
      });
    }
  }

  const planned = pairs.filter((pair) => pair.ok);
  const report = {
    candidateRevision: candidate.revision,
    generatedAt,
    evidence: "hash- and rights-verified CC0 full mixes through production analysis and planning; robustness evidence only, NOT separation or musical-quality proof",
    listeners: 0,
    synthetic: false,
    qualityAssessment: realAudioQualityAssessment(),
    scope: {
      input: "Full-mix recordings, not verified stems.",
      plannerSlots: "The planner's vocal/bed inputs are test slots only; the source recordings do not establish those roles.",
      covers: ["decode", "analysis", "mashup planning"],
      doesNotCover: ["local separation", "live swap or restore", "Studio render", "export", "musical quality"],
    },
    corpus: {
      ...corpusVerification.source,
      license: manifest.license,
      groundTruth: manifest.groundTruth,
      provenanceVerified: corpusVerification.provenanceVerified,
      tracks: corpusVerification.tracks,
    },
    analysis: [...analyses.values()].map(describeAnalysis),
    summary: {
      tracks: files.length,
      pairs: pairs.length,
      planned: planned.length,
      refused: pairs.length - planned.length,
      tracksWithTrustedTempo: [...analyses.values()]
        .filter((analysis) => trustedAnalysisBpm(analysis.bpm, analysis.bpmConfidence) !== null).length,
      tracksWithTrustedKey: [...analyses.values()]
        .filter((analysis) => hasReliableMixingConfidence(analysis.keyConfidence)).length,
      pairsWithOctaveResolution: planned.filter((pair) => pair.octaveResolutionExplained).length,
      pairsWithOctaveAmbiguity: planned.filter((pair) => pair.octaveAmbiguous).length,
      distinctReportedKeys: [...new Set([...analyses.values()].map((analysis) => analysis.musicalKey))].length,
      stretchRatios: planned.map((pair) => pair.stretchRatio as number).sort((left, right) => left - right),
    },
    pairs,
  };

  console.log(JSON.stringify(report.summary, null, 2));
  console.log("\nAnalysis:");
  for (const row of report.analysis) {
    console.log(
      `  ${row.file.padEnd(30)} ${String(row.bpm ?? "-").padStart(7)} BPM `
      + `(conf ${row.bpmConfidence ?? "-"}, trusted ${row.bpmTrusted})  `
      + `${row.musicalKey ?? "-"} (conf ${row.keyConfidence ?? "-"}, trusted ${row.keyTrusted})`,
    );
  }

  const outIndex = process.argv.indexOf("--out");
  if (outIndex !== -1 && process.argv[outIndex + 1]) {
    const generatedRoot = resolve(projectRoot, "generated-artifacts");
    const destination = resolve(projectRoot, process.argv[outIndex + 1]!);
    const relativeOutput = relative(generatedRoot, destination);
    if (!relativeOutput || relativeOutput === ".." || relativeOutput.startsWith(`..${sep}`)) {
      throw new Error("Acceptance reports must be written under generated-artifacts/.");
    }
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, JSON.stringify(report, null, 2));
    console.log(`\nWrote ${destination}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  await main();
}
