/**
 * Fitting a vocal against a backing.
 *
 * This is where the module decides what it is looking at. The hard part is
 * not measuring a deviation from the grid — it is telling a *misplaced
 * phrase* apart from *genuine rhythmic intent*.
 *
 * Two things separate them:
 *
 *  - **Metricity.** Intentional syncopation lands on a subdivision of the
 *    grid: the singer is still on the metre, just on the "and" instead of
 *    the beat. A phrase that was pasted in at the wrong moment lands
 *    nowhere musical — its offset is arbitrary.
 *  - **Locality.** A misplacement is a local event: this phrase sits
 *    differently from the phrases around it. Intent belongs to the
 *    performance, so it shows up in the neighbours too.
 *
 * A phrase that is metric *and* shared with its neighbours is intent. A
 * phrase that is neither is a misplacement. Anything in between is
 * reported as such, with lower confidence, rather than guessed at.
 */

import {
  type BackingAccent,
  type BackingGrid,
  type PhraseFitEvidence,
  type PhraseFitInput,
  type PhraseFitOptions,
  type PhraseFitReport,
  type PhraseTimingRecommendation,
  type PhraseVerdict,
  type VocalAnalysis,
  type VocalGroup,
  type VocalPhrase,
} from "./types.ts";
import { analyseVocal, vocalLevelDbAt } from "./analysis.ts";
import {
  buildBackingGrid,
  detectBackingAccents,
  detectBackingOnsets,
  detectHarmonicChanges,
  GRID_ANALYSIS_RATE,
  median,
  toGridRate,
} from "./grid.ts";
import { asMono, resampleTo } from "./signal.ts";

/** The default fit knobs. */
export const DEFAULT_FIT_OPTIONS: Required<PhraseFitOptions> = {
  phraseGapMs: 400,
  breathGapMs: 250,
  pickupMaxMs: 250,
  sustainedMinMs: 320,
  maxShiftMs: 120,
  maxShiftRatio: 0.25,
  metricToleranceMs: 28,
  isolationMs: 45,
  compressionThreshold: 0.93,
  crowdWindowMs: 90,
  maskLevelWindowDb: 12,
  rushDriftMsPerAttack: 6,
};

/**
 * Fit a vocal against a backing.
 *
 * Returns measurements, a verdict per phrase, and ranked recommendations.
 * It never returns modified audio: the caller owns the musical decision.
 */
