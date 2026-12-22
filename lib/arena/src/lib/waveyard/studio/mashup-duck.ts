/**
 * The mashup duck — how the instrumental bed answers the vocal.
 *
 * The mix bus ducks the bed under the vocal so the vocal sits in front.
 * The renderer's own comment says the bed is "ducked by a smoothed
 * trapezoid under **active** vocals", but the trapezoid it used was the
 * PLAN's segment window: a time range, not an activity measurement.
 *
 * That difference is audible on real material. A real vocal is not
 * continuously loud across a segment — it has count-in silence, breaths,
 * rests between phrases, and a decaying tail. Measured on the CC0 Holizna
 * bed with the MTG Turkish-makam vocal (219.9 s, of which ~24 s is leading
 * silence), the plan-driven duck pulled the bed down by the full 2.85 dB in
 * 269 of the 387 measured 400 ms windows of the segment — every window in
 * which the vocal was silent. The instrumental was scooped out for over two
 * minutes of a three-minute render where nobody was singing.
 *
 * This module builds the duck curve from the vocal itself:
 *
 *   1. the vocal is reconstructed exactly as the mix will play it (the
 *      segment's stretched/pitched PCM, the segment's fade, and the mix
 *      bus's vocal gain), so the duck tracks what the listener hears;
 *   2. a short-window level follower measures that signal;
 *   3. the level is mapped to a duck depth relative to the segment's own
 *      peak: silence is 0, ordinary singing is 1;
 *   4. the depth is smoothed with a fast attack and a slow release, so the
 *      bed steps down under a phrase and recovers afterwards instead of
 *      chattering.
 *
 * The floor is deliberately relative (45 dB below the segment's peak) and
 * not absolute: a quiet take must still duck, and a loud take must still
 * release between phrases.
 *
 * Nothing here decides WHAT to mix. The plan owns the arrangement; this
 * module only answers "how much is the bed giving way right now".
 */

import type { StereoBuffer } from "../mixer/dsp";

/** Duck depth is 0 this far below the segment's own peak (silence). */
export const MASHUP_DUCK_FLOOR_DB = 45;
/** Duck depth is 1 this far below the segment's own peak (full duck). */
export const MASHUP_DUCK_FULL_DB = 12;
/** How fast the bed steps down when the vocal arrives. */
export const MASHUP_DUCK_ATTACK_MS = 5;
/** How slowly the bed comes back after the vocal leaves. */
export const MASHUP_DUCK_RELEASE_MS = 160;
/** Resolution of the duck curve. 1 ms is far finer than the release time. */
export const MASHUP_DUCK_HOP_MS = 1;

export type MashupDuckSegment = {
  /** Output-timeline frame where the segment starts. */
  startFrame: number;
  /** The segment's vocal PCM, already stretched and pitched. */
  pcm: StereoBuffer;
  /** The gain the mix applies to the vocal at an output frame (0..1). */
  gainAt: (frame: number) => number;
};

/**
 * A duck curve over the output timeline, at `MASHUP_DUCK_HOP_MS`
 * resolution. Index `i` covers output frames
 * `[i * hop, (i + 1) * hop)`.
 */
export type MashupDuckCurve = {
  /** Duck depth per hop (0 = bed at unity, 1 = bed at full duck). */
  depth: Float32Array;
  /** Frames per hop. */
  hop: number;
};

/**
 * Build the duck curve for a set of vocal segments.
 *
 * The mix bus's vocal gain is deliberately NOT an input: it is a uniform
 * scalar, and the mapping below is relative to the segment's own peak, so
 * a uniform gain cannot change the curve. What shapes the curve is the
 * vocal's envelope and the segment's own fade, both of which the caller
 * supplies.
 */
export function buildMashupDuckCurve(
  segments: readonly MashupDuckSegment[],
  totalFrames: number,
  sampleRate: number,
): MashupDuckCurve {
  const hop = Math.max(1, Math.round((sampleRate * MASHUP_DUCK_HOP_MS) / 1000));
  const hops = Math.max(1, Math.ceil(totalFrames / hop));
  const depth = new Float32Array(hops);

  for (const segment of segments) {
    const frames = segment.pcm.length >> 1;
    if (frames === 0) continue;
    const startHop = Math.floor(segment.startFrame / hop);
    const hopsForSegment = Math.ceil(frames / hop);
    if (startHop >= hops) continue;

    // 1. The vocal exactly as the mix will play it.
    const signal = new Float32Array(hopsForSegment);
    let peakLevel = 0;
    for (let index = 0; index < hopsForSegment; index += 1) {
      const frame = segment.startFrame + index * hop;
      let sum = 0;
      const first = index * hop;
      const last = Math.min(frames, first + hop);
      for (let i = first; i < last; i += 1) {
        const value = (segment.pcm[i * 2]! + segment.pcm[i * 2 + 1]!) * 0.5;
        sum += value * value;
      }
      const count = Math.max(1, last - first);
      const rms = Math.sqrt(sum / count);
      const gain = segment.gainAt(frame);
      const level = rms * gain;
      signal[index] = level;
      if (level > peakLevel) peakLevel = level;
    }
    if (peakLevel <= 0) continue;

    // 2. Level -> depth, relative to this segment's own peak.
    const peakDb = 20 * Math.log10(peakLevel);
    const floorDb = peakDb - MASHUP_DUCK_FLOOR_DB;
    const fullDb = peakDb - MASHUP_DUCK_FULL_DB;
    const span = fullDb - floorDb;

    // 3. Fast attack, slow release.
    const attack = 1 - Math.exp(-MASHUP_DUCK_HOP_MS / MASHUP_DUCK_ATTACK_MS);
    const release = 1 - Math.exp(-MASHUP_DUCK_HOP_MS / MASHUP_DUCK_RELEASE_MS);
    let smoothed = 0;
    for (let index = 0; index < hopsForSegment; index += 1) {
      const level = signal[index]!;
      const db = level > 0 ? 20 * Math.log10(level) : -Infinity;
      let target = db <= floorDb ? 0 : Math.min(1, (db - floorDb) / span);
      if (target > smoothed) smoothed += (target - smoothed) * attack;
      else smoothed += (target - smoothed) * release;
      const timelineHop = startHop + index;
      if (timelineHop >= hops) break;
      if (smoothed > depth[timelineHop]!) depth[timelineHop] = smoothed;
    }
  }

  return { depth, hop };
}

/** The duck depth at an output frame. */
export function duckDepthAt(curve: MashupDuckCurve, frame: number): number {
  if (curve.depth.length === 0) return 0;
  const index = Math.floor(frame / curve.hop);
  if (index < 0) return curve.depth[0]!;
  if (index >= curve.depth.length) return curve.depth[curve.depth.length - 1]!;
  return curve.depth[index]!;
}
