import { sectionMeasurementGrid, type SectionClockCarrier } from "../types/section-clock-witness";
import { shareStablePulse } from "./live-passage";
import { measuredRhythmBeatLevels } from "./recipient-drum-rests";
import type { SourceSection } from "../types/source-sections";

/** The mix keeps its saved source positions. Change the clock that advances
 * those positions, so a lead reversal never needs replacement audio or a seek. */
export type GrooveRoute = {
  role: string;
  stretch: number;
  offsetMs: number;
  startMs: number;
  durationMs: number;
  gapMs?: number;
};
export type LeadGroove = {
  anchor: string;
  native: boolean;
  firstMs: number;
  lastMs: number;
  phraseEndMs: number;
  endMs: number;
  limit: string;
  pin: Pick<GrooveRoute, "offsetMs" | "stretch">;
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

type MeasuredPart = SectionClockCarrier & { sections?: SourceSection[] | null };

/** Use the actual selected asset and its own analysis grid. A rest shared
 * by both songs is intentional. Missing measurements never imply silence. */
export function firstRhythmGap(
  beats: readonly number[], route: GrooveRoute, cueMs: number,
  original: MeasuredPart, originalId: string, donor: MeasuredPart, donorId: string,
) {
  const { role } = route;
  if (role !== "drums" && role !== "bass") return;
  const reader = (part: MeasuredPart, id: string) => {
    const grid = sectionMeasurementGrid(part);
    const levels = measuredRhythmBeatLevels(grid, part.sections, id, role);
    return (ms: number) => grid && grid.length > 1 && ms >= grid[0]! && ms < grid[grid.length - 1]!
      ? levels.get(interval(grid, ms)) : undefined;
  };
  const before = reader(original, originalId);
  const after = reader(donor, donorId);
  let missing = 0;
  for (let i = 0; i + 1 < beats.length; i++) {
    if (beats[i]! < Math.max(cueMs, route.startMs)) continue;
    const mid = (beats[i]! + beats[i + 1]!) / 2;
    const a = before(mid);
    const b = after((mid + route.offsetMs) / route.stretch);
    // Same four-beat active/quiet distinction as the live drum fitter.
    missing = a != null && a >= -42 && b != null && b <= -48 ? missing + 1 : 0;
    if (missing >= 4) return beats[i - 3];
  }
  return undefined;
}

export function planLeadGroove(
  mix: readonly number[], lead: readonly number[], cueMs: number,
  nominalRate: number, routes: GrooveRoute[], minRate: number, maxRate: number,
  bpms?: [number, number],
  pinned?: Pick<GrooveRoute, "offsetMs" | "stretch">,
): Plan {
  const fail = (problem: string): Plan => ({ problem });
  if (!Number.isFinite(cueMs) || !Number.isFinite(nominalRate) || nominalRate < minRate || nominalRate > maxRate
    || [mix, lead].some(grid => grid.length < 17 || grid.some((v, i) =>
      !Number.isFinite(v) || v < 0 || (i > 0 && v <= grid[i - 1]!)))) {
    return fail("The two beat grids aren't reliable enough here.");
  }
  const anchor = pinned ? { ...pinned, role: "lead", durationMs: lead[lead.length - 1]! }
    : ["drums", "bass", "other", "vocals"].map(role => routes.find(r => r.role === role)).find(Boolean);
  if (!anchor) return fail("No measured lead passage here. Fit a part from B first.");
  const first = Math.max(0, interval(mix, cueMs));
  // Recover the same B beat on reopen. Never elect a new clock just because
  // a user added or restored drums after saving the blend.
  const pin = { stretch: anchor.stretch, offsetMs: anchor.offsetMs };
  const anchorDelta = nearest(lead, (mix[first]! + pin.offsetMs) / pin.stretch) - first;
  const aligned = new Map<GrooveRoute, number>();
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
    if (route.gapMs != null && route.gapMs < mix[last]!) {
      return fail("The selected " + name + " drops out over an active groove at "
        + (route.gapMs / 1000).toFixed(2) + " s on A. Try another passage for this part.");
    }
    if (sourceAt(mix[last]!) > route.durationMs) {
      return fail("The selected " + name + " runs out before the end of this phrase.");
    }
    const index = interval(mix, Math.max(cueMs, route.startMs));
    const offset = nearest(lead, sourceAt(mix[index]!)) - index;
    aligned.set(route, offset);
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
  // The first phrase qualifies a take. Play everything after it that all
  // chosen takes can cover without a wrap, discontinuity or new placement.
  let limit = "End of the shared beat grid";
  outer: while (safeInterval(last)) {
    const next = last + 1;
    for (const [route, delta] of aligned) {
      const name = route.role === "other" ? "instruments" : route.role;
      if (route.gapMs != null && mix[next]! > route.gapMs) {
        limit = "The selected " + name + " drops out over an active groove";
        break outer;
      }
      const at = (mix[next]! + route.offsetMs) / route.stretch;
      const beat = lead[next + delta];
      if (beat == null || at > route.durationMs) {
        limit = "End of the selected " + name + " passage";
        break outer;
      }
      if (Math.abs(at - beat) > 40) {
        limit = "The selected " + name + " would drift off beat";
        break outer;
      }
    }
    last++;
  }
  if (last + 1 < mix.length && last + anchorDelta + 1 < lead.length && !safeInterval(last)) {
    limit = "Abrupt tempo change in the " + anchor.role + " grid";
  }
  const endMs = mix[last]!;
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
      anchor: anchor.role, native: true, phraseEndMs, endMs, limit, pin,
      firstMs: Math.max(0, a[0]! + offset), lastMs: Math.min(anchor.durationMs, a[a.length - 1]! + offset),
      leadAt: ms => ms + offset, mixAt: ms => ms - offset, rateAt: () => 1,
    } };
  }
  return { groove: {
    anchor: anchor.role, native: false, phraseEndMs, endMs, limit, pin,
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

/** Studio currently represents affine source clocks, not arbitrary beat-to-beat
 * tempo maps. Inspect the SAME selected mix grid used by the player planner,
 * including the pickup interval, rather than a different analysis grid. */
export function constantLeadSpan(groove: LeadGroove, startMs: number, mixGrid: readonly number[]) {
  const endMs = groove.endMs;
  const rate = groove.rateAt(startMs);
  const leadStart = groove.leadAt(startMs);
  if (![startMs, endMs, rate, leadStart].every(Number.isFinite) || startMs < 0 || endMs <= startMs || rate <= 0
    || mixGrid.some(ms => {
      if (ms <= startMs || ms >= endMs) return false;
      const local = groove.rateAt(ms);
      return !Number.isFinite(local) || Math.abs(local - rate) > 1e-6;
    })) return null;
  // rateAt deliberately snaps near-nominal playback rates to avoid tiny
  // browser-rate changes. That does NOT make the accepted lead geometry
  // affine. Studio must not flatten a distinct measured source position
  // merely because every reported playback-rate bin is the same.
  const vertices=[startMs,...mixGrid.filter(ms=>ms>startMs&&ms<endMs),endMs];
  if(vertices.some(ms=>{
    const lead=groove.leadAt(ms);
    // Millisecond-quantised input grids may differ by the endpoint
    // rounding at both the cue and vertex. Permit only that bounded
    // quantisation, not an error which accumulates across intervals.
    return !Number.isFinite(lead)||Math.abs(lead-(leadStart+(ms-startMs)/rate))>1+1/rate+1e-6;
  }))return null;
  return { startMs, endMs, rate };
}
