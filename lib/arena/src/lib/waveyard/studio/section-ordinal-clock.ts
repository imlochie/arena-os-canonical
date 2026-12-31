import type { MashupSection, MashupSourceProfile } from "./mashup";

/**
 * Ordinal coordinates are meaningful only on the grid that produced the
 * source sections. An isolated-drum playback clock may be a different pulse
 * family/phase from that structural grid, even when the source SHA is same.
 * Never reinterpret persisted rolling-window ordinals on a replacement grid.
 */
export type SectionOrdinalClock = {
  sourceChecksumSha256: string | null;
  beatsMs: number[];
  durationMs: number;
  confidence: number | null;
};

export function sectionOrdinalBoundaryMs(clock: SectionOrdinalClock, beatIndex: number): number | null {
  const beats = clock.beatsMs;
  if (!Number.isInteger(beatIndex) || beatIndex < 0 || beatIndex > beats.length || beats.length < 2) return null;
  if (beatIndex < beats.length) return Math.min(beats[beatIndex]!, clock.durationMs);
  const intervals = beats.slice(1).map((time, index) => time - beats[index]!).sort((a, b) => a - b);
  return Math.min(beats.at(-1)! + intervals[Math.floor(intervals.length / 2)]!, clock.durationMs);
}

/** Legacy sections do not persist a separate grid hash. Admit their original
 * source-analysis grid only when all ordinal-bearing section endpoints and
 * fingerprint identities exactly agree. If the section worker selected a
 * different isolated-drum grid, it stays unavailable rather than being guessed.
 */
export function bindSectionOrdinalClock(input: {
  sourceChecksumSha256?: string;
  sections: readonly MashupSection[];
  beatsMs: number[] | null | undefined;
  durationMs: number;
  confidence: number | null | undefined;
  requireEverySection?: boolean;
}): SectionOrdinalClock | null {
  const beats = input.beatsMs;
  if (!Array.isArray(beats) || beats.length < 2
    || beats.some((beat, i) => !Number.isSafeInteger(beat) || beat < 0 || (i > 0 && beat <= beats[i - 1]!))
    || !Number.isSafeInteger(input.durationMs) || input.durationMs <= 0) return null;
  const clock: SectionOrdinalClock = {
    sourceChecksumSha256: input.sourceChecksumSha256 ?? null,
    beatsMs: [...beats],
    durationMs: input.durationMs,
    confidence: typeof input.confidence === "number" && Number.isFinite(input.confidence)
      && input.confidence >= 0 && input.confidence <= 1 ? input.confidence : null,
  };
  const sections = input.sections.filter(section => input.requireEverySection
    || section.passageFingerprint != null || section.startBeatIndex !== undefined || section.endBeatIndex !== undefined);
  if (!sections.length) return null;
  for (const section of sections) {
    const { startBeatIndex: start, endBeatIndex: end, passageFingerprint: fingerprint } = section;
    if (start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end)
      || start < 0 || start >= beats.length || end <= start || end > beats.length
      || section.endMs <= section.startMs
      || sectionOrdinalBoundaryMs(clock, start) !== section.startMs
      || sectionOrdinalBoundaryMs(clock, end) !== section.endMs) return null;
    if (fingerprint && (fingerprint.startBeatIndex !== start
      || fingerprint.endBeatIndex !== end
      || (clock.sourceChecksumSha256 !== null && fingerprint.sourceChecksumSha256 !== clock.sourceChecksumSha256))) return null;
  }
  return clock;
}

/** Undefined means a legacy in-process caller, not an explicitly rejected
 * database/retained-composition clock. Revalidate against current sections on
 * every use because another stage may have changed the content or identity.
 */
export function currentSectionOrdinalClock(profile: MashupSourceProfile): SectionOrdinalClock | null {
  const explicit = profile.sectionOrdinalClock;
  if (explicit === null) return null;
  if (explicit !== undefined && (explicit.sourceChecksumSha256 !== (profile.sourceChecksumSha256 ?? null)
    || explicit.durationMs !== profile.durationMs)) return null;
  return bindSectionOrdinalClock({
    sourceChecksumSha256: profile.sourceChecksumSha256,
    sections: profile.sections,
    beatsMs: explicit === undefined ? profile.beatGridMs : explicit.beatsMs,
    durationMs: explicit === undefined ? profile.durationMs : explicit.durationMs,
    confidence: explicit === undefined ? profile.beatConfidence : explicit.confidence,
    requireEverySection: explicit !== undefined,
  });
}
