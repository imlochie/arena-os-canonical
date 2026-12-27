/** A clip geometry in the saved arrangement's global millisecond clock. */
type ClipGeometry = { timelineStartMs: number; durationMs: number; fadeInMs: number };

/**
 * An end-anchored fade must not taper an earlier completed clip. Where an
 * earlier clip crosses the proposed fade window, shorten to its end rather
 * than attempting to represent a partial global envelope as a clip-local
 * fade. This preserves the existing simple clip fade format without
 * changing a staggered role's level before the next-track boundary.
 */
export function endAnchoredFadeCapacityMs(clips: readonly ClipGeometry[], endMs: number, fallbackMs: number): number {
  return clips.reduce((capacity, clip) => {
    const clipEnd = clip.timelineStartMs + clip.durationMs;
    const available = clipEnd < endMs
      ? endMs - clipEnd
      : clipEnd === endMs
        ? Math.max(0, clip.durationMs - clip.fadeInMs)
        : 0;
    return Math.min(capacity, available);
  }, Math.max(0, fallbackMs));
}

/** Only a clip that actually reaches the shared fade endpoint can taper. */
export function endAnchoredFadeOutMs(clip: ClipGeometry, endMs: number, fadeMs: number): number {
  if (clip.timelineStartMs + clip.durationMs !== endMs) return 0;
  return Math.min(fadeMs, Math.max(0, clip.durationMs - clip.fadeInMs));
}
