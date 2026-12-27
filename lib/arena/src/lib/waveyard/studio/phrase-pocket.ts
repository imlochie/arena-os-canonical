import {
  chromaFromPcm,
  detectVocalActivityIntervals,
} from "../worker-local/analysis-engine";

import type { RapidTextureRun } from "./drum-texture-context";

type Beat = {
  pitches: number[];
  rhythm: number[];
  level: number;
  groove: number;
  voice: number;
  accent: number;
  change: number;
};

export type PhrasePocket = {
  beats: Beat[];
  cycle: number;
  recurrence: number;
  phrases: { startMs: number; endMs: number }[];
  anchor: number;
  fraction: number;
  /** Ephemeral native-source evidence; never used to change the score. */
  drumTexture?: { runs: RapidTextureRun[]; vocalAttackMs: number[]; patternRegions?: {startMs:number;endMs:number}[] };
  /** Remeasured on both observed coarser grids; never assume bar origin. */
  observedCoarse?: Array<{parity:0|1;grid:number[];pocket:PhrasePocket}>;
};

function cosine(a: number[], b: number[]) {
  const dot = (x: number[], y: number[]) =>
    x.reduce((s, v, i) => s + v * y[i]!, 0);
  return dot(a, b) / (Math.sqrt(dot(a, a) * dot(b, b)) || 1);
}

function similarity(a: Beat, b: Beat) {
  return (cosine(a.pitches, b.pitches) + cosine(a.rhythm, b.rhythm)) / 2;
}

// Mono 22.05 kHz on each song's own measured drum clock. Keep attacks
// separate from occupancy so a long held note isn't a string of onsets.
export function analyzePocket(
  grid: number[],
  music: Float32Array,
  drums: Float32Array,
  bass: Float32Array,
  voice: Float32Array,
): PhrasePocket | null {
  if (
    grid.length < 33 ||
    grid.at(-1)! * 22.05 >
      Math.min(music.length, drums.length, bass.length, voice.length)
  )
    return null;
  const phrases = detectVocalActivityIntervals(voice).filter(
    (p) => p.confidence >= 0.7,
  );
  const period = (grid.at(-1)! - grid[0]!) / (grid.length - 1);
  const first = phrases.find((p) => {
    const end = p.startMs + period * 6;
    return (
      phrases
        .filter((q) => q.startMs >= p.startMs && q.startMs < end)
        .reduce((n, q) => n + Math.min(q.endMs, end) - q.startMs, 0) >=
      period * 2.1
    );
  });
  if (!first) return null;
  const anchor = grid.findIndex(
    (t, i) => i + 1 < grid.length && (t + grid[i + 1]!) / 2 >= first.startMs,
  );
  if (anchor < 0 || anchor + 8 >= grid.length) return null;
  const fraction =
    (first.startMs - grid[anchor]!) / (grid[anchor + 1]! - grid[anchor]!);
  if (Math.abs(fraction) > 0.55) return null;

  const bins = (pcm: Float32Array) => {
    const values: number[] = [];
    for (let i = 0; i + 1 < grid.length; i++) {
      const boundary = (j: number) =>
        Math.round(22.05 * (grid[i]! + ((grid[i + 1]! - grid[i]!) * j) / 4));
      for (let j = 0; j < 4; j++) {
        const start = boundary(j),
          end = boundary(j + 1);
        let power = 0;
        for (let k = start; k < end; k++) power += pcm[k]! ** 2;
        values.push(Math.sqrt(power / (end - start)));
      }
    }
    const ref = [...values].sort((a, b) => b - a)[
      Math.floor(values.length / 10)
    ]!;
    return ref > 1e-5 ? values.map((v) => Math.min(1.5, v / ref)) : null;
  };
  const m = bins(music),
    d = bins(drums),
    b = bins(bass),
    v = bins(voice);
  if (!m || !d || !b || !v) return null;
  const rise = (a: number[], i: number) => Math.max(0, a[i]! - (a[i - 1] ?? 0));
  const beats: Beat[] = [];
  for (let i = 0; i + 1 < grid.length; i++) {
    const j = i * 4;
    const avg = (a: number[]) =>
      a.slice(j, j + 4).reduce((s, x) => s + x, 0) / 4;
    const pitches = chromaFromPcm(
      music.subarray(
        Math.round(grid[i]! * 22.05),
        Math.round(grid[i + 1]! * 22.05),
      ),
    );
    const rhythm = [0, 1, 2, 3].map((k) => rise(m, j + k) + 0.25 * m[j + k]!);
    const previous = beats.at(-1);
    const level = avg(m);
    beats.push({
      pitches,
      rhythm,
      level,
      groove: Math.sqrt(avg(d) * avg(b)),
      voice: v.slice(j, j + 4).filter((x) => x >= 0.12).length / 4,
      accent: Math.max(...[0, 1, 2, 3].map((k) => rise(v, j + k))),
      change:
        previous && Math.min(previous.level, level) > 0.08
          ? 1 - cosine(pitches, previous.pitches)
          : 0,
    });
  }

  // Compare each cycle with displaced repeats. A sustained pad can have
  // high cosine similarity everywhere without establishing a phrase phase.
  const cycles = [4, 8, 16, 32].map((cycle) => {
    let sum = 0,
      n = 0;
    for (let i = cycle + 1; i < beats.length; i++) {
      const now = beats[i]!,
        prior = beats[i - cycle]!;
      if (Math.min(now.level, prior.level) < 0.08) continue;
      sum += similarity(now, prior) - similarity(now, beats[i - cycle - 1]!);
      n++;
    }
    return { cycle, recurrence: n >= 16 ? sum / n : 0 };
  });
  const best = cycles.sort((a, b) => b.recurrence - a.recurrence)[0]!;
  return { beats, phrases, anchor, fraction, ...best };
}

