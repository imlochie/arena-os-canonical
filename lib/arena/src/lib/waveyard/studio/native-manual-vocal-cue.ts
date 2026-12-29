import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";

export const MANUAL_VOCAL_CUE_MAX_MS=15000;
const maxFrames=MANUAL_VOCAL_CUE_MAX_MS*44.1;
export function manualVocalCueFrames(entryMs:unknown):number|null{
 return typeof entryMs==="number"&&Number.isSafeInteger(entryMs)&&entryMs>=0&&entryMs<=MANUAL_VOCAL_CUE_MAX_MS?Math.round(entryMs*44.1):null;
}

/** A manual whole-source cue is not musical evidence. It may only move the
 * complete vocalist on a simple Standard backing, with no new repeat,
 * changed native clock, silently cut performance or local warp. */
export function chooseNativeManualVocalCue(plan:NativeRoleClockPlan,entryMs:unknown):NativeRoleClockPlan|null{
 const entryFrame=manualVocalCueFrames(entryMs),v=plan.roles.find(r=>r.role==="vocals");
 if(entryFrame===null||!v||plan.nativeManualVocalCue!==undefined||plan.nativeDeepBacking||plan.nativeVocalGrooveOpening||
   v.passes.length!==1||v.pitchSemitones!==0)return null;
 let moved:NativeRoleClockPlan|null;
 if(plan.nativeVocalPlayOnce){
  if(!validateNativeVocalPlayOnce(plan)||entryFrame+v.preparedOutputFrames>plan.durationFrames)return null;
  moved={...plan,roles:plan.roles.map(r=>r===v?{...r,entryFrame,passes:[{...r.passes[0]!,timelineStartFrame:entryFrame}]}:r)};
 }else{
  moved=shiftWholeVocalEntry(plan,entryFrame,maxFrames);
 }
 if(!moved)return null;
 const result={...moved,nativeManualVocalCue:{entryMs:entryMs as number,entryFrame}};
 return validateNativeManualVocalCue(result)?result:null;
}

/** Recheck the exact geometry after harmony and at render/save. This is
 * intentionally independent of analysis confidence and no phase claim. */
export function validateNativeManualVocalCue(plan:NativeRoleClockPlan):boolean{
 const cue=plan.nativeManualVocalCue,v=plan.roles.find(r=>r.role==="vocals");
 if(!cue||manualVocalCueFrames(cue.entryMs)===null||manualVocalCueFrames(cue.entryMs)!==cue.entryFrame||!v||v.entryFrame!==cue.entryFrame||
  plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||plan.nativeDeepBacking||
  plan.nativeVocalGrooveOpening||plan.nativeExtendedVocalEntry||plan.nativeVocalBackingTiming||plan.nativeVocalEnding||
  plan.nativeVocalIntensity||plan.nativeLocalVocal||plan.nativeFusedVocal||plan.vocalRestartTiming||
  v.native||v.sourceId===plan.leadSourceId||v.passes.length!==1||v.renderMode||v.warpPoints||v.quietPhraseRotation||
  v.restartGapFrames!==undefined||v.vocalEndingGapFrames!==undefined||v.nativeBackingRestartGapFrames!==undefined||v.drumQuietTailGapFrames!==undefined||!Number.isSafeInteger(v.preparedSourceFrames)||v.preparedSourceFrames<=0||
  !Number.isFinite(v.durationRatio)||v.durationRatio<.75||v.durationRatio>1.33||
  v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio))return false;
 const p=v.passes[0]!,points=p.tempoMap?.points;
 if(p.timelineStartFrame!==cue.entryFrame||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==v.preparedSourceFrames||p.durationFrames!==v.preparedOutputFrames||
  !points||points.length<2||Math.abs(points[0]!.sourceMs)>.03||Math.abs(points[0]!.outputMs)>.03||
  Math.abs(points.at(-1)!.sourceMs-p.sourceDurationFrames/44.1)>.05||Math.abs(points.at(-1)!.outputMs-p.durationFrames/44.1)>.05||
  !points.every((x,i)=>Number.isFinite(x.sourceMs)&&Number.isFinite(x.outputMs)&&Math.abs(x.outputMs-x.sourceMs*v.durationRatio)<.05&&
   (!i||x.sourceMs>points[i-1]!.sourceMs&&x.outputMs>points[i-1]!.outputMs)))return false;
 if(plan.nativeVocalPlayOnce)return validateNativeVocalPlayOnce(plan)&&
  plan.roles.filter(r=>r.native).every(r=>r.sourceChecksumSha256===plan.roles.find(d=>d.role==="drums")?.sourceChecksumSha256);
 const d=plan.roles.find(r=>r.role==="drums"),n=d?.preparedSourceFrames,total=Math.max(n??0,cue.entryFrame+v.preparedOutputFrames);
 if(!d||!Number.isSafeInteger(n)||n!<=0||total!==plan.durationFrames||total>44100*900)return false;
 const count=Math.ceil(total/n!);
 return ["drums","bass","other"].every(role=>{
  const r=plan.roles.find(r=>r.role===role);
  return !!r&&r.native&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===d.sourceChecksumSha256&&
   r.durationRatio===1&&r.pitchSemitones===0&&r.entryFrame===0&&r.preparedSourceFrames===n&&r.preparedOutputFrames===n&&
   !r.renderMode&&!r.warpPoints&&!r.quietPhraseRotation&&r.restartGapFrames===undefined&&r.nativeBackingRestartGapFrames===undefined&&
   r.vocalEndingGapFrames===undefined&&r.drumQuietTailGapFrames===undefined&&r.passes.length===count&&r.passes.every((p,i)=>
    p.timelineStartFrame===i*n!&&p.durationFrames===Math.min(n!,total-i*n!)&&p.sourceOffsetFrame===0&&p.sourceDurationFrames===p.durationFrames&&p.tempoMap===null);
 });
}

