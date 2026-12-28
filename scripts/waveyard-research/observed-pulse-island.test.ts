import assert from "node:assert/strict";
import {test} from "node:test";
import {trackObservedPulseIsland,type PulseEvidence,type PulseSeed,type PulseEvent} from "./observed-pulse-island";
import {auditBeatClockContinuity,type ObservedClock} from "./beat-clock-continuity";
import {buildBackingGrid,type BackingOnsets} from "./upstream/grid";

const sourceId="source-fixture",meterId="verified-quarter";
function timestamps(period:(t:number)=>number,end=120000){
 const out:number[]=[];for(let t=0;t<=end;t+=period(t))out.push(t);return out;
}
function stream(times:readonly number[],evidenceId:string,offset=0):PulseEvidence{
 return {sourceId,meterId,evidenceId,events:times.map(t=>({timeMs:t+offset,confidence:1}))};
}
function seeded(times:readonly number[]):PulseSeed{
 return {sourceId,meterId,firstOrdinal:0,firstMs:times[0]!,secondMs:times[1]!,
  nominalPeriodMs:500,endMs:times.at(-1)!+20};
}
function ref(times:readonly number[],id:string,offset=0):ObservedClock{
 return {sourceId,meterId,evidenceId:id,beats:times.map((t,ordinal)=>({ordinal,timeMs:t+offset,confidence:1}))};
}
function audit(truth:readonly number[],candidate:readonly number[]){
 return auditBeatClockContinuity(ref(truth,"truth-a"),ref(truth,"truth-b",5),
  {sourceId,meterId,evidenceId:"candidate",beatTimesMs:candidate});
}
function arenaGrid(times:number[]){
 const onsets:BackingOnsets={envelope:{values:new Float32Array(0),frameMs:1,originMs:0},
  strengthAt:t=>times.some(x=>Math.abs(x-t)<=2)?1:0,onsetTimesMs:times,onsetStrengths:times.map(()=>1)};
 return buildBackingGrid(new Float32Array(0),44100,onsets,{beatGridMs:timestamps(()=>500),durationMs:120000})!.beatTimesMs;
}
for(const [label,period] of [
 ["constant",()=>500],
 ["slightly inaccurate global estimate",()=>491],
 ["gentle ramp",(t:number)=>480+40*t/120000],
 ["wider ramp",(t:number)=>460+80*t/120000],
 ["tempo step",(t:number)=>t<60000?500:480],
] as const){
 test(label+" preserves every observed ordinal",()=>{
  const truth=timestamps(period);
  const r=trackObservedPulseIsland(stream(truth,"original"),stream(truth,"independent-drums",5),seeded(truth));
  assert.equal(r.status,"observed-to-boundary");
  assert.equal(r.pulses.length,truth.length);
  assert.deepEqual(r.pulses.map(x=>x.timeMs),truth);
  assert.equal(audit(truth,r.pulses.map(x=>x.timeMs)).status,"consistent");
  const prior=audit(truth,arenaGrid(truth));
  if(label.includes("ramp")||label==="tempo step")assert.equal(prior.status,"defect");
  console.log(JSON.stringify({case:label,observed:r.pulses.length,oldIssues:prior.issues.length,newIssues:0}));
 });
}
test("two independently confirmed strong eighth-note subdivisions do not switch known metrical level",()=>{
 const truth=timestamps(()=>500,30000);
 const everyEighth=timestamps(()=>250,30000);
 const r=trackObservedPulseIsland(stream(everyEighth,"a"),stream(everyEighth,"b",5),seeded(truth));
 assert.equal(r.status,"observed-to-boundary");
 assert.deepEqual(r.pulses.map(x=>x.timeMs),truth);
});
test("two near-beat candidates abstain instead of picking the louder attack",()=>{
 const truth=timestamps(()=>500,30000);
 const a=[...truth,10015].sort((a,b)=>a-b);
 const r=trackObservedPulseIsland(stream(a,"a"),stream(a,"b",2),seeded(truth));
 assert.equal(r.status,"abstained");assert.equal(r.reason,"ambiguous-pulse");
 assert.equal(r.nextOrdinal,20);assert.equal(r.observedThroughMs,9500);
});
test("an unsupported attack in either source ends the island, never inventing a beat",()=>{
 const truth=timestamps(()=>500,30000),partial=truth.filter(t=>t!==10000);
 const r=trackObservedPulseIsland(stream(truth,"a"),stream(partial,"b",5),seeded(truth));
 assert.equal(r.status,"abstained");assert.equal(r.reason,"insufficient-pulse");
 assert.equal(r.nextOrdinal,20);assert.equal(r.observedThroughMs,9500);
 assert.equal(r.pulses.some(p=>p.timeMs>=10000),false);
});
test("weak events are not proof",()=>{
 const truth=timestamps(()=>500,30000);
 const secondary=stream(truth,"b",5);
 const weak={...secondary,events:secondary.events.map((e,i)=>i===20?{...e,confidence:.3}:e)};
 const r=trackObservedPulseIsland(stream(truth,"a"),weak,seeded(truth));
 assert.equal(r.reason,"insufficient-pulse");
});
test("unsupported metrical level, source mismatch, and shared evidence abstain",()=>{
 const truth=timestamps(()=>500,30000),a=stream(truth,"a"),b=stream(truth,"b");
 for(const bad of [a,{...b,meterId:"other"},{...b,sourceId:"other"}])
  assert.equal(trackObservedPulseIsland(a,bad,seeded(truth)).status,"unverified");
 assert.equal(trackObservedPulseIsland(a,b,{...seeded(truth),secondMs:250}).reason,"invalid-evidence");
});
test("cannot extrapolate a seed through sparse short coverage",()=>{
 const truth=timestamps(()=>500,3000);
 const r=trackObservedPulseIsland(stream(truth,"a"),stream(truth,"b",5),seeded(truth));
 assert.equal(r.status,"unverified");
 assert.equal(r.pulses.length,truth.length);
});
test("tempo outside verified metrical bounds abstains rather than retiming",()=>{
 const truth=timestamps(t=>t<6000?500:350,30000);
 const r=trackObservedPulseIsland(stream(truth,"a"),stream(truth,"b",5),seeded(truth));
 assert.equal(r.reason,"insufficient-pulse");assert.equal(r.observedThroughMs,6000);
});
test("a wrong seed cannot be rescued by near events from another phase",()=>{
 const truth=timestamps(()=>500,30000);
 const r=trackObservedPulseIsland(stream(truth,"a"),stream(truth,"b",5),{...seeded(truth),firstMs:100,secondMs:600});
 assert.equal(r.reason,"seed-not-corroborated");assert.equal(r.pulses.length,0);
});
test("a shared boundary is not inferred from the last timestamp alone",()=>{
 const truth=timestamps(()=>500,30000);
 const r=trackObservedPulseIsland(stream(truth,"a"),stream(truth,"b",5),{...seeded(truth),endMs:31000});
 assert.equal(r.reason,"insufficient-pulse");assert.equal(r.observedThroughMs,30000);
});
test("two channels with small independent timing jitter retain exact ordinals",()=>{
 const truth=timestamps(t=>480+40*t/120000);
 const a=truth.map((t,i)=>t+((i%5)-2)*3+(i===0?6:0));
 const b=truth.map((t,i)=>t+((i%7)-3)*2+(i===0?6:0));
 const r=trackObservedPulseIsland(stream(a,"a"),stream(b,"b"),seeded(truth));
 assert.equal(r.status,"observed-to-boundary");
 assert.equal(r.pulses.length,truth.length);
 assert.equal(audit(truth,r.pulses.map(x=>x.timeMs)).status,"consistent");
});
test("evidence beyond the jointly verified boundary is not used",()=>{
 const truth=timestamps(()=>500,10000);
 const r=trackObservedPulseIsland(stream(truth,"a"),stream(truth,"b",5),{...seeded(truth),endMs:10000});
 assert.equal(r.status,"abstained");
 assert.equal(r.reason,"insufficient-pulse");
 assert.equal(r.observedThroughMs,9500);
});
