import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
// A partial repeat may end at a verified phrase rest rather than forcing
// the opening syllable of the next phrase into the final second. The
// original 40–220ms search stays preferred; the wider search requires
// a longer independently quiet boundary in both source and preparation.
export const SHORT_VOCAL_ENDING_MAX_FRAMES=9702;
export const PHRASE_VOCAL_ENDING_MAX_FRAMES=35280;
export type NativeVocalEndingProof={gapFrames:number;oldOutputCutFrame:number;sourceCutFrame:number;preparedCutFrame:number;sourceRmsDb:number;sourcePeakDb:number;preparedRmsDb:number;preparedPeakDb:number};
export function validVocalEndingPlacement(v:NativeRolePlacement,frames:number){
 const gap=v.vocalEndingGapFrames,last=v.passes.at(-1),first=v.passes[0];
 return v.role==="vocals"&&!v.native&&v.pitchSemitones===0&&!v.renderMode&&!v.warpPoints&&!v.restartGapFrames&&v.passes.length===2&&
  typeof gap==="number"&&Number.isSafeInteger(gap)&&gap>=1764&&gap<=PHRASE_VOCAL_ENDING_MAX_FRAMES&&!!first&&!!last&&Number.isFinite(v.durationRatio)&&v.durationRatio>=.75&&v.durationRatio<=1.33&&
  first.sourceOffsetFrame===0&&first.timelineStartFrame===v.entryFrame&&first.durationFrames===v.preparedOutputFrames&&first.sourceDurationFrames===v.preparedSourceFrames&&
  last.sourceOffsetFrame===0&&last.timelineStartFrame===first.timelineStartFrame+first.durationFrames&&last.durationFrames>0&&
  last.durationFrames+gap<v.preparedOutputFrames&&last.timelineStartFrame+last.durationFrames+gap===frames&&
  last.sourceDurationFrames===Math.ceil(last.durationFrames/v.durationRatio)&&last.sourceDurationFrames<v.preparedSourceFrames&&!!last.tempoMap;
}
/** An analysis-only group balance at exact unity does not alter the
 * source or prepared samples that the quiet-boundary proof measures. */
export function compatibleVocalEndingBalance(plan:NativeRoleClockPlan){
 const b=plan.groupBalance;
 return !b||(b.status==="unchanged"&&b.appliedDifferenceDb===0&&
  plan.roles.every(r=>b.volume[r.role]===1));
}
export function validateNativeVocalEndingGeometry(plan:NativeRoleClockPlan){
 const p=plan.nativeVocalEnding,v=plan.roles.find(r=>r.role==="vocals"),last=v?.passes.at(-1);
 if(!p||!v||!last||plan.roles.length!==4||plan.nativeDeepBacking||plan.nativeVocalPitchProof||plan.nativeFusedVocal||plan.vocalRestartTiming||plan.nativeExtendedVocalEntry||!compatibleVocalEndingBalance(plan)||
  !validVocalEndingPlacement(v,plan.durationFrames)||plan.roles.some(r=>r!==v&&(!r.native||r.sourceId!==plan.leadSourceId||r.vocalEndingGapFrames!==undefined)))return false;
 return p.gapFrames===v.vocalEndingGapFrames&&p.oldOutputCutFrame===last.durationFrames+p.gapFrames&&p.sourceCutFrame===last.sourceDurationFrames&&p.preparedCutFrame===last.durationFrames&&
  [p.sourceRmsDb,p.preparedRmsDb].every(x=>Number.isFinite(x)&&x<=-38)&&[p.sourcePeakDb,p.preparedPeakDb].every(x=>Number.isFinite(x)&&x<=-25);
}

/** User-directed instrumental outro, NOT an automatic quiet-ending proof:
 * exactly one complete fitted vocal plays against the complete native bed.
 * Never permit a shortened first pass or silently omit another role. */
