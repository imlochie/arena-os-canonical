import {verifiedAlias,verifiedOrdinary,type PulseFamily} from "./native-drum-pulse-conflict";
import {selectedVocalActivity} from "./native-selected-vocal-rate";
import {weightedPulseEnvelopeSet,measureCoherentPulse} from "./native-coherent-pulse";
import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const hash=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const bands=["all","middle","upper"] as const;
type BoundFamily={sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;nominalBpm:number;family:PulseFamily};
type VoiceFrequency={sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;frames:number;activity:NonNullable<ReturnType<typeof selectedVocalActivity>>;bpm:number;bands:Record<typeof bands[number],{bpm:number;alternateStrength:number;runnerStrength:number;oldStrength:number;oldDoubleStrength:number;quarterStrengths:number[];phaseSpreadDegrees:number}>};
export type NativeVocalPulseConflict={version:"incoming-vocal-rate-conflict-v1";lead:BoundFamily;donor:BoundFamily;voice:VoiceFrequency;proposedRatio:number;physicalRatio:number;proposedCompleteFrames:number;physicalCompleteFrames:number;phase:"unverified";reason:string};
/** This is deliberately a refusal of one demonstrated coarse-only repeat,
 * not a timing correction. Existing role fit, explicit cues and independently
 * measured pocket are authoritative where present. */
export function eligibleNativeVocalPulseConflict(plan:NativeRoleClockPlan,lead:NativeRoleClock,donor:NativeRoleClock){
 const v=plan.roles.find(r=>r.role==="vocals"),first=v?.passes[0];
 return !!v&&!!first&&plan.roles.length===4&&new Set(plan.roles.map(r=>r.role)).size===4&&v.sourceId===donor.sourceId&&!v.native&&lead.sourceId===plan.leadSourceId&&lead.sourceId!==donor.sourceId&&
  v.sourceChecksumSha256===donor.sourceChecksumSha256&&hash(v.stemChecksumSha256)&&v.stemChecksumSha256===donor.stemChecksums.vocals&&v.pitchSemitones===0&&!v.renderMode&&!v.warpPoints&&!v.quietPhraseRotation&&
  Number.isFinite(v.durationRatio)&&v.durationRatio>=.75&&v.durationRatio<=1.33&&Math.abs(v.durationRatio-1)>.08&&Math.abs(v.durationRatio/(donor.bpm/lead.bpm)-1)<=.025&&
  lead.sampleRate===44100&&donor.sampleRate===44100&&[lead,donor].every(c=>hash(c.sourceChecksumSha256)&&Number.isSafeInteger(c.frames)&&c.frames>=44100*45&&c.frames<=44100*300&&Number.isFinite(c.confidence)&&c.confidence>=.7&&Number.isFinite(c.bpm)&&c.bpm>=40&&c.bpm<=240)&&
  v.preparedSourceFrames===donor.frames&&v.preparedOutputFrames===Math.round(donor.frames*v.durationRatio)&&v.passes.length>=2&&
  first.timelineStartFrame===v.entryFrame&&first.sourceOffsetFrame===0&&first.sourceDurationFrames===donor.frames&&first.durationFrames===v.preparedOutputFrames&&!!first.tempoMap&&first.tempoMap.points.length>=2&&first.tempoMap.points.every(p=>Number.isFinite(p.sourceMs)&&Number.isFinite(p.outputMs)&&Math.abs(p.outputMs-p.sourceMs*v.durationRatio)<.05)&&
  v.passes[1]!.sourceOffsetFrame===0&&v.passes[1]!.timelineStartFrame===first.timelineStartFrame+first.durationFrames&&v.passes[1]!.durationFrames>0&&
  plan.masterBpm===lead.bpm&&plan.durationFrames===lead.frames&&plan.roles.filter(r=>r!==v).every(r=>r.native&&r.sourceId===lead.sourceId&&r.sourceChecksumSha256===lead.sourceChecksumSha256&&hash(r.stemChecksumSha256)&&r.stemChecksumSha256===lead.stemChecksums[r.role]&&r.durationRatio===1&&r.pitchSemitones===0&&!r.renderMode&&r.passes.length===1&&r.passes[0]!.timelineStartFrame===0&&r.passes[0]!.sourceOffsetFrame===0&&r.passes[0]!.sourceDurationFrames===lead.frames&&r.passes[0]!.durationFrames===lead.frames&&r.passes[0]!.tempoMap===null)&&
  !plan.nativeDeepBacking&&!plan.clockRefinement&&!plan.crossPulse&&!plan.nativeMeterAlias&&!plan.nativeVocalIntensity&&!plan.nativeFusedVocal&&!plan.nativeLocalVocal&&!plan.nativeExtendedVocalEntry&&!plan.nativeVocalBackingTiming&&!plan.nativeVocalPitchProof&&!plan.nativeSelectedVocalFrequency&&!plan.nativeVocalPlayOnce&&!plan.nativeManualVocalCue&&!plan.nativeVocalGrooveOpening&&!plan.vocalRestartTiming&&!plan.nativeVocalEnding&&!plan.nativeCompleteVocalOutro&&!plan.nativeVocalBreakdownOpening;
}
/** Existing exact physical family observer, unchanged thresholds. Full source
 * bytes and exact isolated drum bytes are already checksum verified by caller. */
