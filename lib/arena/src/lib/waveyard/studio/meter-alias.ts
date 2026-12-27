/** Resolve a narrowly evidenced 3:2 tempo alias. A repeating eighth-note
 * pattern can fool the autocorrelation into every third eighth instead of
 * every second. Do not treat every alternative spectral peak as a beat.
 * Require a shorter recurring binary-bar motif in BOTH pitched backing
 * roles and independently measured alternating drum accents. */
import {chromaFromPcm,onsetEnvelope,estimateBeatGrid} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm,measureBackbeatParity,type MashupSourceProfile} from "./mashup";

export type MeterMotif={lag:number;median:number;quarters:number[];counts:number[]};
type Candidate={bpm:number;grid:number[];phaseConfidence:number;autocorrelation:number;backbeatDb:number;bass:MeterMotif[];other:MeterMotif[]};
export type MeterAliasEvidence={
  oldBpm:number;bpm:number;beatGridMs:number[];beatConfidence:number;bpmConfidence:number;
  oldCycle:number;newCycle:number;sourceCycleMs:number;alternateCycleMs:number;
  oldBackbeatDb:number;newBackbeatDb:number;
  oldShortBass:number;oldShortOther:number;alternateBass:number;alternateOther:number;
  peakRatio:number;
};
const median=(xs:readonly number[])=>{const a=[...xs].sort((x,y)=>x-y),n=a.length;return n?(a[(n-1)>>1]!+a[n>>1]!)/2:0;};
function period(g:number[]){return median(g.slice(1).map((t,i)=>t-g[i]!));}
function supportedGrid(g:number[],bpm:number,duration:number){
 if(g.length<64||g[0]!<0||g.at(-1)!>duration||g.at(-1)!-g[0]!<duration*.8)return false;
 const p=period(g),gaps=g.slice(1).map((t,i)=>t-g[i]!);
 return Math.abs(p*bpm/60000-1)<=.05&&median(gaps.map(x=>Math.abs(x-p)))/p<=.08
   &&gaps.filter(x=>x>0&&Math.abs(x-p)<=p*.25).length>=gaps.length*.9;
}
const strong=(m:MeterMotif|undefined,threshold:number)=>{
 if(!m)return false;
 // An inactive quarter cannot disprove recurrence. Three independently
 // populated quarters must agree, and no populated quarter may contradict.
 const measured=m.quarters.filter((_,i)=>(m.counts[i]??0)>=12);
 return measured.length>=3&&median(measured)>=threshold
   &&measured.filter(v=>v>=threshold*.8).length>=3&&measured.every(v=>v>=0);
};
const at=(a:MeterMotif[],lag:number)=>a.find(m=>m.lag===lag);
const bestShort=(a:MeterMotif[],lag:number)=>Math.max(0,...a.filter(m=>m.lag<=lag&&m.counts.every(n=>n>=12)).map(m=>m.median));

