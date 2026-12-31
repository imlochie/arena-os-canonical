import { sectionMeasurementGrid, type SectionClockCarrier } from "../types/section-clock-witness";
import type { SourceSection } from "../types/source-sections";
import { DRUM_LEVEL_CELLS_PER_BEAT } from "../types/passage-compatibility";
import { measuredDrumBeatLevels } from "./recipient-drum-rests";

type Run = { startMs: number; endMs: number; confidence: number };
type Part = SectionClockCarrier & {
  sections: SourceSection[] | null;
  voicedPhraseIntervals: Run[] | null;
};
type Clock = {
  bpm: number | null;
  beatGridMs: number[] | null;
  beatConfidence?: number | null;
  confidence?: number | null;
};
type Point = { level: number; pitch: number[]; pitchMask: number; hasStrongPitch: boolean };

function tonePoint(level: number, pitch: number[]): Point {
  let pitchMask = 0;
  for (let i = 0; i < 12; i++) {
    if (!(pitch[i]! < 32)) pitchMask |= 1 << i;
  }
  return { level, pitch, pitchMask, hasStrongPitch: !(Math.max(...pitch) < 64) };
}

// Same interval weights as the dense scorer: one table lookup per active pair.
const FIT_INTERVAL = [1, -1, 0, 1, 1, 1, -1, 1, 1, 1, 0, -1];
type Beat = Partial<Record<string, Point>>;

/** The exact saved route that will play beside a new fitted stem. */
export type FittedBacking = {
  role: "bass" | "other" | "vocals";
  startsAtMs?: number;
  stemAssetId: string;
  part: Part;
  clock: Clock;
  offsetMs: number;
  stretch: number;
  shift: number;
  /** Current automatic trim on this route, before the user fader. */
  levelGain?: number;
};
/** Exact saved drum route; rhythm evidence stays out of pitch scoring. */
export type FittedDrumBacking = {
  part: Part;
  originalAssetId: string;
  stemAssetId: string;
  offsetMs: number;
  stretch: number;
  startsAtMs: number;
};
export type LivePassage = {
  fromMs: number;
  entryMs: number;
  donorMs: number;
  offsetMs: number;
  stretch: number;
  shift: number;
  maxDriftMs: number;
  activeBeats: number;
  consonance: number;
  clash: number;
  rhythm: number;
  drumAccentFit: number | null;
  drumContinuationDropout?: true;
  bassContinuationDropout?: true;
  tonalContinuationClash?: true;
  instrumentContinuationVerified?: true;
  bassMovementFit: number | null;
  vocalBalanceFit?: number;
};

/** Only compare pitch on the exact saved take. Recheck the full fit first,
 * then pin both timestamps; a later phrase is a different musical decision. */
export function sameVocalTakePitch(
  matches: readonly LivePassage[], cueMs: number,
  saved: { anchor: number; entry: number; shift: number },
): number | null {
  for (const match of matches) {
    if (match.shift === saved.shift || match.entryMs - cueMs <= 800) continue;
    const anchor = Math.max(cueMs, match.fromMs + 15, match.entryMs - 200);
    if (Math.abs(anchor - saved.anchor) > .001) continue;
    if (Math.round((anchor + match.offsetMs) / match.stretch) === saved.entry) return match.shift;
  }
  return null;
}

/** A paused cue suggestion only: replay the actual role fit at a bounded
 * set of seekable whole seconds. It never moves the clock or saves a route. */
export function suggestLaterInstrumentCueMs(
  nowMs: number, durationMs: number, leadBpm: number | null,
  fitsAt: (cueMs: number) => boolean,
): number | null {
  if (!Number.isFinite(nowMs) || nowMs < 0 || !Number.isFinite(durationMs)
    || leadBpm === null || !Number.isFinite(leadBpm) || leadBpm <= 0) return null;
  const hop = Math.max(2, Math.round(240 / leadBpm)) * 1000;
  const stop = Math.min(durationMs, nowMs + 60_000);
  for (let cue = (Math.floor(nowMs / 1000) + 1) * 1000; cue < stop; cue += hop) {
    if (fitsAt(cue)) return cue;
  }
  return null;
}

// Quantized BPM estimates can fall in adjacent bins even at the same
// speed. Verify each complete pulse train independently of beat zero.
function stablePulseMs(grid: readonly number[], bpm: number): number | null {
  if (grid.length < 33) return null;
  const center = (grid.length - 1) / 2;
  let numerator = 0, denominator = 0;
  for (const [i, beat] of grid.entries()) {
    if (!Number.isFinite(beat) || beat < 0 || (i && beat <= grid[i - 1]!)) return null;
    numerator += (i - center) * beat;
    denominator += (i - center) ** 2;
  }
  const period = numerator / denominator;
  if (!Number.isFinite(period) || Math.abs(period * bpm / 60_000 - 1) > 0.015) return null;
  let min = Infinity, max = -Infinity;
  for (const [i, beat] of grid.entries()) {
    const residual = beat - period * i;
    min = Math.min(min, residual);
    max = Math.max(max, residual);
  }
  return max - min <= Math.min(30, period / 16) ? period : null;
}

// Require less than 20 ms of accumulated drift across the shorter song.
// This resolves speed only. Phrase and phase checks still have to pass.
export function shareStablePulse(lead: readonly number[], donor: readonly number[], leadBpm: number, donorBpm: number) {
  if (Math.abs(donorBpm / leadBpm - 1) > 0.015) return false;
  const a = stablePulseMs(lead, leadBpm);
  const b = stablePulseMs(donor, donorBpm);
  return a !== null && b !== null && Math.abs(a - b) * (Math.min(lead.length, donor.length) - 1) < 20;
}

function validClock(clock: Clock) {
  return (
    clock.bpm &&
    clock.bpm >= 40 &&
    clock.bpm <= 300 &&
    clock.beatGridMs &&
    clock.beatGridMs.length > 16 &&
    clock.beatGridMs.every((v, i, grid) => Number.isFinite(v) && v >= 0 && (!i || v > grid[i - 1]!)) &&
    [clock.confidence, clock.beatConfidence].every((v) => typeof v === "number" && v >= 0.5 && v <= 1)
  );
}

