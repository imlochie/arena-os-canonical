export type BoundSessionCue = {
  sessionId: string;
  itemId: string | null;
  position: number;
};

type Input = {
  sessionId: string;
  currentItemId: string | null;
  explicit?: { itemId: string | null | undefined; position: number };
  deck: { itemId: string | null; readPersistenceCue: () => number | null } | null | undefined;
  previous: BoundSessionCue | null;
  saved: BoundSessionCue | null;
};

/** The active queue identity and its source cue are one persistence authority.
 * Never sample an outgoing or not-yet-loaded deck under the incoming item ID.
 * Intentional commands carry their cue; a background state save may reuse only
 * a known cue for the same session and item while that item's deck binds. */
export function resolveSessionPersistenceCue(input: Input): BoundSessionCue | null {
  const { sessionId, currentItemId, explicit, deck, previous, saved } = input;
  const valid = (position: unknown): position is number =>
    typeof position === "number" && Number.isFinite(position) && position >= 0;
  const bound = (position: number): BoundSessionCue => ({ sessionId, itemId: currentItemId, position });
  if (explicit !== undefined) {
    if (explicit.itemId !== currentItemId || !valid(explicit.position)) return null;
    return bound(currentItemId === null ? 0 : explicit.position);
  }
  if (currentItemId === null) return bound(0);
  if (deck?.itemId === currentItemId) {
    const position = deck.readPersistenceCue();
    if (valid(position)) return bound(position);
  }
  for (const candidate of [previous, saved]) {
    if (candidate?.sessionId === sessionId && candidate.itemId === currentItemId && valid(candidate.position)) {
      return bound(candidate.position);
    }
  }
  return null;
}
