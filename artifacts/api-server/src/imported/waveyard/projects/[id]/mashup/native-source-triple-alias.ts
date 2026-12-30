import {downsampleToAnalysisPcm} from "@workspace/arena/lib/waveyard/studio/mashup";
import {detectSpectralAttacks} from "@workspace/arena/lib/waveyard/worker-local/analysis-engine";
import {weightedPulseEnvelopeSet,pulseQuarterRange,pulseWrap} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse";
import {measureCoherentPulseBands} from "@workspace/arena/lib/waveyard/studio/native-coherent-pulse-batch";
export type TripleAliasTempoReading={bpm:number|null;bpmConfidence:number|null;beatConfidence:number|null};
export function tripleAliasReadingsEligible(source:TripleAliasTempoReading,old:TripleAliasTempoReading){
 const confidence=(x:number|null)=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=1;
 return typeof source.bpm==="number"&&Number.isFinite(source.bpm)&&source.bpm>=60&&source.bpm<=180&&
  typeof old.bpm==="number"&&Number.isFinite(old.bpm)&&old.bpm>=40&&old.bpm<=120&&
  confidence(source.bpmConfidence)&&confidence(old.bpmConfidence)&&confidence(source.beatConfidence)&&confidence(old.beatConfidence)&&
  source.bpmConfidence!<.2&&old.bpmConfidence!>=.5&&source.beatConfidence!>=.7&&old.beatConfidence!>=.7&&Math.abs(source.bpm/old.bpm-1.5)<=.03;
}
export function tripleAliasStableFrequencyAccepted(reference:number,measurements:readonly ({bpm:number;stable:boolean}|null)[]){
 return Number.isFinite(reference)&&reference>0&&measurements.some(x=>x?.stable)&&measurements.filter(x=>x?.stable).every(x=>Number.isFinite(x!.bpm)&&Math.abs(x!.bpm-reference)<=.12);
}
export type AliasAttackSummary={median:number;support:number};
export function tripleAliasHeldOutAccepted(source:readonly {count:number;old:AliasAttackSummary;next:AliasAttackSummary}[][],oldBpm:number,bpm:number){
 if(source.length!==2||!Number.isFinite(oldBpm)||!Number.isFinite(bpm)||oldBpm<=0||bpm<=0)return false;
 const oldPeriod=60000/oldBpm,period=60000/bpm;
 return source.every((qs,i)=>qs.length===4&&qs.slice(2).every(x=>Number.isSafeInteger(x.count)&&x.count>=(i?40:12)&&
  [x.old,x.next].every(a=>Number.isFinite(a.median)&&a.median>=0&&Number.isFinite(a.support)&&a.support>=0&&a.support<=1)&&
  x.old.median-x.next.median>=20&&x.next.support-x.old.support>=.10&&x.old.median/oldPeriod-x.next.median/period>=.05&&x.next.support>=.25));
}
export function tripleAliasFixedPhaseDistances(origin:number,bpm:number,quarters:readonly (readonly {phaseDegrees:number;strength:number}[])[]){
 if(!Number.isFinite(origin)||!Number.isFinite(bpm)||bpm<=0||origin<0||origin>=60000/bpm||quarters.length!==3||quarters.some(q=>q.length!==4||q.some(v=>!Number.isFinite(v.phaseDegrees)||!Number.isFinite(v.strength)||v.strength<.10)))return null;
 const period=60000/bpm,phase=-origin*360/period;
 const distances=quarters.map(q=>q.map(x=>Math.abs(pulseWrap(x.phaseDegrees-2*phase))*period/720));
 return distances.every(q=>q.every(x=>x<=20))?distances:null;
}
/** Narrow source-clock corroboration. Both the previously selected and alternative
 * rates derive from the actual source. A shared subdivision alone cannot
 * distinguish a two-beat from three-beat interpretation. Require independent
 * fundamental phase and held-out attacks before suggesting a grid. */
