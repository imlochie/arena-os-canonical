import { normaliseMusicalKey, semitoneShift, type MusicalKey } from "./musical-key";
import { tempoRatioForBpm, usableBeatGrid } from "./beat-grid";
import { MIN_VOCAL_ACTIVITY_CONFIDENCE, type VocalActivityInterval } from "./vocal-analysis";
import type { VocalCollisionEvidence } from "./vocal-collision";
import type { BackingSequence } from "./backing-continuity";

export const MUSICAL_MEETING_POINT_ENGINE = "waveyard-musical-meeting-points";
export const MUSICAL_MEETING_POINT_ENGINE_VERSION = "4";
export const MUSICAL_MEETING_POINT_STATES = ["ready", "possible", "experimental"] as const;
export type MusicalMeetingPointState = (typeof MUSICAL_MEETING_POINT_STATES)[number];

export type MeetingPointAnalysis = {
  status: string;
  sourceChecksumSha256: string;
  bpm: number | null;
  musicalKey: string | null;
  beatGridMs: unknown;
};

export type VocalSlotEvidence =
  | { status: "measured"; overlapRatio: number }
  | { status: "no-existing-vocal-clip"; overlapRatio: null }
  | { status: "unavailable"; overlapRatio: null };

/**
 * Projects checksum-current isolated-vocal activity through the same source
 * window and tempo transform as its saved arrangement clip. A null result is
 * unavailable evidence; an empty list is a measured clip with no detected
 * vocal activity.
 */
export function projectVocalActivityToTimeline(input: {
  timelineStartMs: number;
  durationMs: number;
  sourceOffsetMs: number;
  sourceDurationMs: number;
  tempoRatio: number;
  intervals: readonly VocalActivityInterval[] | null;
  /** Already identity-validated source-relative/output-relative timing points. */
  tempoMapPoints?: readonly { sourceMs: number; outputMs: number }[];
}): VocalActivityInterval[] | null {
  const { timelineStartMs, durationMs, sourceOffsetMs, sourceDurationMs, tempoRatio, intervals } = input;
  if (intervals === null
    || ![timelineStartMs, durationMs, sourceOffsetMs, sourceDurationMs, tempoRatio].every(Number.isFinite)
    || ![timelineStartMs, durationMs, sourceOffsetMs].every(Number.isSafeInteger)
    || timelineStartMs < 0 || durationMs <= 0 || sourceOffsetMs < 0 || sourceDurationMs <= 0 || tempoRatio <= 0)
    return null;
  if (!Number.isSafeInteger(timelineStartMs + durationMs)
    || !Number.isFinite(sourceOffsetMs + durationMs * tempoRatio)) return null;
  const points = input.tempoMapPoints;
  if (points && (points.length < 2 || points.length > 512
    || points[0].sourceMs !== 0 || points[0].outputMs !== 0
    || Math.abs(points.at(-1)!.outputMs - durationMs) > 1
    || points.some((point, i) => !Number.isFinite(point.sourceMs) || !Number.isFinite(point.outputMs)
      || point.sourceMs < 0 || point.outputMs < 0
      || (i > 0 && (point.sourceMs <= points[i - 1].sourceMs || point.outputMs <= points[i - 1].outputMs))))) return null;
  const sourceEndMs = Math.min(sourceDurationMs, sourceOffsetMs + (points?.at(-1)?.sourceMs ?? durationMs * tempoRatio));
  if (sourceEndMs <= sourceOffsetMs) return null;
  const outputAt = (sourceMs: number) => {
    if (!points) return (sourceMs - sourceOffsetMs) / tempoRatio;
    const localMs = sourceMs - sourceOffsetMs;
    let low = 0;
    let high = points.length - 1;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (points[middle].sourceMs <= localMs) low = middle;
      else high = middle;
    }
    const left = points[low];
    const right = points[high];
    return left.outputMs + (localMs - left.sourceMs) * (right.outputMs - left.outputMs) / (right.sourceMs - left.sourceMs);
  };
  const result: VocalActivityInterval[] = [];
  for (const interval of intervals) {
    if (![interval.startMs, interval.endMs, interval.confidence].every(Number.isFinite)
      || !Number.isSafeInteger(interval.startMs) || !Number.isSafeInteger(interval.endMs)
      || interval.startMs < 0 || interval.endMs <= interval.startMs
      || interval.confidence < 0 || interval.confidence > 1)
      return null;
    const startMs = Math.max(sourceOffsetMs, interval.startMs);
    const endMs = Math.min(sourceEndMs, interval.endMs);
    if (endMs <= startMs) continue;
    result.push({
      startMs: Math.max(timelineStartMs, Math.round(timelineStartMs + outputAt(startMs))),
      endMs: Math.min(timelineStartMs + durationMs, Math.round(timelineStartMs + outputAt(endMs))),
      confidence: interval.confidence,
    });
  }
  return result.filter((interval) => interval.endMs > interval.startMs)
    .sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
}

