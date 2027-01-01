import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {rhythmCorroborationWindows,measureRhythmCorroboration,type RhythmCorroborationBinding} from "./semantic-rhythm-corroboration";
import {BEAT_THIS_SMALL0,SEMANTIC_WRAPPER_SHA,type SemanticTimingCandidateReceipt} from "./semantic-timing-sidecar";
const ts=(x:number, strength=.9, confidence=.9)=>({timestampMs:x,strength,confidence});
const hits=(times:number[])=>times.map(t=>ts(t));
const beats=Array.from({length:26},(_,i)=>i*500);
const assess=(raw:number[],drum=raw,model=beats)=>rhythmCorroborationWindows({durationMs:12500,sourceAttacks:hits(raw),drumAttacks:hits(drum),rawModelTimesMs:model.filter(t=>t<12500)})!;
test("source/Drums direct-leading, midpoint-leading and tied are descriptive; partial window bounded",()=>{
 const direct=assess([500,1000,1500,2000,2500,3000]);
 assert.equal(direct[0]!.status,"direct-leading");assert.equal(direct[0]!.direct,6);
 const shifted=assess([750,1250,1750,2250,2750,3250]);
 assert.equal(shifted[0]!.status,"rival-leading");assert.equal(shifted[0]!.midpoint,6);
 const tie=assess([500,750,1000,1250,1500,1750]);
 assert.equal(tie[0]!.status,"tied");assert.equal(tie[1]!.status,"insufficient");
 assert.equal(tie[1]!.startMs,12000);assert.equal(tie[1]!.endMs,12500);
});
test("sparse or unmatched attacks cannot establish local model support; invalid grids rejected",()=>{
 assert.equal(assess([500,1000,1500,2000,2500])[0]!.status,"insufficient");
 assert.equal(assess([500,1000,1500,2000,2500,3000],[525,1025,1525,2025,2525,3025])[0]!.pairedAttacks,0);
 assert.equal(assess([500,1000,1500,2000,2500,3000],undefined,[])[0]!.status,"insufficient");
 assert.equal(rhythmCorroborationWindows({durationMs:12500,sourceAttacks:[],drumAttacks:[],rawModelTimesMs:[1000,500]}),null);
 const near=rhythmCorroborationWindows({durationMs:12500,sourceAttacks:[ts(500),ts(505),ts(1000,.14),ts(1500,.9,.49)],drumAttacks:[ts(504),ts(1000),ts(1500)],rawModelTimesMs:[500,1000,1500]})!;
 assert.equal(near[0]!.pairedAttacks,1);assert.equal(near[0]!.direct,1);
});
test("measured silence is insufficient; source, role, generation, exact PCM and geometry changes fail closed",()=>{
 const mono=new Float32Array(44100);
 const hash=(v:Uint8Array|string)=>createHash("sha256").update(v).digest("hex");
 const ph=hash(new Uint8Array(mono.buffer));const digest="a".repeat(64);
 const model:SemanticTimingCandidateReceipt={version:"source-semantic-timing-candidates-v1",status:"unverified-model-candidates",
   source:{projectId:"p",sourceAssetId:"s",sourceAnalysisId:"a",sourceChecksumSha256:digest,canonicalFrames:88200,canonicalSampleRate:44100,canonicalChannels:2,canonicalPcmSha256:digest,monoSamples:44100,monoPcmSha256:ph,runtimeManifestSha256:digest,decoderVersion:"d",wrapperSha256:SEMANTIC_WRAPPER_SHA,dependencies:{}},
   model:BEAT_THIS_SMALL0,monoRate:22050,hop:441,timestampUncertaintySamples:220,beatLogitsSha256:digest,downbeatLogitsSha256:digest,logitFrames:101,beatPeaks:[{frame:25,source_sample:11025,logit:2}],downbeatPeaks:[],boundedUniqueRawLinks:[]};
 const b:RhythmCorroborationBinding={projectId:"p",sourceAssetId:"s",sourceAnalysisId:"a",sourceChecksumSha256:digest,semanticJobId:"semantic",semanticReceiptSha256:hash(JSON.stringify(model)),separationJobId:"sep",stemAssetId:"D",stemType:"drums",stemChecksumSha256:digest,canonicalFrames:88200,canonicalSampleRate:44100,canonicalChannels:2,drumCanonicalFrames:88200,drumCanonicalSampleRate:44100,drumCanonicalChannels:2,drumMonoPcmSha256:ph};
 assert.equal(measureRhythmCorroboration(b,model,mono,mono)?.windows[0]?.status,"insufficient");
 for(const bad of [{...b,projectId:"other"},{...b,sourceAssetId:"other"},{...b,sourceAnalysisId:"new"},{...b,semanticReceiptSha256:digest},{...b,drumCanonicalFrames:88199},{...b,drumMonoPcmSha256:digest}])assert.equal(measureRhythmCorroboration(bad,model,mono,mono),null);
 const corrupt=mono.slice();corrupt[10]=.25;
 assert.equal(measureRhythmCorroboration(b,model,corrupt,mono),null);
 assert.equal(measureRhythmCorroboration(b,model,mono,corrupt),null);
});

import {detectSpectralAttacks,detectSpectralAttacksCooperative} from "./analysis-engine";
test("cooperative detector equals original full-source analysis across frame and trailing boundaries, and aborts",async()=>{
 const pcm=new Float32Array(22050*12+111);
 for(let i=0;i<pcm.length;i++)if(i%11025<500||i%65536<173)pcm[i]=Math.sin(i*.31)*.5;
 const control=new AbortController();
 assert.deepEqual(await detectSpectralAttacksCooperative(pcm,control.signal),detectSpectralAttacks(pcm));
 const cancel=new AbortController();
 const running=detectSpectralAttacksCooperative(pcm,cancel.signal);cancel.abort();
 await assert.rejects(running,{name:"AbortError"});
});
