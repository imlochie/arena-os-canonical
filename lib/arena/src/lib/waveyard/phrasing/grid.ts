/**
 * The backing's metrical grid, and the accents and harmonic changes on it.
 *
 * The grid is re-timed locally rather than fitted once: a funk backing that
 * speeds up in the last bar of a phrase would push a global grid off every
 * vocal attack after it, and the module would then report a fault that is
 * not there.
 */

import {
  type BackingAccent,
  type BackingGrid,
  type HarmonicChange,
} from "./types.ts";
import {
  type Envelope,
  envelopeAt,
  fftInPlace,
  frameTimeMs,
  refineAttackTime,
  resampleTo,
  rmsEnvelope,
  spectralFluxEnvelope,
} from "./signal.ts";

const MIN_BPM = 40;
const MAX_BPM = 300;

/** The onset strength of the backing at a time, 0..1-ish. */
export type BackingOnsets = {
  envelope: Envelope;
  /** Peak-normalised onset strength at a time. */
  strengthAt: (timeMs: number) => number;
  /** All detected onset times, ms. */
  onsetTimesMs: number[];
  /** The strength of each onset. */
  onsetStrengths: number[];
};

/**
 * Detect the backing's attacks.
 *
 * The flux envelope is normalised by its own peak so the numbers are
 * comparable across tracks, and the peaks are picked with a minimum
 * separation so one drum hit does not become three accents.
 */
export function detectBackingOnsets(pcm: Float32Array, sampleRate: number): BackingOnsets {
  const envelope = spectralFluxEnvelope(pcm, sampleRate);
  let peak = 0;
  for (const value of envelope.values) if (value > peak) peak = value;
  if (peak <= 1e-9) {
    return {
      envelope,
      strengthAt: () => 0,
      onsetTimesMs: [],
      onsetStrengths: [],
    };
  }
  const scaled = new Float32Array(envelope.values.length);
  for (let index = 0; index < envelope.values.length; index += 1) {
    scaled[index] = (envelope.values[index] ?? 0) / peak;
  }
  const scaledEnvelope: Envelope = { ...envelope, values: scaled };

  // The flux peak of an attack sits inside a 46 ms analysis window; the
  // short level envelope says when it actually happened.
  const attackLevel = rmsEnvelope(pcm, sampleRate, 2, 8);

  const onsetTimesMs: number[] = [];
  const onsetStrengths: number[] = [];
  const minimumSeparationFrames = Math.max(1, Math.round(60 / envelope.frameMs));
  let lastIndex = -minimumSeparationFrames;
  for (let index = 0; index < scaled.length; index += 1) {
    const value = scaled[index] ?? 0;
    if (value < 0.08) continue;
    // The first frame has no predecessor; every other frame has to be at
    // least as strong as both of its neighbours.
    if (index > 0 && value < (scaled[index - 1] ?? 0)) continue;
    if (index + 1 < scaled.length && value < (scaled[index + 1] ?? 0)) continue;
    if (index - lastIndex < minimumSeparationFrames) {
      // Keep the stronger of two attacks that are too close together.
      if (value > (onsetStrengths[onsetStrengths.length - 1] ?? 0)) {
        onsetTimesMs[onsetTimesMs.length - 1] = refineAttackTime(
          attackLevel,
          frameTimeMs(scaledEnvelope, index) - scaledEnvelope.originMs,
        );
        onsetStrengths[onsetStrengths.length - 1] = value;
        lastIndex = index;
      }
      continue;
    }
    onsetTimesMs.push(refineAttackTime(attackLevel, frameTimeMs(scaledEnvelope, index) - scaledEnvelope.originMs));
    onsetStrengths.push(value);
    lastIndex = index;
  }

  return {
    envelope: scaledEnvelope,
    strengthAt: (timeMs: number) => envelopeAt(scaledEnvelope, timeMs),
    onsetTimesMs,
    onsetStrengths,
  };
}

