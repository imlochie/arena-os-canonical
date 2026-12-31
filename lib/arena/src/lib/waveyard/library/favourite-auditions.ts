import { normalizeLabels } from "./collections";
import { describeDiscoveryTempo, rankCamelotDiscovery, type DiscoveryEvidence, type DiscoveryKeyProjection, type DiscoveryTrack } from "./camelot-wheel";

export type FavouriteAuditionTrack = DiscoveryTrack & { rating: number; labels: string[] };
export type FavouriteAudition<T extends FavouriteAuditionTrack> = {
  track: T;
  commonLabels: string[];
  tempoLabel: string;
  keyLabel: string;
  outsideKeyNeighborhood: boolean;
};

/** Explicit user curation, not a musical compatibility score. Preserve the
 * existing contextual fit order; use curated label/rating only to resolve its
 * ties. Incompatible originals remain visible as explicit manual exploration. */
export function rankFavouriteAuditions<T extends FavouriteAuditionTrack>(input: {
  lead: DiscoveryEvidence;
  currentLabels: unknown;
  excludedTrackIds: readonly string[];
  tracks: readonly T[];
  projectKey?: (key: string) => DiscoveryKeyProjection;
}): FavouriteAudition<T>[] {
  const excluded = new Set(input.excludedTrackIds), seen = new Set<string>();
  const current = new Set(normalizeLabels(input.currentLabels).map(label=>label.toLowerCase()));
  const rated = input.tracks.flatMap((track,index)=>{
    if (!track.id || excluded.has(track.id) || seen.has(track.id) || !Number.isInteger(track.rating) || track.rating<4 || track.rating>5) return [];
    seen.add(track.id);
    return [{track,index,commonLabels:normalizeLabels(track.labels).filter(label=>current.has(label.toLowerCase()))}];
  }).sort((a,b)=>Number(b.commonLabels.length>0)-Number(a.commonLabels.length>0)||b.track.rating-a.track.rating||a.index-b.index);
  const byId = new Map(rated.map(row=>[row.track.id,row]));
  const ranked=rankCamelotDiscovery({lead:input.lead,tracks:rated.map(row=>row.track),chosenCode:null,roleFocus:"any",projectKey:input.projectKey});
  const accepted=new Set(ranked.map(row=>row.id));
  return [
    ...ranked.map(row=>({track:byId.get(row.id)!.track,commonLabels:byId.get(row.id)!.commonLabels,tempoLabel:row.tempoLabel,keyLabel:row.keyLabel,outsideKeyNeighborhood:false})),
    ...rated.filter(row=>!accepted.has(row.track.id)).map(row=>({track:row.track,commonLabels:row.commonLabels,
      tempoLabel:describeDiscoveryTempo(input.lead,row.track).label,keyLabel:"Outside current key neighborhood · explore manually",outsideKeyNeighborhood:true})),
  ];
}
