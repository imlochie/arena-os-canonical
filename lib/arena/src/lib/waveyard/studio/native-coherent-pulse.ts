import {fftInPlace} from "../worker-local/analysis-engine";
/** Strong repeated pulse from absolute log-band novelty. Reject weak or
 * changing clocks; this is independent of the quantized beat-grid estimate. */
export type PulseInput={envelope:Float32Array;frameMs:number;coarseBpm:number};
export type PulseQuarter={strength:number;phaseDegrees:number};
export const pulseWrap=(x:number)=>((x+180)%360+360)%360-180;
export type PulseSpectralGroup="all"|"low"|"middle"|"upper";
function computePulseEnvelopes(stereo44k:Float32Array,groups:readonly PulseSpectralGroup[]){
 const frames=Math.floor(stereo44k.length/8),pcm=new Float32Array(frames);
 for(let i=0;i<frames;i++){let v=0;for(let j=0;j<8;j++)v+=stereo44k[i*8+j]!;pcm[i]=v/8;}
 return pulseEnvelopesFromMono(pcm,groups);
}
function pulseEnvelopesFromMono(pcm:Float32Array,groups:readonly PulseSpectralGroup[]){
 const sampleRate=11025,size=512,hop=Math.round(sampleRate*.01);
 const n=Math.max(0,Math.floor((pcm.length-size)/hop)+1),bands=18,frameMs=hop/sampleRate*1000;
 const window=Float64Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/size)),scale=window.reduce((a,b)=>a+b,0);
 const real=new Float64Array(size),imag=new Float64Array(size),energy=new Float64Array(bands),prev=new Float64Array(bands),novelty=Array.from({length:bands},()=>new Float32Array(n));
 const edges=Array.from({length:bands+1},(_,i)=>43*(5000/43)**(i/bands)),bins=Array.from({length:size/2},(_,k)=>edges.findIndex((a,i)=>i<bands&&k*sampleRate/size>=a&&k*sampleRate/size<edges[i+1]!));
 for(let frame=0;frame<n;frame++){
  const at=frame*hop;for(let k=0;k<size;k++){real[k]=pcm[at+k]!*window[k]!;imag[k]=0;}fftInPlace(real,imag);energy.fill(0);
  for(let k=1;k<size/2;k++){const b=bins[k]!;if(b>=0)energy[b]!+=(real[k]!**2+imag[k]!**2)/(scale**2);}
  for(let b=0;b<bands;b++){const x=Math.log1p(energy[b]!*1e7);novelty[b]![frame]=frame?Math.max(0,x-prev[b]!):0;prev[b]=x;}
 }
 // Fixed, disjoint thirds of the logarithmic frequency bands. Do not
 // search spectral cutoffs until a desired pulse appears. The default
 // all-band calculation remains byte-for-byte the existing loop.
 const accum=groups.map(group=>({group,envelope:new Float32Array(n),from:group==="all"||group==="low"?0:group==="middle"?6:12,to:group==="all"||group==="upper"?18:group==="middle"?12:6}));
 for(let b=0;b<bands;b++){
  const band=novelty[b]!,selected=accum.filter(x=>b>=x.from&&b<x.to);
  if(!selected.length)continue;
  const sorted=Float32Array.from(band).sort(),q=Math.max(.05,sorted[Math.floor(.9*n)]??0);
  for(const x of selected)for(let i=0;i<n;i++)x.envelope[i]!+=band[i]!/(q*(x.to-x.from));
 }
 return Object.fromEntries(accum.map(x=>[x.group,{frameMs,envelope:x.envelope.map(v=>Math.min(5,v))}])) as Partial<Record<PulseSpectralGroup,{frameMs:number;envelope:Float32Array}>>;
}
export function weightedPulseEnvelope(stereo44k:Float32Array,group:PulseSpectralGroup="all"){
 return computePulseEnvelopes(stereo44k,[group])[group]!;
}
/** All three disjoint observations and the established broadband envelope
 * share one FFT pass, without changing the default weighting. */
export function weightedPulseEnvelopeSet(stereo44k:Float32Array){
 return computePulseEnvelopes(stereo44k,["all","low","middle","upper"]) as Record<PulseSpectralGroup,{frameMs:number;envelope:Float32Array}>;
}
/** The desktop worker has already decoded mono 22.05 kHz. Share the same
 * physical novelty analysis without materializing a redundant stereo WAV. */
