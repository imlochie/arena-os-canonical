import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {measurePreparedVocalTiming} from "./native-vocal-source-timing";
import type {measureNativeMappedVocalPitch} from "./native-vocal-mapped-pitch";
import type {measureDeliveryPauseTone} from "./delivery-pause-tone";
export const VOCAL_INTENSITY_CLOCK_MODE="vocal-intensity-clock-v1" as const;
export const vocalIntensityClockEligible=(ratio:number,pitch:number)=>Number.isFinite(ratio)&&ratio>=.85&&ratio<=1.2&&ratio!==1&&pitch===0;
type Quarter=NonNullable<ReturnType<typeof measurePreparedVocalTiming>>["quarters"][number];
type Tone=NonNullable<ReturnType<typeof measureDeliveryPauseTone>>;
type Pitch=NonNullable<ReturnType<typeof measureNativeMappedVocalPitch>>;
export type NativeVocalIntensityProof={
 version:typeof VOCAL_INTENSITY_CLOCK_MODE;sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;
 sourceFrames:number;preparedFrames:number;ratio:number;
 baselineTiming:Quarter[];candidateTiming:Quarter[];sourceGaps:number;beforePreservedGaps:number;afterPreservedGaps:number;lostPreviouslyPreservedGaps:number;
 tone:Tone;pitch:Pitch;
};
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
const integer=(x:unknown,min=0):x is number=>Number.isSafeInteger(x)&&Number(x)>=min;
const sha=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const acceptedQuarter=(x:Quarter)=>x&&integer(x.sourceEvents,12)&&integer(x.matched)&&x.matched<=x.sourceEvents&&integer(x.ambiguous)&&integer(x.unmatched)&&x.ambiguous+x.unmatched+x.matched===x.sourceEvents&&x.absoluteLagP90Ms!==null&&finite(x.absoluteLagP90Ms)&&x.absoluteLagP90Ms>=0&&integer(x.largeLagEvents)&&x.largeLagEvents<=x.matched;
export function vocalIntensityProofAccepted(p:NativeVocalIntensityProof|null|undefined):boolean{
 if(!p||p.version!==VOCAL_INTENSITY_CLOCK_MODE||!p.sourceId||!sha(p.sourceChecksumSha256)||!sha(p.stemChecksumSha256)||!vocalIntensityClockEligible(p.ratio,0)||
 !integer(p.sourceFrames,44100*45)||p.sourceFrames>44100*300||p.preparedFrames!==Math.round(p.sourceFrames*p.ratio)||
 !Array.isArray(p.baselineTiming)||!Array.isArray(p.candidateTiming)||p.baselineTiming.length!==4||p.candidateTiming.length!==4||
 !p.baselineTiming.every(acceptedQuarter)||!p.candidateTiming.every(acceptedQuarter))return false;
 const oneWin=p.baselineTiming.filter((q,i)=>q.absoluteLagP90Ms!-p.candidateTiming[i]!.absoluteLagP90Ms!>=10).length;
 if(oneWin<2||p.candidateTiming.some((q,i)=>{const b=p.baselineTiming[i]!;return q.sourceEvents!==b.sourceEvents||q.matched<Math.max(b.matched,.85*q.sourceEvents)||q.absoluteLagP90Ms!>Math.min(20,b.absoluteLagP90Ms!+3)||q.largeLagEvents>b.largeLagEvents;}))return false;
 if(!integer(p.sourceGaps,4)||!integer(p.beforePreservedGaps)||!integer(p.afterPreservedGaps)||p.afterPreservedGaps<Math.max(p.beforePreservedGaps,.8*p.sourceGaps)||p.afterPreservedGaps>p.sourceGaps||p.lostPreviouslyPreservedGaps!==0)return false;
 if(!Array.isArray(p.tone)||p.tone.length!==4||!p.tone.every(row=>Array.isArray(row)&&row.length===2&&row.some(q=>integer(q.active,8))&&row.every(q=>q&&integer(q.active)&&integer(q.stable)&&q.stable<=q.active&&
  (q.active===0||q.active>=8&&finite(q.baselineLevelP90Db)&&finite(q.candidateLevelP90Db)&&q.candidateLevelP90Db<=Math.max(2.5,q.baselineLevelP90Db+.75))&&
  (q.stable<6||finite(q.candidateCosineP10)&&finite(q.baselineCosineP10)&&finite(q.candidatePeakShareP10)&&finite(q.baselinePeakShareP10)&&q.candidateCosineP10>=.85&&q.candidateCosineP10>=q.baselineCosineP10-.05&&q.candidatePeakShareP10>=.8&&q.candidatePeakShareP10>=q.baselinePeakShareP10-.05))))return false;
 return Array.isArray(p.pitch)&&p.pitch.length===4&&p.pitch.every(r=>r&&integer(r.eligible,18)&&integer(r.beforeMatched)&&integer(r.afterMatched)&&integer(r.lost)&&r.beforeMatched<=r.eligible&&r.afterMatched<=r.eligible&&r.afterMatched>=Math.max(r.beforeMatched,.85*r.eligible)&&r.lost<=Math.max(1,r.eligible*.03)&&finite(r.beforeP90Semitones)&&finite(r.afterP90Semitones)&&finite(r.afterMedianSemitones)&&r.afterP90Semitones<=Math.min(.65,Math.max(.3,r.beforeP90Semitones+.1))&&r.afterMedianSemitones<=.25);
}
export function vocalIntensityPlacement(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals");
 if(!v||v.native||v.sourceId===plan.leadSourceId||plan.roles.length!==(plan.nativeDeepBacking?6:4)||plan.roles.map(r=>r.role).sort().join(",")!==(plan.nativeDeepBacking?"bass,drums,guitar,other,piano,vocals":"bass,drums,other,vocals")||
 plan.roles.some(r=>r!==v&&(!r.native||r.sourceId!==plan.leadSourceId||r.pitchSemitones!==0||r.durationRatio!==1||r.renderMode!==undefined||r.nativeBackingRestartGapFrames!==undefined))||
 plan.nativeVocalPlayOnce||plan.groupBalance||plan.deepVocalBalance||plan.nativeFusedVocal||plan.nativeVocalPitchProof||plan.nativeExtendedVocalEntry||plan.nativeVocalEnding||plan.nativeVocalBackingTiming||plan.nativeBackingRestart||plan.crossPulse||plan.nativeMeterAlias||
 v.restartGapFrames!==undefined||v.vocalEndingGapFrames!==undefined||v.warpPoints!==undefined||v.preparedSourceFrames<44100*45||v.preparedSourceFrames>44100*300||v.passes.length!==1||!vocalIntensityClockEligible(v.durationRatio,v.pitchSemitones)||
 v.passes[0]!.sourceOffsetFrame!==0||v.passes[0]!.sourceDurationFrames!==v.preparedSourceFrames||v.passes[0]!.durationFrames!==v.preparedOutputFrames||v.passes[0]!.timelineStartFrame!==v.entryFrame||v.entryFrame+v.preparedOutputFrames!==plan.durationFrames)return null;
 return v;
}
export function validateNativeVocalIntensityPlan(plan:NativeRoleClockPlan){
 const v=vocalIntensityPlacement(plan),p=plan.nativeVocalIntensity;
 return !!v&&!!p&&v.renderMode===VOCAL_INTENSITY_CLOCK_MODE&&v.sourceId===p.sourceId&&v.sourceChecksumSha256===p.sourceChecksumSha256&&v.stemChecksumSha256===p.stemChecksumSha256&&v.preparedSourceFrames===p.sourceFrames&&v.preparedOutputFrames===p.preparedFrames&&v.durationRatio===p.ratio&&vocalIntensityProofAccepted(p);
}
