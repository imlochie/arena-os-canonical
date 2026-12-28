import type { CandidateAlignmentId } from "./CandidateAlignmentLab";
type Candidate<P> = {
  id: CandidateAlignmentId;
  title: string;
  available: boolean;
  plan: P | null;
  unavailableReason?: string;
};
export type ArrangementChoice<T> = { selected: T; reason: null } | { selected: null; reason: string };

/** Selecting a different strategy is a creative edit, not a failure recovery.
 * Keep alternatives visible but never install one on the user's behalf. The
 * same rule is used after comparison, source reversal and picker changes. */
export function resolveArrangementIntent<T extends Candidate<unknown>>(
  requested: CandidateAlignmentId,
  candidates: readonly T[],
): ArrangementChoice<T & { plan: NonNullable<T["plan"]> }> {
  const matches = candidates.filter(candidate => candidate.id === requested);
  const candidate = matches.length === 1 ? matches[0] : null;
  if (candidate?.available && candidate.plan != null) {
    return { selected: candidate as T & { plan: NonNullable<T["plan"]> }, reason: null };
  }
  const name = requested === "full-length" ? "Full Length" : candidate?.title ?? requested;
  const why = matches.length > 1 ? "the planner returned ambiguous alternatives"
    : candidate?.unavailableReason ?? "the planner could not provide this arrangement";
  return { selected: null, reason: `${name} is unavailable for this pair: ${why}. No other arrangement has been selected. Choose an available alternative explicitly to change the arrangement.` };
}
