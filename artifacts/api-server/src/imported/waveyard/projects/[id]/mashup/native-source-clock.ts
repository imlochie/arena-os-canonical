import {measureCoherentPulseBands} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse-batch";
import {analyseStereoPcm,downsampleToAnalysisPcm,measuredIsolatedDrumPhaseGrid} from "@workspace/arena/lib/waveyard/studio/mashup";
import {measurePulseEvidence,type PulseEvidence} from "@workspace/arena/lib/waveyard/studio/native-cross-pulse";
import {weightedPulseEnvelopeSet} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse";
import {corroborateSharedPulseGrid} from "@workspace/arena/lib/waveyard/studio/native-shared-pulse-clock";
import {onsetEnvelope,detectSpectralAttacks,detectDrumTransients} from "@workspace/arena/lib/waveyard/worker-local/analysis-engine";
import {recoverSpectralDrumPulse} from "@workspace/arena/lib/waveyard/worker-local/spectral-drum-pulse";
import type {NativeRoleClock} from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";

export type NativeClockMetadata=Pick<NativeRoleClock,"bpm"|"confidence"|"beatGridMs"|"bpmCandidates">;
type TempoReading={bpm:number|null;bpmConfidence:number|null};
export type NativeClockAssessment=
 | {ok:true;metadata:NativeClockMetadata;sharedPulseRecovery?:true;spectralDrumRecovery?:true}
 | {ok:false;reason:string};

export function incompatibleWeakClock(source:TempoReading,drum:TempoReading,verifiedDrumPhase:boolean):boolean{
 if(verifiedDrumPhase||!source.bpm||!drum.bpm||source.bpmConfidence===null||drum.bpmConfidence===null||
  !Number.isFinite(source.bpmConfidence)||!Number.isFinite(drum.bpmConfidence))return false;
 // Beat-grid confidence can be high for a grid projected from a very weak
 // period estimate. Two independently weak, incompatible families are not
 // resolved by that grid confidence. Strong or corroborated clocks retain
 // all existing selection logic.
 return source.bpmConfidence<.2&&drum.bpmConfidence<.2&&
  ![.5,1,2].some(k=>Math.abs(drum.bpm!/source.bpm!-k)/k<.025);
}
const supported=(p:PulseEvidence)=>p.windows>=4&&Math.min(p.first,p.second)>=.15&&
 Math.min(p.firstSupport,p.secondSupport)>=.66;

/** Only assess the actually selected family, not the reference mix or a
 * newly invented tempo. Source and isolated drum transients must both
 * independently recur across the two halves at one shared pulse period. */
export function corroboratedWeakClock(source:readonly PulseEvidence[],drums:readonly PulseEvidence[]):boolean{
 return source.some(a=>supported(a)&&drums.some(b=>Math.abs(a.periodMs-b.periodMs)<1e-6&&supported(b)));
}

/** Frequency-only corroboration. The phase still comes from actual isolated
 * drum attacks. A stable conflicting raw band is a veto, not something to
 * discard while shopping for supportive evidence. */
