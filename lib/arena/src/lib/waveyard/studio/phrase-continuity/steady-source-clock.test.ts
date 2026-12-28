import test from "node:test";
import assert from "node:assert/strict";
import {buildSteadySourceClock,type Event,type View,type PhysicalTempo} from "./steady-source-clock";
const durationMs=120000,periodMs=500,sourceSha256="a".repeat(64);
const proof:PhysicalTempo={sourceSha256,durationMs,periodMs,evidenceId:"physical",verifiedBySourceMeasurement:true};
function view(sha:string,id:string,events:(band:number)=>Event[]):View{return {sourceSha256,assetSha256:sha.repeat(64),evidenceId:id,durationMs,bands:{low:events(0),mid:events(1),high:events(2)}}}
function ticks(phase:number,opts:{jitter?:number;gap?:boolean;lateShift?:number;half?:boolean}={}):Event[]{
 const a:Event[]=[];const step=opts.half?250:500;
 for(let n=0;n<durationMs/step;n++){
  if(opts.gap&&n%7===2)continue;
  const t=phase+n*step+(opts.jitter??0)*Math.sin(n*1.472)+(n*step>=60000?(opts.lateShift??0):0);if(t>=0&&t<durationMs)a.push({timeMs:t,strength:.8});
 }
 return a.sort((a,b)=>a.timeMs-b.timeMs);
}
test("fixed pulse with sparse attacks yields one globally coherent clock without phase reset",()=>{
 const a=view("a","mix",b=>ticks(120+b*3,{jitter:7,gap:true})),b=view("b","drums",b=>ticks(126+b*2,{jitter:4,gap:true}));
 const r=buildSteadySourceClock(proof,a,b);assert.equal(r.status,"stable-beat-phase");assert(Math.abs(r.phaseMs!-125)<8);
 assert.equal(r.gridMs.length,240);assert(r.gridMs.slice(1).every((x,i)=>Math.abs(x-r.gridMs[i]!-500)<1e-8));assert.equal(r.eligibleForBarPlacement,false);
});
test("half-beat symmetry must not invent a metrical orientation",()=>{
 const a=view("a","mix",()=>ticks(100,{half:true})),b=view("b","drums",()=>ticks(100,{half:true}));
 assert.equal(buildSteadySourceClock(proof,a,b).status,"abstain");
});
test("heldout phase shift cannot change the trained origin",()=>{
 const a=view("a","mix",()=>ticks(100,{lateShift:130})),b=view("b","drums",()=>ticks(100,{lateShift:130}));
 const r=buildSteadySourceClock(proof,a,b);assert.equal(r.status,"abstain");assert.match(r.reason,/held-out/);assert.equal(r.gridMs.length,0);
});
test("distinctly syncopated drum and source phases abstain instead of averaging",()=>{
 const a=view("a","mix",()=>ticks(80)),b=view("b","drums",()=>ticks(280));
 assert.equal(buildSteadySourceClock(proof,a,b).status,"abstain");
});
test("single dominant band cannot determine source phase",()=>{
 const a=view("a","mix",i=>i===0?ticks(80):ticks(80,{half:true})),b=view("b","drums",()=>ticks(80));
 assert.equal(buildSteadySourceClock(proof,a,b).status,"abstain");
});
test("different recording, same observation, invalid event order all abstain",()=>{
 const a=view("a","mix",()=>ticks(80)),b=view("b","drums",()=>ticks(80));
 assert.equal(buildSteadySourceClock(proof,a,{...b,sourceSha256:"c".repeat(64)}).status,"abstain");
 assert.equal(buildSteadySourceClock(proof,a,{...b,evidenceId:"mix"}).status,"abstain");
 assert.equal(buildSteadySourceClock(proof,a,{...b,bands:{...b.bands,low:[...b.bands.low].reverse()}}).status,"abstain");
});