export function validVocalPlayOncePlacement(v:NativeRolePlacement,frames:number){
 const p=v.passes[0],points=p?.tempoMap?.points;
 return v.vocalCompletePassesOutro===undefined&&v.vocalPlayOnce===true&&v.role==="vocals"&&!v.native&&v.passes.length===1&&!!p&&
  Number.isSafeInteger(frames)&&Number.isSafeInteger(v.entryFrame)&&v.entryFrame>=0&&
  Number.isSafeInteger(v.preparedSourceFrames)&&v.preparedSourceFrames>0&&Number.isFinite(v.durationRatio)&&v.durationRatio>=.75&&v.durationRatio<=1.33&&
  v.preparedOutputFrames===Math.round(v.preparedSourceFrames*v.durationRatio)&&
  p.timelineStartFrame===v.entryFrame&&p.sourceOffsetFrame===0&&p.sourceDurationFrames===v.preparedSourceFrames&&p.durationFrames===v.preparedOutputFrames&&p.timelineStartFrame+p.durationFrames<=frames&&!!points&&points.length>=2&&
  Math.abs(points[0]!.sourceMs)<.03&&Math.abs(points[0]!.outputMs)<.03&&
  Math.abs(points.at(-1)!.sourceMs-p.sourceDurationFrames/44.1)<.05&&Math.abs(points.at(-1)!.outputMs-p.durationFrames/44.1)<.05&&
  points.every((x,i)=>Number.isFinite(x.sourceMs)&&Number.isFinite(x.outputMs)&&Math.abs(x.outputMs-x.sourceMs*v.durationRatio)<.05&&(!i||x.sourceMs>points[i-1]!.sourceMs&&x.outputMs>points[i-1]!.outputMs))&&
  v.restartGapFrames===undefined&&v.vocalEndingGapFrames===undefined&&v.drumQuietTailGapFrames===undefined&&v.nativeBackingRestartGapFrames===undefined&&
  !v.renderMode&&!v.warpPoints&&!v.quietPhraseRotation;
}
export function validateNativeVocalPlayOnce(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals");
 const backing=plan.nativeDeepBacking?["bass","drums","other","guitar","piano"]:["bass","drums","other"];
 return plan.nativeCompleteVocalOutro===undefined&&plan.nativeVocalPlayOnce===true&&!!v&&plan.roles.length===backing.length+1&&new Set(plan.roles.map(r=>r.role)).size===backing.length+1&&
  !plan.deepVocalBalance&&!(plan.nativeDeepBacking&&plan.nativeVocalGrooveOpening)&&!plan.nativeVocalEnding&&!plan.nativeExtendedVocalEntry&&!plan.vocalRestartTiming&&!plan.nativeVocalBackingTiming&&!plan.nativeFusedVocal&&!plan.nativeVocalIntensity&&!plan.nativeLocalVocal&&
  v.sourceId!==plan.leadSourceId&&validVocalPlayOncePlacement(v,plan.durationFrames)&&
  backing.every(role=>{
   const r=plan.roles.find(r=>r.role===role),p=r?.passes[0];
   return !!r&&r.native&&r.sourceId===plan.leadSourceId&&r.vocalPlayOnce===undefined&&r.vocalCompletePassesOutro===undefined&&r.durationRatio===1&&r.pitchSemitones===0&&r.entryFrame===0&&
    r.preparedSourceFrames===plan.durationFrames&&r.preparedOutputFrames===plan.durationFrames&&r.passes.length===1&&!!p&&p.timelineStartFrame===0&&p.sourceOffsetFrame===0&&
    p.sourceDurationFrames===plan.durationFrames&&p.durationFrames===plan.durationFrames&&p.tempoMap===null&&
    !r.renderMode&&!r.warpPoints&&!r.quietPhraseRotation&&r.restartGapFrames===undefined&&r.nativeBackingRestartGapFrames===undefined&&r.vocalEndingGapFrames===undefined&&r.drumQuietTailGapFrames===undefined;
  });
}
export function chooseNativeVocalPlayOnce(plan:NativeRoleClockPlan):NativeRoleClockPlan|null{
 const v=plan.roles.find(r=>r.role==="vocals");
 if(!v||!v.passes[0]||plan.nativeVocalPitchProof)return null;
 const next:NativeRoleClockPlan={...plan,nativeVocalPlayOnce:true,roles:plan.roles.map(r=>r===v?{...r,vocalPlayOnce:true,passes:[r.passes[0]!]}:r)};
 return validateNativeVocalPlayOnce(next)?next:null;
}

/** A recommendation is tied to the exact audible-cut plan. It grants no
 * permission to delete or save a repeat. The alternate must still be planned
 * and rendered independently, including harmony and balance at its new scope. */
export type NativeVocalOutroRecommendation={kind:"audible-cut-in-partial-repeat";sourceCutFrame:number;outroFrames:number};
export function nativeVocalOutroGeometry(plan:NativeRoleClockPlan):NativeVocalOutroRecommendation|null{
 const v=plan.roles.find(r=>r.role==="vocals"),first=v?.passes[0],last=v?.passes.at(-1);
 if(!v||!first||!last||v.passes.length!==2||v.native||last.sourceOffsetFrame!==0||
  last.sourceDurationFrames<=0||last.sourceDurationFrames>=v.preparedSourceFrames||
  last.timelineStartFrame!==first.timelineStartFrame+first.durationFrames||
  last.timelineStartFrame+last.durationFrames!==plan.durationFrames||
  !chooseNativeVocalPlayOnce(plan))return null;
 const outroFrames=plan.durationFrames-first.timelineStartFrame-first.durationFrames;
 return Number.isSafeInteger(outroFrames)&&outroFrames>0&&Number.isSafeInteger(last.sourceDurationFrames)
  ?{kind:"audible-cut-in-partial-repeat",sourceCutFrame:last.sourceDurationFrames,outroFrames}:null;
}
