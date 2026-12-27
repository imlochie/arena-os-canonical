import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
export const FUSED_VOCAL_RENDER_MODE="fused-vocal-v1" as const;
export function fusedVocalTransformEligible(ratio:number,pitch:number){
 const combined=ratio*2**(pitch/12);
 return Number.isFinite(ratio)&&ratio>=.75&&ratio<=1.33&&Math.abs(ratio-1)>.005&&Number.isInteger(pitch)&&pitch!==0&&Math.abs(pitch)<=4&&combined>=.8&&combined<=1.33;
}
type QuarterTiming={sourceEvents:number;matched:number;ambiguous:number;unmatched:number;absoluteLagP90Ms:number|null;largeLagEvents:number};
type PitchQuarter={n:number;stable:number;median:number;exact:number};
type SpectrumQuarter={count:number;expectedMedian:number|null;expectedP10:number|null;wrongSupport:number;expectedSupport:number};
export type FusedVocalEvidence={
 version:typeof FUSED_VOCAL_RENDER_MODE;sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;
 sourceFrames:number;preparedFrames:number;ratio:number;pitch:number;
 baselineTiming:QuarterTiming[];candidateTiming:QuarterTiming[];
 baselinePitch:PitchQuarter[];candidatePitch:PitchQuarter[];
 baselineSpectrum:SpectrumQuarter[];candidateSpectrum:SpectrumQuarter[];
 sourceGaps:number;baselinePreservedGaps:number;candidatePreservedGaps:number;
 activeWindows:number;quietWindows:number;quietViolations:number;levelDeltaP90Db:number;stereoDeltaP90:number;baselineSourceLevelP90Db:number;candidateSourceLevelP90Db:number;
};
function finite(x:unknown):x is number{return typeof x==="number"&&Number.isFinite(x);}
function integer(x:unknown):x is number{return typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;}
export function fusedVocalEvidenceAccepted(p:FusedVocalEvidence|null):p is FusedVocalEvidence{
 if(!p||p.version!==FUSED_VOCAL_RENDER_MODE||!fusedVocalTransformEligible(p.ratio,p.pitch)||!integer(p.sourceFrames)||p.sourceFrames<44100*45||p.sourceFrames>44100*480||p.preparedFrames!==Math.round(p.sourceFrames*p.ratio)||
  !/^[a-f0-9]{64}$/i.test(p.sourceChecksumSha256)||!/^[a-f0-9]{64}$/i.test(p.stemChecksumSha256)||!p.sourceId||
  ![p.baselineTiming,p.candidateTiming,p.baselinePitch,p.candidatePitch,p.baselineSpectrum,p.candidateSpectrum].every(a=>Array.isArray(a)&&a.length===4)||
  !integer(p.sourceGaps)||!integer(p.baselinePreservedGaps)||p.baselinePreservedGaps>p.sourceGaps||p.candidatePreservedGaps!==p.sourceGaps||
  !integer(p.activeWindows)||p.activeWindows<100||!integer(p.quietWindows)||p.quietWindows<10||p.quietViolations!==0||
  ![p.levelDeltaP90Db,p.stereoDeltaP90,p.baselineSourceLevelP90Db,p.candidateSourceLevelP90Db].every(x=>finite(x)&&x>=0)||
  p.levelDeltaP90Db>1.5||p.stereoDeltaP90>.1||p.candidateSourceLevelP90Db>p.baselineSourceLevelP90Db+.1)return false;
 let improved=0,largeBaseline=0,spectrumImprovement=0;
 for(let i=0;i<4;i++){
  const a=p.baselineTiming[i]!,b=p.candidateTiming[i]!,ap=p.baselinePitch[i]!,bp=p.candidatePitch[i]!,as=p.baselineSpectrum[i]!,bs=p.candidateSpectrum[i]!;
  if(![a,b].every(q=>q&&integer(q.sourceEvents)&&q.sourceEvents>=12&&integer(q.matched)&&integer(q.ambiguous)&&integer(q.unmatched)&&q.sourceEvents===q.matched+q.ambiguous+q.unmatched&&q.matched>=.85*q.sourceEvents&&finite(q.absoluteLagP90Ms)&&q.absoluteLagP90Ms>=0&&integer(q.largeLagEvents)&&q.largeLagEvents<=q.matched)||
   a.sourceEvents!==b.sourceEvents||b.matched<a.matched||b.largeLagEvents>a.largeLagEvents||b.absoluteLagP90Ms!>Math.min(30,a.absoluteLagP90Ms!+1))return false;
  if(a.absoluteLagP90Ms!>=25)largeBaseline++;if(a.absoluteLagP90Ms!-b.absoluteLagP90Ms!>=4.9)improved++;
  if(![ap,bp].every(q=>q&&integer(q.n)&&integer(q.stable)&&q.stable>=30&&q.n>=30&&q.n<=q.stable&&q.n>=.7*q.stable&&q.median===p.pitch&&finite(q.exact)&&q.exact>=.8&&q.exact<=1)||ap.stable!==bp.stable||bp.exact<ap.exact-.025)return false;
  if(![as,bs].every(q=>q&&integer(q.count)&&q.count>=12&&integer(q.expectedSupport)&&integer(q.wrongSupport)&&q.expectedSupport+q.wrongSupport<=q.count&&finite(q.expectedMedian)&&finite(q.expectedP10)&&q.expectedMedian>=0&&q.expectedMedian<=1&&q.expectedP10>=0&&q.expectedP10<=q.expectedMedian)||
   as.count!==bs.count||bs.wrongSupport!==0||bs.expectedSupport<as.expectedSupport||bs.expectedSupport<.8*bs.count||bs.expectedMedian!<as.expectedMedian!-.01||bs.expectedP10!<as.expectedP10!-.01)return false;
  spectrumImprovement+=bs.expectedSupport-as.expectedSupport;
 }
 return largeBaseline>=1&&improved>=2&&spectrumImprovement>=1;
}
/** Narrow first rollout: one complete incoming singer, all five original
 * accompaniment lanes, no previously calculated dynamic balance. */