export function measureNativeVocalConflictFamily(c:NativeRoleClock,original:Float32Array,drums:NativeRolePcm,kind:"incoming-alias"|"native-ordinary"):BoundFamily|null{
 if(!hash(c.sourceChecksumSha256)||!hash(drums.stemChecksumSha256)||drums.stemChecksumSha256===c.sourceChecksumSha256||drums.sourceId!==c.sourceId||drums.sourceChecksumSha256!==c.sourceChecksumSha256||drums.role!=="drums"||drums.sampleRate!==44100||c.sampleRate!==44100||
  (kind==="native-ordinary"&&c.stemChecksums.drums!==drums.stemChecksumSha256)||!Number.isInteger(c.frames)||c.frames<44100*45||c.frames>44100*300||original===drums.pcm||original.length!==c.frames*2||drums.pcm.length!==original.length||!Number.isFinite(c.bpm)||c.bpm<40||c.bpm>240)return null;
 const family=kind==="incoming-alias"?verifiedAlias(original,drums.pcm,c.bpm):verifiedOrdinary(original,drums.pcm,c.bpm);
 return family?{sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,drumChecksumSha256:drums.stemChecksumSha256,frames:c.frames,nominalBpm:c.bpm,family}:null;
}
/** Require selected vocal recurrence in two disjoint bands at the alternative
 * rate; broadband must independently support frequency across the same four
 * quarters. As in the explicit vocal rate fitter, old and old-double evidence
 * is measured before choosing an alternative. Broadband phase is never used
 * as placement authority here, and neither is either disjoint band's phase. */
