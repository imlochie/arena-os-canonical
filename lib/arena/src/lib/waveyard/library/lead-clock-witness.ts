import type { GrooveRoute } from "./lead-groove";

/**
 * A Keep decision owns the two measured clocks, not their future analysis
 * revisions. Beat timestamps are data, not generated musical events. Pin
 * both complete banks and the actual selected fit routes. No audio copying.
 */
export type LeadClockBank = {
  trackId: string;
  stemAssetIds: string[];
  /** New Keep records the exact hidden residual or its absence. Undefined
   * is an older receipt and is not permission to invent a historical one. */
  mixCorrectionAssetId?: string | null;
};
export type LeadClockGrid = LeadClockBank & { bpm: number; beatGridMs: number[] };
export type LeadClockFitRoute = GrooveRoute & {
  fromStemAssetId: string;
  toStemAssetId: string;
  donorEntryOffsetMs: number;
  /** Relative fit trim, separate from the user's fader. */
  fittedGain: number;
};
export type LeadClockWitness = {
  version: 1;
  host: LeadClockGrid;
  guest: LeadClockGrid;
  routes: LeadClockFitRoute[];
};

const MAX_MS = 86_400_000;
const MAX_BEATS = 20_000;
const ROLES = ["drums", "bass", "other", "vocals"];
function id(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}
function number(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
}
function readGrid(value: unknown): LeadClockGrid | null {
  if (!value || typeof value !== "object") return null;
  const { trackId, stemAssetIds, bpm, beatGridMs, mixCorrectionAssetId } = value as Partial<LeadClockGrid>;
  if (!id(trackId) || !Array.isArray(stemAssetIds) || stemAssetIds.length < 1 || stemAssetIds.length > 16
    || !stemAssetIds.every(id) || new Set(stemAssetIds).size !== stemAssetIds.length
    || (mixCorrectionAssetId !== undefined && mixCorrectionAssetId !== null
      && (!id(mixCorrectionAssetId) || stemAssetIds.includes(mixCorrectionAssetId)))
    || !number(bpm, 40, 300) || !Array.isArray(beatGridMs)
    || beatGridMs.length < 17 || beatGridMs.length > MAX_BEATS
    || beatGridMs.some((ms, index) => !number(ms, 0, MAX_MS) || (index > 0 && ms <= beatGridMs[index - 1]!))) return null;
  return { trackId, stemAssetIds: [...stemAssetIds].sort(), bpm, beatGridMs: [...beatGridMs],
    ...(mixCorrectionAssetId !== undefined ? { mixCorrectionAssetId } : {}) };
}

export function makeLeadClockRoute(input: {
  role: string; fromStemAssetId: string; toStemAssetId: string;
  startMs: number; donorEntryOffsetMs: number; stretch: number; durationMs: number; fittedGain?:number;
}): LeadClockFitRoute {
  return { ...input, fittedGain: input.fittedGain ?? 1, offsetMs: input.donorEntryOffsetMs * input.stretch - input.startMs };
}
function readRoute(value: unknown): LeadClockFitRoute | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Partial<LeadClockFitRoute>;
  if (!ROLES.includes(r.role ?? "") || !id(r.fromStemAssetId) || !id(r.toStemAssetId)
    || !number(r.startMs, 0, MAX_MS) || !number(r.donorEntryOffsetMs, 0, MAX_MS)
    || !number(r.stretch, .8, 1.25) || !number(r.durationMs, 1, MAX_MS) || !number(r.fittedGain,.5,2)
    || r.donorEntryOffsetMs >= r.durationMs || !number(r.offsetMs, -MAX_MS, MAX_MS)
    || Math.abs(r.offsetMs - (r.donorEntryOffsetMs * r.stretch - r.startMs)) > 1e-6
    || (r.gapMs !== undefined && !number(r.gapMs, r.startMs, MAX_MS))) return null;
  const route = makeLeadClockRoute({
    role: r.role!, fromStemAssetId: r.fromStemAssetId, toStemAssetId: r.toStemAssetId,
    startMs: r.startMs, donorEntryOffsetMs: r.donorEntryOffsetMs, stretch: r.stretch, durationMs: r.durationMs, fittedGain:r.fittedGain,
  });
  if (r.gapMs !== undefined) route.gapMs = r.gapMs;
  return route;
}