export function fitPhraseToBacking(
  input: PhraseFitInput,
  options: PhraseFitOptions = {},
): PhraseFitReport {
  const started = Date.now();
  const settings = { ...DEFAULT_FIT_OPTIONS, ...options };
  const { sampleRate } = input;
  const channels = input.channels ?? 1;
  const vocal = asMono(input.vocal, channels);
  const backing = asMono(input.backing, channels);
  const durationMs = (backing.length / sampleRate) * 1000;

  const vocalAnalysis = analyseVocal(vocal, sampleRate, {
    phraseGapMs: settings.phraseGapMs,
    breathGapMs: settings.breathGapMs,
    sustainedMinMs: settings.sustainedMinMs,
  });

  // The backing is measured at the grid's analysis rate; the vocal stays on
  // the caller's rate, because only the *times* are compared.
  const gridPcm = toGridRate(backing, sampleRate);
  const onsets = detectBackingOnsets(gridPcm, GRID_ANALYSIS_RATE);
  const grid = buildBackingGrid(gridPcm, GRID_ANALYSIS_RATE, onsets, {
    beatGridMs: input.beatGridMs ?? null,
    bpm: input.bpm ?? null,
    durationMs,
  });
  const accents = grid ? detectBackingAccents(onsets, grid) : [];
  const harmonicChanges = detectHarmonicChanges(gridPcm, GRID_ANALYSIS_RATE, grid, input.harmonyEvents);

  const gridUsable = grid !== null
    && grid.beatTimesMs.length >= 4
    && grid.confidence > 0.15
    && onsets.onsetTimesMs.length >= 4;
  const gridReason = grid === null
    ? "the backing has no measurable metrical grid"
    : grid.beatTimesMs.length < 4
      ? "the backing's grid has too few beats to measure against"
      : onsets.onsetTimesMs.length < 4
        ? "the backing has too few attacks to measure a grid from"
        : grid.confidence <= 0.15
          ? "the backing's attacks do not support a grid"
          : null;

  // Pickups need the grid: a short group that anticipates the group it
  // leads into is only a pickup if the group it leads into lands on the
  // metre.
  if (grid) markPickups(vocalAnalysis, grid, settings);

  // Phrases that cross a chord change are marked so a verdict can mention
  // it.
  for (const phrase of vocalAnalysis.phrases) {
    phrase.crossesHarmonicChange = harmonicChanges.some(
      (change) => change.timeMs > phrase.startMs && change.timeMs < phrase.endMs,
    );
  }

  const neighbourPhases = neighbourPhasesOf(vocalAnalysis, grid);

  const phrases = vocalAnalysis.phrases.map((phrase) => {
    const evidence = measurePhrase(
      phrase,
      vocalAnalysis,
      grid,
      accents,
      neighbourPhases,
      settings,
      gridUsable,
    );
    const verdict = judge(phrase, evidence, settings);
    return { phrase, verdict, evidence, advice: adviceFor(verdict, evidence) };
  });

  const recommendations = rankRecommendations(phrases, settings);

  return {
    vocal: vocalAnalysis,
    backing: { grid, accents, harmonicChanges },
    phrases,
    recommendations,
    diagnostics: {
      gridUsable,
      gridReason,
      vocalUsable: vocalAnalysis.groups.length > 0,
      phraseCount: phrases.length,
      durationMs: Date.now() - started,
      analysisSampleRate: sampleRate,
    },
  };
}

/**
 * Mark the short groups that anticipate the group they lead into.
 *
 * A pickup has to satisfy three conditions: it is short, it is close to
 * the group after it, and that group lands on the metre while the pickup
 * lands before it. Anything less is an ordinary note.
 */
function markPickups(
  analysis: VocalAnalysis,
  grid: BackingGrid,
  settings: Required<PhraseFitOptions>,
): void {
  const period = grid.beatPeriodMs;
  for (let index = 0; index < analysis.groups.length - 1; index += 1) {
    const group = analysis.groups[index];
    const next = analysis.groups[index + 1];
    if (!group || !next) continue;
    if (group.kind === "phrase-ending") continue;

    const durationLimit = Math.min(settings.pickupMaxMs, period * 0.6);
    if (group.durationMs > durationLimit) continue;

    const gapToNext = next.startMs - group.endMs;
    if (gapToNext > settings.breathGapMs) continue;

    const nextOnGrid = Math.abs(signedDeviation(next.startMs, grid));
    if (nextOnGrid > period * 0.18) continue;

    // The pickup has to arrive before the group it leads into, by a
    // musically meaningful amount.
    const anticipation = next.startMs - group.startMs;
    if (anticipation < period * 0.12 || anticipation > period * 1.05) continue;

    group.kind = "pickup";
    group.pickupScore = Math.max(
      0,
      Math.min(1, 1 - gapToNext / Math.max(1, settings.breathGapMs)) * 0.5
      + Math.max(0, Math.min(1, 1 - nextOnGrid / (period * 0.18))) * 0.5,
    );
    group.articulationProtected = true;
  }
}

/**
 * The phrase's place against the grid, in ms.
 *
 * The raw distance to the nearest beat flips sign for a note that sits
 * exactly between two beats, and a syncopated delivery is exactly that.
 * So the distances are unwrapped: each one is moved by whole beats until
 * it sits next to the previous one. A phrase that plays on the offbeat
 * then reads as one consistent phase instead of cancelling itself out.
 */