/**
 * Estimate a tempo from the onset envelope by autocorrelation.
 *
 * The correlation is normalised by the envelope's energy so the number is a
 * clarity, not a magnitude: a quiet track and a loud one with the same
 * beat have the same confidence.
 *
 * The shortest period that is nearly as strong as the best one is chosen,
 * because an onset pattern repeats at the beat as well as at the bar, and
 * the beat is the shorter of the two. The result is then folded into a
 * musical tempo range.
 */
export function estimateOnsetTempo(onsets: BackingOnsets): { bpm: number | null; confidence: number } {
  const envelope = onsets.envelope;
  const frameMs = envelope.frameMs;
  const values = envelope.values;
  if (values.length < 16) return { bpm: null, confidence: 0 };

  const minLag = Math.max(2, Math.floor((60_000 / MAX_BPM) / frameMs));
  const maxLag = Math.min(values.length - 2, Math.ceil((60_000 / MIN_BPM) / frameMs));
  if (maxLag <= minLag) return { bpm: null, confidence: 0 };

  let mean = 0;
  for (const value of values) mean += value;
  mean /= values.length;

  let energy = 0;
  for (let index = 0; index < values.length; index += 1) {
    const centered = (values[index] ?? 0) - mean;
    energy += centered * centered;
  }
  if (energy <= 1e-12) return { bpm: null, confidence: 0 };

  const scores = new Float64Array(maxLag + 1);
  let bestLag = 0;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    for (let index = lag; index < values.length; index += 1) {
      sum += ((values[index] ?? 0) - mean) * ((values[index - lag] ?? 0) - mean);
    }
    const score = sum / energy;
    scores[lag] = score;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestLag === 0 || bestScore <= 0) return { bpm: null, confidence: 0 };

  let chosen = bestLag;
  for (let lag = minLag; lag <= bestLag; lag += 1) {
    if ((scores[lag] ?? 0) >= bestScore * 0.8) {
      chosen = lag;
      break;
    }
  }

  let bpm = 60_000 / (chosen * frameMs);
  while (bpm > 180) bpm /= 2;
  while (bpm < 70) bpm *= 2;

  return { bpm, confidence: Math.max(0, Math.min(1, scores[chosen] ?? 0)) };
}

/** The strength of a candidate beat grid, summed over its beats. */
function gridScore(
  onsets: BackingOnsets,
  phaseMs: number,
  periodMs: number,
  fromMs: number,
  toMs: number,
  beatOffset: number | null = null,
): number {
  let score = 0;
  const first = Math.ceil((fromMs - phaseMs) / periodMs);
  for (let index = first; ; index += 1) {
    const time = phaseMs + index * periodMs;
    if (time > toMs) break;
    if (index < 0) continue;
    if (beatOffset !== null && ((index - beatOffset) % 4 + 4) % 4 !== 0) continue;
    score += onsets.strengthAt(time);
  }
  return score;
}

/**
 * Find the phase of a beat grid.
 *
 * The search is over a fixed number of steps so the cost does not depend
 * on the tempo: a complete song costs a few thousand envelope lookups.
 */
function bestPhase(
  onsets: BackingOnsets,
  periodMs: number,
  fromMs: number,
  toMs: number,
  beatOffset: number | null = null,
): { phaseMs: number; score: number } {
  const steps = 96;
  let bestPhaseMs = 0;
  let bestScore = -Infinity;
  for (let step = 0; step < steps; step += 1) {
    const phase = (step / steps) * periodMs;
    const score = gridScore(onsets, phase, periodMs, fromMs, toMs, beatOffset);
    if (score > bestScore) {
      bestScore = score;
      bestPhaseMs = phase;
    }
  }
  return { phaseMs: bestPhaseMs, score: bestScore };
}

/**
 * Build the backing's metrical grid.
 *
 * The grid is estimated globally, then re-timed in one-second windows, so
 * a backing whose tempo moves is still measured where it actually is.
 */
