import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
export type VocalLoopScore={events:number;eligible:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
export type VocalLoopRows={quarters:VocalLoopScore[];passes:VocalLoopScore[]};
export type NativeVocalBackingTiming={oldEntryFrame:number;entryFrame:number;gapFrames:number;restartFrame:number;leadFrames:number;oldDurationFrames:number;periodMs:number;
 leadSourceChecksumSha256:string;donorSourceChecksumSha256:string;donorVocalChecksumSha256:string;
 beats:VocalLoopRows;sourceAttacks:VocalLoopRows;preparedAttacks:VocalLoopRows;seamAttacks:0};
const frame=(ms:number)=>Math.round(ms*44.1),ms=(f:number)=>f/44.1;
export function vocalLoopScoresAccepted(rows:VocalLoopRows,coverage:number,minimum:number){
 return rows?.quarters?.length===4&&rows?.passes?.length===2&&[...rows.quarters,...rows.passes].every(r=>
  Number.isSafeInteger(r.events)&&Number.isSafeInteger(r.eligible)&&r.events>=minimum&&r.eligible>=r.events&&r.events/r.eligible>=coverage&&
  [r.beforeMeanMs,r.afterMeanMs,r.beforeP90Ms,r.afterP90Ms].every(x=>Number.isFinite(x)&&x>=0)&&r.afterMeanMs<=45&&r.afterP90Ms<=75&&r.beforeMeanMs-r.afterMeanMs>=25&&r.beforeP90Ms-r.afterP90Ms>=15);
}
const firstNative=(r:NativeRolePlacement,n:number)=>r.native&&r.entryFrame===0&&r.durationRatio===1&&r.pitchSemitones===0&&r.preparedSourceFrames===n&&r.preparedOutputFrames===n&&
 r.passes.length===2&&r.passes[0]?.timelineStartFrame===0&&r.passes[0]?.durationFrames===n&&r.passes[0]?.sourceDurationFrames===n&&r.passes[0]?.sourceOffsetFrame===0&&r.passes[0]?.tempoMap===null;
export function validateNativeVocalLoopTiming(plan:NativeRoleClockPlan){
 const p=plan.nativeVocalBackingTiming,v=plan.roles.find(r=>r.role==="vocals"),ref=plan.clockRefinement;
 if(!p||!v||!ref||plan.roles.length!==4||plan.nativeDeepBacking||plan.nativeExtendedVocalEntry||plan.nativeBackingRestart||plan.nativeMeterAlias||plan.nativeSharedClockDrumRestart||plan.nativeDrumPhysicalClock||plan.nativeMelodicRestart||plan.crossPulse||plan.nativeFusedVocal||plan.nativeVocalPitchProof||plan.groupBalance||
  ![p.oldEntryFrame,p.entryFrame,p.gapFrames,p.restartFrame,p.leadFrames,p.oldDurationFrames].every(Number.isSafeInteger)||p.oldEntryFrame<0||p.entryFrame<0||p.entryFrame>44100||
  Math.abs(ms(p.entryFrame-p.oldEntryFrame))<30||Math.abs(ms(p.entryFrame-p.oldEntryFrame))>200||p.periodMs!==ref.lead.periodMs||p.periodMs<250||p.periodMs>1500||
  p.gapFrames<2646||p.gapFrames>8820||p.gapFrames!==frame(Math.ceil(ms(p.leadFrames)/p.periodMs)*p.periodMs)-p.leadFrames||p.restartFrame!==p.leadFrames+p.gapFrames||p.seamAttacks!==0||
  v.native||v.pitchSemitones!==0||v.renderMode!==undefined||v.warpPoints!==undefined||v.entryFrame!==p.entryFrame||v.passes.length!==1||v.durationRatio!==ref.durationRatio||
  v.sourceChecksumSha256!==p.donorSourceChecksumSha256||v.stemChecksumSha256!==p.donorVocalChecksumSha256||v.passes[0]?.timelineStartFrame!==p.entryFrame||v.passes[0]?.durationFrames!==v.preparedOutputFrames||
  v.passes[0]?.sourceDurationFrames!==v.preparedSourceFrames||v.passes[0]?.sourceOffsetFrame!==0||!v.passes[0]?.tempoMap||plan.durationFrames!==p.entryFrame+v.preparedOutputFrames||
  p.oldDurationFrames!==p.oldEntryFrame+v.preparedOutputFrames||!vocalLoopScoresAccepted(p.beats,.95,20)||!vocalLoopScoresAccepted(p.sourceAttacks,.95,20)||!vocalLoopScoresAccepted(p.preparedAttacks,.70,15))return false;
 const desired=ref.lead.interceptMs-ref.donor.interceptMs*v.durationRatio,delta=((desired-ms(p.oldEntryFrame)+p.periodMs/2)%p.periodMs+p.periodMs)%p.periodMs-p.periodMs/2;
 if(p.entryFrame!==frame(ms(p.oldEntryFrame)+delta)||Math.abs(plan.masterBpm-ref.lead.bpm)>1e-8)return false;
 const tail=plan.durationFrames-p.restartFrame;
 return tail>=44100*25&&tail<=p.leadFrames&&["drums","bass","other"].every(role=>{
  const r=plan.roles.find(x=>x.role===role);return r&&firstNative(r,p.leadFrames)&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===p.leadSourceChecksumSha256&&r.nativeBackingRestartGapFrames===p.gapFrames&&
   r.passes[1]?.timelineStartFrame===p.restartFrame&&r.passes[1]?.durationFrames===tail&&r.passes[1]?.sourceDurationFrames===tail&&r.passes[1]?.sourceOffsetFrame===0&&r.passes[1]?.tempoMap===null;});
}
