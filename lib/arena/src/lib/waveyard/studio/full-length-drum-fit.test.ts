import test from "node:test";
import assert from "node:assert/strict";
import {measureStemGroove} from "../types/stem-groove";
import {planMashup} from "./mashup";
import {assessFullLengthDrumPlacement} from "./full-length-drum-fit";

const native=(period:number,duration:number)=>Array.from({length:Math.floor(duration/period)+1},(_,i)=>i*period);
const profile=(role:"instrumental"|"vocals",period:number,durationMs:number)=>({role,bpm:60000/period,bpmConfidence:1,beatConfidence:1,
 beatGridMs:native(period,durationMs),durationMs,musicalKey:"C major",keyConfidence:1,sections:[]});
const leadGrid=native(600,60000),donorGrid=native(500,50000);
const groove=(grid:number[],delay=0)=>({...measureStemGroove("drums",grid.slice(0,-1).map(t=>({timestampMs:t+delay,strength:1,confidence:1})),grid,1),
 provenance:{analysisEngine:"test",analysisEngineVersion:"1",sourceChecksumSha256:"test",persistence:"request" as const}});
const planned=planMashup(profile("vocals",500,50000),profile("instrumental",600,60000),{strategy:"full-length",jointTempo:false});
assert.ok(planned.ok);
const plan={...planned.plan,segments:[{...planned.plan.segments[0]!,mashupStartMs:0,mashupEndMs:60000,vocalsFromMs:0,vocalsToMs:50000,localTempoMap:undefined}],durationMs:60000,backingLoopMs:undefined,vocalsStretchRatio:1.2};
const input={plan,lead:groove(leadGrid),donor:groove(donorGrid),leadGrid,donorGrid,leadDurationMs:60000,donorDurationMs:50000,leadBeatConfidence:1,donorBeatConfidence:1};
test("drum fit uses actual timeline stretch rather than native BPM difference",()=>{
 const r=assessFullLengthDrumPlacement(input);
 assert.equal(r.decision,"replace");
 assert.ok(r.measurements&&r.measurements.comparedOnsets>=90);
 assert.equal(r.measurements?.pulseAgreementRatio,1);
 assert.equal(assessFullLengthDrumPlacement({...input,plan:{...plan,vocalsStretchRatio:1}}).decision,"unavailable");
});
test("verified near-coincident restart reference does not falsely reject the fitted drums",()=>{
 const loop=60030,sourceGrid=native(600,60000);
 const longer={...plan,durationMs:72000,backingLoopMs:loop,segments:[{...plan.segments[0]!,mashupEndMs:72000,vocalsToMs:60000}]};
 const r=assessFullLengthDrumPlacement({...input,plan:longer,leadDurationMs:loop,leadGrid:sourceGrid,
  donorDurationMs:60000,donorGrid:native(500,60000),donor:groove(native(500,60000))});
 assert.notEqual(r.reason,"The actual backing restart has an unverified beat gap; no whole-track drum recommendation is justified.");
});

test("unverified restart and missing source grid abstain",()=>{
 assert.equal(assessFullLengthDrumPlacement({...input,donorGrid:null}).decision,"unavailable");
 assert.equal(assessFullLengthDrumPlacement({...input,plan:{...plan,durationMs:75000,backingLoopMs:60000},leadGrid:leadGrid.filter(t=>t!==59400)}).decision,"unavailable");
});