/** Fraction of a timeline window covered by the union of measured vocal activity. */
export function vocalActivityOverlapRatio(
  timelineStartMs: number,
  durationMs: number,
  intervals: readonly VocalActivityInterval[] | null,
): number | null {
  if (intervals === null || !Number.isSafeInteger(timelineStartMs) || timelineStartMs < 0
    || !Number.isSafeInteger(durationMs) || durationMs <= 0
    || !Number.isSafeInteger(timelineStartMs + durationMs)) return null;
  const endMs = timelineStartMs + durationMs;
  const clipped: Array<{ start: number; end: number }> = [];
  let weakActivityOverlapsWindow = false;
  for (const interval of intervals) {
    if (!Number.isSafeInteger(interval.startMs) || !Number.isSafeInteger(interval.endMs)
      || interval.endMs <= interval.startMs || !Number.isFinite(interval.confidence)
      || interval.startMs < 0 || interval.confidence < 0 || interval.confidence > 1) return null;
    const start = Math.max(timelineStartMs, interval.startMs);
    const end = Math.min(endMs, interval.endMs);
    if (end <= start) continue;
    if (interval.confidence < MIN_VOCAL_ACTIVITY_CONFIDENCE) {
      weakActivityOverlapsWindow = true;
      continue;
    }
    clipped.push({ start, end });
  }
  // Empty activity is measured silence. Any weak detection inside this window
  // makes its occupancy unknown; ignoring it could rank an occupied slot as
  // clear, even when stronger activity exists elsewhere in the analyzed song.
  if (weakActivityOverlapsWindow) return null;
  clipped.sort((left, right) => left.start - right.start || left.end - right.end);
  let coveredMs = 0;
  let unionStart: number | null = null;
  let unionEnd = 0;
  for (const interval of clipped) {
    if (unionStart === null) {
      unionStart = interval.start;
      unionEnd = interval.end;
    } else if (interval.start <= unionEnd) {
      unionEnd = Math.max(unionEnd, interval.end);
    } else {
      coveredMs += unionEnd - unionStart;
      unionStart = interval.start;
      unionEnd = interval.end;
    }
  }
  if (unionStart !== null) coveredMs += unionEnd - unionStart;
  return Math.max(0, Math.min(1, coveredMs / durationMs));
}

export type MeetingPointSourceRegion = {
  sourceAssetId: string;
  stemAssetId: string;
  stemType?: string;
  sourceChecksumSha256: string;
  sectionId: string | null;
  startBeatIndex: number;
  endBeatIndex: number;
  startMs: number;
  endMs: number;
  phraseBoundaryStart: boolean;
  phraseBoundaryEnd: boolean;
  /** Manual labels are human evidence, not detector output. */
  sectionEvidence?: "detected" | "manual" | null;
  analysis: MeetingPointAnalysis | null;
};

export type MeetingPointTargetRegion = {
  targetClipId: string;
  sourceAssetId: string;
  sourceChecksumSha256: string;
  timelineStartMs: number;
  durationMs: number;
  barCount: number | null;
  sectionId: string | null;
  beatAligned: boolean;
  analysis: MeetingPointAnalysis | null;
  vocalSlotEvidence?: VocalSlotEvidence | null;
  vocalCollisionEvidence?: VocalCollisionEvidence | null;
  backingSequence?: BackingSequence;
  backingClipIds?: string[];
};

