import assert from "node:assert/strict";
import test from "node:test";
import { defaultTransitionConfig, normalizeTransitionConfig } from "./session-logic";
import { constantLeadSpan, planLeadGroove } from "./lead-groove";
import { makeLeadClockRoute, readLeadClockWitness, resolveLeadClockGrids, witnessMatchesMeasuredGrids, witnessedLeadRoute } from "./lead-clock-witness";

const host = {trackId:"A",stemAssetIds:["a-drums","a-bass","a-vocals","a-other"],bpm:120,
  beatGridMs:Array.from({length:48},(_,i)=>i*500)};
const guest = {trackId:"B",stemAssetIds:["b-drums","b-bass","b-vocals","b-other"],bpm:108,
  beatGridMs:Array.from({length:54},(_,i)=>Math.round(i*60000/108))};
const bass = makeLeadClockRoute({role:"bass",fromStemAssetId:"a-bass",toStemAssetId:"b-bass",
  startMs:0,donorEntryOffsetMs:0,stretch:.9,durationMs:30000});
const voice = makeLeadClockRoute({role:"vocals",fromStemAssetId:"a-vocals",toStemAssetId:"b-vocals",
  startMs:4000,donorEntryOffsetMs:4444,stretch:.9,durationMs:30000});
const witness = readLeadClockWitness({version:1,host,guest,routes:[{...bass,gapMs:22000},voice]})!;

test("accepted clock survives reanalysis and explicit anchor restoration",()=>{
  assert.ok(witness);
  const initial=planLeadGroove(host.beatGridMs,guest.beatGridMs,2000,.9,witness.routes,.8,1.2,[120,108]).groove!;
  assert.ok(initial);
  const stored=normalizeTransitionConfig(JSON.parse(JSON.stringify({...defaultTransitionConfig(),
    leadClock:{trackId:"B",start:2,...initial.pin,witness}})))!.leadClock!;
  assert.deepEqual(stored.witness,witness);
  const changedGuest={...guest,bpm:110,beatGridMs:guest.beatGridMs.map((x,i)=>x+(i%2?18:0))};
  assert.equal(witnessMatchesMeasuredGrids(witness,host,changedGuest),false);
  const resolved=resolveLeadClockGrids(stored.witness,host,guest,null,changedGuest)!;
  assert.deepEqual(resolved,{host:witness.host,guest:witness.guest});
  // Restore the previously anchoring bass. All surviving positions/rates
  // stay identical through the overlap, and the native bed can play longer.
  const replay=planLeadGroove(resolved.host.beatGridMs,resolved.guest.beatGridMs,2000,
    resolved.guest.bpm/resolved.host.bpm,[voice],.8,1.2,[resolved.host.bpm,resolved.guest.bpm],stored).groove!;
  assert.ok(replay.endMs>=initial.endMs);
  for(let ms=2000;ms<initial.endMs;ms+=173){
    assert.equal(replay.leadAt(ms),initial.leadAt(ms));
    assert.equal(replay.rateAt(ms),initial.rateAt(ms));
  }
  assert.equal(constantLeadSpan(replay,2000,resolved.host.beatGridMs)?.rate,.9);
  assert.equal(witnessedLeadRoute(stored.witness!,bass)?.gapMs,22000);
  assert.equal(witnessedLeadRoute(stored.witness!,{...bass,startMs:500,offsetMs:-500}),undefined);
});

test("invalid witness or replaced bank cannot silently fall back to a new clock",()=>{
  const pin={trackId:"B",start:2,stretch:.9,offsetMs:0};
  for(const malformed of [
    {...witness,version:2},
    {...witness,guest:{...guest,beatGridMs:[...guest.beatGridMs.slice(0,19),guest.beatGridMs[18]!]}},
    {...witness,guest:{...guest,stemAssetIds:["b-vocals","b-vocals"]}},
    {...witness,routes:[{...voice,toStemAssetId:"unrelated"}]},
    {...witness,routes:[{...voice,offsetMs:1000}]},
  ]){
    const saved=normalizeTransitionConfig({...defaultTransitionConfig(),leadClock:{...pin,witness:malformed}})!.leadClock!;
    assert.equal(saved.witness,null);
    assert.equal(resolveLeadClockGrids(saved.witness,host,guest,host,guest),null);
  }
  assert.equal(resolveLeadClockGrids(witness,{...host,stemAssetIds:["new-drums",...host.stemAssetIds.slice(1)]},guest,host,guest),null);
  const legacy=normalizeTransitionConfig({...defaultTransitionConfig(),leadClock:pin})!.leadClock!;
  assert.equal(legacy.witness,undefined);
  assert.deepEqual(resolveLeadClockGrids(legacy.witness,host,guest,host,guest),{host,guest});
});

test("variable accepted B clock retains its original non-affine mapping without pretending Studio supports it",()=>{
  const variable={...guest,beatGridMs:guest.beatGridMs.map((ms,i)=>ms+(i%2?15:0))};
  const original=readLeadClockWitness({version:1,host,guest:variable,routes:[bass,voice]})!;
  const plan=planLeadGroove(host.beatGridMs,variable.beatGridMs,2000,.9,[bass,voice],.8,1.2,[120,108]).groove!;
  assert.ok(plan);
  assert.equal(constantLeadSpan(plan,2000,host.beatGridMs),null);
  const clocks=resolveLeadClockGrids(original,host,guest,host,guest)!;
  const replay=planLeadGroove(clocks.host.beatGridMs,clocks.guest.beatGridMs,2000,.9,[bass,voice],.8,1.2,[120,108],plan.pin).groove!;
  for(let ms=2000;ms<plan.endMs;ms+=257){
    assert.equal(replay.leadAt(ms),plan.leadAt(ms));
    assert.equal(replay.rateAt(ms),plan.rateAt(ms));
  }
  assert.equal(constantLeadSpan(replay,2000,clocks.host.beatGridMs),null);
});

test("witness pins a hidden bank correction separately from visible stems",()=>{
 const accepted=readLeadClockWitness({...witness,host:{...host,mixCorrectionAssetId:"old-residual"},guest:{...guest,mixCorrectionAssetId:null}})!;
 assert.ok(accepted);
 const h={...host,mixCorrectionAssetId:"old-residual"},g={...guest,mixCorrectionAssetId:null};
 assert.ok(resolveLeadClockGrids(accepted,h,g,null,null));
 assert.equal(resolveLeadClockGrids(accepted,{...h,mixCorrectionAssetId:"new-residual"},g,h,g),null);
 assert.equal(resolveLeadClockGrids(accepted,h,{...g,mixCorrectionAssetId:"unexpected"},h,g),null);
 assert.equal(readLeadClockWitness({...accepted,host:{...host,mixCorrectionAssetId:"a-drums"}}),null);
 // Older receipts remain valid on an unchanged bank; the storage selector
 // separately refuses to guess a historical hidden correction.
 assert.ok(resolveLeadClockGrids(witness,h,g,null,null));
});
