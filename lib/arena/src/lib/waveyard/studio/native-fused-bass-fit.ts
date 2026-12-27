import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {weightedPulseEnvelope,pulseQuarterRange,pulseWrap} from "./native-coherent-pulse";
import {fusedNativeBassPlan,type NativeRoleClockPlan,type NativeRolePlacement} from "./native-lead-role-clock";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {broadBandAttackEnvelope,pairedAttackQuarters,pairedAttackQuartersAccepted,measureFusedBassLevels,fusedBassLevelsAccepted,measuredFusedBassPitch,fusedBassPitchAccepted} from "./native-fused-bass-evidence";
export type NativeFusedBassEvidence={
 version:"fused-bass-v1";
 sourceFrames:number;
 preparedFrames:number;
 pitchSemitones:number;
 durationRatio:number;
 pairedAttackQuarters:NonNullable<ReturnType<typeof pairedAttackQuarters>>;
 levelQuarters:NonNullable<ReturnType<typeof measureFusedBassLevels>>;
 pitchQuarters:ReturnType<typeof measuredFusedBassPitch>;
 relativeGroupErrorMs?:number[];
};
function verified(p:NativeRolePlacement,s:NativeRolePcm|undefined):s is NativeRolePcm{
 return !!s&&s.role===p.role&&s.sourceId===p.sourceId&&s.sourceChecksumSha256===p.sourceChecksumSha256&&s.stemChecksumSha256===p.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===p.preparedSourceFrames*2;
}
/** Candidate is selected from intent and verified exact source identity first.
 * Only actual rendered source-to-donor attack, note and level evidence may
 * approve the new transform. No or weak evidence means leave the legacy mode.
 * First whole donor pass is checked; all repeats use its identical prefix. */
export function fitNativeFusedBass(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):NativeRoleClockPlan|null{
 const candidate=fusedNativeBassPlan(plan);
 // Bound incremental whole-source verification memory. Longer arrangements
 // retain the previously verified legacy renderer, without shortening a stem.
 if(!candidate||candidate.durationFrames>44100*360||candidate.durationFrames<44100*45)return null;
 const bass=candidate.roles.find(r=>r.role==="bass")!,drums=candidate.roles.find(r=>r.role==="drums")!;
 const sourceBass=selected.find(s=>s.role==="bass"&&s.sourceId===bass.sourceId),sourceDrums=selected.find(s=>s.role==="drums"&&s.sourceId===drums.sourceId);
 if(!verified(bass,sourceBass)||!verified(drums,sourceDrums))return null;
 const ratio=bass.durationRatio,sourceMs=bass.preparedSourceFrames/44.1,preparedMs=bass.preparedOutputFrames/44.1;
 if(preparedMs<45000)return null;
 const native=candidate.nativeCoherentRhythm;
 const nativeSpan=candidate.roles.find(r=>r.role==="vocals")!.preparedSourceFrames/44.1,donorSpan=(nativeSpan-bass.entryFrame/44.1)/ratio;
 const bassCheck=(()=>{
  const actual=renderNativeRoleTrack(bass,sourceBass,candidate.durationFrames);
  const first=actual.subarray(bass.entryFrame*2,(bass.entryFrame+bass.preparedOutputFrames)*2);
  const levelQuarters=measureFusedBassLevels(sourceBass.pcm,first,ratio);
  if(!fusedBassLevelsAccepted(levelQuarters))return null;
  const pitchQuarters=measuredFusedBassPitch(detectBassPitchSegments(downsampleToAnalysisPcm(sourceBass.pcm)),detectBassPitchSegments(downsampleToAnalysisPcm(first)),sourceMs,ratio,bass.pitchSemitones);
  if(!fusedBassPitchAccepted(pitchQuarters))return null;
  return {source:broadBandAttackEnvelope(sourceBass.pcm),prepared:broadBandAttackEnvelope(first),
   levelQuarters:levelQuarters!,pitchQuarters,
   ...(native?{sourcePulse:pulseQuarterRange(weightedPulseEnvelope(sourceBass.pcm),native.donorBpm,donorSpan),
    actualPulse:pulseQuarterRange(weightedPulseEnvelope(actual),native.leadBpm,nativeSpan)}:{})};
 })();
 if(!bassCheck)return null;
 const drumCheck=(()=>{
  const actual=renderNativeRoleTrack(drums,sourceDrums,candidate.durationFrames);
  const first=actual.subarray(drums.entryFrame*2,(drums.entryFrame+drums.preparedOutputFrames)*2);
  return {source:broadBandAttackEnvelope(sourceDrums.pcm),prepared:broadBandAttackEnvelope(first),
   ...(native?{sourcePulse:pulseQuarterRange(weightedPulseEnvelope(sourceDrums.pcm),native.donorBpm,donorSpan),
    actualPulse:pulseQuarterRange(weightedPulseEnvelope(actual),native.leadBpm,nativeSpan)}:{})};
 })();
 const attackQuarters=pairedAttackQuarters({sourceBass:bassCheck.source,sourceDrums:drumCheck.source,preparedBass:bassCheck.prepared,preparedDrums:drumCheck.prepared,durationMs:preparedMs,ratio});
 if(!pairedAttackQuartersAccepted(attackQuarters))return null;
 let relativeGroupErrorMs:number[]|undefined;
 if(native){
  const rb=bassCheck.actualPulse!,sb=bassCheck.sourcePulse!,rd=drumCheck.actualPulse!,sd=drumCheck.sourcePulse!;
  relativeGroupErrorMs=rb.map((v,i)=>pulseWrap((v.phaseDegrees-rd[i]!.phaseDegrees)-(sb[i]!.phaseDegrees-sd[i]!.phaseDegrees))/360*(60000/native.leadBpm));
  if(rb.some((v,i)=>v.strength<.03||sb[i]!.strength<.03||Math.abs(relativeGroupErrorMs![i]!)>35))return null;
 }
 const evidence:NativeFusedBassEvidence={version:"fused-bass-v1",sourceFrames:bass.preparedSourceFrames,preparedFrames:bass.preparedOutputFrames,
  pitchSemitones:bass.pitchSemitones,durationRatio:ratio,pairedAttackQuarters:attackQuarters!,levelQuarters:bassCheck.levelQuarters,pitchQuarters:bassCheck.pitchQuarters,
  ...(relativeGroupErrorMs?{relativeGroupErrorMs}:{})};
 // The old coherent clock evidence describes the same native drums, but the
 // pitch and group error now come from the actual mode selected for playback.
 return {...candidate,nativeFusedBass:evidence,
  ...(native&&relativeGroupErrorMs?{nativeCoherentRhythm:{...native,relativeGroupErrorMs,pitchQuarters:bassCheck.pitchQuarters}}:{})};
}
