import {weightedPulseEnvelope,weightedPulseEnvelopeSet,measureCoherentPulse,describeSourcePulseCorroboration,type PulseSpectralGroup} from "./native-coherent-pulse";
import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
type Pulse=NonNullable<ReturnType<typeof measureCoherentPulse>>;
type Env=ReturnType<typeof weightedPulseEnvelope>;
export type PulseFamily={factor:number;bpm:number;originalBpm:number;drumBpm:number;lowerOriginalBpm:number;lowerDrumBpm:number;supportiveBands:PulseSpectralGroup[]};
export type NativeDrumPulseConflict={
 version:"one-sided-physical-meter-conflict-v1";leadSourceChecksum:string;leadDrumChecksum:string;donorSourceChecksum:string;donorDrumChecksum:string;
 lead:PulseFamily;donor:PulseFamily;proposedRatio:number;physicalRatio:number;reason:string;
};
const fit=(e:Env,bpm:number)=>measureCoherentPulse({...e,coarseBpm:bpm});
const agree=(a:Pulse|null,b:Pulse|null)=>!!a&&!!b&&Math.abs(a.bpm-b.bpm)<=.12;
const related=(lower:Pulse|null,upper:Pulse|null)=>!!lower&&!!upper&&Math.abs(lower.bpm*2-upper.bpm)<=.16;
/** A different alias is supported only when the reported fundamental is
 * genuinely weak in both complete source and isolated percussion, a fixed
 * alternative lower subdivision is independently corroborated, and the
 * doubled pulse remains strong throughout both recordings. We report a
 * contradiction, never pick an automatic phase or turn the estimate into
 * a new arrangement. The ordinary clock and ratio remain unchanged. */
export function verifiedAlias(originalPcm:Float32Array,drumPcm:Float32Array,nominal:number):PulseFamily|null{
 const raw=weightedPulseEnvelope(originalPcm),drum=weightedPulseEnvelope(drumPcm),baseRaw=fit(raw,nominal),baseDrum=fit(drum,nominal);
 if(!baseRaw||!baseDrum||baseRaw.stable||baseDrum.stable)return null;
 const candidates:[number,Pulse,Pulse,Pulse,Pulse][]=[];
 for(const factor of [1.5,2/3]){
  const target=nominal*factor,upperRaw=fit(raw,target*2),upperDrum=fit(drum,target*2),lowerRaw=fit(raw,target),lowerDrum=fit(drum,target);
  if(!upperRaw?.stable||!upperDrum?.stable||!lowerRaw||!lowerDrum?.stable||!agree(upperRaw,upperDrum)||!agree(lowerRaw,lowerDrum)||
   !related(lowerRaw,upperRaw)||!related(lowerDrum,upperDrum)||baseRaw.train>lowerRaw.train*.45||baseDrum.train>lowerDrum.train*.45)continue;
  candidates.push([factor,upperRaw,upperDrum,lowerRaw,lowerDrum]);
 }
 if(candidates.length!==1)return null;
 const [factor,upperRaw,upperDrum,lowerRaw,lowerDrum]=candidates[0]!,bands=weightedPulseEnvelopeSet(originalPcm),f=nominal*factor;
 const bandFits={low:fit(bands.low,f),middle:fit(bands.middle,f),upper:fit(bands.upper,f)};
 const corroboration=describeSourcePulseCorroboration({drums:lowerDrum,broadband:lowerRaw,bands:bandFits});
 if(corroboration.status==="unverified"||!corroboration.supportiveBands.length)return null;
 return {factor,bpm:(upperRaw.bpm+upperDrum.bpm)/4,originalBpm:upperRaw.bpm,drumBpm:upperDrum.bpm,lowerOriginalBpm:lowerRaw.bpm,lowerDrumBpm:lowerDrum.bpm,supportiveBands:corroboration.supportiveBands as PulseSpectralGroup[]};
}
export function verifiedOrdinary(originalPcm:Float32Array,drumPcm:Float32Array,nominal:number):PulseFamily|null{
 const raw=weightedPulseEnvelope(originalPcm),drum=weightedPulseEnvelope(drumPcm),lowerRaw=fit(raw,nominal),lowerDrum=fit(drum,nominal),upperRaw=fit(raw,nominal*2),upperDrum=fit(drum,nominal*2);
 if(!lowerRaw?.stable||!lowerDrum||!upperRaw?.stable||!upperDrum?.stable||!agree(lowerRaw,lowerDrum)||!agree(upperRaw,upperDrum)||!related(lowerRaw,upperRaw)||!related(lowerDrum,upperDrum))return null;
 return {factor:1,bpm:(upperRaw.bpm+upperDrum.bpm)/4,originalBpm:upperRaw.bpm,drumBpm:upperDrum.bpm,lowerOriginalBpm:lowerRaw.bpm,lowerDrumBpm:lowerDrum.bpm,supportiveBands:[]};
}
/** A coarse-only drum replacement need not be audibly bad simply because
 * its pulse family is uncertain. Only refuse an independently demonstrated
 * contradiction, and never override a previously certified rhythmic fit.
 * A possible 3:2 polyrhythm is not certified merely by its tempo ratio. */
