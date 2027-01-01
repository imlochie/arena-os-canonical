import {validateNativeDeepPhysicalRate,type NativeDeepPhysicalRate} from "./native-deep-physical-rate";
/** Experimental standalone native-lead role-clock proposal.
 * Explicit selected lead owns the source clock. Either retain its original
 * vocal and a rhythm anchor, or retain both bass and instruments and fit a
 * complete incoming vocal (and optionally its own drums) as a coherent group.
 * No reference audio, catalog IDs, or song-specific constants enter this plan.
 */
import {warpRatioForTempoCandidates} from "./mashup";
import {refineNearUnityNativeRatio,refineSelectedNativeRatio} from "./native-clock-refinement";
import {validSelectedInstrumentSourceWitness,validSelectedInstrumentTargetWitness,type SelectedInstrumentRoleWitness,type SelectedInstrumentTargetWitness} from "./native-selected-instrument-clock-geometry";
import type {NativeCoherentRhythmEvidence} from "./native-coherent-rhythm-group";
import type {NativeFusedBassEvidence} from "./native-fused-bass-fit";
import type {NativeMeterAliasEvidence} from "./native-meter-alias";
import type {SharedClockDrumRestart} from "./native-shared-clock-drum";
import type {NativeDrumPhysicalClockEvidence} from "./native-drum-physical-clock";
import type {NativeMelodicGroupClock} from "./native-melodic-group-clock";
import type {NativeMelodicRestart} from "./native-melodic-restart";
import type {NativeDrumEntryEvidence} from "./native-drum-entry";
import type {NativeBassCycleEvidence} from "./native-bass-cycle";
import type {NativeBassRestartEvidence} from "./native-bass-quiet-restart";
import type {NativeVocalRestartEvidence} from "./native-vocal-restart";
import type {FusedVocalEvidence} from "./fused-vocal-geometry";
import type {NativeVocalPitchProof} from "./native-vocal-pitch-proof";
import type {NativeDeepHarmony} from "./native-deep-vocal-harmony";
import type {NativeDeepBackingRestart} from "./native-deep-backing-restart";
import type {DeepVocalBalance} from "./native-deep-vocal-balance";
import type {NativeRoleGroupBalance} from "./native-role-group-balance";
import type {NativeRhythmSourceBudget} from "./native-rhythm-source-budget";
import type {NativeCrossPulse,PulseEvidence} from "./native-cross-pulse";
import {donorClipTempoMap,fusedBassTransformEligible,type LocalTempoMap,type PreparedRoleRenderMode} from "./local-tempo-map";
export type NativeRole="vocals"|"drums"|"bass"|"other";
export const NATIVE_ROLES=["vocals","drums","bass","other"] as const;
export const NATIVE_DEEP_ROLES=[...NATIVE_ROLES,"guitar","piano"] as const;
export type NativePhysicalRole=typeof NATIVE_DEEP_ROLES[number];
export type NativeExtraRole=Exclude<NativePhysicalRole,NativeRole>;
export type NativeRoleClock={
 sourceId:string;
 /** Source identity must have been validated against decoded PCM upstream. */
 sourceChecksumSha256:string;
 stemChecksums:Readonly<Partial<Record<NativePhysicalRole,string>>>;
 frames:number;
 sampleRate:44100;
 bpm:number;
 confidence:number;
 beatGridMs:readonly number[];
 bpmCandidates?:readonly number[]|null;
};
export type NativeRolePass={
 timelineStartFrame:number;
 durationFrames:number;
 sourceOffsetFrame:number;
 sourceDurationFrames:number;
 tempoMap:LocalTempoMap|null;
};
export type NativeRolePlacement={
 role:NativePhysicalRole;
 sourceId:string;
 sourceChecksumSha256:string;
 stemChecksumSha256:string;
 preparedSourceFrames:number;
 preparedOutputFrames:number;
 native:boolean;
 durationRatio:number;
 pitchSemitones:number;
 renderMode?:PreparedRoleRenderMode;
 warpPoints?:import("../elastic").TimeStretchMapPoint[];
 quietPhraseRotation?:import("./native-quiet-phrase-rotation").QuietPhraseRotation;
 entryFrame:number;
 restartGapFrames?:number;
 vocalEndingGapFrames?:number;
 /** Explicit structural partial-vocal outro, separate from a short ending. */
 vocalStructuralOutroGapFrames?:number;
 /** Explicit user-selected complete-vocal-only arrangement. */
 vocalPlayOnce?:true;
 /** Automatic terminal prefix removal, preserving every complete pass. */
 vocalCompletePassesOutro?:number;
 drumQuietTailGapFrames?:number;
 nativeBackingRestartGapFrames?:number;
 /** Explicit selected alternative native repeat source origin. */
 nativeRepeatStartFrame?:number;
 passes:NativeRolePass[];
};
import type {BoundDrumAttackProof} from "./native-drum-attack-proof";
import type {BoundVariableDrumProof} from "./variable-drum-geometry";
import type {ExtendedVocalEntryEvidence} from "./native-extended-vocal-entry-geometry";
export type NativeRoleClockPlan={
 nativeDrumLeadIn?:import("./native-rhythm-intro-geometry").NativeRhythmIntroSupport;
 nativeSelectedInstrumentClock?:import("./native-selected-instrument-clock-geometry").NativeSelectedInstrumentClockProof;
 nativeStructuredRhythm?:import("./native-structured-rhythm-fit").NativeStructuredRhythmProof;
 nativeStructuredBassPreparation?:import("./native-structured-bass-geometry").NativeStructuredBassPreparation;
 nativeSelectedVocalFrequency?:import("./native-selected-vocal-rate-geometry").SelectedVocalFrequencyWitness;
 nativeExtendedVocalEntry?:ExtendedVocalEntryEvidence;
 nativeVocalPlayOnce?:true;
 nativeShortVocalOutro?:import("./native-automatic-vocal-outro-geometry").AutomaticVocalOutroProofV3;
 nativeCompleteVocalOutro?:import("./native-automatic-vocal-outro-geometry").AutomaticVocalOutroProofV2;
 nativeManualVocalCue?:{entryMs:number;entryFrame:number};
 nativeBackingRepeatCue?:import("./native-backing-repeat-cue-geometry").NativeBackingRepeatCue;
 nativeVocalGrooveOpening?:import("./native-vocal-groove-opening-geometry").VocalGrooveOpeningProof;
 nativeVocalBreakdownOpening?:import("./native-vocal-breakdown-opening-geometry").NativeVocalBreakdownOpeningProof;
 nativeVocalEnding?:import("./native-vocal-ending-geometry").NativeVocalEndingProof;
 nativeStructuralVocalOutro?:import("./native-structural-vocal-outro-geometry").StructuralVocalOutroProof;
 nativeDrumQuietTail?:import("./native-drum-quiet-tail-geometry").NativeDrumQuietTailProof;
 nativeVocalBackingTiming?:import("./native-vocal-loop-timing-geometry").NativeVocalBackingTiming;
 nativeDrumAttackProof?:BoundDrumAttackProof;
 nativeTonalOutroFade?:import("./native-tonal-outro-geometry").NativeTonalOutroFadeProof;
 nativeVariableDrumProof?:BoundVariableDrumProof;
 leadSourceId:string;
 durationFrames:number;
 masterBpm:number;
 nativeDeepBacking?:true;
 nativeDeepPhysicalRate?:NativeDeepPhysicalRate;
 nativeInstrumentRate?:import("./native-instrument-rate").NativeInstrumentRateProof;
 nativeInstrumentSpectral?:import("./native-instrument-spectral-geometry").NativeInstrumentSpectralProof;
 nativeInstrumentPocket?:import("./native-instrument-pocket").NativeInstrumentPocketProof;
 nativeBackingRestart?:NativeDeepBackingRestart;
 nativeDeepHarmony?:NativeDeepHarmony;
 nativeVocalPitchProof?:NativeVocalPitchProof;
 nativeFusedVocal?:FusedVocalEvidence;
 nativeVocalIntensity?:import("./native-vocal-intensity-geometry").NativeVocalIntensityProof;
 nativeLocalVocal?:import("./native-local-vocal-geometry").NativeLocalVocalProof;
 deepVocalBalance?:DeepVocalBalance;
 crossPulse?:NativeCrossPulse;
 clockRefinement?:ReturnType<typeof refineNearUnityNativeRatio>;
 octaveSnapCorrection?:number;
 nativeMelodyPulse?:PulseEvidence;
 groupBalance?:NativeRoleGroupBalance;
 vocalRestartTiming?:NativeVocalRestartEvidence;
 nativeBassCycle?:NativeBassCycleEvidence;
 bassRestartTiming?:NativeBassRestartEvidence;
 nativeDrumEntry?:NativeDrumEntryEvidence;
 nativeCoherentRhythm?:NativeCoherentRhythmEvidence;
 nativeRhythmSourceBudget?:NativeRhythmSourceBudget;
 nativeFusedBass?:NativeFusedBassEvidence;
 nativeMeterAlias?:NativeMeterAliasEvidence;
 nativeRepeatedDrumPocket?:import("./native-repeated-drum-pocket-geometry").RepeatedDrumPocketProof;
 nativeDrumPhysicalClock?:NativeDrumPhysicalClockEvidence;
 nativeTripletDrumClock?:import("./native-triplet-drum-geometry").NativeTripletDrumClockProof;
 nativeSharedClockDrumRestart?:SharedClockDrumRestart;
 nativeMelodicGroupClock?:NativeMelodicGroupClock;
 nativeMelodicPairRepeat?:import("./native-melodic-pair-repeat-geometry").NativeMelodicPairRepeatProof;
 nativeMelodicRestart?:NativeMelodicRestart;
 roles:NativeRolePlacement[];
};
/** Do not change which notes play, their selected tempo, pitch, or entry.
 * Only the paired drum/bass donor has evidence for this experimental mode. */
