import { decideDonorDrumBed, type DrumBedDecision } from "../types/drum-bed-decision";
import { measureStemGroove, type StemGrooveEvidence } from "../types/stem-groove";
import { planDonorLayerPasses, type MashupPlan } from "./mashup";
import { repeatMeasuredBackingGrid } from "./backing-loop-grid";

const unavailable=(reason:string):DrumBedDecision=>({decision:"unavailable",reason,measurements:null});
const validGrid=(grid:readonly number[]|null|undefined):grid is readonly number[]=>Boolean(grid&&grid.length>=9&&grid.every((t,i)=>Number.isFinite(t)&&t>=0&&(!i||t>grid[i-1]!)));
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)]??0;
const reliablePulse=(grid:readonly number[])=>{
  if(!validGrid(grid))return false;
  const steps=grid.slice(1).map((t,i)=>t-grid[i]!);
  const period=median([...steps]);
  return period>0&&steps.every(t=>t>=period*.55&&t<=period*1.75);
};

/** Compare the independently measured kits on the actual proposed Full Length
 * timeline, including a verified backing restart. Timing-map projection is
 * evidence, not the rendered sound. Never manufacture missing source beats or
 * suggest changing a selected role if the comparison is incomplete. */
export function assessFullLengthDrumPlacement(input:{
  plan:MashupPlan;
  lead:StemGrooveEvidence;
  donor:StemGrooveEvidence;
  leadGrid:readonly number[]|null|undefined;
  donorGrid:readonly number[]|null|undefined;
  leadDurationMs:number;
  donorDurationMs:number;
  leadBeatConfidence:number|null|undefined;
  donorBeatConfidence:number|null|undefined;
}):DrumBedDecision {
  const {plan,lead,donor,leadGrid,donorGrid,leadDurationMs,donorDurationMs}=input;
  if(plan.alignmentStrategy!=="full-length"||plan.bedStretchRatio||
    lead.status!=="measured"||donor.status!=="measured"||!lead.provenance||!donor.provenance||
    !validGrid(leadGrid)||!validGrid(donorGrid)||
    ![leadDurationMs,donorDurationMs,plan.durationMs].every(n=>Number.isFinite(n)&&n>0))
    return unavailable("No current independently measured drum clocks support the planned Full Length comparison.");
  const loop=plan.backingLoopMs??leadDurationMs;
  if(!(loop>0)||Math.abs(loop-leadDurationMs)>1||(!plan.backingLoopMs&&plan.durationMs>leadDurationMs+1))
    return unavailable("The selected backing restart is not on the verified lead source clock.");
  const n=Math.ceil(plan.durationMs/loop);
  if(n>128)return unavailable("Too many backing restarts to verify a single drum arrangement.");
  // Use the same measured source-restart reference the vocal planner uses.
  // A near-coincident boundary beat may be a single ordinal reference only
  // when both adjacent intervals support it; actual drum attacks stay intact.
  const leadTimes=n>1?repeatMeasuredBackingGrid(leadGrid,loop,plan.durationMs)
    :leadGrid.filter(t=>t<=plan.durationMs);
  const leadEvents=Array.from({length:n},(_,i)=>lead.onsets.filter(e=>e.timestampMs<loop)
    .map(e=>({...e,timestampMs:e.timestampMs+i*loop}))).flat().filter(e=>e.timestampMs<plan.durationMs);
  if(!leadTimes||!reliablePulse(leadTimes))return unavailable("The actual backing restart has an unverified beat gap; no whole-track drum recommendation is justified.");
  const passes=planDonorLayerPasses(plan,donorDurationMs,"drums");
  if(!passes.length)return unavailable("No fitted donor drum pass exists.");
  if(passes.length>128)return unavailable("Too many donor restarts to verify a single arrangement.");
  const donorTimes:number[]=[],donorEvents:typeof donor.onsets=[];
  for(const pass of passes){
    const map=pass.map.points,last=map.at(-1)!;
    const sourceFrom=pass.sourceOffsetMs,sourceTo=sourceFrom+last.sourceMs;
    if(!last||sourceFrom<0||sourceTo>donorDurationMs+1)return unavailable("A fitted drum pass exceeds its measured source.");
    const project=(at:number)=>{
      const x=at-sourceFrom;let lo=0,hi=map.length-1;
      while(lo+1<hi){const m=(lo+hi)>>>1;if(map[m]!.sourceMs<=x)lo=m;else hi=m;}
      const a=map[lo]!,b=map[hi]!;
      return pass.timelineStartMs+a.outputMs+(x-a.sourceMs)*(b.outputMs-a.outputMs)/(b.sourceMs-a.sourceMs);
    };
    donorTimes.push(...donorGrid.filter(t=>t>=sourceFrom&&t<sourceTo).map(project)
      .filter(t=>t<pass.timelineStartMs+pass.durationMs));
    donorEvents.push(...donor.onsets.filter(e=>e.timestampMs>=sourceFrom&&e.timestampMs<sourceTo)
      .map(e=>({...e,timestampMs:project(e.timestampMs)})).filter(e=>e.timestampMs<pass.timelineStartMs+pass.durationMs));
  }
  if(!reliablePulse(donorTimes))return unavailable("A donor repeat or fitted timing map has an unverified pulse gap; no whole-track recommendation is justified.");
  const targetLead=measureStemGroove("drums",leadEvents,leadTimes,input.leadBeatConfidence);
  const targetDonor=measureStemGroove("drums",donorEvents,donorTimes,input.donorBeatConfidence);
  if(targetLead.status!=="measured"||targetDonor.status!=="measured")
    return unavailable("Too little confidence-qualified drum evidence remains on the fitted timeline.");
  const start=Math.max(leadTimes[0]!,donorTimes[0]!);
  const end=Math.min(leadTimes.at(-1)!,donorTimes.at(-1)!);
  const eligible=donorEvents.filter(e=>e.timestampMs>=start&&e.timestampMs<end).length;
  if(end<=start||eligible<24||eligible/donorEvents.length<.85)
    return unavailable("Less than 85% of fitted donor drum attacks overlap verified lead beats.");
  // Four fixed time partitions avoid a convincing intro hiding contradictory
  // phrasing later. Both projected event streams are already on the same clock.
  const placements=Array.from({length:4},(_,i)=>{
    const from=start+(end-start)*i/4,to=start+(end-start)*(i+1)/4;
    return {anchorSectionId:"fitted-"+i,donorSectionId:"fitted-"+i,anchorSourceStartMs:from,donorSourceStartMs:from,durationMs:to-from};
  });
  const decision=decideDonorDrumBed({anchorGroove:targetLead,donorGroove:targetDonor,anchorGrid:leadTimes,tempoRatio:1,placements});
  return {...decision,reason:"On the actual fitted Full Length drum timeline: "+decision.reason};
}
