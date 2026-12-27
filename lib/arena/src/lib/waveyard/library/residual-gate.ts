/**
 * Whole-bank residual gate for the session player (report-first, pure, no DOM or audio).
 *
 * The hidden mix correction is source minus the four native stems, so it holds whatever the native
 * separation missed in ANY role (a deficient vocal or bass estimate) plus unassigned backing. It cannot
 * be split by role. This gate therefore never assigns residual to a stem. It is all-or-nothing:
 *
 *   - the correction plays only while its bank matches the playing bank and every role is native;
 *   - once any role's replacement is fully active, the whole correction is zero (no old-role residual);
 *   - it returns only when every role is native again (exact native reconstruction);
 *   - the fade uses the same clock and ramp as the native removal, starting at the swap activation time.
 *
 * Only events with `at <= t` count, so a pending or cancelled swap changes nothing before its activation.
 * Seeks rebuild the state from events before the seek point. Pause holds the last computed level and the
 * caller recomputes from the position on resume. Faders and solo still scale the level through the
 * existing `shouldEnableSessionMixCorrection` / `sessionMixCorrectionEnvelope` rules.
 *
 * Limits: this does not know whether the donor is audibly correct, only that a replacement has activated.
 * It trades the unassigned backing residual for a clean removal of old-role residual while swapped.
 */
import {
  sessionMixCorrectionEnvelope,
  shouldEnableSessionMixCorrection,
} from "./session-logic";

export type ResidualRole = "vocals" | "drums" | "bass" | "other";

export type ResidualGateEvent = {
  /** Audio-clock seconds at which the replacement (or restore) is fully active. */
  at: number;
  role: ResidualRole;
  kind: "replace" | "restore";
  /** Bank the event belongs to. A mismatch with the playing bank fails closed. */
  bankId: string;
};

export type ResidualGateState = {
  /** Bank that is playing. */
  playbackBankId: string;
  /** Bank the hidden correction was derived from. Must equal the playing bank. */
  correctionBankId: string | null;
  /** Roles whose native stem has been replaced by a donor. */
  replaced: ReadonlySet<ResidualRole>;
};

export type ResidualGateReason =
  | "open"
  | "no_correction"
  | "bank_mismatch"
  | "role_replaced";

export function residualGateReason(state: ResidualGateState): ResidualGateReason {
  if (state.correctionBankId === null) return "no_correction";
  if (state.correctionBankId !== state.playbackBankId) return "bank_mismatch";
  if (state.replaced.size > 0) return "role_replaced";
  return "open";
}

/** 1 when the correction may play in full, 0 when it must be silent. Never a partial gain. */
export function residualGateLevel(state: ResidualGateState): 0 | 1 {
  return residualGateReason(state) === "open" ? 1 : 0;
}

/** Apply the events with `at <= t`, in time order, to the initial state. */
export function residualGateStateAt(
  initial: ResidualGateState,
  events: readonly ResidualGateEvent[],
  t: number,
): ResidualGateState {
  const replaced = new Set(initial.replaced);
  let playbackBankId = initial.playbackBankId;
  const ordered = events
    .filter((event) => event.at <= t)
    .sort((a, b) => a.at - b.at);
  for (const event of ordered) {
    if (event.bankId !== playbackBankId) {
      // A different bank became the playing bank: its residual is not this correction.
      playbackBankId = event.bankId;
      replaced.clear();
      continue;
    }
    if (event.kind === "replace") replaced.add(event.role);
    else replaced.delete(event.role);
  }
  return { playbackBankId, correctionBankId: initial.correctionBankId, replaced };
}

export type ResidualGateBreakpoint = { time: number; gain: number };

/**
 * Automation breakpoints for the correction gain from `from` to `to`, sharing the removal clock. Each
 * event produces a linear ramp of `rampSeconds` starting at its `at`, the same as the native removal.
 * Overlapping events chain from the level already reached. Returns [] if there is nothing to schedule.
 */
export function residualGateBreakpoints(
  initial: ResidualGateState,
  events: readonly ResidualGateEvent[],
  from: number,
  to: number,
  rampSeconds = 0.04,
): ResidualGateBreakpoint[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const start = residualGateStateAt(initial, events, from);
  let level: number = residualGateLevel(start);
  const points: ResidualGateBreakpoint[] = [{ time: from, gain: level }];
  const relevant = events
    .filter((event) => event.at > from && event.at <= to)
    .sort((a, b) => a.at - b.at);
  for (const event of relevant) {
    const next = residualGateLevel(residualGateStateAt(initial, events, event.at));
    if (next === level) continue;
    points.push({ time: event.at, gain: level });
    points.push({ time: event.at + Math.max(0, rampSeconds), gain: next });
    level = next;
  }
  return points;
}

/**
 * Correction level applied to the mix correction channel, combining the existing fader/isolation rules with
 * the whole-bank gate. `levels` are the current fader values; `stemTypes` the native stems of the bank.
 */
export function residualCorrectionLevel(input: {
  hasCorrectionAsset: boolean;
  isolatedStem: string | null;
  temporaryIsolationActive: boolean;
  levels: Record<string, number>;
  stemTypes: string[];
  gate: ResidualGateState;
}): number {
  const enabled = shouldEnableSessionMixCorrection({
    hasCorrectionAsset: input.hasCorrectionAsset,
    isolatedStem: input.isolatedStem,
    temporaryIsolationActive: input.temporaryIsolationActive,
    levels: input.levels,
  });
  if (!enabled) return 0;
  return residualGateLevel(input.gate) * sessionMixCorrectionEnvelope(input.levels, input.stemTypes);
}
