/**
 * Whole-bank residual gate for the session player (pure controller, no DOM or audio).
 *
 * The hidden mix correction is source minus the four native stems. It holds whatever the native separation
 * missed in any role, plus unassigned backing, and cannot be split by role. The gate is therefore all-or-nothing
 * per bank, and it works on identities, not roles:
 *
 *   - Every native stem asset of the playing bank has an id. A `remove` event names the native asset that has
 *     become silent (its donor is fully active). A `restore` event names the native asset that is audible again.
 *   - The correction plays (gain 1) only when its bank equals the playing bank, no event has been unknown, and
 *     the set of removed native assets is empty. A restore of one asset cannot reopen the gate while another
 *     native asset is still removed.
 *   - Events carry the bank they belong to. Events for another bank are stale and ignored.
 *   - An event for an asset that is not a native asset of the playing bank poisons the gate: it stays closed
 *     until a new state is built for a bank. This fails closed on an unknown audible source.
 *
 * Clock definition: `at` is the audio-clock time at which the asset is fully silent (remove) or fully audible
 * (restore), as reported by the live layer. The correction gain then ramps linearly from the value it has at
 * `at` to the target, over `rampSeconds`, starting at `at`. Equal-time events form one group whose target is
 * computed after the whole group. In that group, removes are applied after restores, so a tie fails closed.
 *
 * Schedule invariants (checked in tests): times strictly increase, gains stay in [0, 1], every ramp starts from the
 * value the gain actually has at its start (an interrupted ramp is never restarted from its target), and a seek
 * inside a ramp reads the same continuous value.
 *
 * Not covered here: whether the donor is audibly correct, export, and the live-layer wiring. See HANDOFF.
 */
import {
  sessionMixCorrectionEnvelope,
  shouldEnableSessionMixCorrection,
} from "./session-logic";

export type ResidualRole = "vocals" | "drums" | "bass" | "other";

export type ResidualGateEvent = {
  /** Audio-clock seconds at which the asset is fully silent (remove) or fully audible (restore). */
  at: number;
  kind: "remove" | "restore";
  /** Identity of the native stem asset this event is about (not the donor). */
  assetId: string;
  /** Bank the event was produced for. Events for another bank are stale. */
  bankId: string;
};

export type ResidualGateState = {
  playbackBankId: string;
  /** Bank the hidden correction was derived from. Must equal the playing bank. */
  correctionBankId: string | null;
  /** Every native stem asset of the playing bank, by id. */
  nativeAssetIds: ReadonlySet<string>;
  /** Native assets currently silent (replaced by a donor, or not yet restored). */
  removed: ReadonlySet<string>;
  /** True after an event named an asset that is not native to the playing bank. */
  poisoned: boolean;
};

export type ResidualGateReason =
  | "open"
  | "no_correction"
  | "bank_mismatch"
  | "unknown_asset"
  | "native_removed";

export function residualGateReason(state: ResidualGateState): ResidualGateReason {
  if (state.correctionBankId === null) return "no_correction";
  if (state.correctionBankId !== state.playbackBankId) return "bank_mismatch";
  if (state.poisoned) return "unknown_asset";
  if (state.removed.size > 0) return "native_removed";
  return "open";
}

/** 1 when the correction may play in full, 0 when it must be silent. Never a partial target. */
export function residualGateLevel(state: ResidualGateState): 0 | 1 {
  return residualGateReason(state) === "open" ? 1 : 0;
}

export type ResidualEventOutcome = "applied" | "noop" | "stale_bank" | "unknown_asset";

/** Apply one event to a state. Returns the new state and what happened, so callers can log stale callbacks. */
export function applyResidualGateEvent(
  state: ResidualGateState,
  event: ResidualGateEvent,
): { state: ResidualGateState; outcome: ResidualEventOutcome } {
  if (event.bankId !== state.playbackBankId) return { state, outcome: "stale_bank" };
  if (!state.nativeAssetIds.has(event.assetId)) {
    return { state: { ...state, poisoned: true }, outcome: "unknown_asset" };
  }
  const removed = new Set(state.removed);
  if (event.kind === "remove") {
    if (removed.has(event.assetId)) return { state, outcome: "noop" };
    removed.add(event.assetId);
  } else {
    if (!removed.has(event.assetId)) return { state, outcome: "noop" };
    removed.delete(event.assetId);
  }
  return { state: { ...state, removed }, outcome: "applied" };
}

/** Events with `at <= t`, grouped by equal time. Inside a group, restores apply before removes (fail closed). */
function orderedGroups(events: readonly ResidualGateEvent[], upTo: number): Array<{ at: number; events: ResidualGateEvent[] }> {
  const sorted = events
    .filter((event) => Number.isFinite(event.at) && event.at <= upTo)
    .map((event, index) => ({ event, index }))
    .sort((a, b) => a.event.at - b.event.at || a.index - b.index);
  const groups: Array<{ at: number; events: ResidualGateEvent[] }> = [];
  for (const { event } of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.at === event.at) last.events.push(event);
    else groups.push({ at: event.at, events: [event] });
  }
  for (const group of groups) {
    group.events.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "restore" ? -1 : 1));
  }
  return groups;
}

