import test from "node:test";
import assert from "node:assert/strict";
import {measureDrumPatternEvidence,consensusDrumTextureRegions,measureFourBeatPatternHypotheses} from "./drum-pattern-evidence";
import type {DrumTextureEvent} from "./drum-texture-context";
const spans=Array.from({length:7},(_,i)=>({startMs:i*2000,endMs:(i+1)*2000}));
const evt=(timestampMs:number,high=false):DrumTextureEvent=>({timestampMs,strength:1,bands:high?["high"]:["low"],energyShares:high?[0,0,0,1]:[1,0,0,0],highDecayDb100ms:null,texture:high?"high-attack":"low-impact"});
test("metadata distinguishes same pulse with different band evidence",()=>{
 const hits=[0,1,2,3,4].flatMap(i=>[100,600,1100,1600].map(t=>evt(i*2000+t,i===2)));
 const result=measureDrumPatternEvidence(hits,spans);
 assert.equal(result[0]?.status,"repeated-band-pattern");
 assert.equal(result[2]?.status,"similar-pulse-different-texture");
 assert.equal(result[2]?.strongestContrast?.temporal,1);
 assert.equal(result[2]?.strongestContrast?.texture,0);
 assert.equal(result[6]?.status,"sparse-acoustic-evidence");
});
test("unrelated temporal rhythm cannot be labelled spectral contrast",()=>{
 const hits=[0,1,2,3,4].flatMap(i=>(i===2?[350,850,1350,1850]:[100,600,1100,1600]).map(t=>evt(i*2000+t,i===2)));
 assert.equal(measureDrumPatternEvidence(hits,spans)[2]?.status,"unverified");
});
test("invalid bar boundaries abstain",()=>{
 assert.deepEqual(measureDrumPatternEvidence([],spans.map((s,i)=>i===2?{...s,startMs:s.startMs+20}:s)),[]);
});

test("unknown origins must all agree on an actual interval",()=>{
 const hits=[0,1,2,3,4].flatMap(i=>[100,600,1100,1600].map(t=>evt(i*2000+t,i===2)));
 const rows=measureDrumPatternEvidence(hits,spans);
 const shifted=rows.map(r=>({...r,startMs:r.startMs+500,endMs:r.endMs+500}));
 assert.deepEqual(consensusDrumTextureRegions([{origin:0,rows},{origin:1,rows:shifted}]),[{startMs:4500,endMs:6000}]);
 assert.deepEqual(consensusDrumTextureRegions([{origin:0,rows},{origin:1,rows:shifted},{origin:2,rows:rows.map(r=>({...r,status:"unverified"}))}]),[]);
});
test("beat grid hypotheses retain all four possible origins",()=>{
 const grid=Array.from({length:40},(_,i)=>i*500);
 assert.deepEqual(measureFourBeatPatternHypotheses([],grid).map(x=>x.origin),[0,1,2,3]);
 assert(measureFourBeatPatternHypotheses([],grid).every(x=>x.meterStatus==="unverified"));
 assert.deepEqual(measureFourBeatPatternHypotheses([],[...grid,2]),[]);
});