export function eligibleNativeDrumPulseConflict(plan:NativeRoleClockPlan){
 const d=plan.roles.find(r=>r.role==="drums");
 return !!d&&!d.native&&plan.roles.length===4&&plan.roles.filter(r=>r.role!=="drums").every(r=>r.native&&r.sourceId===plan.leadSourceId)&&
  Number.isFinite(d.durationRatio)&&(d.durationRatio<.92||d.durationRatio>1.08)&&!plan.clockRefinement&&!plan.crossPulse&&!plan.nativeDrumPhysicalClock&&!plan.nativeTripletDrumClock&&!plan.nativeSharedClockDrumRestart&&!plan.nativeMeterAlias&&!plan.nativeVariableDrumProof&&!plan.nativeRepeatedDrumPocket&&!plan.nativeDrumEntry&&!plan.nativeStructuredRhythm&&!plan.nativeCoherentRhythm&&!d.renderMode;
}
export function describeNativeDrumPulseConflict(input:{plan:NativeRoleClockPlan;lead:NativeRoleClock;donor:NativeRoleClock;leadOriginal:Float32Array;donorOriginal:Float32Array;leadDrums:NativeRolePcm;donorDrums:NativeRolePcm}):NativeDrumPulseConflict|null{
 const {plan,lead,donor,leadOriginal,donorOriginal,leadDrums,donorDrums}=input;
 const valid=(s:NativeRolePcm,c:NativeRoleClock,orig:Float32Array)=>s.sourceId===c.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&s.role==="drums"&&s.stemChecksumSha256===c.stemChecksums.drums&&s.sampleRate===44100&&c.sampleRate===44100&&Number.isSafeInteger(c.frames)&&c.frames>0&&s.pcm.length===c.frames*2&&orig.length===c.frames*2&&/^[a-f0-9]{64}$/.test(s.stemChecksumSha256)&&/^[a-f0-9]{64}$/.test(c.sourceChecksumSha256);
 const d=plan.roles.find(r=>r.role==="drums");
 if(!eligibleNativeDrumPulseConflict(plan)||!d||lead.sourceId!==plan.leadSourceId||donor.sourceId!==d.sourceId||donorDrums.stemChecksumSha256!==d.stemChecksumSha256||!Number.isFinite(lead.confidence)||!Number.isFinite(donor.confidence)||lead.confidence<.7||donor.confidence<.7||!valid(leadDrums,lead,leadOriginal)||!valid(donorDrums,donor,donorOriginal))return null;
 const la=verifiedAlias(leadOriginal,leadDrums.pcm,lead.bpm),da=verifiedAlias(donorOriginal,donorDrums.pcm,donor.bpm);
 if(!!la===!!da)return null; // no competing one-sided family decision
 const l=la??verifiedOrdinary(leadOriginal,leadDrums.pcm,lead.bpm),r=da??verifiedOrdinary(donorOriginal,donorDrums.pcm,donor.bpm);
 if(!l||!r)return null;
 const physicalRatio=r.bpm/l.bpm;
 if(physicalRatio<.75||physicalRatio>1.33||Math.abs(Math.log(d.durationRatio/physicalRatio))<Math.log(1.10))return null;
 return {version:"one-sided-physical-meter-conflict-v1",leadSourceChecksum:lead.sourceChecksumSha256,leadDrumChecksum:leadDrums.stemChecksumSha256,donorSourceChecksum:donor.sourceChecksumSha256,donorDrumChecksum:donorDrums.stemChecksumSha256,lead:l,donor:r,proposedRatio:d.durationRatio,physicalRatio,
  reason:"The complete original and isolated drums independently support a different physical beat relationship ("+l.bpm.toFixed(2)+" and "+r.bpm.toFixed(2)+" BPM). The coarse "+d.durationRatio.toFixed(3)+"x fit conflicts with the measured "+physicalRatio.toFixed(3)+"x rate, and no selected-role cross-meter groove has been verified. Keep the original drums or choose another pairing; no automatic timing was forced."};
}
