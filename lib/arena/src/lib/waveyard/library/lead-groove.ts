import { shareStablePulse } from "./live-passage";

/** The mix keeps its saved source positions. Change the clock that advances
 * those positions, so a lead reversal never needs replacement audio or a seek. */
export type GrooveRoute = {
  role: string;
  stretch: number;
  offsetMs: number;
  startMs: number;
  durationMs: number;
};
export type LeadGroove = {
  anchor: string;
  native: boolean;
  firstMs: number;
  lastMs: number;
  phraseEndMs: number;
  leadAt: (mixMs: number) => number;
  mixAt: (leadMs: number) => number;
  rateAt: (mixMs: number) => number;
};
type Plan = { groove: LeadGroove; problem?: never } | { problem: string; groove?: never };

function interval(grid: readonly number[], ms: number) {
  let lo = 0, hi = grid.length - 1;
  while (hi - lo > 1) {
    const mid = (hi + lo) >>> 1;
    if (grid[mid]! <= ms) lo = mid;
    else hi = mid;
  }
  return lo;
}

function nearest(grid: readonly number[], ms: number) {
  const i = interval(grid, ms);
  return ms - grid[i]! < grid[i + 1]! - ms ? i : i + 1;
}

function interpolate(from: number[], to: number[], t: number) {
  const i = interval(from, t);
  const fraction = (t - from[i]!) / (from[i + 1]! - from[i]!);
  return to[i]! + fraction * (to[i + 1]! - to[i]!);
}

export function planLeadGroove(
  mix: readonly number[], lead: readonly number[], cueMs: number,
  nominalRate: number, routes: GrooveRoute[], minRate: number, maxRate: number,
  bpms?: [number, number],
): Plan {
  const fail = (problem: string): Plan => ({ problem });
  if (!Number.isFinite(cueMs) || !Number.isFinite(nominalRate) || nominalRate < minRate || nominalRate > maxRate
    || [mix, lead].some(grid => grid.length < 17 || grid.some((v, i) =>
      !Number.isFinite(v) || v < 0 || (i > 0 && v <= grid[i - 1]!)))) {
    return fail("The two beat grids aren't reliable enough here.");
  }
  const anchor = ["drums", "bass", "other", "vocals"].map(role => routes.find(r => r.role === role)).find(Boolean);
  if (!anchor) return fail("No measured lead passage here. Fit a part from B first.");
  const first = Math.max(0, interval(mix, cueMs));
  let anchorDelta = 0;
  let last = first + 16;
  for (const route of routes) {
    const name = route.role === "other" ? "instruments" : route.role;
    const sourceAt = (ms: number) => (ms + route.offsetMs) / route.stretch;
    const start = Math.max(cueMs, route.startMs);
    const index = interval(mix, start);
    const end = index + 16 + (mix[index]! < start ? 1 : 0);
    last = Math.max(last, end);
    if (![route.offsetMs, route.stretch, route.durationMs, start].every(Number.isFinite)
      || route.stretch <= 0 || sourceAt(start) < 0 || end >= mix.length || sourceAt(mix[end]!) > route.durationMs) {
      return fail("The selected " + name + " cannot cover another 16 beats. Try an earlier cue.");
    }
  }

  // Each independently fitted take must stay aligned until the last
  // phrase finishes, even if the vocal enters several bars later.
  for (const route of routes) {
    const name = route.role === "other" ? "instruments" : route.role;
    const sourceAt = (ms: number) => (ms + route.offsetMs) / route.stretch;
    if (sourceAt(mix[last]!) > route.durationMs) {
      return fail("The selected " + name + " runs out before the end of this phrase.");
    }
    const index = interval(mix, Math.max(cueMs, route.startMs));
    const offset = nearest(lead, sourceAt(mix[index]!)) - index;
    if (route === anchor) anchorDelta = offset;
    for (let i = index; i <= last; i++) {
      const beat = lead[i + offset];
      if (beat == null || Math.abs(beat - sourceAt(mix[i]!)) > 40) {
        return fail("The " + name + " phrase would slip off beat " + (i - index + 1) + ". Refit that part or keep this timing.");
      }
    }
  }

  // Only expose a contiguous, invertible region of the new song. Do not
  // extrapolate a beat number through a missing pulse or beyond either song.
  const safeInterval = (i: number) => {
    const j = i + anchorDelta;
    if (i < 0 || j < 0 || i + 1 >= mix.length || j + 1 >= lead.length) return false;
    const rate = (mix[i + 1]! - mix[i]!) / (lead[j + 1]! - lead[j]!);
    return rate >= minRate && rate <= maxRate && Math.abs(rate / nominalRate - 1) <= .06;
  };
  for (let i = first; i < last; i++) {
    if (!safeInterval(i)) return fail("The new groove would need an abrupt speed change near beat " + (i - first + 1) + ".");
  }
  const phraseEndMs = mix[last]!;
  let lo = first;
  while (safeInterval(lo - 1)) lo--;
  while (safeInterval(last)) last++;
  const a = mix.slice(lo, last + 1);
  const b = lead.slice(lo + anchorDelta, last + anchorDelta + 1);
  if (cueMs < a[0]!) {
    // A saved clip may start just before the first measured beat. Pin
    // its known source sample, never invent a beat before a missing grid.
    const source = (cueMs + anchor.offsetMs) / anchor.stretch;
    const rate = (a[0]! - cueMs) / (b[0]! - source);
    if (lo !== 0 || cueMs < 0 || a[0]! - cueMs > a[1]! - a[0]! || source < 0
      || !Number.isFinite(rate) || rate < minRate || rate > maxRate || Math.abs(rate / nominalRate - 1) > .06) {
      return fail("The selected " + anchor.role + " starts outside the measured beats.");
    }
    a.unshift(cueMs);
    b.unshift(source);
  }
  if (cueMs >= a[a.length - 1]!) return fail("The cue is outside the measured beats.");
  // Adjacent BPM bins and quantised onsets are not musical tempo changes.
  // When both complete pulse trains agree, keep the native source clock.
  if (bpms && anchor.stretch === 1 && shareStablePulse(mix, lead, ...bpms)) {
    const offset = anchor.offsetMs;
    return { groove: {
      anchor: anchor.role, native: true, phraseEndMs,
      firstMs: Math.max(0, a[0]! + offset), lastMs: Math.min(anchor.durationMs, a[a.length - 1]! + offset),
      leadAt: ms => ms + offset, mixAt: ms => ms - offset, rateAt: () => 1,
    } };
  }
  return { groove: {
    anchor: anchor.role, native: false, phraseEndMs,
    firstMs: b[0]!, lastMs: b[b.length - 1]!,
    leadAt: ms => interpolate(a, b, ms),
    mixAt: ms => interpolate(b, a, ms),
    rateAt(ms) {
      if (ms < a[0]! || ms >= a[a.length - 1]!) return nominalRate;
      const i = interval(a, ms);
      const span = a[i + 1]! - a[i]!;
      const target = b[i + 1]! - b[i]!;
      // Integer-ms beat timestamps can jitter by one sample on either grid.
      return Math.abs(span - nominalRate * target) < 2 ? nominalRate : span / target;
    },
  } };
}
