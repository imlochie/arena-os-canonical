import assert from "node:assert/strict";
import test from "node:test";
import { measureMappedSubdivision } from "./native-grid-subdivision";
const durationMs=120000,grid=Array.from({length:201},(_,i)=>i*600);
const input=(attacks: {timestampMs:number;strength:number;confidence:number}[],subdivision:2|3|4|6=3)=>({grid,durationMs,attacks,subdivision,timing:{kind:"uniform" as const,durationRatio:1,entryMs:0}});
const attacks=Array.from({length:590},(_,i)=>({timestampMs:i*200+15,strength:.8,confidence:.9}));
test("triplet attacks hold across all quarters, not every second subdivision",()=>{
 const r=measureMappedSubdivision(input(attacks,3));assert(r?.supported);assert.equal(r.detectorOffsetMs,15);
 assert(r.quarters.every(q=>q.support>.99&&q.midpointControl===0));
 assert.equal(measureMappedSubdivision(input(attacks,2))?.supported,false);
});
test("held-out phase shift does not retrain the detector offset",()=>{
 const r=measureMappedSubdivision(input(attacks.map(a=>({...a,timestampMs:a.timestampMs+(a.timestampMs>=60000?100:0)}))));
 assert(r);assert.equal(r.detectorOffsetMs,15);assert(!r.supported);assert(r.quarters.slice(2).every(q=>q.midpointControl>.95));
});
test("uniformly distributed events and detector echoes cannot manufacture support",()=>{
 const uniform=Array.from({length:1200},(_,i)=>({timestampMs:i*97,strength:.8,confidence:.9}));
 assert.equal(measureMappedSubdivision(input(uniform,6))?.supported,false);
 const repeated=Array.from({length:4},(_,q)=>Array.from({length:50},()=>({timestampMs:q*30000+200,strength:.8,confidence:.9}))).flat();
 assert.equal(measureMappedSubdivision(input(repeated))?.supported,false);
});
test("bounded piecewise mapping verifies the same shared grid without changing events",()=>{
 const d=attacks.map(a=>({...a,timestampMs:a.timestampMs/1.01}));
 const anchors=[0,40000,80000,120000].map(sourceMs=>({sourceMs,timelineMs:sourceMs*1.01}));
 const r=measureMappedSubdivision({...input(d),timing:{kind:"piecewise",anchors,nominalRatio:1}});
 assert(r?.supported);
 assert.equal(measureMappedSubdivision({...input(d),timing:{kind:"piecewise",anchors:anchors.map((a,i)=>i===2?{...a,timelineMs:95000}:a),nominalRatio:1}}),null);
});
test("reject invalid grid and unavailable source coverage",()=>{
 assert.equal(measureMappedSubdivision({...input(attacks),grid:[0,100,90]}),null);
 assert.equal(measureMappedSubdivision({...input(attacks),timing:{kind:"uniform",durationRatio:1,entryMs:-100}}),null);
 assert.equal(measureMappedSubdivision(input(attacks.slice(0,100)))?.supported,false);
});
