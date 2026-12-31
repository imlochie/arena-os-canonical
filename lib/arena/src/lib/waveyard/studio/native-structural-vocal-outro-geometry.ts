import type {NativeRoleClockPlan,NativeRolePlacement,NativeRolePass} from "./native-lead-role-clock";
import type {PersistedClipTempoMap} from "./local-tempo-map";
import {compatibleVocalEndingBalance} from "./native-vocal-ending-geometry";
const SR=44100,sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export type StructuralVocalBoundary={rmsDb:number;peakDb:number;voiced:number;attacks:number};
type StructuralVocalOutroEvidence={sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;sourceFrames:number;preparedFrames:number;durationRatio:number;entryFrame:number;oldPreparedCutFrame:number;oldSourceCutFrame:number;preparedCutFrame:number;sourceCutFrame:number;tailFrames:number;activeBackingFrames:number;sourceBoundary:StructuralVocalBoundary;preparedBoundary:StructuralVocalBoundary};
export type StructuralVocalOutroProof=StructuralVocalOutroEvidence&(
 {version:"structural-vocal-outro-v1";backingGain?:never}|
 {version:"structural-vocal-outro-v2";backingGain:number});
/** The old unity receipt is unchanged. The new scope is only an existing
 * fixed matched native D/B/O group attenuation, not an edited or invented
 * mixer setting. All three retained source roles share one exact gain. */
export function structuralVocalOutroBackingGain(plan:NativeRoleClockPlan):number|null{
 if(!plan||!Array.isArray(plan.roles)||plan.groupBalance&&(!plan.groupBalance.volume||typeof plan.groupBalance.volume!=="object"))return null;
 if(compatibleVocalEndingBalance(plan))return 1;
 const g=plan.groupBalance,v=plan.roles.find(r=>r.role==="vocals");
 if(!v||!g||g.status!=="applied"||g.anchorSourceId!==v.sourceId
  ||!Array.isArray(g.fittedRoles)||g.fittedRoles.length!==3||!["drums","bass","other"].every(role=>g.fittedRoles.includes(role as "drums"|"bass"|"other"))
  ||!g.volume||Object.keys(g.volume).length!==4||g.volume.vocals!==1
  ||!Number.isFinite(g.appliedDifferenceDb)||g.appliedDifferenceDb< -6||g.appliedDifferenceDb>=0)return null;
 const gain=Math.round(10**(g.appliedDifferenceDb/20)*1e6)/1e6;
 return Number.isFinite(gain)&&gain>=.5&&gain<1&&g.volume.drums===gain&&g.volume.bass===gain&&g.volume.other===gain?gain:null;
}
const positive=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
const noTransforms=(r:NativeRolePlacement)=>!r.renderMode&&!r.warpPoints&&!r.quietPhraseRotation&&r.restartGapFrames===undefined&&r.vocalEndingGapFrames===undefined&&r.vocalPlayOnce===undefined&&r.vocalCompletePassesOutro===undefined&&r.drumQuietTailGapFrames===undefined&&r.nativeBackingRestartGapFrames===undefined&&r.nativeRepeatStartFrame===undefined;
const allowedPlan=new Set(["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles","groupBalance","nativeStructuralVocalOutro"]);
const validAffine=(pass:NativeRolePass,ratio:number)=>{
 const p=pass.tempoMap?.points;return !!p&&p.length>=2&&p.length<=20000&&Math.abs(p[0]!.sourceMs)<.03&&Math.abs(p[0]!.outputMs)<.03&&
 Math.abs(p.at(-1)!.sourceMs-pass.sourceDurationFrames/44.1)<.05&&Math.abs(p.at(-1)!.outputMs-pass.durationFrames/44.1)<.05&&
 p.every((x,i)=>Number.isFinite(x.sourceMs)&&Number.isFinite(x.outputMs)&&Math.abs(x.outputMs-x.sourceMs*ratio)<.05&&(!i||x.sourceMs>p[i-1]!.sourceMs&&x.outputMs>p[i-1]!.outputMs));
};
export function structuralVocalOutroGeometry(plan:NativeRoleClockPlan){
 if(!plan||!Array.isArray(plan.roles)||plan.roles.length!==4||Object.keys(plan).some(k=>!allowedPlan.has(k)&&(plan as unknown as Record<string,unknown>)[k]!==undefined)||!positive(plan.durationFrames)||plan.durationFrames>SR*300||!Number.isFinite(plan.masterBpm)||plan.masterBpm<=0)return null;
 const backingGain=structuralVocalOutroBackingGain(plan);if(backingGain===null)return null;
 const v=plan.roles.find(r=>r.role==="vocals"),backing=["drums","bass","other"].map(role=>plan.roles.find(r=>r.role===role));
 if(!v||!backing.every(Boolean)||v.native||v.sourceId===plan.leadSourceId||!sha(v.sourceChecksumSha256)||!sha(v.stemChecksumSha256)||!positive(v.preparedSourceFrames)||!positive(v.preparedOutputFrames)||
 v.preparedSourceFrames<SR*45||v.preparedSourceFrames>SR*300||!Number.isSafeInteger(v.entryFrame)||v.entryFrame<0||!Number.isFinite(v.durationRatio)||v.durationRatio<.75||v.durationRatio>1.33||v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio)||v.pitchSemitones!==0||!noTransforms(v)||v.passes.length!==2)return null;
 const [first,last]=v.passes;if(!first||!last||first.timelineStartFrame!==v.entryFrame||first.sourceOffsetFrame!==0||first.sourceDurationFrames!==v.preparedSourceFrames||first.durationFrames!==v.preparedOutputFrames||!validAffine(first,v.durationRatio)||
 last.timelineStartFrame!==first.timelineStartFrame+first.durationFrames||last.sourceOffsetFrame!==0||!positive(last.durationFrames)||last.durationFrames<SR*8||last.durationFrames>=v.preparedOutputFrames||last.sourceDurationFrames!==Math.ceil(last.durationFrames/v.durationRatio)||!validAffine(last,v.durationRatio))return null;
 if(backing.some(r=>!r?.native||r.sourceId!==plan.leadSourceId||!sha(r.sourceChecksumSha256)||!sha(r.stemChecksumSha256)||!noTransforms(r)||r.vocalStructuralOutroGapFrames!==undefined||r.pitchSemitones!==0||r.durationRatio!==1||r.entryFrame!==0||r.preparedSourceFrames!==plan.durationFrames||r.preparedOutputFrames!==plan.durationFrames||r.passes.length!==1||
  r.passes[0]?.timelineStartFrame!==0||r.passes[0]?.sourceOffsetFrame!==0||r.passes[0]?.sourceDurationFrames!==plan.durationFrames||r.passes[0]?.durationFrames!==plan.durationFrames||r.passes[0]?.tempoMap!==null))return null;
 const oldCut=plan.durationFrames-last.timelineStartFrame;
 if(!positive(oldCut)||oldCut>=v.preparedOutputFrames)return null;
 return {v,first,last,backing:backing as NativeRolePlacement[],oldCut,oldSourceCut:Math.ceil(oldCut/v.durationRatio),backingGain};
}
const quiet=(x:StructuralVocalBoundary|undefined)=>!!x&&Number.isFinite(x.rmsDb)&&Number.isFinite(x.peakDb)&&x.peakDb>=x.rmsDb-1e-6&&x.rmsDb<=-38&&x.peakDb<=-25&&x.voiced===0&&x.attacks===0;
export function validateStructuralVocalOutro(plan:NativeRoleClockPlan):boolean{
 const g=structuralVocalOutroGeometry(plan),p=plan?.nativeStructuralVocalOutro;if(!g||!p||!(p.version==="structural-vocal-outro-v1"?g.backingGain===1&&p.backingGain===undefined:p.version==="structural-vocal-outro-v2"&&g.backingGain<1&&p.backingGain===g.backingGain))return false;
 const {v,last,oldCut,oldSourceCut}=g,tail=plan.durationFrames-last.timelineStartFrame-last.durationFrames;
 return positive(tail)&&tail>=8*SR&&tail<=Math.min(60*SR,plan.durationFrames*.30)&&v.vocalStructuralOutroGapFrames===tail&&
  p.sourceId===v.sourceId&&p.sourceChecksumSha256===v.sourceChecksumSha256&&p.stemChecksumSha256===v.stemChecksumSha256&&p.sourceFrames===v.preparedSourceFrames&&p.preparedFrames===v.preparedOutputFrames&&p.durationRatio===v.durationRatio&&p.entryFrame===v.entryFrame&&
  p.oldPreparedCutFrame===oldCut&&p.oldSourceCutFrame===oldSourceCut&&p.preparedCutFrame===last.durationFrames&&p.sourceCutFrame===last.sourceDurationFrames&&p.tailFrames===tail&&
  positive(p.activeBackingFrames)&&p.activeBackingFrames>=tail*.7&&p.activeBackingFrames<=tail&&quiet(p.sourceBoundary)&&quiet(p.preparedBoundary);
}
/** The exact initial snapshot's five clip maps preserve the structural crop.
 * Markers are required on every still-live original clip; removal or mutation
 * cannot quietly fall back to a continuous/native tempo renderer. */
