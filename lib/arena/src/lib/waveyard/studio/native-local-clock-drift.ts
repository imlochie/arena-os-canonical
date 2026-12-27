import type { weightedPulseEnvelopeSet } from "./native-coherent-pulse";
type EnvelopeSet = ReturnType<typeof weightedPulseEnvelopeSet>;
type Envelope = EnvelopeSet["low"];
type Band = "low"|"middle"|"upper";
type Witness = "drum-middle"|"drum-upper"|"raw-low"|"raw-middle"|"raw-upper";
const witnesses: readonly Witness[] = ["drum-middle","drum-upper","raw-low","raw-middle","raw-upper"];
const mean=(values:readonly number[])=>values.reduce((sum,x)=>sum+x,0)/Math.max(1,values.length);
const wrap=(x:number,period:number)=>((x+period/2)%period+period)%period-period/2;
const finite=(v:number)=>Number.isFinite(v);
type Phase={strength:number;lagMs:number};
function phase(e:Envelope,bpm:number,lo:number,hi:number):Phase{
 const start=Math.max(0,Math.ceil(lo/e.frameMs)),end=Math.min(e.envelope.length,Math.floor(hi/e.frameMs));
 if(end-start<8)return {strength:0,lagMs:0};
 let m=0;for(let i=start;i<end;i++)m+=e.envelope[i]!;m/=(end-start);
 let re=0,im=0,den=0;
 for(let i=start;i<end;i++){const v=e.envelope[i]!-m,p=-2*Math.PI*bpm*i*e.frameMs/60000;re+=v*Math.cos(p);im+=v*Math.sin(p);den+=Math.abs(v);}
 return {strength:Math.hypot(re,im)/(den||1),lagMs:-Math.atan2(im,re)*60000/bpm/(2*Math.PI)};
}
type DriftRow={atMs:number;offsetMs:number;fullOffsetMs:number;doubleOffsetMs:number};
type BandProof={band:Witness;beforeMeanMs:number;afterMeanMs:number;afterMaxMs:number;minStrength:number};
type FamilyProof={subdivision:1|2;offsetsMs:number[];minTrainingStrength:number;witnesses:BandProof[]};
export type LocalPhaseDriftProof={kind:"independent-multiband-relative-drift-v1";bpm:number;durationMs:number;anchors:DriftRow[];full:FamilyProof;double:FamilyProof};
/**
 * Report-only slowly moving rhythmic phase, derived solely from isolated
 * low-band novelty, independently validated by five held-out raw/isolated
 * bands and two metrical families. This is relative phase, NOT a beat origin,
 * absolute tempo map, or permission to warp/loop a source. No interpolation
 * at song boundaries is implied. Do not use to rescue an unverified beat
 * family, reject genuine changes of rhythmic emphasis, or shift a native stem.
 */
export function measureNativeLocalPhaseDrift(input:{bpm:number;durationMs:number;raw:EnvelopeSet;drums:EnvelopeSet}):LocalPhaseDriftProof|null{
 const {bpm,durationMs,raw,drums}=input;
 if(!finite(bpm)||bpm<60||bpm>180||!finite(durationMs)||durationMs<120000||durationMs>540000)return null;
 const n=Math.floor(durationMs/15000),step=durationMs/n,bands:readonly Band[]=["low","middle","upper"];
 const valid=(e:Envelope)=>finite(e.frameMs)&&e.frameMs>0&&e.frameMs<=15&&Math.abs(e.envelope.length*e.frameMs-durationMs)<=100&&e.envelope.every(finite);
 if(![raw,drums].every(set=>bands.every(b=>valid(set[b])))||Math.abs(raw.low.frameMs-drums.low.frameMs)>1e-9)return null;
 const windows=Array.from({length:n},(_,i)=>({lo:i*step,hi:(i+1)*step}));
 const measure=(k:1|2):FamilyProof|null=>{
  const period=60000/(bpm*k);
  const training=windows.map(w=>phase(drums.low,bpm*k,w.lo,w.hi));
  const minTrainingStrength=Math.min(...training.map(x=>x.strength));
  if(minTrainingStrength<.10)return null;
  const offsetsMs=[0];
  for(let i=1;i<n;i++){
   const d=wrap(training[i]!.lagMs-training[i-1]!.lagMs,period);
   if(Math.abs(d)>Math.min(period*.45,step*.015))return null;
   offsetsMs.push(offsetsMs[i-1]!+d);
  }
  if(Math.max(...offsetsMs)-Math.min(...offsetsMs)<60||Math.max(...offsetsMs.map(Math.abs))>period*.45)return null;
  const proof:BandProof[]=[];
  for(const key of witnesses){
   const [source,band]=key.split("-") as ["raw"|"drum",Band];
   const e=(source==="raw"?raw:drums)[band],values=windows.map(w=>phase(e,bpm*k,w.lo,w.hi));
   const minStrength=Math.min(...values.map(x=>x.strength));
   if(minStrength<.10)return null;
   const base=values[0]!.lagMs;
   const before=values.map(v=>Math.abs(wrap(v.lagMs-base,period))).slice(1);
   const after=values.map((v,i)=>Math.abs(wrap(v.lagMs-base-offsetsMs[i]!,period))).slice(1);
   const beforeMeanMs=mean(before),afterMeanMs=mean(after),afterMaxMs=Math.max(...after);
   if(beforeMeanMs<35||beforeMeanMs-afterMeanMs<15||afterMeanMs>beforeMeanMs*.5||
      afterMeanMs>(k===1?25:15)||afterMaxMs>(k===1?50:25))return null;
   proof.push({band:key,beforeMeanMs,afterMeanMs,afterMaxMs,minStrength});
  }
  return {subdivision:k,offsetsMs,minTrainingStrength,witnesses:proof};
 };
 const full=measure(1),double=measure(2);
 if(!full||!double||full.offsetsMs.some((v,i)=>Math.abs(v-double.offsetsMs[i]!)>20))return null;
 const anchors=windows.map((w,i)=>({atMs:(w.lo+w.hi)/2,offsetMs:(full.offsetsMs[i]!+double.offsetsMs[i]!)/2,fullOffsetMs:full.offsetsMs[i]!,doubleOffsetMs:double.offsetsMs[i]!}));
 return {kind:"independent-multiband-relative-drift-v1",bpm,durationMs,anchors,full,double};
}
