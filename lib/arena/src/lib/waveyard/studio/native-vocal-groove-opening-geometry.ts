import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
const SR=44100;
const absolute=(n:number)=>Math.round(n*SR/1000);
export type VocalGrooveOpeningProof={version:"vocal-groove-opening-v1";vocalSourceId:string;vocalStemChecksumSha256:string;leadSourceId:string;backingStemChecksums:string[];sourceVocalOnsetFrame:number;preparedVocalOnsetFrame:number;backingOpeningFrame:number;previousEntryFrame:number;entryFrame:number;beatShift:number;periodMs:number;bassRiseDb:number;otherRiseDb:number;openingErrorMs:number};
/** Only move by a whole common cycle of the exact already accepted
 * source and backing clocks. At a half-time relation, one lead period
 * is two mapped donor periods; at a double relation, two lead periods
 * are needed. This is not authority to choose bar or phrase origin. */
export function grooveOpeningCommonCycle(refinement:NonNullable<NativeRoleClockPlan["clockRefinement"]>,ratio:number):{leadPeriods:1|2;leadPeriodMs:number}|null{
 const lead=refinement.lead.periodMs,donor=refinement.donor.periodMs;
 if(![lead,donor,ratio,refinement.durationRatio].every(Number.isFinite)||lead<250||lead>1250||donor<=0||ratio<=0||
  Math.abs(ratio/refinement.durationRatio-1)>.00001)return null;
 const mapped=donor*ratio/lead;
 if(Math.abs(mapped-1)<=.015||Math.abs(mapped*2-1)<=.015)return {leadPeriods:1,leadPeriodMs:lead};
 if(Math.abs(mapped/2-1)<=.015)return {leadPeriods:2,leadPeriodMs:lead};
 return null;
}
/** Bind the requested onset move to exact complete role geometry and source
 * IDs. The server re-measures the original candidate on every exact source
 * plan; the fingerprint prevents stale preview or save. */
export function validateVocalGrooveOpening(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeVocalGrooveOpening,v=plan.roles.find(r=>r.role==="vocals");
 const cycle=v&&plan.clockRefinement?grooveOpeningCommonCycle(plan.clockRefinement,v.durationRatio):null;
 if(!p||p.version!=="vocal-groove-opening-v1"||!v||!validateNativeVocalPlayOnce(plan)||!plan.clockRefinement||
  p.vocalSourceId!==v.sourceId||p.vocalStemChecksumSha256!==v.stemChecksumSha256||
  p.leadSourceId!==plan.leadSourceId||JSON.stringify(p.backingStemChecksums)!==JSON.stringify(["drums","bass","other"].map(role=>plan.roles.find(r=>r.role===role)?.stemChecksumSha256))||
  !cycle||p.periodMs!==cycle.leadPeriodMs||
  ![p.sourceVocalOnsetFrame,p.preparedVocalOnsetFrame,p.backingOpeningFrame,p.previousEntryFrame,p.entryFrame,p.beatShift].every(x=>Number.isSafeInteger(x)&&x>=0)||
  p.sourceVocalOnsetFrame>=v.preparedSourceFrames||p.preparedVocalOnsetFrame>=v.preparedOutputFrames||
  Math.abs(p.preparedVocalOnsetFrame-p.sourceVocalOnsetFrame*v.durationRatio)>absolute(100)||
  p.backingOpeningFrame>=plan.durationFrames||p.backingOpeningFrame>absolute(24900)||
  p.beatShift<1||p.beatShift>32||p.beatShift%cycle.leadPeriods!==0||p.entryFrame!==v.entryFrame||p.entryFrame!==p.previousEntryFrame+Math.round(p.beatShift*p.periodMs*44.1)||
  p.entryFrame-p.previousEntryFrame>16*SR||p.entryFrame+v.preparedOutputFrames>plan.durationFrames||
  Math.abs(Math.abs(p.entryFrame+p.preparedVocalOnsetFrame-p.backingOpeningFrame)/44.1-p.openingErrorMs)>.001||
  !Number.isFinite(p.openingErrorMs)||p.openingErrorMs>Math.min(95,p.periodMs*.18)||
  !Number.isFinite(p.bassRiseDb)||!Number.isFinite(p.otherRiseDb)||p.bassRiseDb<10||p.otherRiseDb<10)return false;
 return true;
}
