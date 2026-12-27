import test from "node:test";
import assert from "node:assert/strict";
import {observedOctaveGrids,consensusOctavePocketPlacement} from "./octave-pocket-clock";
import {planMashup,type MashupSourceProfile} from "./mashup";
import type {PhrasePocket} from "./phrase-pocket";
const raw=Array.from({length:161},(_,i)=>i*250),span=40000;
const views=observedOctaveGrids(raw,span);
test("both coarse pulse hypotheses consist only of actual observed source timestamps",()=>{
 assert.equal(views.length,2);assert.deepEqual(views[0]!.grid,raw.filter((_,i)=>i%2===0));
 assert.deepEqual(views[1]!.grid,raw.filter((_,i)=>i%2===1));
 assert.equal(observedOctaveGrids(raw.filter((_,i)=>i!==50),span).length,0);
 const doubled=raw.slice();doubled.splice(50,0,doubled[49]!+10);
 assert.equal(observedOctaveGrids(doubled,span).length,0);
});
test("consensus checks absolute entry and all local timing breakpoints",()=>{
 const p={entryMs:400,points:[{sourceMs:0,outputMs:0},{sourceMs:20000,outputMs:20000},{sourceMs:40000,outputMs:40000}]};
 assert.equal(consensusOctavePocketPlacement(p,{...p,entryMs:420})?.maxDeltaMs,20);
 assert.equal(consensusOctavePocketPlacement(p,{...p,entryMs:650}),null);
 assert.equal(consensusOctavePocketPlacement(p,{...p,points:[p.points[0]!,{sourceMs:20000,outputMs:20125},p.points[2]!]}),null);
 assert.equal(consensusOctavePocketPlacement(p,{...p,points:[p.points[0]!,{sourceMs:39999,outputMs:39999}]}),null);
});
const beat={pitches:[1,0,0,0,0,0,0,0,0,0,0,0],rhythm:[1,0,0,0],level:.5,groove:.5,voice:.5,accent:.25,change:0};
const pocket=(n:number,fraction=0):PhrasePocket=>({beats:Array.from({length:n},()=>({...beat})),cycle:4,recurrence:.1,phrases:[{startMs:0,endMs:40000}],anchor:0,fraction});
const profile=(g:number[],rate:number,role:MashupSourceProfile["role"],p:PhrasePocket):MashupSourceProfile=>({role,bpm:rate,bpmConfidence:.95,beatConfidence:.95,beatGridMs:g,durationMs:g.at(-1)!,musicalKey:null,sections:[],pocket:p,...(role==="instrumental"?{grooveOpening:{atMs:0,bassLiftDb:20,instrumentLiftDb:20}}:{})});
test("the actual full-length planner may use both observed octave views without changing source extent",()=>{
 const donor=pocket(160);donor.observedCoarse=views.map(v=>({...v,pocket:pocket(v.grid.length-1,v.parity===1?-.5:0)}));
 const vocals=profile(raw,240,"vocals",donor),bed=profile(Array.from({length:101},(_,i)=>i*500),120,"instrumental",pocket(100));
 const result=planMashup(vocals,bed,{strategy:"full-length",jointTempo:false});assert(result.ok);
 assert.equal(result.plan.phrasePocket?.octavePocketConsensus?.coarserRole,"vocals");
 assert.equal(result.plan.segments[0]!.vocalsFromMs,0);assert.equal(result.plan.segments[0]!.vocalsToMs,span);
 const changed={...donor,observedCoarse:[views[0]&&donor.observedCoarse[0]!,{...donor.observedCoarse[1]!,grid:donor.observedCoarse[1]!.grid.map(t=>t+1)}]};
 const fallback=planMashup({...vocals,pocket:changed},bed,{strategy:"full-length",jointTempo:false});assert(fallback.ok);
 assert.equal(fallback.plan.phrasePocket?.octavePocketConsensus,undefined);
});
test("the faster backing can supply both observed views without retiming it",()=>{
 const bedGrid=Array.from({length:201},(_,i)=>i*250),bedLength=50000;
 const lead=pocket(200);lead.observedCoarse=observedOctaveGrids(bedGrid,bedLength).map(v=>({...v,pocket:pocket(v.grid.length-1,v.parity===1?-.5:0)}));
 const vocals=profile(Array.from({length:81},(_,i)=>i*500),120,"vocals",pocket(80));
 const bed=profile(bedGrid,240,"instrumental",lead),result=planMashup(vocals,bed,{strategy:"full-length",jointTempo:false});
 assert(result.ok);assert.equal(result.plan.phrasePocket?.octavePocketConsensus?.coarserRole,"instrumental");
 assert.equal(result.plan.bedStretchRatio??1,1);
 assert.equal(result.plan.segments[0]!.vocalsToMs,span);
});
