import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {AutomationPoint} from "../types/arrangement-automation";
const SR=44100;
export type OutroLevel={rmsDb:number;peakDb:number};
export type RetainedTonalOutroFadeProof={
 version:"native-tonal-outro-fade-v1";startMs:number;endMs:number;sourceCutFrame:number;
 donorSourceId:string;donorSourceChecksumSha256:string;donorDrumChecksumSha256:string;
 donorSourceQuiet:OutroLevel;donorPreparedQuiet:OutroLevel;
 tonalRoles:{role:"bass"|"other";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;before:OutroLevel;after:OutroLevel}[];
};
export type FittedTonalOutroFadeProof={
 version:"fitted-tonal-outro-fade-v1";startMs:number;endMs:number;sourceCutFrame:number;preparedCutFrame:number;
 nativeQuiet:{role:"vocals"|"drums";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;quiet:OutroLevel}[];
 tonalRoles:{role:"bass"|"other";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;before:OutroLevel;after:OutroLevel;preparedBefore:OutroLevel;preparedAfter:OutroLevel}[];
};
export type QuietShortTonalRepriseProof={
 version:"quiet-short-tonal-reprise-v1";startMs:number;endMs:number;sourceCutFrame:number;
 donorSourceId:string;donorSourceChecksumSha256:string;donorDrumChecksumSha256:string;
 donorSourceQuiet:OutroLevel;donorPreparedQuiet:OutroLevel;
 nativeQuiet:{role:"vocals"|"bass"|"other";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;quiet:OutroLevel}[];
 tonalRoles:{role:"bass"|"other";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;repeat:OutroLevel}[];
};
/** A separate measured completed-ending proof for the uncovered interval
 * between the existing short-repeat and regular four-period fade policies.
 * The older receipt versions remain disjoint and unchanged. */
export type QuietCompletedTonalRepriseProof=Omit<QuietShortTonalRepriseProof,"version">&{version:"quiet-completed-tonal-reprise-v2"};
export type NativeTonalOutroFadeProof=RetainedTonalOutroFadeProof|FittedTonalOutroFadeProof|QuietShortTonalRepriseProof|QuietCompletedTonalRepriseProof;
export const validOutroLevel=(x:OutroLevel|undefined)=>!!x&&Number.isFinite(x.rmsDb)&&Number.isFinite(x.peakDb)&&x.rmsDb<=x.peakDb+1e-6;
export const quietOutroLevel=(x:OutroLevel|undefined)=>validOutroLevel(x)&&x!.rmsDb<=-45&&x!.peakDb<=-30;
export const quietShortOutroLevel=(x:OutroLevel|undefined)=>validOutroLevel(x)&&x!.rmsDb<=-50&&x!.peakDb<=-35;
export const activeOutroLevel=(x:OutroLevel|undefined)=>validOutroLevel(x)&&x!.rmsDb>=-32&&x!.peakDb>=-22;
/** Only the complete original singer + longer, complete fitted drum
 * performance, with two exactly linked native tonal passes. No new entry,
 * re-pitch, special repeat, gain choice or cut is implied by this geometry. */