export function buildBackingGrid(
  pcm: Float32Array,
  sampleRate: number,
  onsets: BackingOnsets,
  options?: { beatGridMs?: number[] | null; bpm?: number | null; durationMs?: number },
): BackingGrid | null {
  const durationMs = options?.durationMs ?? (pcm.length / sampleRate) * 1000;

  let periodMs: number;
  let gridBeatTimes: number[];

  if (options?.beatGridMs && options.beatGridMs.length >= 4) {
    gridBeatTimes = [...options.beatGridMs].sort((a, b) => a - b);
    const intervals: number[] = [];
    for (let index = 1; index < gridBeatTimes.length; index += 1) {
      const delta = (gridBeatTimes[index] ?? 0) - (gridBeatTimes[index - 1] ?? 0);
      if (delta > 100 && delta < 2000) intervals.push(delta);
    }
    if (intervals.length === 0) return null;
    periodMs = median(intervals);
  } else {
    let bpm = options?.bpm ?? null;
    if (bpm === null || !Number.isFinite(bpm) || bpm <= 0) {
      const estimate = estimateOnsetTempo(onsets);
      if (estimate.bpm === null || estimate.confidence < 0.25) return null;
      bpm = estimate.bpm;
    }
    periodMs = 60_000 / bpm;
    const phase = bestPhase(onsets, periodMs, 0, durationMs);
    if (phase.score <= 0) return null;
    gridBeatTimes = [];
    for (let time = phase.phaseMs; time <= durationMs; time += periodMs) {
      gridBeatTimes.push(time);
    }
  }

  if (gridBeatTimes.length < 4) return null;

  // Local re-timing: one-second windows, each with its own phase and period.
  const refined = refineGridLocally(onsets, gridBeatTimes, periodMs, durationMs);
  const localBeats = refined.beats;
  if (localBeats.length < 4) return null;

  // Which of the four beats carries the downbeat?
  const downbeatOffset = bestDownbeatOffset(onsets, localBeats, periodMs);

  const periods: number[] = [];
  for (let index = 1; index < localBeats.length; index += 1) {
    const delta = (localBeats[index] ?? 0) - (localBeats[index - 1] ?? 0);
    if (delta > 50 && delta < 2000) periods.push(delta);
  }
  const medianPeriod = periods.length > 0 ? median(periods) : periodMs;
  let drift = 0;
  if (periods.length > 1) {
    let sum = 0;
    for (const value of periods) sum += value - medianPeriod;
    drift = sum / periods.length;
  }
  const spread = periods.length > 1
    ? Math.sqrt(periods.reduce((sum, value) => sum + (value - medianPeriod) ** 2, 0) / periods.length)
    : 0;

  const confidence = gridConfidence(onsets, localBeats, downbeatOffset, medianPeriod);

  return {
    beatTimesMs: localBeats,
    beatPeriodMs: medianPeriod,
    confidence,
    variableTempo: spread > medianPeriod * 0.02,
    tempoDriftMsPerBeat: drift,
    beatCount: localBeats.length,
    downbeatIndex: downbeatOffset,
  };
}

/**
 * The strength of the attack nearest a time, within a tolerance.
 *
 * The onset's own time sits at the start of the rise while its strength
 * belongs to the peak of the flux, so the envelope's value *at* the onset
 * is small. The onset's recorded strength is the honest number.
 */
export function nearestOnsetStrength(
  onsets: BackingOnsets,
  timeMs: number,
  toleranceMs: number,
): number {
  let best = 0;
  let bestDistance = toleranceMs;
  for (let index = 0; index < onsets.onsetTimesMs.length; index += 1) {
    const distance = Math.abs((onsets.onsetTimesMs[index] ?? 0) - timeMs);
    if (distance > bestDistance) continue;
    bestDistance = distance;
    best = onsets.onsetStrengths[index] ?? 0;
  }
  return best;
}

