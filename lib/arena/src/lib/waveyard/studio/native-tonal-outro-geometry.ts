import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {AutomationPoint} from "../types/arrangement-automation";
const SR=44100;
export type OutroLevel={rmsDb:number;peakDb:number};
export type NativeTonalOutroFadeProof={
 version:"native-tonal-outro-fade-v1";startMs:number;endMs:number;sourceCutFrame:number;
 donorSourceId:string;donorSourceChecksumSha256:string;donorDrumChecksumSha256:string;
 donorSourceQuiet:OutroLevel;donorPreparedQuiet:OutroLevel;
 tonalRoles:{role:"bass"|"other";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;before:OutroLevel;after:OutroLevel}[];
};
export const validOutroLevel=(x:OutroLevel|undefined)=>!!x&&Number.isFinite(x.rmsDb)&&Number.isFinite(x.peakDb)&&x.rmsDb<=x.peakDb+1e-6;
export const quietOutroLevel=(x:OutroLevel|undefined)=>validOutroLevel(x)&&x!.rmsDb<=-45&&x!.peakDb<=-30;
export const activeOutroLevel=(x:OutroLevel|undefined)=>validOutroLevel(x)&&x!.rmsDb>=-32&&x!.peakDb>=-22;
/** Only the complete original singer + longer, complete fitted drum
 * performance, with two exactly linked native tonal passes. No new entry,
 * re-pitch, special repeat, gain choice or cut is implied by this geometry. */
export function nativeTonalOutroFadeGeometry(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other");
 if(!v||!d||!b||!o||plan.roles.length!==4||!v.native||d.native||!b.native||!o.native||
 v.sourceId!==plan.leadSourceId||b.sourceId!==plan.leadSourceId||o.sourceId!==plan.leadSourceId||d.sourceId===plan.leadSourceId||
 plan.nativeDeepBacking||plan.deepVocalBalance||plan.nativeStructuredRhythm||plan.nativeBackingRepeatCue||plan.nativeVocalPlayOnce||plan.nativeVariableDrumProof||plan.nativeDrumQuietTail||
 plan.groupBalance&&(plan.groupBalance.status!=="unchanged"||plan.groupBalance.appliedDifferenceDb!==0||plan.roles.some(r=>plan.groupBalance!.volume[r.role]!==1)))return null;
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
 // Four physical beat periods, without claiming a downbeat or bar grid.
 const durationMs=Math.round(240000/plan.masterBpm),endMs=Math.floor(plan.durationFrames/44.1),startMs=endMs-durationMs;
 if(durationMs<2000||durationMs>4000||startMs*44.1<lead+SR||tail<durationMs*44.1+SR)return null;
 return {startMs,endMs,sourceCutFrame:tail,drums:d,tonal:[b,o] as const};
}
export function validateNativeTonalOutroFade(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeTonalOutroFade;
 if(!p)return true;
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