export function nativeTonalOutroFadeGeometry(plan:NativeRoleClockPlan,short=false,quietGap=false){
 if(quietGap&&!short)return null;
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other");
 if(!v||!d||!b||!o||plan.roles.length!==4||!v.native||d.native||!b.native||!o.native||
 v.sourceId!==plan.leadSourceId||b.sourceId!==plan.leadSourceId||o.sourceId!==plan.leadSourceId||d.sourceId===plan.leadSourceId||
 plan.nativeDeepBacking||plan.deepVocalBalance||plan.nativeStructuredRhythm||plan.nativeBackingRepeatCue||plan.nativeVocalPlayOnce||plan.nativeVariableDrumProof||plan.nativeDrumQuietTail||
 plan.groupBalance&&(!short?(plan.groupBalance.status!=="unchanged"||plan.groupBalance.appliedDifferenceDb!==0||plan.roles.some(r=>plan.groupBalance!.volume[r.role]!==1)):
  // The short-reprise automation only changes unity native tonal lanes.
  // Existing independent drum attenuation is preserved, not multiplied
  // into tonal automation, and silence is verified on the unattenuated PCM.
  (plan.groupBalance.anchorSourceId!==plan.leadSourceId||!["applied","unchanged"].includes(plan.groupBalance.status)||!Array.isArray(plan.groupBalance.fittedRoles)||plan.groupBalance.fittedRoles.length!==1||plan.groupBalance.fittedRoles[0]!=="drums"||
   [v,b,o].some(r=>plan.groupBalance!.volume[r.role]!==1)||!Number.isFinite(plan.groupBalance.volume.drums)||plan.groupBalance.volume.drums<.5||plan.groupBalance.volume.drums>1)))return null;
 const native=[v,b,o];
 if(native.some(r=>r.sourceChecksumSha256!==v.sourceChecksumSha256||r.preparedSourceFrames!==v.preparedSourceFrames||r.preparedOutputFrames!==v.preparedSourceFrames||r.durationRatio!==1||r.pitchSemitones!==0||r.entryFrame!==0||r.renderMode||r.warpPoints||r.quietPhraseRotation||r.nativeRepeatStartFrame||r.nativeBackingRestartGapFrames))return null;
 const lead=v.preparedSourceFrames,tail=plan.durationFrames-lead;
 const whole=(r:NativeRolePlacement)=>{const p=r.passes[0];return !!p&&p.timelineStartFrame===0&&p.sourceOffsetFrame===0&&p.sourceDurationFrames===lead&&p.durationFrames===lead&&p.tempoMap===null;};
 const repeat=(r:NativeRolePlacement)=>{const p=r.passes[1];return r.passes.length===2&&whole(r)&&!!p&&p.timelineStartFrame===lead&&p.sourceOffsetFrame===0&&p.sourceDurationFrames===tail&&p.durationFrames===tail&&p.tempoMap===null;};
 if(!Number.isSafeInteger(lead)||lead<=0||!Number.isSafeInteger(tail)||tail<=0||tail+4410>=lead||v.passes.length!==1||!whole(v)||!repeat(b)||!repeat(o))return null;
 const dp=d.passes[0],points=dp?.tempoMap?.points;
 if(!dp||d.passes.length!==1||d.entryFrame!==0||dp.timelineStartFrame!==0||dp.sourceOffsetFrame!==0||dp.sourceDurationFrames!==d.preparedSourceFrames||dp.durationFrames!==d.preparedOutputFrames||dp.durationFrames!==plan.durationFrames||
 d.pitchSemitones!==0||d.warpPoints||d.quietPhraseRotation||d.restartGapFrames||!Number.isFinite(d.durationRatio)||d.durationRatio<.75||d.durationRatio>1.33||
 d.preparedOutputFrames!==Math.round(d.preparedSourceFrames*d.durationRatio)||!points||points.length<2||Math.abs(points[0]!.sourceMs)>.03||Math.abs(points[0]!.outputMs)>.03||
 Math.abs(points.at(-1)!.sourceMs-d.preparedSourceFrames/44.1)>.05||Math.abs(points.at(-1)!.outputMs-d.preparedOutputFrames/44.1)>.05||
 points.some((x,i)=>!Number.isFinite(x.sourceMs)||!Number.isFinite(x.outputMs)||Math.abs(x.outputMs-x.sourceMs*d.durationRatio)>.05||i>0&&(x.sourceMs<=points[i-1]!.sourceMs||x.outputMs<=points[i-1]!.outputMs)))return null;
 if(!Number.isFinite(plan.masterBpm)||plan.masterBpm<45||plan.masterBpm>220)return null;
 // When the complete incoming drums end only a fractional short reprise
 // later, preserve exact clip geometry and fade only the retained tonal
 // tracks before the repeat, and only after separately proving silence.
 if(short){
  const endMs=Math.floor(lead/44.1),startMs=endMs-1000;
  if(lead<2*SR||startMs<0)return null;
  if(quietGap){
   // The old quiet-short policy is still exactly <=1.5s. Only the
   // uncovered interval in which the old regular fade cannot fit after
   // one second of actual reprise may use this distinct proof.
   const regularDurationMs=Math.round(240000/plan.masterBpm);
   const regularStartMs=Math.floor(plan.durationFrames/44.1)-regularDurationMs;
   if(tail<=66150||regularDurationMs<2000||regularDurationMs>4000||
    (regularStartMs*44.1>=lead+SR&&tail>=regularDurationMs*44.1+SR))return null;
  }else if(tail<5292||tail>66150)return null;
  return {startMs,endMs,sourceCutFrame:tail,drums:d,tonal:[b,o] as const};
 }
 // Four physical beat periods, without claiming a downbeat or bar grid.
 const durationMs=Math.round(240000/plan.masterBpm),endMs=Math.floor(plan.durationFrames/44.1),startMs=endMs-durationMs;
 if(durationMs<2000||durationMs>4000||startMs*44.1<lead+SR||tail<durationMs*44.1+SR)return null;
 return {startMs,endMs,sourceCutFrame:tail,drums:d,tonal:[b,o] as const};
}
/** The reverse arrangement has a complete original singer and drums, plus
 * one verified, exact affine Bass+Instruments ensemble repeated to their
 * ending. The fade is an independently measured amplitude choice only. */
