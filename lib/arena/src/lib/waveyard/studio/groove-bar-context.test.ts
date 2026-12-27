import test from "node:test";import assert from "node:assert/strict";
import {measureGrooveBarContexts,measureGrooveOriginHypotheses} from "./groove-bar-context";
import type {SourceEvent} from "../types/musical-events";
const grid=Array.from({length:21},(_,i)=>i*500);
const ev=(t:number,r:SourceEvent["rhythmicClass"]=null):SourceEvent=>({timestampMs:t,strength:.8,confidence:.9,rhythmicClass:r});
const meter={beatsPerBar:4,firstDownbeatIndex:0,verified:true};
test("unknown meter and weak beat evidence cannot create groove labels",()=>{
 assert.deepEqual(measureGrooveBarContexts({events:[],beatGridMs:grid,beatConfidence:.9,meter:{...meter,verified:false}}),[]);
 assert.deepEqual(measureGrooveBarContexts({events:[],beatGridMs:grid,beatConfidence:.6,meter}),[]);
});
test("pattern recurrence, contrasting dense late bar and sparse rest remain distinct",()=>{
 const events:SourceEvent[]=[];
 for(const bar of [0,1,3])for(const t of [0,500,1000,1500])events.push(ev(bar*2000+t));
 for(const t of [1000,1125,1250,1375,1500,1625,1750,1875])events.push(ev(4000+t));
 const r=measureGrooveBarContexts({events,beatGridMs:grid,beatConfidence:.9,meter});
 assert.equal(r.length,5);assert.equal(r[0]?.state,"recurring-groove");assert.equal(r[2]?.state,"fill-candidate");assert.equal(r[4]?.state,"sparse-attacks");
 assert.equal(r[2]?.classCounts.unknown,8);assert.equal(r[2]?.timingFeel,"unverified");
});
test("measured classified offbeats can support swing without moving an event",()=>{
 const events=[0,1,2,3].map(i=>ev(i*500+333,"hat"));
 const r=measureGrooveBarContexts({events,beatGridMs:grid,beatConfidence:.9,meter});
 assert.equal(r[0]?.timingFeel,"swing-eighth-candidate");assert.equal(r[0]?.attackCount,4);
 assert.equal(measureGrooveBarContexts({events:events.map(x=>({...x,rhythmicClass:null})),beatGridMs:grid,beatConfidence:.9,meter})[0]?.timingFeel,"unverified");
});

test("unknown bar origin exposes competing hypotheses, never a verified meter",()=>{
 const evidence=measureGrooveOriginHypotheses({events:[],beatGridMs:grid,beatConfidence:.9,beatsPerBar:4});
 assert.deepEqual(evidence.map(x=>x.firstDownbeatIndex),[0,1,2,3]);assert(evidence.every(x=>x.meterStatus==="unverified"));
});