export function comparePocket(
  donor: PhrasePocket,
  lead: PhrasePocket,
  shift: number,
) {
  const windows = [];
  for (let start = 0; start < donor.beats.length; start += 16) {
    let active = 0,
      crowd = 0,
      missing = 0,
      mismatch = 0,
      attacks = 0;
    for (let i = start; i < Math.min(start + 16, donor.beats.length); i++) {
      const a = donor.beats[i]!,
        b = lead.beats[i + shift];
      if (!b) return null;
      active += a.voice;
      crowd += a.voice * Math.max(0, b.level - a.level);
      if (a.groove > 0.2 && b.groove < 0.08) missing += a.voice;
      const weight = a.accent + a.voice * 0.25;
      attacks += weight;
      mismatch +=
        weight *
        (Math.abs(a.change - b.change) +
          Math.abs(a.groove - b.groove) +
          Math.abs(Math.max(...a.rhythm) - Math.max(...b.rhythm)));
    }
    if (active > 0)
      windows.push({
        start,
        active,
        density: active / Math.min(16, donor.beats.length - start),
        crowd: crowd / active,
        missing: missing / active,
        mismatch: mismatch / attacks,
      });
  }
  if (!windows.length) return null;
  // A busy bed matters more through a continuous verse than under
  // a short pickup followed by space. Never "repair" density by cutting.
  const costs = windows.map(
    (w) => w.crowd * (1 + w.density) + w.missing + w.mismatch,
  );
  return {
    windows,
    cost:
      costs.reduce((s, x) => s + x, 0) / windows.length +
      Math.max(...costs) / 4,
  };
}

export function rankPockets(
  donor: PhrasePocket,
  lead: PhrasePocket,
  earliest: number,
) {
  if (lead.recurrence < 0.015) return [];
  const choices = [];
  for (
    let index = Math.max(earliest, donor.anchor);
    index <= Math.max(earliest, donor.anchor) + lead.cycle;
    index++
  ) {
    const shift = index - donor.anchor;
    const opening = lead.beats.slice(index, index + 8);
    if (opening.filter((x) => x.groove > 0.1 && x.level > 0.08).length < 6)
      continue;
    const fit = comparePocket(donor, lead, shift);
    if (!fit) continue;
    const motif =
      opening.reduce(
        (s, x, i) => s + similarity(x, lead.beats[lead.anchor + i]!),
        0,
      ) / 8;
    if (motif < 0.5) continue;
    const phase = Math.abs(index - lead.anchor) % lead.cycle;
    // The original singer supplies a phrasing reference, never a new source.
    const cost =
      fit.cost +
      (1 - motif) +
      (phase % 4 ? 0.35 : phase ? 0.06 : 0) +
      (index - earliest) * 0.035;
    choices.push({ index, shift, motif, cost, windows: fit.windows });
  }
  return choices.sort((a, b) => a.cost - b.cost);
}