/** Choose which beat of the bar carries the downbeat. */
function bestDownbeatOffset(
  onsets: BackingOnsets,
  beatTimes: number[],
  periodMs: number,
): number {
  const tolerance = Math.min(60, periodMs * 0.12);
  let bestOffset = 0;
  let bestScore = -Infinity;
  for (let offset = 0; offset < 4; offset += 1) {
    let score = 0;
    for (let index = offset; index < beatTimes.length; index += 4) {
      score += nearestOnsetStrength(onsets, beatTimes[index] ?? 0, tolerance);
    }
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }
  return bestOffset;
}

/**
 * Re-time the grid locally.
 *
 * Each one-second window searches for the phase and period that put the
 * backing's attacks where the grid says they should be. The windows
 * overlap, so their answers are turned into one continuous track: the
 * phases are unwrapped against each other, and the grid is then walked
 * forward from the first beat using the local period at each point.
 *
 * A global fit on a tempo ramp is wrong by hundreds of milliseconds by the
 * end of the ramp, and every vocal attack after that would look misplaced.
 */
function refineGridLocally(
  onsets: BackingOnsets,
  globalBeats: number[],
  globalPeriodMs: number,
  durationMs: number,
): { beats: number[]; phaseMs: number; periodMs: number; support: number } {
  const windowMs = 1000;
  const halfWindowMs = 1500;
  const periodSteps = 9;
  const phaseSteps = 64;

  // The local period is anchored to the global one.
  //
  // Searching around the *previous window's* period lets the grid shrink:
  // each window is free to pick a shorter period, so over a few hundred
  // windows the period walks down onto the fastest pulse in the track. On
  // a real recording that turned a 627 ms grid into a 241 ms one inside a
  // minute — a period that is not a subdivision of the beat at all, so
  // every vocal attack on the beat read as misplaced. The anchor keeps the
  // metrical level — the level the singer is singing against — while still
  // following a real tempo change.
  const minPeriodMs = globalPeriodMs * 0.9;
  const maxPeriodMs = globalPeriodMs * 1.1;

  type Sample = { centre: number; phase: number; period: number };
  const samples: Sample[] = [];
  let phase = globalBeats[0] ?? 0;
  let period = globalPeriodMs;
  let supportSum = 0;
  let supportCount = 0;

  for (let centre = 0; centre <= durationMs + windowMs; centre += windowMs) {
    const from = Math.max(0, centre - halfWindowMs);
    const to = Math.min(durationMs, centre + halfWindowMs);
    const inWindow = onsets.onsetTimesMs.filter((time) => time >= from && time <= to);
    if (inWindow.length === 0) continue;

    let bestScore = -Infinity;
    let bestPeriod = period;
    let bestPhase = phase;
    for (let periodStep = 0; periodStep < periodSteps; periodStep += 1) {
      const candidatePeriod =
        minPeriodMs + ((maxPeriodMs - minPeriodMs) * periodStep) / (periodSteps - 1);
      for (let phaseStep = 0; phaseStep < phaseSteps; phaseStep += 1) {
        const offset = (phaseStep / phaseSteps - 0.5) * (candidatePeriod / 2);
        const candidatePhase = phase + offset;
        const score = alignmentScore(onsets, candidatePhase, candidatePeriod, from, to);
        if (score > bestScore) {
          bestScore = score;
          bestPeriod = candidatePeriod;
          bestPhase = candidatePhase;
        }
      }
    }

    supportSum += bestScore;
    supportCount += 1;
    period = bestPeriod;
    phase = bestPhase;

    // Keep the phase continuous with the previous window's answer.
    const previous = samples[samples.length - 1];
    if (previous) {
      const unwrapped = phase + Math.round((previous.phase - phase) / previous.period) * previous.period;
      samples.push({ centre, phase: unwrapped, period });
    } else {
      samples.push({ centre, phase, period });
    }
  }

  if (samples.length === 0) {
    return { beats: globalBeats, phaseMs: phase, periodMs: period, support: 0 };
  }

  const phaseAt = (timeMs: number): number => interpolate(samples, timeMs, "phase");
  const periodAt = (timeMs: number): number => interpolate(samples, timeMs, "period");

  const beats: number[] = [];
  let beat = globalBeats[0] ?? phase;
  let guard = 0;
  while (beat <= durationMs && guard < 100_000) {
    guard += 1;
    beats.push(beat);
    const localPhase = phaseAt(beat);
    const localPeriod = periodAt(beat);
    const slot = Math.round((beat - localPhase) / localPeriod);
    const next = localPhase + (slot + 1) * localPeriod;
    if (!(next > beat)) break;
    beat = next;
  }

  if (beats.length < 2) {
    return { beats: globalBeats, phaseMs: phase, periodMs: period, support: 0 };
  }
  return {
    beats: snapBeatsToOnsets(beats, onsets, period),
    phaseMs: phase,
    periodMs: period,
    support: supportCount > 0 ? supportSum / supportCount : 0,
  };
}

