/**
 * The bed profile of a mashup whose roles changed.
 *
 * Removing a bed role (bass, drums, ...) leaves the retained stems on the
 * SAME source clock: the recording did not change, only which parts of it
 * play. So the composition's clock and its content are recomputed separately:
 *
 *   - the CLOCK (tempo, beat grid, downbeat grid) stays on the source's own
 *     verified measurement. A tempo re-measured on the reduced mix is a
 *     weaker reading of that same clock — a bed verified at 121.998 BPM can
 *     measure 80.75 BPM once its drums and bass are gone — and letting it
 *     replace the verified clock silently rewrites the mashup's tempo master
 *     and drags the lead onto a foreign pulse.
 *   - the CONTENT (key, activity, section boundaries) is re-measured on the
 *     retained stems, because the removed roles no longer contribute to it.
 *
 * Donor material is analyzed on its own source and mapped only after the
 * planner has selected a placement. Treating donor sample zero as bed sample
 * zero would contaminate the retained mix's analysis with a cross-song
 * overlay that is not the audio the renderer will produce.
 */

import { DESKTOP_ANALYSIS_ENGINE, DESKTOP_ANALYSIS_ENGINE_VERSION } from "../types/analysis-provenance";
import { analyseStereoPcm, type MashupSourceProfile } from "./mashup";
import { resolveCompositionClock, type CompositionClockReading } from "./composition-clock";
import { deriveSectionsForComposition } from "./composed-bed-sections";
import { invalidateCompositionEvidence } from "./composition-evidence";
import { measuredEvidence, unavailableEvidence, type MusicalEvidenceProvenance } from "./musical-evidence";

/** The bed audio is decoded at the render rate; the analysis expects it too. */
export const BED_COMPOSITION_SAMPLE_RATE = 44_100;

export type CompositionAnalysisStem = {
  stemType: string;
  pcm: Float32Array;
  stemAssetId: string;
  stemChecksumSha256: string;
};

