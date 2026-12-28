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

/** Session-only selection of a previously witnessed bank. Do not elect a
 * different current bank, mix jobs, or infer a historical correction lane.
 * The caller still verifies private storage and exact PCM geometry. */
export function selectPinnedPlaybackStemBank<T extends BankRow & {id:string}>(
  rows: readonly T[],
  pin: {stemAssetIds:readonly string[]; mixCorrectionAssetId?:string|null},
) {
  const ids=new Set(pin.stemAssetIds);
  const visible=(row:T)=>row.engine!==PASSTHROUGH_ENGINE&&row.stemType!=="mix-correction"&&!row.stemType.includes("/");
  if (!ids.size || ids.size!==pin.stemAssetIds.length) return null;
  const exact=rows.filter(row=>ids.has(row.id)&&visible(row));
  if(exact.length!==ids.size||new Set(exact.map(row=>row.separationJobId)).size!==1
      ||new Set(exact.map(row=>row.stemType)).size!==exact.length) return null;
  const job=exact[0]!.separationJobId;
  const group=rows.filter(row=>row.separationJobId===job&&row.engine!==PASSTHROUGH_ENGINE&&!row.stemType.includes("/"));
  const allVisible=group.filter(visible);
  if(allVisible.length!==ids.size||allVisible.some(row=>!ids.has(row.id)))return null;
  const current=selectPlaybackStemBank(rows);
  const currentVisible=current.filter(visible);
  const historical=currentVisible.length!==ids.size||currentVisible.some(row=>!ids.has(row.id));
  const corrections=group.filter(row=>row.stemType==="mix-correction");
  let correction:T|undefined;
  if(pin.mixCorrectionAssetId===undefined){
    // Older witnesses did not pin a hidden residual. An unchanged active
    // bank keeps its existing behavior; a historical bank with an unknown
    // correction is not safe to reconstruct by guessing.
    if(historical&&corrections.length)return null;
    correction=current.find(row=>row.stemType==="mix-correction"&&row.separationJobId===job);
  }else if(pin.mixCorrectionAssetId!==null){
    correction=corrections.find(row=>row.id===pin.mixCorrectionAssetId);
    if(!correction)return null;
  }
  return {bank:[...allVisible,...(correction?[correction]:[])],historical};
}