export function measureNativeVocalConflictVoice(c:NativeRoleClock,voice:NativeRolePcm,donor:BoundFamily):VoiceFrequency|null{
 if(donor.sourceId!==c.sourceId||donor.sourceChecksumSha256!==c.sourceChecksumSha256||donor.frames!==c.frames||donor.nominalBpm!==c.bpm||donor.family.factor===1||
  voice.sourceId!==c.sourceId||voice.sourceChecksumSha256!==c.sourceChecksumSha256||voice.stemChecksumSha256!==c.stemChecksums.vocals||!hash(voice.stemChecksumSha256)||voice.stemChecksumSha256===donor.drumChecksumSha256||voice.role!=="vocals"||voice.sampleRate!==44100||voice.pcm.length!==c.frames*2)return null;
 const activity=selectedVocalActivity(voice.pcm);if(!activity)return null;
 const env=weightedPulseEnvelopeSet(voice.pcm),results={} as VoiceFrequency["bands"];
 for(const band of bands){const e=env[band],envelope=e.envelope.subarray(Math.ceil(activity.vocalStartMs/e.frameMs),Math.floor(activity.vocalEndMs/e.frameMs));
  const probe=(coarseBpm:number)=>measureCoherentPulse({envelope,frameMs:e.frameMs,coarseBpm});
  const old=probe(c.bpm),doubled=probe(c.bpm*2),alt=probe(donor.family.bpm);
  if(!old||!doubled||!alt||old.stable||doubled.stable||!alt.runner||alt.train<alt.runner.strength*1.35||alt.train<.15||alt.train<2*Math.max(old.train,doubled.train)||
   alt.quarters.length!==4||alt.quarters.some(q=>q.strength<.04)||alt.quarters.filter(q=>q.strength>=.1).length<3||
   (band!=="all"&&alt.maxPhaseDegrees>45)||Math.abs(alt.bpm-donor.family.bpm)>.15)return null;
  results[band]={bpm:alt.bpm,alternateStrength:alt.train,runnerStrength:alt.runner.strength,oldStrength:old.train,oldDoubleStrength:doubled.train,quarterStrengths:alt.quarters.map(q=>q.strength),phaseSpreadDegrees:alt.maxPhaseDegrees};
 }
 const bpms=bands.map(b=>results[b].bpm).sort((a,b)=>a-b);if(bpms[2]!-bpms[0]!>.15)return null;
 return {sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:voice.stemChecksumSha256,frames:c.frames,activity,bpm:bpms[1]!,bands:results};
}
export function describeNativeVocalPulseConflict(input:{plan:NativeRoleClockPlan;leadClock:NativeRoleClock;donorClock:NativeRoleClock;lead:BoundFamily;donor:BoundFamily;voice:VoiceFrequency}):NativeVocalPulseConflict|null{
 const {plan,leadClock,donorClock,lead,donor,voice}=input;
 const match=(w:BoundFamily,c:NativeRoleClock)=>w.sourceId===c.sourceId&&w.sourceChecksumSha256===c.sourceChecksumSha256&&w.nominalBpm===c.bpm&&w.frames===c.frames&&hash(w.drumChecksumSha256)&&Number.isFinite(w.family.bpm)&&w.family.bpm>0;
 if(!eligibleNativeVocalPulseConflict(plan,leadClock,donorClock)||!match(lead,leadClock)||!match(donor,donorClock)||lead.drumChecksumSha256!==leadClock.stemChecksums.drums||lead.family.factor!==1||![1.5,2/3].includes(donor.family.factor)||
  voice.sourceId!==donor.sourceId||voice.sourceChecksumSha256!==donor.sourceChecksumSha256||voice.frames!==donor.frames||voice.stemChecksumSha256!==donorClock.stemChecksums.vocals||voice.stemChecksumSha256===donor.drumChecksumSha256||!Number.isFinite(voice.bpm)||Math.abs(voice.bpm-donor.family.bpm)>.15)return null;
 const v=plan.roles.find(r=>r.role==="vocals")!,ratio=donor.family.bpm/lead.family.bpm,physicalCompleteFrames=Math.round(donor.frames*ratio);
 // The wrong rate caused a literal extra vocal pass. Only refuse when the
 // independently measured physical duration would no longer require that pass.
 if(ratio<.75||ratio>1.33||Math.abs(Math.log(v.durationRatio/ratio))<Math.log(1.10)||physicalCompleteFrames<lead.frames)return null;
 return {version:"incoming-vocal-rate-conflict-v1",lead,donor,voice,proposedRatio:v.durationRatio,physicalRatio:ratio,proposedCompleteFrames:v.preparedOutputFrames,physicalCompleteFrames,phase:"unverified",
 reason:"The complete original recordings and isolated drums, together with the selected vocalist, independently support a different physical pulse relationship ("+lead.family.bpm.toFixed(2)+" and "+donor.family.bpm.toFixed(2)+" BPM). The automatic "+v.durationRatio.toFixed(3)+"x duration would repeat the singer; a measured "+ratio.toFixed(3)+"x relationship would not. No complete phrase, harmonic or backing-restart fit has been verified for the alternate rate. Choose another pairing or inspect a different completed separation; no audio or timing was changed."};
}
