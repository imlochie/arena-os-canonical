import type { LeadGroove } from "./lead-groove";

/**
 * A common, piecewise-linear time domain for all clips in a kept alternate
 * lead. It captures the verified planner's geometry, not a new tempo fit.
 * Coordinates are absolute host ms and output ms relative to the kept cue.
 * Each role subsequently projects its own source clock through this SAME map.
 */
export type KeptLeadGeometry = {
  points: ReadonlyArray<{ hostMs: number; outputMs: number }>;
  startMs: number;
  endMs: number;
};
const MAX_POINTS = 16_384;
const EPSILON = 1e-6;

/** Validate the JSON form before any geometry is used in a saved replay. */
export function parseKeptLeadGeometry(raw: unknown): KeptLeadGeometry | null {
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
  const value=raw as Partial<KeptLeadGeometry>;
  const {startMs,endMs,points}=value;
  if(typeof startMs!=="number"||typeof endMs!=="number"||!Number.isFinite(startMs)||!Number.isFinite(endMs)
    ||startMs<0||endMs<=startMs||endMs>86_400_000||!Array.isArray(points)||points.length<2||points.length>MAX_POINTS)return null;
  if(points.some((p,i)=>!p||!Number.isFinite(p.hostMs)||!Number.isFinite(p.outputMs)||p.hostMs<startMs||p.hostMs>endMs||
    p.outputMs<0||p.outputMs>86_400_000||i>0&&(p.hostMs<=points[i-1]!.hostMs||p.outputMs<=points[i-1]!.outputMs)))return null;
  if(points[0]!.hostMs!==startMs||points[0]!.outputMs!==0||points.at(-1)!.hostMs!==endMs)return null;
  return {startMs,endMs,points:points.map(p=>({hostMs:p.hostMs,outputMs:p.outputMs}))};
}

export function captureKeptLeadGeometry(groove: LeadGroove, startMs: number,
    hostGrid: readonly number[]): KeptLeadGeometry | null {
  const endMs = groove.endMs;
  if (![startMs, endMs].every(Number.isFinite) || startMs < 0 || endMs <= startMs
      || hostGrid.length > MAX_POINTS - 2
      || hostGrid.some((at, i) => !Number.isFinite(at) || at < 0 || (i > 0 && at <= hostGrid[i - 1]!))) return null;
  const hostPoints = [startMs, ...hostGrid.filter(at => at > startMs && at < endMs), endMs];
  const first = groove.leadAt(startMs);
  if (!Number.isFinite(first) || first < 0) return null;
  const points = hostPoints.map(hostMs => ({ hostMs, outputMs: groove.leadAt(hostMs) - first }));
  if (points.some((p, i) => {
    const inverse = groove.mixAt(p.outputMs + first);
    return !Number.isFinite(p.outputMs) || !Number.isFinite(inverse)
      || (i > 0 && p.outputMs <= points[i - 1]!.outputMs)
      || Math.abs(inverse - p.hostMs) > EPSILON;
  })) return null;
  // Verify the exact interpolation between the saved beat vertices too.
  // Checking only endpoint duration would accept a different local clock.
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const hostMid = (a.hostMs + b.hostMs) / 2;
    const leadMid = first + (a.outputMs + b.outputMs) / 2;
    const actual = groove.leadAt(hostMid);
    const inverse = groove.mixAt(leadMid);
    if (![actual, inverse].every(Number.isFinite) || Math.abs(actual - leadMid) > EPSILON
        || Math.abs(inverse - hostMid) > EPSILON) return null;
  }
  return parseKeptLeadGeometry({ points, startMs, endMs });
}

function outputAt(geometry: KeptLeadGeometry, hostMs: number): number | null {
  const points = geometry.points;
  if (!Number.isFinite(hostMs) || hostMs < geometry.startMs || hostMs > geometry.endMs) return null;
  let lo = 0, hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (points[mid]!.hostMs <= hostMs) lo = mid;
    else hi = mid;
  }
  const a = points[lo]!, b = points[hi]!;
  const out = a.outputMs + (hostMs - a.hostMs) / (b.hostMs - a.hostMs) * (b.outputMs - a.outputMs);
  return Number.isFinite(out) ? out : null;
}

export type KeptRoleGeometry = {
  timelineStartFrame: number;
  clipFrames: number;
  /** Absolute positions in the original, decoded stem and shared output. */
  points: Array<{ sourceFrame: number; outputFrame: number }>;
};

/**
 * Project only the role's existing playable source geometry. Round on the
 * common output axis before deriving lengths, so independently entering or
 * restored stems cannot disagree by a frame at a shared boundary. No
 * extrapolation, repeat, source reassignment or tempo approximation.
 * This is geometry only; a renderer must separately prove it honours it.
 */
