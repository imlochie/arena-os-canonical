import { evaluateAutomation, normaliseAutomationPoints } from "./arrangement-automation";
import type { VocalActivityInterval } from "./vocal-analysis";

export type AudibleTimelineWindow = { startMs: number; endMs: number };

/**
 * Positive-gain spans under the SAME clamped, piecewise-linear volume lane used
 * for playback/export. This models explicit fader silence, not perceived
 * loudness, waveform activity or insert processing. No audibility threshold is
 * invented: a positive fade remains potentially audible.
 */
export function positiveVolumeWindows(input: {
  timelineStartMs: number;
  durationMs: number;
  staticVolume: number;
  points: unknown;
}): AudibleTimelineWindow[] | null {
  const { timelineStartMs: startMs, durationMs, staticVolume } = input;
  const endMs = startMs + durationMs;
  const points = normaliseAutomationPoints("volume", input.points);
  if (!points || !Number.isSafeInteger(startMs) || startMs < 0
    || !Number.isSafeInteger(durationMs) || durationMs <= 0 || !Number.isSafeInteger(endMs)
    || !Number.isFinite(staticVolume) || staticVolume < 0 || staticVolume > 2) return null;
  const knots = [
    { timelineMs: startMs, value: evaluateAutomation(points, startMs, staticVolume) },
    ...points.filter((point) => point.timelineMs > startMs && point.timelineMs < endMs),
    { timelineMs: endMs, value: evaluateAutomation(points, endMs, staticVolume) },
  ];
  const result: AudibleTimelineWindow[] = [];
  for (let index = 1; index < knots.length; index += 1) {
    const left = knots[index - 1];
    const right = knots[index];
    if (left.value === 0 && right.value === 0) continue;
    const previous = result.at(-1);
    if (previous?.endMs === left.timelineMs) previous.endMs = right.timelineMs;
    else result.push({ startMs: left.timelineMs, endMs: right.timelineMs });
  }
  return result;
}

/** Keep detector confidence (including uncertainty), but remove explicit fader silence. */
export function activityWithinAudibleWindows(
  activity: readonly VocalActivityInterval[] | null,
  windows: readonly AudibleTimelineWindow[] | null,
): VocalActivityInterval[] | null {
  if (activity === null || windows === null) return null;
  const result: VocalActivityInterval[] = [];
  for (const interval of activity) {
    for (const window of windows) {
      const startMs = Math.max(interval.startMs, window.startMs);
      const endMs = Math.min(interval.endMs, window.endMs);
      if (endMs > startMs) result.push({ startMs, endMs, confidence: interval.confidence });
    }
  }
  return result;
}