export function fusedVocalPlacement(plan:NativeRoleClockPlan):NativeRolePlacement|null{
 const v=plan.roles.find(r=>r.role==="vocals"),h=plan.nativeDeepHarmony;
 if(!v||!plan.nativeDeepBacking||plan.roles.length!==6||new Set(plan.roles.map(r=>r.role)).size!==6||!["vocals","drums","bass","other","guitar","piano"].every(role=>plan.roles.some(r=>r.role===role))||plan.groupBalance||plan.deepVocalBalance||plan.nativeVocalPitchProof||v.native||v.sourceId===plan.leadSourceId||v.warpPoints!==undefined||
  v.renderMode!==undefined&&v.renderMode!==FUSED_VOCAL_RENDER_MODE||!fusedVocalTransformEligible(v.durationRatio,v.pitchSemitones)||h?.status!=="measured"||h.pitchSemitones!==v.pitchSemitones||
  v.passes.length!==1||v.passes[0]!.sourceOffsetFrame!==0||v.passes[0]!.sourceDurationFrames!==v.preparedSourceFrames||v.passes[0]!.durationFrames!==v.preparedOutputFrames||
  v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio)||plan.roles.some(r=>r!==v&&(!r.native||r.sourceId!==plan.leadSourceId||r.renderMode!==undefined)))return null;
 return v;
}
export function validateFusedVocalPlan(plan:NativeRoleClockPlan){
 const v=fusedVocalPlacement(plan),p=plan.nativeFusedVocal;
 return !!v&&!!p&&v.renderMode===FUSED_VOCAL_RENDER_MODE&&fusedVocalEvidenceAccepted(p)&&p.sourceId===v.sourceId&&p.sourceChecksumSha256===v.sourceChecksumSha256&&p.stemChecksumSha256===v.stemChecksumSha256&&p.sourceFrames===v.preparedSourceFrames&&p.preparedFrames===v.preparedOutputFrames&&p.ratio===v.durationRatio&&p.pitch===v.pitchSemitones&&plan.nativeDeepHarmony?.renderCheck?.frames===p.preparedFrames&&JSON.stringify(plan.nativeDeepHarmony.renderCheck.quarters)===JSON.stringify(p.candidatePitch);
}
