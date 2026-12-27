import {measureCoherentPulse,pulseQuarterRange,pulseWrap,weightedPulseEnvelopeSet} from "./native-coherent-pulse";
import type {SelectedAttack} from "./native-grid-phase";
type Envelopes=ReturnType<typeof weightedPulseEnvelopeSet>;
const meanAngle=(a:number[])=>Math.atan2(a.reduce((s,v)=>s+Math.sin(v*Math.PI/180),0),a.reduce((s,v)=>s+Math.cos(v*Math.PI/180),0))*180/Math.PI;
const modulo=(x:number,p:number)=>(x%p+p)%p;
/** Fallback for a rejected weak source clock, not a general tempo search.
 * Estimate only the originally selected family using the first half; both
 * independently measured waveforms, two held-out quarters, a fixed middle
 * spectral band and actual attack events must corroborate the same clock.
 * A pulse grid is not a downbeat/phrase decision or a render approval. */
export function corroborateSharedPulseGrid(input:{source:Envelopes;drums:Envelopes;sourceAttacks:readonly SelectedAttack[];drumAttacks:readonly SelectedAttack[];coarseBpm:number;durationMs:number}){
 const {source,drums,sourceAttacks,drumAttacks,coarseBpm,durationMs}=input;
 if(!Number.isFinite(durationMs)||durationMs<90000||durationMs>900000||coarseBpm<60||coarseBpm>180)return null;
 if([source.all,source.middle,drums.all,drums.middle].some(e=>Math.abs(e.envelope.length*e.frameMs-durationMs)>100))return null;
 const s=measureCoherentPulse({...source.all,coarseBpm}),d=measureCoherentPulse({...drums.all,coarseBpm});
 if(!s?.stable||!d?.stable||Math.abs(s.bpm-d.bpm)>.16)return null;
 const bpm=(s.bpm*s.train+d.bpm*d.train)/(s.train+d.train),period=60000/bpm;
 const sourceQ=pulseQuarterRange(source.all,bpm,durationMs),drumQ=pulseQuarterRange(drums.all,bpm,durationMs);
 const sourceMid=pulseQuarterRange(source.middle,bpm,durationMs),drumMid=pulseQuarterRange(drums.middle,bpm,durationMs);
 const phase=(q:typeof sourceQ)=>meanAngle(q.slice(0,2).map(x=>x.phaseDegrees));
 const err=(a:number,b:number)=>Math.abs(pulseWrap(a-b))/360*period;
 const sp=phase(sourceQ),dp=phase(drumQ),sm=phase(sourceMid),dm=phase(drumMid);
 if(sourceQ.some(q=>q.strength<.10||err(q.phaseDegrees,sp)>35)||drumQ.some(q=>q.strength<.10||err(q.phaseDegrees,dp)>35)||
  sourceMid.some(q=>q.strength<.10||err(q.phaseDegrees,sm)>35)||drumMid.some(q=>q.strength<.10||err(q.phaseDegrees,dm)>35)||
  sourceQ.some((q,i)=>err(q.phaseDegrees,drumQ[i]!.phaseDegrees)>40)||
  sourceMid.some((q,i)=>err(q.phaseDegrees,drumMid[i]!.phaseDegrees)>55))return null;
 const origin=modulo(-sp/360*period,period),drOrigin=modulo(-dp/360*period,period);
 const attacks=(events:readonly SelectedAttack[],start:number)=>Array.from({length:4},(_,q)=>{
  const xs=events.filter(x=>Number.isFinite(x.timestampMs)&&x.timestampMs>=q*durationMs/4&&x.timestampMs<(q+1)*durationMs/4&&x.confidence>=.5&&x.strength>=.15);
  const aligned=xs.filter(x=>Math.abs(pulseWrap((x.timestampMs-start)/period*360))<=.08*360).length;
  return {events:xs.length,support:aligned/Math.max(1,xs.length)};
 });
 const sourceHits=attacks(sourceAttacks,origin),drumHits=attacks(drumAttacks,drOrigin);
 // Uniform phase occupies .16 of a period. Require materially greater
 // independently observed event support in every quarter.
 if([...sourceHits,...drumHits].some(x=>x.events<40||x.support<.22))return null;
 const beatGridMs=Array.from({length:Math.floor((durationMs-origin)/period)+1},(_,i)=>origin+i*period);
 return {bpm,beatGridMs,sourceHits,drumHits,sourceBpm:s.bpm,drumBpm:d.bpm,
  maxSourcePhaseMs:Math.max(...sourceQ.map(q=>err(q.phaseDegrees,sp))),
  maxDrumPhaseMs:Math.max(...drumQ.map(q=>err(q.phaseDegrees,dp))),
  maxCrossPhaseMs:Math.max(...sourceQ.map((q,i)=>err(q.phaseDegrees,drumQ[i]!.phaseDegrees)))};
}
