import type { NativeGainEvent } from "./live-stem-layers";

/**
 * Hidden mix correction (source minus the four native stems) for one deck bank.
 *
 * The correction is an extra playback asset. It must stay silent whenever ANY of the four native roles is out
 * (removal started, or native not yet fully back), and resume only after the LAST native role returns. The
 * fader/solo/mixCorrectionEnabled level stays on the channel's base gain. This gate multiplies it on the
 * correction channel only. Native stems and donor layers never pass through this gate.
 */
export const CORRECTION_GATE_RAMP_SECONDS = 0.04;

export const FOUR_ROLE_STEM_TYPES = ["vocals", "drums", "bass", "other"] as const;

export type CorrectionBankConfig = {
  correctionAssetId: string;
  /** Exactly the four native asset IDs of the bank, one per role. */
  nativeAssetIds: readonly string[];
};

/**
 * Returns the bank config only for an exact four-role native bank plus its correction. Any other shape (deep
 * or partial banks, duplicate or missing roles, correction inside the natives) is unsupported and returns null.
 */
export function resolveCorrectionBank(input: {
  correctionAssetId: string | null;
  nativeStems: ReadonlyArray<{ id: string; stemType: string }>;
}): CorrectionBankConfig | null {
  const { correctionAssetId } = input;
  if (!correctionAssetId) return null;
  const roles = input.nativeStems.map((stem) => stem.stemType);
  if (roles.length !== FOUR_ROLE_STEM_TYPES.length) return null;
  if (!FOUR_ROLE_STEM_TYPES.every((role) => roles.includes(role))) return null;
  const ids = input.nativeStems.map((stem) => stem.id);
  if (new Set(ids).size !== ids.length || ids.includes(correctionAssetId)) return null;
  return { correctionAssetId, nativeAssetIds: [...ids].sort() };
}

export function correctionBankKey(config: CorrectionBankConfig): string {
  return JSON.stringify([config.correctionAssetId, [...config.nativeAssetIds].sort()]);
}

export type CorrectionGateParam = {
  value: number;
  cancelAndHoldAtTime?(time: number): void;
  cancelScheduledValues(time: number): void;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
};

type MinimalAudioNode = { connect(destination: unknown): unknown };
type MinimalGain = MinimalAudioNode & { gain: CorrectionGateParam };

/**
 * Wires one channel input. A plain channel is `inputGain → gain`. The correction channel gets a gate between the
 * two: `inputGain → gate → gain`. Returns the gate, or null when the channel is ungated.
 */
export function connectChannelInput<G extends MinimalGain>(
  createGate: () => G,
  inputGain: MinimalAudioNode,
  gain: MinimalAudioNode,
  gated: boolean,
): G | null {
  if (!gated) {
    inputGain.connect(gain);
    return null;
  }
  const gate = createGate();
  inputGain.connect(gate);
  gate.connect(gain);
  return gate;
}

type Role = { start: number | null; end: number | null };
type Transition = { time: number; target: 0 | 1 };

/**
 * Bank-level correction gate. It keeps one interval per native role: [start, end), where `start` is the removal
 * ramp start and `end` is the moment the native gain is fully back. The correction is 0 on the union of these
 * intervals, so it stays 0 while any role is out and returns to 1 only after the last role returns.
 *
 * Events are reconciled against the plan already on the AudioParam, not against a boolean. A no-op event adds
 * no automation. A future transition that an event withdraws is cancelled with a hold at the event time (the
 * event's `at` or the first changed transition, whichever is earlier), so a stale future restore never survives.
 */
export class CorrectionBankGate {
  private readonly roles: Map<string, Role>;
  private plan: Transition[] = [];
  private lastEventTime = -Infinity;

  constructor(
    private readonly param: CorrectionGateParam,
    nativeAssetIds: readonly string[],
    readonly bankKey: string,
  ) {
    this.roles = new Map(nativeAssetIds.map((id) => [id, { start: null, end: null }]));
  }

  /** Native events for IDs outside the bank are ignored. Returns true when automation changed. */
  apply(event: NativeGainEvent): boolean {
    const role = this.roles.get(event.id);
    if (!role) return false;
    if (event.kind === "cancel") this.cancelRole(role, event.at);
    else if (event.kind === "remove") this.removeRole(role, event.at);
    else this.restoreRole(role, event.at);
    return this.reconcile(event.at);
  }

  private removeRole(role: Role, at: number) {
    if (role.start !== null && role.end === null) return; // already out: never stretch the running fade
    if (role.start !== null && role.end !== null && at < role.end) return; // stale: before the last return
    role.start = at;
    role.end = null;
  }

  private restoreRole(role: Role, at: number) {
    if (role.start === null) return; // stale restore for a role that is not out
    if (role.start > at) {
      // The removal had not started yet, so the native never went out.
      role.start = null;
      role.end = null;
      return;
    }
    if (role.end === null || role.end > at) role.end = at;
  }

  /**
   * A cancel withdraws the role's future transitions. It never reopens the gate by itself: a native held partway
   * is not fully back, so the correction stays muted until a real restore arrives. `held` is diagnostic only.
   */
  private cancelRole(role: Role, at: number) {
    if (role.start === null) return;
    if (role.start > at) {
      role.start = null;
      role.end = null;
      return;
    }
    if (role.end !== null && role.end > at) role.end = null;
  }

  private desired(): Transition[] {
    const intervals = [...this.roles.values()]
      .filter((role): role is { start: number; end: number | null } => role.start !== null)
      .map((role) => ({ s: role.start, e: role.end ?? Infinity }))
      .sort((a, b) => a.s - b.s);
    const merged: Array<{ s: number; e: number }> = [];
    for (const interval of intervals) {
      const last = merged.at(-1);
      if (last && interval.s <= last.e) last.e = Math.max(last.e, interval.e);
      else merged.push({ ...interval });
    }
    const out: Transition[] = [];
    for (const m of merged) {
      out.push({ time: m.s, target: 0 });
      if (Number.isFinite(m.e)) out.push({ time: m.e, target: 1 });
    }
    return out;
  }

  private reconcile(eventAt: number): boolean {
    const next = this.desired();
    let i = 0;
    while (i < next.length && i < this.plan.length
      && next[i].time === this.plan[i].time && next[i].target === this.plan[i].target) i += 1;
    if (i === next.length && i === this.plan.length) return false;
    const firstChanged = Math.min(next[i]?.time ?? Infinity, this.plan[i]?.time ?? Infinity);
    const from = Math.min(eventAt, firstChanged);
    this.plan = next;
    this.hold(from);
    for (let k = 0; k < next.length; k += 1) {
      const t = next[k];
      // A transition whose ramp is still running at `from` is re-driven so the gate reaches its target.
      if (t.time + CORRECTION_GATE_RAMP_SECONDS <= from) continue;
      if (t.time > this.lastEventTime) this.param.setValueAtTime(next[k - 1]?.target ?? 1, t.time);
      const end = Math.max(t.time, this.lastEventTime) + CORRECTION_GATE_RAMP_SECONDS;
      this.param.linearRampToValueAtTime(t.target, end);
      this.lastEventTime = end;
    }
    return true;
  }

  private hold(at: number) {
    const p = this.param;
    if (typeof p.cancelAndHoldAtTime === "function") p.cancelAndHoldAtTime(at);
    else {
      const current = p.value;
      p.cancelScheduledValues(at);
      p.setValueAtTime(current, at);
    }
    this.lastEventTime = at;
  }
}
