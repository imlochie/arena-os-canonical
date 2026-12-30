import {measureCoherentPulseBands} from "./native-coherent-pulse-batch";
import {describeSourcePulseCorroboration,measureCoherentPulse,pulseQuarterRange,pulseWrap,weightedPulseEnvelopeSet} from "./native-coherent-pulse";
import type {NativeRoleClock} from "./native-lead-role-clock";
import {normalizedDeepPhysicalRatio as normalized} from "./native-deep-physical-rate-geometry";
export {verifyNativeDeepPhysicalRatePlan} from "./native-deep-physical-rate-geometry";

const bands=["low","middle","upper"] as const;
type Band=typeof bands[number];
export type DeepRateWitness={
 sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;sourceFrames:number;
 originalBpm:number;selectedBpm:number;physicalBpm:number;seedBpm:number;
 sourceStatus:"broadband-clock-supported"|"frequency-corroborated-phase-ambiguous";
 sourceBands:Band[];drumBands:Band[];
 selectedFamily:"same-octave"|"unsupported-three-to-two";
};
export type NativeDeepPhysicalRate={version:"deep-physical-rate-v1";lead:DeepRateWitness;donor:DeepRateWitness;durationRatio:number;previousRatio:number;phase:"unverified"};
const hash=(x:string)=>/^[a-f0-9]{64}$/.test(x);
const octave=(x:number,y:number)=>[.25,.5,1,2,4].some(f=>Math.abs(x/y/f-1)<=.025);
const triple=(x:number,y:number)=>[2/3,3/2].some(f=>Math.abs(x/y/f-1)<=.025);
const legal=(x:number)=>Number.isFinite(x)&&x>=40&&x<=240;
// A fast measured subdivision is not a new song BPM. Keep metadata
// in the original range; the physical verifier independently checks
// envelope resolution, strength, spectral agreement and held-out phase.
const legalPhysical=(x:number)=>Number.isFinite(x)&&x>=40&&x<=480;
const uniquePhysical=(values:readonly number[])=>values.filter(legalPhysical).filter((v,i,a)=>a.slice(0,i).every(x=>Math.abs(x/v-1)>.015));

/** A frequency-only witness for a complete native Deep audition. An
 * incompatible legacy 3:2 selected family must lack independent source/drum
 * support at every available octave before it may be displaced. The
 * alternative must be in the original's own suggested octave family.
 * No phase, bar, downbeat or phrase placement is inferred from frequency. */