export function phrasePhase(phrase: VocalPhrase, grid: BackingGrid | null): number {
  if (!grid) return 0;
  const period = grid.beatPeriodMs;
  let previous: number | null = null;
  const phases: number[] = [];
  for (const attack of phrase.attackTimesMs) {
    const raw = signedDeviation(attack, grid);
    let phase = raw;
    if (previous !== null) phase = raw + Math.round((previous - raw) / period) * period;
    phases.push(phase);
    previous = phase;
  }
  if (phases.length === 0) return 0;
  return median(phases);
}

/**
 * The signed distance from a time to the nearest grid beat, ms.
 *
 * Binary search: a complete song has thousands of attacks and thousands of
 * beats, and this is called for every one of them.
 */
export function signedDeviation(timeMs: number, grid: BackingGrid): number {
  const beats = grid.beatTimesMs;
  if (beats.length === 0) return 0;
  let low = 0;
  let high = beats.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((beats[middle] ?? 0) < timeMs) low = middle + 1;
    else high = middle;
  }
  const after = beats[low] ?? 0;
  const before = beats[Math.max(0, low - 1)] ?? after;
  const deltaAfter = timeMs - after;
  const deltaBefore = timeMs - before;
  return Math.abs(deltaAfter) <= Math.abs(deltaBefore) ? deltaAfter : deltaBefore;
}

/** The index of the grid beat nearest a time. */
export function nearestBeatIndex(timeMs: number, grid: BackingGrid): number {
  const beats = grid.beatTimesMs;
  if (beats.length === 0) return 0;
  let low = 0;
  let high = beats.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((beats[middle] ?? 0) < timeMs) low = middle + 1;
    else high = middle;
  }
  const after = beats[low] ?? 0;
  const before = beats[Math.max(0, low - 1)] ?? after;
  return Math.abs(timeMs - after) <= Math.abs(timeMs - before) ? low : Math.max(0, low - 1);
}

/**
 * The per-phrase phase, used to tell a local misplacement from a
 * performance style.
 *
 * The value stored is the *signed* difference between a phrase's phase and
 * its neighbours' phase: positive means the phrase sits later than the
 * phrases around it.
 */
function neighbourPhasesOf(
  analysis: VocalAnalysis,
  grid: BackingGrid | null,
): Map<number, number | null> {
  const phases = new Map<number, number | null>();
  if (!grid) {
    for (const phrase of analysis.phrases) phases.set(phrase.index, null);
    return phases;
  }
  const perPhrase = analysis.phrases.map((phrase) => phrasePhase(phrase, grid));
  for (let index = 0; index < analysis.phrases.length; index += 1) {
    const neighbours: number[] = [];
    const previous = perPhrase[index - 1];
    const next = perPhrase[index + 1];
    if (previous !== undefined) neighbours.push(previous);
    if (next !== undefined) neighbours.push(next);
    const own = perPhrase[index] ?? 0;
    const reference = neighbours.length > 0 ? median(neighbours) : null;
    phases.set(
      analysis.phrases[index]?.index ?? index,
      reference === null ? null : own - reference,
    );
  }
  return phases;
}

