import test from "node:test";
import assert from "node:assert/strict";
import {trackAnchoredVariableClock,type Evidence,type Seed} from "./anchored-variable-clock";
import {buildBackingGrid,type BackingOnsets} from "../../../../../../../scripts/waveyard-research/upstream/grid";
const duration=120000;
function timestamps(period:(t:number)=>number){const a:number[]=[];for(let t=0;t<=duration;t+=period(t))a.push(t);return a;}
function track(truth:number[],omit:number[]=[],extra:number[]=[]){
 const evidence=(id:string,delta:number):Evidence=>({sourceId:"source",meterId:"known-beat",evidenceId:id,events:[...truth.filter((_,i)=>!omit.includes(i)),...extra].sort((a,b)=>a-b).map(t=>({timeMs:t+delta,confidence:1}))});
 const seed:Seed={sourceId:"source",meterId:"known-beat",nominalPeriodMs:500,firstOrdinal:0,firstMs:truth[0]!,secondMs:truth[1]!,endMs:duration};
 return trackAnchoredVariableClock(evidence("a",0),evidence("b",6),seed);
}
function arenaGrid(times:number[]){
 const onsets:BackingOnsets={envelope:{values:new Float32Array(0),frameMs:1,originMs:0},strengthAt:t=>times.some(x=>Math.abs(x-t)<=2)?1:0,onsetTimesMs:times,onsetStrengths:times.map(()=>1)};
 return buildBackingGrid(new Float32Array(0),44100,onsets,{beatGridMs:timestamps(()=>500),durationMs:duration})!.beatTimesMs;
}
test("slow acceleration and deceleration, abrupt tempo change: each true ordinal exactly once",()=>{
 for(const period of [(t:number)=>480+40*t/duration,(t:number)=>460+80*t/duration,(t:number)=>t<60000?500:480]){
   const truth=timestamps(period),actual=track(truth);
   assert.notEqual(actual.status,"unverified",actual.reason);
   // Do not claim the terminal point if its corroboration is beyond the known boundary.
   const interior=truth.filter(t=>t+6<=duration);
   assert.deepEqual(actual.points.map(x=>x.timeMs),interior);
   assert.equal(actual.bridgedCount,0);
   const old=arenaGrid(truth);
   console.log(JSON.stringify({status:actual.status,truth:truth.length,corroboratedInterior:interior.length,old:old.length,new:actual.points.length}));
 }
});
test("one or two unmarked positions bridge only between confirmed anchors, never count as attacks",()=>{
 const truth=timestamps(t=>480+40*t/duration),missing=[25,80,81,141,200,201],r=track(truth,missing);
 assert.equal(r.status,"complete",r.reason);assert.equal(r.points.length,truth.length);assert.equal(r.bridgedCount,missing.length);
 for(const p of r.points){assert(Math.abs(p.timeMs-truth[p.ordinal]!)<.5);assert.equal(p.observed,!missing.includes(p.ordinal));assert.equal(r.canPlaceAt(p.ordinal),p.observed);}
});
test("large gap cannot silently skip a beat; previous sequence remains exact",()=>{
 const truth=timestamps(()=>500),r=track(truth,[30,31,32]);assert.equal(r.status,"partial");assert.equal(r.points.at(-1)!.ordinal,29);
});
test("a lone later attack without the next corroborated beat cannot bridge",()=>{
 const truth=timestamps(()=>500),r=track(truth,[30,32,33,34]);assert.equal(r.status,"partial");assert.equal(r.points.at(-1)!.ordinal,29);
});
test("multiple potential beat attacks are ambiguous; no arbitrary loudest-hit decision",()=>{
 const truth=timestamps(()=>500),r=track(truth,[],[15025]);assert.equal(r.status,"partial");assert.equal(r.points.at(-1)!.ordinal,29);
});
test("wrong metrical seed or missing correlated reference refuses clock",()=>{
 const events=[{timeMs:0,confidence:1},{timeMs:250,confidence:1}];const a={sourceId:"x",meterId:"q",evidenceId:"same",events};
 assert.equal(trackAnchoredVariableClock(a,a,{sourceId:"x",meterId:"q",nominalPeriodMs:500,firstOrdinal:0,firstMs:0,secondMs:250,endMs:10000}).status,"unverified");
});