export function measureDeepRateWitness(input:{
 sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;sourcePcm:Float32Array;drumPcm:Float32Array;
 originalBpm:number;originalCandidates:readonly number[];selectedBpm:number;
}):DeepRateWitness|null{
 const {sourceId,sourceChecksumSha256,drumChecksumSha256,sourcePcm,drumPcm,originalBpm,selectedBpm}=input;
 const sourceFrames=sourcePcm.length/2,durationMs=sourceFrames/44.1;
 if(!sourceId||!hash(sourceChecksumSha256)||!hash(drumChecksumSha256)||sourceChecksumSha256===drumChecksumSha256||
  sourcePcm===drumPcm||sourcePcm.length!==drumPcm.length||!Number.isInteger(sourceFrames)||durationMs<45000||durationMs>300000||
  !legal(originalBpm)||!legal(selectedBpm)||(!octave(originalBpm,selectedBpm)&&!triple(originalBpm,selectedBpm)))return null;
 const source=weightedPulseEnvelopeSet(sourcePcm),drums=weightedPulseEnvelopeSet(drumPcm);
 const probe=(seedBpm:number)=>{
  const d=measureCoherentPulse({...drums.all,coarseBpm:seedBpm});if(!d?.stable)return null;
  const sourceMeasures=measureCoherentPulseBands(source,seedBpm);
  const s=describeSourcePulseCorroboration({drums:d,broadband:sourceMeasures.all,bands:{low:sourceMeasures.low,middle:sourceMeasures.middle,upper:sourceMeasures.upper}});
  if(s.status==="unverified")return null;
  const dq=pulseQuarterRange(drums.all,d.bpm,durationMs);
  const drumBands:Band[]=[],drumMeasures=measureCoherentPulseBands({low:drums.low,middle:drums.middle,upper:drums.upper},seedBpm);
  for(const b of bands){
   const m=drumMeasures[b];if(!m?.stable)continue;
   if(Math.abs(m.bpm-d.bpm)>.12)return null;
   const q=pulseQuarterRange(drums[b],d.bpm,durationMs);
   if(q.every((v,i)=>v.strength>=.10&&Math.abs(pulseWrap(v.phaseDegrees-dq[i]!.phaseDegrees))<=40))drumBands.push(b);
  }
  const sourceBands=bands.filter(b=>s.supportiveBands.includes(b)&&drumBands.includes(b));
  if(drumBands.length<2||!sourceBands.length||dq.some(q=>q.strength<.10))return null;
  return {physicalBpm:d.bpm,seedBpm,sourceStatus:s.status,sourceBands,drumBands};
 };
 const incompatible=!octave(originalBpm,selectedBpm);
 if(incompatible&&uniquePhysical([selectedBpm,selectedBpm/2,selectedBpm*2,selectedBpm*4]).some(seed=>probe(seed)))return null;
 const ordinary=uniquePhysical([originalBpm,...input.originalCandidates.filter(x=>legal(x)&&octave(x,originalBpm))]).slice(0,4);
 // Only after the ordinary seeds fail, inspect the original's own octave
 // family above the semantic BPM ceiling. A 130-BPM source may have an
 // unambiguous 260 physical subdivision but no distinguished 130 accent.
 const subdivisions=uniquePhysical([originalBpm*2,originalBpm*4,...input.originalCandidates.filter(x=>x>240&&octave(x,originalBpm))]).filter(x=>x>240&&octave(x,originalBpm));
 const candidates=[...ordinary,...subdivisions];
 let chosen:ReturnType<typeof probe>=null;
 for(const seed of candidates){chosen=probe(seed);if(chosen)break;}
 if(!chosen)return null;
 return {sourceId,sourceChecksumSha256,drumChecksumSha256,sourceFrames,originalBpm,selectedBpm,...chosen,selectedFamily:incompatible?"unsupported-three-to-two":"same-octave"};
}
function validWitness(w:DeepRateWitness,c:NativeRoleClock){
 return w.sourceId===c.sourceId&&w.sourceChecksumSha256===c.sourceChecksumSha256&&w.sourceFrames===c.frames&&hash(w.drumChecksumSha256)&&
  w.selectedBpm===c.bpm&&legalPhysical(w.physicalBpm)&&legal(w.originalBpm)&&legalPhysical(w.seedBpm)&&octave(w.seedBpm,w.originalBpm)&&Math.abs(w.physicalBpm/w.seedBpm-1)<=.0201&&
  ["frequency-corroborated-phase-ambiguous","broadband-clock-supported"].includes(w.sourceStatus)&&
  w.sourceBands.length>=1&&w.drumBands.length>=2&&new Set(w.drumBands).size===w.drumBands.length&&new Set(w.sourceBands).size===w.sourceBands.length&&
  w.sourceBands.every(b=>bands.includes(b)&&w.drumBands.includes(b))&&w.drumBands.every(b=>bands.includes(b))&&
  (w.selectedFamily==="same-octave"?octave(w.originalBpm,w.selectedBpm):w.selectedFamily==="unsupported-three-to-two"&&!octave(w.originalBpm,w.selectedBpm)&&triple(w.originalBpm,w.selectedBpm));
}
export function selectNativeDeepPhysicalRate(input:{lead:NativeRoleClock;donor:NativeRoleClock;witnesses:readonly DeepRateWitness[];previousRatio:number}):NativeDeepPhysicalRate|null{
 const {lead,donor,previousRatio}=input;
 const a=input.witnesses.find(w=>w.sourceId===lead.sourceId),b=input.witnesses.find(w=>w.sourceId===donor.sourceId);
 if(!a||!b||!validWitness(a,lead)||!validWitness(b,donor)||lead.sourceId===donor.sourceId||lead.stemChecksums.drums!==a.drumChecksumSha256||
 [a,b].every(w=>w.selectedFamily==="same-octave")||!Number.isFinite(previousRatio)||previousRatio<=0)return null;
 const durationRatio=normalized(b.physicalBpm,a.physicalBpm);
 if(durationRatio<.75||durationRatio>1.33||Math.abs(Math.log(durationRatio/previousRatio))<.08)return null;
 return {version:"deep-physical-rate-v1",lead:a,donor:b,durationRatio,previousRatio,phase:"unverified"};
}
export function validateNativeDeepPhysicalRate(e:NativeDeepPhysicalRate,lead:NativeRoleClock,donor:NativeRoleClock,previousRatio:number){
 const chosen=selectNativeDeepPhysicalRate({lead,donor,witnesses:[e.lead,e.donor],previousRatio});
 return !!chosen&&JSON.stringify(chosen)===JSON.stringify(e);
}
