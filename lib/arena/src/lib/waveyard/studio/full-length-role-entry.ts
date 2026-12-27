import { proposeGrooveEntryShift, type StemGrooveEvidence } from "../types/stem-groove";
import { parseLocalTempoMap, type LocalTempoMap } from "./local-tempo-map";

export type FullLengthRoleEntry = {
  timelineStartMs: number;
  shiftMs: number;
  beforeErrorMs: number | null;
  afterErrorMs: number | null;
  comparedOnsets: number;
  reason: string;
};

/** Fit each selected role against the ORIGINAL lead role's measured timing.
 * This is a small phase correction, not a phrase rearranger: it never skips a
 * source opening, crops a complete pass, retimes vocals or splits donor groove.
 */
export function fitFullLengthRoleEntries(input: {
  baseEntryMs: number; durationMs: number; donorRatio: number; donorSourceOffsetMs: number;
  lead: readonly StemGrooveEvidence[]; donor: readonly StemGrooveEvidence[];
  selectedRoles: Readonly<Record<string, number>>;
  /** The actual first-pass vocal map a selected role will use, not a second warp. */
  donorTempoMap?: LocalTempoMap;
  /** Lead's exact scheduled source restart, when the full map verifies its clock. */
  backingLoopMs?: number;
}): Record<string, FullLengthRoleEntry> {
  const result: Record<string,FullLengthRoleEntry> = {};
  const {baseEntryMs,durationMs,donorRatio,donorSourceOffsetMs} = input;
  for (const [role,sourceDuration] of Object.entries(input.selectedRoles)) {
    const lead = input.lead.find(p => p.role === role);
    const donor = input.donor.find(p => p.role === role);
    const none = (reason:string): FullLengthRoleEntry => ({timelineStartMs:baseEntryMs,shiftMs:0,
      beforeErrorMs:null,afterErrorMs:null,comparedOnsets:0,reason});
    if (!lead?.provenance || !donor?.provenance || donorSourceOffsetMs !== 0 || !Number.isFinite(sourceDuration)) {
      result[role] = none("No independent current same-role source evidence; preserve the original donor grouping.");
      continue;
    }
    let anchor=lead,placedDonor=donor,ratio=donorRatio,firstPassMs=Math.round(sourceDuration*donorRatio);
    if(input.donorTempoMap){
      const map=parseLocalTempoMap(input.donorTempoMap,donorRatio);
      const end=map?.points.at(-1);
      // Do not extrapolate the vocal map to audio it did not measure.
      if(!map||!end||end.sourceMs!==sourceDuration||map.correctedFit.comparedBeats<24
        ||map.correctedFit.matchedBeats/map.correctedFit.comparedBeats<.85
        ||map.correctedFit.meanErrorMs>45||lead.status!=="measured"||donor.status!=="measured"){
        result[role]=none("No independently usable complete measured timing map for this role; retain donor grouping.");
        continue;
      }
      const mappedTime=(x:number)=>{
        let lo=0,hi=map.points.length-1;
        while(lo+1<hi){const m=(lo+hi)>>>1;if(map.points[m]!.sourceMs<=x)lo=m;else hi=m;}
        const a=map.points[lo]!,b=map.points[hi]!;
        return a.outputMs+(x-a.sourceMs)*(b.outputMs-a.outputMs)/(b.sourceMs-a.sourceMs);
      };
      placedDonor={...donor,beatPeriodMs:donor.beatPeriodMs*end.outputMs/end.sourceMs,
        onsets:donor.onsets.filter(x=>x.timestampMs>=0&&x.timestampMs<end.sourceMs)
          .map(x=>({...x,timestampMs:mappedTime(x.timestampMs)}))};
      ratio=1;
      firstPassMs=Math.round(end.outputMs);
      if(input.backingLoopMs&&Number.isFinite(input.backingLoopMs)&&input.backingLoopMs>0){
        const count=Math.ceil(durationMs/input.backingLoopMs);
        if(count>128){result[role]=none("Too many backing passes to verify a common role correction.");continue;}
        const loop=input.backingLoopMs;
        anchor={...lead,onsets:Array.from({length:count},(_,i)=>lead.onsets
          .filter(x=>x.timestampMs<loop).map(x=>({...x,timestampMs:x.timestampMs+i*loop}))).flat()
          .filter(x=>x.timestampMs<durationMs)};
      }
    }
    let correction=proposeGrooveEntryShift(anchor,placedDonor,{
      bedRatio:1,donorRatio:ratio,sourceOffsetMs:0,entryMs:baseEntryMs,endMs:input.donorTempoMap?Math.min(durationMs,baseEntryMs+firstPassMs):durationMs,
    });
    if(input.donorTempoMap&&correction.shiftMs&&placedDonor.status==="measured"){
      const perQuarter=Array.from({length:4},(_,q)=>{
        const onsets=placedDonor.onsets.filter(e=>e.timestampMs>=firstPassMs*q/4&&e.timestampMs<firstPassMs*(q+1)/4);
        return proposeGrooveEntryShift(anchor,{...placedDonor,onsets},{
          bedRatio:1,donorRatio:1,sourceOffsetMs:0,entryMs:baseEntryMs,endMs:Math.min(durationMs,baseEntryMs+firstPassMs),
        });
      });
      if(perQuarter.some(q=>!q.shiftMs||Math.abs(q.shiftMs-correction.shiftMs)>5)){
        correction={...correction,shiftMs:0,afterErrorMs:correction.beforeErrorMs,
          reason:"Mapped role correction is not independently consistent across all four quarters; preserve the original donor grouping."};
      }
    }
    const candidate=baseEntryMs+correction.shiftMs;
    if (candidate<0 || candidate+firstPassMs>durationMs
      || candidate>=durationMs) {
      result[role]=none("Moving this entry would crop its first complete source pass.");
      continue;
    }
    result[role]={...correction,timelineStartMs:candidate};
  }
  // A single donor rhythm section is a performance. If independent kick/bass
  // evidence disagrees materially, keep their existing relative timing rather
  // than moving one component of that groove. Melody has its own decision.
  const drums=result.drums, bass=result.bass;
  if (drums && bass && Math.abs(drums.shiftMs-bass.shiftMs)>12) {
    for (const role of ["drums","bass"]) {
      const previous=result[role]!;
      result[role]={...previous,timelineStartMs:baseEntryMs,shiftMs:0,afterErrorMs:previous.beforeErrorMs,
        reason:"Independent drum and bass phase proposals disagree; preserve their internal source groove."};
    }
  }
  return result;
}