/** Linear interpolation across the window samples. */
function interpolate(
  samples: Array<{ centre: number; phase: number; period: number }>,
  timeMs: number,
  key: "phase" | "period",
): number {
  if (samples.length === 0) return 0;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) return 0;
  if (timeMs <= first.centre) return first[key];
  if (timeMs >= last.centre) return last[key];
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    if (!previous || !current) continue;
    if (timeMs > current.centre) continue;
    const span = current.centre - previous.centre;
    if (span <= 0) return current[key];
    const ratio = (timeMs - previous.centre) / span;
    return previous[key] + (current[key] - previous[key]) * ratio;
  }
  return last[key];
}

/**
 * Move each beat onto the attack it sits on, when there is one.
 *
 * A percussive backing marks its own beat far more precisely than a
 * phase search can: the drum hit *is* the beat. Beats with no attack near
 * them — the ones the backing does not mark — are left where the grid put
 * them.
 */
function snapBeatsToOnsets(beats: number[], onsets: BackingOnsets, periodMs: number): number[] {
  const toleranceMs = Math.min(60, periodMs * 0.12);
  return beats.map((beat) => {
    let best = beat;
    let bestDistance = toleranceMs;
    for (let index = 0; index < onsets.onsetTimesMs.length; index += 1) {
      const onset = onsets.onsetTimesMs[index] ?? 0;
      const distance = Math.abs(onset - beat);
      if (distance > bestDistance) continue;
      bestDistance = distance;
      best = onset;
    }
    return best;
  });
}

/**
 * How well a candidate grid lines up with the backing's attacks.
 *
 * Every attack that lands near a grid position contributes, weighted by how
 * close it lands. Attacks that land nowhere contribute nothing, so a grid
 * that is simply in the wrong place scores badly.
 */
function alignmentScore(
  onsets: BackingOnsets,
  phaseMs: number,
  periodMs: number,
  fromMs: number,
  toMs: number,
  toleranceMs = 35,
): number {
  let score = 0;
  for (let index = 0; index < onsets.onsetTimesMs.length; index += 1) {
    const onset = onsets.onsetTimesMs[index] ?? 0;
    if (onset < fromMs - toleranceMs || onset > toMs + toleranceMs) continue;
    const slot = Math.round((onset - phaseMs) / periodMs);
    const gridTime = phaseMs + slot * periodMs;
    const distance = Math.abs(onset - gridTime);
    if (distance > toleranceMs) continue;
    const strength = onsets.onsetStrengths[index] ?? 0;
    // Squared, so a weak event cannot outvote a strong one. With a linear
    // weight a finer grid always wins: it puts a slot nearer to every
    // attack, including the weak ones, and the total grows even though the
    // strong attacks have moved away from their slots.
    score += strength * strength * (1 - distance / toleranceMs);
  }
  return score;
}