export function weightedAnalysisPulseEnvelopeSet(mono22050:Float32Array){
 const pcm=new Float32Array(Math.floor(mono22050.length/2));
 for(let i=0;i<pcm.length;i++)pcm[i]=(mono22050[i*2]!+mono22050[i*2+1]!)/2;
 return pulseEnvelopesFromMono(pcm,["all","low","middle","upper"]) as ReturnType<typeof weightedPulseEnvelopeSet>;
}
type Envelope=ReturnType<typeof weightedPulseEnvelope>;
export function pulseQuarterRange(input:Envelope,bpm:number,spanMs:number,offsetMs=0):PulseQuarter[]{
 const {envelope:e,frameMs}=input,n=e.length,m=e.reduce((a,x)=>a+x,0)/Math.max(1,n),z=e.map(x=>x-m);
 // Centre of a 512 sample FFT window at 11.025kHz is 23.22ms.
 const centerMs=256/11025*1000;
 const part=(a:number,c:number):PulseQuarter=>{
  let re=0,im=0,total=0;for(let i=Math.max(0,Math.ceil((a-offsetMs-centerMs)/frameMs));i<Math.min(n,Math.ceil((c-offsetMs-centerMs)/frameMs));i++){const v=z[i]!,p=-2*Math.PI*bpm*(i*frameMs+centerMs+offsetMs)/60000;re+=v*Math.cos(p);im+=v*Math.sin(p);total+=Math.abs(v);}
  return {strength:Math.hypot(re,im)/(total||1),phaseDegrees:Math.atan2(im,re)*180/Math.PI};
 };return Array.from({length:4},(_,i)=>part(i*spanMs/4,(i+1)*spanMs/4));
}
export function measureCoherentPulse(input:PulseInput){
 const {envelope:e,frameMs,coarseBpm:b}=input,n=e.length;
 // The caller may request a subdivision of a 120-240 BPM physical
 // source, not a new musical tempo. Check the entire +/-2% search
 // against the measured envelope resolution (at least eight frames
 // per fastest candidate). Keep every strength/held-out test intact.
 if(!Number.isFinite(b)||b<40||b>480||!Number.isFinite(frameMs)||frameMs<=0||frameMs>30||60000/(b*1.02)<8*frameMs||n*frameMs<45000||!e.every(Number.isFinite))return null;
 const m=e.reduce((a,x)=>a+x,0)/n,z=e.map(x=>x-m);
 function part(bpm:number,a:number,c:number):PulseQuarter{
  let re=0,im=0,total=0;const k=-2*Math.PI*frameMs*bpm/60000;
  for(let i=a;i<c;i++){const v=z[i]!;re+=v*Math.cos(k*i);im+=v*Math.sin(k*i);total+=Math.abs(v);}
  return {strength:Math.hypot(re,im)/(total||1),phaseDegrees:Math.atan2(im,re)*180/Math.PI};
 }
 const q=[];for(let bpm=b*.98;bpm<=b*1.02;bpm+=.01)q.push({bpm,...part(bpm,0,Math.floor(n/2))});
 q.sort((a,b)=>b.strength-a.strength);const best=q[0]!,runner=q.find(x=>Math.abs(x.bpm-best.bpm)>.4);
 const quarters=Array.from({length:4},(_,i)=>part(best.bpm,Math.floor(i*n/4),Math.floor((i+1)*n/4)));
 const maxPhase=Math.max(...quarters.map(v=>Math.abs(pulseWrap(v.phaseDegrees-best.phaseDegrees))));
 const stable=quarters.every(x=>x.strength>=.10)&&maxPhase<=35&&best.strength>=.12&&!!runner&&best.strength>=runner.strength*1.35;
 return {bpm:best.bpm,train:best.strength,runner:runner??null,quarters,maxPhaseDegrees:maxPhase,stable};
}

type MeasuredPulse=NonNullable<ReturnType<typeof measureCoherentPulse>>;
/** Tempo and phase are distinct facts. A fixed raw spectral group may
 * confirm the measured subdivision while broadband novelty moves with
 * arrangement texture. This report does not authorize a cross-track fit,
 * a phase origin, a metrical interpretation, or a moved phrase. */
export function describeSourcePulseCorroboration(input:{
 drums:MeasuredPulse|null;broadband:MeasuredPulse|null;
 bands:Readonly<Record<Exclude<PulseSpectralGroup,"all">,MeasuredPulse|null>>;
}){
 const {drums,broadband,bands}=input;
 const stable=(p:MeasuredPulse|null)=>!!p&&p.stable&&p.train>=.12&&p.quarters.length===4&&p.quarters.every(q=>q.strength>=.10)&&p.maxPhaseDegrees<=35;
 const agrees=(a:MeasuredPulse,b:MeasuredPulse)=>Math.abs(a.bpm-b.bpm)<=.16;
 if(!drums||!stable(drums)||!broadband||!agrees(drums,broadband))return {status:"unverified" as const,reason:"no common physical subdivision estimate"};
 const supportive=Object.entries(bands).filter(([,p])=>stable(p)&&agrees(drums,p!)).map(([k])=>k);
 if(Object.values(bands).some(p=>p&&stable(p)&&!agrees(drums,p)))return {status:"unverified" as const,reason:"conflicting stable spectral clock"};
 if(stable(broadband))return {status:"broadband-clock-supported" as const,bpm:drums.bpm,supportiveBands:supportive};
 if(!supportive.length||broadband.train<.12||broadband.quarters.length!==4||broadband.quarters.some(q=>q.strength<.075))
  return {status:"unverified" as const,reason:"insufficient whole-source pulse evidence"};
 return {status:"frequency-corroborated-phase-ambiguous" as const,bpm:drums.bpm,supportiveBands:supportive};
}