export function corroborateTripleAlias(raw:Float32Array,drums:Float32Array,source:TripleAliasTempoReading,old:TripleAliasTempoReading) {
 if(!tripleAliasReadingsEligible(source,old)||raw===drums||raw.length!==drums.length||!Number.isSafeInteger(raw.length/2)||!raw.every(Number.isFinite)||!drums.every(Number.isFinite))return null;
 const durationMs=raw.length/2/44.1;if(durationMs<90000||durationMs>900000)return null;
 const r=weightedPulseEnvelopeSet(raw),d=weightedPulseEnvelopeSet(drums);
 // Compare the exact originally selected family first. A stable witness for
 // its fundamental or double is a veto, not to be discarded.
 for(const k of [1,2])if([...Object.values(measureCoherentPulseBands(r,old.bpm!*k)),...Object.values(measureCoherentPulseBands(d,old.bpm!*k))].some(x=>x?.stable))return null;
 const rr=measureCoherentPulseBands(r,source.bpm!*2),dd=measureCoherentPulseBands(d,old.bpm!*3);
 const alt=[rr.all,dd.low,dd.middle];if(!alt.every(x=>x?.stable))return null;
 const frequencies=alt.map(x=>x!.bpm);if(Math.max(...frequencies)-Math.min(...frequencies)>.12)return null;
 const bpm=frequencies.reduce((a,b)=>a+b,0)/6,period=60000/bpm;
 if(!tripleAliasStableFrequencyAccepted(bpm*2,[...Object.values(rr),...Object.values(dd)]))return null;
 // Independent frequency and phase support across original broad and two
 // isolated bands. At the verified subdivision, phases must agree locally.
 const doubleRows=[r.all,d.low,d.middle].map(e=>pulseQuarterRange(e,bpm*2,durationMs));
 for(let q=0;q<4;q++)for(const band of doubleRows.slice(1))if(Math.abs(pulseWrap(band[q]!.phaseDegrees-doubleRows[0]![q]!.phaseDegrees))*period/720>20)return null;
 const phase=(rate:number)=>{const p=60000/rate,q=pulseQuarterRange(d.all,rate,durationMs),a=Math.atan2(q.slice(0,2).reduce((s,v)=>s+Math.sin(v.phaseDegrees*Math.PI/180),0),q.slice(0,2).reduce((s,v)=>s+Math.cos(v.phaseDegrees*Math.PI/180),0))*180/Math.PI;return {origin:((-a*p/360)%p+p)%p,quarter:q,spread:q.map(x=>Math.abs(pulseWrap(x.phaseDegrees-a))*p/360)}};
 const previous=phase(old.bpm!),candidate=phase(bpm);
 if([candidate,previous].some(p=>!Number.isFinite(p.origin)||p.spread.some(x=>!Number.isFinite(x))||p.quarter.some(q=>!Number.isFinite(q.phaseDegrees)||!Number.isFinite(q.strength)||q.strength<0||q.strength>1))||
  candidate.spread.some(x=>x>15)||candidate.quarter.some((x,i)=>x.strength<.075||x.strength<previous.quarter[i]!.strength*1.8))return null;
 const results=[raw,drums].map((pcm,i)=>{const attacks=detectSpectralAttacks(downsampleToAnalysisPcm(pcm));return [0,1,2,3].map(q=>{const events=attacks.filter(x=>x.timestampMs>=q*durationMs/4&&x.timestampMs<(q+1)*durationMs/4&&x.confidence>=.5&&x.strength>=.15);
 const summary=(p:number,o:number)=>{const errors=events.map(x=>Math.abs(pulseWrap((x.timestampMs-o)/p*360))*p/360).sort((a,b)=>a-b);return {median:errors[Math.floor(errors.length/2)]??Infinity,support:errors.filter(x=>x<=40).length/Math.max(1,events.length)}};
 return {count:events.length,old:summary(60000/old.bpm!,previous.origin),next:summary(period,candidate.origin)};})});
 const fixedPhaseDistancesMs=tripleAliasFixedPhaseDistances(candidate.origin,bpm,doubleRows);
 if(!fixedPhaseDistancesMs||!tripleAliasHeldOutAccepted(results,old.bpm!,bpm))return null;
 const beatGridMs=Array.from({length:Math.floor((durationMs-candidate.origin)/period)+1},(_,i)=>candidate.origin+i*period);
 const oldPeriod=60000/old.bpm!;
 const normalizedResults=results.map(qs=>qs.map(q=>({oldMedianCycles:q.old.median/oldPeriod,nextMedianCycles:q.next.median/period,oldSupport:q.old.support,nextSupport:q.next.support,count:q.count})));
 return {bpm,oldBpm:old.bpm!,beatGridMs,frequencyEvidence:frequencies,fixedPhaseDistancesMs,candidate,previous,results,normalizedResults};
}
