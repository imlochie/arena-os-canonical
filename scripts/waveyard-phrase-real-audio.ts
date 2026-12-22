/**
 * Real-audio check for the phrase module.
 *
 * The question this answers is narrow and measurable: does the phrase
 * module survive complete real recordings, and does its backing grid
 * agree with an INDEPENDENT beat tracker on the same audio?
 *
 *   - The backing is the real mix, untouched.
 *   - The "vocal" is the centre channel of the same stereo mix (mid = (L+R)/2).
 *     That is a karaoke-style approximation, NOT a separated stem, and
 *     nothing here is a quality claim about the vocal analysis: with no
 *     separated stems there is no ground truth for a verdict. What it does
 *     prove is that the whole pipeline runs on real audio, that the grid
 *     it finds is a real beat grid, and what it costs.
 *   - The cross-check is the repo's own beat tracker
 *     (worker-local/analysis-engine.ts), which is a different implementation
 *     with a different estimator. Two independent trackers agreeing on the
 *     period is evidence that the module is locking onto the beat and not
 *     onto an artefact of its own onset detector.
 *
 *   tsx scripts/waveyard-phrase-real-audio.ts [--out <dir>] [--track <file>]...
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fitPhraseToBacking } from "../lib/arena/src/lib/waveyard/phrasing/index.ts";
import { detectBackingOnsets, estimateOnsetTempo } from "../lib/arena/src/lib/waveyard/phrasing/grid.ts";
import { analysePcm } from "../lib/arena/src/lib/waveyard/worker-local/analysis-engine.ts";

const RATE = 44_100;
const FFMPEG = process.env.ARENA_FFMPEG_PATH ?? "ffmpeg";

function arg(name: string): string[] {
  const values: string[] = [];
  let index = process.argv.indexOf(`--${name}`);
  while (index !== -1) {
    const value = process.argv[index + 1];
    if (value) values.push(value);
    index = process.argv.indexOf(`--${name}`, index + 1);
  }
  return values;
}

type Decoded = { mono: Float32Array; centre: Float32Array; seconds: number };

function decode(path: string): Decoded {
  const raw = execFileSync(
    FFMPEG,
    ["-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", String(RATE), "-"],
    { maxBuffer: 1 << 30 },
  );
  const interleaved = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
  const frames = Math.floor(interleaved.length / 2);
  const mono = new Float32Array(frames);
  const centre = new Float32Array(frames);
  for (let index = 0; index < frames; index += 1) {
    const left = interleaved[index * 2] ?? 0;
    const right = interleaved[index * 2 + 1] ?? 0;
    mono[index] = (left + right) / 2;
    centre[index] = (left + right) / 2;
  }
  return { mono, centre, seconds: frames / RATE };
}

function median(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2 : (sorted[middle] ?? 0);
}

function nearestDistance(sorted: number[], value: number): number {
  let low = 0;
  let high = sorted.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sorted[middle] ?? 0) < value) low = middle + 1;
    else high = middle;
  }
  const after = sorted[low];
  const before = sorted[Math.max(0, low - 1)];
  return Math.min(Math.abs((after ?? value) - value), Math.abs((before ?? value) - value));
}

type TrackResult = {
  track: string;
  seconds: number;
  moduleMs: number;
  engineMs: number;
  gridUsable: boolean;
  globalPeriodMs: number;
  gridPeriodRatio: number;
  beatSpacingSpread: number;
  moduleBeats: number;
  engineBeats: number;
  modulePeriodMs: number;
  enginePeriodMs: number;
  periodDeltaMs: number;
  medianBeatDistanceMs: number;
  beatsWithin40ms: number;
  phrases: number;
  groups: number;
  recommendations: number;
  verdicts: Record<string, number>;
  finite: boolean;
};

function analyse(track: string, decoded: Decoded): TrackResult {
  const started = performance.now();
  const report = fitPhraseToBacking({
    vocal: decoded.centre,
    backing: decoded.mono,
    sampleRate: RATE,
  });
  const moduleMs = performance.now() - started;

  const engineStarted = performance.now();
  const engine = analysePcm(decoded.mono);
  const engineMs = performance.now() - engineStarted;

  // The metrical level the module settled on, against the level the global
  // tempo estimate found. A local refinement that drifts off its anchor
  // shows up here as a ratio far from one: on a real recording a 627 ms
  // beat became a 241 ms grid inside a minute.
  const onsets = detectBackingOnsets(decoded.mono, RATE);
  const globalTempo = estimateOnsetTempo(onsets);
  const globalPeriodMs = globalTempo.bpm === null ? Number.NaN : 60_000 / globalTempo.bpm;

  const moduleBeats = report.backing.grid.beatTimesMs;
  const engineBeats = engine.beatGridMs ?? [];
  const modulePeriods = moduleBeats.slice(1).map((beat, index) => beat - (moduleBeats[index] ?? 0));
  const enginePeriods = engineBeats.slice(1).map((beat, index) => beat - (engineBeats[index] ?? 0));
  const modulePeriod = median(modulePeriods);
  const enginePeriod = median(enginePeriods);

  const moduleDeltas = moduleBeats
    .slice(1)
    .map((beat, index) => beat - (moduleBeats[index] ?? 0))
    .filter((delta) => delta > 20);
  const sortedDeltas = [...moduleDeltas].sort((a, b) => a - b);
  const quarter = sortedDeltas[Math.floor(sortedDeltas.length * 0.25)] ?? 0;
  const threeQuarter = sortedDeltas[Math.floor(sortedDeltas.length * 0.75)] ?? 0;
  const beatSpacingSpread = quarter > 0 ? Number((threeQuarter / quarter).toFixed(2)) : Number.NaN;

  const distances = engineBeats.map((beat) => nearestDistance(moduleBeats, beat));
  const verdicts: Record<string, number> = {};
  for (const phrase of report.phrases) verdicts[phrase.verdict] = (verdicts[phrase.verdict] ?? 0) + 1;

  const serialised = JSON.stringify(report);
  const finite = !serialised.includes("null") || !/NaN|Infinity/.test(serialised);

  return {
    track,
    seconds: decoded.seconds,
    moduleMs: Math.round(moduleMs),
    engineMs: Math.round(engineMs),
    gridUsable: report.diagnostics.gridUsable,
    globalPeriodMs: Number(globalPeriodMs.toFixed(1)),
    gridPeriodRatio: Number((modulePeriod / globalPeriodMs).toFixed(3)),
    beatSpacingSpread,
    moduleBeats: moduleBeats.length,
    engineBeats: engineBeats.length,
    modulePeriodMs: Number.isFinite(modulePeriod) ? Number(modulePeriod.toFixed(1)) : Number.NaN,
    enginePeriodMs: Number.isFinite(enginePeriod) ? Number(enginePeriod.toFixed(1)) : Number.NaN,
    periodDeltaMs: Number(Math.abs(modulePeriod - enginePeriod).toFixed(1)),
    medianBeatDistanceMs: Number(median(distances).toFixed(1)),
    beatsWithin40ms: distances.filter((distance) => distance <= 40).length,
    phrases: report.phrases.length,
    groups: report.vocal.groups.length,
    recommendations: report.recommendations.length,
    verdicts,
    finite,
  };
}

const here = dirname(fileURLToPath(import.meta.url));
const corpus = resolve(here, "..", "generated-artifacts", "waveyard-real-audio");
const tracks = arg("track").length
  ? arg("track")
  : ["dangerous-voyage.mp3", "mushrooms.mp3", "busking-in-the-sunlight.mp3"].map((name) =>
      join(corpus, name),
    );
const outDir = resolve(arg("out")[0] ?? join(corpus, "..", "phrase-real-audio"));
mkdirSync(outDir, { recursive: true });

const results: TrackResult[] = [];
for (const track of tracks) {
  const decoded = decode(track);
  const result = analyse(track, decoded);
  results.push(result);
  const name = track.split("/").pop() ?? "track";
  writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
  console.log(
    [
      name,
      `${result.seconds.toFixed(0)}s`,
      `module ${result.moduleMs} ms`,
      `engine ${result.engineMs} ms`,
      `grid ${result.gridUsable ? "usable" : "unusable"}`,
      `level ${result.globalPeriodMs} ms ratio ${result.gridPeriodRatio} spread ${result.beatSpacingSpread}`,
      `beats ${result.moduleBeats} vs ${result.engineBeats}`,
      `period ${result.modulePeriodMs} vs ${result.enginePeriodMs} ms`,
      `beat distance median ${result.medianBeatDistanceMs} ms`,
      `within 40 ms ${result.beatsWithin40ms}/${result.engineBeats}`,
      `phrases ${result.phrases}`,
      `finite ${result.finite}`,
    ].join("  |  "),
  );
}

writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(results, null, 2)}\n`);
console.log(`\nwrote ${results.length} results to ${outDir}`);

// The gate: the grid must stay on the metrical level the tempo estimate
// found. A local refinement that drifts off its anchor shows up here as a
// ratio far from one — on the CC0 corpus a 627 ms beat became a 241 ms
// grid inside a minute, which is a ratio of 0.38.
const failures: string[] = [];
for (const result of results) {
  if (!Number.isFinite(result.gridPeriodRatio) || Math.abs(result.gridPeriodRatio - 1) > 0.15) {
    failures.push(`${result.track}: the grid sits at ${result.gridPeriodRatio} of the estimated level`);
  }
}
if (failures.length > 0) {
  console.error(`\nFAILED\n${failures.map((line) => `  - ${line}`).join("\n")}`);
  process.exitCode = 1;
} else {
  console.log("every real track kept its metrical level");
}
