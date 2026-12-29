import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {grooveOpeningCommonCycle} from "./native-vocal-groove-opening-geometry";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
export type BreakdownSupport={active:number;full:number;rhythm:number;sparse:number};
export type NativeVocalBreakdownOpeningProof={
 version:"native-vocal-breakdown-opening-v1";sourceId:string;stemChecksumSha256:string;leadSourceId:string;
 backingStemChecksums:string[];priorEntryFrame:number;entryFrame:number;activityOnsetFrame:number;openingFrame:number;
 baseline:BreakdownSupport[];candidate:BreakdownSupport[];
};
const validFrame=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function breakdownSupportImproves(a:readonly BreakdownSupport[],b:readonly BreakdownSupport[]){
 if(a.length!==4||b.length!==4)return false;
 const valid=(r:BreakdownSupport)=>[r.active,r.full,r.rhythm,r.sparse].every(validFrame)&&r.active>=16&&r.full<=r.rhythm&&r.rhythm<=r.active&&r.sparse<=r.active-r.rhythm;
 return a.every((x,i)=>{
  const y=b[i]!;return valid(x)&&valid(y)&&x.active===y.active&&y.full-x.full>=Math.max(2,Math.ceil(x.active*.05))&&
    y.rhythm-x.rhythm>=Math.max(2,Math.ceil(x.active*.05))&&y.sparse<=x.sparse;
 });
}
/** This proof is only energy/structure evidence, not beat/bar or harmony.
 * A user may audition the shifted complete vocal with its intact source bed. */
export function verifyNativeVocalBreakdownOpening(plan:NativeRoleClockPlan,p=plan.nativeVocalBreakdownOpening){
 const v=plan.roles.find(r=>r.role==="vocals"),clock=plan.clockRefinement;
 if(!p||p.version!=="native-vocal-breakdown-opening-v1"||!v||!clock||plan.nativeDeepBacking||plan.nativeVocalGrooveOpening||
   plan.nativeManualVocalCue||!validateNativeVocalPlayOnce(plan)||v.pitchSemitones!==0||p.sourceId!==v.sourceId||
   p.stemChecksumSha256!==v.stemChecksumSha256||p.leadSourceId!==plan.leadSourceId||!Array.isArray(p.backingStemChecksums)||
   JSON.stringify(p.backingStemChecksums)!==JSON.stringify(["drums","bass","other"].map(r=>plan.roles.find(s=>s.role===r)?.stemChecksumSha256))||
   ![p.priorEntryFrame,p.entryFrame,p.activityOnsetFrame,p.openingFrame].every(validFrame)||p.entryFrame!==v.entryFrame||
   p.activityOnsetFrame>=v.preparedOutputFrames||p.openingFrame>44100*40||p.entryFrame-p.priorEntryFrame<44100*2||
   p.entryFrame-p.priorEntryFrame>44100*24||v.entryFrame+v.preparedOutputFrames+44100*8>plan.durationFrames||
   !Number.isFinite(clock.lead.periodMs)||clock.lead.periodMs<250||clock.lead.periodMs>1500||
   Math.abs(p.entryFrame+p.activityOnsetFrame-p.openingFrame)>Math.min(120,clock.lead.periodMs*.25)*44.1||
   !Array.isArray(p.baseline)||!Array.isArray(p.candidate)||!breakdownSupportImproves(p.baseline,p.candidate))return false;
 const cycle=grooveOpeningCommonCycle(clock,v.durationRatio);if(!cycle)return false;
 const periods=(p.entryFrame-p.priorEntryFrame)/(cycle.leadPeriodMs*44.1*cycle.leadPeriods);
 const maxQuarterWindows=Math.ceil(v.preparedOutputFrames/11025/4)+1;
 return Math.abs(periods-Math.round(periods))<.001&&p.baseline.every(r=>r.active<=maxQuarterWindows);
}

export function breakdownOpeningCandidateFromProof(base:NativeRoleClockPlan,p:NativeVocalBreakdownOpeningProof){
 const v=base.roles.find(r=>r.role==="vocals");
 if(!v||v.entryFrame!==p.priorEntryFrame||base.nativeVocalBreakdownOpening)return null;
 const next={...base,nativeVocalBreakdownOpening:p,roles:base.roles.map(r=>r===v?{...r,entryFrame:p.entryFrame,passes:[{...r.passes[0]!,timelineStartFrame:p.entryFrame}]}:r)};
 return verifyNativeVocalBreakdownOpening(next)?next:null;
}
