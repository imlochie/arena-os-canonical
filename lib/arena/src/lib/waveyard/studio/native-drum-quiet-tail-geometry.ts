
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
export type DrumQuietTailLevel={rmsDb:number;peakDb:number;maxBlockRmsDb:number};
export type NativeDrumQuietTailProof={gapFrames:number;leadSourceChecksumSha256:string;leadDrumChecksumSha256:string;donorStemChecksumSha256:string;rawTail:DrumQuietTailLevel;originalDrumTail:DrumQuietTailLevel;retained:{role:"vocals"|"bass"|"other";stemChecksumSha256:string;level:DrumQuietTailLevel}[];removedRepeat:DrumQuietTailLevel};
const sha=(s:string)=>/^[a-f0-9]{64}$/i.test(s);
const finite=(l:DrumQuietTailLevel)=>l&&[l.rmsDb,l.peakDb,l.maxBlockRmsDb].every(x=>Number.isFinite(x)&&x>=-200&&x<=12);
export const isQuietDrumTail=(l:DrumQuietTailLevel)=>finite(l)&&l.rmsDb<=-50&&l.maxBlockRmsDb<=-48&&l.peakDb<=-35;
export const isAudibleRepeat=(l:DrumQuietTailLevel)=>finite(l)&&(l.peakDb> -35||l.maxBlockRmsDb> -45);
export function validDrumQuietTailPlacement(r:NativeRolePlacement,frames:number){
 const g=r.drumQuietTailGapFrames,p=r.passes[0];
 return r.role==="drums"&&!r.native&&sha(r.sourceChecksumSha256)&&sha(r.stemChecksumSha256)&&r.pitchSemitones===0&&!r.renderMode&&!r.warpPoints&&!r.restartGapFrames&&!r.vocalEndingGapFrames&&
  r.passes.length===1&&!!p&&typeof g==="number"&&Number.isSafeInteger(g)&&g>=5292&&g<=22050&&Number.isSafeInteger(frames)&&
  Number.isFinite(r.durationRatio)&&r.durationRatio>=.75&&r.durationRatio<=1.33&&r.preparedOutputFrames===Math.round(r.preparedSourceFrames*r.durationRatio)&&
  p.sourceOffsetFrame===0&&p.sourceDurationFrames===r.preparedSourceFrames&&p.durationFrames===r.preparedOutputFrames&&p.timelineStartFrame===r.entryFrame&&
  p.timelineStartFrame+p.durationFrames+g===frames&&g<p.durationFrames&&!!p.tempoMap;
}
export function validateNativeDrumQuietTailGeometry(plan:NativeRoleClockPlan){
 const proof=plan.nativeDrumQuietTail,drum=plan.roles.find(r=>r.role==="drums"),retained=plan.roles.filter(r=>r.role!=="drums");
 if(!proof||!drum||!validDrumQuietTailPlacement(drum,plan.durationFrames)||plan.roles.length!==4||retained.length!==3||
    Object.keys(plan).some(k=>!["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles","nativeDrumEntry","nativeDrumQuietTail"].includes(k))||
    !sha(proof.leadSourceChecksumSha256)||!sha(proof.leadDrumChecksumSha256)||!sha(proof.donorStemChecksumSha256)||proof.donorStemChecksumSha256!==drum.stemChecksumSha256||
    drum.sourceId===plan.leadSourceId||proof.leadSourceChecksumSha256===drum.sourceChecksumSha256||proof.gapFrames!==drum.drumQuietTailGapFrames||!isQuietDrumTail(proof.rawTail)||!isQuietDrumTail(proof.originalDrumTail)||
    !isAudibleRepeat(proof.removedRepeat)||proof.removedRepeat.rmsDb-proof.originalDrumTail.rmsDb<12||proof.removedRepeat.rmsDb-proof.rawTail.rmsDb<12||
    proof.retained.length!==3||new Set(proof.retained.map(r=>r.role)).size!==3)return false;
 return ["vocals","bass","other"].every(role=>{
  const r=retained.find(x=>x.role===role),w=proof.retained.find(x=>x.role===role),p=r?.passes[0];
  return !!r&&!!w&&!!p&&r.native&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===proof.leadSourceChecksumSha256&&r.stemChecksumSha256===w.stemChecksumSha256&&
   sha(w.stemChecksumSha256)&&r.passes.length===1&&r.entryFrame===0&&r.durationRatio===1&&r.pitchSemitones===0&&!r.renderMode&&!r.warpPoints&&!r.restartGapFrames&&!r.nativeBackingRestartGapFrames&&!r.drumQuietTailGapFrames&&
   r.preparedSourceFrames===plan.durationFrames&&r.preparedOutputFrames===plan.durationFrames&&p.timelineStartFrame===0&&p.sourceOffsetFrame===0&&p.durationFrames===plan.durationFrames&&p.sourceDurationFrames===plan.durationFrames&&p.tempoMap===null&&isQuietDrumTail(w.level);
 });
}
