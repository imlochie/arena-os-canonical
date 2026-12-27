import test from "node:test";import assert from "node:assert/strict";
import {compareVocalDrumContext,compareVocalDrumAttackContext,compareMappedVocalDrumContext,compareMappedBandPatternContacts} from "./vocal-drum-context";
import type {RapidTextureRun} from "./drum-texture-context";
const run=(startMs:number,endMs:number):RapidTextureRun=>({startMs,endMs,eventCount:5,medianGapMs:60,bands:["mid","high"],densityContrast:3,kind:"rapid-percussion-run-candidate"});
const donorGrid=Array.from({length:31},(_,i)=>i*500),leadGrid=Array.from({length:41},(_,i)=>i*600),phrases=[{startMs:1000,endMs:2000},{startMs:3500,endMs:4500},{startMs:6500,endMs:7500}];
test("source-relative rapid context is mapped without moving a vocal phrase",()=>{
 const r=compareVocalDrumContext({phrases,donorGrid,leadGrid,shift:2,donorRuns:[run(1100,1700)],leadRuns:[run(2520,3240),run(5400,6120)]});
 assert(r);assert.equal(r.nativeDensityPreservedCount,1);assert.equal(r.newRapidContextCount,1);assert.equal(r.mostChanged[0]?.sourceStartMs,3500);assert.equal(r.mostChanged[0]?.targetStartMs,5400);
});
test("incomplete mapping or invalid source clock cannot produce contrast",()=>{
 assert.equal(compareVocalDrumContext({phrases,donorGrid,leadGrid:[0,500,200],shift:2,donorRuns:[],leadRuns:[]}),null);
 assert.equal(compareVocalDrumContext({phrases,donorGrid,leadGrid,shift:35,donorRuns:[],leadRuns:[]}),null);
});

test("attack contacts distinguish native context from newly exposed target evidence",()=>{
 const hits=Array.from({length:30},(_,i)=>1000+i*150);
 const r=compareVocalDrumAttackContext({sourceAttackMs:hits,donorGrid,leadGrid,shift:2,donorRuns:[run(1000,1450)],leadRuns:[run(2400,2940),run(4200,4650)]});
 assert(r);assert(r.preservedCount>=3&&r.newlyExposedCount>=2);assert.equal(r.measured,30);
});

test("actual piecewise candidate clock accounts for entry and local tempo",()=>{
 const r=compareMappedVocalDrumContext({phrases,sourceAttackMs:[],points:[{sourceMs:0,outputMs:0},{sourceMs:3000,outputMs:3000},{sourceMs:8000,outputMs:9000}],entryMs:500,donorRuns:[],leadRuns:[run(4100,5300)]});
 assert(r);assert.equal(r.scope,"candidate-clock");assert(Math.abs((r.phrases?.mostChanged[0]?.targetStartMs??0)-4100)<1e-6);assert(Math.abs((r.phrases?.mostChanged[0]?.targetEndMs??0)-5300)<1e-6);
});
test("invalid candidate clock cannot manufacture evidence",()=>{
 assert.equal(compareMappedVocalDrumContext({phrases,sourceAttackMs:[],points:[{sourceMs:0,outputMs:0},{sourceMs:8000,outputMs:-1}],entryMs:500,donorRuns:[],leadRuns:[]}),null);
});
test("band-pattern contacts remain separate from rapid-run labels",()=>{
 const sourceAttackMs=Array.from({length:30},(_,i)=>1000+i*150);
 const r=compareMappedBandPatternContacts({sourceAttackMs,points:[{sourceMs:0,outputMs:0},{sourceMs:8000,outputMs:8000}],entryMs:1000,nativeRegions:[],targetRegions:[{startMs:2000,endMs:2500}]});
 assert(r);assert.equal(r.measured,30);assert.equal(r.nativeTextureContacts,0);assert.equal(r.targetTextureContacts,r.newlyExposedContacts);assert(r.newlyExposedContacts>0);
});