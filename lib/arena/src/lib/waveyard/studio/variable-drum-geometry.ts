import type {TimeStretchMapPoint} from "../elastic";
import type {VariablePulseAnchor} from "./variable-pulse-evidence";
const SR=44100;const BANDS=["all","middle","upper"] as const;
export const VARIABLE_DRUM_RENDER_MODE="drum-variable-clock-v1" as const;
export type ClockWindow={lo:number;hi:number;mid:number};
export type VariableClockGeometry={points:TimeStretchMapPoint[];ratio:number;frames:number;restartFrame:number;gapFrames:number;leadBpm:number;training:ClockWindow[];holdout:ClockWindow[];coarse:VariablePulseAnchor[];dense:VariablePulseAnchor[]};
export function validVariableClockPoints(points:readonly TimeStretchMapPoint[],sourceFrames:number,outputFrames:number){
 if(!Array.isArray(points)||points.length<10||points.length>100||!Number.isSafeInteger(sourceFrames)||!Number.isSafeInteger(outputFrames)||sourceFrames<90*SR||sourceFrames>360*SR||points[0]?.inputFrame!==0||points[0]?.outputFrame!==0||points.at(-1)?.inputFrame!==sourceFrames||points.at(-1)?.outputFrame!==outputFrames)return false;
 return points.every((p,i)=>!!p&&Number.isSafeInteger(p.inputFrame)&&Number.isSafeInteger(p.outputFrame)&&(!i||(()=>{const a=points[i-1]!,dx=p.inputFrame-a.inputFrame,dy=p.outputFrame-a.outputFrame;return dx>0&&dy>0&&dx<=24*SR&&dy/dx>=.95&&dy/dx<=1.09;})()));
}
export function interpolateVariableClock(points:readonly TimeStretchMapPoint[],inputFrame:number,reverse=false){
 const k=reverse?"outputFrame":"inputFrame",v=reverse?"inputFrame":"outputFrame";
 if(!Number.isFinite(inputFrame)||inputFrame<0||inputFrame>points.at(-1)![k])return null;
 let i=1;while(i<points.length-1&&points[i]![k]<inputFrame)i++;const a=points[i-1]!,b=points[i]!;
 return a[v]+(b[v]-a[v])*(inputFrame-a[k])/(b[k]-a[k]);
}

export type VariableClockHoldout={sourceMidMs:number;pass:number;band:string;div:number;baselineMs:number;candidateMs:number;baselineStrength:number;candidateStrength:number;nativeStrength:number;nativeOtherPhaseDegrees:number;candidateOtherPhaseDegrees:number;otherStrength:number;rawDoubleErrorMs:number|null};
export type VariableClockRenderProof={rows:VariableClockHoldout[];quietWindows:number;quietViolations:number;rejectedActiveWindows:number;sourceActiveWindows:number;activeLevelDeltaP90Db:number;stereoDeltaP90:number;attackQuarters:{n:number;baselineP10:number;candidateP10:number;baselineP90Ms:number;candidateP90Ms:number;baselineLost:number;candidateLost:number;baselineOver:number;candidateOver:number}[]};
export const percentile=(a:number[],q:number)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.max(0,Math.ceil(s.length*q)-1)]??NaN;};
export function variableClockRenderAccepted(p:VariableClockRenderProof|null):p is VariableClockRenderProof{
 if(!p||!Array.isArray(p.rows)||p.rows.length>400||!Number.isSafeInteger(p.sourceActiveWindows)||p.sourceActiveWindows<12||p.rejectedActiveWindows!==0||!Number.isSafeInteger(p.quietWindows)||p.quietWindows<10||p.quietViolations!==0||!Number.isFinite(p.activeLevelDeltaP90Db)||p.activeLevelDeltaP90Db<0||p.activeLevelDeltaP90Db>1||!Number.isFinite(p.stereoDeltaP90)||p.stereoDeltaP90<0||p.stereoDeltaP90>.12||!Array.isArray(p.attackQuarters)||p.attackQuarters.length!==4)return false;
 if(!p.attackQuarters.every(q=>Number.isSafeInteger(q.n)&&q.n>=6&&[q.baselineP10,q.candidateP10,q.baselineP90Ms,q.candidateP90Ms].every(Number.isFinite)&&q.candidateP10>=Math.max(-3,q.baselineP10-.35)&&q.candidateP90Ms>=0&&q.candidateP90Ms<=Math.min(12,q.baselineP90Ms+2.1)&&[q.baselineLost,q.candidateLost,q.baselineOver,q.candidateOver].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=q.n)&&q.candidateLost<=q.baselineLost&&q.candidateOver<=q.baselineOver))return false;
 if(p.rows.some(r=>!BANDS.includes(r.band as typeof BANDS[number])||![0,1].includes(r.pass)||![1,2].includes(r.div)||![r.sourceMidMs,r.baselineMs,r.candidateMs,r.baselineStrength,r.candidateStrength,r.nativeStrength].every(Number.isFinite)||r.baselineMs<0||r.candidateMs<0||r.sourceMidMs<0||Math.min(r.baselineStrength,r.candidateStrength,r.nativeStrength)<.1))return false;
 for(const pass of [0,1])for(const band of BANDS)for(const div of [1,2]){
  const rows=p.rows.filter(r=>r.band===band&&r.div===div&&r.pass===pass);
  if(rows.length<(pass?3:8)||new Set(rows.map(r=>r.sourceMidMs)).size!==rows.length)return false;
  const b=percentile(rows.map(r=>r.baselineMs),.9),c=percentile(rows.map(r=>r.candidateMs),.9),bmax=Math.max(...rows.map(r=>r.baselineMs)),cmax=Math.max(...rows.map(r=>r.candidateMs));
  if(cmax>55||c>b+5||cmax>bmax+5||div===1&&(cmax>bmax*.65||percentile(rows.map(r=>r.candidateMs),.5)>percentile(rows.map(r=>r.baselineMs),.5)+5))return false;
 }
 const raw=p.rows.filter(r=>r.div===2&&r.band==="all"&&r.rawDoubleErrorMs!==null);
 if(raw.length<8||raw.some(r=>!Number.isFinite(r.rawDoubleErrorMs)||r.rawDoubleErrorMs!>65))return false;
 return true;
}

