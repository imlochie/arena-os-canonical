import test from"node:test";import assert from"node:assert/strict";import{createHash}from"node:crypto";
import{makeInitialProtectedVocalTimingReceipt,bindInitialProtectedVocalTimingReceipt,protectedVocalPlanGeometry}from"./protected-vocal-timing-plan";
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const id={sourceId:"V",stemAssetId:"v1",separationJobId:"job",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sampleRate:44100 as const,sourceFrames:100000};
const pass=(at:number,n:number,voice:boolean)=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:voice?{points:[{sourceMs:0,outputMs:0},{sourceMs:n/44.1,outputMs:n/44.1}]}:null});
const voice={role:"vocals",sourceId:"V",sourceChecksumSha256:id.sourceChecksumSha256,stemChecksumSha256:id.stemChecksumSha256,native:false,preparedSourceFrames:100000,preparedOutputFrames:100000,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,100000,true),pass(100000,50000,true)]};
const bed=["drums","bass","other"].map((role,i)=>({role,sourceId:"A",native:true,sourceChecksumSha256:"c".repeat(64),stemChecksumSha256:String(i+1).repeat(64),preparedSourceFrames:150000,preparedOutputFrames:150000,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,150000,false)]}));
const plan={leadSourceId:"A",durationFrames:150000,roles:[voice,...bed]};
const clear={version:"protected-vocal-timing-v1",...id,origin:"local-asr-context",protectedRanges:[{startFrame:44000,endFrame:49000}]};
const guarded={...clear,protectedRanges:[{startFrame:49000,endFrame:51000}]};
const make=(p=plan,c=clear)=>makeInitialProtectedVocalTimingReceipt(p,id,c,sha(c),sha(p));
test("exact plan-bound initial receipt has no protected ranges or lyrics; a partial protected cut vetoes",()=>{
 const receipt=make()!;assert.ok(receipt);assert.deepEqual(receipt.partialSourceCutFrames,[50000]);assert.equal(receipt.completePasses,1);
 assert.equal(make(plan,guarded),null);
 assert.ok(!JSON.stringify(receipt).includes("protectedRanges"));
 assert.deepEqual(bindInitialProtectedVocalTimingReceipt(receipt,plan,id,sha(plan)),receipt);
 assert.notEqual(sha(receipt),sha({...receipt,contextSha256:sha(guarded)}));
});
test("a complete singer once remains complete even if protected context covers every source frame",()=>{
 const once={...plan,roles:[{...voice,passes:[voice.passes[0]!] },...bed]};
 const c={...guarded,protectedRanges:[{startFrame:0,endFrame:100000}]};const receipt=make(once,c)!;
 assert.ok(receipt);assert.deepEqual(receipt.partialSourceCutFrames,[]);assert.equal(receipt.completePasses,1);
});
test("all unsupported trims/rotation/nonaffine/changed native backing refuse, not approximate source coordinates",()=>{
 for(const p of [
 {...plan,roles:[{...voice,passes:[pass(0,50000,true)]},...bed]},
 {...plan,roles:[{...voice,passes:[pass(0,100000,true),{...pass(100000,40000,true),sourceOffsetFrame:10}]},...bed]},
 {...plan,roles:[{...voice,warpPoints:[]},...bed]},
 {...plan,roles:[{...voice,quietPhraseRotation:{}},...bed]},
 {...plan,roles:[{...voice,pitchSemitones:1},...bed]},
 {...plan,roles:[{...voice,passes:[voice.passes[0]!,{...pass(100000,50000,true),tempoMap:{points:[{sourceMs:0,outputMs:0},{sourceMs:100,outputMs:80},{sourceMs:50000/44.1,outputMs:50000/44.1}]}}]},...bed]},
 {...plan,roles:[voice,{...bed[0]!,passes:[pass(0,100000,false),pass(100000,50000,false)]},...bed.slice(1)]}
 ])assert.equal(protectedVocalPlanGeometry(p,id),null);
});
test("stale saved receipt geometry, selected identity, unexpected data field or plain digest rejects",()=>{
 const r=make()!;
 for(const receipt of [{...r,partialSourceCutFrames:[49999]},{...r,plainPlanSha256:"0".repeat(64)},{...r,contextSha256:"not a digest"},{...r,protectedRanges:clear.protectedRanges},{...r,identity:{...r.identity,stemAssetId:"wrong"}}])
 assert.equal(bindInitialProtectedVocalTimingReceipt(receipt,plan,id,sha(plan)),null);
});

import {validSavedInitialProtectedVocalTiming} from "./protected-vocal-timing-snapshot";
test("saved protected fingerprint checks the original plain plan; no-context legacy and later unrelated edits unaffected",()=>{
 const raw=make()!,unproved={nativeRolePlan:plan,protectedVocalTimingReceipt:raw,protectedVocalTimingReceiptSha256:sha(raw)};
 assert.equal(validSavedInitialProtectedVocalTiming(unproved),false,"a local range alone cannot qualify an ordinary partial cut");
 const once={...plan,roles:[{...voice,passes:[voice.passes[0]!]},...bed]},receipt=make(once)!,snapshot={nativeRolePlan:once,protectedVocalTimingReceipt:receipt,protectedVocalTimingReceiptSha256:sha(receipt)};
 assert.equal(validSavedInitialProtectedVocalTiming(snapshot),true);
 assert.equal(validSavedInitialProtectedVocalTiming({...snapshot,unrelatedCurrentEdit:{gain:.4}}),true);
 assert.equal(validSavedInitialProtectedVocalTiming({nativeRolePlan:once}),true);
 for(const bad of [{...snapshot,protectedVocalTimingReceiptSha256:undefined},{...snapshot,protectedVocalTimingReceipt:undefined},
  {...snapshot,nativeRolePlan:{...plan,durationFrames:plan.durationFrames+1}},
  {...snapshot,protectedVocalTimingReceipt:{...receipt,contextSha256:"0".repeat(64)}}])
 assert.equal(validSavedInitialProtectedVocalTiming(bad),false);
});
