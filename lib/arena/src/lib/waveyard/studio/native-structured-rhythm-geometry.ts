import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeStructuredRhythmProof} from "./native-structured-rhythm-fit";
import {nativeRhythmTextureAccepted} from "./native-rhythm-texture-geometry";
import {DRUM_SOURCE_ATTACK_GAIN_MODE} from "./native-drum-source-attack-gain";
import {structuredDrumGainAccepted} from "./native-structured-drum-gain-geometry";
import {validNativeRhythmIntroSupport} from "./native-rhythm-intro-geometry";
import {validateStructuredBassPreparation} from "./native-structured-bass-geometry";
const sha=(x:string)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const finite=(x:number)=>Number.isFinite(x);
const unit=(x:number)=>finite(x)&&x>=0&&x<=1+1e-8;
/** Serialized proof binds the exact two selected role sources and their first
 * complete performance. It is not permitted to override a stronger existing
 * accepted clock or to claim a bass pitch through an unmeasured silent gap. */
function validateLegacyNativeStructuredRhythm(plan:NativeRoleClockPlan&{nativeStructuredRhythm?:NativeStructuredRhythmProof}):boolean{
 const e=plan.nativeStructuredRhythm;if(!e)return !plan.roles.some(r=>r.renderMode===DRUM_SOURCE_ATTACK_GAIN_MODE);
 const v=plan.roles.find(r=>r.role==="vocals"),o=plan.roles.find(r=>r.role==="other"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass");
 if(e.version!=="structured-rhythm-v1"||plan.roles.length!==4||!v||!o||!d||!b||!v.native||!o.native||d.native||b.native||
 plan.nativeCoherentRhythm||plan.nativeDeepBacking||plan.crossPulse||plan.nativeMeterAlias||plan.nativeDrumPhysicalClock||plan.nativeManualVocalCue||plan.nativeBackingRepeatCue||plan.nativeFusedBass||plan.nativeDeepPhysicalRate||plan.nativeVocalEnding||plan.nativeLocalVocal||plan.nativeVocalIntensity||plan.nativeMelodicGroupClock||plan.nativeRepeatedDrumPocket||plan.nativeDrumAttackProof||plan.nativeVariableDrumProof||plan.nativeDrumQuietTail||plan.nativeTripletDrumClock||
 v.sourceId!==plan.leadSourceId||o.sourceId!==v.sourceId||d.sourceId===v.sourceId||b.sourceId!==d.sourceId||v.sourceChecksumSha256!==e.leadSourceChecksum||o.sourceChecksumSha256!==e.leadSourceChecksum||v.stemChecksumSha256!==e.leadVocalChecksum||o.stemChecksumSha256!==e.leadOtherChecksum||
 d.sourceChecksumSha256!==e.donorSourceChecksum||b.sourceChecksumSha256!==e.donorSourceChecksum||d.stemChecksumSha256!==e.donorDrumChecksum||b.stemChecksumSha256!==e.donorBassChecksum||
 ![e.leadSourceChecksum,e.leadVocalChecksum,e.leadOtherChecksum,e.donorSourceChecksum,e.nativeDrumChecksum,e.nativeBassChecksum,e.donorDrumChecksum,e.donorBassChecksum].every(sha)||
 ![e.leadBpm,e.donorBpm,e.leadRawBpm,e.donorRawDoubleBpm,e.previousRatio,e.durationRatio].every(finite)||e.leadBpm<=0||e.donorBpm<=0||
 Math.abs(e.leadBpm-e.leadRawBpm)>.12||Math.abs(e.donorBpm*2-e.donorRawDoubleBpm)>.12||e.durationRatio!==e.donorBpm/e.leadBpm||plan.masterBpm!==e.leadBpm||
 e.durationRatio<.75||e.durationRatio>1.33||e.previousRatio<=0||Math.abs(e.durationRatio/e.previousRatio-1)>.02||
 d.durationRatio!==e.durationRatio||b.durationRatio!==e.durationRatio||d.entryFrame!==e.entryFrame||b.entryFrame!==e.entryFrame||
 d.pitchSemitones!==0||e.bassPitchSemitones!==b.pitchSemitones||!Number.isInteger(b.pitchSemitones)||b.pitchSemitones===0||Math.abs(b.pitchSemitones)>4||
 !Number.isSafeInteger(e.entryFrame)||e.entryFrame<0||e.entryFrame>Math.round(17*60000/e.leadBpm*44.1)||
 !Array.isArray(d.passes)||!Array.isArray(b.passes)||d.passes.length!==1||b.passes.length!==1||d.preparedSourceFrames!==b.preparedSourceFrames||d.preparedOutputFrames!==b.preparedOutputFrames||
 d.preparedOutputFrames!==Math.round(d.preparedSourceFrames*e.durationRatio)||plan.durationFrames!==e.entryFrame+d.preparedOutputFrames||
 [d,b].some(r=>r.passes[0]?.sourceOffsetFrame!==0||r.passes[0]?.sourceDurationFrames!==r.preparedSourceFrames||r.passes[0]?.durationFrames!==r.preparedOutputFrames||r.passes[0]?.timelineStartFrame!==e.entryFrame)||
 !e.sourcePhase||![e.sourcePhase.train,e.sourcePhase.heldout].every(x=>finite(x)&&x>=.30&&x<=1)||!Number.isSafeInteger(e.sourcePhase.windows)||e.sourcePhase.windows<16||Math.round(e.sourcePhase.entryMs*44.1)!==e.entryFrame||
 !nativeRhythmTextureAccepted(e.texture)||Math.abs(e.texture.periodMs-60000/e.leadBpm)>1e-6||Math.abs(e.texture.spanMs-v.preparedSourceFrames/44.1)>1e-6||
 !Array.isArray(e.pairedErrorMs)||e.pairedErrorMs.length!==4||e.pairedErrorMs.some(x=>!finite(x)||Math.abs(x)>35)||
 !Array.isArray(e.pitchQuarters)||e.pitchQuarters.length!==4||e.pitchQuarters.some(x=>!finite(x.expectedMs)||x.expectedMs<3000||!unit(x.coverage)||x.coverage<.8||!unit(x.exact)||x.exact<.9)||
 !e.intro||!validNativeRhythmIntroSupport(plan,e.intro)||e.intro.lanes.some(l=>l.nativeStemChecksumSha256!==(l.role==="bass"?e.nativeBassChecksum:e.nativeDrumChecksum)))return false;
 // The source-only evidence refers to an intact native vocalist and an
 // unwarped complete/repeated native Instruments lane. A modified source
 // geometry, preparation or gain mode cannot borrow this proof.
 if(![v,o].every(r=>r.entryFrame===0&&r.durationRatio===1&&r.pitchSemitones===0&&r.preparedSourceFrames===v.preparedSourceFrames&&r.preparedOutputFrames===r.preparedSourceFrames&&Array.isArray(r.passes))||
  plan.roles.some(r=>r.renderMode!==undefined&&(r!==d||r.renderMode!==DRUM_SOURCE_ATTACK_GAIN_MODE)||r.warpPoints!==undefined||r.quietPhraseRotation!==undefined||r.nativeRepeatStartFrame!==undefined||r.nativeBackingRestartGapFrames!==undefined||r.restartGapFrames!==undefined||r.vocalPlayOnce!==undefined)||
  !Number.isSafeInteger(v.preparedSourceFrames)||v.preparedSourceFrames<45*44100||v.preparedSourceFrames>360*44100||
  !Number.isSafeInteger(d.preparedSourceFrames)||d.preparedSourceFrames<45*44100||d.preparedSourceFrames>360*44100||
  !Number.isSafeInteger(plan.durationFrames)||plan.durationFrames<=v.preparedSourceFrames||plan.durationFrames>3*v.preparedSourceFrames||
  v.passes.length!==1||o.passes.length!==Math.ceil(plan.durationFrames/o.preparedSourceFrames)||
  [v,o].some(r=>r.passes.some((p,i)=>p.timelineStartFrame!==i*r.preparedSourceFrames||p.durationFrames!==Math.min(r.preparedSourceFrames,plan.durationFrames-i*r.preparedSourceFrames)||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==p.durationFrames||p.tempoMap!==null)))return false;
 if(!structuredDrumGainAccepted(e.attackGain,d,e.texture,e.pairedErrorMs))return false;
 if(plan.groupBalance){const g=plan.groupBalance;if(g.anchorSourceId!==v.sourceId||g.fittedRoles.length!==2||!g.fittedRoles.includes("bass")||!g.fittedRoles.includes("drums")||g.volume.vocals!==g.volume.other||g.volume.bass!==g.volume.drums||Object.values(g.volume).some(x=>!finite(x)||x<.5||x>1))return false;}
 if(!Array.isArray(e.voiceQuarters)||e.voiceQuarters.length!==4)return false;
 const bridge=e.intro.lanes.find(l=>l.role==="bass"),span=v.preparedSourceFrames/44.1;
 let supported=0;
 for(const [i,w] of e.voiceQuarters.entries()){
  if(![w.nativeDissonance,w.actualDissonance,w.unshiftedDissonance].every(unit)||![w.confidentVoiceFrames,w.nativeOverlap,w.actualOverlap].every(x=>Number.isSafeInteger(x)&&x>=0)||w.confidentVoiceFrames<100||w.nativeOverlap<50||
   w.nativeOverlap>w.confidentVoiceFrames||w.actualOverlap>w.confidentVoiceFrames)return false;
  if(w.actualOverlap<50){if(!bridge||bridge.cutoffMs<(i+1)*span/4)return false;}
  else{supported++;if(w.actualDissonance>w.nativeDissonance+.07||w.actualDissonance>w.unshiftedDissonance-.12)return false;}
 }
 return supported>=3;
}

/** Preserve the original structured-rhythm verifier and evidence exactly.
 * A separate receipt validates a later Bass-only preparation, then checks
 * the unchanged original geometry as it was originally accepted. */
export function validateNativeStructuredRhythm(plan:NativeRoleClockPlan):boolean{
 if(plan.nativeStructuredBassPreparation===undefined)return validateLegacyNativeStructuredRhythm(plan);
 try{
  if(!validateStructuredBassPreparation(plan))return false;
  const {nativeStructuredBassPreparation:_,...legacy}=plan;
  return validateLegacyNativeStructuredRhythm({...legacy,roles:plan.roles.map(r=>{
   if(r.role!=="bass")return r;
   const {renderMode:__,...original}=r;return original;
  })});
 }catch{return false;}
}
