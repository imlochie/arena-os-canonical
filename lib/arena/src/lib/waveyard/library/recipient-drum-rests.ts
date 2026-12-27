import type { SourceSection } from "../types/source-sections";

export type RecipientDrumRest = { startMs: number; endMs: number };

/** A's muted drum channel stays in the graph on both decks. Only the
 * A-led blend follows its rests. When B leads, its selected drum audio
 * already contains B's breaks. A null plan alone would still let A's
 * analyser duck B, so switch off that fallback as well. */
export function recipientDrumRestOptions(
  role: string, donorLeads: boolean, rests: readonly RecipientDrumRest[] | null,
) {
  const follow = !donorLeads && (role === "drums" || role === "percussion");
  return { preserveRecipientDrumRests: follow, recipientDrumRests: follow ? rests : null };
}

const QUIET_DRUM_DB = -48;
const MIN_REST_MS = 900;

/** Measured RMS by source beat; a missing cell is not evidence of silence. */
export function measuredDrumBeatLevels(
  grid: readonly number[] | null | undefined,
  sections: readonly SourceSection[] | null | undefined,
  stemAssetId: string,
): Map<number, number> {
  return measuredRhythmBeatLevels(grid, sections, stemAssetId, "drums");
}

export function measuredRhythmBeatLevels(
  grid: readonly number[] | null | undefined,
  sections: readonly SourceSection[] | null | undefined,
  stemAssetId: string,
  role: "drums" | "bass",
): Map<number, number> {
  const points = new Map<number, number>();
  if (!grid || !sections || !stemAssetId) return points;
  for (const section of sections) {
    const f = section.passageFingerprint;
    if (!section.sourceChecksumSha256 || !f || f.sourceChecksumSha256 !== section.sourceChecksumSha256
      || f.startBeatIndex !== section.startBeatIndex || f.endBeatIndex !== section.endBeatIndex
      || f.stemActivity.status !== "measured") continue;
    const stem = f.stemActivity.value.find(s => s.stemAssetId === stemAssetId
      && (s.stemType === role || (role === "drums" && s.stemType === "percussion")));
    const levels = role === "drums" ? stem?.drumBeatRmsDb : stem?.bassBeatRmsDb;
    if (!levels || levels.length !== section.endBeatIndex - section.startBeatIndex) continue;
    for (const [i, level] of levels.entries()) {
      const k = section.startBeatIndex + i;
      const start = grid[k], end = grid[k + 1];
      if (level == null || !Number.isFinite(level) || level < -120 || level > 6
        || start == null || end == null || !Number.isFinite(start) || !Number.isFinite(end)
        || start < 0 || end <= start) continue;
      // If two overlapping analyses disagree, preserve the stronger activity.
      points.set(k, Math.max(level, points.get(k) ?? -120));
    }
  }
  return points;
}

/** Null means no usable evidence. An empty plan means an inspected lane with
 * no verified rests. Missing measurements never become silence.
 */
export function planRecipientDrumRests(
  grid: readonly number[] | null | undefined,
  sections: readonly SourceSection[] | null | undefined,
  stemAssetId: string,
): RecipientDrumRest[] | null {
  if (!grid) return null;
  const points = measuredDrumBeatLevels(grid, sections, stemAssetId);
  if (points.size < 8) return null;
  const rests: RecipientDrumRest[] = [];
  let run: { first: number; last: number } | null = null;
  const flush = () => {
    if (run && run.last > run.first && grid[run.last + 1]! - grid[run.first]! >= MIN_REST_MS) {
      rests.push({ startMs: grid[run.first]!, endMs: grid[run.last + 1]! });
    }
    run = null;
  };
  for (const [i, level] of [...points].sort(([a], [b]) => a - b)) {
    if (level > QUIET_DRUM_DB) { flush(); continue; }
    if (run && i !== run.last + 1) flush();
    if (run) run.last = i;
    else run = { first: i, last: i };
  }
  flush();
  return rests;
}

export function isInRecipientDrumRest(rests: readonly RecipientDrumRest[], positionMs: number): boolean {
  let lo = 0, hi = rests.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rests[mid]!.endMs <= positionMs) lo = mid + 1;
    else hi = mid;
  }
  const candidate = rests[lo];
  return candidate !== undefined && positionMs >= candidate.startMs && positionMs < candidate.endMs;
}
