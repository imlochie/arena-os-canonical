import type { MashupSourceProfile } from "./mashup";
import { unavailableEvidence } from "./musical-evidence";

/**
 * Source identity survives a stem edit; measurements of its previous mix do
 * not. Clear both representations before measuring the changed composition,
 * otherwise profileFromCurrentEvidence can silently restore removed material.
 *
 * This is deliberately not a compatibility classifier. Unknown evidence must
 * remain unknown while the existing continuous-placement fallback stays usable.
 *
 * `keepSourceClock` is the one exception, and it is a timing exception, not a
 * musical one. Removing a bed role does not move the recording: the retained
 * stems stay on the same source clock, so the source's own tempo and beat grid
 * still describe WHEN the retained material plays. What stops describing the
 * composition is its content — chords, activity and section boundaries, which
 * are measured on the mix that is left. A caller that re-measures the
 * retained mix therefore keeps the clock and replaces the content.
 */
export function invalidateCompositionEvidence(
  profile: MashupSourceProfile,
  changedStemTypes: readonly string[],
  options: { keepSourceClock?: boolean } = {},
): MashupSourceProfile {
  if (changedStemTypes.length === 0) return profile;
  const reason = `The composition changed (${[...new Set(changedStemTypes)].sort().join(", ")}); previous mix measurements are not current composition evidence.`;
  const keepSourceClock = options.keepSourceClock === true;
  return {
    ...profile,
    ...(keepSourceClock ? {} : {
      bpm: null,
      bpmConfidence: null,
      bpmCandidates: null,
      beatGridMs: null,
      beatConfidence: null,
      downbeatGridMs: null,
      downbeatConfidence: null,
    }),
    musicalKey: null,
    keyConfidence: null,
    sections: [],
    harmonyEvents: [],
    harmonyEvidenceSource: undefined,
    harmonyEvidenceStemType: undefined,
    drumEvents: [],
    bassEvents: [],
    vocalPhrases: [],
    vocalActivityIntervals: [],
    vocalPitchFrames: [],
    evidence: profile.evidence ? {
      ...profile.evidence,
      features: {
        ...profile.evidence.features,
        // The clock stays bound to the source analysis that measured it: the
        // retained stems are part of that same recording.
        ...(keepSourceClock ? {} : {
          tempo: unavailableEvidence(reason),
          beatGrid: unavailableEvidence(reason),
        }),
        key: unavailableEvidence(reason),
        sections: unavailableEvidence(reason),
        harmony: unavailableEvidence(reason),
        drumEvents: unavailableEvidence(reason),
        bassAttacks: unavailableEvidence(reason),
        vocalPhrases: unavailableEvidence(reason),
        vocalActivityIntervals: unavailableEvidence(reason),
        vocalPitchFrames: unavailableEvidence(reason),
      },
    } : undefined,
    grooveWarnings: [...(profile.grooveWarnings ?? []), reason],
  };
}
