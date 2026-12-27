import test from "node:test";
import assert from "node:assert/strict";
import { chooseDeliveryContextCandidate,type DeliveryContextCandidate } from "./delivery-context-selection";
const points=[{sourceMs:0,outputMs:0},{sourceMs:40000,outputMs:40000}];
const base:DeliveryContextCandidate={shift:0,cost:1,motif:.9,entryMs:0,points,medianErrorMs:20,p90ErrorMs:45};
const alt:DeliveryContextCandidate={...base,shift:4,cost:1.1,entryMs:2000};
const attacks=Array.from({length:56},(_,i)=>100+i*700);
const span=(t:number)=>({startMs:t-10,endMs:t+10});
const native=[attacks[1]!,attacks[31]!];
const donorRuns=native.map(span);
const extras=[...attacks.slice(4,12),...attacks.slice(34,42)];
const leadRuns=[...native,...native.map(t=>t+2000),...extras].map(span);
const fixture={candidates:[base,alt],sourceAttackMs:attacks,donorRuns,leadRuns};
test("complete existing phrase clock can win a near tie only on independently improved texture context",()=>{
 const r=chooseDeliveryContextCandidate(fixture);assert(r);
 assert.equal(r.selectedIndex,1);assert.equal(r.entryDeltaMs,2000);
 assert.equal(r.train.baseline.newlyExposedCount,8);assert.equal(r.train.candidate.newlyExposedCount,0);
 assert.equal(r.heldOut.baseline.newlyExposedCount,8);assert.equal(r.heldOut.candidate.newlyExposedCount,0);
});
test("training win with later delivery crowding abstains",()=>{
 const leadRuns=[...fixture.leadRuns,...attacks.slice(34,42).map(t=>span(t+2000))];
 assert.equal(chooseDeliveryContextCandidate({...fixture,leadRuns}),null);
});
test("never trade motif, beat geometry, or full source length for space",()=>{
 for(const candidate of [{...alt,shift:3},{...alt,cost:1.2},{...alt,motif:.85},{...alt,p90ErrorMs:56},
  {...alt,points:[points[0]!,{sourceMs:39900,outputMs:39900}]},{...alt,points:[points[0]!,{sourceMs:20000,outputMs:20120},points[1]!]}])
    assert.equal(chooseDeliveryContextCandidate({...fixture,candidates:[base,candidate]}),null);
});
test("original source contacts cannot be sacrificed",()=>{
 const leadRuns=fixture.leadRuns.filter(s=>!native.some(t=>s.startMs===t+2000-10));
 assert.equal(chooseDeliveryContextCandidate({...fixture,leadRuns}),null);
});
test("missing evidence or newly exposed patterned texture abstains",()=>{
 assert.equal(chooseDeliveryContextCandidate({...fixture,donorRuns:[]}),null);
 const target=attacks.slice(4,12).map(t=>span(t+2000));
 assert.equal(chooseDeliveryContextCandidate({...fixture,donorPatternRegions:[],leadPatternRegions:target}),null);
});
import { planMashup, type MashupSourceProfile } from "./mashup";
import type { PhrasePocket } from "./phrase-pocket";
test("the full-length planner actually consumes the context tie-break without altering the source span",()=>{
 const beat={pitches:[1,0,0,0,0,0,0,0,0,0,0,0],rhythm:[1,0,0,0],level:.5,groove:.5,voice:.5,accent:.25,change:0};
 const pocket=(n:number,texture?:PhrasePocket["drumTexture"]):PhrasePocket=>({beats:Array.from({length:n},()=>({...beat})),cycle:4,recurrence:.10,phrases:[{startMs:0,endMs:40000}],anchor:0,fraction:0,...(texture?{drumTexture:texture}:{})});
 const profile=(n:number,role:MashupSourceProfile["role"],p:PhrasePocket):MashupSourceProfile=>({role,bpm:120,bpmConfidence:.95,beatConfidence:.95,beatGridMs:Array.from({length:n+1},(_,i)=>i*500),durationMs:n*500,musicalKey:null,sections:[],pocket:p,...(role==="instrumental"?{grooveOpening:{atMs:0,bassLiftDb:20,instrumentLiftDb:20}}:{})});
 const runs=(ss:{startMs:number;endMs:number}[]):NonNullable<PhrasePocket["drumTexture"]>["runs"]=>ss.map(s=>({...s,eventCount:5,medianGapMs:50,bands:["mid","high"],densityContrast:2,kind:"rapid-percussion-run-candidate" as const}));
 // Existing numeric timing reports only; no audio is generated for this test.
 const voice=profile(80,"vocals",pocket(80,{runs:runs(donorRuns),vocalAttackMs:attacks}));
 const bed=profile(100,"instrumental",pocket(100,{runs:runs(leadRuns),vocalAttackMs:[]}));
 const result=planMashup(voice,bed,{strategy:"full-length",jointTempo:false});
 assert(result.ok);
 assert.equal(result.plan.phrasePocket?.deliveryContextSelection?.kind,"measured-rapid-texture-tie-break");
 assert.equal(result.plan.phrasePocket?.shift,4);
 assert.equal(result.plan.segments[0]!.vocalsFromMs,0);
 assert.equal(result.plan.segments[0]!.vocalsToMs,40000);
 const ordinary=planMashup({...voice,pocket:pocket(80)},{...bed,pocket:pocket(100)},{strategy:"full-length",jointTempo:false});assert(ordinary.ok);assert.equal(ordinary.plan.phrasePocket?.shift,0);
});