export function bedProfileFromComposition(input: {
  /** The bed profile before the role change, with its source clock. */
  original: MashupSourceProfile;
  /** The sum of the retained bed stems, on the bed's own source clock. */
  retainedBedPcm: Float32Array;
  /** The bed roles that were removed. */
  replacedStemTypes: readonly string[];
  /** The retained stems themselves, for the content re-measurement. */
  analysisStemPcms?: readonly CompositionAnalysisStem[];
  sampleRate?: number;
}): MashupSourceProfile {
  const {
    original: source,
    retainedBedPcm,
    replacedStemTypes,
    analysisStemPcms = [],
    sampleRate = BED_COMPOSITION_SAMPLE_RATE,
  } = input;
  // No musical material changed: keep the existing analysis untouched.
  if (replacedStemTypes.length === 0) return source;
  // The source clock is read BEFORE the invalidation, because the invalidation
  // is what removes the content measurements.
  const leadClock: CompositionClockReading = {
    bpm: source.bpm,
    bpmConfidence: source.bpmConfidence ?? null,
    beatGridMs: source.beatGridMs ?? null,
    beatConfidence: source.beatConfidence ?? null,
    downbeatGridMs: source.downbeatGridMs ?? null,
    downbeatConfidence: source.downbeatConfidence ?? null,
  };
  const original = invalidateCompositionEvidence(source, replacedStemTypes, { keepSourceClock: true });

  let analysis: ReturnType<typeof analyseStereoPcm>;
  try {
    analysis = analyseStereoPcm(retainedBedPcm);
  } catch {
    return {
      ...original,
      grooveWarnings: [
        ...(original.grooveWarnings ?? []),
        `The stem change (${replacedStemTypes.join(", ")}) could not be re-analysed. The source clock was kept; the content measurements are unavailable and the planner must use its unverified continuous fallback.`,
      ],
    };
  }

  const measuredDurationMs = Math.round((retainedBedPcm.length / 2 / sampleRate) * 1000);
  // Sections are re-derived from the retained bed roles. Removed bed stems
  // cannot contribute stale activity, and donor events cannot create boundaries
  // at unaligned sample indices.
  const derivedSections = deriveSectionsForComposition(retainedBedPcm, {
    sampleRate,
    stemPcms: analysisStemPcms.map(({ stemType, pcm }) => ({ stemType, pcm })),
  });
  // Missing replacement measurements remain unavailable. The planner must not
  // restore an old confident grid merely because the source file ID survives.
  const hasNewBeatGrid = Array.isArray(analysis.beatGridMs) && analysis.beatGridMs.length > 1;
  const composedSections = derivedSections.ok ? derivedSections.sections : [];

  /**
   * The re-measured values MUST also be written into the evidence packet.
   *
   * This is not bookkeeping. `planMashup` starts by calling
   * `profileFromCurrentEvidence`, which overwrites `bpm`, `musicalKey`,
   * `beatGridMs` and `sections` from `profile.evidence` whenever the packet's
   * checksum still matches the source. So retained-bed measurements must also
   * replace stale evidence there, or planning silently restores the removed
   * role's analysis. The packet is addressed to the original source asset
   * because that is the identity the rest of the session references; its
   * request-time provenance applies only to retained bed stems.
   */
  const retainedBedProvenance: MusicalEvidenceProvenance = {
    analysisEngine: DESKTOP_ANALYSIS_ENGINE,
    analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
    sourceChecksumSha256: original.sourceChecksumSha256 ?? "",
    subject: "source-mix",
    persistence: "request" as const,
    contributors: analysisStemPcms.map((stem) => ({
      analysisEngine: DESKTOP_ANALYSIS_ENGINE,
      analysisEngineVersion: DESKTOP_ANALYSIS_ENGINE_VERSION,
      sourceChecksumSha256: original.sourceChecksumSha256 ?? "",
      subject: "separated-stem",
      stemAssetId: stem.stemAssetId,
      stemType: stem.stemType,
      stemChecksumSha256: stem.stemChecksumSha256,
      persistence: "request",
    })),
  };
  /**
   * Which clock governs the composition. The verified source clock wins; a
   * retained-backing reading may only supply a clock the source never had.
   * The conflict between the two is classified with the live Fit policy so
   * the mashup route and the live player agree on what a conflicting pulse
   * is.
   */
  const clock = resolveCompositionClock({
    lead: leadClock,
    retained: {
      bpm: analysis.bpm,
      bpmConfidence: analysis.bpmConfidence ?? null,
      beatGridMs: hasNewBeatGrid ? analysis.beatGridMs : null,
      beatConfidence: hasNewBeatGrid ? analysis.beatConfidence : null,
      downbeatGridMs: analysis.downbeatGridMs ?? null,
      downbeatConfidence: analysis.downbeatConfidence ?? null,
    },
  });
  const clockWarnings = [
    ...clock.warnings,
    ...(clock.conflict === null ? [] : [clock.conflict.reason]),
  ];
  const evidence = original.evidence
    ? {
      ...original.evidence,
      features: {
        ...original.evidence.features,
        // The clock stays bound to the source analysis that measured it. Only
        // a clock the source never had is written here from the retained
        // measurement, and then it is marked as a retained-backing reading.
        tempo: clock.source === "lead-clock"
          ? original.evidence.features.tempo
          : clock.bpm === null
            ? unavailableEvidence<{ bpm: number; confidence: number | null }>(
              "No verified tempo is available for the retained backing, and the source clock was not verified either.",
            )
            : measuredEvidence({ bpm: clock.bpm, confidence: clock.bpmConfidence }, retainedBedProvenance),
        beatGrid: clock.source === "lead-clock"
          ? original.evidence.features.beatGrid
          : clock.beatGridMs === null
            ? unavailableEvidence<{ beatsMs: number[]; confidence: number | null }>(
              "No beat grid is available for the retained backing, and the source clock was not verified either.",
            )
            : measuredEvidence({ beatsMs: clock.beatGridMs, confidence: clock.beatConfidence }, retainedBedProvenance),
        ...(analysis.musicalKey !== null
          ? { key: measuredEvidence({ key: analysis.musicalKey, confidence: analysis.keyConfidence }, retainedBedProvenance) }
          : {}),
        ...(derivedSections.ok
          ? {
            sections: measuredEvidence(
              composedSections.map((section) => ({
                label: section.label,
                startMs: section.startMs,
                endMs: section.endMs,
              })),
              retainedBedProvenance,
            ),
          }
          : {}),
      },
    }
    : original.evidence;

  return {
    ...original,
    evidence,
    bpm: clock.bpm,
    bpmConfidence: clock.bpmConfidence,
    bpmCandidates: clock.source === "lead-clock"
      ? original.bpmCandidates ?? null
      : analysis.bpmCandidates ?? null,
    // A retained-backing clock is marked so the planner knows it is a weaker
    // reading of the same clock and may not displace a verified lead clock.
    tempoEvidenceScope: clock.source === "retained-backing" ? "retained-backing" : "source-clock",
    musicalKey: analysis.musicalKey ?? null,
    keyConfidence: analysis.keyConfidence ?? null,
    sections: composedSections,
    beatGridMs: clock.beatGridMs,
    beatConfidence: clock.beatConfidence,
    downbeatGridMs: clock.downbeatGridMs,
    downbeatConfidence: clock.downbeatConfidence,
    durationMs: measuredDurationMs > 0 ? measuredDurationMs : original.durationMs,
    grooveWarnings: [
      ...(original.grooveWarnings ?? []),
      ...clock.rationale,
      ...clockWarnings,
      ...(clock.source === "lead-clock" ? [] : hasNewBeatGrid ? [] : [
        "The changed composition produced no measurable beat grid, and the source clock was not verified either; previous beat and downbeat grids are unavailable, not timing evidence for this mix.",
      ]),
      `Bed-side key, activity and sections were re-measured on the retained bed source clock after removing ${replacedStemTypes.join(", ")}. The composition's tempo and beat grid stay on the verified source clock, because the retained stems are part of that same recording. Donor evidence stays source-relative until its selected placement is rendered.`,
      derivedSections.ok
        ? derivedSections.note
        : `Section boundaries could NOT be re-derived for the retained bed (${derivedSections.reason}). Previous sections and passage fingerprints were invalidated; entry uses the planner's unverified fallback.`,
    ],
  };
}
