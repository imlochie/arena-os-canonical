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