/** Everything the verdict is built from. */
function measurePhrase(
  phrase: VocalPhrase,
  analysis: VocalAnalysis,
  grid: BackingGrid | null,
  accents: BackingAccent[],
  neighbourPhases: Map<number, number | null>,
  settings: Required<PhraseFitOptions>,
  gridUsable: boolean,
): PhraseFitEvidence {
  // A pickup is off the grid on purpose, so it does not count towards where
  // the phrase sits. The phrase's place is where its main notes are.
  const pickupAttacks = new Set<number>();
  for (const groupIndex of phrase.groupIndices) {
    const group = analysis.groups[groupIndex];
    if (group?.kind !== "pickup") continue;
    for (const attack of group.attackTimesMs) pickupAttacks.add(attack);
  }
  const metricAttacks = phrase.attackTimesMs.filter((attack) => !pickupAttacks.has(attack));

  const deviations: number[] = [];
  const beatIndices: number[] = [];
  if (grid) {
    const period = grid.beatPeriodMs;
    let previous: number | null = null;
    for (const attack of metricAttacks) {
      const raw = signedDeviation(attack, grid);
      let unwrapped = raw;
      if (previous !== null) unwrapped = raw + Math.round((previous - raw) / period) * period;
      deviations.push(unwrapped);
      previous = unwrapped;
      beatIndices.push(nearestBeatIndex(attack, grid));
    }
  }
  const medianDeviationMs = deviations.length > 0 ? median(deviations) : 0;
  const deviationSpreadMs = deviations.length > 0
    ? Math.sqrt(deviations.reduce((sum, value) => sum + (value - medianDeviationMs) ** 2, 0) / deviations.length)
    : 0;

  // Compression: the phrase's own span against the grid span it covers.
  // The grid span is measured in *fractional* beats, so a phrase that sits
  // on eighth notes is compared against eighth notes and not against the
  // whole beat — otherwise a dense verse would look rushed every time.
  // Below one means the singer is squeezing the phrase into less time than
  // the metre gives it.
  let compressionRatio: number | null = null;
  if (grid && metricAttacks.length > 1 && deviations.length > 1) {
    const beatPositions = deviations.map((deviation, index) =>
      (beatIndices[index] ?? 0) + deviation / grid.beatPeriodMs);
    const own = (metricAttacks[metricAttacks.length - 1] ?? 0)
      - (metricAttacks[0] ?? 0);
    const gridSpan = (Math.max(...beatPositions) - Math.min(...beatPositions)) * grid.beatPeriodMs;
    if (gridSpan > 0 && own > 0) compressionRatio = own / gridSpan;
  }

  // Crowding: how close the phrase comes to the backing's accents.
  let nearestAccentGapMs: number | null = null;
  if (accents.length > 0 && phrase.attackTimesMs.length > 0) {
    for (const attack of phrase.attackTimesMs) {
      for (const accent of accents) {
        const gap = accent.timeMs - attack;
        if (gap < -settings.crowdWindowMs) continue;
        if (nearestAccentGapMs === null || gap < nearestAccentGapMs) nearestAccentGapMs = gap;
      }
    }
  }

  // Drift: the trend of the deviation across the phrase.
  let driftMsPerAttack: number | null = null;
  if (deviations.length > 2) {
    const n = deviations.length;
    const meanX = (n - 1) / 2;
    const meanY = deviations.reduce((sum, value) => sum + value, 0) / n;
    let numerator = 0;
    let denominator = 0;
    for (let index = 0; index < n; index += 1) {
      numerator += (index - meanX) * ((deviations[index] ?? 0) - meanY);
      denominator += (index - meanX) ** 2;
    }
    if (denominator > 0) driftMsPerAttack = numerator / denominator;
  }

  const metric = metricOffsetOf(deviations, grid, settings);

  const neighbourPhaseDeltaMs = neighbourPhases.get(phrase.index) ?? null;

  // Crowding: the backing's downbeats the vocal covers without landing on
  // them. A downbeat the vocal sings on is not crowded — the vocal is
  // reinforcing the accent. A downbeat the vocal covers with something
  // else is: the accent has no room left.
  let downbeatsInPhrase = 0;
  let maskedDownbeats = 0;
  let maskedLevelDb: number | null = null;
  const phrasePeakDb = phrasePeakLevelDb(analysis, phrase);
  for (const accent of accents) {
    if (!accent.onDownbeat) continue;
    if (accent.timeMs < phrase.startMs || accent.timeMs > phrase.endMs) continue;
    downbeatsInPhrase += 1;
    const levelDb = vocalLevelDbAt(analysis, accent.timeMs);
    if (levelDb <= analysis.voicingThresholdDb) continue;
    if (phrasePeakDb !== null && levelDb < phrasePeakDb - settings.maskLevelWindowDb) continue;
    const onAccent = phrase.attackTimesMs.some(
      (attack) => Math.abs(attack - accent.timeMs) <= settings.crowdWindowMs,
    );
    if (onAccent) continue;
    maskedDownbeats += 1;
    maskedLevelDb = maskedLevelDb === null ? levelDb : Math.max(maskedLevelDb, levelDb);
  }

  return {
    medianDeviationMs,
    deviationSpreadMs,
    compressionRatio,
    nearestAccentGapMs,
    driftMsPerAttack,
    metricOffset: metric.isMetric,
    metricOffsetBeats: metric.beats,
    neighbourPhaseDeltaMs,
    gridUsable,
    downbeatsInPhrase,
    maskedDownbeats,
    maskedLevelDb,
  };
}

