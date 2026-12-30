import {measureCoherentPulseBands} from "./native-coherent-pulse-batch";
import {fftInPlace} from "../worker-local/analysis-engine";
import {weightedPulseEnvelopeSet,measureCoherentPulse} from "./native-coherent-pulse";
import {prepareWholeRoleSource,cropPreparedRole} from "./local-tempo-map";
import {measureInstrumentTransfer} from "./native-instrument-rate";
import {validRepeatedDrumWitness,repeatedDrumScope,repeatedDrumTransferAccepted,repeatedDrumPlacement,repeatedDrumPhaseImproved,repeatedDrumQuietEdges,validateNativeRepeatedDrumPocket,type RepeatedDrumWitness,type RepeatedDrumPhase,type RepeatedDrumPocketProof} from "./native-repeated-drum-pocket-geometry";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
type VerifiedOriginal={sourceId:string;checksum:string;pcm:Float32Array};
type Plan=NativeRoleClockPlan&{nativeRepeatedDrumPocket?:RepeatedDrumPocketProof};
const SR44=44100;
const SR=11025,FFT=1024,HOP=55,frameMs=1000*HOP/SR,centerMs=1000*FFT/2/SR;
const bands=[[35,140],[140,450],[450,1500],[1500,3500],[3500,5000]] as const;
const med=(a:number[])=>{if(!a.length)return -1;const b=a.slice().sort((x,y)=>x-y);return (b[(b.length-1)>>1]!+b[b.length>>1]!)/2;};
const quant=(x:Float32Array,p:number)=>{const s=x.slice().sort();return s[Math.floor(p*(s.length-1))]!;};
function env(stereo:Float32Array){
 const mono=Float32Array.from({length:Math.floor(stereo.length/8)},(_,i)=>{let v=0;for(let j=0;j<8;j++)v+=stereo[i*8+j]!;return v/8});
 const n=Math.floor((mono.length-FFT)/HOP)+1,e=Array.from({length:bands.length},()=>new Float32Array(n)),w=Float64Array.from({length:FFT},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/FFT)),real=new Float64Array(FFT),imag=new Float64Array(FFT);
 const binSpec=Array.from({length:FFT/2},(_,i)=>bands.findIndex(([lo,hi])=>i*SR/FFT>=lo&&i*SR/FFT<hi));
 for(let at=0;at<n;at++){for(let i=0;i<FFT;i++){real[i]=mono[at*HOP+i]!*w[i]!;imag[i]=0;}fftInPlace(real,imag);for(let i=1;i<FFT/2;i++){const b=binSpec[i]!;if(b>=0)e[b]![at]!+=real[i]!**2+imag[i]!**2;}}
 return e.map(x=>{const q=Math.max(quant(x,.85),1e-8),onset=x.map((v,i)=>i?Math.max(0,Math.log1p(v/q)-Math.log1p(x[i-1]!/q)):0);const weights=Array.from({length:17},(_,i)=>Math.exp(-.5*((i-8)/2)**2)),norm=weights.reduce((a,b)=>a+b,0);const smooth=onset.map((_,i)=>weights.reduce((s,w,j)=>s+w*(onset[Math.max(0,Math.min(onset.length-1,i+j-8))]??0),0)/norm);const p=Math.max(quant(smooth,.9),1e-8);return smooth.map(v=>v/p);});
}
const sample=(a:Float32Array,t:number)=>{const f=(t-centerMs)/frameMs,i=Math.floor(f);return i<0||i+1>=a.length?0:a[i]!+(a[i+1]!-a[i]!)*(f-i);};
function corr(a:Float32Array,b:Float32Array,start:number,span:number,shift:number,ratio:number,begin:number){let x=0,y=0,xx=0,yy=0,xy=0,n=0;for(let t=0;t<span;t+=10){const v=sample(a,start+t),u=sample(b,(start+t-begin-shift)/ratio);x+=v;y+=u;xx+=v*v;yy+=u*u;xy+=v*u;n++;}return (xy-x*y/n)/Math.max(1e-12,Math.sqrt(Math.max(0,(xx-x*x/n)*(yy-y*y/n))));}

