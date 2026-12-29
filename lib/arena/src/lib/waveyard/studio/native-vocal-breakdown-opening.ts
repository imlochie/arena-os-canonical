import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {firstSustainedVocalActivity} from "./native-vocal-groove-opening";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
import {grooveOpeningCommonCycle} from "./native-vocal-groove-opening-geometry";
import {breakdownSupportImproves,verifyNativeVocalBreakdownOpening,type NativeVocalBreakdownOpeningProof,type BreakdownSupport} from "./native-vocal-breakdown-opening-geometry";
const SR=44100,step=11025;
type Energy={rows:number[];threshold:number};
function energy(pcm:Float32Array):Energy|null{
 const rows:number[]=[];
 for(let a=0;a+step<=pcm.length/2;a+=step){let sum=0;for(let j=a*2;j<(a+step)*2;j++){const v=pcm[j]!;if(!Number.isFinite(v))return null;sum+=v*v;}rows.push(10*Math.log10(Math.max(1e-20,sum/(step*2))));}
 if(!rows.length)return null;const sorted=rows.slice().sort((a,b)=>a-b);
 const p90=sorted[Math.floor(sorted.length*.9)]!;if(p90< -38)return null;
 return {rows,threshold:Math.max(-46,p90-22)};
}
const find=(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],role:string)=>{
 const r=plan.roles.find(x=>x.role===role);
 return r&&selected.find(s=>s.role===role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===SR&&s.pcm.length===r.preparedSourceFrames*2);
};
/** Find a single sustained return of all three backing roles after a real
 * sparse breakdown. Select the source cue from backing alone, then test
 * actual prepared vocal overlap across all four quarters. No pitch,
 * fader, source, duration, or individual backing clock is changed. */
export function chooseNativeVocalBreakdownOpening(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const v=plan.roles.find(r=>r.role==="vocals"),clock=plan.clockRefinement;
 if(!v||!clock||plan.nativeDeepBacking||plan.nativeVocalGrooveOpening||plan.nativeVocalBreakdownOpening||plan.nativeManualVocalCue||
    plan.nativeVocalPitchProof||v.pitchSemitones!==0||!validateNativeVocalPlayOnce(plan))return null;
 const cycle=grooveOpeningCommonCycle(clock,v.durationRatio);if(!cycle)return null;
 const sources=["drums","bass","other"].map(r=>find(plan,selected,r)),voice=find(plan,selected,"vocals");
 if(!voice||sources.some(x=>!x))return null;
 const backing=sources.map(s=>energy(s!.pcm));if(backing.some(x=>!x))return null;
 const [drums,bass,other]=backing as [Energy,Energy,Energy];
 const active=(r:Energy,i:number)=>i>=0&&i<r.rows.length&&r.rows[i]!>=r.threshold;
 const full=(i:number)=>active(drums,i)&&active(bass,i)&&active(other,i),rhythm=(i:number)=>active(drums,i)&&active(bass,i);
 const candidates:number[]=[];
 for(let i=20;i<160;i++){
  if(i+8>drums.rows.length)break;
  let longest=0,run=0;
  for(let j=Math.max(0,i-60);j<i;j++){run=!active(drums,j)&&!active(bass,j)?run+1:0;longest=Math.max(longest,run);}
  const following=Array.from({length:8},(_,j)=>i+j).filter(full).length,preceding=Array.from({length:20},(_,j)=>i-20+j).filter(full).length;
  if(longest>=6&&following>=6&&preceding===0&&full(i))candidates.push(i);
 }
 const anchors=candidates.filter((i,j)=>!j||i-candidates[j-1]!>1);if(anchors.length!==1)return null;
 const openingFrame=anchors[0]!*step;
 const prepared=prepareWholeRoleSource(voice.pcm,v.durationRatio,0),onset=firstSustainedVocalActivity(prepared),sourceOnset=firstSustainedVocalActivity(voice.pcm);
 if(prepared.length!==v.preparedOutputFrames*2||onset===null||sourceOnset===null||Math.abs(onset-sourceOnset*v.durationRatio)>4410)return null;
 const period=cycle.leadPeriodMs*44.1,common=period*cycle.leadPeriods;
 const shift=Math.round(Math.round((openingFrame-v.entryFrame-onset)/common)*common),entryFrame=v.entryFrame+shift;
 if(shift<SR*2||shift>SR*24||entryFrame+v.preparedOutputFrames+SR*8>plan.durationFrames||Math.abs(entryFrame+onset-openingFrame)>Math.min(120,cycle.leadPeriodMs*.25)*44.1)return null;
 const ve=energy(prepared);if(!ve)return null;
 const evaluate=(entry:number)=>{const q:BreakdownSupport[]=Array.from({length:4},()=>({active:0,full:0,rhythm:0,sparse:0}));
  for(let j=0;j<ve.rows.length;j++){if(!active(ve,j))continue;const i=Math.floor((entry+j*step+step/2)/step),z=q[Math.min(3,Math.floor(j/ve.rows.length*4))]!;
   if(i>=drums.rows.length)continue;z.active++;if(full(i))z.full++;if(rhythm(i))z.rhythm++;if(!active(drums,i)&&!active(bass,i))z.sparse++;
  }return q;
 };
 const baseline=evaluate(v.entryFrame),candidate=evaluate(entryFrame);if(!breakdownSupportImproves(baseline,candidate))return null;
 const proof:NativeVocalBreakdownOpeningProof={version:"native-vocal-breakdown-opening-v1",sourceId:v.sourceId,stemChecksumSha256:v.stemChecksumSha256,leadSourceId:plan.leadSourceId,
  backingStemChecksums:sources.map(s=>s!.stemChecksumSha256),priorEntryFrame:v.entryFrame,entryFrame,activityOnsetFrame:onset,openingFrame,baseline,candidate};
 const next={...plan,nativeVocalBreakdownOpening:proof,roles:plan.roles.map(r=>r===v?{...r,entryFrame,passes:[{...r.passes[0]!,timelineStartFrame:entryFrame}]}:r)};
 return verifyNativeVocalBreakdownOpening(next)?{plan:next,proof}:null;
}
