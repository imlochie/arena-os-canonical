import {createHash} from "node:crypto";
import {validateStructuralVocalOutro} from "./native-structural-vocal-outro-geometry";
import {verifyStructuralVocalOutroAudio,verifyStructuralVocalOutroBacking} from "./native-structural-vocal-outro";
import {automaticVocalOutroProofMatches,shortVocalOutroProofMatches} from "./native-automatic-vocal-outro-geometry";
import {verifyCompleteVocalOutroAudio,verifyCompleteVocalOutroBacking,verifyShortVocalOutroBacking,verifyShortVocalOutroAudio} from "./native-automatic-vocal-outro";
import {validateNativeMelodicPairRepeat} from "./native-melodic-pair-repeat-geometry";
import {verifyNativeMelodicPairRepeatSources,verifyNativeMelodicPairRepeatPrepared} from "./native-melodic-pair-repeat";
import {validateNativeStructuredRhythm} from "./native-structured-rhythm-geometry";
import {nativeRhythmIntroLanes,validNativeDrumLeadIn} from "./native-rhythm-intro-geometry";
import {addNativeRhythmIntro,measureNativeRhythmIntroLane} from "./native-rhythm-intro-support";
import {validateNativeRepeatedDrumPocket,repeatedDrumQuietEdges} from "./native-repeated-drum-pocket-geometry";
import {FUSED_INSTRUMENT_SPECTRAL_MODE,fusedInstrumentSpectralEligible,validateNativeInstrumentSpectralPlan} from "./native-instrument-spectral-geometry";
import {instrumentPocketQuietEdges,validateNativeInstrumentPocketPlan} from "./native-instrument-pocket";
import {validateNativeInstrumentRatePlan} from "./native-instrument-rate";
import {TRIPLET_DRUM_LEVEL_MODE} from "./native-triplet-drum-prepare";
import {validateNativeTripletDrumClock,verifyNativeTripletRepeatEdges} from "./native-triplet-drum-geometry";
import {validateSelectedVocalFrequencyPlan} from "./native-selected-vocal-rate-geometry";
import {verifyNativeVocalBreakdownOpening} from "./native-vocal-breakdown-opening-geometry";
import {validateNativeBackingRepeatCue} from "./native-backing-repeat-cue-geometry";
import {validateNativeManualVocalCue} from "./native-manual-vocal-cue";
import {verifyNativeDeepPhysicalRatePlan} from "./native-deep-physical-rate-geometry";
import {validateVocalGrooveOpening,verifyVocalGrooveOpeningSource,verifyVocalGrooveOpeningOutput} from "./native-vocal-groove-opening";
import {validateNativeLocalVocalPlan} from "./native-local-vocal-geometry";
import {VOCAL_INTENSITY_CLOCK_MODE,vocalIntensityClockEligible,validateNativeVocalIntensityPlan} from "./native-vocal-intensity-geometry";
import {PROTECTED_SPECTRAL_CLOCK_MODE,protectedSpectralClockEligible,validateNativeProtectedSpectralPlan} from "./protected-spectral-clock-geometry";
import {cropPreparedRole,prepareWholeRoleSource,bassSourceEnvelopeEligible,preparedRoleModeMatchesStem} from "./local-tempo-map";
import {verifyVocalEndingAudio} from "./native-vocal-ending-fit";
import {verifyQuietDrumTailAudio,verifyRetainedDrumTailSource} from "./native-drum-quiet-tail";
import {validateNativeDrumQuietTailGeometry} from "./native-drum-quiet-tail-geometry";
import {validateNativeVocalEndingGeometry,validVocalPlayOncePlacement,validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
import {validateNativeVocalLoopTiming} from "./native-vocal-loop-timing-geometry";
import {quietNativeVocalLoopJoin} from "./native-vocal-loop-timing";
import {DRUM_SOURCE_ATTACK_GAIN_MODE,drumSourceAttackGainEligible} from "./native-drum-source-attack-gain";
import {isDrumAttackRenderMode,drumAttackTransformEligible,validateNativeDrumAttackPlan} from "./native-drum-attack-proof";
import {FUSED_VOCAL_RENDER_MODE,fusedVocalTransformEligible,validateFusedVocalPlan} from "./fused-vocal-geometry";
import {VARIABLE_DRUM_RENDER_MODE,validVariableClockPoints,validateNativeVariableDrumPlan} from "./variable-drum-geometry";
import {nativeVolumeEvaluator} from "./native-volume-curve";
import {validateNativeTonalOutroFade,nativeTonalOutroAutomation} from "./native-tonal-outro-geometry";
import {verifyTonalOutroSources,verifyTonalOutroPreparedDrum,verifyFittedTonalOutroPreparedRole} from "./native-tonal-outro";
import {truePeakDb} from "../mixer/meters";
import {finishMashupMix,type MashupMixResult} from "./mashup-mix-bus";
import type {NativeRoleClockPlan,NativePhysicalRole,NativeRolePlacement} from "./native-lead-role-clock";
import {nativeSourceContextGeometry,type NativePlacedRoleObserver} from "./native-source-context-observer";
import {NATIVE_ROLES,NATIVE_DEEP_ROLES,fusedNativeBassPlan} from "./native-lead-role-clock";
import {validateSharedClockDrumRestart} from "./native-shared-clock-drum";
import {verifyNativeDeepRepeatPitch} from "./native-deep-vocal-harmony";
import {validateNativeExtendedVocalEntry} from "./native-extended-vocal-entry-geometry";
import {validateNativeVocalPitchProof} from "./native-vocal-pitch-proof";
import {validatePhysicalDrumClockPlan} from "./native-drum-physical-clock";
import {measurePhysicalDrumRestartEdge} from "./native-drum-physical-clock";
import {validateNativeMelodicRestartPlan} from "./native-melodic-restart";
import {validateNativeBassQuietRestartPlan} from "./native-bass-quiet-restart";
import {measureNativeSilentEdges} from "./native-silent-edge";
import {fusedBassLevelsAccepted,pairedAttackQuartersAccepted} from "./native-fused-bass-evidence";
export type NativeRolePcm={
 sourceId:string;
 sourceChecksumSha256:string;
 stemChecksumSha256:string;
 role:NativePhysicalRole;
 sampleRate:44100;
 pcm:Float32Array;
};
export type NativeRoleRenderResult={
 /** Native role tracks stay on the source clock, independent of master gain. */
 tracks:Record<NativePhysicalRole,Float32Array>;
 mix:MashupMixResult;
};
/** Every donor pass uses the same complete prepared source buffer. This avoids
 * a shortened final repeat receiving a different WSOLA or pitch treatment.
 * Any persisted exporter must reconstruct this exact source preparation and
 * crop coordinates, not re-render each partial repeat independently.
 */
type PreparedRoleObserver=(placement:NativeRolePlacement,prepared:Float32Array)=>void;
export function renderNativeRoleTrack(placement:NativeRolePlacement, source:NativeRolePcm,frames:number,onPrepared?:PreparedRoleObserver):Float32Array{
 if(source.sourceId!==placement.sourceId||source.sourceChecksumSha256!==placement.sourceChecksumSha256||
  source.stemChecksumSha256!==placement.stemChecksumSha256||source.role!==placement.role||
  source.sampleRate!==44100||source.pcm.length!==placement.preparedSourceFrames*2||
  !Number.isSafeInteger(frames)||frames<=0)throw Error("Native role source identity or frame clock mismatch.");
 if(!placement.native&&placement.nativeBackingRestartGapFrames!==undefined)throw Error("A donor cannot use a native backing gap.");
 if(placement.nativeRepeatStartFrame!==undefined&&(!placement.native||!["drums","bass","other"].includes(placement.role)||placement.passes.length!==2||placement.nativeBackingRestartGapFrames!==undefined||!Number.isSafeInteger(placement.nativeRepeatStartFrame)||placement.nativeRepeatStartFrame<=0))throw Error("Invalid alternate native repeat source.");
 if(placement.renderMode!==undefined&&(placement.native||!preparedRoleModeMatchesStem(placement.renderMode,placement.role)||
  placement.renderMode===VARIABLE_DRUM_RENDER_MODE&&(placement.pitchSemitones!==0||!placement.warpPoints||!validVariableClockPoints(placement.warpPoints,placement.preparedSourceFrames,placement.preparedOutputFrames))||
  placement.renderMode===DRUM_SOURCE_ATTACK_GAIN_MODE&&!drumSourceAttackGainEligible(placement.durationRatio,placement.pitchSemitones)||
  isDrumAttackRenderMode(placement.renderMode)&&!drumAttackTransformEligible(placement.durationRatio,placement.pitchSemitones)||
  placement.renderMode===FUSED_INSTRUMENT_SPECTRAL_MODE&&!fusedInstrumentSpectralEligible(placement.durationRatio,placement.pitchSemitones)||
  placement.renderMode===FUSED_VOCAL_RENDER_MODE&&!fusedVocalTransformEligible(placement.durationRatio,placement.pitchSemitones)||
  placement.renderMode===VOCAL_INTENSITY_CLOCK_MODE&&!vocalIntensityClockEligible(placement.durationRatio,placement.pitchSemitones)||
  placement.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE&&!protectedSpectralClockEligible(placement.durationRatio,placement.pitchSemitones)))throw Error(placement.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE?"Protected spectral role requires fitted bass or Instruments.":isDrumAttackRenderMode(placement.renderMode)||placement.renderMode===DRUM_SOURCE_ATTACK_GAIN_MODE||placement.renderMode===VARIABLE_DRUM_RENDER_MODE?"Prepared role version is only valid for fitted drums.":placement.renderMode===FUSED_VOCAL_RENDER_MODE||placement.renderMode===VOCAL_INTENSITY_CLOCK_MODE?"Prepared role version is only valid for fitted vocals.":"Prepared role version is only valid for fitted bass.");
 if(placement.quietPhraseRotation&&(placement.role!=="vocals"||placement.native||placement.pitchSemitones!==0||placement.renderMode!==undefined))throw Error("Invalid local vocal placement.");
 if(placement.renderMode!==VARIABLE_DRUM_RENDER_MODE&&placement.warpPoints!==undefined)throw Error("Unexpected prepared drum map.");
 if(placement.native&&placement.drumQuietTailGapFrames!==undefined)throw Error("Native role cannot omit its ending.");
 if(placement.vocalPlayOnce!==undefined&&!validVocalPlayOncePlacement(placement,frames))throw Error("Invalid complete vocal outro.");
 if(placement.native&&placement.vocalCompletePassesOutro!==undefined)throw Error("Native role cannot omit a terminal prefix.");
 if(placement.native&&placement.vocalStructuralOutroGapFrames!==undefined)throw Error("Native role cannot have a structural vocal outro.");
 if(placement.native&&placement.vocalEndingGapFrames!==undefined)throw Error("Native role cannot have a vocal ending gap.");
 if(placement.native){
  const backingGap=placement.nativeBackingRestartGapFrames??0;
  if(!Number.isSafeInteger(backingGap)||backingGap<0||backingGap>17640||backingGap>0&&(placement.role==="vocals"||placement.passes.length!==2))throw Error("Invalid native backing restart gap.");
  if(placement.restartGapFrames!==undefined||placement.entryFrame!==0||placement.durationRatio!==1||placement.pitchSemitones!==0||
   placement.preparedOutputFrames!==placement.preparedSourceFrames||placement.preparedSourceFrames>frames||
   placement.passes[0]?.durationFrames!==placement.preparedSourceFrames||
   (placement.role==="vocals"&&placement.passes.length!==1))throw Error("Native anchor may not be displaced, pitched, warped or clipped.");
  if(placement.passes.length>1)onPrepared?.(placement,source.pcm);
  const out=new Float32Array(frames*2);
  let next=0;
  for(const [i,p] of placement.passes.entries()){
   if(i===1)next+=backingGap;
   const offset=i===1?(placement.nativeRepeatStartFrame??0):0;
   if(p.timelineStartFrame!==next||p.sourceOffsetFrame!==offset||p.sourceDurationFrames!==p.durationFrames||p.tempoMap!==null||
    p.durationFrames!==Math.min(placement.preparedSourceFrames,frames-next)||p.durationFrames<=0||offset+p.durationFrames>placement.preparedSourceFrames)
    throw Error("Native rhythm restart must preserve the whole original before repeating.");
   // A native vocalist is never repeated. Only an extended rhythm role uses
   // prepared-source joins; the ordinary complete native pass stays untouched.
   const slice=cropPreparedRole(source.pcm,{sourceFrames:placement.preparedSourceFrames,preparedFrames:placement.preparedOutputFrames,
    timelineStartFrame:p.timelineStartFrame,clipFrames:p.durationFrames,pitchSemitones:0,taper:placement.passes.length>1,...(offset?{nativeRepeatStartFrame:offset}:{})},0,p.durationFrames);
   if(!slice)throw Error("Invalid native role repeat crop.");
   out.set(slice,p.timelineStartFrame*2);next+=p.durationFrames;
  }
  if(placement.role!=="vocals"&&next!==frames)throw Error("Native rhythm role must reach the extended arrangement end.");
  return out;
 }
 if(!Number.isFinite(placement.pitchSemitones)||Math.abs(placement.pitchSemitones)>4||
  !Number.isFinite(placement.durationRatio)||placement.durationRatio<=0)throw Error("Unbounded role transform.");
 const fitted=prepareWholeRoleSource(source.pcm,placement.durationRatio,placement.pitchSemitones,placement.renderMode,placement.warpPoints,placement.quietPhraseRotation);
 if(fitted.length!==placement.preparedOutputFrames*2)throw Error("Prepared stem did not preserve exact planned sample length.");
 onPrepared?.(placement,fitted);
 const out=new Float32Array(frames*2);
 const gap=placement.restartGapFrames??0;
 if(!Number.isSafeInteger(gap)||gap<0||gap>17640||
  gap>0&&(placement.role!=="vocals"&&placement.role!=="bass"&&placement.role!=="other"&&!(placement.role==="drums"&&placement.renderMode===undefined)&&placement.renderMode!==VARIABLE_DRUM_RENDER_MODE||placement.passes.length<2)||
  placement.renderMode===VARIABLE_DRUM_RENDER_MODE&&placement.passes.length!==2||
  placement.role==="bass"&&gap>0&&(gap>6615||placement.passes.length!==2))
  throw Error("Invalid explicit donor restart gap.");
 if(placement.renderMode===VARIABLE_DRUM_RENDER_MODE&&gap>0){
  for(const start of [0,fitted.length-8820]){let sum=0,peak=0;for(let i=start;i<start+8820;i++){const v=fitted[i]!;sum+=v*v;peak=Math.max(peak,Math.abs(v));}if(Math.sqrt(sum/8820)>10**(-44/20)||peak>10**(-30/20))throw Error("Prepared variable drum restart edges are not quiet.");}
 }
 if(placement.role==="drums"&&gap>0&&placement.renderMode!==VARIABLE_DRUM_RENDER_MODE&&(placement.passes.length!==2||!repeatedDrumQuietEdges(fitted)))throw Error("Prepared repeated drum restart edges are not quiet.");
 if(placement.role==="other"&&gap>0&&(placement.passes.length!==2||!instrumentPocketQuietEdges(fitted)))throw Error("Prepared Instruments restart edges are not quiet.");
 if(placement.role==="bass"&&gap>0){
  const quiet=measureNativeSilentEdges([{role:"bass",pcm:fitted,protectedMs:[]}]);
  if(!quiet||quiet.leadingFrames<4410||quiet.trailingFrames<4410||quiet.leadingFrames+quiet.trailingFrames<gap)
   throw Error("Prepared bass restart edges are not quiet.");
 }
 let next=placement.entryFrame;
 for(const [i,p] of placement.passes.entries()){
  if(p.timelineStartFrame!==next+(i?gap:0)||p.sourceOffsetFrame!==0||p.durationFrames<=0||
   p.durationFrames>placement.preparedOutputFrames||p.timelineStartFrame+p.durationFrames>frames)throw Error("Missing, overlapping or out-of-bounds donor repeat.");
  if(p.durationFrames===placement.preparedOutputFrames&&p.sourceDurationFrames!==placement.preparedSourceFrames)throw Error("A complete donor pass must preserve its full source.");
  const slice=cropPreparedRole(fitted,{sourceFrames:placement.preparedSourceFrames,preparedFrames:placement.preparedOutputFrames,
    timelineStartFrame:p.timelineStartFrame,clipFrames:p.durationFrames,pitchSemitones:placement.pitchSemitones,taper:true},0,p.durationFrames);
  if(!slice)throw Error("Prepared role crop is invalid.");
  out.set(slice,p.timelineStartFrame*2);
  next=p.timelineStartFrame+p.durationFrames;
 }
 if(placement.vocalStructuralOutroGapFrames!==undefined){if(next!==frames-placement.vocalStructuralOutroGapFrames||!verifyStructuralVocalOutroAudio(placement,frames,source.pcm,fitted))throw Error("Unverified structural vocal outro.");}
 else if(placement.vocalEndingGapFrames!==undefined){if(next!==frames-placement.vocalEndingGapFrames||!verifyVocalEndingAudio(placement,frames,source.pcm,fitted))throw Error("Unverified vocal ending gap.");}
 else if(placement.drumQuietTailGapFrames!==undefined){if(next!==frames-placement.drumQuietTailGapFrames||!verifyQuietDrumTailAudio(placement,frames,fitted))throw Error("Unverified quiet drum ending.");}
 else if(placement.vocalCompletePassesOutro!==undefined){if(next!==placement.entryFrame+placement.vocalCompletePassesOutro*placement.preparedOutputFrames||!verifyCompleteVocalOutroAudio(placement,frames,source.pcm,fitted))throw Error("Unverified complete vocal passes outro.");}
 else if(placement.vocalPlayOnce===true){if(!validVocalPlayOncePlacement(placement,frames)||next!==placement.entryFrame+placement.preparedOutputFrames)throw Error("Invalid complete vocal outro.");}
 else if(next!==frames)throw Error("The selected donor stops before the lead ends.");
 return out;
}
function verifiedPhysicalRoles(plan:NativeRoleClockPlan){
 if(plan.roles.some(r=>r.renderMode===DRUM_SOURCE_ATTACK_GAIN_MODE)&&!validateNativeStructuredRhythm(plan))throw Error("Invalid verified source attack gain.");
 if(!validateNativeRepeatedDrumPocket(plan))throw Error("Invalid verified repeated drum pocket.");
 if(!validateNativeInstrumentRatePlan(plan))throw Error("Invalid verified Instruments source rate.");
 if(!validateNativeInstrumentPocketPlan(plan))throw Error("Invalid verified Instruments pocket geometry.");
 if(!validateNativeInstrumentSpectralPlan(plan))throw Error("Invalid verified Instruments spectral transform.");
 if(plan.nativeSelectedVocalFrequency!==undefined&&!validateSelectedVocalFrequencyPlan(plan))throw Error("Invalid selected-vocal frequency audition geometry.");
 if(plan.nativeVocalBreakdownOpening!==undefined&&!verifyNativeVocalBreakdownOpening(plan))throw Error("Invalid backing breakdown opening geometry.");
 if((plan.nativeTripletDrumClock!==undefined||plan.roles.some(r=>r.renderMode===TRIPLET_DRUM_LEVEL_MODE))&&!validateNativeTripletDrumClock(plan))throw Error("Invalid verified triplet drum clock.");
 if(!plan.nativeTripletDrumClock&&(plan.nativeBackingRepeatCue!==undefined||plan.roles.some(r=>r.nativeRepeatStartFrame!==undefined))&&!validateNativeBackingRepeatCue(plan))throw Error("Invalid coherent native backing repeat cue.");
 if(plan.nativeManualVocalCue!==undefined&&!validateNativeManualVocalCue(plan))throw Error("Invalid manual vocal cue geometry.");
 if(!verifyNativeDeepPhysicalRatePlan(plan))throw Error("The measured rate-only Deep source binding no longer matches this arrangement.");
 if(plan.nativeVocalGrooveOpening!==undefined&&!validateVocalGrooveOpening(plan))throw Error("Invalid measured vocal groove opening.");
 if((plan.nativeCompleteVocalOutro!==undefined||plan.roles.some(r=>r.vocalCompletePassesOutro!==undefined))&&!automaticVocalOutroProofMatches(plan,plan.nativeCompleteVocalOutro))throw Error("Invalid verified complete vocal passes outro.");
 if(plan.nativeShortVocalOutro&&!shortVocalOutroProofMatches(plan,plan.nativeShortVocalOutro))throw Error("Invalid verified short-prefix vocal outro.");
 if((plan.nativeVocalPlayOnce!==undefined||plan.roles.some(r=>r.vocalPlayOnce!==undefined))&&!validateNativeVocalPlayOnce(plan))throw Error("Invalid complete vocal outro plan.");
 if((plan.nativeDrumQuietTail||plan.roles.some(r=>r.drumQuietTailGapFrames!==undefined))&&!validateNativeDrumQuietTailGeometry(plan))throw Error("Invalid verified drum quiet ending.");
 if((plan.nativeStructuralVocalOutro||plan.roles.some(r=>r.vocalStructuralOutroGapFrames!==undefined))&&!validateStructuralVocalOutro(plan))throw Error("Invalid structural vocal outro plan.");
 if((plan.nativeVocalEnding||plan.roles.some(r=>r.vocalEndingGapFrames!==undefined))&&!validateNativeVocalEndingGeometry(plan))throw Error("Invalid verified vocal ending.");
 if(plan.nativeVocalBackingTiming&&!validateNativeVocalLoopTiming(plan))throw Error("Invalid verified vocal/backing timing.");
 if(plan.nativeExtendedVocalEntry&&!validateNativeExtendedVocalEntry(plan))throw Error("Invalid verified extended vocal entry.");
 if((plan.nativeDrumAttackProof||plan.roles.some(r=>isDrumAttackRenderMode(r.renderMode)))&&!validateNativeDrumAttackPlan(plan))throw Error("Invalid verified drum attack preparation.");
 if((plan.nativeVariableDrumProof||plan.roles.some(r=>r.renderMode===VARIABLE_DRUM_RENDER_MODE))&&!validateNativeVariableDrumPlan(plan))throw Error("Invalid verified variable drum clock.");
 if((plan.nativeLocalVocal||plan.roles.some(r=>r.quietPhraseRotation!==undefined))&&!validateNativeLocalVocalPlan(plan))throw Error("Invalid verified native local vocal placement.");
 if((plan.nativeVocalIntensity||plan.roles.some(r=>r.renderMode===VOCAL_INTENSITY_CLOCK_MODE))&&!validateNativeVocalIntensityPlan(plan))throw Error("Invalid verified vocal intensity clock.");
 if((plan.nativeFusedVocal||plan.roles.some(r=>r.renderMode===FUSED_VOCAL_RENDER_MODE))&&!validateFusedVocalPlan(plan))throw Error("Invalid verified fused vocal preparation.");
 if((plan.nativeMelodicGroupClock?.spectralClockRender||plan.roles.some(r=>r.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE))&&(!validateNativeProtectedSpectralPlan(plan)||!fusedBassLevelsAccepted(plan.nativeMelodicGroupClock!.bassLevels)||!pairedAttackQuartersAccepted(plan.nativeMelodicGroupClock!.actualPairedAttacks)))throw Error("Invalid verified protected spectral group preparation.");
 const modes=plan.roles.filter(r=>r.renderMode!==undefined&&r.renderMode!==TRIPLET_DRUM_LEVEL_MODE&&!isDrumAttackRenderMode(r.renderMode)&&r.renderMode!==DRUM_SOURCE_ATTACK_GAIN_MODE&&r.renderMode!==VARIABLE_DRUM_RENDER_MODE&&r.renderMode!==FUSED_VOCAL_RENDER_MODE&&r.renderMode!==FUSED_INSTRUMENT_SPECTRAL_MODE&&r.renderMode!==PROTECTED_SPECTRAL_CLOCK_MODE&&r.renderMode!==VOCAL_INTENSITY_CLOCK_MODE);
 if(modes.some(r=>r.renderMode==="fused-bass-v1")&&!(plan.nativeStructuredBassPreparation?validateNativeStructuredRhythm(plan):fusedNativeBassPlan(plan)))throw Error("Fused bass requires a coherent selected rhythm pair.");
 if(modes.some(r=>r.renderMode==="bass-source-envelope-v1"||r.renderMode==="bass-source-envelope-v2")||plan.nativeMelodicGroupClock?.bassRenderMode){
  const b=modes[0],o=plan.roles.find(r=>r.role==="other"),v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),proof=plan.nativeMelodicGroupClock;
  if(modes.length!==1||!b||b.role!=="bass"||b.native||!o||o.native||!v?.native||!d?.native||v.sourceId!==plan.leadSourceId||d.sourceId!==plan.leadSourceId||b.sourceId!==o.sourceId||b.sourceId===plan.leadSourceId||b.sourceChecksumSha256!==o.sourceChecksumSha256||b.durationRatio!==o.durationRatio||b.entryFrame!==o.entryFrame||b.pitchSemitones!==o.pitchSemitones||JSON.stringify(b.passes)!==JSON.stringify(o.passes)||!bassSourceEnvelopeEligible(b.durationRatio,b.pitchSemitones)||!proof||proof.bassRenderMode!==b.renderMode||!fusedBassLevelsAccepted(proof.bassLevels)||!pairedAttackQuartersAccepted(proof.actualPairedAttacks)||!proof.pitchChecks.bass.verified||!proof.pitchChecks.other.verified)
   throw Error("Source-envelope bass requires the verified coherent melodic pair.");
 }
 if(plan.nativeVocalPitchProof&&!validateNativeVocalPitchProof(plan))throw Error("Invalid verified vocal pitch proof.");
 if(plan.nativeMelodicPairRepeat?!validateNativeMelodicPairRepeat(plan)||!plan.nativeMelodicGroupClock:(plan.bassRestartTiming||plan.roles.some(r=>r.role==="bass"&&r.restartGapFrames))&&!validateNativeBassQuietRestartPlan(plan))throw Error("Invalid verified bass restart.");
 const roles=plan.nativeDeepBacking?NATIVE_DEEP_ROLES:NATIVE_ROLES;
 if(plan.roles.length!==roles.length||new Set(plan.roles.map(p=>p.role)).size!==roles.length||
  roles.some(role=>!plan.roles.some(p=>p.role===role)))throw Error("Exactly one selection per physical role is required.");
 const meter=plan.nativeMeterAlias,deepRestart=plan.nativeBackingRestart,physical=plan.nativeDrumPhysicalClock,melodic=plan.nativeMelodicRestart,shared=plan.nativeSharedClockDrumRestart,vocalLoop=plan.nativeVocalBackingTiming,restart=deepRestart??meter?.backingRestart??physical?.backingRestart??melodic??shared??vocalLoop;
 if(melodic&&(!validateNativeMelodicRestartPlan(plan,true)||!plan.nativeMelodicGroupClock))throw Error("Invalid verified melodic drum restart.");
 if(shared&&!validateSharedClockDrumRestart(plan))throw Error("Invalid verified shared-clock drum restart.");
 if(physical&&!validatePhysicalDrumClockPlan(plan))throw Error("Invalid verified physical drum clock.");
 if(meter){
  const voice=plan.roles.find(r=>r.role==="vocals")!,drums=plan.roles.find(r=>r.role==="drums")!,bass=plan.roles.find(r=>r.role==="bass")!,other=plan.roles.find(r=>r.role==="other")!;
  if(deepRestart||plan.nativeDeepBacking||voice.native||drums.native||!bass.native||!other.native||voice.sourceId!==drums.sourceId||bass.sourceId!==plan.leadSourceId||other.sourceId!==plan.leadSourceId||
   voice.entryFrame!==meter.entryFrames||drums.entryFrame!==meter.entryFrames||voice.durationRatio!==meter.durationRatio||drums.durationRatio!==meter.durationRatio||drums.pitchSemitones!==0||
   plan.masterBpm!==meter.leadBpm||meter.renderedDrumErrorMs.length!==4||meter.renderedDrumStrengths.length!==4||meter.renderedDrumErrorMs.some(v=>!Number.isFinite(v)||Math.abs(v)>50)||meter.renderedDrumStrengths.some(v=>!Number.isFinite(v)||v<.07)||
   meter.backingRestart.restartFrame!==bass.preparedSourceFrames+meter.backingRestart.gapFrames||meter.backingRestart.restartFrame!==other.preparedSourceFrames+meter.backingRestart.gapFrames)
    throw Error("Meter alias must retain the actual verified native backing and donor group.");
 }
 if(deepRestart&&(!plan.nativeDeepBacking||deepRestart.gapFrames>8820))throw Error("Invalid Deep backing restart.");
 if(restart?plan.roles.some(r=>r.native&&!((physical||melodic||shared)&&r.role==="vocals")?r.nativeBackingRestartGapFrames!==restart.gapFrames||r.passes[1]?.timelineStartFrame!==restart.restartFrame:r.nativeBackingRestartGapFrames!==undefined):plan.roles.some(r=>r.nativeBackingRestartGapFrames!==undefined))throw Error("Native backing restart must preserve the complete coherent group.");
 if(plan.nativeDeepBacking&&(plan.groupBalance||plan.roles.some(p=>p.role==="vocals"?p.native||p.sourceId===plan.leadSourceId||p.pitchSemitones!==0&&(plan.nativeDeepHarmony?.status!=="measured"||plan.nativeDeepHarmony.pitchSemitones!==p.pitchSemitones||plan.nativeDeepHarmony.renderCheck?.frames!==p.preparedOutputFrames||plan.nativeDeepHarmony.renderCheck.quarters.length!==4||plan.nativeDeepHarmony.renderCheck.quarters.some(q=>q.median!==p.pitchSemitones||q.exact<.8||q.n<30||q.n<.7*q.stable)||!verifyNativeDeepRepeatPitch(plan,p)):!p.native||p.sourceId!==plan.leadSourceId)))
  throw Error("Deep backing must preserve all five original accompaniment lanes.");
 return roles;
}
function verifyTripletRestartSource(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]){
 if(!verifyNativeTripletRepeatEdges(plan,stems))throw Error("The verified triplet backing edges no longer match their original sources.");
 const e=plan.nativeMelodicRestart;if(e?.kind!=="measured-triplet-grid-v1")return;
 const drum=stems.find(s=>s.role==="drums"&&s.sourceId===e.sourceId&&s.sourceChecksumSha256===e.sourceChecksumSha256&&s.stemChecksumSha256===e.drumChecksumSha256&&s.sampleRate===44100&&s.pcm.length===e.sourceFrames*2);
 if(!drum||JSON.stringify(measurePhysicalDrumRestartEdge(drum.pcm))!==JSON.stringify(e.edge))throw Error("The verified triplet drum seam no longer matches its source.");
}
export function renderNativeRoleMix(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]):NativeRoleRenderResult{
 if(!verifyCompleteVocalOutroBacking(plan,stems))throw Error("The measured complete-vocal outro no longer matches its backing.");
 if(!verifyStructuralVocalOutroBacking(plan,stems))throw Error("The structural vocal outro no longer matches its backing.");
 verifyTripletRestartSource(plan,stems);
 if(!verifyNativeMelodicPairRepeatSources(plan,stems))throw Error("The verified melodic pair repeat no longer matches its source edges.");
 if(plan.deepVocalBalance?.status==="applied"||plan.nativeTonalOutroFade||plan.nativeStructuralVocalOutro||plan.nativeShortVocalOutro)throw Error("Native role automation requires the exact static renderer.");
 if(plan.nativeStructuredRhythm||plan.nativeDrumLeadIn!==undefined)throw Error("Rhythm lead-in support requires the exact static renderer.");
 const roles=verifiedPhysicalRoles(plan);
 if(plan.nativeVocalGrooveOpening&&!verifyVocalGrooveOpeningSource(plan,stems))throw Error("The measured backing opening no longer matches its source.");
 const tracks={} as Record<NativePhysicalRole,Float32Array>;const sum=new Float32Array(plan.durationFrames*2);
 for(const role of roles){
  const p=plan.roles.find(x=>x.role===role)!;
  if(!p||(p.native&&p.sourceId!==plan.leadSourceId))throw Error("Native source ownership does not match lead.");
  const matches=stems.filter(s=>s.role===role&&s.sourceId===p.sourceId);
  if(matches.length!==1)throw Error("Selected stem is missing or ambiguous.");
  if(plan.nativeVocalBackingTiming&&p.native&&!quietNativeVocalLoopJoin(matches[0]!.pcm))throw Error("The selected backing restart edges are not quiet.");
  if(plan.nativeDrumQuietTail&&p.native&&!verifyRetainedDrumTailSource(p,matches[0]!))throw Error("Native ending is no longer quiet.");
  tracks[role]=renderNativeRoleTrack(p,matches[0]!,plan.durationFrames,(r,prepared)=>{if(r.role==="vocals"&&plan.nativeVocalGrooveOpening&&!verifyVocalGrooveOpeningOutput(plan,prepared))throw Error("The prepared vocal no longer matches its measured opening.");if(!verifyNativeMelodicPairRepeatPrepared(plan,r,prepared))throw Error("The prepared melodic pair repeat no longer matches its measured quiet edges.");});
  const volume=plan.groupBalance?.volume[role]??1;
  if(!Number.isFinite(volume)||volume<0.5||volume>1)throw Error("Invalid group balance gain.");
  for(let i=0;i<sum.length;i++)sum[i]+=tracks[role][i]!*volume;
 }
 return {tracks,mix:finishMashupMix({summed:sum,sampleRate:44100})};
}


