import type { RemixClipInput } from "../remix";
import {
  createPersistedClipTempoMap,
  localTempoSourceAtOutputMs,
  type LocalTempoMap,
  type PersistedClipTempoMap,
} from "./local-tempo-map";

export type DetectedVocalPhrase = {
  id: string;
  startMs: number;
  endMs: number;
  confidence: number;
};

export type MappedVocalPhrase = DetectedVocalPhrase & {
  timelineStartMs: number;
  timelineEndMs: number;
  sourceStartMs: number;
  sourceEndMs: number;
};

export type PhraseClipSlice = {
  clip: RemixClipInput;
  timingMap?: PersistedClipTempoMap;
  phrase: boolean;
};

function mapSourceAtOutputMs(
  clip: RemixClipInput,
  outputMs: number,
  sourceRate: number,
): number {
  return clip.localTempoMap
    ? localTempoSourceAtOutputMs(clip.localTempoMap, outputMs)
    : outputMs * sourceRate;
}

function mapOutputAtSourceMs(
  clip: RemixClipInput,
  sourceMs: number,
  sourceRate: number,
): number {
  const map = clip.localTempoMap;
  if (!map) return sourceMs / sourceRate;
  const points = map.points;
  if (sourceMs <= points[0]!.sourceMs) return points[0]!.outputMs;
  if (sourceMs >= points.at(-1)!.sourceMs) return points.at(-1)!.outputMs;
  let low = 0;
  let high = points.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >>> 1;
    if (points[middle]!.sourceMs <= sourceMs) low = middle;
    else high = middle;
  }
  const left = points[low]!;
  const right = points[high]!;
  const fraction = (sourceMs - left.sourceMs) / (right.sourceMs - left.sourceMs);
  return left.outputMs + fraction * (right.outputMs - left.outputMs);
}

/**
 * Converts detector-derived source phrases to the exact saved clip clock.
 * Phrase coordinates stay attached to the selected stem; a local WSOLA map
 * takes precedence over a constant-rate fallback.
 */
export function vocalPhrasesOnClip(
  clip: RemixClipInput,
  phrases: readonly DetectedVocalPhrase[],
  sourceRate = clip.sourceRate ?? 1,
): MappedVocalPhrase[] {
  if (!Number.isFinite(sourceRate) || sourceRate <= 0) return [];
  const sourceLimit = clip.localTempoMap?.points.at(-1)?.sourceMs
    ?? clip.durationMs * sourceRate;
  const valid = phrases.filter((phrase) =>
    Number.isFinite(phrase.startMs) && Number.isFinite(phrase.endMs)
    && phrase.endMs > phrase.startMs
    && Number.isFinite(phrase.confidence) && phrase.confidence >= 0 && phrase.confidence <= 1,
  );
  return valid.flatMap((phrase) => {
    const sourceStartRelative = Math.max(0, phrase.startMs - clip.sourceOffsetMs);
    const sourceEndRelative = Math.min(sourceLimit, phrase.endMs - clip.sourceOffsetMs);
    if (sourceEndRelative <= sourceStartRelative) return [];
    const outputStart = mapOutputAtSourceMs(clip, sourceStartRelative, sourceRate);
    const outputEnd = mapOutputAtSourceMs(clip, sourceEndRelative, sourceRate);
    if (outputEnd <= outputStart || outputStart >= clip.durationMs || outputEnd <= 0) return [];
    const start = Math.max(0, Math.min(clip.durationMs, outputStart));
    const end = Math.max(start, Math.min(clip.durationMs, outputEnd));
    if (end <= start) return [];
    return [{
      ...phrase,
      sourceStartMs: clip.sourceOffsetMs + sourceStartRelative,
      sourceEndMs: clip.sourceOffsetMs + sourceEndRelative,
      timelineStartMs: clip.timelineStartMs + start,
      timelineEndMs: clip.timelineStartMs + end,
    }];
  }).sort((a, b) => a.timelineStartMs - b.timelineStartMs);
}

function slicedTempoMap(
  map: PersistedClipTempoMap,
  input: {
    clipId: string;
    remixTrackId: string;
    stemAssetId: string;
    sourceOffsetMs: number;
    timelineStartMs: number;
    durationMs: number;
    outputStartMs: number;
    outputEndMs: number;
    sourceStartRelativeMs: number;
    sourceEndRelativeMs: number;
  },
): PersistedClipTempoMap | null {
  const sourceOffsetDelta = input.sourceOffsetMs - map.sourceOffsetMs;
  const points = [
    { sourceMs: 0, outputMs: 0 },
    ...map.points.flatMap((point) =>
      point.outputMs > input.outputStartMs && point.outputMs < input.outputEndMs
        ? [{
            sourceMs: point.sourceMs - sourceOffsetDelta,
            outputMs: point.outputMs - input.outputStartMs,
          }]
        : [],
    ),
    {
      sourceMs: input.sourceEndRelativeMs - sourceOffsetDelta,
      outputMs: input.durationMs,
    },
  ];
  if (points.length === 2) points.splice(1, 0, {
    sourceMs: points[1]!.sourceMs / 2,
    outputMs: points[1]!.outputMs / 2,
  });
  const sliced: LocalTempoMap = {
    points,
    baselineFit: map.baselineFit,
    correctedFit: map.correctedFit,
    maximumRateDeviationPercent: map.maximumRateDeviationPercent,
    entryShiftMs: 0,
  };
  return createPersistedClipTempoMap({
    clipId: input.clipId,
    remixTrackId: input.remixTrackId,
    stemAssetId: input.stemAssetId,
    sourceAssetId: map.sourceAssetId,
    sourceChecksumSha256: map.sourceChecksumSha256,
    stemChecksumSha256: map.stemChecksumSha256,
    sourceOffsetMs: input.sourceOffsetMs,
    timelineStartMs: input.timelineStartMs,
    durationMs: input.durationMs,
    sessionTempoBpm: map.sessionTempoBpm,
    baseStretchRatio: map.baseStretchRatio,
    map: sliced,
  });
}