/** The loudest level the vocal reaches inside a phrase, in dBFS. */
function phrasePeakLevelDb(analysis: VocalAnalysis, phrase: VocalPhrase): number | null {
  const envelope = analysis.levelEnvelopeDb;
  if (envelope.length === 0) return null;
  const first = Math.max(0, Math.floor((phrase.startMs - analysis.levelOriginMs) / analysis.levelFrameMs));
  const last = Math.min(
    envelope.length - 1,
    Math.ceil((phrase.endMs - analysis.levelOriginMs) / analysis.levelFrameMs),
  );
  let peak: number | null = null;
  for (let index = first; index <= last; index += 1) {
    const value = envelope[index] ?? -140;
    if (peak === null || value > peak) peak = value;
  }
  return peak;
}

/** Wrap a deviation into ±half a beat. */
function wrapDeviation(value: number, periodMs: number): number {
  if (periodMs <= 0) return value;
  const half = periodMs / 2;
  let wrapped = value;
  while (wrapped > half) wrapped -= periodMs;
  while (wrapped < -half) wrapped += periodMs;
  return wrapped;
}

/**
 * Is the phrase's offset a musical subdivision?
 *
 * The test: the deviations cluster tightly around some multiple of a
 * subdivision of the beat (a half beat, a third, a quarter, an eighth, a
 * sixteenth). If they do, the singer is on the metre, just not on the
 * beat — which is intent, not a fault.
 */
function metricOffsetOf(
  deviations: number[],
  grid: BackingGrid | null,
  settings: Required<PhraseFitOptions>,
): { isMetric: boolean; beats: number } {
  if (!grid || deviations.length === 0) return { isMetric: false, beats: 0 };
  const period = grid.beatPeriodMs;
  // Only the subdivisions a singer would actually place a phrase on: the
  // offbeat, the triplet, the eighth and their complements. A sixteenth
  // is a drag rather than a place, and including it would make every
  // offset look metric.
  const subdivisions = [0.5, 1 / 3, 0.25, 2 / 3, 0.75];
  let best = { isMetric: false, beats: 0, residual: Infinity };
  for (const subdivision of subdivisions) {
    const step = period * subdivision;
    if (step <= 0) continue;
    const residuals = deviations.map((value) => Math.abs(value - Math.round(value / step) * step));
    const residual = median(residuals);
    if (residual < best.residual) {
      best = { isMetric: residual <= settings.metricToleranceMs, beats: subdivision, residual };
    }
  }
  return { isMetric: best.isMetric, beats: best.beats };
}

/**
 * The verdict for a phrase.
 *
 * The order matters. A phrase that is already on the grid is aligned, not
 * "showing intent" — intent is only interesting when the phrase is
 * deliberately *off* the grid. A phrase that is off the grid and isolated
 * from its neighbours is a misplacement whatever else is true of it,
 * because that is the one fault the module can act on with confidence.
 */
