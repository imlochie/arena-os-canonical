import assert from "node:assert/strict";
import test from "node:test";
import {inspectTimeStretchChoices,timeStretch} from "../lib/arena/src/lib/waveyard/elastic.ts";
import {compareStretchChoices,measuredLane} from "./waveyard-stretch-coherence.ts";

test("trace observes actual stretch without changing its PCM",()=>{
 const pcm=new Float32Array(44100*2);
 // Nonmusical sparse numerical impulses for checking the exact transform.
 for(const f of [123,2000,9000,21000,31000]){pcm[f*2]=.7;pcm[f*2+1]=-.3;}
 const traced=inspectTimeStretchChoices(pcm,.82,44100);
 assert.deepEqual(traced.pcm,timeStretch(pcm,.82,44100));
 assert.equal(traced.choices[0]?.outputFrame,0);
 assert.equal(traced.choices[0]?.inputFrame,0);
 assert.ok(traced.choices.length>10);
 assert.deepEqual(measuredLane("drums",pcm,.82).choices,traced.choices);
 assert.deepEqual(inspectTimeStretchChoices(pcm,1,44100).choices,[]);
});
test("clock diagnostic isolates simultaneous activity and timestamps",()=>{
 const a={role:"drums",choices:[0,882,1764,2646].map(outputFrame=>({outputFrame,inputFrame:outputFrame})),active:[true,true,false,true]};
 const b={role:"bass",choices:a.choices.map((x,i)=>({...x,inputFrame:x.inputFrame+[0,1323,1764,441][i]!})),active:[true,true,true,true]};
 const r=compareStretchChoices(a,b);
 assert.equal(r.jointlyActiveWindows,3);assert.equal(r.maxMs,30);assert.equal(r.over20MsShare,1/3);
 assert.equal(r.worst[0]?.outputFrame,882);
 assert.equal(compareStretchChoices(a,{...b,active:[false,false,false,false]}).maxMs,null);
 assert.throws(()=>compareStretchChoices(a,{...b,choices:b.choices.slice(1)}),/matching output clocks/);
 assert.throws(()=>compareStretchChoices(a,{...b,choices:b.choices.map(x=>({...x,outputFrame:x.outputFrame+1}))}),/Inconsistent/);
});
