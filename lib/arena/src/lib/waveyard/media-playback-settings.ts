/** Avoid needless native property writes on a running media channel. React
 * callback refs and mixer updates may repeat at animation-frame cadence.
 * Browser engines need not implement an idempotent setter as a no-op. */
export const mediaPitchProperties = ["preservesPitch", "webkitPreservesPitch", "mozPreservesPitch"] as const;

export function setMediaPitchPreserving(element: HTMLAudioElement, enabled: boolean) {
  const capabilities = element as unknown as Record<string, unknown>;
  for (const property of mediaPitchProperties) {
    if (!(property in capabilities)) continue;
    try {
      if (capabilities[property] !== enabled) capabilities[property] = enabled;
      if (capabilities[property] === enabled) return true;
    } catch {
      // Try a browser-prefixed implementation before declaring the mode unavailable.
    }
  }
  return false;
}

export function applyMediaPlaybackRate(element: HTMLAudioElement, rate: number, pitchPreserving = false) {
  if (pitchPreserving && !setMediaPitchPreserving(element, true)) {
    throw new Error("Pitch lock is unavailable for this audio element.");
  }
  if (!pitchPreserving) setMediaPitchPreserving(element, false);
  if (element.playbackRate !== rate) element.playbackRate = rate;
}