/** How much of the grid the backing's attacks actually support. */
function gridConfidence(
  onsets: BackingOnsets,
  beatTimes: number[],
  downbeatOffset: number,
  periodMs: number,
): number {
  if (beatTimes.length === 0) return 0;
  const tolerance = Math.min(60, periodMs * 0.12);
  let supported = 0;
  let downbeatSupported = 0;
  let downbeatCount = 0;
  for (let index = 0; index < beatTimes.length; index += 1) {
    const time = beatTimes[index] ?? 0;
    if (nearestOnsetStrength(onsets, time, tolerance) > 0.1) supported += 1;
    if (((index - downbeatOffset) % 4 + 4) % 4 === 0) {
      downbeatCount += 1;
      if (nearestOnsetStrength(onsets, time, tolerance) > 0.1) downbeatSupported += 1;
    }
  }
  const beatSupport = supported / beatTimes.length;
  const downbeatSupport = downbeatCount > 0 ? downbeatSupported / downbeatCount : beatSupport;
  // A grid that fits every beat but not the bar is still usable; a grid
  // that fits nothing is not.
  return Math.max(0, Math.min(1, beatSupport * 0.5 + downbeatSupport * 0.5));
}

/** The median of a list of numbers. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/**
 * The backing's accents: the attacks that carry the groove.
 *
 * An accent is an onset that is stronger than its neighbours, so the list
 * is about emphasis rather than about every drum hit.
 */
export function detectBackingAccents(
  onsets: BackingOnsets,
  grid: BackingGrid | null,
): BackingAccent[] {
  const accents: BackingAccent[] = [];
  const count = onsets.onsetTimesMs.length;
  if (count === 0) return accents;
  const strengths = onsets.onsetStrengths;
  const sorted = [...strengths].sort((a, b) => b - a);
  const threshold = sorted[Math.floor(sorted.length * 0.35)] ?? 0;

  for (let index = 0; index < count; index += 1) {
    const strength = strengths[index] ?? 0;
    if (strength < threshold) continue;
    const before = strengths[index - 1] ?? 0;
    const after = strengths[index + 1] ?? 0;
    if (strength < before || strength < after) continue;
    const timeMs = onsets.onsetTimesMs[index] ?? 0;
    const onDownbeat = grid ? isOnDownbeat(timeMs, grid) : false;
    accents.push({
      timeMs,
      strength: Math.max(0, Math.min(1, strength)),
      onDownbeat,
    });
  }
  return accents;
}

/** Whether a time falls on the grid's downbeat. */
export function isOnDownbeat(timeMs: number, grid: BackingGrid): boolean {
  const beats = grid.beatTimesMs;
  if (beats.length < 2) return false;
  const period = grid.beatPeriodMs;
  let best = Infinity;
  let bestIndex = 0;
  for (let index = 0; index < beats.length; index += 1) {
    const delta = Math.abs((beats[index] ?? 0) - timeMs);
    if (delta < best) {
      best = delta;
      bestIndex = index;
    }
  }
  if (best > period * 0.5) return false;
  return ((bestIndex - grid.downbeatIndex) % 4 + 4) % 4 === 0;
}

/**
 * Detect harmonic changes in the backing.
 *
 * Chroma is measured per beat and compared with the beat before it: a
 * chord change shows up as a change in the pitch-class balance, and the
 * beat that changes is the beat the change lands on.
 */
export function detectHarmonicChanges(
  pcm: Float32Array,
  sampleRate: number,
  grid: BackingGrid | null,
  supplied: Array<{ startMs: number; endMs?: number; label?: string }> | null | undefined,
): HarmonicChange[] {
  if (supplied && supplied.length > 0) {
    return supplied
      .map((event) => ({
        timeMs: event.startMs,
        source: "supplied" as const,
        ...(event.label === undefined ? {} : { label: event.label }),
      }))
      .sort((a, b) => a.timeMs - b.timeMs);
  }
  if (!grid || grid.beatTimesMs.length < 4) return [];

  const beats = grid.beatTimesMs;
  const chroma = chromaPerBeat(pcm, sampleRate, beats);
  const changes: HarmonicChange[] = [];
  for (let index = 1; index < chroma.length; index += 1) {
    const current = chroma[index];
    const previous = chroma[index - 1];
    const twoBack = chroma[index - 2];
    if (!current || !previous) continue;
    // A change is compared with the beat before *and* the beat two before:
    // a chord change that lands inside a beat's window leaves that beat
    // half old and half new, and only the longer comparison sees it.
    const similarity = cosine(previous, current);
    const similarityTwoBack = twoBack ? cosine(twoBack, current) : 1;
    if (similarity < 0.85 || similarityTwoBack < 0.85) {
      changes.push({ timeMs: beats[index] ?? 0, source: "detected" });
    }
  }
  return changes;
}

