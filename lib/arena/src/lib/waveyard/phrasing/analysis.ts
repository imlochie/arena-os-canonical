/**
 * Vocal phrase analysis.
 *
 * Turns an isolated vocal into the things a fit judgement needs: runs of
 * sound, the silences between them, and the phrases those silences bound.
 *
 * Nothing here knows about a grid. The analysis says *what was sung and
 * where*; deciding whether it sits well against the backing is the fit
 * stage's job, and keeping the two apart is what lets the fit stage use a
 * local grid instead of a fixed one.
 */

import type { GapKind, VocalAnalysis, VocalGap, VocalGroup, VocalPhrase } from "./types.ts";
import {
  type Envelope,
  envelopePercentile,
  envelopePeak,
  frameTimeMs,
  refineAttackTime,
  rmsEnvelope,
  spectralFluxEnvelope,
  toDb,
} from "./signal.ts";

/** Structural knobs for the vocal analysis. */
export type VocalAnalysisOptions = {
  /** A silence at least this long closes a phrase. */
  phraseGapMs?: number;
  /** A silence shorter than this is a breath. */
  breathGapMs?: number;
  /** A group at least this long can be sustained. */
  sustainedMinMs?: number;
  /** Groups shorter than this are folded into their neighbour. */
  minGroupMs?: number;
  /** Attacks closer together than this are one attack. */
  minAttackSpacingMs?: number;
};

/** The default structural knobs. */
export const DEFAULT_VOCAL_OPTIONS: Required<VocalAnalysisOptions> = {
  phraseGapMs: 400,
  breathGapMs: 250,
  sustainedMinMs: 320,
  minGroupMs: 45,
  minAttackSpacingMs: 55,
};

/**
 * Analyse an isolated vocal.
 *
 * The envelope uses an adaptive threshold rather than a fixed one: a
 * whispered verse, a belt and a spoken bridge all sit at different levels,
 * and a fixed floor either loses the quiet ones or admits the room tone
 * into the loud ones.
 */