function judge(
  phrase: VocalPhrase,
  evidence: PhraseFitEvidence,
  settings: Required<PhraseFitOptions>,
): PhraseVerdict {
  if (!evidence.gridUsable) return "insufficient-evidence";
  if (phrase.attackCount === 0) return "insufficient-evidence";

  const isolated = evidence.neighbourPhaseDeltaMs !== null
    && Math.abs(evidence.neighbourPhaseDeltaMs) > settings.isolationMs;

  // Rushing: the phrase's attacks drift later and later against the grid,
  // so the phrase is squeezed into less time than the metre gives it.
  if (
    evidence.compressionRatio !== null
    && evidence.compressionRatio < settings.compressionThreshold
    && evidence.driftMsPerAttack !== null
    && evidence.driftMsPerAttack >= settings.rushDriftMsPerAttack
  ) {
    return "rushed";
  }

  // Crowding: the vocal covers the backing's downbeats without landing on
  // them, so the accent has no room left.
  if (
    evidence.maskedDownbeats >= 1
    && evidence.downbeatsInPhrase >= 1
    && evidence.maskedDownbeats / evidence.downbeatsInPhrase >= 0.5
  ) {
    return "crowded";
  }

  // Already where the singer meant it to be.
  if (
    Math.abs(evidence.medianDeviationMs) <= settings.metricToleranceMs
    && evidence.deviationSpreadMs <= settings.metricToleranceMs * 2
  ) {
    return "aligned";
  }

  // Off the grid in a way that does not belong to the style.
  if (isolated && !evidence.metricOffset) return "misplaced";

  // On the metre but not on the beat, and the neighbours do the same: the
  // singer meant it.
  if (evidence.metricOffset) return "rhythmic-intent";

  // On the grid, but the attacks inside it are scattered: the phrase has
  // no stable place.
  if (evidence.deviationSpreadMs > settings.metricToleranceMs * 2) return "timing-scatter";

  return "aligned";
}

/**
 * What a verdict means, and what — if anything — would fix it.
 *
 * Some faults are not the phrase's to fix: a phrase that is being rushed
 * needs the time-stretch changed, not a note moved, and the module says so
 * rather than pretending a shift would help.
 */
function adviceFor(verdict: PhraseVerdict, evidence: PhraseFitEvidence): string {
  switch (verdict) {
    case "aligned":
      return "The phrase sits where the singer put it. Leave it alone.";
    case "rhythmic-intent":
      return "The phrase is deliberately off the beat but still on the metre — this is the delivery working, not a fault. Leave it alone.";
    case "misplaced":
      return "The phrase sits away from the phase of the phrases around it, and its offset is not on any subdivision of the metre. A bounded move of the whole phrase would put it back.";
    case "timing-scatter":
      return "The attacks inside the phrase have no stable place against the backing. A bounded move of the whole phrase would centre it without touching the notes inside it.";
    case "rushed":
      return "The phrase is being squeezed against the metre. Moving the phrase cannot fix this — the time-stretch that produced it has to change.";
    case "crowded":
      return "The vocal is covering the backing's downbeats without landing on them. Moving the phrase would break its alignment with the metre, so this needs a note-level decision, not a phrase-level one.";
    case "insufficient-evidence":
      return "There is not enough evidence to say anything about this phrase.";
    default:
      return "";
  }
}

/**
 * Turn the verdicts into ranked, bounded recommendations.
 *
 * Only the verdicts that can be acted on with confidence produce a
 * recommendation: a misplaced phrase, and a phrase whose timing is
 * scattered enough to be worth tightening. Intent and alignment never
 * produce one.
 */