import type {NativeRoleClockPlan} from "./native-lead-role-clock";
export type BoundVariableDrumProof={version:typeof VARIABLE_DRUM_RENDER_MODE;leadSourceId:string;leadSourceChecksumSha256:string;leadDrumChecksumSha256:string;donorSourceId:string;donorSourceChecksumSha256:string;donorDrumChecksumSha256:string;geometry:VariableClockGeometry;render:VariableClockRenderProof};
export function validateNativeVariableDrumPlan(plan:NativeRoleClockPlan){
 const d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals"),p=plan.nativeVariableDrumProof;
 if(!d||!v||!p||p.version!==VARIABLE_DRUM_RENDER_MODE||d.renderMode!==VARIABLE_DRUM_RENDER_MODE||!d.warpPoints||!Array.isArray(p.geometry?.points)||!p.render||!variableClockRenderAccepted(p.render)||!validVariableClockPoints(d.warpPoints,d.preparedSourceFrames,d.preparedOutputFrames)||JSON.stringify(d.warpPoints)!==JSON.stringify(p.geometry.points)||p.geometry.frames!==d.preparedOutputFrames||p.geometry.ratio!==d.durationRatio||d.durationRatio!==d.preparedOutputFrames/d.preparedSourceFrames||d.pitchSemitones!==0||d.entryFrame!==0||d.native||v.native!==true||v.preparedSourceFrames!==plan.durationFrames||plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||d.sourceId===plan.leadSourceId||p.leadSourceId!==plan.leadSourceId||p.leadSourceChecksumSha256!==v.sourceChecksumSha256||p.donorSourceId!==d.sourceId||p.donorSourceChecksumSha256!==d.sourceChecksumSha256||p.donorDrumChecksumSha256!==d.stemChecksumSha256||! /^[a-f0-9]{64}$/.test(p.leadDrumChecksumSha256)||plan.roles.some(r=>r.role!=="drums"&&(!r.native||r.sourceId!==plan.leadSourceId||r.renderMode!==undefined||r.warpPoints!==undefined))||plan.nativeDrumAttackProof||plan.nativeDeepBacking||plan.nativeDrumEntry||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeMeterAlias||plan.crossPulse||plan.nativeCoherentRhythm||plan.groupBalance)return false;
 const [a,b]=d.passes,g=p.geometry;
 if(!Number.isFinite(g.leadBpm)||g.leadBpm<60||g.leadBpm>170||!Number.isSafeInteger(g.gapFrames)||g.gapFrames<0||g.gapFrames>17640||g.restartFrame!==g.frames+g.gapFrames||d.restartGapFrames!==g.gapFrames||!a||!b||d.passes.length!==2||a.timelineStartFrame!==0||a.sourceOffsetFrame!==0||a.sourceDurationFrames!==d.preparedSourceFrames||a.durationFrames!==g.frames||b.timelineStartFrame!==g.restartFrame||b.sourceOffsetFrame!==0||b.durationFrames!==plan.durationFrames-g.restartFrame||b.durationFrames<25*SR||b.durationFrames>g.frames)return false;
 return b.sourceDurationFrames===Math.round(interpolateVariableClock(d.warpPoints,b.durationFrames,true)!);
}
