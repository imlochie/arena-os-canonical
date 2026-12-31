import test from "node:test";
import assert from "node:assert/strict";
import {makeProtectedVocalTiming,makeAcousticContinuityProtection,bindProtectedVocalTiming,protectedVocalCutAllows,type ProtectedVocalIdentity} from "./protected-vocal-timing";
const identity:ProtectedVocalIdentity={sourceId:"source",stemAssetId:"selected",separationJobId:"job",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sampleRate:44100,sourceFrames:441000};
const local={status:"measured",transcriptStatus:"verified-local",phrases:[{
 startMs:1000,endMs:1900,timingResolution:"word-corroborated",transcriptSpan:{startMs:995,endMs:2000},
 text:"local text never shared",hookCandidateIds:[4]
},{startMs:2200,endMs:3000,timingResolution:"segment-context",transcriptSpan:{startMs:2100,endMs:3000}}
]} as const;
const c=makeProtectedVocalTiming(identity,local)!;
test("content-free local context, conservative merged protected envelopes, canonical binding",()=>{
 assert.ok(c);assert.deepEqual(c.protectedRanges,[{startFrame:38587,endFrame:137592}]);
 assert.deepEqual(bindProtectedVocalTiming(c,identity),c);
 const json=JSON.stringify(c);assert.ok(!/local text|hookCandidateIds|transcriptSpan|word-corroborated/.test(json));
 const reverse=Object.fromEntries(Object.entries(c).reverse());
 assert.equal(JSON.stringify(bindProtectedVocalTiming(reverse,identity)),json);
});
test("protected candidate veto cannot certify a gap; legacy undefined and complete source are preserved",()=>{
 assert.equal(protectedVocalCutAllows(undefined,identity,44100),true);
 assert.equal(protectedVocalCutAllows(c,identity,44100),false);
 assert.equal(protectedVocalCutAllows(c,identity,137592),false);
 assert.equal(protectedVocalCutAllows(c,identity,140000),true);
 assert.equal(protectedVocalCutAllows(c,identity,441000),true);
 assert.equal(protectedVocalCutAllows(c,identity,0),false);
 assert.equal(protectedVocalCutAllows(null,identity,441000),false);
});
test("wrong selected bank, source, geometry, malformed range/content all fail closed",()=>{
 for(const changed of [
 {...identity,sourceId:"other"},{...identity,stemAssetId:"new"},{...identity,separationJobId:"new"},
 {...identity,stemChecksumSha256:"d".repeat(64)},{...identity,sourceChecksumSha256:"e".repeat(64)},{...identity,sourceFrames:441001}
 ])assert.equal(bindProtectedVocalTiming(c,changed),null);
 for(const raw of [{...c,text:"not allowed"},{...c,protectedRanges:[{...c.protectedRanges[0],text:"not allowed"}]},
 {...c,protectedRanges:[{startFrame:0,endFrame:441001}]},
 {...c,protectedRanges:[{startFrame:5,endFrame:8},{startFrame:8,endFrame:9}]},
 {...c,protectedRanges:[{startFrame:9,endFrame:10},{startFrame:5,endFrame:8}]},
 {...c,protectedRanges:[{startFrame:1.5,endFrame:8}]},
 {...c,protectedRanges:[]}, {...c,protectedRanges:Array.from({length:1025},(_,i)=>({startFrame:i*3,endFrame:i*3+1}))},
 ]){assert.equal(bindProtectedVocalTiming(raw,identity),null);assert.equal(protectedVocalCutAllows(raw,identity,441000),false);}
});
test("coarse user subtitle cannot claim word corroboration; unqualified context absent",()=>{
 assert.equal(makeProtectedVocalTiming(identity,{...local,transcriptStatus:"user-supplied-unverified"}),null);
 const subtitles=makeProtectedVocalTiming(identity,{...local,transcriptStatus:"user-supplied-unverified",phrases:[local.phrases[1]]});
 assert.ok(subtitles);assert.equal(subtitles.origin,"user-subtitle-context");
 assert.equal(makeProtectedVocalTiming(identity,{...local,transcriptStatus:"unavailable"}),null);
 assert.equal(makeProtectedVocalTiming(identity,{...local,phrases:[{...local.phrases[0],transcriptSpan:{startMs:5,endMs:50}}]}),null);
 assert.equal(makeProtectedVocalTiming(identity,{...local,phrases:[{...local.phrases[0],timingResolution:"acoustic",transcriptSpan:null}]}),null);
});

test("exact current acoustic phrase continuity can add veto only, never claim word timing",()=>{
 const c=makeAcousticContinuityProtection(identity,[{startMs:1000,endMs:1900,confidence:.68},{startMs:5000,endMs:6000,confidence:.4}])!;
 assert.ok(c);assert.equal(c.origin,"acoustic-continuity-context");
 assert.equal(protectedVocalCutAllows(c,identity,44100),false);
 assert.equal(protectedVocalCutAllows(c,identity,200000),true);
 for(const p of [[],[{startMs:1000,endMs:1900,confidence:.4}],[{startMs:1000,endMs:1900,confidence:NaN}]])
  assert.equal(makeAcousticContinuityProtection(identity,p),null);
});
