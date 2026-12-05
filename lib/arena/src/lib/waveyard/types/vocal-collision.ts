import { MIN_VOCAL_ACTIVITY_CONFIDENCE, type VocalActivityInterval } from "./vocal-analysis";

export type VocalCollisionEvidence =
  | { status: "measured"; overlapRatio: number; donorActiveMs: number; collisionMs: number }
  | { status: "unavailable" | "no-donor-activity"; overlapRatio: null; donorActiveMs: null; collisionMs: null };

type Range = { startMs: number; endMs: number };

function activityRanges(
  intervals: readonly VocalActivityInterval[] | null,
  startMs: number,
  endMs: number,
): { strong: Range[]; weak: Range[] } | null {
  if (intervals === null) return null;
  const strong: Range[] = [];
  const weak: Range[] = [];
  for (const interval of intervals) {
    if (!Number.isSafeInteger(interval.startMs) || !Number.isSafeInteger(interval.endMs)
      || interval.startMs < 0 || interval.endMs <= interval.startMs
      || !Number.isFinite(interval.confidence) || interval.confidence < 0 || interval.confidence > 1) return null;
    const clipped = { startMs: Math.max(startMs, interval.startMs), endMs: Math.min(endMs, interval.endMs) };
    if (clipped.endMs <= clipped.startMs) continue;
    (interval.confidence >= MIN_VOCAL_ACTIVITY_CONFIDENCE ? strong : weak).push(clipped);
  }
  return { strong: union(strong), weak: union(weak) };
}

function union(ranges: Range[]): Range[] {
  const result: Range[] = [];
  for (const range of ranges.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)) {
    const last = result.at(-1);
    if (last && range.startMs <= last.endMs) last.endMs = Math.max(last.endMs, range.endMs);
    else result.push({ ...range });
  }
  return result;
}

function intersectionMs(left: readonly Range[], right: readonly Range[]): number {
  let a = 0;
  let b = 0;
  let ms = 0;
  while (a < left.length && b < right.length) {
    ms += Math.max(0, Math.min(left[a].endMs, right[b].endMs) - Math.max(left[a].startMs, right[b].startMs));
    if (left[a].endMs < right[b].endMs) a += 1;
    else b += 1;
  }
  return ms;
}

/**
 * Compare BOTH projected performances. Denominator is incoming active vocal
 * time, not the whole selection (which may include intentional rests).
 * Confidence is detector evidence, not calibrated lyrical intelligibility.
 */
export function compareVocalActivityCollision(input: {
  timelineStartMs: number;
  durationMs: number;
  donor: readonly VocalActivityInterval[] | null;
  host: readonly VocalActivityInterval[] | null;
}): VocalCollisionEvidence {
  const unavailable: VocalCollisionEvidence = {
    status: "unavailable", overlapRatio: null, donorActiveMs: null, collisionMs: null,
  };
  const endMs = input.timelineStartMs + input.durationMs;
  if (!Number.isSafeInteger(input.timelineStartMs) || input.timelineStartMs < 0
    || !Number.isSafeInteger(input.durationMs) || input.durationMs <= 0 || !Number.isSafeInteger(endMs)) return unavailable;
  const donor = activityRanges(input.donor, input.timelineStartMs, endMs);
  const host = activityRanges(input.host, input.timelineStartMs, endMs);
  if (!donor || !host || donor.weak.length) return unavailable;
  const donorActiveMs = donor.strong.reduce((ms, range) => ms + range.endMs - range.startMs, 0);
  if (!donorActiveMs) return { status: "no-donor-activity", overlapRatio: null, donorActiveMs: null, collisionMs: null };
  // An uncertain host detection inside an incoming rest cannot collide with
  // that performance. Uncertainty where the donor sings cannot be ignored.
  if (intersectionMs(donor.strong, host.weak) > 0) return unavailable;
  const collisionMs = intersectionMs(donor.strong, host.strong);
  return { status: "measured", overlapRatio: collisionMs / donorActiveMs, donorActiveMs, collisionMs };
}
