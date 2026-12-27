import type { MashupDuckCurve } from "./mashup-duck";

/** Generated mix automation is separate from the user's volume lane. It is
 * timeline-bound, like other automation, and never replaces individual stems.
 * Eight-bit depth reproduces the preview's 28% duck within 0.00055 gain. */
export type InstantMixContract = {
  version: 1;
  sampleRate: number;
  hopFrames: number;
  durationFrames: number;
  duckDepth: number;
  depthBase64: string;
  backingTrackIds: string[];
};

export function makeInstantMixContract(curve: MashupDuckCurve, sampleRate: number,
  durationFrames: number, duckDepth: number, backingTrackIds: string[]): InstantMixContract {
  let binary = "";
  for (let at = 0; at < curve.depth.length; at += 8192) {
    binary += String.fromCharCode(...Uint8Array.from(curve.depth.subarray(at, at + 8192),
      depth => Math.round(Math.max(0, Math.min(1, depth)) * 255)));
  }
  return { version: 1, sampleRate, hopFrames: curve.hop, durationFrames,
    duckDepth, depthBase64: btoa(binary), backingTrackIds };
}

export function parseInstantMixContract(raw: unknown): { contract: InstantMixContract; depth: Uint8Array } | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Partial<InstantMixContract>;
  const rate = v.sampleRate, hop = v.hopFrames, frames = v.durationFrames, depth = v.duckDepth;
  if (v.version !== 1 || typeof rate !== "number" || !Number.isSafeInteger(rate) || rate < 8000 || rate > 192000
    || typeof hop !== "number" || hop !== Math.max(1, Math.round(rate / 1000))
    || typeof frames !== "number" || !Number.isSafeInteger(frames) || frames < 1 || frames > rate * 900
    || typeof depth !== "number" || !Number.isFinite(depth) || depth < 0 || depth > 0.28
    || typeof v.depthBase64 !== "string" || v.depthBase64.length > 1_250_000
    || !Array.isArray(v.backingTrackIds) || !v.backingTrackIds.every(id => typeof id === "string" && id.length <= 100)
    || new Set(v.backingTrackIds).size !== v.backingTrackIds.length) return null;
  try {
    const binary = atob(v.depthBase64);
    if (binary.length !== Math.ceil(frames / hop)) return null;
    return { contract: v as InstantMixContract, depth: Uint8Array.from(binary, ch=>ch.charCodeAt(0)) };
  } catch { return null; }
}

/** Gain on the original preview clock, even for exports at another rate. */
export function instantMixGainAt(parsed: NonNullable<ReturnType<typeof parseInstantMixContract>>,
  frame: number, sampleRate: number): number {
  const {contract,depth} = parsed;
  const original = frame * contract.sampleRate / sampleRate;
  if (original < 0 || original >= contract.durationFrames) return 1;
  return 1 - contract.duckDepth * depth[Math.floor(original / contract.hopFrames)]! / 255;
}
