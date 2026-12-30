import {test} from "node:test";
import assert from "node:assert/strict";
import {instrumentPocketQuietEdges,pocketPhaseImproved,pocketHarmonyImproved,validateNativeInstrumentPocketPlan,fitNativeInstrumentPocket} from "./native-instrument-pocket";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
const phase={entryMs:0,train:-.05,heldout:-.08,trainWindows:8,heldoutWindows:8};
const improved={...phase,entryMs:210,train:.25,heldout:.24};
test("independent first and repeat pocket require actual held-out improvement",()=>{
 assert(pocketPhaseImproved(phase,improved));
 for(const q of [{heldout:.03},{train:.04},{trainWindows:3},{heldoutWindows:3},{heldout:NaN}])assert(!pocketPhaseImproved(phase,{...improved,...q}));
 assert(!pocketPhaseImproved({...phase,heldout:.22},improved));
});
const score=(first:number,second:number)=>({first,second,mean:(first+second)/2,firstMs:85000,secondMs:80000});
const before={bass:score(.33,.42),vocal:score(.46,.48),activeMs:225000};
test("pocket retains both lyrical and bass harmonic support and coverage",()=>{
 assert(pocketHarmonyImproved(before,{...before,bass:score(.55,.49),vocal:score(.49,.477)}));
 assert(!pocketHarmonyImproved(before,{...before,bass:score(.53,.38),vocal:score(.49,.477)}));
 assert(!pocketHarmonyImproved(before,{...before,bass:score(.55,.49),vocal:score(.49,.44)}));
 assert(!pocketHarmonyImproved(before,{...before,bass:score(.55,.49),activeMs:199000}));
});
test("only quiet complete prepared edges can open a restart gap",()=>{
 const a=new Float32Array(44100*2);a.fill(.5,10000,50000);assert(instrumentPocketQuietEdges(a));
 a[5]=.04;assert(!instrumentPocketQuietEdges(a));a[5]=0;a[a.length-9]=.04;assert(!instrumentPocketQuietEdges(a));assert(!instrumentPocketQuietEdges(new Float32Array(100)));
});
test("unverified other restart is refused and ordinary unverified plans are unchanged",()=>{
 const clock=(id:string,bpm:number,sec:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"d".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:sec*44100,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>i*60000/bpm)});
 const a=clock("A",98,230),b=clock("B",80.9,150),p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});assert(p.ok);assert(validateNativeInstrumentPocketPlan(p.plan));
 const fake={role:"drums" as const,sourceId:"B",sourceChecksumSha256:b.sourceChecksumSha256,stemChecksumSha256:b.stemChecksums.drums!,sampleRate:44100,pcm:new Float32Array(2)};
 assert.equal(fitNativeInstrumentPocket(p.plan,[],fake),p.plan);
 assert(!validateNativeInstrumentPocketPlan({...p.plan,roles:p.plan.roles.map(x=>x.role==="other"?{...x,restartGapFrames:4410}:x)}));
});
test("independent gap geometry binds exact complete donor, source rate, proof and JSONB field ordering",async()=>{
 const {donorClipTempoMap}=await import("./local-tempo-map");
 const {validateNativeInstrumentRatePlan}=await import("./native-instrument-rate");
 const clock=(id:string,bpm:number,raw:number,sec:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"d".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:sec*44100,sampleRate:44100,bpm:raw,confidence:.92,beatGridMs:Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>i*60000/bpm)});
 const a=clock("A",98,97.5,230),b=clock("B",80.9,80.75,150),p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});assert(p.ok&&p.plan.clockRefinement);
 const w={sourceId:"B",sourceChecksumSha256:b.sourceChecksumSha256,drumChecksumSha256:"d".repeat(64),frames:b.frames,selectedBpm:80.75,rawDoubleBpm:162,drumDoubleBpm:162,rawBands:[162],drumBands:[162,162.01]};
 const lead={...w,sourceId:"A",frames:a.frames,sourceChecksumSha256:a.sourceChecksumSha256,selectedBpm:97.5,rawDoubleBpm:196,drumDoubleBpm:196,rawBands:[196],drumBands:[196,195.99]};
 const ref=p.plan.clockRefinement,ratio=81/ref.lead.bpm,r=p.plan.roles.find(x=>x.role==="other")!,whole=Math.round(r.preparedSourceFrames*ratio);
 assert.equal(r.entryFrame,0);
 const entry=8820,gap=4410,second=entry+whole+gap,remaining=p.plan.durationFrames-second;
 const pass=(at:number,n:number)=>{const src=n===whole?r.preparedSourceFrames:Math.ceil(n/ratio);return {timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:src,tempoMap:donorClipTempoMap(src/44.1,n/44.1,ratio)!};};
 const after={...before,bass:score(.55,.49),vocal:score(.49,.477)};
 const transfer={matched:19,heldout:9,beforeMedianMs:35,afterMedianMs:5,beforeP90Ms:85,afterP90Ms:15,beforeCorrelation:.59,afterCorrelation:.61};
 const corrected={...r,entryFrame:entry,restartGapFrames:gap,pitchSemitones:1,durationRatio:ratio,preparedOutputFrames:whole,passes:[pass(entry,whole),pass(second,remaining)]};
 const result={...p.plan,roles:p.plan.roles.map(x=>x===r?corrected:x),
 nativeInstrumentRate:{version:"instrument-physical-rate-v1" as const,lead,donor:w,stemChecksumSha256:r.stemChecksumSha256,previousRatio:ref.durationRatio,ratio,entryFrame:0,pitchSemitones:1,transfer,before,after:before},
 nativeInstrumentPocket:{version:"instrument-independent-pocket-v1" as const,donorDrumChecksum:w.drumChecksumSha256,stemChecksum:r.stemChecksumSha256,sourceChecksum:r.sourceChecksumSha256,entryFrame:entry,gapFrames:gap,baselineEntryFrame:0,firstBefore:phase,firstAfter:{...improved,entryMs:200},repeatBefore:phase,repeatAfter:{...improved,entryMs:300},before,after}};
 assert(validateNativeInstrumentRatePlan(result));assert(validateNativeInstrumentPocketPlan(result));
 const reordered=JSON.parse(JSON.stringify(result,(_k,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).reverse()):v));assert(validateNativeInstrumentRatePlan(reordered));assert(validateNativeInstrumentPocketPlan(reordered));
 assert(!validateNativeInstrumentPocketPlan({...result,nativeInstrumentPocket:{...result.nativeInstrumentPocket,donorDrumChecksum:"f".repeat(64)}}));
 assert(!validateNativeInstrumentPocketPlan({...result,nativeInstrumentPocket:{...result.nativeInstrumentPocket,repeatAfter:{...result.nativeInstrumentPocket.repeatAfter,heldout:.01}}}));
 assert(!validateNativeInstrumentPocketPlan({...result,roles:result.roles.map(x=>x===corrected?{...x,restartGapFrames:gap+1}:x)}));
 assert(!validateNativeInstrumentPocketPlan({...result,roles:result.roles.map(x=>x===corrected?{...x,passes:x.passes.map((q,i)=>i===0?{...q,sourceDurationFrames:q.sourceDurationFrames-1}:q)}:x)}));
});
