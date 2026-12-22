/**
 * The composition clock, separated from the content evidence a role change
 * re-measures.
 *
 * Removing a bed role (bass, drums, ...) does not change the recording: the
 * retained stems stay on the SAME source clock, so the tempo measured on the
 * bed before the change and the tempo measured on the retained stems after it
 * are two measurements of the same timeline. A re-measurement on fewer stems
 * is therefore not a new clock — it is a weaker reading of the same clock,
 * and it can easily land on a different pulse (a bed whose verified tempo is
 * 121.998 BPM can measure 80.75 BPM once its drums and bass are gone).
 *
 * Letting that reading replace the verified clock silently rewrites the
 * mashup's tempo master, and the lead is warped to the new value. The lead
 * then plays at 80.75 BPM instead of the 121.998 BPM the user chose, with
 * every bar and entry point measured against the wrong pulse.
 *
 * This module answers one question and nothing else: which clock governs the
 * composition?
 *
 *   - The trusted lead clock wins. A retained-backing reading may only
 *     supply a clock when the lead has none at all.
 *   - A conflict is classified with the LIVE Fit policy (the same confidence
 *     gate, half/double alias handling and bounded automatic stretch the
 *     live player uses), so the mashup route and the live player agree about
 *     what counts as a conflicting pulse instead of each inventing its own
 *     thresholds.
 *   - Harmony, activity and section evidence are NOT part of this decision.
 *     Those describe what plays, not when it plays, and they are re-measured
 *     on the retained material by the caller.
 */

import {
  trustedAnalysisBeatGrid,
  trustedAnalysisBpm,
} from "../types/analysis-confidence";
import { tempoRatioForBpm } from "../types/beat-grid";
import {
  hasReliableLiveStemTempoEvidence,
  isHalfDoubleTempoPair,
  liveStemTempoStretchRatio,
  type LiveStemTempoEvidence,
} from "../library/session-logic";

export const COMPOSITION_CLOCK_ENGINE = "waveyard-composition-clock-v1";

/** One tempo/grid reading, with the confidence that was measured for it. */
export type CompositionClockReading = {
  bpm: number | null;
  bpmConfidence: number | null;
  beatGridMs: number[] | null;
  beatConfidence: number | null;
  downbeatGridMs: number[] | null;
  downbeatConfidence: number | null;
};

/**
 * Where a clock came from.
 *
 * `source-clock` is measured on the source's own material and survives a role
 * change, because the retained stems are part of that same recording.
 * `retained-backing` is measured on the reduced mix that is left after roles
 * are removed, so it is a weaker reading of the same timeline and must not
 * silently displace a verified clock.
 */
export type CompositionClockScope = "source-clock" | "retained-backing";

export type CompositionClockConflictKind =
  /** The retained reading is a half/double alias of the same pulse. */
  | "half-double-alias"
  /** The readings differ, but only by a stretch the live Fit policy allows. */
  | "within-safe-stretch"
  /** The readings differ by more than automatic fitting can absorb. */
  | "outside-safe-stretch"
  /** One side is too uncertain to classify the disagreement. */
  | "unverified-disagreement";

export type CompositionClockConflict = {
  kind: CompositionClockConflictKind;
  leadBpm: number;
  retainedBpm: number;
  /** Retained tempo divided by lead tempo. */
  ratio: number | null;
  reason: string;
};

export type CompositionClockResolution = {
  /** The tempo that governs the composition, or null when none is trusted. */
  bpm: number | null;
  bpmConfidence: number | null;
  beatGridMs: number[] | null;
  beatConfidence: number | null;
  downbeatGridMs: number[] | null;
  downbeatConfidence: number | null;
  /** Which reading supplied the clock. */
  source: "lead-clock" | "retained-backing" | "unavailable";
  /** The conflict that was found, when there was one. */
  conflict: CompositionClockConflict | null;
  rationale: string[];
  warnings: string[];
};

/** Two tempi closer than this are the same reading, not a conflict. */
const SAME_TEMPO_TOLERANCE_BPM = 0.5;

function liveFitEvidence(
  lead: CompositionClockReading,
  retained: CompositionClockReading,
): LiveStemTempoEvidence {
  return {
    recipientBpmConfidence: lead.bpmConfidence,
    donorBpmConfidence: retained.bpmConfidence,
    recipientBeatConfidence: lead.beatConfidence,
    donorBeatConfidence: retained.beatConfidence,
  };
}

/**
 * Classify a disagreement between the lead clock and a retained-backing
 * reading with the live Fit policy. The caller keeps the lead clock in every
 * case; this only explains what kind of disagreement it is.
 */
