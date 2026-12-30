import {measureCoherentPulseBands} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse-batch";
import {analyseStereoPcm,downsampleToAnalysisPcm,measuredIsolatedDrumPhaseGrid} from "@workspace/arena/lib/waveyard/studio/mashup";
import {measurePulseEvidence,type PulseEvidence} from "@workspace/arena/lib/waveyard/studio/native-cross-pulse";
import {weightedPulseEnvelopeSet,measureCoherentPulse,pulseQuarterRange,pulseWrap} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse";
import {corroborateSharedPulseGrid} from "@workspace/arena/lib/waveyard/studio/native-shared-pulse-clock";
import {onsetEnvelope,detectSpectralAttacks,detectDrumTransients} from "@workspace/arena/lib/waveyard/worker-local/analysis-engine";
import {recoverSpectralDrumPulse} from "@workspace/arena/lib/waveyard/worker-local/spectral-drum-pulse";
import {measureInstrumentPhysicalWitness} from "@workspace/arena/lib/waveyard/studio/native-instrument-rate";
import {corroborateTripleAlias} from "./native-source-triple-alias";
import type {NativeRoleClock} from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";

export type NativeClockMetadata=Pick<NativeRoleClock,"bpm"|"confidence"|"beatGridMs"|"bpmCandidates">;
type TempoReading={bpm:number|null;bpmConfidence:number|null};
export type NativeClockAssessment=
 | {ok:true;metadata:NativeClockMetadata;sharedPulseRecovery?:true;spectralDrumRecovery?:true;tripleAliasRecovery?:NonNullable<ReturnType<typeof corroborateTripleAlias>>}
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
export function analyseNativeSourceClock(sourcePcm:Float32Array,drumPcm:Float32Array,allowTripleAlias=false):NativeClockAssessment{
 const sourceAnalysis=analyseStereoPcm(sourcePcm), drumAnalysis=analyseStereoPcm(drumPcm);
 const phase=measuredIsolatedDrumPhaseGrid(drumAnalysis,Math.round(sourcePcm.length/2/44.1));
 const sourceStrong=(sourceAnalysis.bpmConfidence??0)>=.8 && (sourceAnalysis.beatConfidence??0)>=.7;
 const drumWeak=(drumAnalysis.bpmConfidence??0)<.5;
 const compatible=drumAnalysis.bpm && sourceAnalysis.bpm && [.5,1,2].some(k=>Math.abs(drumAnalysis.bpm!/sourceAnalysis.bpm!-k)/k<.025);
 const useDrums=Boolean(phase || (drumAnalysis.bpmConfidence??0)>=.5 && (drumAnalysis.beatConfidence??0)>=.7)
   && !(sourceStrong && drumWeak && !compatible);
 // A source-clock alias proof is admitted only by the caller's explicit
 // complete ordinary incoming-vocal scope. It cannot promote the master
 // clock or a Deep/other role, and does not change any legacy refusal.
 if(allowTripleAlias&&useDrums&&!compatible){
  const proof=corroborateTripleAlias(sourcePcm,drumPcm,sourceAnalysis,drumAnalysis);
  if(proof)return {ok:true,tripleAliasRecovery:proof,metadata:{bpm:proof.bpm,confidence:Math.min(sourceAnalysis.beatConfidence!,drumAnalysis.beatConfidence!),beatGridMs:proof.beatGridMs,bpmCandidates:[proof.bpm,proof.bpm/2,proof.bpm*2].filter(b=>b>=40&&b<=300)}};
 }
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

export type SelectedInstrumentSourceClock={
 metadata:NativeClockMetadata;
 proof:NonNullable<ReturnType<typeof corroborateSharedPulseGrid>>;
};
/** A selected Instruments-only donor can carry its clock in the musical
 * phrase rather than the unselected percussion. This is not eligibility
 * for another role or a full bank. Call only after the ordinary source
 * clock refuses, and bind the original and actual selected Other bytes.
 * Both independently observed waveforms must corroborate the SAME coarse
 * source family, fixed spectral band, held-out quarters and actual attacks. */
export function analyseSelectedInstrumentSourceClock(original:Float32Array,selectedOther:Float32Array):SelectedInstrumentSourceClock|null{
 const frames=original.length/2,durationMs=frames/44.1;
 if(original.length!==selectedOther.length||original===selectedOther||!Number.isSafeInteger(frames)||frames<44100*90||frames>44100*300)return null;
 const raw=analyseStereoPcm(original),role=analyseStereoPcm(selectedOther);
 if(!raw.bpm||raw.bpm<60||raw.bpm>180||(raw.beatConfidence??0)<.7||(role.beatConfidence??0)<.7)return null;
 const s=weightedPulseEnvelopeSet(original),o=weightedPulseEnvelopeSet(selectedOther);
 const p=corroborateSharedPulseGrid({source:s,drums:o,sourceAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(original)),
  drumAttacks:detectSpectralAttacks(downsampleToAnalysisPcm(selectedOther)),coarseBpm:raw.bpm,durationMs});
 if(!p)return null;
 // An independently measured shared musical role can resolve quantization,
 // but may not introduce a different octave/meter or an arbitrary rate.
 if(Math.abs(p.bpm/raw.bpm-1)>.02)return null;
 // At least two fixed independent bands from BOTH exact waveforms agree
 // on the physical frequency; a stable conflicting band is a veto.
 const agreed=(e:typeof s)=>{const measurements=measureCoherentPulseBands(e,p.bpm),bands=[measurements.low,measurements.middle,measurements.upper].filter(x=>x?.stable);
  return bands.length>=2&&bands.every(x=>Math.abs(x!.bpm-p.bpm)<=.12);};
 if(!agreed(s)||!agreed(o))return null;
 return {metadata:{bpm:p.bpm,confidence:Math.min(raw.beatConfidence!,role.beatConfidence!),beatGridMs:p.beatGridMs,
   bpmCandidates:[p.bpm,p.bpm/2,p.bpm*2].filter(b=>b>=40&&b<=300)},proof:p};
}

