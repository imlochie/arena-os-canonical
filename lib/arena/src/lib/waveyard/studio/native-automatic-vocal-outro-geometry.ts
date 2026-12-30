import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import {chooseNativeVocalPlayOnce,validVocalPlayOncePlacement,validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
const SR=44100;
export type Level={rmsDb:number;peakDb:number};
type OutroEvidence={vocalEndFrame:number;outroFrames:number;sourceCutFrame:number;preparedCutFrame:number;sourceEnd:Level;preparedEnd:Level;preparedCutBefore:Level;preparedCutAfter:Level;inspectedFrames:number;activeBackingFrames:number;};
export type AutomaticVocalOutroProofV1=OutroEvidence&{version:"automatic-vocal-outro-v1"};
export type AutomaticVocalOutroProofV2=OutroEvidence&{version:"automatic-vocal-complete-passes-v2";completePasses:number};
export type AutomaticVocalOutroProof=AutomaticVocalOutroProofV1|AutomaticVocalOutroProofV2;
export const validOutroLevel=(x:Level|null|undefined)=>!!x&&Number.isFinite(x.rmsDb)&&Number.isFinite(x.peakDb)&&x.peakDb+1e-6>=x.rmsDb;
export const quietOutroLevel=(x:Level|null|undefined)=>validOutroLevel(x)&&x!.rmsDb<=-45&&x!.peakDb<=-30;
export const activeOutroLevel=(x:Level|null|undefined)=>validOutroLevel(x)&&x!.rmsDb>=-28&&x!.peakDb>=-18;
function commonProof(v:NativeRolePlacement,plan:NativeRoleClockPlan,p:AutomaticVocalOutroProof,end:number){
 return [p.vocalEndFrame,p.outroFrames,p.sourceCutFrame,p.preparedCutFrame,p.inspectedFrames,p.activeBackingFrames].every(x=>Number.isSafeInteger(x)&&x>0)&&
 p.vocalEndFrame===end&&p.outroFrames===plan.durationFrames-end&&p.preparedCutFrame===p.outroFrames&&
 p.sourceCutFrame===Math.ceil(p.preparedCutFrame/v.durationRatio)&&p.sourceCutFrame<v.preparedSourceFrames&&
 p.outroFrames>=8*SR&&p.outroFrames<=Math.min(60*SR,plan.durationFrames*.30)&&p.inspectedFrames===p.outroFrames&&p.activeBackingFrames<=p.inspectedFrames&&p.activeBackingFrames>=.70*p.inspectedFrames&&
 quietOutroLevel(p.sourceEnd)&&quietOutroLevel(p.preparedEnd)&&activeOutroLevel(p.preparedCutBefore)&&activeOutroLevel(p.preparedCutAfter);
}
/** Each retained pass has the exact full original source, unchanged affine
 * preparation, no gaps, and the same start geometry. No new pass or crop. */
export function validVocalCompletePassesPlacement(v:NativeRolePlacement,frames:number){
 const count=v.vocalCompletePassesOutro;
 if(!Number.isSafeInteger(count)||count!<2||count!>7||v.passes.length!==count||v.vocalPlayOnce!==undefined)return false;
 const end=v.entryFrame+count!*v.preparedOutputFrames,tail=frames-end;
 if(!Number.isSafeInteger(end)||tail<8*SR||tail>Math.min(60*SR,frames*.30)||tail>=v.preparedOutputFrames)return false;
 return v.passes.every((pass,i)=>pass.timelineStartFrame===v.entryFrame+i*v.preparedOutputFrames&&
  validVocalPlayOncePlacement({...v,vocalCompletePassesOutro:undefined,vocalPlayOnce:true,entryFrame:pass.timelineStartFrame,passes:[pass]},frames));
}
function backingAndFirstComplete(plan:NativeRoleClockPlan,v:NativeRolePlacement){
 const base={...plan,nativeCompleteVocalOutro:undefined,roles:plan.roles.map(r=>r===v?{...r,vocalCompletePassesOutro:undefined}:r)};
 return !plan.nativeDeepBacking&&!plan.nativeVocalPlayOnce&&!plan.nativeManualVocalCue&&!plan.nativeBackingRepeatCue&&!plan.nativeVocalGrooveOpening&&!plan.nativeVocalBreakdownOpening&&
  !!chooseNativeVocalPlayOnce(base);
}
/** Original repeat geometry only. The last incomplete prefix is the sole
 * material that may be dropped; pre-existing complete repetitions remain. */
export function completeVocalOutroCandidate(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals"),last=v?.passes.at(-1);
 if(!v||!last||plan.nativeCompleteVocalOutro||v.vocalCompletePassesOutro!==undefined||v.passes.length<3||v.passes.length>8||!backingAndFirstComplete(plan,v)||
  last.sourceOffsetFrame!==0||last.sourceDurationFrames<=0||last.sourceDurationFrames>=v.preparedSourceFrames||
  last.sourceDurationFrames!==Math.ceil(last.durationFrames/v.durationRatio)||last.timelineStartFrame+last.durationFrames!==plan.durationFrames)return null;
 const completePasses=v.passes.length-1,role={...v,vocalCompletePassesOutro:completePasses,passes:v.passes.slice(0,-1)};
 if(!validVocalCompletePassesPlacement(role,plan.durationFrames)||last.timelineStartFrame!==role.entryFrame+completePasses*role.preparedOutputFrames)return null;
 return {plan:{...plan,roles:plan.roles.map(r=>r===v?role:r)},completePasses,outroFrames:last.durationFrames,sourceCutFrame:last.sourceDurationFrames};
}
export function automaticVocalOutroProofMatches(plan:NativeRoleClockPlan,p:AutomaticVocalOutroProof|undefined|null){
 const v=plan.roles.find(r=>r.role==="vocals");if(!p||plan.nativeDeepBacking||!v||!v.passes[0])return false;
 if(p.version==="automatic-vocal-outro-v1")return validateNativeVocalPlayOnce(plan)&&commonProof(v,plan,p,v.entryFrame+v.preparedOutputFrames);
 if(p.version!=="automatic-vocal-complete-passes-v2"||!plan.nativeCompleteVocalOutro||p.completePasses!==v.vocalCompletePassesOutro||
  JSON.stringify(p)!==JSON.stringify(plan.nativeCompleteVocalOutro)||!validVocalCompletePassesPlacement(v,plan.durationFrames)||!backingAndFirstComplete(plan,v))return false;
 return commonProof(v,plan,p,v.entryFrame+p.completePasses*v.preparedOutputFrames);
}
