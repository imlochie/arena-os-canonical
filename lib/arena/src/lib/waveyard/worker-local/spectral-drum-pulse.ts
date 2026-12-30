import {measureCoherentPulseBands} from "../studio/native-coherent-pulse-batch";
import {measureCoherentPulse,pulseQuarterRange,pulseWrap,weightedAnalysisPulseEnvelopeSet} from "../studio/native-coherent-pulse";
type Attack={timestampMs:number;strength:number;confidence:number};
type Quarter={count:number;weight:number;error:number;coverage:number};
const mod=(x:number,p:number)=>((x%p)+p)%p;
const circle=(x:number,p:number)=>mod(x+p/2,p)-p/2;

/** Isolated drum event phase verification. Learn only a small correction to
 * the independent spectral phase on quarters 1/3; verify every quarter and
 * competing phases on the unmodified events, including held-out 2/4. */
export function corroborateSpectralDrumAttacks(input:{bpm:number;phaseMs:number;durationMs:number;events:readonly Attack[]}){
 const {bpm,phaseMs,durationMs,events}=input;
 if(![bpm,phaseMs,durationMs].every(Number.isFinite)||bpm<40||bpm>300||durationMs<45000||durationMs>600000)return null;
 const period=60000/bpm,tol=Math.min(45,period*.08);
 if(events.length<48||events.length>50000||events.some((e,i)=>!Number.isFinite(e.timestampMs)||e.timestampMs<0||i>0&&e.timestampMs<=events[i-1]!.timestampMs))return null;
 const eligible=events.filter(e=>e.timestampMs<durationMs&&Number.isFinite(e.strength)&&e.strength>=.15&&e.strength<=1&&Number.isFinite(e.confidence)&&e.confidence>=.35&&e.confidence<=1);
 const quarters=Array.from({length:4},(_,q)=>eligible.filter(e=>e.timestampMs>=q*durationMs/4&&e.timestampMs<(q+1)*durationMs/4));
 const score=(q:number,phase:number):Quarter=>{
  const hits=new Map<number,{weight:number;error:number}>();
  for(const e of quarters[q]!){const k=Math.round((e.timestampMs-phase)/period),error=Math.abs(e.timestampMs-phase-k*period);if(error>tol)continue;
   const weight=e.strength*e.confidence*(1-.35*error/tol),prior=hits.get(k);if(!prior||weight>prior.weight)hits.set(k,{weight,error});}
  const h=[...hits.values()];return {count:h.length,weight:h.reduce((s,x)=>s+x.weight,0),error:h.reduce((s,x)=>s+x.error,0)/Math.max(1,h.length),coverage:h.length/(durationMs/4/period)};
 };
 const range=Math.min(35,period*.06);let phase=phaseMs,best=-1;
 for(let offset=-range;offset<=range;offset+=1){const s=score(0,phaseMs+offset).weight+score(2,phaseMs+offset).weight;if(s>best){best=s;phase=phaseMs+offset;}}
 const rows=quarters.map((_,q)=>{
  const b=score(q,phase);let rival=0;
  // A rival at least one sixth of a beat away is a genuinely different
  // grid, not the same onset with a small detector-latency difference.
  for(let k=0;k<24;k++){const shift=k*period/24;if(Math.abs(circle(shift,period))<period/6-1e-8)continue;rival=Math.max(rival,score(q,phase+shift).weight);}
  return {...b,rival};
 });
 if(!rows.every(r=>r.coverage>=.45&&r.count>=12&&r.error<=30&&r.weight>=r.rival*1.25))return null;
 const n=rows.reduce((s,r)=>s+r.count,0),coverage=n/(durationMs/period),error=rows.reduce((s,r)=>s+r.error*r.count,0)/n;
 if(coverage<.60)return null;
 const bpmConfidence=Math.min(.85,coverage),beatConfidence=Math.min(.95,1-error/(period*.12));if(beatConfidence<.5)return null;
 const beatGridMs:number[]=[];for(let t=mod(phase,period);Math.round(t)<durationMs;t+=period)beatGridMs.push(Math.round(t));
 return {bpm:+bpm.toFixed(3),bpmConfidence,beatConfidence,beatGridMs,rows,phaseMs:mod(phase,period)};
}

/** Fallback only for an unverified legacy isolated drum result. A constant
 * spectral pulse requires full-track agreement of the original onset
 * analysis and two disjoint frequency regions, then actual drum events
 * corroborate phase. Never promote an octave or variable live clock. */
export function recoverSpectralDrumPulse(pcm:Float32Array,onsets:{envelope:Float32Array;frameMs:number},events:readonly Attack[],seed:number|null,durationMs:number){
 if(seed===null||!Number.isFinite(seed)||seed<40||seed>300||durationMs<45000||durationMs>600000||Math.abs(pcm.length/22050*1000-durationMs)>1500)return null;
 const onset=measureCoherentPulse({...onsets,coarseBpm:seed});if(!onset?.stable)return null;
 const bands=weightedAnalysisPulseEnvelopeSet(pcm),broad=measureCoherentPulse({...bands.all,coarseBpm:seed});
 if(!broad?.stable||Math.abs(onset.bpm-broad.bpm)>.12)return null;
 const qs=pulseQuarterRange(bands.all,broad.bpm,durationMs);
 if(qs.some(q=>q.strength<.10))return null;
 let supportive=0;
 const bandFit=measureCoherentPulseBands({low:bands.low,middle:bands.middle,upper:bands.upper},seed);
 for(const key of ["low","middle","upper"] as const){
  const band=bandFit[key];
  if(!band?.stable)continue;
  if(Math.abs(band.bpm-broad.bpm)>.12)return null;
  const r=pulseQuarterRange(bands[key],broad.bpm,durationMs);
  if(r.every((q,i)=>q.strength>=.10&&Math.abs(pulseWrap(q.phaseDegrees-qs[i]!.phaseDegrees))<=40))supportive++;
 }
 if(supportive<2)return null;
 const x=qs.reduce((s,q)=>s+Math.cos(q.phaseDegrees*Math.PI/180),0),y=qs.reduce((s,q)=>s+Math.sin(q.phaseDegrees*Math.PI/180),0);
 if(Math.hypot(x,y)/qs.length<.9)return null;
 const phaseMs=mod(-Math.atan2(y,x)*60000/broad.bpm/(2*Math.PI),60000/broad.bpm);
 return corroborateSpectralDrumAttacks({bpm:broad.bpm,phaseMs,durationMs,events});
}
