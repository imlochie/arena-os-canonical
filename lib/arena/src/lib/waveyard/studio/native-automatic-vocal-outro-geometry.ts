import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import {chooseNativeVocalPlayOnce,validVocalPlayOncePlacement,validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
const SR=44100;
export type Level={rmsDb:number;peakDb:number};
type OutroEvidence={vocalEndFrame:number;outroFrames:number;sourceCutFrame:number;preparedCutFrame:number;sourceEnd:Level;preparedEnd:Level;preparedCutBefore:Level;preparedCutAfter:Level;inspectedFrames:number;activeBackingFrames:number;};
export type AutomaticVocalOutroProofV1=OutroEvidence&{version:"automatic-vocal-outro-v1"};
export type AutomaticVocalOutroProofV2=OutroEvidence&{version:"automatic-vocal-complete-passes-v2";completePasses:number};
export type ShortVocalPhraseCut={startFrame:number;endFrame:number;beforeVoiced:number;afterVoiced:number};
export type ShortVocalClosureRole={role:"drums"|"bass"|"other";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;gain:number;terminalQuiet:Level};
export type AutomaticVocalOutroProofV3=Omit<OutroEvidence,"activeBackingFrames">&{
 version:"automatic-vocal-short-prefix-closure-v3";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;sourceFrames:number;preparedFrames:number;
 sourceCutBefore:Level;sourceCutAfter:Level;sourcePhrase:ShortVocalPhraseCut;preparedPhrase:ShortVocalPhraseCut;
 tonalRole:"bass"|"other";tonalActiveFrames:number;terminalQuietFrames:number;initialDrums:Level;initialTonal:Level;preTerminalTonal:Level;backing:ShortVocalClosureRole[];
};
export type AutomaticVocalOutroProof=AutomaticVocalOutroProofV1|AutomaticVocalOutroProofV2|AutomaticVocalOutroProofV3;
export const validOutroLevel=(x:Level|null|undefined)=>!!x&&Number.isFinite(x.rmsDb)&&Number.isFinite(x.peakDb)&&x.peakDb+1e-6>=x.rmsDb;
export const quietOutroLevel=(x:Level|null|undefined)=>validOutroLevel(x)&&x!.rmsDb<=-45&&x!.peakDb<=-30;
export const activeOutroLevel=(x:Level|null|undefined)=>validOutroLevel(x)&&x!.rmsDb>=-28&&x!.peakDb>=-18;
function commonProof(v:NativeRolePlacement,plan:NativeRoleClockPlan,p:AutomaticVocalOutroProofV1|AutomaticVocalOutroProofV2,end:number){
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
const hash=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
export function shortVocalPrefixGeometry(v:NativeRolePlacement,frames:number,cut:number,sourceCut:number){
 return Number.isSafeInteger(cut)&&Number.isSafeInteger(sourceCut)&&cut>=8*SR&&cut<=Math.min(20*SR,.15*frames)&&sourceCut<=.15*v.preparedSourceFrames&&cut===frames-v.entryFrame-v.preparedOutputFrames&&sourceCut===Math.ceil(cut/v.durationRatio)&&sourceCut<v.preparedSourceFrames;
}
function phraseCrosses(p:ShortVocalPhraseCut,cut:number,frames:number){return !!p&&[p.startFrame,p.endFrame,p.beforeVoiced,p.afterVoiced].every(Number.isSafeInteger)&&p.startFrame>=Math.max(0,cut-3*SR)&&p.startFrame<=cut-4410&&p.endFrame>=cut+4410&&p.endFrame<=Math.min(frames,cut+3*SR)&&p.beforeVoiced>=3&&p.afterVoiced>=3&&p.beforeVoiced<=8&&p.afterVoiced<=8;}
export function shortVocalOutroProofMatches(plan:NativeRoleClockPlan,p:AutomaticVocalOutroProofV3|undefined|null){
 const v=plan.roles.find(r=>r.role==="vocals"),end=v&&v.entryFrame+v.preparedOutputFrames;
 if(!p||p.version!=="automatic-vocal-short-prefix-closure-v3"||!v||!plan.nativeShortVocalOutro||JSON.stringify(p)!==JSON.stringify(plan.nativeShortVocalOutro)||!validateNativeVocalPlayOnce(plan)||plan.nativeDeepBacking||plan.nativeManualVocalCue||plan.nativeBackingRepeatCue||plan.nativeVocalBreakdownOpening||plan.nativeVocalGrooveOpening||v.pitchSemitones!==0||
  p.sourceId!==v.sourceId||!hash(p.sourceChecksumSha256)||p.sourceChecksumSha256!==v.sourceChecksumSha256||!hash(p.stemChecksumSha256)||p.stemChecksumSha256!==v.stemChecksumSha256||p.sourceFrames!==v.preparedSourceFrames||p.preparedFrames!==v.preparedOutputFrames||
  p.vocalEndFrame!==end||p.outroFrames!==p.preparedCutFrame||p.inspectedFrames!==p.outroFrames||!shortVocalPrefixGeometry(v,plan.durationFrames,p.preparedCutFrame,p.sourceCutFrame)||
  !quietOutroLevel(p.sourceEnd)||!quietOutroLevel(p.preparedEnd)||![p.sourceCutBefore,p.sourceCutAfter,p.preparedCutBefore,p.preparedCutAfter].every(activeOutroLevel)||!phraseCrosses(p.sourcePhrase,p.sourceCutFrame,p.sourceFrames)||!phraseCrosses(p.preparedPhrase,p.preparedCutFrame,p.preparedFrames)||
  p.terminalQuietFrames!==2*SR||!Number.isSafeInteger(p.tonalActiveFrames)||p.tonalActiveFrames<.70*p.outroFrames||p.tonalActiveFrames>p.outroFrames||!['bass','other'].includes(p.tonalRole)||
  ![p.initialDrums,p.initialTonal,p.preTerminalTonal].every(validOutroLevel)||p.initialDrums.rmsDb< -40||p.initialTonal.rmsDb< -38||p.preTerminalTonal.rmsDb< -38||!Array.isArray(p.backing)||p.backing.length!==3)return false;
 return (["drums","bass","other"] as const).every(role=>{const r=plan.roles.find(x=>x.role===role),matches=p.backing.filter(x=>x.role===role),b=matches[0];return !!r&&matches.length===1&&!!b&&b.sourceId===r.sourceId&&hash(b.sourceChecksumSha256)&&b.sourceChecksumSha256===r.sourceChecksumSha256&&hash(b.stemChecksumSha256)&&b.stemChecksumSha256===r.stemChecksumSha256&&b.gain===(plan.groupBalance?.volume[role]??1)&&Number.isFinite(b.gain)&&b.gain>=.5&&b.gain<=1&&quietOutroLevel(b.terminalQuiet);});
}
export function automaticVocalOutroProofMatches(plan:NativeRoleClockPlan,p:AutomaticVocalOutroProof|undefined|null){
 const v=plan.roles.find(r=>r.role==="vocals");if(!p||plan.nativeDeepBacking||!v||!v.passes[0])return false;
 if(p.version==="automatic-vocal-short-prefix-closure-v3")return shortVocalOutroProofMatches(plan,p);
 if(plan.nativeShortVocalOutro)return false;
 if(p.version==="automatic-vocal-outro-v1")return validateNativeVocalPlayOnce(plan)&&commonProof(v,plan,p,v.entryFrame+v.preparedOutputFrames);
 if(p.version!=="automatic-vocal-complete-passes-v2"||!plan.nativeCompleteVocalOutro||p.completePasses!==v.vocalCompletePassesOutro||
  JSON.stringify(p)!==JSON.stringify(plan.nativeCompleteVocalOutro)||!validVocalCompletePassesPlacement(v,plan.durationFrames)||!backingAndFirstComplete(plan,v))return false;
 return commonProof(v,plan,p,v.entryFrame+p.completePasses*v.preparedOutputFrames);
}