export type MusicalMeetingPoint = {
  id: string;
  state: MusicalMeetingPointState;
  source: Pick<MeetingPointSourceRegion, "sourceAssetId" | "stemAssetId" | "sectionId" | "startBeatIndex" | "endBeatIndex" | "startMs" | "endMs">;
  target: Pick<MeetingPointTargetRegion, "targetClipId" | "sourceAssetId" | "timelineStartMs" | "durationMs" | "barCount" | "sectionId" | "backingClipIds">;
  barCount: number | null;
  tempoRatio: number | null;
  tempoSyncEnabled: boolean;
  sourceKey: MusicalKey | null;
  targetKey: MusicalKey | null;
  keyShiftSemitones: number | null;
  keySyncEnabled: boolean;
  beatSnapEnabled: boolean;
  phraseAligned: boolean;
  sectionAligned: boolean;
  reasons: string[];
  vocalSlotEvidence: VocalSlotEvidence | null;
  vocalCollisionEvidence: VocalCollisionEvidence | null;
};

function sourceBars(region: MeetingPointSourceRegion) {
  const count = region.endBeatIndex - region.startBeatIndex;
  return Number.isInteger(count) && count > 0 && count % 4 === 0 ? count / 4 : null;
}

function verifiedAnalysis(analysis: MeetingPointAnalysis | null, checksum: string) {
  return analysis?.status === "complete" && analysis.sourceChecksumSha256 === checksum && usableBeatGrid(analysis.beatGridMs);
}

function stablePointId(source: MeetingPointSourceRegion, target: MeetingPointTargetRegion) {
  return `meeting:${source.stemAssetId}:${source.sectionId ?? "range"}:${source.startMs}-${source.endMs}:${target.targetClipId}:${target.timelineStartMs}-${target.durationMs}`;
}

/**
 * Search inside backing clips instead of stretching/truncating a human-selected
 * phrase to the complete clip. Candidates use the existing remix's 4/4 bar grid;
 * this is a placement search, not inferred musical form. All source material is
 * retained (apart from sub-millisecond integer rounding).
 */
export function manualVocalPlacementWindows(input: {
  source: MeetingPointSourceRegion;
  targets: readonly MeetingPointTargetRegion[];
  remixBpm: number;
}): MeetingPointTargetRegion[] {
  const ratio = tempoRatioForBpm(input.remixBpm, input.source.analysis?.bpm ?? Number.NaN);
  const spanMs = input.source.endMs - input.source.startMs;
  if (ratio === null || !Number.isSafeInteger(spanMs) || spanMs <= 0) return [];
  const durationMs = Math.floor(spanMs / ratio);
  const barMs = 240_000 / input.remixBpm;
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || !Number.isFinite(barMs) || barMs <= 0) return [];
  const bars = spanMs / (60_000 / (input.source.analysis?.bpm ?? Number.NaN) * 4);
  const barCount = Math.abs(bars - Math.round(bars)) < 0.001 ? Math.round(bars) : null;
  return input.targets.flatMap((target) => {
    const endMs = target.timelineStartMs + target.durationMs;
    if (!Number.isSafeInteger(target.timelineStartMs) || target.timelineStartMs < 0
      || !Number.isSafeInteger(endMs) || target.durationMs < durationMs) return [];
    // Include an existing beat-aligned clip start even if it is not a downbeat.
    const starts = new Set<number>();
    if (target.beatAligned) starts.add(target.timelineStartMs);
    const firstBar = Math.ceil(target.timelineStartMs / barMs);
    const lastBar = Math.floor((endMs - durationMs + 0.499) / barMs);
    const count = lastBar - firstBar + 1;
    // Bound work on very long arrangements, sampling the entire clip rather than
    // silently ignoring everything after its opening minutes.
    const samples = Math.min(256, Math.max(0, count));
    for (let index = 0; index < samples; index += 1) {
      const bar = firstBar + (samples === 1 ? 0 : Math.round(index * (count - 1) / (samples - 1)));
      starts.add(Math.round(bar * barMs));
    }
    return [...starts].sort((a, b) => a - b)
      .filter((start) => start >= target.timelineStartMs && start + durationMs <= endMs)
      .map((start) => ({
        ...target,
        timelineStartMs: start,
        durationMs,
        barCount,
        // A subwindow does not inherit the containing clip's section identity.
        sectionId: start === target.timelineStartMs && durationMs === target.durationMs ? target.sectionId : null,
        beatAligned: true,
        vocalSlotEvidence: null,
        vocalCollisionEvidence: null,
      }));
  });
}