export function analyseVocal(
  pcm: Float32Array,
  sampleRate: number,
  options: VocalAnalysisOptions = {},
): VocalAnalysis {
  const settings = { ...DEFAULT_VOCAL_OPTIONS, ...options };
  const durationMs = (pcm.length / sampleRate) * 1000;
  const envelope = rmsEnvelope(pcm, sampleRate);
  const peak = envelopePeak(envelope);
  const floor = envelopePercentile(envelope, 15);

  if (peak <= 1e-6 || envelope.values.length === 0) {
    return {
      groups: [],
      gaps: [],
      phrases: [],
      durationMs,
      voicedRatio: 0,
      attackCount: 0,
      levelEnvelopeDb: new Float32Array(0),
      levelFrameMs: envelope.frameMs,
      levelOriginMs: envelope.originMs,
      voicingThresholdDb: -140,
    };
  }

  const openThreshold = floor + (peak - floor) * 0.15;
  const closeThreshold = floor + (peak - floor) * 0.05;

  // --- groups ---------------------------------------------------------------
  const rawGroups: Array<{ startFrame: number; endFrame: number }> = [];
  let openFrame = -1;
  for (let index = 0; index < envelope.values.length; index += 1) {
    const value = envelope.values[index] ?? 0;
    if (openFrame === -1) {
      if (value > openThreshold) openFrame = index;
      continue;
    }
    if (value < closeThreshold) {
      rawGroups.push({ startFrame: openFrame, endFrame: index });
      openFrame = -1;
    }
  }
  if (openFrame !== -1) rawGroups.push({ startFrame: openFrame, endFrame: envelope.values.length - 1 });

  // Fold away blips: a group shorter than minGroupMs joins its neighbour.
  const merged: Array<{ startFrame: number; endFrame: number }> = [];
  for (const group of rawGroups) {
    const duration = (group.endFrame - group.startFrame) * envelope.frameMs;
    const previous = merged[merged.length - 1];
    if (duration < settings.minGroupMs && previous) {
      previous.endFrame = group.endFrame;
      continue;
    }
    if (duration < settings.minGroupMs && !previous && merged.length === 0) {
      // A single blip at the head of the file: keep it, it may be a breath.
      merged.push({ ...group });
      continue;
    }
    merged.push({ ...group });
  }

  // --- attacks --------------------------------------------------------------
  //
  // An attack is a rise in the level envelope that also shows up as
  // spectral flux. Asking for both matters: a note that ends creates a
  // discontinuity that the flux alone reads as an attack, and a held note
  // with vibrato creates a flux peak every cycle. Neither is a new note,
  // and neither is a rise.
  const flux = spectralFluxEnvelope(pcm, sampleRate);
  let fluxPeak = 0;
  for (const value of flux.values) if (value > fluxPeak) fluxPeak = value;
  const fluxThreshold = fluxPeak * 0.12;

  // The flux says *that* something happened; the short level envelope says
  // *when*. A 46 ms analysis window smears an attack over tens of
  // milliseconds, which is far too coarse to measure a phrase's place
  // against the metre, so the timing comes from an 8 ms envelope instead.
  const attackLevel = rmsEnvelope(pcm, sampleRate, 2, 8);

  const attacks: number[] = [];
  for (let frame = 0; frame < flux.values.length; frame += 1) {
    const value = flux.values[frame] ?? 0;
    if (value < fluxThreshold) continue;
    const before = frame > 0 ? (flux.values[frame - 1] ?? 0) : 0;
    const after = frame + 1 < flux.values.length ? (flux.values[frame + 1] ?? 0) : 0;
    if (value < before || value < after) continue;
    const fluxTimeMs = attackTimeFromFlux(flux, frame, value);
    const timeMs = refineAttackTime(attackLevel, fluxTimeMs);
    if (!isLevelRise(envelope, timeMs)) continue;
    attacks.push(timeMs);
  }

  const groups: VocalGroup[] = [];
  for (let index = 0; index < merged.length; index += 1) {
    const group = merged[index] ?? { startFrame: 0, endFrame: 0 };
    const rmsStartMs = frameTimeMs(envelope, group.startFrame);
    const rmsEndMs = frameTimeMs(envelope, group.endFrame) + envelope.frameMs;
    const durationMs = Math.max(0, rmsEndMs - rmsStartMs);

    // The attacks that belong to this group.
    const groupAttacks = attacks.filter(
      (time) => time >= rmsStartMs - 60 && time <= rmsEndMs + 60,
    );
    const startMs = groupAttacks[0] ?? rmsStartMs;
    const endMs = groupAttacks.length > 0
      ? Math.max(rmsEndMs, groupAttacks[groupAttacks.length - 1] ?? rmsEndMs)
      : rmsEndMs;

    const levelDb = toDb(groupLevel(envelope, group.startFrame, group.endFrame));
    const sustainScore = scoreSustain(envelope, group, durationMs, settings.sustainedMinMs);

    groups.push({
      index,
      startMs,
      endMs,
      durationMs: Math.max(0, endMs - startMs),
      kind: sustainScore > 0.5 ? "sustained" : "note",
      attackTimesMs: groupAttacks.length > 0 ? groupAttacks : [startMs],
      levelDb,
      sustainScore,
      pickupScore: 0,
      articulationProtected: sustainScore > 0.5,
    });
  }

  // --- gaps -----------------------------------------------------------------
  const gaps: VocalGap[] = [];
  for (let index = 1; index < groups.length; index += 1) {
    const previous = groups[index - 1];
    const current = groups[index];
    if (!previous || !current) continue;
    const startMs = previous.endMs;
    const endMs = current.startMs;
    const durationMs = Math.max(0, endMs - startMs);
    const kind: GapKind =
      durationMs < settings.breathGapMs
        ? "breath"
        : durationMs < settings.phraseGapMs
          ? "pause"
          : "rest";
    gaps.push({ index: gaps.length, startMs, endMs, durationMs, kind });
  }

  // --- phrases --------------------------------------------------------------
  const phrases: VocalPhrase[] = [];
  let currentGroupIndices: number[] = [];
  let leadingRestMs = 0;
  for (let index = 0; index < groups.length; index += 1) {
    const gap = index === 0 ? null : gaps[index - 1];
    if (gap && gap.kind === "rest") {
      if (currentGroupIndices.length > 0) {
        phrases.push(makePhrase(phrases.length, currentGroupIndices, groups, leadingRestMs, gap.durationMs));
        currentGroupIndices = [];
        leadingRestMs = 0;
      }
      // The rest sits *before* this group, so the group opens the next
      // phrase rather than being swallowed by the break.
      leadingRestMs = gap.durationMs;
    }
    currentGroupIndices.push(index);
  }
  if (currentGroupIndices.length > 0) {
    phrases.push(makePhrase(phrases.length, currentGroupIndices, groups, leadingRestMs, 0));
  }

  // The last group of every phrase is its ending.
  for (const phrase of phrases) {
    const lastIndex = phrase.groupIndices[phrase.groupIndices.length - 1];
    const last = lastIndex === undefined ? undefined : groups[lastIndex];
    if (!last) continue;
    if (last.kind !== "sustained") last.kind = "phrase-ending";
    else last.kind = "phrase-ending";
  }

  let voicedMs = 0;
  for (const group of groups) voicedMs += group.durationMs;

  const levelEnvelopeDb = new Float32Array(envelope.values.length);
  for (let index = 0; index < envelope.values.length; index += 1) {
    levelEnvelopeDb[index] = toDb(envelope.values[index] ?? 0);
  }

  return {
    groups,
    gaps,
    phrases,
    durationMs,
    voicedRatio: durationMs > 0 ? Math.min(1, voicedMs / durationMs) : 0,
    attackCount: groups.reduce((sum, group) => sum + group.attackTimesMs.length, 0),
    levelEnvelopeDb,
    levelFrameMs: envelope.frameMs,
    levelOriginMs: envelope.originMs,
    voicingThresholdDb: toDb(closeThreshold),
  };
}

