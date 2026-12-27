import test from "node:test";import assert from "node:assert/strict";
import {measureNativeLocalPhaseDrift} from "./native-local-clock-drift";
const frameMs=10,bpm=110,durationMs=180000,period=60000/bpm;
const drift=(t:number)=>-105*Math.sin(Math.PI*t/durationMs);
function env(shift:(t:number)=>number,phaseMs=0,weak=false){
 const envelope=Float32Array.from({length:durationMs/frameMs},(_,i)=>{
  const t=i*frameMs,p=2*Math.PI*(t-shift(t)-phaseMs)/period;
  return weak?1:2+.8*Math.cos(p)+.8*Math.cos(2*p);
 });return {envelope,frameMs};
}
function set(shift:(t:number)=>number,weak=false){return {all:env(shift,0,weak),low:env(shift,11,weak),middle:env(shift,23,weak),upper:env(shift,37,weak)};}
test("held-out raw and isolated bands verify gradual drift without moving a source",()=>{
 const raw=set(drift),drums=set(drift),p=measureNativeLocalPhaseDrift({bpm,durationMs,raw,drums});
 assert(p);assert.equal(p.anchors.length,12);assert(p.anchors.every((a,i)=>Math.abs(a.offsetMs-(drift(a.atMs)-drift(p.anchors[0]!.atMs)))<10));
 assert(p.full.witnesses.every(x=>x.afterMeanMs<10));assert(p.double.witnesses.every(x=>x.afterMeanMs<10));
 assert.equal(p.anchors[0]!.offsetMs,0);assert(p.anchors[0]!.atMs>0&&p.anchors.at(-1)!.atMs<durationMs);
});
test("constant clock, conflicting source, absent witness and wrong length abstain",()=>{
 assert.equal(measureNativeLocalPhaseDrift({bpm,durationMs,raw:set(()=>0),drums:set(()=>0)}),null);
 assert.equal(measureNativeLocalPhaseDrift({bpm,durationMs,raw:set(t=>-drift(t)),drums:set(drift)}),null);
 assert.equal(measureNativeLocalPhaseDrift({bpm,durationMs,raw:set(drift,true),drums:set(drift)}),null);
 assert.equal(measureNativeLocalPhaseDrift({bpm,durationMs:durationMs+1000,raw:set(drift),drums:set(drift)}),null);
});