/**
 * Partitions one vocal clip at the measured phrase boundaries. Every source
 * millisecond remains represented once. Only the selected phrase's timeline
 * position changes; neighboring phrases and all other tracks stay in place.
 */
export function moveVocalPhrase(
  clip: RemixClipInput & { id: string },
  trackId: string,
  phrase: MappedVocalPhrase,
  deltaMs: number,
  newClipId: () => string,
): PhraseClipSlice[] | null {
  if (!Number.isFinite(deltaMs) || Math.abs(deltaMs) > 60_000
    || phrase.timelineStartMs < clip.timelineStartMs
    || phrase.timelineEndMs > clip.timelineStartMs + clip.durationMs
    || phrase.timelineEndMs <= phrase.timelineStartMs) return null;
  const startMs = Math.max(0, Math.min(clip.durationMs, Math.round(phrase.timelineStartMs - clip.timelineStartMs)));
  const endMs = Math.max(startMs, Math.min(clip.durationMs, Math.round(phrase.timelineEndMs - clip.timelineStartMs)));
  if (endMs <= startMs) return null;
  const sourceRate = clip.sourceRate ?? 1;
  const phraseSourceStart = phrase.sourceStartMs - clip.sourceOffsetMs;
  const phraseSourceEnd = phrase.sourceEndMs - clip.sourceOffsetMs;
  const regions = [
    ...(startMs > 0 ? [{
      start: 0,
      end: startMs,
      phrase: false,
      sourceStart: 0,
      sourceEnd: phraseSourceStart,
    }] : []),
    {
      start: startMs,
      end: endMs,
      phrase: true,
      sourceStart: phraseSourceStart,
      sourceEnd: phraseSourceEnd,
    },
    ...(endMs < clip.durationMs ? [{
      start: endMs,
      end: clip.durationMs,
      phrase: false,
      sourceStart: phraseSourceEnd,
      sourceEnd: mapSourceAtOutputMs(clip, clip.durationMs, sourceRate),
    }] : []),
  ];
  const slices: PhraseClipSlice[] = [];
  for (const region of regions) {
    const outputStartMs = region.start;
    const outputEndMs = region.end;
    const timelineStartMs = clip.timelineStartMs + outputStartMs + (region.phrase ? Math.round(deltaMs) : 0);
    const durationMs = outputEndMs - outputStartMs;
    const sourceStartRelative = region.sourceStart;
    const sourceOffsetMs = clip.sourceOffsetMs + Math.round(sourceStartRelative);
    const id = newClipId();
    const child: RemixClipInput = {
      ...clip,
      id,
      timelineStartMs,
      durationMs,
      sourceOffsetMs,
      fadeInMs: outputStartMs === 0 ? Math.min(clip.fadeInMs, durationMs) : 0,
      fadeOutMs: outputEndMs === clip.durationMs ? Math.min(clip.fadeOutMs, durationMs) : 0,
    };
    const timingMap = clip.localTempoMap
      ? slicedTempoMap(clip.localTempoMap, {
          clipId: id,
          remixTrackId: trackId,
          stemAssetId: clip.stemAssetId,
          sourceOffsetMs,
          timelineStartMs,
          durationMs,
          outputStartMs,
          outputEndMs,
          sourceStartRelativeMs: region.sourceStart,
          sourceEndRelativeMs: region.sourceEnd,
        })
      : undefined;
    if (clip.localTempoMap && !timingMap) return null;
    if (timingMap) child.localTempoMap = timingMap;
    slices.push({ clip: child, ...(timingMap ? { timingMap } : {}), phrase: region.phrase });
  }
  const timelineOrder = [...slices].sort((left, right) => left.clip.timelineStartMs - right.clip.timelineStartMs);
  for (let index = 0; index < timelineOrder.length - 1; index += 1) {
    const left = timelineOrder[index]!.clip;
    const right = timelineOrder[index + 1]!.clip;
    const overlap = left.timelineStartMs + left.durationMs - right.timelineStartMs;
    if (overlap <= 0) continue;
    if (overlap > left.durationMs || overlap > right.durationMs) return null;
    left.fadeOutMs = overlap;
    right.fadeInMs = overlap;
  }
  return slices;
}

/** Maps a source beat through the lead clip's resolved source clock. */
export function sourceBeatToTimelineMs(
  clip: RemixClipInput,
  sourceBeatMs: number,
  sourceRate = clip.sourceRate ?? 1,
): number | null {
  if (!Number.isFinite(sourceBeatMs) || sourceBeatMs < clip.sourceOffsetMs
    || !Number.isFinite(sourceRate) || sourceRate <= 0) return null;
  const outputMs = mapOutputAtSourceMs(clip, sourceBeatMs - clip.sourceOffsetMs, sourceRate);
  if (outputMs < 0 || outputMs > clip.durationMs) return null;
  return clip.timelineStartMs + outputMs;
}
