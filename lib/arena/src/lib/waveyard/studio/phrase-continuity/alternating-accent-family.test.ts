import test from "node:test";
import assert from "node:assert/strict";
import {inspectAlternatingAccentFamily} from "./alternating-accent-family";
import {buildSteadySourceClock,type View} from "./steady-source-clock";
const durationMs=120000,periodMs=300,sourceSha256="a".repeat(64);
const tempo={sourceSha256,durationMs,periodMs,evidenceId:"clock",verifiedBySourceMeasurement:true as const};
const make=(drums:boolean,flip=false,flat=false):View=>{
 const events=Array.from({length:400},(_,i)=>({timeMs:i*periodMs+20,parity:(i+(flip&&i>=200?1:0))%2}));
 return {sourceSha256,assetSha256:drums?"b".repeat(64):sourceSha256,evidenceId:drums?"drum-events":"mix-events",durationMs,
  bands:{low:events.map(e=>({timeMs:e.timeMs,strength:flat ? .5 : e.parity===0 ? .9 : .1})),
    mid:events.map(e=>({timeMs:e.timeMs,strength:.4})),
    high:events.map(e=>({timeMs:e.timeMs,strength:flat ? .5 : e.parity===1 ? .9 : .1}))}};
};
test("independent opposing accent bands support a two-pulse family, not a bar",()=>{
 const mix=make(false),drums=make(true),clock=buildSteadySourceClock(tempo,mix,drums);
 assert.equal(clock.status,"stable-beat-phase");
 const result=inspectAlternatingAccentFamily(clock,mix,drums);
 assert.equal(result.status,"measured");
 assert.equal(result.alternatingPeriodMs,600);
 assert.equal(result.eligibleForBarPlacement,false);
 assert.deepEqual(result.bands.filter(b=>b.heldOutAgrees).map(b=>[b.band,b.trainingParity]),[["low","even"],["high","odd"]]);
});
test("held-out inversion, flat pulse, or same source evidence cannot promote accent family",()=>{
 for(const drums of [make(true,true),make(true,false,true),make(false)]){
  const mix=make(false),clock=buildSteadySourceClock(tempo,mix,drums);
  assert.equal(inspectAlternatingAccentFamily(clock,mix,drums).status,"unverified");
 }
});