export function nativeSpectralFrequencyCorroborated(bpm:number,broad:{bpm:number;stable:boolean}|null,bands:readonly ({bpm:number;stable:boolean}|null)[]){
 if(!Number.isFinite(bpm)||!broad?.stable||!Number.isFinite(broad.bpm)||Math.abs(broad.bpm-bpm)>.12)return false;
 const stable=bands.filter((p):p is {bpm:number;stable:boolean}=>Boolean(p?.stable));
 return stable.length>=1&&stable.every(p=>Number.isFinite(p.bpm)&&Math.abs(p.bpm-bpm)<=.12);
}
export function analyseNativeSourceClock(sourcePcm:Float32Array,drumPcm:Float32Array):NativeClockAssessment{
 const sourceAnalysis=analyseStereoPcm(sourcePcm), drumAnalysis=analyseStereoPcm(drumPcm);
 const phase=measuredIsolatedDrumPhaseGrid(drumAnalysis,Math.round(sourcePcm.length/2/44.1));
 const sourceStrong=(sourceAnalysis.bpmConfidence??0)>=.8 && (sourceAnalysis.beatConfidence??0)>=.7;
 const drumWeak=(drumAnalysis.bpmConfidence??0)<.5;
 const compatible=drumAnalysis.bpm && sourceAnalysis.bpm && [.5,1,2].some(k=>Math.abs(drumAnalysis.bpm!/sourceAnalysis.bpm!-k)/k<.025);
 const useDrums=Boolean(phase || (drumAnalysis.bpmConfidence??0)>=.5 && (drumAnalysis.beatConfidence??0)>=.7)
   && !(sourceStrong && drumWeak && !compatible);
 // Only a compatible, weak drum estimate with no verified phase can use
 // the new fallback. Its exact isolated-grid proof must additionally agree
 // with the original mix's stable physical pulse before a mashup can use it.
 if(!useDrums&&drumWeak&&!sourceStrong&&compatible&&sourceAnalysis.bpm&&drumAnalysis.bpm){
  const mono=downsampleToAnalysisPcm(drumPcm),onsets=onsetEnvelope(mono),durationMs=sourcePcm.length/2/44.1;
  const recovered=recoverSpectralDrumPulse(mono,onsets,detectDrumTransients(mono),drumAnalysis.bpm,Math.floor(durationMs));
  if(recovered){
   const source=weightedPulseEnvelopeSet(sourcePcm);
   const fit=measureCoherentPulseBands(source,recovered.bpm),broad=fit.all;
   const bands=(["low","middle","upper"] as const).map(key=>fit[key]);
   if(nativeSpectralFrequencyCorroborated(recovered.bpm,broad,bands)){
    return {ok:true,spectralDrumRecovery:true,metadata:{bpm:recovered.bpm,confidence:Math.min(recovered.bpmConfidence,recovered.beatConfidence),beatGridMs:recovered.beatGridMs,bpmCandidates:[recovered.bpm,recovered.bpm/2,recovered.bpm*2].filter(b=>b>=40&&b<=300)}};
   }
  }
 }
 const analysis=useDrums?drumAnalysis:sourceAnalysis;
 const grid=useDrums&&phase?phase:analysis.beatGridMs;
 if(!analysis.bpm||!grid||!analysis.beatConfidence)return {ok:false,reason:"No verified source clock is available."};
 if(incompatibleWeakClock(sourceAnalysis,drumAnalysis,Boolean(phase))){
  const source=onsetEnvelope(downsampleToAnalysisPcm(sourcePcm)),drums=onsetEnvelope(downsampleToAnalysisPcm(drumPcm));
  const periods=[1,2,4].map(k=>k*60000/analysis.bpm!);
  if(!corroboratedWeakClock(periods.map(p=>measurePulseEvidence(source,p)),periods.map(p=>measurePulseEvidence(drums,p))))
  {
   const confidence=Math.min(sourceAnalysis.beatConfidence??0,drumAnalysis.beatConfidence??0);
   const shared=confidence>=.7?corroborateSharedPulseGrid({source:weightedPulseEnvelopeSet(sourcePcm),drums:weightedPulseEnvelopeSet(drumPcm),sourceAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(sourcePcm)),drumAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(drumPcm)),coarseBpm:analysis.bpm,durationMs:sourcePcm.length/2/44.1}):null;
   if(shared)return {ok:true,sharedPulseRecovery:true,metadata:{bpm:shared.bpm,confidence,beatGridMs:shared.beatGridMs,bpmCandidates:[shared.bpm,shared.bpm/2,shared.bpm*2]}};
   return {ok:false,reason:"The full mix and isolated drums disagree on a weak tempo estimate; no recurring shared pulse verifies automatic placement."};
  }
 }
 return {ok:true,metadata:{bpm:analysis.bpm,confidence:analysis.beatConfidence,beatGridMs:grid,bpmCandidates:analysis.bpmCandidates}};
}