/**
 * Discovers descriptive placement recommendations from existing source analysis
 * and an existing remix timeline. This returns no clips and changes no musical
 * state; accepting one is a separate ordinary RemixClip mutation.
 */
export function discoverMusicalMeetingPoints(input: {
  source: MeetingPointSourceRegion;
  targets: MeetingPointTargetRegion[];
  remixBpm: number;
  targetKey: string | null;
}): MusicalMeetingPoint[] {
  const sourceAnalysis = verifiedAnalysis(input.source.analysis, input.source.sourceChecksumSha256);
  if (!sourceAnalysis) return [];
  const bars = sourceBars(input.source);
  const sourceKey = normaliseMusicalKey(input.source.analysis?.musicalKey);
  const projectKey = normaliseMusicalKey(input.targetKey);
  const sourceBpm = input.source.analysis?.bpm ?? null;
  const ratio = tempoRatioForBpm(input.remixBpm, sourceBpm ?? Number.NaN);
  if (!ratio) return [];
  return input.targets
    .filter((target) => Number.isSafeInteger(target.timelineStartMs) && target.timelineStartMs >= 0 && target.durationMs > 0)
    .map((target) => {
      const targetAnalysis = verifiedAnalysis(target.analysis, target.sourceChecksumSha256);
      const equalBars = bars !== null && target.barCount !== null && bars === target.barCount;
      const sectionAligned = input.source.sectionEvidence !== "manual"
        && Boolean(input.source.sectionId && target.sectionId);
      const phraseAligned = input.source.phraseBoundaryStart && input.source.phraseBoundaryEnd;
      const sourceWindowFits = input.source.startMs + Math.round(target.durationMs * ratio) <= input.source.endMs;
      const keyShift = sourceKey && projectKey ? semitoneShift(sourceKey, projectKey) : null;
      const tempoSyncEnabled = Math.abs(ratio - 1) > 0.0001;
      const keySyncEnabled = keyShift !== null && keyShift !== 0;
      const reasons: string[] = [];
      if ((target.backingClipIds?.length ?? 0) > 1)
        reasons.push(`continuous backing spans ${target.backingClipIds!.length} source-contiguous clips`);
      if (equalBars) reasons.push(`${bars} bars match the current window`);
      else reasons.push("bar count differs from the current window");
      if (target.beatAligned) reasons.push("target starts on the remix beat grid");
      else reasons.push("target is not currently beat-aligned");
      if (tempoSyncEnabled) reasons.push(`tempo transform required (${ratio.toFixed(4)}×)`);
      else reasons.push("native tempo matches the remix");
      if (projectKey && sourceKey) reasons.push(keySyncEnabled ? `key transform required (${keyShift! >= 0 ? "+" : ""}${keyShift} semitones)` : "native key matches the remix");
      else reasons.push("key relationship is unavailable; no key shift will be applied");
      if (phraseAligned) reasons.push("source region begins and ends on vocal phrase boundaries");
      if (sectionAligned) reasons.push("both sides use detected section boundaries");
      if (input.source.sectionEvidence === "manual") reasons.push("source range and role were marked by the user; the fit remains an analysis recommendation");
      if (input.source.stemType === "vocals") {
        if (target.vocalCollisionEvidence?.status === "measured") {
          reasons.push(`${Math.round(target.vocalCollisionEvidence.overlapRatio * 100)}% of incoming active vocals overlap existing active vocals`);
        }
        if (target.vocalSlotEvidence?.status === "measured") {
          reasons.push(`existing vocal-role activity overlaps ${Math.round(target.vocalSlotEvidence.overlapRatio * 100)}% of this window`);
        } else if (target.vocalSlotEvidence?.status === "no-existing-vocal-clip") {
          reasons.push("no existing vocal-role clip occupies this window");
        } else {
          reasons.push("existing vocal-role activity is unavailable; no vocal-slot preference was applied");
        }
      }
      if (!sourceWindowFits) reasons.push("source section is shorter than this timeline window");
      if (!targetAnalysis) reasons.push("target source analysis is unavailable");
      // A manually selected phrase need not contain a whole number of bars.
      // Do not disable a valid placement solely because of that musical choice.
      const manualPhraseFits = input.source.sectionEvidence === "manual" && input.source.stemType === "vocals";
      const state: MusicalMeetingPointState = equalBars && target.beatAligned && sourceWindowFits && Boolean(projectKey && sourceKey) && Boolean(targetAnalysis)
        ? "ready"
        : (equalBars || manualPhraseFits) && target.beatAligned && sourceWindowFits && Boolean(targetAnalysis)
          ? "possible"
          : "experimental";
      return {
        id: stablePointId(input.source, target),
        state,
        source: {
          sourceAssetId: input.source.sourceAssetId,
          stemAssetId: input.source.stemAssetId,
          sectionId: input.source.sectionId,
          startBeatIndex: input.source.startBeatIndex,
          endBeatIndex: input.source.endBeatIndex,
          startMs: input.source.startMs,
          endMs: input.source.endMs,
        },
        target: {
          targetClipId: target.targetClipId,
          sourceAssetId: target.sourceAssetId,
          timelineStartMs: target.timelineStartMs,
          durationMs: target.durationMs,
          barCount: target.barCount,
          sectionId: target.sectionId,
          backingClipIds: target.backingClipIds,
        },
        barCount: bars,
        tempoRatio: ratio,
        tempoSyncEnabled,
        sourceKey,
        targetKey: projectKey,
        keyShiftSemitones: keyShift,
        keySyncEnabled,
        // A human-marked vocal boundary may deliberately include a pickup or
        // sit ahead/behind the beat. The target timeline is already checked
        // for beat alignment above; snapping the source offset here would
        // silently replace the listener's selected entrance with a different
        // source moment on the next persisted Studio save.
        beatSnapEnabled: input.source.sectionEvidence !== "manual",
        phraseAligned,
        sectionAligned,
        reasons,
        vocalSlotEvidence: input.source.stemType === "vocals" ? target.vocalSlotEvidence ?? null : null,
        vocalCollisionEvidence: input.source.stemType === "vocals" ? target.vocalCollisionEvidence ?? null : null,
      };
    })
    .sort((left, right) => {
      if (input.source.stemType === "vocals") {
        const leftCollision = left.vocalCollisionEvidence;
        const rightCollision = right.vocalCollisionEvidence;
        if (leftCollision?.status === "measured" && rightCollision?.status === "measured") {
          const order = leftCollision.overlapRatio - rightCollision.overlapRatio;
          if (order !== 0) return order;
          // Equal paired collisions are NOT broken by penalizing host activity
          // that occurs only during donor rests.
          return left.target.timelineStartMs - right.target.timelineStartMs || left.id.localeCompare(right.id);
        }
        if (leftCollision?.status === "measured" || rightCollision?.status === "measured")
          return leftCollision?.status === "measured" ? -1 : 1;
        const slotRank = (evidence: VocalSlotEvidence | null) => evidence?.status === "no-existing-vocal-clip"
          ? -1
          : evidence?.status === "measured" && Number.isFinite(evidence.overlapRatio)
            ? evidence.overlapRatio
            : Number.POSITIVE_INFINITY;
        const slotOrder = slotRank(left.vocalSlotEvidence) - slotRank(right.vocalSlotEvidence);
        if (Number.isFinite(slotOrder) && slotOrder !== 0) return slotOrder;
        if (!Number.isFinite(slotOrder)) {
          const leftUnavailable = !Number.isFinite(slotRank(left.vocalSlotEvidence));
          const rightUnavailable = !Number.isFinite(slotRank(right.vocalSlotEvidence));
          if (leftUnavailable !== rightUnavailable) return leftUnavailable ? 1 : -1;
        }
      }
      return left.target.timelineStartMs - right.target.timelineStartMs || left.id.localeCompare(right.id);
    });
}
