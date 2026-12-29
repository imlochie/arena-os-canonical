import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
const SR=44100;
export type Level={rmsDb:number;peakDb:number};
export type AutomaticVocalOutroProof={version:"automatic-vocal-outro-v1";vocalEndFrame:number;outroFrames:number;sourceCutFrame:number;preparedCutFrame:number;sourceEnd:Level;preparedEnd:Level;preparedCutBefore:Level;preparedCutAfter:Level;inspectedFrames:number;activeBackingFrames:number;};
export const validOutroLevel=(x:Level|null|undefined)=>!!x&&Number.isFinite(x.rmsDb)&&Number.isFinite(x.peakDb)&&x.peakDb+1e-6>=x.rmsDb;
export const quietOutroLevel=(x:Level|null|undefined)=>validOutroLevel(x)&&x!.rmsDb<=-45&&x!.peakDb<=-30;
export const activeOutroLevel=(x:Level|null|undefined)=>validOutroLevel(x)&&x!.rmsDb>=-28&&x!.peakDb>=-18;
export function automaticVocalOutroProofMatches(plan:NativeRoleClockPlan,p:AutomaticVocalOutroProof|undefined|null){
 const v=plan.roles.find(r=>r.role==="vocals"),first=v?.passes[0];if(!p||p.version!=="automatic-vocal-outro-v1"||plan.nativeDeepBacking||!validateNativeVocalPlayOnce(plan)||!v||!first)return false;
 const end=v.entryFrame+v.preparedOutputFrames;
 return [p.vocalEndFrame,p.outroFrames,p.sourceCutFrame,p.preparedCutFrame,p.inspectedFrames,p.activeBackingFrames].every(x=>Number.isSafeInteger(x)&&x>0)&&
 p.vocalEndFrame===end&&p.outroFrames===plan.durationFrames-end&&p.preparedCutFrame===p.outroFrames&&
 p.sourceCutFrame===Math.ceil(p.preparedCutFrame/v.durationRatio)&&p.sourceCutFrame<v.preparedSourceFrames&&
 p.outroFrames>=8*SR&&p.outroFrames<=Math.min(60*SR,plan.durationFrames*.30)&&p.inspectedFrames===p.outroFrames&&p.activeBackingFrames<=p.inspectedFrames&&p.activeBackingFrames>=.70*p.inspectedFrames&&
 quietOutroLevel(p.sourceEnd)&&quietOutroLevel(p.preparedEnd)&&activeOutroLevel(p.preparedCutBefore)&&activeOutroLevel(p.preparedCutAfter);
}
