import { DEEP_FOUR_MODEL_ID, DEEP_MODEL_ID, DEEP_STEM_TYPES } from "../separation/modes";
import { DEFAULT_STEM_CHANNEL_TYPES, PASSTHROUGH_ENGINE } from "./model";

type BankRow = {
  separationJobId: string;
  stemType: string;
  engine: string;
  model: string;
  createdAt: Date;
};

/** A completed alternate native bank is distinct from the currently playing bank. */
export function hasCompleteNativeBank<T extends BankRow>(rows: readonly T[], model: typeof DEEP_MODEL_ID | typeof DEEP_FOUR_MODEL_ID): boolean {
  const bank = selectPlaybackStemBank(rows.filter(row => row.model === model));
  const required = model === DEEP_MODEL_ID ? DEEP_STEM_TYPES : DEFAULT_STEM_CHANNEL_TYPES;
  return required.every(role => bank.some(row => row.stemType === role && row.engine !== PASSTHROUGH_ENGINE));
}

/**
 * One full-song separation is one set of lanes. Different jobs each explain
 * the same source, and layered stems explain a parent lane, not new audio
 * independent of it. Never sum either kind of duplicate in the player.
 */
export function selectPlaybackStemBank<T extends BankRow>(rows: readonly T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (row.engine === PASSTHROUGH_ENGINE || row.stemType.includes("/")) continue;
    const group = groups.get(row.separationJobId) ?? [];
    group.push(row);
    groups.set(row.separationJobId, group);
  }

  const usable = [...groups.entries()].flatMap(([id, group]) => {
    const lanes = group.filter(row => row.stemType !== "mix-correction");
    if (lanes.length === 0) return [];
    const kinds = new Set(lanes.map(row => row.stemType));
    const standard = DEFAULT_STEM_CHANNEL_TYPES.every(role => kinds.has(role));
    const modelIds = new Set(lanes.map(row => row.model));
    if ((modelIds.has(DEEP_MODEL_ID) && !DEEP_STEM_TYPES.every(role => kinds.has(role)))
      || (modelIds.has(DEEP_FOUR_MODEL_ID) && !standard)) return [];
    const published = Math.max(...lanes.map(row => row.createdAt.getTime()));
    return [{ id, group, standard, published, laneCount: lanes.length }];
  });
  usable.sort((a, b) =>
    Number(b.standard) - Number(a.standard)
    || (a.standard ? 0 : b.laneCount - a.laneCount)
    || b.published - a.published
    || a.id.localeCompare(b.id));
  if (usable[0]) return usable[0].group;

  const sourceLane = rows.filter(row => row.engine === PASSTHROUGH_ENGINE)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return sourceLane ? [sourceLane] : [];
}