/** Preserve the complete vocal and every native backing source, clock,
 * first pass and repeat boundary. Only the last backing prefix may grow or
 * shrink; do not create a new repeat or trim the full original backing. */
export function shiftWholeVocalEntry(plan:NativeRoleClockPlan,entryFrame:number,maxDeltaFrames=5292):NativeRoleClockPlan|null{
 const v=plan.roles.find(r=>r.role==="vocals"),backing=plan.roles.filter(r=>r.native);
 if(Object.keys(plan).some(k=>!["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles"].includes(k))||!v||v.native||plan.roles.length!==4||backing.length!==3||v.passes.length!==1||v.warpPoints||v.renderMode||v.quietPhraseRotation||
 v.pitchSemitones!==0||v.passes[0]!.timelineStartFrame!==v.entryFrame||v.passes[0]!.durationFrames!==v.preparedOutputFrames||
 v.passes[0]!.sourceOffsetFrame!==0||v.passes[0]!.sourceDurationFrames!==v.preparedSourceFrames||
 !Number.isSafeInteger(maxDeltaFrames)||maxDeltaFrames<0||maxDeltaFrames>44100*15||!Number.isSafeInteger(entryFrame)||entryFrame<0||Math.abs(entryFrame-v.entryFrame)>maxDeltaFrames)return null;
 const n=backing[0]!.preparedSourceFrames,total=Math.max(n,entryFrame+v.preparedOutputFrames);
 if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(total)||total>44100*900||plan.durationFrames!==Math.max(n,v.entryFrame+v.preparedOutputFrames))return null;
 const count=Math.ceil(total/n);
 if(backing.some(r=>r.sourceId!==plan.leadSourceId||r.durationRatio!==1||r.pitchSemitones!==0||r.preparedSourceFrames!==n||r.preparedOutputFrames!==n||r.entryFrame!==0||
 r.passes.length!==count||r.passes.some((p,i)=>p.timelineStartFrame!==i*n||p.durationFrames!==Math.min(n,plan.durationFrames-i*n)||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==p.durationFrames||p.tempoMap!==null)))return null;
 return {...plan,durationFrames:total,roles:plan.roles.map(r=>r===v?{...r,entryFrame,passes:[{...r.passes[0]!,timelineStartFrame:entryFrame}]}:
  {...r,passes:r.passes.map((p,i)=>i===count-1?{...p,durationFrames:total-i*n,sourceDurationFrames:total-i*n}:p)})};
}
