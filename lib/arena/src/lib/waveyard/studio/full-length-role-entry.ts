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
  /** Roles selected from the exact same separated backing performance.
   * Automatic phase correction may translate them only as one group. */
  coherentDonorBacking?: readonly string[];
}): Record<string, FullLengthRoleEntry> {
  const result: Record<string,FullLengthRoleEntry> = {};
  const {baseEntryMs,durationMs,donorRatio,donorSourceOffsetMs} = input;
  function fitRole(role:string,sourceDuration:number,fixedShiftMs?:number): FullLengthRoleEntry {
    const lead = input.lead.find(p => p.role === role);
    const donor = input.donor.find(p => p.role === role);
    const none = (reason:string): FullLengthRoleEntry => ({timelineStartMs:baseEntryMs,shiftMs:0,
      beforeErrorMs:null,afterErrorMs:null,comparedOnsets:0,reason});
    if (!lead?.provenance || !donor?.provenance || donorSourceOffsetMs !== 0 || !Number.isFinite(sourceDuration)) {
      return none("No independent current same-role source evidence; preserve the original donor grouping.");
    }
    let anchor=lead,placedDonor=donor,ratio=donorRatio,firstPassMs=Math.round(sourceDuration*donorRatio);
    if(input.donorTempoMap){
      const map=parseLocalTempoMap(input.donorTempoMap,donorRatio);
      const end=map?.points.at(-1);
      // Do not extrapolate the vocal map to audio it did not measure.
      if(!map||!end||end.sourceMs!==sourceDuration||map.correctedFit.comparedBeats<24
        ||map.correctedFit.matchedBeats/map.correctedFit.comparedBeats<.85
        ||map.correctedFit.meanErrorMs>45||lead.status!=="measured"||donor.status!=="measured"){
        return none("No independently usable complete measured timing map for this role; retain donor grouping.");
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
        if(count>128)return none("Too many backing passes to verify a common role correction.");
        const loop=input.backingLoopMs;
        anchor={...lead,onsets:Array.from({length:count},(_,i)=>lead.onsets
          .filter(x=>x.timestampMs<loop).map(x=>({...x,timestampMs:x.timestampMs+i*loop}))).flat()
          .filter(x=>x.timestampMs<durationMs)};
      }
    }
    let correction=proposeGrooveEntryShift(anchor,placedDonor,{
      bedRatio:1,donorRatio:ratio,sourceOffsetMs:0,entryMs:baseEntryMs,endMs:input.donorTempoMap?Math.min(durationMs,baseEntryMs+firstPassMs):durationMs,
      fixedShiftMs,
    });
    // For complete long performances, do not let an early majority of
    // attacks conceal a late pocket change. Check the fixed group candidate
    // (and any mapped candidate) in each quarter of its first pass.
    const checkQuarters=input.donorTempoMap || (fixedShiftMs!==undefined && placedDonor.status==="measured" && firstPassMs/ (placedDonor.beatPeriodMs*ratio)>=40);
    if(checkQuarters&&correction.shiftMs&&placedDonor.status==="measured"){
      const perQuarter=Array.from({length:4},(_,q)=>{
        const sourceSpan=input.donorTempoMap?firstPassMs:sourceDuration;
        const onsets=placedDonor.onsets.filter(e=>e.timestampMs>=sourceSpan*q/4&&e.timestampMs<sourceSpan*(q+1)/4);
        return proposeGrooveEntryShift(anchor,{...placedDonor,onsets},{
          bedRatio:1,donorRatio:ratio,sourceOffsetMs:0,entryMs:baseEntryMs,endMs:Math.min(durationMs,baseEntryMs+firstPassMs),fixedShiftMs,
        });
      });
      if(perQuarter.some(q=>!q.shiftMs||Math.abs(q.shiftMs-correction.shiftMs)>5)){
        correction={...correction,shiftMs:0,afterErrorMs:correction.beforeErrorMs,
          reason:"Role correction is not independently consistent across all four quarters; preserve the original donor grouping."};
      }
    }
    const candidate=baseEntryMs+correction.shiftMs;
    if (candidate<0 || candidate+firstPassMs>durationMs
      || candidate>=durationMs) {
      return none("Moving this entry would crop its first complete source pass.");
    }
    return {...correction,timelineStartMs:candidate};
  }
  for (const [role,sourceDuration] of Object.entries(input.selectedRoles)) result[role]=fitRole(role,sourceDuration);
  const group=[...new Set(input.coherentDonorBacking ?? [])].filter(role=>Object.hasOwn(result,role));
  if (group.length>1) {
    const proposals=group.map(role=>result[role]!.shiftMs).sort((a,b)=>a-b);
    // Any unmeasured member is still part of the same real performance.
    // Do not move the measured subset and leave its partners behind.
    const joint=proposals.every(x=>x!==0)&&proposals.at(-1)!-proposals[0]!<=12
      ? Math.round(proposals.reduce((sum,x)=>sum+x,0)/proposals.length) : 0;
    const sameExtent=group.every(role=>input.selectedRoles[role]===input.selectedRoles[group[0]!]);
    const fitted=joint&&sameExtent?group.map(role=>fitRole(role,input.selectedRoles[role]!,joint)):[];
    if (fitted.length===group.length&&fitted.every(p=>p.shiftMs===joint)) {
      group.forEach((role,i)=>{result[role]={...fitted[i]!,reason:"All selected same-source backing roles independently support the same translation; their internal timing remains intact."};});
    } else for (const role of group) {
      const previous=result[role]!;
      result[role]={...previous,timelineStartMs:baseEntryMs,shiftMs:0,afterErrorMs:previous.beforeErrorMs,
        reason:"No common independently supported translation for the complete same-source backing group; preserve its original internal groove."};
    }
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
