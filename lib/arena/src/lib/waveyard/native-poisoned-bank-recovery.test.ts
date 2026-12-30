import test from "node:test";import assert from "node:assert/strict";
import {ordinaryRecoveryBankFor,exactOrdinaryRecoveryBank,ordinaryRecoveryBankKey,recoveryStemBinding,recoveryBindingKey} from "./native-poisoned-bank-recovery";
import {openPcm16WavRangeReader} from "./pcm16-wav-range-reader";
const stems=["vocals","drums","bass","other"].map((stemType,i)=>({id:"lane"+i,stemType,engine:"test",checksumSha256:String(i).repeat(64),separationJobId:"job",pcmGeometry:{frames:44100,sampleRate:44100,channels:2}}));
const item={sourceAssetId:"source",stems,playback:{kind:"stems",assetIds:stems.map(s=>s.id)}};
test("only an exact common source/complete bank can recover",()=>{
 const b=ordinaryRecoveryBankFor(item);assert(b);assert(exactOrdinaryRecoveryBank([b],item.playback.assetIds));
 assert.equal(ordinaryRecoveryBankKey(b),ordinaryRecoveryBankKey({...b,stems:[...b.stems].reverse()}));
 assert.notEqual(ordinaryRecoveryBankKey(b),ordinaryRecoveryBankKey({...b,stems:b.stems.map((s,i)=>i===0?{...s,checksumSha256:"f".repeat(64)}:s)}));assert.equal(exactOrdinaryRecoveryBank([b],["lane0","lane1"]),null);
 for(const bad of [{...item,mixCorrectionAssetId:"hidden"},{...item,sourceAssetId:null},{...item,stems:stems.map((s,i)=>i===0?{...s,separationJobId:"other"}:s)},{...item,stems:stems.map((s,i)=>i===0?{...s,checksumSha256:"bad"}:s)},{...item,stems:stems.map((s,i)=>i===0?{...s,pcmGeometry:{...s.pcmGeometry,frames:44099}}:s)}])assert.equal(ordinaryRecoveryBankFor(bad),null);
 const six=[...stems,...["guitar","piano"].map((stemType,i)=>({...stems[i]!,id:"extra"+i,stemType}))];assert(ordinaryRecoveryBankFor({...item,stems:six,playback:{kind:"stems",assetIds:six.map(s=>s.id)}}));
 assert.equal(recoveryStemBinding({...b.stems[0],frames:44100*901}),null);
});
test("each bounded read must echo immutable asset/source/role/checksum binding",async()=>{
 const b=ordinaryRecoveryBankFor(item)!;const binding=recoveryBindingKey(b.stems[0]!);
 const bytes=new Uint8Array(48),v=new DataView(bytes.buffer);for(const [at,s] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]] as const)bytes.set([...s].map(c=>c.charCodeAt(0)),at);
 v.setUint32(4,40,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,44100,true);v.setUint32(28,176400,true);v.setUint16(32,4,true);v.setUint16(34,16,true);v.setUint32(40,4,true);
 let read=0;const fetcher=async(_u:any,init:any)=>{const [a,z]=init.headers.Range.slice(6).split("-").map(Number);return new Response(bytes.slice(a,z+1),{status:206,headers:{"Content-Range":`bytes ${a}-${z}/48`,"X-Waveyard-Native-Recovery":read++===0?binding:"different"}});};
 const reader=await openPcm16WavRangeReader("/api/assets/lane0",{fetch:fetcher,nativeRecoveryBinding:binding});await assert.rejects(()=>reader.readFrames({startFrame:0,frameCount:1}),/identity changed/);
});
test("first-play local exact clock requires complete local eligibility; remote/incomplete metadata neither upgrades nor changes identity",()=>{
 const base=ordinaryRecoveryBankFor(item)!;assert.equal(base.localRangeAvailable,undefined);
 const local=item.stems.map(s=>({...s,localExactPcmRange:true as const}));
 const eligible=ordinaryRecoveryBankFor({...item,stems:local})!;assert.equal(eligible.localRangeAvailable,true);
 assert.equal(ordinaryRecoveryBankKey(eligible),ordinaryRecoveryBankKey(base));
 assert.equal(ordinaryRecoveryBankFor({...item,stems:local.map((s,i)=>i===0?{...s,localExactPcmRange:undefined}:s)})?.localRangeAvailable,undefined);
 assert.equal(ordinaryRecoveryBankFor({...item,stems:local.map((s,i)=>i===0?{...s,checksumSha256:"invalid"}:s)}),null);
});