/**
 * The vocal's level at a time, in dBFS.
 *
 * Used to ask how much vocal is covering a moment of the backing.
 */
export function vocalLevelDbAt(analysis: VocalAnalysis, timeMs: number): number {
  const envelope = analysis.levelEnvelopeDb;
  if (envelope.length === 0) return -140;
  const position = (timeMs - analysis.levelOriginMs) / analysis.levelFrameMs;
  if (position <= 0) return envelope[0] ?? -140;
  if (position >= envelope.length - 1) return envelope[envelope.length - 1] ?? -140;
  const low = Math.floor(position);
  const high = low + 1;
  const fraction = position - low;
  const left = envelope[low] ?? -140;
  const right = envelope[high] ?? -140;
  return left * (1 - fraction) + right * fraction;
}

/**
 * The time an attack happened, from the frame the flux peaked in.
 *
 * The flux of a frame covers a whole analysis window, so the peak is
 * reported at the *start* of the rise rather than at the peak itself:
 * walking back to where the flux first climbed away from the noise gives
 * the attack's own time rather than the middle of the attack.
 */
function attackTimeFromFlux(flux: Envelope, peakFrame: number, peakValue: number): number {
  const threshold = peakValue * 0.15;
  let frame = peakFrame;
  while (frame > 0 && (flux.values[frame - 1] ?? 0) > threshold) frame -= 1;
  return Math.max(0, frameTimeMs(flux, frame) - flux.originMs);
}