/** A linear master is reproducible with editable Studio clips without baking
 * nonlinear limiter processing into each stem. Reserve true-peak headroom
 * and preserve the final source samples, including the end of the lead. */
export function renderNativeRoleStaticMaster(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[],onPrepared?:PreparedRoleObserver,onPlacedRole?:NativePlacedRoleObserver){
 if(onPlacedRole&&(process.env.NODE_ENV!=="test"||!nativeSourceContextGeometry(plan)))throw Error("Placed-role diagnostics require a test-only simple complete source context.");
 if(!verifyShortVocalOutroBacking(plan,stems))throw Error("The measured short-prefix native closure no longer matches its backing.");
 if(!verifyCompleteVocalOutroBacking(plan,stems))throw Error("The measured complete-vocal outro no longer matches its backing.");
 if(!verifyStructuralVocalOutroBacking(plan,stems))throw Error("The structural vocal outro no longer matches its backing.");
 verifyTripletRestartSource(plan,stems);
 if(!verifyNativeMelodicPairRepeatSources(plan,stems))throw Error("The verified melodic pair repeat no longer matches its source edges.");
 if(!validateNativeStructuredRhythm(plan))throw Error("Invalid structured rhythm evidence.");
 if(!validNativeDrumLeadIn(plan))throw Error("Invalid explicit native drum lead-in evidence.");
 const intro=nativeRhythmIntroLanes(plan);
 const balance=plan.deepVocalBalance;
 const changed=balance?.status==="applied";
 if(balance&&!plan.nativeDeepBacking||changed&&(!balance.points?.length||balance.points.length>1024||!Number.isFinite(balance.masterGain)||balance.masterGain!<=0||balance.masterGain!>1||
  balance.points.some((p,i)=>!Number.isSafeInteger(p.timelineMs)||p.timelineMs<0||!Number.isFinite(p.value)||p.value<1||p.value>10**(3/20)+1e-8||i>0&&p.timelineMs<=balance.points![i-1]!.timelineMs)))
  throw Error("Invalid Deep vocal gain envelope.");
 const evaluate=changed?nativeVolumeEvaluator(balance.points!,1):null;
 if(!validateNativeTonalOutroFade(plan)||!verifyTonalOutroSources(plan,stems))throw Error("The measured native tonal outro no longer matches its sources.");
 const fade=plan.nativeTonalOutroFade,fadeAt=fade?Math.floor(fade.startMs*44.1):plan.durationFrames;
 const fadeEvaluate=fade?nativeVolumeEvaluator(nativeTonalOutroAutomation(fade),1):null;
 const fadeDelta=fade?new Float32Array((plan.durationFrames-fadeAt)*2):null;
 const sum=new Float32Array(plan.durationFrames*2);
 let shortPrefixPrior:{startFrame:number;pcm:Float32Array;gain:number}|null=null;
 let structuralPrior:{startFrame:number;prior:Float32Array;current:Float32Array}|null=null;
 if(plan.nativeVocalGrooveOpening&&!verifyVocalGrooveOpeningSource(plan,stems))throw Error("The measured backing opening no longer matches its source.");
 for(const role of verifiedPhysicalRoles(plan)){
   const p=plan.roles.find(r=>r.role===role);
   const matches=stems.filter(s=>s.role===role&&s.sourceId===p?.sourceId);
   if(!p||matches.length!==1||p.native&&p.sourceId!==plan.leadSourceId)throw Error("Invalid selected role.");
   if(plan.nativeVocalBackingTiming&&p.native&&!quietNativeVocalLoopJoin(matches[0]!.pcm))throw Error("The selected backing restart edges are not quiet.");
   if(plan.nativeDrumQuietTail&&p.native&&!verifyRetainedDrumTailSource(p,matches[0]!))throw Error("Native ending is no longer quiet.");
   const pcm=renderNativeRoleTrack(p,matches[0]!,plan.durationFrames,(r,prepared)=>{if(r.role==="vocals"&&plan.nativeVocalGrooveOpening&&!verifyVocalGrooveOpeningOutput(plan,prepared))throw Error("The prepared vocal no longer matches its measured opening.");if(r.role==="drums"&&fade&&!verifyTonalOutroPreparedDrum(plan,prepared))throw Error("The prepared donor no longer verifies its quiet outro.");if(fade&&!verifyFittedTonalOutroPreparedRole(plan,r,prepared))throw Error("The prepared melodic group no longer verifies the measured outro cut.");if(!verifyNativeMelodicPairRepeatPrepared(plan,r,prepared))throw Error("The prepared melodic pair repeat no longer matches its measured quiet edges.");
    if(r.role==="vocals"&&plan.nativeShortVocalOutro){
      const proof=plan.nativeShortVocalOutro;
      if(!verifyShortVocalOutroAudio(plan,matches[0]!,prepared))throw Error("The short-prefix vocal closure no longer matches its measured source.");
      // Reconstruct only the omitted prefix to preserve the previous mix's
      // headroom. It is never added to the returned corrected waveform.
      const prior=cropPreparedRole(prepared,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:proof.vocalEndFrame,clipFrames:proof.preparedCutFrame,pitchSemitones:0,taper:true},0,proof.preparedCutFrame);
      if(!prior)throw Error("The original omitted vocal prefix cannot verify unchanged master headroom.");
      shortPrefixPrior={startFrame:proof.vocalEndFrame,pcm:prior,gain:plan.groupBalance?.volume.vocals??1};
    }
    if(r.role==="vocals"&&plan.nativeStructuralVocalOutro){
      const proof=plan.nativeStructuralVocalOutro;
      if(!verifyStructuralVocalOutroAudio(r,plan.durationFrames,matches[0]!.pcm,prepared,proof))throw Error("The structural vocal outro no longer matches its measured source.");
      const last=r.passes.at(-1)!,start=Math.max(0,last.durationFrames-Math.ceil(.008*44100)-1);
      const extent={sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:last.timelineStartFrame,clipFrames:last.durationFrames,pitchSemitones:0,taper:true};
      const prior=cropPreparedRole(prepared,{...extent,clipFrames:proof.oldPreparedCutFrame},start,proof.oldPreparedCutFrame),current=cropPreparedRole(prepared,extent,start,last.durationFrames);
      if(!prior||!current)throw Error("The original vocal tail could not verify unchanged master headroom.");
      structuralPrior={startFrame:last.timelineStartFrame+start,prior,current};
    }
    onPrepared?.(r,prepared);});
   if(role==="bass"&&plan.nativeStructuredBassPreparation){
     const actual=pcm,sha=createHash("sha256").update(new Uint8Array(actual.buffer,actual.byteOffset,actual.byteLength)).digest("hex");
     if(sha!==plan.nativeStructuredBassPreparation.preparedPcmSha256)throw Error("The final structured Bass preparation no longer matches its measured waveform.");
   }
   const support=intro.find(l=>l.role===role);
   if(support){
     const native=stems.filter(s=>s.role===support.role&&s.sourceId===support.nativeSourceId);
     if(native.length!==1)throw Error("Native rhythm intro source is unavailable.");
     const actual=measureNativeRhythmIntroLane({role:support.role,native:native[0]!,donor:p,preparedTimeline:pcm,plan});
     if(!actual||JSON.stringify(actual)!==JSON.stringify(support))throw Error("Native rhythm intro no longer matches the measured donor silence.");
   }
   const volume=plan.groupBalance?.volume[role]??1;
   if(!Number.isFinite(volume)||volume<0.5||volume>1)throw Error("Invalid group balance gain.");
   // Test-only disposable observer receives a detached copy, never the audible buffer.
   onPlacedRole?.({role,sourceId:p.sourceId,stemChecksumSha256:p.stemChecksumSha256,volume,pcm:pcm.slice()});
   if(role==="vocals"&&evaluate){for(let i=0;i<sum.length;i+=2){const g=evaluate(i/2/44.1);sum[i]+=pcm[i]!*g;sum[i+1]+=pcm[i+1]!*g;}}
   else for(let i=0;i<sum.length;i++)sum[i]+=pcm[i]!*volume;
   if(fadeDelta&&fadeEvaluate&&(role==="bass"||role==="other"))for(let f=fadeAt;f<plan.durationFrames;f++){
     const g=fadeEvaluate(f/44.1)-1;const at=(f-fadeAt)*2;
     fadeDelta[at]!+=pcm[f*2]!*volume*g;fadeDelta[at+1]!+=pcm[f*2+1]!*volume*g;
   }
 }
 for(const lane of intro){const native=stems.find(s=>s.role===lane.role&&s.sourceId===lane.nativeSourceId)!;addNativeRhythmIntro(sum,lane,native,plan.groupBalance?.volume.vocals??1);}
 // Never increase the master because the final fade removed the previous
 // loudest tail. Preserve the original gain and earlier mix when possible.
 let priorPeakDb=fadeDelta?truePeakDb(sum,44100):null;
 if(plan.nativeStructuralVocalOutro){
   if(!structuralPrior)throw Error("The original structural vocal tail was not prepared.");
   const old=Float32Array.from(sum),{startFrame,prior,current}=structuralPrior as {startFrame:number;prior:Float32Array;current:Float32Array};
   for(let i=0;i<prior.length;i++)old[startFrame*2+i]+=prior[i]!-(current[i]??0);
   priorPeakDb=truePeakDb(old,44100);
 }
 if(fadeDelta)for(let i=0;i<fadeDelta.length;i++)sum[fadeAt*2+i]!+=fadeDelta[i]!;
 const peakDb=Math.max(priorPeakDb??-Infinity,truePeakDb(sum,44100));
 // Match the precision stored by the existing worker's volume filter.
 const masterGain=changed?balance.masterGain!:Math.floor(Math.min(1,.95/10**(peakDb/20))*1e6)/1e6;
 if(changed&&10**(peakDb/20)*masterGain>.9500001)throw Error("Deep vocal gain would change native backing headroom.");
 if(!Number.isFinite(masterGain)||masterGain<=0)throw Error("Invalid native role gain.");
 for(let i=0;i<sum.length;i++)sum[i]*=masterGain;
 return {pcm:sum,masterGain};
}