export type SelectedInstrumentTargetClock={
 metadata:NativeClockMetadata;
 proof:{bpm:number;originMs:number;doubleCrossMs:number[];drumHits:{n:number;support:number}[];rawDoubleHits:{n:number;support:number}[]};
};
/** The native backing is immutable. Only refine its physical fit reference
 * when a separately corroborated, selected Instruments-only donor needed
 * a role clock. The original and isolated drums agree on the double pulse;
 * the isolated drum's unique full accent establishes the full pulse. */
export function analyseSelectedInstrumentTargetClock(input:{sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;original:Float32Array;drums:Float32Array;selected:NativeClockMetadata}):SelectedInstrumentTargetClock|null{
 const {original,drums,selected}=input,frames=original.length/2,durationMs=frames/44.1;
 if(!Number.isSafeInteger(frames)||frames<44100*90||frames>44100*300||drums.length!==original.length||selected.confidence<.7)return null;
 const w=measureInstrumentPhysicalWitness({sourceId:input.sourceId,sourceChecksumSha256:input.sourceChecksumSha256,drumChecksumSha256:input.drumChecksumSha256,selectedBpm:selected.bpm,original,drums});
 if(!w)return null;
 const bpm=(w.rawDoubleBpm+w.drumDoubleBpm)/4,period=60000/bpm;
 if(Math.abs(bpm/selected.bpm-1)>.02)return null;
 const raw=weightedPulseEnvelopeSet(original),dr=weightedPulseEnvelopeSet(drums),anchor=measureCoherentPulse({...dr.all,coarseBpm:bpm});
 if(!anchor?.stable||Math.abs(anchor.bpm-bpm)>.12)return null;
 const q=pulseQuarterRange(dr.all,bpm,durationMs),a=pulseQuarterRange(raw.all,bpm*2,durationMs),b=pulseQuarterRange(dr.all,bpm*2,durationMs);
 const angular=(x:number[])=>Math.atan2(x.reduce((s,v)=>s+Math.sin(v*Math.PI/180),0),x.reduce((s,v)=>s+Math.cos(v*Math.PI/180),0))*180/Math.PI;
 const train=(x:typeof q)=>angular(x.slice(0,2).map(v=>v.phaseDegrees));
 const phase=train(q),aPhase=train(a),bPhase=train(b),mod=(x:number,p:number)=>(x%p+p)%p;
 const magnitude=(x:number,y:number,p:number)=>Math.abs(pulseWrap(x-y))*p/360;
 const cross=a.map((x,i)=>magnitude(x.phaseDegrees,b[i]!.phaseDegrees,period/2));
 if(q.some(v=>v.strength<.1||magnitude(v.phaseDegrees,phase,period)>30)||
   a.some(v=>v.strength<.1||magnitude(v.phaseDegrees,aPhase,period/2)>30)||
   b.some(v=>v.strength<.1||magnitude(v.phaseDegrees,bPhase,period/2)>30)||cross.some(v=>v>25))return null;
 const originMs=mod(-phase/360*period,period),rawOrigin=mod(-aPhase/360*period/2,period/2);
 const hits=(pcm:Float32Array,p:number,origin:number)=>{const events=detectSpectralAttacks(downsampleToAnalysisPcm(pcm));return Array.from({length:4},(_,i)=>{
  const xs=events.filter(e=>e.timestampMs>=i*durationMs/4&&e.timestampMs<(i+1)*durationMs/4&&e.confidence>=.5&&e.strength>=.15);
  return {n:xs.length,support:xs.filter(e=>Math.abs(pulseWrap((e.timestampMs-origin)/p*360))<=.08*360).length/Math.max(1,xs.length)};
 });};
 const drumHits=hits(drums,period,originMs),rawDoubleHits=hits(original,period/2,rawOrigin);
 if([...drumHits,...rawDoubleHits].some(x=>x.n<40||x.support<.22))return null;
 const beatGridMs=Array.from({length:Math.floor((durationMs-originMs)/period)+1},(_,i)=>originMs+i*period);
 return {metadata:{bpm,confidence:selected.confidence,beatGridMs,bpmCandidates:[bpm,bpm/2,bpm*2].filter(b=>b>=40&&b<=300)},proof:{bpm,originMs,doubleCrossMs:cross,drumHits,rawDoubleHits}};
}