export function fusedNativeBassPlan(plan:NativeRoleClockPlan):NativeRoleClockPlan|null{
 const bass=plan.roles.find(r=>r.role==="bass"),drums=plan.roles.find(r=>r.role==="drums");
 if(plan.nativeDeepBacking||plan.groupBalance&&NATIVE_ROLES.some(r=>!Number.isFinite(plan.groupBalance!.volume[r])||plan.groupBalance!.volume[r]<.5||plan.groupBalance!.volume[r]>1)||plan.roles.length!==4||!bass||!drums||bass.native||drums.native||
  plan.roles.some(r=>r.role==="vocals"||r.role==="other"?(!r.native||r.sourceId!==plan.leadSourceId):r.native)||
  bass.sourceId!==drums.sourceId||bass.sourceId===plan.leadSourceId||bass.sourceChecksumSha256!==drums.sourceChecksumSha256||
  bass.preparedSourceFrames!==drums.preparedSourceFrames||bass.preparedOutputFrames!==drums.preparedOutputFrames||
  bass.entryFrame!==drums.entryFrame||bass.durationRatio!==drums.durationRatio||drums.pitchSemitones!==0||
  !fusedBassTransformEligible(bass.durationRatio,bass.pitchSemitones)||
  bass.passes[0]?.sourceDurationFrames!==bass.preparedSourceFrames||drums.passes[0]?.sourceDurationFrames!==drums.preparedSourceFrames||
  bass.passes.length!==drums.passes.length||bass.passes.some((p,i)=>{const d=drums.passes[i];return !d||p.timelineStartFrame!==d.timelineStartFrame||p.durationFrames!==d.durationFrames||p.sourceOffsetFrame!==0||d.sourceOffsetFrame!==0||p.sourceDurationFrames!==d.sourceDurationFrames;})||
  plan.roles.some(r=>r.renderMode!==undefined&&!(r.role==="bass"&&r.renderMode==="fused-bass-v1")))return null;
 return {...plan,roles:plan.roles.map(r=>r.role==="bass"?{...r,renderMode:"fused-bass-v1"}:r)};
}
export type NativeRoleClockResult={ok:true;plan:NativeRoleClockPlan}|{ok:false;reason:string};
const valid=(c:NativeRoleClock)=>/^[a-f0-9]{64}$/i.test(c.sourceChecksumSha256)

 &&Number.isSafeInteger(c.frames)&&c.frames>0&&c.sampleRate===44100
 &&Number.isFinite(c.bpm)&&c.bpm>=40&&c.bpm<=240
 &&Number.isFinite(c.confidence)&&c.confidence>=.7
 &&c.beatGridMs.length>=9&&c.beatGridMs.every((x,i)=>Number.isFinite(x)&&x>=0&&(!i||x>c.beatGridMs[i-1]!));