/** Boundary parser: bounded, fresh arrays. Never replace invalid saved
 * evidence with new analysis. Absence is handled separately for legacy rows. */
export function readLeadClockWitness(value: unknown): LeadClockWitness | null {
  if (!value || typeof value !== "object") return null;
  const w = value as Partial<LeadClockWitness>;
  if (w.version !== 1 || !Array.isArray(w.routes) || w.routes.length < 1 || w.routes.length > 4) return null;
  const host = readGrid(w.host), guest = readGrid(w.guest);
  if (!host || !guest || host.trackId === guest.trackId) return null;
  const routes: LeadClockFitRoute[] = [];
  for (const raw of w.routes) {
    const route = readRoute(raw);
    if (!route || routes.some(r => r.role === route.role)
      || !host.stemAssetIds.includes(route.fromStemAssetId)
      || !guest.stemAssetIds.includes(route.toStemAssetId)) return null;
    routes.push(route);
  }
  return { version: 1, host, guest, routes: routes.sort((a,b) => a.role.localeCompare(b.role)) };
}

function sameBank(saved: LeadClockBank, current: LeadClockBank) {
  return saved.trackId === current.trackId && saved.stemAssetIds.length === current.stemAssetIds.length
    && new Set(current.stemAssetIds).size === current.stemAssetIds.length
    && saved.stemAssetIds.every(id => current.stemAssetIds.includes(id))
    && (saved.mixCorrectionAssetId === undefined || saved.mixCorrectionAssetId === current.mixCorrectionAssetId);
}
export function witnessMatchesBanks(witness: LeadClockWitness, host: LeadClockBank, guest: LeadClockBank) {
  return sameBank(witness.host, host) && sameBank(witness.guest, guest);
}

export function witnessMatchesMeasuredGrids(witness: LeadClockWitness, host: LeadClockGrid, guest: LeadClockGrid) {
  return witnessMatchesBanks(witness,host,guest) && [[witness.host,host],[witness.guest,guest]].every(([saved,current]) =>
    saved!.bpm === current!.bpm && saved!.beatGridMs.length === current!.beatGridMs.length
    && saved!.beatGridMs.every((ms,index) => ms === current!.beatGridMs[index]));
}

/** A restored/replaced role does not elect a new B clock. Only an exact
 * unchanged take inherits its old measured rhythm-gap decision. An edited
 * take needs its own fresh evidence against the same fixed grids. */
export function witnessedLeadRoute(witness: LeadClockWitness | null | undefined, route: LeadClockFitRoute) {
  return witness?.routes.find(saved => saved.role === route.role
    && saved.fromStemAssetId === route.fromStemAssetId && saved.toStemAssetId === route.toStemAssetId
    && saved.startMs === route.startMs && saved.donorEntryOffsetMs === route.donorEntryOffsetMs
    && saved.stretch === route.stretch && saved.durationMs === route.durationMs);
}

/** Shared player/Studio authority. A validated existing witness outlives
 * analysis updates. Legacy no-witness rows use the currently measured grids;
 * invalid receipts or changed audio banks may not take that fallback. */
export function resolveLeadClockGrids(
  witness: LeadClockWitness | null | undefined, hostBank: LeadClockBank, guestBank: LeadClockBank,
  measuredHost: LeadClockGrid | null, measuredGuest: LeadClockGrid | null,
) {
  if (witness === null) return null;
  if (witness) return witnessMatchesBanks(witness,hostBank,guestBank)
    ? { host: witness.host, guest: witness.guest } : null;
  if (!measuredHost || !measuredGuest || !sameBank(measuredHost,hostBank) || !sameBank(measuredGuest,guestBank)) return null;
  return { host: measuredHost, guest: measuredGuest };
}
