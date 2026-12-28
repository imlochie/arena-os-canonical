import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
const SR=44100;
const absolute=(n:number)=>Math.round(n*SR/1000);
export type VocalGrooveOpeningProof={version:"vocal-groove-opening-v1";vocalSourceId:string;vocalStemChecksumSha256:string;leadSourceId:string;backingStemChecksums:string[];sourceVocalOnsetFrame:number;preparedVocalOnsetFrame:number;backingOpeningFrame:number;previousEntryFrame:number;entryFrame:number;beatShift:number;periodMs:number;bassRiseDb:number;otherRiseDb:number;openingErrorMs:number};
/** Bind the requested onset move to exact complete role geometry and source
 * IDs. The server re-measures the original candidate on every exact source
 * plan; the fingerprint prevents stale preview or save. */
export function validateVocalGrooveOpening(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeVocalGrooveOpening,v=plan.roles.find(r=>r.role==="vocals");
 if(!p||p.version!=="vocal-groove-opening-v1"||!v||!validateNativeVocalPlayOnce(plan)||!plan.clockRefinement||
  p.vocalSourceId!==v.sourceId||p.vocalStemChecksumSha256!==v.stemChecksumSha256||
  p.leadSourceId!==plan.leadSourceId||JSON.stringify(p.backingStemChecksums)!==JSON.stringify(["drums","bass","other"].map(role=>plan.roles.find(r=>r.role===role)?.stemChecksumSha256))||
  p.periodMs!==plan.clockRefinement.lead.periodMs||p.periodMs<250||p.periodMs>1250||
  ![p.sourceVocalOnsetFrame,p.preparedVocalOnsetFrame,p.backingOpeningFrame,p.previousEntryFrame,p.entryFrame,p.beatShift].every(x=>Number.isSafeInteger(x)&&x>=0)||
  p.sourceVocalOnsetFrame>=v.preparedSourceFrames||p.preparedVocalOnsetFrame>=v.preparedOutputFrames||
  Math.abs(p.preparedVocalOnsetFrame-p.sourceVocalOnsetFrame*v.durationRatio)>absolute(100)||
  p.backingOpeningFrame>=plan.durationFrames||p.backingOpeningFrame>absolute(24900)||
  p.beatShift<1||p.beatShift>32||p.entryFrame!==v.entryFrame||p.entryFrame!==p.previousEntryFrame+Math.round(p.beatShift*p.periodMs*44.1)||
  p.entryFrame-p.previousEntryFrame>16*SR||p.entryFrame+v.preparedOutputFrames>plan.durationFrames||
  Math.abs(Math.abs(p.entryFrame+p.preparedVocalOnsetFrame-p.backingOpeningFrame)/44.1-p.openingErrorMs)>.001||
  !Number.isFinite(p.openingErrorMs)||p.openingErrorMs>Math.min(95,p.periodMs*.18)||
  !Number.isFinite(p.bassRiseDb)||!Number.isFinite(p.otherRiseDb)||p.bassRiseDb<10||p.otherRiseDb<10)return false;
 return true;
}