export function classifyCompositionClockConflict(input: {
  leadBpm: number;
  retainedBpm: number;
  lead: CompositionClockReading;
  retained: CompositionClockReading;
}): CompositionClockConflict | null {
  const { leadBpm, retainedBpm } = input;
  if (Math.abs(retainedBpm - leadBpm) <= SAME_TEMPO_TOLERANCE_BPM) return null;
  const ratio = tempoRatioForBpm(retainedBpm, leadBpm);
  if (isHalfDoubleTempoPair(leadBpm, retainedBpm)) {
    return {
      kind: "half-double-alias",
      leadBpm,
      retainedBpm,
      ratio,
      reason: `The retained backing measures ${retainedBpm} BPM, a half/double alias of the lead's ${leadBpm} BPM.`,
    };
  }
  const evidence = liveFitEvidence(input.lead, input.retained);
  if (!hasReliableLiveStemTempoEvidence(evidence)) {
    return {
      kind: "unverified-disagreement",
      leadBpm,
      retainedBpm,
      ratio,
      reason: `The retained backing measures ${retainedBpm} BPM against the lead's ${leadBpm} BPM, and one side is below the live Fit confidence threshold (0.50), so the disagreement cannot be classified.`,
    };
  }
  const stretch = liveStemTempoStretchRatio(leadBpm, retainedBpm, evidence);
  if (stretch === null) {
    return {
      kind: "outside-safe-stretch",
      leadBpm,
      retainedBpm,
      ratio,
      reason: `The retained backing measures ${retainedBpm} BPM against the lead's ${leadBpm} BPM; matching them would need a stretch outside the live Fit range (0.80-1.25x), so this is a different pulse rather than a fit.`,
    };
  }
  return {
    kind: "within-safe-stretch",
    leadBpm,
    retainedBpm,
    ratio,
    reason: `The retained backing measures ${retainedBpm} BPM against the lead's ${leadBpm} BPM, a difference the live Fit policy can absorb (x${stretch.toFixed(3)}), so it is treated as measurement noise on the same clock.`,
  };
}

/**
 * Resolve which clock governs a composition whose bed roles changed.
 *
 * `lead` is the trusted clock of the composition (the source clock the user
 * chose). `retained` is a tempo re-measured on the material left after roles
 * were removed. The lead clock wins whenever it is trusted; the retained
 * reading may only supply a clock the lead does not have.
 */
export function resolveCompositionClock(input: {
  lead: CompositionClockReading;
  retained: CompositionClockReading;
}): CompositionClockResolution {
  const leadBpm = trustedAnalysisBpm(input.lead.bpm, input.lead.bpmConfidence);
  const retainedBpm = trustedAnalysisBpm(input.retained.bpm, input.retained.bpmConfidence);
  const leadGrid = trustedAnalysisBeatGrid(
    input.lead.beatGridMs,
    input.lead.bpmConfidence,
    input.lead.beatConfidence,
  );
  const retainedGrid = trustedAnalysisBeatGrid(
    input.retained.beatGridMs,
    input.retained.bpmConfidence,
    input.retained.beatConfidence,
  );
  const rationale: string[] = [];
  const warnings: string[] = [];

  if (leadBpm !== null) {
    const conflict = retainedBpm === null
      ? null
      : classifyCompositionClockConflict({
        leadBpm,
        retainedBpm,
        lead: input.lead,
        retained: input.retained,
      });
    rationale.push(
      `The composition keeps the lead's verified ${leadBpm} BPM clock; the retained backing's tempo is content evidence for the changed roles, not a new clock.`,
    );
    if (conflict !== null) {
      rationale.push(conflict.reason);
      if (conflict.kind === "outside-safe-stretch" || conflict.kind === "unverified-disagreement") {
        warnings.push(
          `${conflict.reason} The verified lead clock was kept; the retained stems may not line up with it, and no automatic re-timing was applied to make them fit.`,
        );
      }
    }
    // A grid on the same clock stays usable even when only the retained
    // measurement produced one: the retained stems are the same recording.
    const beatGridMs = leadGrid ?? retainedGrid;
    const beatConfidence = leadGrid !== null ? input.lead.beatConfidence : input.retained.beatConfidence;
    if (leadGrid === null && retainedGrid !== null) {
      rationale.push("The beat grid comes from the retained-backing measurement on the same source clock.");
    }
    return {
      bpm: leadBpm,
      bpmConfidence: input.lead.bpmConfidence,
      beatGridMs,
      beatConfidence,
      downbeatGridMs: input.lead.downbeatGridMs,
      downbeatConfidence: input.lead.downbeatConfidence,
      source: "lead-clock",
      conflict,
      rationale,
      warnings,
    };
  }

  if (retainedBpm !== null) {
    rationale.push(
      `The lead has no verified tempo, so the retained backing's ${retainedBpm} BPM supplies the clock.`,
    );
    warnings.push(
      "The composition's clock comes from the retained backing after the role change, not from a verified lead analysis.",
    );
    return {
      bpm: retainedBpm,
      bpmConfidence: input.retained.bpmConfidence,
      beatGridMs: retainedGrid,
      beatConfidence: input.retained.beatConfidence,
      downbeatGridMs: input.retained.downbeatGridMs,
      downbeatConfidence: input.retained.downbeatConfidence,
      source: "retained-backing",
      conflict: null,
      rationale,
      warnings,
    };
  }

  rationale.push("Neither the lead nor the retained backing has a verified tempo; the planner's unverified fallback applies.");
  warnings.push("No verified tempo is available for this composition; beat synchronisation cannot be guaranteed.");
  return {
    bpm: null,
    bpmConfidence: null,
    beatGridMs: null,
    beatConfidence: null,
    downbeatGridMs: null,
    downbeatConfidence: null,
    source: "unavailable",
    conflict: null,
    rationale,
    warnings,
  };
}