/** Pure decision gate; no thresholds are relaxed when evidence is missing. */
export function selectThreeToTwoMeterAlias(base:Candidate,alternate:Candidate):MeterAliasEvidence|null{
 if(!Number.isFinite(base.bpm)||base.bpm<70||base.bpm>120
  ||Math.abs(alternate.bpm/base.bpm-1.5)>.015||alternate.bpm>180
  ||base.phaseConfidence<.8||alternate.phaseConfidence<.85||alternate.phaseConfidence+.03<base.phaseConfidence
  ||base.autocorrelation<.15||alternate.autocorrelation<base.autocorrelation*.9
  ||base.backbeatDb<3||alternate.backbeatDb<6||alternate.backbeatDb<base.backbeatDb+1.5)return null;
 const oldPeriod=period(base.grid),newPeriod=period(alternate.grid);
 if(!(oldPeriod>0&&newPeriod>0)||Math.abs(oldPeriod/newPeriod-1.5)>.05)return null;
 for(const cycle of [4,8,16]){
  const oldCycle=cycle*2,oldBass=at(base.bass,oldCycle),oldOther=at(base.other,oldCycle);
  const newBass=at(alternate.bass,cycle),newOther=at(alternate.other,cycle);
  if(!strong(oldBass,.16)||!strong(oldOther,.035)||!strong(newBass,.16)||!strong(newOther,.035))continue;
  const oldShortBass=bestShort(base.bass,cycle),oldShortOther=bestShort(base.other,cycle);
  if(newBass!.median-oldShortBass<.08||newOther!.median-oldShortOther<.012)continue;
  const sourceCycleMs=oldPeriod*oldCycle,alternateCycleMs=newPeriod*cycle;
  if(Math.abs(sourceCycleMs/alternateCycleMs-3)>.15)continue;
  return {oldBpm:base.bpm,bpm:alternate.bpm,beatGridMs:alternate.grid,beatConfidence:alternate.phaseConfidence,
   bpmConfidence:Math.min(1,alternate.autocorrelation*1.25),oldCycle,newCycle:cycle,sourceCycleMs,alternateCycleMs,
   oldBackbeatDb:base.backbeatDb,newBackbeatDb:alternate.backbeatDb,oldShortBass,oldShortOther,
   alternateBass:newBass!.median,alternateOther:newOther!.median,peakRatio:alternate.autocorrelation/base.autocorrelation};
 }
 return null;
}
function cosine(a:number[],b:number[]){let x=0,y=0,xy=0;for(let i=0;i<a.length;i++){x+=a[i]!**2;y+=b[i]!**2;xy+=a[i]!*b[i]!}return xy/(Math.sqrt(x*y)||1);}
function motifs(grid:number[],pcm:Float32Array):MeterMotif[]{
 const features=grid.slice(0,-1).map((t,i)=>{
  const start=Math.round(t*22.05),end=Math.round(grid[i+1]!*22.05),n=end-start;
  const pitch=chromaFromPcm(pcm.subarray(start,end));
  const bins=Array.from({length:8},(_,k)=>{const a=start+Math.round(n*k/8),b=start+Math.round(n*(k+1)/8);let s=0;for(let j=a;j<b;j+=2)s+=pcm[j]!**2;return Math.sqrt(s/Math.max(1,(b-a)/2))});
  return {pitch,bins,power:bins.reduce((a,b)=>a+b,0)/8};
 });
 const medianPower=median(features.map(x=>x.power));
 if(medianPower<.0001)return [];
 const floor=medianPower*.2;
 const sim=(a:typeof features[number],b:typeof features[number])=>(cosine(a.pitch,b.pitch)+cosine(a.bins,b.bins))/2;
 return [4,8,16,32].map(lag=>{
  const groups:number[][]=[[],[],[],[]];
  for(let i=lag+1;i+1<features.length;i++){
   const a=features[i]!,b=features[i-lag]!;
   if(Math.min(a.power,b.power)<floor)continue;
   const index=Math.min(3,Math.floor(4*i/features.length));
   groups[index]!.push(sim(a,b)-(sim(a,features[i-lag-1]!)+sim(a,features[i-lag+1]!))/2);
  }
  const quarters=groups.map(g=>g.reduce((a,b)=>a+b,0)/Math.max(1,g.length));
  return {lag,median:median(quarters),quarters,counts:groups.map(g=>g.length)};
 });
}
function peakCorrelation(envelope:Float32Array,frameMs:number,bpm:number){
 const mean=envelope.reduce((a,b)=>a+b,0)/envelope.length,centered=Float32Array.from(envelope,v=>v-mean),energy=centered.reduce((a,b)=>a+b*b,0);
 if(energy<=1e-12)return 0;
 const lag=Math.round(60000/bpm/frameMs);
 let best=0;
 for(let l=Math.max(1,lag-1);l<=lag+1;l++){let xy=0;for(let i=0;i+l<centered.length;i++)xy+=centered[i]!*centered[i+l]!;best=Math.max(best,xy/energy);}
 return best;
}
/** Call only on a complete checksum-current native four-role bank. */
export function measureThreeToTwoMeterAlias(input:{bpm:number;bpmConfidence:number;drums:Float32Array;bass:Float32Array;other:Float32Array}):MeterAliasEvidence|null{
 const {bpm,bpmConfidence,drums,bass,other}=input;
 if(!Number.isFinite(bpm)||bpm<70||bpm>120||!Number.isFinite(bpmConfidence)||bpmConfidence>=.6
  ||drums.length!==bass.length||drums.length!==other.length||drums.length<44100*2*35)return null;
 const duration=Math.round(drums.length/2/44.1),dm=downsampleToAnalysisPcm(drums);
 const {envelope,frameMs}=onsetEnvelope(dm),altBpm=bpm*1.5;
 const c0=peakCorrelation(envelope,frameMs,bpm),c1=peakCorrelation(envelope,frameMs,altBpm);
 if(c0<.15||c1<c0*.9)return null;
 const baseGrid=estimateBeatGrid(envelope,frameMs,bpm),altGrid=estimateBeatGrid(envelope,frameMs,altBpm);
 if(!baseGrid.beatGridMs||!altGrid.beatGridMs||baseGrid.confidence===null||altGrid.confidence===null
  ||!supportedGrid(baseGrid.beatGridMs,bpm,duration)||!supportedGrid(altGrid.beatGridMs,altBpm,duration))return null;
 const profile=(b:number,g:number[],c:number):MashupSourceProfile=>({role:"instrumental",durationMs:duration,bpm:b,bpmConfidence:1,beatGridMs:g,beatConfidence:c,musicalKey:null,sections:[]});
 const oldDb=measureBackbeatParity(profile(bpm,baseGrid.beatGridMs,baseGrid.confidence),drums,44100)?.contrastDb??0;
 const newDb=measureBackbeatParity(profile(altBpm,altGrid.beatGridMs,altGrid.confidence),drums,44100)?.contrastDb??0;
 if(oldDb<3||newDb<6||newDb<oldDb+1.5)return null;
 const bm=downsampleToAnalysisPcm(bass),om=downsampleToAnalysisPcm(other);
 const make=(b:number,g:number[],c:number,ac:number,db:number):Candidate=>({bpm:b,grid:g,phaseConfidence:c,autocorrelation:ac,backbeatDb:db,bass:motifs(g,bm),other:motifs(g,om)});
 return selectThreeToTwoMeterAlias(make(bpm,baseGrid.beatGridMs,baseGrid.confidence,c0,oldDb),make(altBpm,altGrid.beatGridMs,altGrid.confidence,c1,newDb));
}