type Env=ReturnType<typeof env>;
/** Use a single predetermined physical subdivision search, never tempo
 * guesses learned from the target mashup or reference. The independent raw
 * source and its own isolated drum require stable all-song frequency and
 * disjoint band corroboration, including any contradictory stable band. */
function witness(original:VerifiedOriginal,drum:NativeRolePcm,clock:NativeRoleClock,selectedBpm:number):RepeatedDrumWitness|null{
 if(original.sourceId!==clock.sourceId||original.checksum!==clock.sourceChecksumSha256||original.pcm.length!==clock.frames*2||
 drum.role!=="drums"||drum.sourceId!==clock.sourceId||drum.sourceChecksumSha256!==clock.sourceChecksumSha256||drum.stemChecksumSha256!==clock.stemChecksums.drums||drum.sampleRate!==44100||drum.pcm.length!==original.pcm.length)return null;
 const measure=(pcm:Float32Array)=>{
  const set=weightedPulseEnvelopeSet(pcm),m=(k:keyof typeof set)=>measureCoherentPulse({...set[k],coarseBpm:selectedBpm*2});
  const primary=m("all");if(!primary?.stable)return null;
  const bandFit=measureCoherentPulseBands({low:set.low,middle:set.middle,upper:set.upper},selectedBpm*2);
  const bands=(["low","middle","upper"] as const).map(k=>bandFit[k]).filter(p=>p?.stable).map(p=>p!.bpm);
  return {primary:primary.bpm,bands};
 };
 const a=measure(original.pcm),b=measure(drum.pcm);if(!a||!b)return null;
 const result={sourceId:clock.sourceId,sourceChecksumSha256:clock.sourceChecksumSha256,drumChecksumSha256:drum.stemChecksumSha256,frames:clock.frames,selectedBpm,rawDoubleBpm:a.primary,drumDoubleBpm:b.primary,rawBands:a.bands,drumBands:b.bands};
 return validRepeatedDrumWitness(result)?result:null;
}
function score(a:Env,b:Env,windows:number[],period:number,shift:number,ratio:number,begin:number):RepeatedDrumPhase{
 const rows=windows.map(t=>med(a.map((v,i)=>corr(v,b[i]!,t,8*period,shift,ratio,begin))));
 const train=rows.filter((_,i)=>i%2===0),heldout=rows.filter((_,i)=>i%2===1);
 return {train:med(train),heldout:med(heldout),trainWindows:train.length,heldoutWindows:heldout.length};
}
function render(r:NativeRolePlacement,prepared:Float32Array,total:number){
 const out=new Float32Array(total*2);
 for(const p of r.passes){
  const part=cropPreparedRole(prepared,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:p.timelineStartFrame,clipFrames:p.durationFrames,pitchSemitones:0,taper:true},0,p.durationFrames);
  if(!part)return null;
  out.set(part,p.timelineStartFrame*2);
 }return out;
}
/** Only short-prepared donor Drums, two complete-bank source clocks and all
 * three retained lead roles. Source-only training picks offsets; actual
 * prepared full-timeline observations and held-out windows independently
 * verify the chosen timing. A refusal preserves the existing accepted plan. */