export function fittedTonalOutroFadeGeometry(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other");
 if(!v||!d||!b||!o||plan.roles.length!==4||!v.native||!d.native||b.native||o.native||
 v.sourceId!==plan.leadSourceId||d.sourceId!==v.sourceId||d.sourceChecksumSha256!==v.sourceChecksumSha256||
 b.sourceId===v.sourceId||o.sourceId!==b.sourceId||o.sourceChecksumSha256!==b.sourceChecksumSha256||
 !plan.nativeMelodicGroupClock?.pitchChecks?.bass?.verified||!plan.nativeMelodicGroupClock.pitchChecks.other?.verified||
 plan.nativeDeepBacking||plan.deepVocalBalance||plan.nativeStructuredRhythm||plan.nativeBackingRepeatCue||plan.nativeMelodicRestart||plan.nativeDrumQuietTail||plan.nativeVocalPlayOnce||
 plan.groupBalance&&(plan.groupBalance.status!=="unchanged"||plan.groupBalance.appliedDifferenceDb!==0||plan.roles.some(r=>plan.groupBalance!.volume[r.role]!==1)))return null;
 const lead=plan.durationFrames;
 if(!Number.isSafeInteger(lead)||lead<=0||plan.roles.some(r=>r.entryFrame!==0||r.renderMode||r.warpPoints||r.quietPhraseRotation||r.restartGapFrames||r.nativeRepeatStartFrame||r.nativeBackingRestartGapFrames||r.vocalEndingGapFrames||r.drumQuietTailGapFrames))return null;
 const nativeWhole=(r:NativeRolePlacement)=>{const p=r.passes[0];return r.durationRatio===1&&r.pitchSemitones===0&&r.preparedSourceFrames===lead&&r.preparedOutputFrames===lead&&r.passes.length===1&&!!p&&p.timelineStartFrame===0&&p.sourceOffsetFrame===0&&p.durationFrames===lead&&p.sourceDurationFrames===lead&&p.tempoMap===null;};
 if(!nativeWhole(v)||!nativeWhole(d)||![b,o].every(r=>Number.isFinite(r.durationRatio)&&r.durationRatio>=.75&&r.durationRatio<=1.33&&r.pitchSemitones===0&&Number.isSafeInteger(r.preparedSourceFrames)&&r.preparedSourceFrames>0&&r.preparedOutputFrames===Math.round(r.preparedSourceFrames*r.durationRatio)&&r.passes.length===2)||
 b.durationRatio!==o.durationRatio||b.preparedSourceFrames!==o.preparedSourceFrames||b.preparedOutputFrames!==o.preparedOutputFrames||
 JSON.stringify(b.passes)!==JSON.stringify(o.passes))return null;
 const [first,repeat]=b.passes;
 if(!first||!repeat||first.timelineStartFrame!==0||first.sourceOffsetFrame!==0||first.sourceDurationFrames!==b.preparedSourceFrames||first.durationFrames!==b.preparedOutputFrames||
 repeat.timelineStartFrame!==b.preparedOutputFrames||repeat.sourceOffsetFrame!==0||repeat.durationFrames!==lead-b.preparedOutputFrames||
 repeat.durationFrames<=0||repeat.durationFrames+4410>=b.preparedOutputFrames||repeat.sourceDurationFrames+4410>=b.preparedSourceFrames||
 [first,repeat].some(p=>!Number.isSafeInteger(p.sourceDurationFrames)||!Number.isSafeInteger(p.durationFrames)||p.sourceDurationFrames<=0||Math.abs(p.durationFrames-p.sourceDurationFrames*b.durationRatio)>2||
 !p.tempoMap||p.tempoMap.points.length<2||Math.abs(p.tempoMap.points[0]!.sourceMs)>.03||Math.abs(p.tempoMap.points[0]!.outputMs)>.03||
 Math.abs(p.tempoMap.points.at(-1)!.sourceMs-p.sourceDurationFrames/44.1)>.05||Math.abs(p.tempoMap.points.at(-1)!.outputMs-p.durationFrames/44.1)>.05||
 p.tempoMap.points.some((x,i,a)=>!Number.isFinite(x.sourceMs)||!Number.isFinite(x.outputMs)||Math.abs(x.outputMs-x.sourceMs*b.durationRatio)>.05||i>0&&(x.sourceMs<=a[i-1]!.sourceMs||x.outputMs<=a[i-1]!.outputMs))))return null;
 if(!Number.isFinite(plan.masterBpm)||plan.masterBpm<45||plan.masterBpm>220)return null;
 const durationMs=Math.round(240000/plan.masterBpm),endMs=Math.floor(lead/44.1),startMs=endMs-durationMs;
 if(durationMs<2000||durationMs>4000||startMs*44.1<repeat.timelineStartFrame+SR)return null;
 return {startMs,endMs,sourceCutFrame:repeat.sourceDurationFrames,preparedCutFrame:repeat.durationFrames,native:[v,d] as const,tonal:[b,o] as const};
}
const matchesRole=(r:NativeRolePlacement,x:{role:string;sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string}|undefined)=>!!x&&x.role===r.role&&x.sourceId===r.sourceId&&x.sourceChecksumSha256===r.sourceChecksumSha256&&x.stemChecksumSha256===r.stemChecksumSha256;
function validateFittedTonalOutroFade(plan:NativeRoleClockPlan,p:FittedTonalOutroFadeProof){
 const g=fittedTonalOutroFadeGeometry(plan);
 return !!g&&p.startMs===g.startMs&&p.endMs===g.endMs&&p.sourceCutFrame===g.sourceCutFrame&&p.preparedCutFrame===g.preparedCutFrame&&Array.isArray(p.nativeQuiet)&&p.nativeQuiet.length===2&&g.native.every((r,i)=>matchesRole(r,p.nativeQuiet[i])&&quietOutroLevel(p.nativeQuiet[i]!.quiet))&&
 Array.isArray(p.tonalRoles)&&p.tonalRoles.length===2&&g.tonal.every((r,i)=>{const x=p.tonalRoles[i];return matchesRole(r,x)&&validOutroLevel(x!.before)&&validOutroLevel(x!.after)&&validOutroLevel(x!.preparedBefore)&&validOutroLevel(x!.preparedAfter);})&&
 p.tonalRoles.some(x=>activeOutroLevel(x.before)&&activeOutroLevel(x.after)&&activeOutroLevel(x.preparedBefore)&&activeOutroLevel(x.preparedAfter));
}
export function validateNativeTonalOutroFade(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeTonalOutroFade;
 if(!p)return true;
 if(p.version==="fitted-tonal-outro-fade-v1")return validateFittedTonalOutroFade(plan,p);
 if(p.version==="quiet-short-tonal-reprise-v1"||p.version==="quiet-completed-tonal-reprise-v2"){
  const g=nativeTonalOutroFadeGeometry(plan,true,p.version==="quiet-completed-tonal-reprise-v2"),voice=plan.roles.find(r=>r.role==="vocals");
  return !!g&&!!voice&&p.startMs===g.startMs&&p.endMs===g.endMs&&p.sourceCutFrame===g.sourceCutFrame&&
   p.donorSourceId===g.drums.sourceId&&p.donorSourceChecksumSha256===g.drums.sourceChecksumSha256&&p.donorDrumChecksumSha256===g.drums.stemChecksumSha256&&
   quietShortOutroLevel(p.donorSourceQuiet)&&quietShortOutroLevel(p.donorPreparedQuiet)&&
   Array.isArray(p.nativeQuiet)&&p.nativeQuiet.length===3&&[voice,...g.tonal].every((r,i)=>matchesRole(r,p.nativeQuiet[i])&&quietShortOutroLevel(p.nativeQuiet[i]!.quiet))&&
   Array.isArray(p.tonalRoles)&&p.tonalRoles.length===2&&g.tonal.every((r,i)=>matchesRole(r,p.tonalRoles[i])&&validOutroLevel(p.tonalRoles[i]!.repeat))&&
   p.tonalRoles.some(x=>activeOutroLevel(x.repeat));
 }
 const g=nativeTonalOutroFadeGeometry(plan);
 return !!g&&p.version==="native-tonal-outro-fade-v1"&&p.startMs===g.startMs&&p.endMs===g.endMs&&p.sourceCutFrame===g.sourceCutFrame&&
 p.donorSourceId===g.drums.sourceId&&p.donorSourceChecksumSha256===g.drums.sourceChecksumSha256&&p.donorDrumChecksumSha256===g.drums.stemChecksumSha256&&
 quietOutroLevel(p.donorSourceQuiet)&&quietOutroLevel(p.donorPreparedQuiet)&&Array.isArray(p.tonalRoles)&&p.tonalRoles.length===2&&g.tonal.every((r,i)=>{
  const x=p.tonalRoles[i];return !!x&&x.role===r.role&&x.sourceId===r.sourceId&&x.sourceChecksumSha256===r.sourceChecksumSha256&&x.stemChecksumSha256===r.stemChecksumSha256&&validOutroLevel(x.before)&&validOutroLevel(x.after);
 })&&p.tonalRoles.some(x=>activeOutroLevel(x.before)&&activeOutroLevel(x.after));
}
export function nativeTonalOutroAutomation(p:NativeTonalOutroFadeProof):AutomationPoint[]{
 return [{timelineMs:p.startMs,value:1},{timelineMs:p.endMs,value:0}];
}