/**
 * Is the level envelope rising at a time?
 *
 * The level has to climb within the next few frames for this to be an
 * attack. A decaying tail and a held note's vibrato both produce flux
 * without a rise.
 */
function isLevelRise(envelope: Envelope, timeMs: number): boolean {
  const centre = Math.round((timeMs - envelope.originMs) / envelope.frameMs);
  let before = 0;
  let after = 0;
  for (let offset = -3; offset <= 0; offset += 1) {
    const index = centre + offset;
    if (index < 0 || index >= envelope.values.length) continue;
    before = Math.max(before, envelope.values[index] ?? 0);
  }
  for (let offset = 1; offset <= 3; offset += 1) {
    const index = centre + offset;
    if (index < 0 || index >= envelope.values.length) continue;
    after = Math.max(after, envelope.values[index] ?? 0);
  }
  if (before <= 1e-9) return after > 1e-9;
  return after > before * 1.1;
}

/** The median level of a frame range, in linear amplitude. */
function groupLevel(envelope: Envelope, startFrame: number, endFrame: number): number {
  const values: number[] = [];
  for (let frame = startFrame; frame <= endFrame && frame < envelope.values.length; frame += 1) {
    values.push(envelope.values[frame] ?? 0);
  }
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
}

/**
 * How clearly a group reads as sustained delivery rather than as an
 * attacked note.
 *
 * Three things have to agree: the group is long, it does not re-attack
 * inside itself, and its level does not decay away like a tail.
 */
function scoreSustain(
  envelope: Envelope,
  group: { startFrame: number; endFrame: number },
  durationMs: number,
  sustainedMinMs: number,
): number {
  const frames = group.endFrame - group.startFrame;
  if (frames <= 0) return 0;

  const values: number[] = [];
  for (let frame = group.startFrame; frame <= group.endFrame && frame < envelope.values.length; frame += 1) {
    values.push(envelope.values[frame] ?? 0);
  }
  if (values.length === 0) return 0;
  const peak = Math.max(...values);
  if (peak <= 1e-9) return 0;

  // Stability: how much of the group stays within 12 dB of its own peak.
  // A held note loses a few dB over its length; a decaying tail does not.
  let stableFrames = 0;
  for (const value of values) if (value >= peak * 0.25) stableFrames += 1;
  const stability = stableFrames / values.length;

  // Duration: long enough to be a held note.
  const length = Math.min(1, durationMs / (sustainedMinMs * 2));

  // No re-attack: the envelope has no deep dip that recovers.
  let dips = 0;
  for (let index = 1; index < values.length - 1; index += 1) {
    const previous = values[index - 1] ?? 0;
    const current = values[index] ?? 0;
    const next = values[index + 1] ?? 0;
    if (current < previous * 0.55 && next > current * 1.8) dips += 1;
  }
  const continuity = dips === 0 ? 1 : Math.max(0, 1 - dips / 3);

  return Math.max(0, Math.min(1, stability * 0.45 + length * 0.3 + continuity * 0.25));
}

/** Build a phrase record from its groups. */
function makePhrase(
  index: number,
  groupIndices: number[],
  groups: VocalGroup[],
  leadingRestMs: number,
  trailingRestMs: number,
): VocalPhrase {
  const first = groups[groupIndices[0]];
  const last = groups[groupIndices[groupIndices.length - 1]];
  const attackTimesMs: number[] = [];
  for (const groupIndex of groupIndices) {
    const group = groups[groupIndex];
    if (!group) continue;
    for (const attack of group.attackTimesMs) attackTimesMs.push(attack);
  }
  return {
    index,
    startMs: first?.startMs ?? 0,
    endMs: last?.endMs ?? 0,
    durationMs: Math.max(0, (last?.endMs ?? 0) - (first?.startMs ?? 0)),
    groupIndices,
    attackTimesMs,
    trailingRestMs,
    leadingRestMs,
    attackCount: attackTimesMs.length,
    crossesHarmonicChange: false,
  };
}
