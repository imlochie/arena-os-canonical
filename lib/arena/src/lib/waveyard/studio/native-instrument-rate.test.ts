import {test} from "node:test";
import assert from "node:assert/strict";
import {instrumentRateHarmonyRetained,instrumentTransferAccepted,validInstrumentWitness,fitNativeInstrumentRate,validateNativeInstrumentRatePlan,type InstrumentPhysicalWitness} from "./native-instrument-rate";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
const w:InstrumentPhysicalWitness={sourceId:"B",sourceChecksumSha256:"b".repeat(64),drumChecksumSha256:"d".repeat(64),frames:44100*150,selectedBpm:81,rawDoubleBpm:162.03,drumDoubleBpm:162,rawBands:[162.01,162.05],drumBands:[161.97,162.02]};
test("Instruments fractional rate needs independent stable original and isolated drum spectral bands",()=>{
 assert(validInstrumentWitness(w));
 assert(!validInstrumentWitness({...w,rawBands:[]}));
 assert(!validInstrumentWitness({...w,drumBands:[162]}));
 assert(!validInstrumentWitness({...w,rawBands:[162,163]}));
 assert(!validInstrumentWitness({...w,rawDoubleBpm:164}));
 assert(!validInstrumentWitness({...w,drumDoubleBpm:81}));
 assert(!validInstrumentWitness({...w,frames:44100*12}));
});
const transfer={matched:19,heldout:9,beforeMedianMs:35,afterMedianMs:5,beforeP90Ms:85,afterP90Ms:15,beforeCorrelation:.59,afterCorrelation:.61};
test("exact prepared source rate must improve shared held-out physical timing, never change for a marginal score",()=>{
 assert(instrumentTransferAccepted(transfer));
 for(const x of [{heldout:4},{afterMedianMs:20},{afterP90Ms:60},{beforeMedianMs:10},{afterCorrelation:.5},{afterP90Ms:NaN},{matched:11}])assert(!instrumentTransferAccepted({...transfer,...x}));
});
const metric=(first:number,second:number)=>({first,second,mean:(first+second)/2,firstMs:90000,secondMs:70000});
const base={bass:metric(.35,.41),vocal:metric(.46,.47),activeMs:225000};
test("a rate correction cannot sacrifice the retained musical relationships or coverage",()=>{
 assert(instrumentRateHarmonyRetained(base,{...base,bass:metric(.331,.42),vocal:metric(.459,.48)}));
 assert(!instrumentRateHarmonyRetained(base,{...base,bass:metric(.32,.5)}));
 assert(!instrumentRateHarmonyRetained(base,{...base,vocal:metric(.5,.43)}));
 assert(!instrumentRateHarmonyRetained(base,{...base,activeMs:200000}));
 assert(!instrumentRateHarmonyRetained(base,{...base,bass:{...base.bass,firstMs:50000}}));
});
test("without exact selected source or eligible plan, retain the original arrangement",()=>{
 const clock=(id:string,bpm:number,seconds:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"d".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:seconds*44100,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:Math.floor(seconds*bpm/60)},(_,i)=>i*60000/bpm)});
 const a=clock("A",98,230),b=clock("B",80.9,150),p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});assert(p.ok);
 assert.equal(fitNativeInstrumentRate(p.plan,[],{...w,sourceId:"A",frames:a.frames,sourceChecksumSha256:a.sourceChecksumSha256},w),p.plan);
 assert(validateNativeInstrumentRatePlan(p.plan));
 assert(!validateNativeInstrumentRatePlan({...p.plan,nativeInstrumentRate:{version:"instrument-physical-rate-v1",lead:w,donor:w,stemChecksumSha256:"4".repeat(64),previousRatio:.82,ratio:.83,entryFrame:0,pitchSemitones:1,transfer,before:base,after:base}}));
});
test("shared actual preparation witness distinguishes cumulative drift from a constant onset offset",async()=>{
 const {measureInstrumentTransfer}=await import("./native-instrument-rate");
 const rate=44100,sec=120,oldRatio=.985,newRatio=.9865,frames=sec*rate;
 const source=new Float32Array(frames*2),old=new Float32Array(Math.round(frames*oldRatio)*2),next=new Float32Array(Math.round(frames*newRatio)*2);
 // Nonmusical sparse transient probes: distinct aperiodic events, different
 // spectral shapes. No copyrighted or recognizable musical reference.
 let state=17;const rnd=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
 for(let at=.4;at<sec-.3;at+=.17+rnd()*.47){
  const a=rnd()*.7+.2,frequency=450+rnd()*3000;
  for(let j=0;j<Math.round(.035*rate);j++){
   const y=a*Math.exp(-j/(rate*.008))*Math.sin(2*Math.PI*frequency*j/rate),i=Math.round(at*rate)+j,o=Math.round(at*rate*oldRatio)+j,n=Math.round(at*rate*newRatio)+j;
   for(let c=0;c<2;c++){source[i*2+c]=y;old[o*2+c]=y;next[n*2+c]=y;}
  }
 }
 const proof=measureInstrumentTransfer(source,old,next,newRatio);
 assert(proof);assert(instrumentTransferAccepted(proof),JSON.stringify(proof));
});
test("verified Instruments correction binds selected source, untouched native lanes, two complete-source passes and exact prepared frames",async()=>{
 const {donorClipTempoMap}=await import("./local-tempo-map");
 const clock=(id:string,bpm:number,raw:number,sec:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"d".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:sec*44100,sampleRate:44100,bpm:raw,confidence:.92,beatGridMs:Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>i*60000/bpm)});
 const a=clock("A",98,97.5,230),b=clock("B",80.9,80.75,150),p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});assert(p.ok);assert(p.plan.clockRefinement);
 const ref=p.plan.clockRefinement,lead={...w,sourceId:"A",frames:a.frames,sourceChecksumSha256:a.sourceChecksumSha256,selectedBpm:97.5,rawDoubleBpm:196,drumDoubleBpm:196,rawBands:[196],drumBands:[196,195.99]};
 const donor={...w,frames:b.frames,sourceChecksumSha256:b.sourceChecksumSha256,selectedBpm:80.75,rawDoubleBpm:162,drumDoubleBpm:162,rawBands:[162],drumBands:[162,162.01]};
 const ratio=81/ref.lead.bpm,r=p.plan.roles.find(r=>r.role==="other")!,whole=Math.round(r.preparedSourceFrames*ratio),last=p.plan.durationFrames-r.entryFrame-whole;
 const pass=(at:number,n:number)=>{const src=n===whole?r.preparedSourceFrames:Math.ceil(n/ratio);return {timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:src,tempoMap:donorClipTempoMap(src/44.1,n/44.1,ratio)!};};
 const corrected={...r,pitchSemitones:1,durationRatio:ratio,preparedOutputFrames:whole,passes:[pass(r.entryFrame,whole),pass(r.entryFrame+whole,last)]};
 const result={...p.plan,roles:p.plan.roles.map(x=>x===r?corrected:x),nativeInstrumentRate:{version:"instrument-physical-rate-v1" as const,lead,donor,stemChecksumSha256:r.stemChecksumSha256,previousRatio:ref.durationRatio,ratio,entryFrame:r.entryFrame,pitchSemitones:1,transfer,before:base,after:base}};
 assert(validateNativeInstrumentRatePlan(result));
 const reordered=JSON.parse(JSON.stringify(result,(_k,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).reverse()):v));assert(validateNativeInstrumentRatePlan(reordered),"JSONB field ordering is not source geometry");
 for(const changed of [
 {...result,nativeInstrumentRate:{...result.nativeInstrumentRate,donor:{...donor,sourceChecksumSha256:"c".repeat(64)}}},
 {...result,roles:result.roles.map(x=>x.role==="other"?{...x,preparedOutputFrames:whole+1}:x)},
 {...result,roles:result.roles.map(x=>x.role==="vocals"?{...x,entryFrame:1}:x)},
 {...result,roles:result.roles.map(x=>x.role==="other"?{...x,passes:x.passes.map((p,i)=>i?{...p,timelineStartFrame:p.timelineStartFrame+1}:p)}:x)},
 ])assert(!validateNativeInstrumentRatePlan(changed));
});