/** A 12-bin chroma vector per beat. */
function chromaPerBeat(pcm: Float32Array, sampleRate: number, beats: number[]): number[][] {
  const mono = pcm;
  const windowSize = 4096;
  const result: number[][] = [];
  const window = new Float64Array(windowSize);
  for (let index = 0; index < windowSize; index += 1) {
    window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (windowSize - 1));
  }
  const real = new Float64Array(windowSize);
  const imaginary = new Float64Array(windowSize);
  const binHz = sampleRate / windowSize;

  for (let beatIndex = 0; beatIndex < beats.length; beatIndex += 1) {
    const start = Math.round(((beats[beatIndex] ?? 0) / 1000) * sampleRate);
    if (start < 0 || start + windowSize > mono.length) {
      result.push(new Array(12).fill(0));
      continue;
    }
    for (let index = 0; index < windowSize; index += 1) {
      real[index] = (mono[start + index] ?? 0) * (window[index] ?? 0);
      imaginary[index] = 0;
    }
    fftInPlace(real, imaginary);

    // Spectral whitening: a broadband noise floor carries no pitch, so it is
    // subtracted before the bins are folded into pitch classes. Without
    // this, a drum hit's noise dominates the chroma and a real chord
    // change hides inside it.
    const magnitudes = new Float64Array(windowSize / 2);
    for (let bin = 0; bin < windowSize / 2; bin += 1) {
      magnitudes[bin] = Math.hypot(real[bin] ?? 0, imaginary[bin] ?? 0);
    }
    const whitened = new Float64Array(windowSize / 2);
    const radius = 6;
    for (let bin = 0; bin < windowSize / 2; bin += 1) {
      let sum = 0;
      let count = 0;
      for (let offset = -radius; offset <= radius; offset += 1) {
        const neighbour = bin + offset;
        if (neighbour < 0 || neighbour >= windowSize / 2) continue;
        sum += magnitudes[neighbour] ?? 0;
        count += 1;
      }
      const floor = count > 0 ? sum / count : 0;
      whitened[bin] = Math.max(0, (magnitudes[bin] ?? 0) - floor);
    }

    const chroma = new Array(12).fill(0);
    for (let bin = 2; bin < windowSize / 2; bin += 1) {
      const frequency = bin * binHz;
      if (frequency < 55 || frequency > 2000) continue;
      const magnitude = whitened[bin] ?? 0;
      if (magnitude <= 0) continue;
      const midi = 69 + 12 * Math.log2(frequency / 440);
      const pitchClass = ((Math.round(midi) % 12) + 12) % 12;
      chroma[pitchClass] = (chroma[pitchClass] ?? 0) + magnitude;
    }
    const total = chroma.reduce((sum, value) => sum + value, 0);
    if (total > 0) for (let index = 0; index < 12; index += 1) chroma[index] = (chroma[index] ?? 0) / total;
    result.push(chroma);
  }
  return result;
}

/** The cosine similarity of two vectors. */
function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    dot += left * right;
    normA += left * left;
    normB += right * right;
  }
  if (normA <= 1e-12 || normB <= 1e-12) return 1;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Bring a backing to the analysis rate used for beat tracking. */
export const GRID_ANALYSIS_RATE = 22_050;

/** Resample a backing to the grid analysis rate. */
export function toGridRate(pcm: Float32Array, sampleRate: number): Float32Array {
  return resampleTo(pcm, sampleRate, GRID_ANALYSIS_RATE);
}