export function structuralOutroSavedMapsMatch(plan:NativeRoleClockPlan,hash:string,ids:readonly string[],maps:readonly PersistedClipTempoMap[],liveIds:ReadonlySet<string>){
 if(!validateStructuralVocalOutro(plan)||!sha(hash)||ids.length!==5||new Set(ids).size!==5||ids.some(x=>typeof x!=="string"||!x))return false;
 const expected=plan.roles.flatMap(r=>r.passes.map(pass=>({r,pass})));
 if(expected.length!==5)return false;
 const seen=new Set<number>();
 for(const m of maps){
  const mark=m.preparedRole?.structuralVocalOutroSha256;if(!ids.includes(m.clipId)){if(mark!==undefined)return false;continue;}
  if(mark!==hash)return false;
  const p=m.preparedRole!,idx=expected.findIndex(({r,pass})=>m.sourceAssetId===r.sourceId&&m.sourceChecksumSha256===r.sourceChecksumSha256&&m.stemChecksumSha256===r.stemChecksumSha256&&
   p.sourceFrames===r.preparedSourceFrames&&p.preparedFrames===r.preparedOutputFrames&&p.timelineStartFrame===pass.timelineStartFrame&&p.clipFrames===pass.durationFrames&&p.pitchSemitones===r.pitchSemitones&&
   m.uniformStretchRatio===r.durationRatio&&p.taper===!r.native&&!p.renderMode&&!p.warpPoints&&!p.quietPhraseRotation&&!p.draftSlice&&!p.keptReplay&&!p.selectedVocalQuietReplay&&p.nativeRepeatStartFrame===undefined);
  if(idx<0||seen.has(idx))return false;seen.add(idx);
 }
 return ids.filter(id=>liveIds.has(id)).every(id=>maps.some(m=>m.clipId===id));
}