export function fitNativeRepeatedDrumPocket(input:{plan:Plan;clocks:readonly NativeRoleClock[];nativeDrums:NativeRolePcm;donorDrums:NativeRolePcm;originals:readonly VerifiedOriginal[]}):Plan{
 const {plan,clocks,nativeDrums,donorDrums,originals}=input,d=repeatedDrumScope(plan);
 if(!d||plan.nativeRepeatedDrumPocket||d.restartGapFrames||d.entryFrame!==0||clocks.length!==2||originals.length!==2||!Number.isFinite(plan.masterBpm)||d.durationRatio<.75||d.durationRatio>1.33||d.stemChecksumSha256!==donorDrums.stemChecksumSha256)return plan;
 const l=clocks.find(x=>x.sourceId===plan.leadSourceId),r=clocks.find(x=>x.sourceId===d.sourceId);
 if(!l||!r||l.frames!==plan.durationFrames||r.frames!==d.preparedSourceFrames)return plan;
 const rawLead=originals.find(x=>x.sourceId===l.sourceId),rawDonor=originals.find(x=>x.sourceId===r.sourceId);if(!rawLead||!rawDonor)return plan;
 const lead=witness(rawLead,nativeDrums,l,plan.masterBpm),donor=witness(rawDonor,donorDrums,r,plan.masterBpm*d.durationRatio);if(!lead||!donor)return plan;
 const ratio=donor.drumDoubleBpm/lead.drumDoubleBpm,period=120000/lead.drumDoubleBpm,preparedFrames=Math.round(d.preparedSourceFrames*ratio),cycle=preparedFrames/44.1,total=plan.durationFrames/44.1;
 const delta=Math.abs(ratio-d.durationRatio)*d.preparedSourceFrames/44.1;
 if(ratio<.75||ratio>1.33||Math.abs(ratio/d.durationRatio-1)>.005||delta<60||delta>1500||cycle>=total||total-cycle>=cycle)return plan;
 const windows=(start:number,span:number)=>{const out:number[]=[];for(let off=0;off<span-8*period;off+=8*period)out.push(start+off);return out;};
 const a=windows(0,cycle),b=windows(cycle,total-cycle);if(a.length<16||b.length<6)return plan;
 const src=env(donorDrums.pcm),ref=env(nativeDrums.pcm);
 const pick=(windows:number[],start:number,min:number,max:number)=>{
  let best:{shift:number;phase:RepeatedDrumPhase}|null=null;
  for(let shift=Math.ceil(min/10)*10;shift<=max;shift+=10){
   const phase=score(ref,src,windows,period,shift,ratio,start);
   // Held-out evidence is not used to select the candidate.
   if(!best||phase.train>best.phase.train)best={shift,phase};
  }return best;
 };
 const first=pick(a,0,0,period);if(!first)return plan;
 const second=pick(b,cycle,first.shift,Math.min(period,first.shift+400));if(!second)return plan;
 const entry=Math.round(first.shift*44.1),gap=Math.round((second.shift-first.shift)*44.1),placement=repeatedDrumPlacement(d,plan.durationFrames,ratio,entry,gap);if(!placement)return plan;
 const old=prepareWholeRoleSource(donorDrums.pcm,d.durationRatio,0),next=prepareWholeRoleSource(donorDrums.pcm,ratio,0);
 if(old.length!==d.preparedOutputFrames*2||next.length!==preparedFrames*2||!repeatedDrumQuietEdges(next))return plan;
 const transfer=measureInstrumentTransfer(donorDrums.pcm,old,next,ratio);if(!transfer||!repeatedDrumTransferAccepted(transfer))return plan;
 const oldTrack=render(d,old,plan.durationFrames),newTrack=render(placement,next,plan.durationFrames);if(!oldTrack||!newTrack)return plan;
 const x=env(oldTrack),y=env(newTrack);
 const beforeFirst=score(ref,x,a,period,0,1,0),beforeRepeat=score(ref,x,b,period,0,1,0),afterFirst=score(ref,y,a,period,0,1,0),afterRepeat=score(ref,y,b,period,0,1,0);
 if(!repeatedDrumPhaseImproved(beforeFirst,first.phase,afterFirst,false)||!repeatedDrumPhaseImproved(beforeRepeat,second.phase,afterRepeat,true))return plan;
 const result:Plan={...plan,roles:plan.roles.map(r=>r===d?placement:r),nativeRepeatedDrumPocket:{version:"repeated-drum-pocket-v1",lead,donor,previousRatio:d.durationRatio,ratio,entryFrame:entry,gapFrames:gap,transfer,sourceFirst:first.phase,sourceRepeat:second.phase,beforeFirst,beforeRepeat,afterFirst,afterRepeat}};
 return validateNativeRepeatedDrumPocket(result)?result:plan;
}
