import {validateNativeMelodicPairRepeat} from "./native-melodic-pair-repeat-geometry";
import {nativeTripletMelodicGroupGrid} from "./native-melodic-triplet-restart";
import {detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {measureNativePhaseTransfer,type PhaseTransferReport} from "./native-role-phase-transfer";
import {validateNativeMelodicRestartPlan,nativeMelodicRestartGrid} from "./native-melodic-restart";
import {prepareWholeRoleSource,bassSourceEnvelopeEligible} from "./local-tempo-map";
import {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
import {verifyPreparedMelodicGroupPitch} from "./native-melodic-group-harmony";
import {protectedSpectralClockStretch} from "../elastic-spectral-clock";
import {PROTECTED_SPECTRAL_CLOCK_MODE,protectedSpectralClockEligible,validateNativeProtectedSpectralPlan,type ProtectedSpectralGroupProof} from "./protected-spectral-clock-geometry";
import {measureProtectedSpectralLane} from "./protected-spectral-clock-evidence";
import {measureTransientBassLevels,type TransientBassLevelEvidence} from "./native-transient-bass-level";
import {broadBandAttackEnvelope,pairedAttackQuarters,pairedAttackQuartersAccepted,measureFusedBassLevels,fusedBassLevelsAccepted} from "./native-fused-bass-evidence";
import type {NativeRoleClockPlan,NativeRoleClock,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
type Repeat={events:number;meanAbsoluteBeats:number;p90AbsoluteBeats:number;nearestBeat:number};
type PhaseRole={first:PhaseTransferReport;repeats:Repeat[]};
export type NativeMelodicGroupClock={bass:PhaseRole;other:PhaseRole;actualPairedAttacks:NonNullable<ReturnType<typeof pairedAttackQuarters>>;bassLevels:NonNullable<ReturnType<typeof measureFusedBassLevels>>;otherLevels:NonNullable<ReturnType<typeof measureFusedBassLevels>>;bassTransientLevels?:TransientBassLevelEvidence;bassRenderMode?:"bass-source-envelope-v1"|"bass-source-envelope-v2";spectralClockRender?:ProtectedSpectralGroupProof;pitchChecks:{bass:ReturnType<typeof verifyPreparedMelodicGroupPitch>;other:ReturnType<typeof verifyPreparedMelodicGroupPitch>}};
const ms=(f:number)=>f/44.1;
const quantile=(x:number[],q:number)=>[...x].sort((a,b)=>a-b)[Math.ceil(q*x.length)-1]??Infinity;
const phase=(g:readonly number[],t:number)=>{
 if(t<g[0]!||t>g.at(-1)!)return null;
 let l=0,r=g.length-1;while(r-l>1){const m=(l+r)>>>1;if(g[m]!<=t)l=m;else r=m;}
 return l+(t-g[l]!)/(g[r]!-g[l]!);
};
const match=(r:NativeRolePlacement,s:NativeRolePcm)=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===r.preparedSourceFrames*2;
type Shape={bass:NativeRolePlacement;other:NativeRolePlacement;lead:NativeRoleClock;donor:NativeRoleClock;b:NativeRolePcm;o:NativeRolePcm};
function shape(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[]):Shape|null{
 if(!validateNativeMelodicPairRepeat(plan))return null;
 const voice=plan.roles.find(r=>r.role==="vocals"),drums=plan.roles.find(r=>r.role==="drums"),bass=plan.roles.find(r=>r.role==="bass"),other=plan.roles.find(r=>r.role==="other");
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===bass?.sourceId);
 if(!voice||!drums||!bass||!other||!lead||!donor||clocks.length!==2||plan.roles.length!==4||!voice.native||!drums.native||bass.native||other.native||
   voice.sourceId!==lead.sourceId||drums.sourceId!==lead.sourceId||other.sourceId!==donor.sourceId||bass.sourceId===lead.sourceId||
   lead.confidence<.7||donor.confidence<.7||voice.preparedSourceFrames!==lead.frames||drums.preparedSourceFrames!==lead.frames||
   voice.durationRatio!==1||drums.durationRatio!==1||voice.pitchSemitones!==0||drums.pitchSemitones!==0||
   (plan.durationFrames!==lead.frames?!validateNativeMelodicRestartPlan(plan,true):!!plan.nativeMelodicRestart)||plan.durationFrames>44100*360||plan.durationFrames<44100*45||
   [voice,...(plan.nativeMelodicRestart?[]:[drums])].some(r=>r.entryFrame!==0||r.passes.length!==1||r.passes[0]?.timelineStartFrame!==0||r.passes[0]?.sourceOffsetFrame!==0||r.passes[0]?.sourceDurationFrames!==lead.frames||r.passes[0]?.durationFrames!==lead.frames)||
   bass.durationRatio!==other.durationRatio||bass.entryFrame!==other.entryFrame||bass.pitchSemitones!==other.pitchSemitones||bass.preparedSourceFrames!==donor.frames||other.preparedSourceFrames!==donor.frames||
   bass.preparedOutputFrames!==other.preparedOutputFrames||Math.round(donor.frames*bass.durationRatio)!==bass.preparedOutputFrames||
   JSON.stringify(bass.passes)!==JSON.stringify(other.passes)||bass.passes[0]?.sourceDurationFrames!==donor.frames||bass.passes[0]?.durationFrames!==bass.preparedOutputFrames||
   bass.passes.some((p,i)=>p.sourceOffsetFrame!==0||p.timelineStartFrame!==(i===0?bass.entryFrame:bass.passes[i-1]!.timelineStartFrame+bass.passes[i-1]!.durationFrames+(plan.nativeMelodicPairRepeat?.gapFrames??0))||p.durationFrames<=0||p.sourceDurationFrames>donor.frames||p.durationFrames>bass.preparedOutputFrames)||
   bass.passes.at(-1)!.timelineStartFrame+bass.passes.at(-1)!.durationFrames!==plan.durationFrames)return null;
 const b=selected.find(s=>match(bass,s)),o=selected.find(s=>match(other,s));
 if(!b||!o||!selected.some(s=>match(voice,s))||!selected.some(s=>match(drums,s)))return null;
 return {bass,other,lead,donor,b,o};
}
/** First complete donor and each actual repeat must preserve each melodic
 * lane's own unwrapped rhythmic phase; no forced beat quantization. A longer
 * donor requires the independently verified native-drums restart and physical
 * grid; without that proof the extended case is refused. */
export function verifyMelodicGroupPhase(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[]){
 const s=shape(plan,clocks,selected);if(!s)return null;
 const {bass,lead,donor,b,o}=s;
 const restart=plan.nativeMelodicRestart,grouped=restart?.kind==="measured-triplet-grid-v1";
 if(grouped&&JSON.stringify(restart.sourceGridMs)!==JSON.stringify(lead.beatGridMs))return null;
 const physical=grouped?nativeTripletMelodicGroupGrid(plan):plan.nativeMelodicRestart?nativeMelodicRestartGrid(plan):lead.beatGridMs;
 if(!physical)return null;
 const leadGrid=grouped?physical:plan.crossPulse?physical.filter((_,i)=>i%plan.crossPulse!.leadBeats===0):physical;
 const donorGrid=plan.crossPulse?donor.beatGridMs.filter((_,i)=>i%plan.crossPulse!.donorBeats===0):donor.beatGridMs;
 // Grouped beat coordinates span more milliseconds than a native beat. Keep
 // the original per-native-beat error tolerance, not a looser group bound.
 const phaseScale=plan.crossPulse?.leadBeats??1;
 const role=(pcm:Float32Array):PhaseRole|null=>{
  const attacks=detectSpectralAttacks(downsampleToAnalysisPcm(pcm));
  const first=measureNativePhaseTransfer({sourceGrid:donorGrid,leadGrid,sourceDurationMs:ms(donor.frames),leadDurationMs:ms(plan.durationFrames),attacks,durationRatio:bass.durationRatio,entryMs:ms(bass.entryFrame)});
  if(!first?.stable||first.sourceCoverage<.90||first.quarter.some(q=>q.meanAbsoluteBeats>.1/phaseScale||q.p90AbsoluteBeats>.2/phaseScale))return null;
  const repeats:Repeat[]=[];
  for(const p of bass.passes.slice(1)){
   const candidates=attacks.filter(a=>a.confidence>=.5&&a.strength>=.15&&a.timestampMs>=0&&a.timestampMs<ms(p.sourceDurationFrames)).flatMap(a=>{
    const t=a.timestampMs*bass.durationRatio,x=phase(leadGrid,ms(bass.entryFrame)+t),y=phase(leadGrid,ms(p.timelineStartFrame)+t);
    return x===null||y===null?[]:[y-x];
   });
   if(candidates.length<40)return null;
   const nearestBeat=Math.round(quantile(candidates,.5)),errors=candidates.map(x=>Math.abs(x-nearestBeat));
   const meanAbsoluteBeats=errors.reduce((a,b)=>a+b,0)/errors.length,p90AbsoluteBeats=quantile(errors,.9);
   if(meanAbsoluteBeats>.1/phaseScale||p90AbsoluteBeats>.2/phaseScale)return null;
   repeats.push({events:candidates.length,meanAbsoluteBeats,p90AbsoluteBeats,nearestBeat});
  }
  return {first,repeats};
 };
 const bp=role(b.pcm),op=role(o.pcm);
 if(!bp||!op||Math.abs(bp.first.trainingOffsetBeats-op.first.trainingOffsetBeats)>.1/phaseScale||bp.repeats.some((r,i)=>r.nearestBeat!==op.repeats[i]?.nearestBeat))return null;
 return {bass:bp,other:op};
}
/** The Instruments band naturally loses a little energy during overlap-add.
 * Accept only a stable, small level offset, never a dropped phrase or filled
 * rest. Bass retains its existing tighter level criterion. Neither fader
 * is changed by this timing proof. */
export function melodicOtherLevelsAccepted(rows:ReturnType<typeof measureFusedBassLevels>){
 if(!rows||rows.length!==4||rows.some(q=>q.active<20||q.activeMedianDb===null||Math.abs(q.activeMedianDb)>1||q.activeP90AbsDb===null||q.activeP90AbsDb>1.75||
  q.quiet>0&&(q.quietSourceP90Db===null||q.quietPreparedP90Db===null||q.quietPreparedP90Db>-45||q.quiet>=3&&q.quietSourceP90Db>=-75&&q.quietPreparedP90Db-q.quietSourceP90Db>3)))return false;
 const offsets=rows.map(q=>q.activeMedianDb!);return Math.max(...offsets)-Math.min(...offsets)<=.45;
}
/** A fresh plan may improve an already admissible but meaningfully imperfect
 * legacy pair. Existing persisted renders and specialized source-envelope
 * preparations must not be displaced. Require every held-out quarter to be
 * no worse, at least three to improve, and each isolated lane to independently
 * demonstrate recovered attacks. */
export function legacyMelodicClockCanImprove(legacy:NativeMelodicGroupClock){
 return !legacy.bassRenderMode&&!legacy.bassTransientLevels&&legacy.actualPairedAttacks.filter(q=>q.coverage<.9||q.medianRelativeMs!>=10||q.p90RelativeMs!>=20).length>=2;
}
export function protectedSpectralImprovesLegacy(legacy:NativeMelodicGroupClock,candidate:NativeMelodicGroupClock){
 const proof=candidate.spectralClockRender;if(!proof||!legacyMelodicClockCanImprove(legacy)||!pairedAttackQuartersAccepted(legacy.actualPairedAttacks)||!pairedAttackQuartersAccepted(candidate.actualPairedAttacks))return false;
 let wins=0;
 for(const [i,before] of legacy.actualPairedAttacks.entries()){
  const after=candidate.actualPairedAttacks[i]!;
  if(after.active!==before.active||after.coverage+.02<before.coverage||after.medianRelativeMs!>before.medianRelativeMs!+2.5||after.p90RelativeMs!>before.p90RelativeMs!+2.5||after.p90BassMs!>before.p90BassMs!+2.5||after.p90DrumsMs!>before.p90DrumsMs!+2.5)return false;
  if(before.p90RelativeMs!-after.p90RelativeMs!>=10-1e-6||after.coverage-before.coverage>=.1)wins++;
 }
 return wins>=3&&[proof.bass,proof.other].every(lane=>lane.attacks.filter(q=>q.lostBefore>0||q.beforeTimingP90Ms-q.afterTimingP90Ms>=4).length>=3);
}
/** Inspect actual source-wide transformations with the existing paired-attack
 * and quiet/active level controls. Bass and Other retain their original
 * relative pocket; neither missing coverage nor matching grids alone suffices. */
export function verifyPreparedMelodicGroupClock(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[],phaseProof:NonNullable<ReturnType<typeof verifyMelodicGroupPhase>>,allowSourceEnvelope=true):NativeMelodicGroupClock|null{
 const s=shape(plan,clocks,selected);if(!s)return null;
 const prepare=(r:NativeRolePlacement,p:NativeRolePcm,spectral=false)=>{
  const protectedRender=spectral?protectedSpectralClockStretch(p.pcm,r.durationRatio,44100):null;
  let actual=protectedRender?.pcm??prepareWholeRoleSource(p.pcm,r.durationRatio,r.pitchSemitones),bassRenderMode:"bass-source-envelope-v1"|"bass-source-envelope-v2"|undefined;
  if(actual.length!==r.preparedOutputFrames*2)return null;
  let levels=measureFusedBassLevels(p.pcm,actual,r.durationRatio);
  // An unchanged-pitch percussive Bass may fail only the 100ms active-window
  // level bound. Keep that measurement and require the independent actual
  // note/energy proof; never relax the ordinary Bass gate.
  let ordinaryBass=r.role==="bass"&&fusedBassLevelsAccepted(levels);
  const transient=!spectral&&r.role==="bass"&&!ordinaryBass?measureTransientBassLevels(p.pcm,actual,r.durationRatio,levels,r.pitchSemitones):null;
  if(!spectral&&r.role==="bass"&&!ordinaryBass&&!transient&&allowSourceEnvelope&&bassSourceEnvelopeEligible(r.durationRatio,r.pitchSemitones)){
   actual=prepareWholeRoleSource(p.pcm,r.durationRatio,r.pitchSemitones,"bass-source-envelope-v1");
   if(actual.length!==r.preparedOutputFrames*2)return null;
   levels=measureFusedBassLevels(p.pcm,actual,r.durationRatio);
   ordinaryBass=fusedBassLevelsAccepted(levels);
   // Alternative must pass the original, stricter gate. No additive exception.
   if(ordinaryBass)bassRenderMode="bass-source-envelope-v1";
   else {
    // Only try the shorter, independently verified source observation if
    // the existing preparation failed its original level proof. Preserve
    // V1 and every previously accepted render exactly.
    actual=prepareWholeRoleSource(p.pcm,r.durationRatio,r.pitchSemitones,"bass-source-envelope-v2");
    if(actual.length!==r.preparedOutputFrames*2)return null;
    levels=measureFusedBassLevels(p.pcm,actual,r.durationRatio);
    ordinaryBass=fusedBassLevelsAccepted(levels);
    if(ordinaryBass)bassRenderMode="bass-source-envelope-v2";
   }
  }
  if(!(r.role==="bass"?(ordinaryBass||transient):melodicOtherLevelsAccepted(levels)))return null;
  const bankRole=r.role==="bass"?"bass":"melody";
  const pitch=verifyPreparedMelodicGroupPitch(measureVocalBackingPitchBank(p.pcm,44100,bankRole),measureVocalBackingPitchBank(actual,44100,bankRole),r.durationRatio,r.pitchSemitones);
  if(!pitch.verified)return null;
  const spectralProof=protectedRender?measureProtectedSpectralLane(p.pcm,prepareWholeRoleSource(p.pcm,r.durationRatio,r.pitchSemitones),protectedRender,r.durationRatio):null;
  if(spectral&&!spectralProof)return null;
  return {levels:levels!,source:broadBandAttackEnvelope(p.pcm),prepared:broadBandAttackEnvelope(actual),pitch,transient,bassRenderMode,spectralProof};
 };
 const pair=(spectral=false):NativeMelodicGroupClock|null=>{
  const b=prepare(s.bass,s.b,spectral),o=prepare(s.other,s.o,spectral);
  if(!b||!o)return null;
  const actualPairedAttacks=pairedAttackQuarters({sourceBass:b.source,sourceDrums:o.source,preparedBass:b.prepared,preparedDrums:o.prepared,durationMs:ms(s.bass.preparedOutputFrames),ratio:s.bass.durationRatio});
  if(!pairedAttackQuartersAccepted(actualPairedAttacks))return null;
  const spectralClockRender:ProtectedSpectralGroupProof|undefined=spectral&&b.spectralProof&&o.spectralProof?{version:PROTECTED_SPECTRAL_CLOCK_MODE,sourceId:s.bass.sourceId,sourceChecksumSha256:s.bass.sourceChecksumSha256,bassChecksumSha256:s.bass.stemChecksumSha256,otherChecksumSha256:s.other.stemChecksumSha256,sourceFrames:s.bass.preparedSourceFrames,preparedFrames:s.bass.preparedOutputFrames,ratio:s.bass.durationRatio,bass:b.spectralProof,other:o.spectralProof}:undefined;
  if(spectral&&!spectralClockRender)return null;
  const proof:NativeMelodicGroupClock={...phaseProof,actualPairedAttacks:actualPairedAttacks!,bassLevels:b.levels,otherLevels:o.levels,...(b.transient?{bassTransientLevels:b.transient}:{}),pitchChecks:{bass:b.pitch,other:o.pitch},...(b.bassRenderMode?{bassRenderMode:b.bassRenderMode}:{}),...(spectralClockRender?{spectralClockRender}:{})};
  if(spectralClockRender&&!validateNativeProtectedSpectralPlan({...plan,nativeMelodicGroupClock:proof,roles:plan.roles.map(r=>r===s.bass||r===s.other?{...r,renderMode:PROTECTED_SPECTRAL_CLOCK_MODE}:r)}))return null;
  return proof;
 };
 // Retain all persisted/strong/specialized legacy renders. A new analysis
 // can improve an imperfect legacy pair only under every existing gate plus
 // independent source-selected spectral and attack checks in each lane and
 // objective improvement throughout the same source evidence.
 const legacy=pair();if(legacy&&!legacyMelodicClockCanImprove(legacy))return legacy;
 if(!allowSourceEnvelope||!protectedSpectralClockEligible(s.bass.durationRatio,s.bass.pitchSemitones)||s.bass.renderMode!==undefined||s.other.renderMode!==undefined||!Number.isSafeInteger(s.bass.preparedSourceFrames)||s.bass.preparedSourceFrames<44100*45||s.bass.preparedSourceFrames>44100*360||s.bass.stemChecksumSha256===s.other.stemChecksumSha256)return legacy;
 let candidate:NativeMelodicGroupClock|null=null;
 try{candidate=pair(true);}catch{return legacy;} // a resource/DSP failure must not replace an accepted fit
 if(!candidate)return legacy;
 return !legacy||protectedSpectralImprovesLegacy(legacy,candidate)?candidate:legacy;
}