export function projectKeptRoleGeometry(geometry: KeptLeadGeometry, role: {
    hostStartMs: number; hostDurationMs: number; sourceOffsetMs: number;
    sourceRate: number; sourceFrames: number;
  }, sampleRate = 44_100): KeptRoleGeometry | null {
  if (!parseKeptLeadGeometry(geometry) || ![role.hostStartMs, role.hostDurationMs, role.sourceOffsetMs, role.sourceRate].every(Number.isFinite)
      || role.hostStartMs < 0 || role.hostDurationMs <= 0 || role.sourceOffsetMs < 0 || role.sourceRate <= 0
      || !Number.isSafeInteger(role.sourceFrames) || role.sourceFrames <= 0
      || !Number.isSafeInteger(sampleRate) || sampleRate <= 0) return null;
  const lo = Math.max(role.hostStartMs, geometry.startMs);
  const hi = Math.min(role.hostStartMs + role.hostDurationMs, geometry.endMs);
  if (hi <= lo) return null;
  const bounds = [lo, ...geometry.points.map(p => p.hostMs).filter(at => at > lo && at < hi), hi];
  const points: KeptRoleGeometry["points"] = [];
  for (const hostMs of bounds) {
    const outputMs = outputAt(geometry, hostMs);
    if (outputMs === null) return null;
    const sourceFrame = Math.round((role.sourceOffsetMs + (hostMs - role.hostStartMs) * role.sourceRate) * sampleRate / 1000);
    const outputFrame = Math.round(outputMs * sampleRate / 1000);
    const previous = points.at(-1);
    if (!Number.isSafeInteger(sourceFrame) || !Number.isSafeInteger(outputFrame)
        || sourceFrame < 0 || sourceFrame > role.sourceFrames || outputFrame < 0
        || (previous && (sourceFrame <= previous.sourceFrame || outputFrame <= previous.outputFrame))) return null;
    points.push({ sourceFrame, outputFrame });
  }
  const timelineStartFrame = points[0]!.outputFrame;
  return { timelineStartFrame, clipFrames: points.at(-1)!.outputFrame - timelineStartFrame, points };
}

/** Common host-to-output program for audio that has already been placed on
 * the accepted host clock. All transformed lanes must consume the same
 * program; running independent similarity searches would change their
 * relative groove. No additional fit is selected here. */
export function keptSharedFrameMap(geometry: KeptLeadGeometry, sampleRate=44_100) {
  if (!parseKeptLeadGeometry(geometry) || !Number.isSafeInteger(sampleRate) || sampleRate < 8_000 || sampleRate > 192_000) return null;
  const first = Math.round(geometry.startMs * sampleRate / 1000);
  const points = geometry.points.map(p => ({
    inputFrame: Math.round(p.hostMs * sampleRate / 1000) - first,
    outputFrame: Math.round(p.outputMs * sampleRate / 1000),
  }));
  const last=points.at(-1);
  if (points.length < 2 || !last || points[0]!.inputFrame !== 0 || points[0]!.outputFrame !== 0
      || points.some((p,i) => !Number.isSafeInteger(p.inputFrame) || !Number.isSafeInteger(p.outputFrame)
        || (i>0 && (p.inputFrame<=points[i-1]!.inputFrame || p.outputFrame<=points[i-1]!.outputFrame)))) return null;
  return {hostStartFrame:first, hostFrames:last.inputFrame, outputFrames:last.outputFrame, points};
}

/** Existing constant handoffs remain wire-compatible; a truly variable
 * clock submits every accepted vertex for independent server verification. */
export type KeptClockHandoff={startMs:number;endMs:number;rate:number}|{startMs:number;endMs:number;geometry:KeptLeadGeometry};
export function parseKeptClockHandoff(raw:unknown):KeptClockHandoff|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const c=raw as Record<string,unknown>;
 if(typeof c.startMs!=="number"||typeof c.endMs!=="number"||!Number.isFinite(c.startMs)||!Number.isFinite(c.endMs)||c.startMs<0||c.endMs<=c.startMs)return null;
 if(c.geometry!==undefined){
  if(c.rate!==undefined)return null;
  const geometry=parseKeptLeadGeometry(c.geometry);
  return geometry&&geometry.startMs===c.startMs&&geometry.endMs===c.endMs?{startMs:c.startMs,endMs:c.endMs,geometry}:null;
 }
 return typeof c.rate==="number"&&Number.isFinite(c.rate)&&c.rate>0?{startMs:c.startMs,endMs:c.endMs,rate:c.rate}:null;
}
