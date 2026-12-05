import type { MeetingPointTargetRegion } from "./musical-meeting-points";

/** Source-clock provenance needed to distinguish a clean split from a new passage. */
export type BackingSequence = {
  remixTrackId: string;
  stemAssetId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  tempoRatio: number;
  keySyncEnabled: boolean;
  gain: number;
  fadeInMs: number;
  fadeOutMs: number;
};

/**
 * Join only clean splits in the same lane/stem/source clock. Different song
 * passages, rate changes, clip fades or timing maps are NOT assumed continuous.
 * The first clip remains the recommendation's anchor; source clips are untouched.
 */
export function joinContinuousBackingTargets(targets: readonly MeetingPointTargetRegion[]): MeetingPointTargetRegion[] {
  const groups = new Map<string, MeetingPointTargetRegion[]>();
  const unbound: MeetingPointTargetRegion[] = [];
  for (const target of targets) {
    const sequence = target.backingSequence;
    if (!sequence) { unbound.push(target); continue; }
    const key = JSON.stringify([sequence.remixTrackId, sequence.stemAssetId, target.sourceAssetId, target.sourceChecksumSha256]);
    const group = groups.get(key) ?? [];
    group.push(target);
    groups.set(key, group);
  }
  const result = [...unbound];
  for (const group of groups.values()) {
    let current: MeetingPointTargetRegion | null = null;
    for (const target of [...group].sort((a, b) => a.timelineStartMs - b.timelineStartMs || a.targetClipId.localeCompare(b.targetClipId))) {
      const left = current?.backingSequence;
      const right = target.backingSequence!;
      if (current && left
        && current.timelineStartMs + current.durationMs === target.timelineStartMs
        && Math.abs(left.sourceEndMs - right.sourceStartMs) <= 1
        && left.tempoRatio === right.tempoRatio && left.keySyncEnabled === right.keySyncEnabled
        && left.gain === right.gain && left.fadeOutMs === 0 && right.fadeInMs === 0) {
        current.durationMs += target.durationMs;
        current.barCount = null; // The placement helper derives the selected phrase's bar count.
        current.sectionId = null; // A join is not a detected musical section.
        current.backingSequence = { ...left, sourceEndMs: right.sourceEndMs, fadeOutMs: right.fadeOutMs };
        current.backingClipIds!.push(...(target.backingClipIds ?? [target.targetClipId]));
      } else {
        current = { ...target, backingSequence: { ...right }, backingClipIds: [...(target.backingClipIds ?? [target.targetClipId])] };
        result.push(current);
      }
    }
  }
  return result.sort((a, b) => a.timelineStartMs - b.timelineStartMs || a.targetClipId.localeCompare(b.targetClipId));
}