// Project the measured source intervals onto the actual selected playback clock.
// An isolated percussion pulse can have a different beat count from the source.
function project(part: Part, grid: number[], selectedAsset?: string, measuredDrums?: Set<number>, bassLevels?: Map<number, number>, otherLevels?: Map<number, number>) {
  const timeline: Beat[] = Array.from({ length: grid.length }, () => ({}));
  const source = sectionMeasurementGrid(part);
  if (!source) return timeline;
  let i = 0;
  for (const s of part.sections ?? []) {
    const f = s.passageFingerprint;
    if (
      !f ||
      !s.sourceChecksumSha256 ||
      f.sourceChecksumSha256 !== s.sourceChecksumSha256 ||
      f.startBeatIndex !== s.startBeatIndex ||
      f.endBeatIndex !== s.endBeatIndex ||
      f.stemActivity.status !== "measured"
    )
      continue;
    for (let j = s.startBeatIndex; j < s.endBeatIndex; j++) {
      const end = source[j + 1];
      if (end === undefined) continue;
      while (i + 1 < grid.length && (grid[i]! + grid[i + 1]!) / 2 < end) {
        if ((grid[i]! + grid[i + 1]!) / 2 >= source[j]!) {
          for (const stem of f.stemActivity.value) {
            if (selectedAsset && selectedAsset !== stem.stemAssetId) continue;
            const row = stem.beatTones?.[j - s.startBeatIndex];
            if (bassLevels && stem.stemType === "bass") {
              const db = stem.bassBeatRmsDb?.[j - s.startBeatIndex] ?? row?.[0];
              if (typeof db === "number" && Number.isFinite(db)) bassLevels.set(i, db);
            }
            if (otherLevels && stem.stemType === "other") {
              const db = stem.otherBeatRmsDb ? stem.otherBeatRmsDb[j - s.startBeatIndex] : row?.[0];
              if (typeof db === "number" && Number.isFinite(db)) otherLevels.set(i, db);
            }
            // A measured quiet beat is different from a missing fingerprint.
            if (stem.stemType === "drums" && row !== undefined) measuredDrums?.add(i);
            if (!row || row[0]! < -50) continue;
            timeline[i]![stem.stemType] = tonePoint(row[0]!, row.slice(1));
          }
        }
        i++;
      }
    }
  }
  return timeline;
}

/** Compare the two performances of one part at the saved cue. The
 * recipient fader stays independent and restoration is always unity. */
export function fittedLevelGain(
  host: Part, guest: Part, grid: number[], role: string, originalId: string,
  donorId: string, atMs: number, offsetMs: number, stretch: number,
): number {
  if (!originalId || !donorId || !Number.isFinite(atMs) || !Number.isFinite(offsetMs)
    || !(stretch >= .8 && stretch <= 1.25) || grid.length < 17) return 1;
  const start = nearest(grid, atMs);
  const beats = grid.slice(start, start + 17);
  if (beats.length !== 17 || beats.some((ms, i) => !Number.isFinite(ms) || (i && ms <= beats[i-1]!))) return 1;
  const before = project(host, beats, originalId);
  const after = project(guest, beats.map(ms => (ms + offsetMs) / stretch), donorId);
  const gains: number[] = [];
  const halves = [0, 0];
  for (let i = 0; i < 16; i++) {
    const original = before[i]?.[role]?.level;
    const replacement = after[i]?.[role]?.level;
    if (original == null || replacement == null || !Number.isFinite(original - replacement)) continue;
    gains.push(original - replacement);
    halves[i >> 3]!++;
  }
  if (gains.length < 8 || halves.some(count => count < 3)) return 1;
  gains.sort((a, b) => a - b);
  const median = (gains[Math.floor((gains.length - 1) / 2)]! + gains[gains.length >> 1]!) / 2;
  // Avoid amplifying leakage or flattening a deliberate change in dynamics.
  if (Math.abs(median) < 1.5 || gains.filter(db => Math.abs(db - median) <= 4).length < gains.length * .6) return 1;
  return 10 ** (Math.max(-4, Math.min(2, median)) / 20);
}