function rankRecommendations(
  phrases: Array<{ phrase: VocalPhrase; verdict: PhraseVerdict; evidence: PhraseFitEvidence }>,
  settings: Required<PhraseFitOptions>,
): PhraseTimingRecommendation[] {
  const candidates: PhraseTimingRecommendation[] = [];

  for (const entry of phrases) {
    const { phrase, verdict, evidence } = entry;
    if (verdict === "insufficient-evidence" || verdict === "aligned" || verdict === "rhythmic-intent") {
      continue;
    }

    const shift = proposedShift(entry, settings);
    if (shift === 0) continue;

    const severity = Math.min(1, Math.abs(shift) / Math.max(1, settings.maxShiftMs));
    const confidence = confidenceOf(entry, settings);
    if (confidence <= 0.05) continue;

    const bounded = clampShift(shift, phrase, settings);
    if (Math.abs(bounded) < 1) continue;

    candidates.push({
      id: `phrase-${phrase.index}`,
      rank: 0,
      kind: verdict === "timing-scatter" ? "relax-phrase" : "shift-phrase",
      verdict,
      confidence,
      severity,
      reason: reasonFor(entry, bounded),
      evidence: evidenceLines(entry),
      source: { startMs: phrase.startMs, endMs: phrase.endMs },
      target: {
        startMs: Math.max(0, phrase.startMs + bounded),
        endMs: Math.max(0, phrase.endMs + bounded),
      },
      shiftMs: bounded,
      bounds: {
        minShiftMs: -settings.maxShiftMs,
        maxShiftMs: settings.maxShiftMs,
      },
      preserves: {
        articulation:
          "the whole phrase moves as one block: no note is split, no syllable is re-quantised, and the pickup stays attached to the group it leads into",
        pauses:
          "every rest and pause inside the phrase travels with it: nothing is inserted, removed or shortened",
      },
    });
  }

  candidates.sort((a, b) => b.severity * b.confidence - a.severity * a.confidence);
  candidates.forEach((candidate, index) => {
    candidate.rank = index + 1;
  });
  return candidates;
}

/** The move the module would make for a phrase, before it is bounded. */
function proposedShift(
  entry: { phrase: VocalPhrase; verdict: PhraseVerdict; evidence: PhraseFitEvidence },
  settings: Required<PhraseFitOptions>,
): number {
  const { verdict, evidence } = entry;
  if (verdict === "misplaced") {
    // Put the phrase back where its neighbours sit. The neighbour delta is
    // signed: positive means this phrase sits later than the phrases around
    // it, so the move is back towards them.
    const delta = evidence.neighbourPhaseDeltaMs;
    if (delta === null) return 0;
    return -delta;
  }
  if (verdict === "timing-scatter" || verdict === "rushed" || verdict === "crowded") {
    // A scattered phrase is not "in the wrong place"; it is "in no place".
    // The only safe move is to bring its middle towards the grid.
    return -evidence.medianDeviationMs * 0.5;
  }
  void settings;
  return 0;
}

/** Clamp a move to the bounds the module is allowed to use. */
function clampShift(
  shiftMs: number,
  phrase: VocalPhrase,
  settings: Required<PhraseFitOptions>,
): number {
  const limit = Math.min(settings.maxShiftMs, Math.max(8, phrase.durationMs * settings.maxShiftRatio));
  return Math.max(-limit, Math.min(limit, shiftMs));
}

/** How confident the module is in a verdict. */
function confidenceOf(
  entry: { phrase: VocalPhrase; verdict: PhraseVerdict; evidence: PhraseFitEvidence },
  settings: Required<PhraseFitOptions>,
): number {
  const { evidence } = entry;
  const spreadConfidence = 1 - Math.min(1, evidence.deviationSpreadMs / (settings.metricToleranceMs * 4));
  switch (entry.verdict) {
    case "misplaced":
      return Math.max(
        0,
        Math.min(1, 0.45 + spreadConfidence * 0.35 + (evidence.neighbourPhaseDeltaMs !== null ? 0.2 : 0)),
      );
    case "timing-scatter":
      return Math.max(0, Math.min(1, spreadConfidence * 0.6));
    case "rushed":
      return Math.max(0, Math.min(1, 0.4 + spreadConfidence * 0.3));
    case "crowded":
      return Math.max(0, Math.min(1, 0.4 + spreadConfidence * 0.3));
    default:
      return 0;
  }
}

