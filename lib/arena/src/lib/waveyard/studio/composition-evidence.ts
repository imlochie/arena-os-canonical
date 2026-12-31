import { measuredIsolatedDrumPhaseGrid, type MashupSourceProfile } from "./mashup";
import { currentEvidenceValue, unavailableEvidence } from "./musical-evidence";
import { trustedAnalysisBpm, trustedAnalysisBeatGrid } from "../types/analysis-confidence";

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
    sectionOrdinalClock: null,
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


// The lead clock belongs to the unchanged source timeline, not whichever
// instruments happen to survive the user's choice. Keep it separate from
// retained-composition harmony, activity, and section measurements. Only
// reuse a current, measured and mutually trusted tempo/grid pair.
export function retainFullLengthLeadClock(
  lead: MashupSourceProfile,
  composition: MashupSourceProfile,
): MashupSourceProfile {
  const packet = lead.evidence;
  const target = composition.evidence;
  const checksum = lead.sourceChecksumSha256;
  if (!packet || !target || !checksum || packet.source.checksumSha256 !== checksum
    || target.source.checksumSha256 !== checksum || composition.sourceChecksumSha256 !== checksum
    || packet.source.assetId !== lead.sourceAssetId || target.source.assetId !== lead.sourceAssetId
    || composition.sourceAssetId !== lead.sourceAssetId) return composition;
  const tempo = currentEvidenceValue(packet.features.tempo, checksum);
  const grid = currentEvidenceValue(packet.features.beatGrid, checksum);
  if (!tempo || !grid) return composition;
  const standardClock=trustedAnalysisBpm(tempo.bpm,tempo.confidence)!==null
    &&Boolean(trustedAnalysisBeatGrid(grid.beatsMs,tempo.confidence,grid.confidence));
  // The Full Length planner already accepts a regularly spaced, phase-
  // corroborated isolated drum grid when its autocorrelation score is weak.
  // Preserve precisely that verified source clock after a role replacement.
  // A raw mix, stale stem, mismatched provenance or arbitrary confident
  // number must not qualify as isolated-percussion evidence.
  const t=packet.features.tempo,g=packet.features.beatGrid;
  const identicalDrums=t.status==="measured"&&g.status==="measured"
    &&t.provenance.subject==="separated-stem"&&g.provenance.subject==="separated-stem"
    &&["drums","percussion"].includes(t.provenance.stemType??"")
    &&t.provenance.stemType===g.provenance.stemType
    &&Boolean(t.provenance.stemAssetId)&&t.provenance.stemAssetId===g.provenance.stemAssetId
    &&/^[a-f0-9]{64}$/i.test(t.provenance.stemChecksumSha256??"")
    &&t.provenance.stemChecksumSha256===g.provenance.stemChecksumSha256
    &&t.provenance.analysisEngine===g.provenance.analysisEngine
    &&t.provenance.analysisEngineVersion===g.provenance.analysisEngineVersion;
  const measuredPhase=!standardClock&&identicalDrums
    &&lead.beatGridAlignmentConfidence===grid.confidence
    &&measuredIsolatedDrumPhaseGrid({bpm:tempo.bpm,bpmConfidence:tempo.confidence,
      beatGridMs:grid.beatsMs,beatConfidence:grid.confidence},lead.durationMs)!==null;
  if(!standardClock&&!measuredPhase)return composition;
  const clockWarnings=(composition.grooveWarnings??[]).filter(w=>![
    "Neither the lead nor the retained backing has a verified tempo; the planner's unverified fallback applies.",
    "No verified tempo is available for this composition; beat synchronisation cannot be guaranteed.",
    "The composition's clock comes from the retained backing after the role change, not from a verified lead analysis.",
    "The changed composition produced no measurable beat grid, and the source clock was not verified either; previous beat and downbeat grids are unavailable, not timing evidence for this mix.",
  ].includes(w)&&!w.startsWith("The lead has no verified tempo, so the retained backing's "));
  return {
    ...composition,
    bpm: tempo.bpm,
    bpmConfidence: tempo.confidence,
    bpmCandidates: lead.bpmCandidates,
    tempoEvidenceScope:"source-clock",
    beatGridMs: grid.beatsMs,
    beatConfidence: grid.confidence,
    beatGridAlignmentConfidence: lead.beatGridAlignmentConfidence,
    // Retained analysis cannot supply a bar phase for this distinct clock.
    downbeatGridMs: null,
    downbeatConfidence: null,
    evidence: { ...target, features: {
      ...target.features,
      tempo: packet.features.tempo,
      beatGrid: packet.features.beatGrid,
    }},
    grooveWarnings: [...clockWarnings,
      measuredPhase
        ?"Full Length keeps the verified isolated-drum phase grid and its measured low BPM confidence; changing roles cannot discard that source clock."
        :"Full Length uses the checksum-current lead source tempo and beat grid. Retained stems determine harmony and activity, not a different tempo."],
  };
}