const mod=(x:number,m:number)=>(x%m+m)%m;
const samples=(ms:number)=>Math.round(ms*44.1);
const ms=(frames:number)=>frames/44.1;
export function planNativeRoleClock(input:{
 leadSourceId:string;
 roleSourceIds:Readonly<Record<NativeRole,string>>;
 nativeDeepBacking?:boolean;
 /** Independently measured rate only; never grants an entry-phase claim. */
 nativeDeepPhysicalRate?:NativeDeepPhysicalRate;
 /** Internal source-bound near-unity exception only for a sole incoming Other.
  * This sets candidate geometry; actual preparation/pocket/harmony proof is separate. */
 selectedInstrumentNearUnityWitness?:{source:SelectedInstrumentRoleWitness;target:SelectedInstrumentTargetWitness};
 clocks:readonly NativeRoleClock[];
 /** Optional verified role phase adjustment only for the fitted source group.
  * Explicit role-level or pitch decisions are made by downstream evidence.
  */
 groupEntryMs?:number;
 /** Only an independently measured cross-pulse hypothesis from selected
  * roles may enter this path; default callers preserve previous behavior. */
 crossPulse?:NativeCrossPulse;
 /** Explicit longer arrangement policy: a native vocal plays once, while
  * native rhythm roles restart if the selected donor pass is longer. */
 extendForCompleteDonor?:boolean;
 /** Only measured selected native melody may anchor the retained clock when
  * both original drums and bass are replaced together. */
 nativeMelodyPulse?:PulseEvidence;
}):NativeRoleClockResult {
 const fail=(reason:string):NativeRoleClockResult=>({ok:false,reason});
 const lead=input.clocks.find(x=>x.sourceId===input.leadSourceId);
 if(!lead||!valid(lead))return fail("Explicit native lead lacks a current verified source clock.");
 const nativeSinger=input.roleSourceIds.vocals===lead.sourceId;
 const physicalRoles=input.nativeDeepBacking?NATIVE_DEEP_ROLES:NATIVE_ROLES;
 if(input.nativeDeepBacking&&(nativeSinger||NATIVE_ROLES.filter(r=>r!=="vocals").some(r=>input.roleSourceIds[r]!==lead.sourceId)))
  return fail("Deep backing supports only an incoming vocal over all native accompaniment.");
 const chosenSource=(r:NativePhysicalRole)=>r==="guitar"||r==="piano"?lead.sourceId:input.roleSourceIds[r];
 const nativeMelody=input.nativeMelodyPulse;
 const melodyAnchor=input.roleSourceIds.other===lead.sourceId&&nativeMelody&&
  [60000/lead.bpm,120000/lead.bpm].some(p=>Math.abs(p-nativeMelody.periodMs)<1e-5)&&nativeMelody.windows>=4&&
  Math.min(nativeMelody.first,nativeMelody.second)>=.15&&Math.min(nativeMelody.firstSupport,nativeMelody.secondSupport)>=.66;
 if(nativeSinger ? !["drums","bass"].some(r=>input.roleSourceIds[r as NativeRole]===lead.sourceId)&&!melodyAnchor :
   input.roleSourceIds.bass!==lead.sourceId||input.roleSourceIds.other!==lead.sourceId)
   return fail("Native lead requires a native singer and verified rhythm or melodic pulse anchor, or an incoming singer with both native bass and instruments.");
 const ids=[...new Set(NATIVE_ROLES.map(r=>input.roleSourceIds[r]))];
 if(ids.length!==2||!ids.includes(lead.sourceId))return fail("Use two source banks with explicit per-role picks.");
 const donor=input.clocks.find(x=>x.sourceId===ids.find(id=>id!==lead.sourceId));
 if(!donor||!valid(donor))return fail("Selected replacement source lacks a current verified clock.");
 if(physicalRoles.some(role=>!/^[a-f0-9]{64}$/i.test((chosenSource(role)===lead.sourceId?lead:donor).stemChecksums?.[role]??"")))return fail("A selected role lacks current verified stem identity.");
 const octave=warpRatioForTempoCandidates(donor.bpmCandidates,lead.bpmCandidates,donor.bpm,lead.bpm);
 const evidence=input.crossPulse;
 if(evidence){
  const measured=evidence.leadBeats*donor.bpm/(evidence.donorBeats*lead.bpm);
  if(![2,3].includes(evidence.leadBeats)||![2,3].includes(evidence.donorBeats)||evidence.leadBeats===evidence.donorBeats||
   Math.abs(measured-evidence.durationRatio)>1e-9||Math.abs(Math.log(measured))>Math.log(1.04)||
   Math.abs(Math.log(octave.ratio))-Math.abs(Math.log(measured))<.16||
   Math.abs(evidence.lead.periodMs-evidence.leadBeats*60000/lead.bpm)>1e-5||
   Math.abs(evidence.donor.periodMs-evidence.donorBeats*60000/donor.bpm)>1e-5||
   ![evidence.lead,evidence.donor].every(v=>v.windows>=4&&Math.min(v.first,v.second)>=.15&&Math.min(v.firstSupport,v.secondSupport)>=.66))
   return fail("Cross-pulse evidence does not support this source-clock relationship.");
 }
 const inputs={
   lead:{bpm:lead.bpm,confidence:lead.confidence,beatGridMs:lead.beatGridMs,durationMs:ms(lead.frames)},
   donor:{bpm:donor.bpm,confidence:donor.confidence,beatGridMs:donor.beatGridMs,durationMs:ms(donor.frames)},
 };
 // The generic octave helper snaps a ratio near 0.5 or 2 using an
 // absolute tolerance. That can erase nearly two percent of the actual
 // beat-clock difference when an octave alternative is considered, even
 // though the raw source tempos supposedly require a real warp.
 const raw=donor.bpm/lead.bpm;
 const samePulseRatio=raw*2**Math.round(-Math.log2(raw));
 const octaveSnapCorrection=!evidence&&octave.ratio===1&&
   Math.abs(samePulseRatio-1)>.01&&Math.abs(samePulseRatio-1)<=.025
   ?samePulseRatio:null;
 const coarse=evidence?.durationRatio??octaveSnapCorrection??octave.ratio;
 const physicalRate=input.nativeDeepPhysicalRate;
 if(physicalRate&&(!input.nativeDeepBacking||evidence||input.groupEntryMs!==undefined||!validateNativeDeepPhysicalRate(physicalRate,lead,donor,coarse)))return fail("Physical vocal rate does not match the exact complete source clocks.");
 let selectedInstrumentRatio:number|null=null;
 if(input.selectedInstrumentNearUnityWitness!==undefined){
  const {source,target}=input.selectedInstrumentNearUnityWitness;
  // Never replace a generic accepted octave, manual entry, role group or
  // native backing clock. The two existing witnesses establish this one
  // measured rate, but not its actual prepared phase or musical fit.
  if(input.nativeDeepBacking||physicalRate||evidence||input.groupEntryMs!==undefined||nativeMelody||input.clocks.length!==2||
   !nativeSinger||input.roleSourceIds.drums!==lead.sourceId||input.roleSourceIds.bass!==lead.sourceId||input.roleSourceIds.other!==donor.sourceId||
   !validSelectedInstrumentSourceWitness(source)||!validSelectedInstrumentTargetWitness(target)||
   source.sourceId!==donor.sourceId||source.sourceChecksumSha256!==donor.sourceChecksumSha256||source.stemChecksumSha256!==donor.stemChecksums.other||source.frames!==donor.frames||
   target.sourceId!==lead.sourceId||target.sourceChecksumSha256!==lead.sourceChecksumSha256||target.drumChecksumSha256!==lead.stemChecksums.drums||target.frames!==lead.frames||
   source.bpm!==donor.bpm||target.bpm!==lead.bpm||source.originMs!==donor.beatGridMs[0]||target.originMs!==lead.beatGridMs[0]||
   coarse!==1||raw===1||Math.abs(raw-1)>.01)
   return fail("The near-unity selected Instruments measurement does not match the exact source, native rhythm and selected role.");
  selectedInstrumentRatio=raw;
 }
 const timingRefinement=physicalRate||selectedInstrumentRatio!==null?null:coarse===1&&!evidence
   ? (!nativeSinger?refineNearUnityNativeRatio({...inputs,usualRatio:coarse}):null)
   : refineSelectedNativeRatio({...inputs,usualRatio:coarse,...(evidence?{family:evidence.leadBeats/evidence.donorBeats}:{})});
 const ratio=selectedInstrumentRatio??physicalRate?.durationRatio??timingRefinement?.durationRatio??coarse;
 if(!Number.isFinite(ratio))return fail("No finite replacement rate could be independently verified.");
 if(ratio<.75||ratio>1.33)return fail(`The detected source clocks (${lead.bpm.toFixed(2)} BPM lead, ${donor.bpm.toFixed(2)} BPM incoming) require a ${ratio.toFixed(3)}x duration ratio outside the verified 0.75–1.33 range. No supported alternate pulse relationship was verified for this selection. Try another completed separation or pair; no audio was changed.`);
 const leadBeatMs=timingRefinement?.lead.periodMs??60000/lead.bpm;
 const base=mod(lead.beatGridMs[0]!-donor.beatGridMs[0]!*ratio,leadBeatMs*(evidence?.leadBeats??1));
 // The frequency-only evidence cannot authorize a moved phrase or a guessed beat phase.
 const entryMs=physicalRate?0:input.groupEntryMs??base;
 if(!Number.isFinite(entryMs)||entryMs<0||entryMs>4*leadBeatMs)return fail("Invalid group entry.");
 const entryFrame=samples(entryMs);
 if(entryFrame>=lead.frames)return fail("Replacement begins beyond the lead.");
 const transformedFrames=Math.max(1,Math.round(donor.frames*ratio));
 if(entryFrame+transformedFrames>lead.frames&&!input.extendForCompleteDonor)return fail("Replacement's first complete pass does not fit the lead without trimming. Use a longer arrangement policy.");
 const durationFrames=Math.max(lead.frames,entryFrame+transformedFrames);
 if(durationFrames>44100*900||Math.ceil(durationFrames/lead.frames)>128)return fail("Extended arrangement exceeds the bounded source clock.");
 const nativePasses=(role:NativePhysicalRole):NativeRolePass[]=>{
  const first={timelineStartFrame:0,durationFrames:lead.frames,sourceOffsetFrame:0,sourceDurationFrames:lead.frames,tempoMap:null};
  if(role==="vocals")return [first];
  const all:NativeRolePass[]=[first];
  for(let at=lead.frames;at<durationFrames;at+=lead.frames){
   const n=Math.min(lead.frames,durationFrames-at);
   all.push({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});
  }
  return all;
 };
 const donorPasses:NativeRolePass[]=[];
 for(let at=entryFrame;at<durationFrames;at+=transformedFrames){
  if(donorPasses.length>=128)return fail("Too many replacement passes.");
  const passFrames=Math.min(transformedFrames,durationFrames-at);
  const sourceDurationFrames=passFrames===transformedFrames?donor.frames:Math.min(donor.frames,Math.ceil(passFrames/ratio));
  const map=donorClipTempoMap(ms(sourceDurationFrames),ms(passFrames),ratio);
  if(!map)return fail("Replacement tempo map could not be constructed.");
  donorPasses.push({timelineStartFrame:at,durationFrames:passFrames,sourceOffsetFrame:0,sourceDurationFrames,tempoMap:map});
 }
 const roles=physicalRoles.map((role):NativeRolePlacement=>{
 const native=chosenSource(role)===lead.sourceId;
 return {role,sourceId:native?lead.sourceId:donor.sourceId,sourceChecksumSha256:native?lead.sourceChecksumSha256:donor.sourceChecksumSha256,
 stemChecksumSha256:(native?lead.stemChecksums[role]:donor.stemChecksums[role])!,
 preparedSourceFrames:native?lead.frames:donor.frames,preparedOutputFrames:native?lead.frames:transformedFrames,native,
 durationRatio:native?1:ratio,pitchSemitones:0,entryFrame:native?0:entryFrame,passes:native?
 nativePasses(role):
 donorPasses.map(p=>({...p,tempoMap:p.tempoMap?{...p.tempoMap,points:p.tempoMap.points.map(x=>({...x}))}:null}))};
 });
 return {ok:true,plan:{leadSourceId:lead.sourceId,durationFrames,masterBpm:timingRefinement?.lead.bpm??lead.bpm,...(input.nativeDeepBacking?{nativeDeepBacking:true as const}:{}),...(evidence?{crossPulse:evidence}:{}),...(timingRefinement?{clockRefinement:timingRefinement}:{}),...(!physicalRate&&octaveSnapCorrection?{octaveSnapCorrection}:{}),...(physicalRate?{nativeDeepPhysicalRate:physicalRate}:{}),...(melodyAnchor?{nativeMelodyPulse:nativeMelody}:{}),roles}};
}