function nearest(grid: number[], t: number) {
  let lo = 0,
    hi = grid.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (grid[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  return lo && t - grid[lo - 1]! < grid[lo]! - t ? lo - 1 : lo;
}

function phrases(part: Part, grid: number[], period: number) {
  const runs = part.voicedPhraseIntervals ?? [];
  return runs.flatMap((run, i) => {
    if (!(
      run.confidence >= 0.8 &&
      run.confidence <= 1 &&
      run.endMs - run.startMs >= period * 3 &&
      run.startMs - (runs[i - 1]?.endMs ?? 0) >= period / 2
    ))
      return [];
    const at = nearest(grid, run.startMs);
    const pickup = run.startMs - grid[at]!;
    return Math.abs(pickup) <= period * 3 / 8 ? [{ at, pickup, rest: runs[i - 1]?.endMs ?? 0, endMs: run.endMs }] : [];
  });
}

// Count clean unisons, thirds, fourths, fifths and sixths separately from
// semitones and tritones. A passing tone cannot compensate for a held clash.
function harmonicFit(voice: Point, bed: Point[], shift: number) {
  if (!bed.length || !voice.hasStrongPitch) return null;
  let good = 0,
    bad = 0,
    total = 0;
  for (const part of bed) {
    // Clear the lowest set bit each time to keep the dense loop's order.
    for (let voiceBins = voice.pitchMask; voiceBins; voiceBins &= voiceBins - 1) {
      const a = 31 - Math.clz32(voiceBins & -voiceBins);
      for (let bedBins = part.pitchMask; bedBins; bedBins &= bedBins - 1) {
        const b = 31 - Math.clz32(bedBins & -bedBins);
        const w = voice.pitch[a]! * part.pitch[b]!;
        const interval = FIT_INTERVAL[(a + shift - b + 24) % 12];
        if (interval === 1) good += w;
        if (interval === -1) bad += w;
        total += w;
      }
    }
  }
  return total ? { good: good / total, bad: bad / total } : null;
}

// Compare the strong/weak beat contour independently of average loudness.
// Flat or thin measurements do not provide accent evidence.
function drumAccentFit(beats: ReadonlyArray<{ beat: number; host: number; donor: number }>) {
  if (beats.length < 12 || beats.filter((x) => x.beat < 8).length < 5
    || beats.filter((x) => x.beat >= 8).length < 5) return null;
  const mean = (role: "host" | "donor") => beats.reduce((sum, x) => sum + x[role], 0) / beats.length;
  const hostMean = mean("host"), donorMean = mean("donor");
  let hostPower = 0, donorPower = 0, overlap = 0;
  for (const beat of beats) {
    const host = beat.host - hostMean, donor = beat.donor - donorMean;
    hostPower += host * host;
    donorPower += donor * donor;
    overlap += host * donor;
  }
  if (Math.min(hostPower, donorPower) < 4 * beats.length) return null;
  return Math.max(-1, Math.min(1, overlap / Math.sqrt(hostPower * donorPower)));
}

// Look one phrase beyond the entry. Missing measurements and a shared
// break are neutral; penalize a verified donor-only dropout, not a guess.
function drumContinuationDrops(
  host: Beat[], donor: Beat[], measured: ReadonlySet<number>, u: number, v: number,
) {
  let missing = 0;
  for (let k = 16; k < 32 && u + k < host.length && v + k < donor.length; k++) {
    missing = host[u + k]?.drums && measured.has(v + k) && !donor[v + k]?.drums
      ? missing + 1 : 0;
    if (missing >= 4) return true;
  }
  return false;
}

// A clean entrance is not enough when the next chord changes. Look for
// sustained dissonance against any audible part in the next four bars.
// Missing measurements, a rest or a clock we cannot map are not clashes.
function tonalContinuationClashes(
  host: Beat[], donor: Beat[], aligned: boolean[], leadGrid: number[], donorGrid: number[],
  role: string, u: number, v: number, shift: number, stretch: number, offset: number, tolerance: number,
) {
  if (u + 32 >= leadGrid.length || v + 32 >= donorGrid.length) return false;
  for (let k = 16; k <= 32; k++) {
    if (!aligned[u + k] || Math.abs(donorGrid[v + k]! * stretch - leadGrid[u + k]! - offset) > tolerance) return false;
  }
  for (const part of ["bass", "other", "vocals"]) {
    if (role === part) continue;
    let measured = 0, run = 0, longest = 0;
    for (let k = 16; k < 32; k++) {
      const incoming = donor[v + k]?.[role], audible = host[u + k]?.[part];
      const fit = incoming && audible && harmonicFit(incoming, [audible], shift);
      if (fit) measured++;
      run = fit && fit.bad >= .5 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    if (measured >= 8 && longest >= 3) return true;
  }
  return false;
}

// An instrumental entry can sound convincing for four bars and then run out
// of measured song, especially near a donor's ending. Prefer an otherwise
// eligible donor with positive evidence across the next phrase when the
// lead actually has instruments there. Unknown chroma is not silence.
function instrumentContinuationIsMeasured(
  lead: Beat[], donor: Beat[], aligned: boolean[], leadGrid: number[], donorGrid: number[],
  u: number, v: number, stretch: number, offset: number, tolerance: number,
) {
  if (u + 32 >= leadGrid.length || v + 32 >= donorGrid.length) return false;
  let expected = 0, confirmed = 0;
  const hasInstrument = (p: Point | undefined) => p && Math.max(...p.pitch) >= 64;
  for (let k = 16; k <= 32; k++) {
    if (!aligned[u + k] || Math.abs(donorGrid[v + k]! * stretch - leadGrid[u + k]! - offset) > tolerance) return false;
    if (k === 32 || !hasInstrument(lead[u + k]?.other)) continue;
    expected++;
    if (hasInstrument(donor[v + k]?.other)) confirmed++;
  }
  return expected >= 8 && confirmed >= 8 && confirmed >= expected * .75;
}

// Presence and consonance do not guarantee that a replacement can carry
// an audible part: a quiet tone can still produce a confident chroma row.
function instrumentRunway(
  lead: ReadonlyMap<number, number>, donor: ReadonlyMap<number, number>,
  aligned: boolean[], leadGrid: number[], donorGrid: number[],
  match: LivePassage, tolerance: number,
) {
  const u = nearest(leadGrid, match.entryMs), v = nearest(donorGrid, match.donorMs);
  if (u + 32 >= leadGrid.length || v + 32 >= donorGrid.length) return null;
  const gaps: number[] = [], supported = new Set<number>(), sharedRests = new Set<number>(), quiet = new Set<number>();
  let run: number[] = [];
  const flush = () => {
    if (run.length >= 3) gaps.push(...run);
    run = [];
  };
  for (let k = 16; k <= 32; k++) {
    if (!aligned[u + k] || Math.abs(donorGrid[v + k]! * match.stretch - leadGrid[u + k]! - match.offsetMs) > tolerance) return null;
    if (k === 32) break;
    const host = lead.get(u + k), guest = donor.get(v + k);
    if (guest !== undefined && guest <= -42) {
      quiet.add(k);
      if (host !== undefined && host <= -50) sharedRests.add(k);
    }
    if (host !== undefined && guest !== undefined && host >= -38 && guest <= -42 && host - guest >= 12) {
      run.push(k);
    } else {
      flush();
      if (host !== undefined && guest !== undefined && host >= -38 && guest >= -38 && guest >= host - 6) supported.add(k);
    }
  }
  flush();
  return { gaps, supported, sharedRests, quiet };
}

// A whole bar of verified absent bass over an active lead is not a clean fit.
// Silence is established by its own level measurement, not missing chroma.
function bassDrops(lead: ReadonlyMap<number, number>, donor: ReadonlyMap<number, number>,
  u: number, v: number, first: number, end: number,
): boolean {
  let quiet = 0;
  for (let k = first; k < end; k++) {
    const a = lead.get(u + k), b = donor.get(v + k);
    quiet = a !== undefined && b !== undefined && a >= -42 && b <= -50 && a - b >= 12 ? quiet + 1 : 0;
    if (quiet >= 4) return true;
  }
  return false;
}

function dominantBassPitch(point: Point | undefined) {
  if (point?.pitch.length !== 12) return null;
  let index = -1, peak = 0, runnerUp = 0;
  for (const [i, value] of point.pitch.entries()) {
    if (value > peak) {
      runnerUp = peak;
      peak = value;
      index = i;
    } else {
      runnerUp = Math.max(runnerUp, value);
    }
  }
  return peak >= 64 && runnerUp <= peak * 0.65 ? index : null;
}

// Use the original bass as evidence of the local progression, not a
// requirement to copy it. Rank already-consonant donor options only.
function bassMovementFit(host: Beat[], donor: Beat[], u: number, v: number, shift: number) {
  const halves = [0, 0];
  const hostPitches = Array<number>(12).fill(0);
  let matches = 0;
  for (let k = 0; k < 16; k++) {
    const original = dominantBassPitch(host[u + k]?.bass);
    const incoming = dominantBassPitch(donor[v + k]?.bass);
    if (original === null || incoming === null) continue;
    halves[k >> 3]!++;
    hostPitches[original]!++;
    if ((incoming + shift + 12) % 12 === original) matches++;
  }
  if (halves.some((half) => half < 3) || halves[0]! + halves[1]! < 8
    || hostPitches.filter((count) => count >= 2).length < 2) return null;
  // Normalize against the whole passage so thin evidence cannot outrank
  // an otherwise equal candidate with more matching notes.
  return matches / 16;
}

// Map the audible backing to lead beats, preserving the actual donor offset
// and pitch. Never fill holes in a replacement with notes from the muted stem.
function fitBacking(timeline: Beat[], host: Clock, layers: readonly FittedBacking[]) {
  const grid = host.beatGridMs!;
  const seen = new Set<string>();
  const valid = grid.map(() => true);
  for (const layer of layers) {
    const { role, clock, stretch, offsetMs, shift, stemAssetId, startsAtMs, levelGain = 1 } = layer;
    if (seen.has(role) || !stemAssetId || !validClock(clock) || !Number.isFinite(offsetMs)
      || !Number.isInteger(shift) || Math.abs(shift) > 4 || !(stretch >= .8 && stretch <= 1.25)
      || (startsAtMs != null && (!Number.isFinite(startsAtMs) || startsAtMs < 0))
      || (Math.abs(clock.bpm! / host.bpm! - stretch) > .002
        && !(role === "vocals" && stretch === 1
          && shareStablePulse(grid, clock.beatGridMs!, host.bpm!, clock.bpm!)))) return null;
    seen.add(role);
    const sourceTimes = grid.map(ms => (ms + offsetMs) / stretch);
    const notes = project(layer.part, sourceTimes, stemAssetId);
    const donor = clock.beatGridMs!;
    const tolerance = Math.min(65, 60000 / host.bpm! / 8);
    for (let i = 0; i < grid.length; i++) {
      // Before a scheduled handoff, the original lead vocal is still the one playing.
      if (role === "vocals" && startsAtMs != null && grid[i]! < startsAtMs) continue;
      const time = sourceTimes[i]!;
      const index = nearest(donor, time);
      if (time < 0 || Math.abs(donor[index]! - time) * stretch > tolerance) valid[i] = false;
      const note = notes[i]![role];
      delete timeline[i]![role];
      if (note && note.pitch.length === 12) {
        timeline[i]![role] = tonePoint(
          note.level + (Number.isFinite(levelGain) && levelGain > 0 ? 20 * Math.log10(levelGain) : 0),
          note.pitch.map((_, p) => note.pitch[(p - shift + 12) % 12]!),
        );
      }
    }
  }
  return valid;
}

// A local balance reference compares the original vocal-to-pitched-bed
// ratio to the candidate over the routed bed. It is not a gain adjustment.
function pitchedBedLevel(beat: Beat, faders: Readonly<Record<string, number>>) {
  let power = 0;
  for (const role of ["bass", "other"]) {
    const fader = faders[role] ?? 1;
    if (fader === 0) continue;
    const part = beat[role];
    if (!part) return null;
    power += 10 ** (part.level / 10) * fader ** 2;
  }
  return power > 0 && Number.isFinite(power) ? 10 * Math.log10(power) : null;
}

function drumLevelReader(part: Part, assetId: string) {
  const times = sectionMeasurementGrid(part);
  if (!times?.length) return null;
  const levels = measuredDrumBeatLevels(times, part.sections, assetId);
  if (!levels.size) return null;
  return (ms: number) => {
    if (ms < times[0]! || ms >= times[times.length - 1]!) return undefined;
    const n = nearest(times, ms);
    return levels.get(times[n]! > ms ? n - 1 : n);
  };
}

/** Fine RMS uses the source's persisted beat grid, even when Fit follows a
 * separately verified double-time clock. Unknown or overlapping disagreement
 * cannot become evidence of a quiet beat. */
function drumSubBeatReader(part: Part, assetId: string) {
  const grid = sectionMeasurementGrid(part);
  if (!grid?.length) return null;
  const levels = new Map<number, number[]>();
  for (const section of part.sections ?? []) {
    const f = section.passageFingerprint;
    if (!section.sourceChecksumSha256 || !f || f.sourceChecksumSha256 !== section.sourceChecksumSha256
      || f.startBeatIndex !== section.startBeatIndex || f.endBeatIndex !== section.endBeatIndex
      || f.stemActivity.status !== "measured") continue;
    const rows = f.stemActivity.value.find(r => r.stemAssetId === assetId
      && (r.stemType === "drums" || r.stemType === "percussion"))?.drumSubBeatRmsDb;
    if (!rows || rows.length !== section.endBeatIndex - section.startBeatIndex) continue;
    for (const [i, row] of rows.entries()) {
      if (!row || row.length !== DRUM_LEVEL_CELLS_PER_BEAT
        || !row.every(db => Number.isInteger(db) && db >= -120 && db <= 6)) continue;
      const beat = section.startBeatIndex + i;
      const previous = levels.get(beat);
      levels.set(beat, previous ? row.map((db, k) => Math.max(db, previous[k]!)) : row);
    }
  }
  if (!levels.size) return null;
  return (ms: number) => {
    if (!Number.isFinite(ms) || ms < grid[0]! || ms >= grid[grid.length - 1]!) return undefined;
    const n = nearest(grid, ms);
    const i = grid[n]! > ms ? n - 1 : n;
    const width = grid[i + 1]! - grid[i]!;
    if (!(width > 0)) return undefined;
    return levels.get(i)?.[Math.floor((ms - grid[i]!) / width * DRUM_LEVEL_CELLS_PER_BEAT)];
  };
}
// Leave a margin between real lead activity and the measured-rest floor.
const ACTIVE_LEAD_DRUM_DB = -42;
const QUIET_DONOR_DRUM_DB = -48;
const DRUM_DROPOUT_BEATS = 4;

/** Mark only beats where verified lead activity would be replaced by verified
 * quiet in the saved drum performance. Sample the mapped source beat, not
 * the vocal donor's timeline or the cue where drums were first fitted. */
function fittedDrumDropouts(recipient: Part, grid: number[], layer: FittedDrumBacking) {
  if (!Number.isFinite(layer.offsetMs) || !(layer.stretch >= .8 && layer.stretch <= 1.25)
    || !Number.isFinite(layer.startsAtMs) || layer.startsAtMs < 0) return [];
  const lead = drumLevelReader(recipient, layer.originalAssetId);
  const donor = drumLevelReader(layer.part, layer.stemAssetId);
  if (!lead || !donor) return [];
  return grid.slice(0, -1).map((start, i) => {
    if (start < layer.startsAtMs) return false;
    const mid = (start + grid[i + 1]!) / 2;
    const before = lead(mid);
    const after = donor((mid + layer.offsetMs) / layer.stretch);
    return before !== undefined && before >= ACTIVE_LEAD_DRUM_DB
      && after !== undefined && after <= QUIET_DONOR_DRUM_DB;
  });
}

/** Compare actual roles over four bars. No song titles, section labels or key guesses. */
export function findLivePassages(
  recipient: Part,
  donor: Part,
  host: Clock,
  guest: Clock,
  role: string,
  now: number,
  stretch: number,
  shifts: readonly number[] = [0],
  backing: readonly FittedBacking[] = [],
  searchLaterVocals = false,
  backingFaders: Readonly<Record<string, number>> = {},
  drumBacking?: FittedDrumBacking,
  onDrumDropout?: () => void,
): LivePassage[] {
  if (
    !validClock(host) ||
    !validClock(guest) ||
    !Number.isFinite(now) ||
    now < 0 ||
    !(stretch >= 0.8 && stretch <= 1.25) ||
    (Math.abs(guest.bpm! / host.bpm! - stretch) > 0.002
      && !(role === "vocals" && stretch === 1
        && shareStablePulse(host.beatGridMs!, guest.beatGridMs!, host.bpm!, guest.bpm!))) ||
    !["vocals", "bass", "other", "drums"].includes(role)
  )
    return [];
  if (!sectionMeasurementGrid(recipient)?.length || !sectionMeasurementGrid(donor)?.length) return [];
  const a = host.beatGridMs!,
    b = guest.beatGridMs!;
  const period = 60000 / host.bpm!;
  const voice = role === "vocals";
  const nearestCue = nearest(a, now);
  // Bass enters at the cue; verify its containing beat even past the midpoint.
  const cueBeat = role === "bass" && nearestCue > 0 && a[nearestCue]! > now ? nearestCue - 1 : nearestCue;
  const targets = voice
    ? phrases(recipient, a, period).filter(
        (t) => a[t.at]! + t.pickup >= now + period && (searchLaterVocals
          ? a[t.at]! + t.pickup <= now + 60_000
          : a[t.at]! < now + period * 16),
      )
    : [{ at: cueBeat, pickup: 0, rest: 0, endMs: 0 }];
  const sources = voice
    ? phrases(donor, b, 60000 / guest.bpm!)
    : b.map((_, at) => ({ at, pickup: 0, rest: 0, endMs: 0 }));
  if (!targets.some((t) => t.at + 16 < a.length) || !sources.some((s) => s.at + 16 < b.length)) return [];
  const measuredDonorDrums = role === "drums" ? new Set<number>() : undefined;
  const leadBass = role === "bass" ? new Map<number, number>() : undefined;
  const donorBass = role === "bass" ? new Map<number, number>() : undefined;
  const leadOther = role === "other" ? new Map<number, number>() : undefined;
  const donorOther = role === "other" ? new Map<number, number>() : undefined;
  const A = project(recipient, a, undefined, undefined, leadBass, leadOther);
  const B = project(donor, b, undefined, measuredDonorDrums, donorBass, donorOther);
  if (backing.length && (role === "drums" || backing.some(layer => layer.role === role))) return [];
  // An intentionally muted part is not harmony evidence. Keep the original
  // target measurements for comparing the replacement with its own role.
  if (role !== "drums") {
    backing = backing.filter(layer => backingFaders[layer.role] !== 0);
    for (const beat of A) {
      for (const part of ["bass", "other", "vocals"]) {
        if (part !== role && backingFaders[part] === 0) delete beat[part];
      }
    }
  }
  const originalBed = voice && backing.length ? A.map(beat => pitchedBedLevel(beat, backingFaders)) : undefined;
  const aligned = fitBacking(A, host, backing);
  if (!aligned) return [];
  const drumDropouts = voice && drumBacking && (backingFaders.drums ?? 1) > 0
    ? fittedDrumDropouts(recipient, a, drumBacking) : [];
  const results: LivePassage[] = [];
  for (const t of targets) {
    const u = t.at;
    if (u + 16 >= a.length || !aligned.slice(u, u + 17).every(Boolean)) continue;
    const bedDeltas = originalBed && originalBed.slice(u, u + 16).map((before, k) => {
      const after = pitchedBedLevel(A[u + k]!, backingFaders);
      return before === null || after === null ? null : after - before;
    });
    for (const s of sources) {
      const v = s.at;
      const donorPickup = s.pickup * stretch;
      // An offbeat pickup can be intentional. Keep a narrower tolerance
      // than a beat-centered entry, then verify it against the actual warp.
      const offbeat = Math.max(Math.abs(t.pickup), Math.abs(donorPickup)) > period / 4;
      if (v + 16 >= b.length || Math.abs(t.pickup - donorPickup) > period / (offbeat ? 12 : 6)) continue;
      const diffs = Array.from({ length: 17 }, (_, i) => b[v + i]! * stretch - a[u + i]!);
      const offsetMs = diffs.sort((l, r) => l - r)[8]!;
      const maxDriftMs = Math.max(...diffs.map((n) => Math.abs(n - offsetMs)));
      // Vocals begin at a verified future rest, not at the search cursor.
      if (maxDriftMs > Math.min(65, period / 8) || (!voice && now + offsetMs < 0)) continue;
      const entryMs = a[u]! + t.pickup,
        donorMs = b[v]! + s.pickup;
      if (offbeat && Math.abs(donorMs * stretch - offsetMs - entryMs) > Math.min(45, period / 12)) continue;
      const fromMs = voice ? Math.max(t.rest, s.rest * stretch - offsetMs) : now;
      if (voice && Math.min(entryMs, donorMs * stretch - offsetMs) - fromMs < period / 2) continue;
      if (leadBass && donorBass && bassDrops(leadBass, donorBass, u, v, 0, 16)) continue;
      const bassContinuationDropout = leadBass && donorBass && u + 32 < a.length && v + 32 < b.length
        && a.slice(u + 16, u + 33).every((beat, k) =>
          Math.abs(b[v + 16 + k]! * stretch - beat - offsetMs) <= Math.min(65, period / 8))
        && bassDrops(leadBass, donorBass, u, v, 13, 32);
      for (const shift of role === "drums" ? [0] : shifts) {
        if (!Number.isInteger(shift) || Math.abs(shift) > 4) continue;
        let activeBeats = 0,
          good = 0,
          bad = 0,
          conflicts = 0,
          levels = 0,
          common = 0,
          checked = 0;
        let held = false;
        let missingDrumBeats = 0;
        let drumDropout = false;
        const halves = [0, 0];
        const support = backing.map(() => ({ halves: [0, 0], conflicts: 0, clash: 0 }));
        const drumLevels: { beat: number; host: number; donor: number }[] = [];
        const balanceHalves = [0, 0];
        let balanceCount = 0, balanceError = 0;
        for (let k = 0; k < 16; k++) {
          const own = A[u + k]!,
            incoming = B[v + k]![role],
            original = own[role];
          if (role === "drums") {
            // Do not trade an active lead groove for a full bar with no
            // measured donor drums. A shared break is not a dropout.
            missingDrumBeats = original && !incoming ? missingDrumBeats + 1 : 0;
            if (missingDrumBeats >= 4) {
              drumDropout = true;
              break;
            }
          }
          if (!incoming) continue;
          activeBeats++;
          if (original) {
            common++;
            levels += Math.abs(incoming.level - original.level);
            if (role === "drums") drumLevels.push({ beat: k, host: original.level, donor: incoming.level });
            const bedDelta = bedDeltas?.[k];
            if (bedDelta != null) {
              balanceHalves[k >> 3]!++;
              balanceCount++;
              balanceError += Math.abs(incoming.level - original.level - bedDelta);
            }
          }
          if (role === "drums") continue;
          const bed = ["bass", "other", "vocals"]
            .filter((r) => r !== role)
            .flatMap((r) => (own[r] ? [own[r]!] : []));
          for (const [i, layer] of backing.entries()) {
            const part = own[layer.role];
            const score = part && harmonicFit(incoming, [part], shift);
            if (!score) continue;
            const stats = support[i]!;
            stats.halves[k >> 3]!++;
            stats.clash += score.bad;
            stats.conflicts = score.bad >= .5 ? stats.conflicts + 1 : 0;
            if (stats.conflicts >= 2) held = true;
          }
          const score = harmonicFit(incoming, bed, shift);
          if (!score) continue;
          halves[k >> 3]!++;
          checked++;
          good += score.good;
          bad += score.bad;
          conflicts = score.bad >= 0.5 ? conflicts + 1 : 0;
          if (conflicts >= 2) held = true;
        }
        if (support.some(({ halves, clash }) => {
          const count = halves[0]! + halves[1]!;
          return halves.some(n => n < 3) || count < 8 || clash / count > .15;
        })) continue;
        if (drumDropout || activeBeats < 8 || common < 6 || levels / common > 12) continue;
        const consonance = checked ? good / checked : 0,
          clash = checked ? bad / checked : 0;
        if (
          role !== "drums" &&
          (held || checked < 8 || halves.some((h) => h < 3) || consonance < 0.7 || clash > 0.15)
        )
          continue;
        if (drumDropouts.length) {
          const until = Math.max(a[u + 16]!, s.endMs * stretch - offsetMs);
          let consecutive = 0;
          for (let i = u; i < drumDropouts.length && a[i + 1]! <= until; i++) {
            consecutive = drumDropouts[i] ? consecutive + 1 : 0;
            if (consecutive >= DRUM_DROPOUT_BEATS) break;
          }
          if (consecutive >= DRUM_DROPOUT_BEATS) {
            // Another legitimate phrase may still work with these exact drums.
            onDrumDropout?.();
            break;
          }
        }
        results.push({
          fromMs,
          entryMs,
          donorMs,
          offsetMs,
          stretch,
          shift,
          maxDriftMs,
          activeBeats,
          consonance,
          clash,
          rhythm: common / 16,
          drumAccentFit: role === "drums" ? drumAccentFit(drumLevels) : null,
          ...(measuredDonorDrums && drumContinuationDrops(A, B, measuredDonorDrums, u, v)
            ? { drumContinuationDropout: true as const } : {}),
          ...(role !== "drums" && tonalContinuationClashes(A, B, aligned, a, b,
            role, u, v, shift, stretch, offsetMs, Math.min(65, period / 8))
            ? { tonalContinuationClash: true as const } : {}),
          ...(role === "other" && instrumentContinuationIsMeasured(A, B, aligned, a, b,
            u, v, stretch, offsetMs, Math.min(65, period / 8))
            ? { instrumentContinuationVerified: true as const } : {}),
          ...(bassContinuationDropout ? { bassContinuationDropout: true as const } : {}),
          bassMovementFit: role === "bass" ? bassMovementFit(A, B, u, v, shift) : null,
          ...(balanceCount >= 8 && balanceHalves.every(n => n >= 3)
            ? { vocalBalanceFit: Math.max(0, 1 - balanceError / balanceCount / 12) } : {}),
        });
      }
    }
  }
  results.sort(
    (a, b) =>
      a.entryMs - b.entryMs ||
      Number(!!a.tonalContinuationClash) - Number(!!b.tonalContinuationClash) ||
      Number(!!b.instrumentContinuationVerified) - Number(!!a.instrumentContinuationVerified) ||
      b.consonance - b.clash - (a.consonance - a.clash) ||
      (b.vocalBalanceFit ?? 0) - (a.vocalBalanceFit ?? 0) ||
      Number(!!a.drumContinuationDropout) - Number(!!b.drumContinuationDropout) ||
      (b.drumAccentFit ?? 0) - (a.drumAccentFit ?? 0) ||
      Number(!!a.bassContinuationDropout) - Number(!!b.bassContinuationDropout) ||
      (b.bassMovementFit ?? 0) - (a.bassMovementFit ?? 0) ||
      b.rhythm - a.rhythm ||
      Math.abs(a.shift) - Math.abs(b.shift) ||
      a.maxDriftMs - b.maxDriftMs,
  );
  if (leadOther && donorOther && results.length > 1) {
    const first = results[0]!;
    const runway = (match: LivePassage) =>
      instrumentRunway(leadOther, donorOther, aligned, a, b, match, Math.min(65, period / 8));
    const original = runway(first);
    if (original?.gaps.length) {
      const index = results.findIndex((match, i) => {
        if (!i || match.entryMs !== first.entryMs || !match.instrumentContinuationVerified
          || (match.tonalContinuationClash && !first.tonalContinuationClash)) return false;
        const alt = runway(match);
        return alt !== null && !alt.gaps.length && original.gaps.every(beat => alt.supported.has(beat))
          && [...original.sharedRests].every(beat => alt.quiet.has(beat));
      });
      if (index > 0) results.unshift(results.splice(index, 1)[0]!);
    }
  }
  return results;
}

type BassRunway = {
  recipient: Part;
  donor: Part;
  host: Clock;
  guest: Clock;
  recipientAssetId: string;
  donorAssetId: string;
};

/** A well-fit entry can still run out of donor and loop into its quiet intro.
 * Re-rank only a known, measured gap; keep safe loops and unknown audio alone. */
export function chooseLiveBassPassage(
  passages: readonly LivePassage[],
  nowMs: number,
  donorDurationMs: number,
  priorOffsetMs?: number,
  runway?: BassRunway,
): { match: LivePassage; entryMs: number } | undefined {
  if (!Number.isFinite(nowMs) || nowMs < 0 || !Number.isFinite(donorDurationMs) || donorDurationMs <= 0) return;
  const fits = passages.flatMap(match => {
    if (priorOffsetMs !== undefined && Math.abs(match.offsetMs - priorOffsetMs) <= 1000) return [];
    const entryMs = Math.round((nowMs + match.offsetMs) / match.stretch);
    return Number.isSafeInteger(entryMs) && entryMs >= 0 && entryMs < donorDurationMs ? [{ match, entryMs }] : [];
  });
  const first = fits[0];
  if (!first || !runway || fits.length < 2 || !validClock(runway.host) || !validClock(runway.guest)) return first;
  const grid = runway.host.beatGridMs!, donorGrid = runway.guest.beatGridMs!;
  const cue = nearest(grid, nowMs);
  const endOfRun = (fit: NonNullable<typeof first>) => nowMs + (donorDurationMs - fit.entryMs) * fit.match.stretch;
  const wrap = endOfRun(first);
  if (cue + 32 >= grid.length || wrap >= grid[cue + 32]!) return first;

  const lead = new Map<number, number>(), donor = new Map<number, number>();
  project(runway.recipient, grid, runway.recipientAssetId, undefined, lead);
  project(runway.donor, donorGrid, runway.donorAssetId, undefined, donor);
  const donorLevel = (time: number) => {
    if (time < donorGrid[0]! || time >= donorGrid.at(-1)!) return undefined;
    const closest = nearest(donorGrid, time);
    return donor.get(donorGrid[closest]! > time ? closest - 1 : closest);
  };
  // Use complete lead beats after the known wrap. A few ms of fitted
  // renderer padding should not turn a borderline beat into evidence.
  let firstBeat = nearest(grid, wrap);
  if (grid[firstBeat]! < wrap + 35) firstBeat++;
  if (firstBeat + 8 >= grid.length) return first;
  const window = Array.from({ length: 8 }, (_, k) => {
    const beat = firstBeat + k;
    const at = (grid[beat]! + grid[beat + 1]!) / 2;
    return { at, lead: lead.get(beat), looped: donorLevel((at - wrap) / first.match.stretch) };
  });
  let gap = 0, marked = false;
  for (const beat of window) {
    gap = beat.lead !== undefined && beat.lead >= -42 && beat.looped !== undefined
      && beat.looped <= -50 && beat.lead - beat.looped >= 12 ? gap + 1 : 0;
    if (gap >= 3) marked = true;
  }
  if (!marked) return first;
  const steadyEnd = grid[firstBeat + 8]!;
  return fits.find((fit, i) =>
    i > 0 && fit.match.shift === first.match.shift && endOfRun(fit) >= steadyEnd
    && !fit.match.bassContinuationDropout
    && (!fit.match.tonalContinuationClash || first.match.tonalContinuationClash)
    && window.every(beat => {
      const level = donorLevel(fit.entryMs + (beat.at - nowMs) / fit.match.stretch);
      if (beat.lead !== undefined && beat.lead >= -42) return level !== undefined && level >= -42;
      if (beat.lead !== undefined && beat.lead <= -50 && beat.looped !== undefined && beat.looped <= -50) {
        return level !== undefined && level <= -42; // Preserve measured shared rests.
      }
      return true;
    })
  ) ?? first;
}

type DrumRunway = {
  recipient: Part;
  donor: Part;
  clock: Clock;
  recipientAssetId: string;
  donorAssetId: string;
};

function leadVocalDrumWindows(nowMs: number, runway: DrumRunway) {
  if (!validClock(runway.clock)) return [];
  const grid = runway.clock.beatGridMs!, period = 60_000 / runway.clock.bpm!;
  const lead = drumLevelReader(runway.recipient, runway.recipientAssetId);
  if (!lead) return [];
  return phrases(runway.recipient, grid, period)
    // Keep the original four-bar Fit authoritative at the cue. Look farther
    // only where the lead actually has a supported vocal phrase to protect.
    .filter(p => grid[p.at]! >= nowMs + 16 * period && grid[p.at]! <= nowMs + 60_000
      && p.at + 16 < grid.length)
    .slice(0, 2)
    .map(({ at, endMs }) => {
      const until = Math.max(grid[at + 16]!, endMs);
      const beats: { mid: number; width: number; active: boolean }[] = [];
      for (let i = at; i + 1 < grid.length && grid[i + 1]! <= until; i++) {
        const mid = (grid[i]! + grid[i + 1]!) / 2;
        const db = lead(mid);
        beats.push({ mid, width: grid[i + 1]! - grid[i]!, active: db !== undefined && db >= ACTIVE_LEAD_DRUM_DB });
      }
      return beats;
    });
}

// Sparse breaks may have one structural drum hit every few beats. A
// four-consecutive-beat rule does not catch those hits disappearing.
function sparseLeadDrumAccents(nowMs: number, runway: DrumRunway) {
  if (!validClock(runway.clock)) return [];
  const grid = runway.clock.beatGridMs!;
  const read = drumLevelReader(runway.recipient, runway.recipientAssetId);
  if (!read) return [];
  const cue = nearest(grid, nowMs);
  const mid = (i: number) => (grid[i]! + grid[i + 1]!) / 2;
  const accents: number[] = [];
  for (let i = cue + 16; i < cue + 32 && i + 3 < grid.length; i++) {
    const levels = [-2, -1, 0, 1, 2].map(delta => read(mid(i + delta)));
    if (levels.some(level => level === undefined)) continue;
    const [p2, p1, hit, n1, n2] = levels as number[];
    if (p2! <= hit! - 12 && p1! <= hit! - 12
      && hit! >= ACTIVE_LEAD_DRUM_DB && Math.min(n1!, n2!) <= hit! - 12) accents.push(mid(i));
  }
  return accents.length >= 2 ? accents : [];
}

/** Only replace the normal top pick when it has a measured future dropout
 * or absent isolated fills, and an already-qualified route has positive evidence.
 * Unknown measurements, intentional breaks and the rest of the mix are
 * left alone. This never chooses a vocal or rewrites an existing route. */
export function chooseLiveDrumPassage(
  passages: readonly LivePassage[],
  nowMs: number,
  donorDurationMs: number,
  priorOffsetMs?: number,
  runway?: DrumRunway,
): { match: LivePassage; entryMs: number } | undefined {
  if (!Number.isFinite(nowMs) || nowMs < 0 || !Number.isFinite(donorDurationMs) || donorDurationMs <= 0) return;
  const fits = passages.flatMap(match => {
    if (priorOffsetMs !== undefined && Math.abs(match.offsetMs - priorOffsetMs) <= 1000) return [];
    const entryMs = Math.round((nowMs + match.offsetMs) / match.stretch);
    return Number.isSafeInteger(entryMs) && entryMs >= 0 && entryMs < donorDurationMs ? [{ match, entryMs }] : [];
  });
  const first = fits[0];
  if (!first || !runway || fits.length < 2) return first;
  const windows = leadVocalDrumWindows(nowMs, runway);
  const donor = drumLevelReader(runway.donor, runway.donorAssetId);
  if (!donor) return first;
  const evidence = ({ match, entryMs }: NonNullable<typeof first>) => windows.map(beats => {
    let active = 0, supported = 0, consecutive = 0, dropout = false;
    for (const beat of beats) {
      if (!beat.active) { consecutive = 0; continue; }
      active++;
      const db = donor(entryMs + (beat.mid - nowMs) / match.stretch);
      if (db !== undefined && db > QUIET_DONOR_DRUM_DB) supported++;
      consecutive = db !== undefined && db <= QUIET_DONOR_DRUM_DB ? consecutive + 1 : 0;
      if (consecutive >= DRUM_DROPOUT_BEATS) dropout = true;
    }
    return { dropout, supported: !dropout && supported >= 8 && supported >= active * .75 };
  });
  const original = evidence(first);
  // A decoded donor cannot cover beats past its known end. This is not
  // missing analysis: avoid wrapping the donor while the lead groove is active.
  const lead = validClock(runway.clock) && drumLevelReader(runway.recipient, runway.recipientAssetId);
  if (lead) {
    const grid = runway.clock.beatGridMs!;
    const at = nearest(grid, nowMs);
    const active = grid.slice(at + 16, Math.min(at + 32, grid.length - 1)).flatMap((start, k) => {
      const mid = (start + grid[at + 17 + k]!) / 2;
      const db = lead(mid);
      return db !== undefined && db >= ACTIVE_LEAD_DRUM_DB ? [mid] : [];
    });
    const end = nowMs + (donorDurationMs - first.entryMs) * first.match.stretch;
    const uncovered = active.filter(mid => mid >= end);
    if (uncovered.length >= 3) {
      const replacement = fits.slice(1).find(fit => {
        if (fit.match.drumContinuationDropout && !first.match.drumContinuationDropout) return false;
        if (active.at(-1)! >= nowMs + (donorDurationMs - fit.entryMs) * fit.match.stretch) return false;
        const verified = uncovered.filter(mid => {
          const level = donor(fit.entryMs + (mid - nowMs) / fit.match.stretch);
          return level !== undefined && level > QUIET_DONOR_DRUM_DB;
        }).length;
        return verified >= Math.ceil(uncovered.length * .75)
          && evidence(fit).every((window, i) => !window.dropout
            && (!original[i]!.dropout || window.supported));
      });
      if (replacement) return replacement;
    }
  }
  if (original.some(window => window.dropout)) {
    return fits.slice(1).find(fit => {
      if (fit.match.drumContinuationDropout && !first.match.drumContinuationDropout) return false;
      return evidence(fit).every((window, i) => !window.dropout
        && (!original[i]!.dropout || window.supported));
    }) ?? first;
  }
  const accents = sparseLeadDrumAccents(nowMs, runway);
  const accentLevels = ({ match, entryMs }: NonNullable<typeof first>) =>
    accents.map(mid => donor(entryMs + (mid - nowMs) / match.stretch));
  const eligible = (fit: NonNullable<typeof first>) =>
    !(fit.match.drumContinuationDropout && !first.match.drumContinuationDropout)
      && evidence(fit).every(window => !window.dropout);
  if (accentLevels(first).some(db => db !== undefined && db <= QUIET_DONOR_DRUM_DB)) {
    const substitute = fits.slice(1).find(fit => eligible(fit)
      && accentLevels(fit).every(db => db !== undefined && db >= ACTIVE_LEAD_DRUM_DB));
    if (substitute) return substitute;
  }

  // A coarse beat can look loud because one hit masks a shorter real rest.
  // Only rank alternatives over a later vocal riding a sustained lead groove.
  const fine = drumSubBeatReader(runway.donor, runway.donorAssetId);
  const steady = windows.filter(beats => beats.filter(beat => beat.active).length >= 12);
  if (!fine || !steady.length) return first;
  const fineLevel = ({ match, entryMs }: NonNullable<typeof first>, ms: number) =>
    fine(entryMs + (ms - nowMs) / match.stretch);
  const holes = (fit: NonNullable<typeof first>) => steady.flatMap(beats => {
    const gaps: number[][] = [];
    let run: number[] = [];
    const flush = () => {
      if (run.length >= 3) gaps.push(run);
      run = [];
    };
    for (const beat of beats) {
      if (!beat.active) { flush(); continue; }
      for (const fraction of [-.375, -.125, .125, .375]) {
        const ms = beat.mid + fraction * beat.width;
        const db = fineLevel(fit, ms);
        if (db !== undefined && db <= -55) run.push(ms);
        else flush();
      }
    }
    flush();
    return gaps;
  });
  const lost = holes(first);
  if (!lost.length) return first;
  const through = Math.max(...steady.flatMap(beats => beats.flatMap(beat =>
    beat.active ? [beat.mid + beat.width / 2] : [])));
  return fits.slice(1).find(fit => eligible(fit)
    && fit.entryMs + (through - nowMs) / fit.match.stretch <= donorDurationMs
    && lost.every(gap => {
      const levels = gap.map(ms => fineLevel(fit, ms));
      return levels.every(db => db !== undefined) && levels.some(db => db !== undefined && db >= ACTIVE_LEAD_DRUM_DB);
    }) && !holes(fit).length) ?? first;
}