/** State after all events with `at <= t` (groups applied in time order). */
export function residualGateStateAt(
  initial: ResidualGateState,
  events: readonly ResidualGateEvent[],
  t: number,
): ResidualGateState {
  let state = initial;
  for (const group of orderedGroups(events, t)) {
    for (const event of group.events) state = applyResidualGateEvent(state, event).state;
  }
  return state;
}

export type ResidualGateBreakpoint = { time: number; gain: number };

/** Gain at time t from a strictly increasing breakpoint list (linear between points, held outside). */
export function gainAtBreakpoints(points: readonly ResidualGateBreakpoint[], t: number): number {
  if (points.length === 0) return 1;
  if (t <= points[0]!.time) return points[0]!.gain;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (t <= b.time) return a.gain + ((t - a.time) / (b.time - a.time)) * (b.gain - a.gain);
  }
  return points[points.length - 1]!.gain;
}

/**
 * Full schedule from time 0 up to `upTo`, built from the events themselves so that a ramp started before a seek
 * point still shapes the gain after it. Strictly increasing times; no overlapping segments; every new ramp starts
 * from the gain actually reached at its start time.
 */
export function residualGateSchedule(
  initial: ResidualGateState,
  events: readonly ResidualGateEvent[],
  upTo: number,
  rampSeconds = 0.04,
): ResidualGateBreakpoint[] {
  // A hard cut cannot be expressed as a linear segment; use the shortest honest ramp (1 ms) instead.
  const ramp = Number.isFinite(rampSeconds) ? Math.max(0.001, rampSeconds) : 0.04;
  const points: ResidualGateBreakpoint[] = [{ time: 0, gain: residualGateLevel(initial) }];
  const push = (time: number, gain: number) => {
    const last = points[points.length - 1]!;
    if (last.time === time) last.gain = gain;
    else points.push({ time, gain });
  };
  // Start state for the schedule: events at time 0 belong to the first group, so compute state before them.
  let state = initial;
  for (const group of orderedGroups(events, upTo)) {
    // Value actually reached at this group's time, using the planned segments so far.
    const reached = gainAtBreakpoints(points, group.at);
    // Drop planned points after this time: an interrupted ramp is replaced by a new one from `reached`.
    while (points.length > 1 && points[points.length - 1]!.time > group.at) points.pop();
    for (const event of group.events) state = applyResidualGateEvent(state, event).state;
    const target = residualGateLevel(state);
    push(group.at, reached);
    push(group.at + ramp, target);
  }
  return points;
}

/**
 * Breakpoints for one playback window [from, to]: the continuous gain at `from`, every scheduled point inside,
 * and the gain at `to`. A seek inside a ramp starts at the value that ramp has at `from`.
 */
export function residualGateBreakpoints(
  initial: ResidualGateState,
  events: readonly ResidualGateEvent[],
  from: number,
  to: number,
  rampSeconds = 0.04,
): ResidualGateBreakpoint[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const schedule = residualGateSchedule(initial, events, to, rampSeconds);
  const out: ResidualGateBreakpoint[] = [{ time: from, gain: gainAtBreakpoints(schedule, from) }];
  for (const point of schedule) {
    if (point.time > from && point.time < to) out.push(point);
  }
  if (to > from) out.push({ time: to, gain: gainAtBreakpoints(schedule, to) });
  return out;
}

/**
 * WebAudio AudioParam automation for the schedule. The first point is set with setValueAtTime. Every later point is
 * reached with linearRampToValueAtTime, which ramps from the previous automation event, so the result is exactly the
 * piecewise-linear schedule. No setValueAtTime is repeated at a ramp end.
 */
export function residualGateAudioParamEvents(
  points: readonly ResidualGateBreakpoint[],
): Array<{ type: "setValueAtTime" | "linearRampToValueAtTime"; time: number; value: number }> {
  return points.map((p, i) => ({
    type: i === 0 ? "setValueAtTime" as const : "linearRampToValueAtTime" as const,
    time: p.time,
    value: p.gain,
  }));
}

/**
 * Correction level applied to the mix correction channel, combining the existing fader/isolation rules with the
 * identity gate. `levels` are the current fader values; `stemTypes` the native stems of the bank.
 */
export function residualCorrectionLevel(input: {
  hasCorrectionAsset: boolean;
  isolatedStem: string | null;
  temporaryIsolationActive: boolean;
  levels: Record<string, number>;
  stemTypes: string[];
  gain: number;
}): number {
  const enabled = shouldEnableSessionMixCorrection({
    hasCorrectionAsset: input.hasCorrectionAsset,
    isolatedStem: input.isolatedStem,
    temporaryIsolationActive: input.temporaryIsolationActive,
    levels: input.levels,
  });
  if (!enabled) return 0;
  const gate = Math.max(0, Math.min(1, input.gain));
  return gate * sessionMixCorrectionEnvelope(input.levels, input.stemTypes);
}