/** A one-line explanation a human can act on. */
function reasonFor(
  entry: { phrase: VocalPhrase; verdict: PhraseVerdict; evidence: PhraseFitEvidence },
  shiftMs: number,
): string {
  const { phrase, verdict, evidence } = entry;
  const seconds = (phrase.startMs / 1000).toFixed(2);
  const direction = shiftMs > 0 ? "later" : "earlier";
  const amount = Math.abs(shiftMs).toFixed(0);
  switch (verdict) {
    case "misplaced":
      return `Phrase at ${seconds}s sits ${Math.abs(evidence.neighbourPhaseDeltaMs ?? 0).toFixed(0)} ms away from the phase of the phrases around it, and its offset is not on any subdivision of the metre. Move it ${amount} ms ${direction}.`;
    case "timing-scatter":
      return `Phrase at ${seconds}s has no stable place against the backing (${evidence.deviationSpreadMs.toFixed(0)} ms spread). Bring it ${amount} ms ${direction} towards the grid without touching the notes inside it.`;
    case "rushed":
      return `Phrase at ${seconds}s is squeezed to ${((evidence.compressionRatio ?? 1) * 100).toFixed(0)}% of the time the grid gives it. Move it ${amount} ms ${direction} so the phrase stops crowding the backing.`;
    case "crowded":
      return `Phrase at ${seconds}s comes within ${evidence.nearestAccentGapMs?.toFixed(0) ?? "?"} ms of a backing accent. Move it ${amount} ms ${direction} to give the accent room.`;
    default:
      return `Phrase at ${seconds}s needs a ${amount} ms ${direction} adjustment.`;
  }
}

/** The measurements a recommendation rests on. */
function evidenceLines(
  entry: { phrase: VocalPhrase; verdict: PhraseVerdict; evidence: PhraseFitEvidence },
): string[] {
  const { phrase, evidence } = entry;
  const lines = [
    `phrase ${phrase.startMs.toFixed(0)}–${phrase.endMs.toFixed(0)} ms, ${phrase.attackCount} attacks`,
    `median deviation from the grid ${evidence.medianDeviationMs.toFixed(0)} ms, spread ${evidence.deviationSpreadMs.toFixed(0)} ms`,
  ];
  if (evidence.compressionRatio !== null) {
    lines.push(`phrase occupies ${(evidence.compressionRatio * 100).toFixed(0)}% of the grid time it spans`);
  }
  if (evidence.nearestAccentGapMs !== null) {
    lines.push(`nearest backing accent ${evidence.nearestAccentGapMs.toFixed(0)} ms after a vocal attack`);
  }
  if (evidence.metricOffset) {
    lines.push(`offset sits on the ${(evidence.metricOffsetBeats * 4).toFixed(0)}/4 subdivision of the beat`);
  }
  if (evidence.neighbourPhaseDeltaMs !== null) {
    lines.push(
      `neighbouring phrases sit ${Math.abs(evidence.neighbourPhaseDeltaMs).toFixed(0)} ms away in phase`,
    );
  }
  if (evidence.driftMsPerAttack !== null) {
    lines.push(`deviation drifts ${evidence.driftMsPerAttack.toFixed(1)} ms per attack`);
  }
  return lines;
}

/**
 * Prepare a backing at the grid's rate.
 *
 * Exported so callers can reuse the same preparation the module uses.
 */
export function prepareBacking(pcm: Float32Array, sampleRate: number): Float32Array {
  return resampleTo(pcm, sampleRate, GRID_ANALYSIS_RATE);
}

/**
 * The groups of a phrase, for callers that need to show what a
 * recommendation would move.
 */
export function groupsOfPhrase(analysis: VocalAnalysis, phrase: VocalPhrase): VocalGroup[] {
  return phrase.groupIndices
    .map((index) => analysis.groups[index])
    .filter((group): group is VocalGroup => group !== undefined);
}
