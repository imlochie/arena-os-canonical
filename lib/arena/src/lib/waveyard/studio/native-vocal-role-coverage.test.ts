import {test} from "node:test";
import assert from "node:assert/strict";
import {measureNativeVocalRoleCoverage,boundNativeVocalRoleCoverage} from "./native-vocal-role-coverage";
const SR=44100,S=60*SR,sourceHash="a".repeat(64),stemHash="b".repeat(64);
const selected=(pcm:Float32Array)=>({role:"vocals" as const,sourceId:"source",sourceChecksumSha256:sourceHash,stemChecksumSha256:stemHash,sampleRate:44100 as const,pcm});
const planRole={role:"vocals",sourceId:"source",sourceChecksumSha256:sourceHash,stemChecksumSha256:stemHash,preparedSourceFrames:S} as any;
const master=new Float32Array(S*2).fill(.2);
function inWindows(windows:number[]){const pcm=new Float32Array(S*2).fill(.0003);for(const s of windows)pcm.fill(.1,s*SR*2,(s+1)*SR*2);return pcm;}
test("sparse measured stem remains a possible intentional vocal and is not inferred from a pitch detector",()=>{
 const proof=measureNativeVocalRoleCoverage(master,sourceHash,selected(inWindows([0,12,17,32,55])));assert(proof);
 const result=boundNativeVocalRoleCoverage(proof,planRole);assert(result);assert.equal(result.status,"sparse");assert.ok(Math.abs(result.fraction-5/60)<1e-9);assert.equal(result.quarters.length,4);
 assert.equal(boundNativeVocalRoleCoverage(proof,{...planRole,stemChecksumSha256:"c".repeat(64)}),null);
 assert.equal(boundNativeVocalRoleCoverage({...proof,quarters:proof.quarters.map(q=>({...q,represented:q.originalActive+1}))},planRole),null);
});
test("strong, late, and mixed measured stem coverage stay distinct",()=>{
 const role=selected(new Float32Array(S*2).fill(.1));const proof=measureNativeVocalRoleCoverage(master,sourceHash,role)!;assert.equal(boundNativeVocalRoleCoverage(proof,planRole)?.status,"substantial");
 const late=inWindows(Array.from({length:15},(_,i)=>45+i));assert.equal(boundNativeVocalRoleCoverage(measureNativeVocalRoleCoverage(master,sourceHash,selected(late)),planRole)?.status,"mixed");
 const noEvidence=measureNativeVocalRoleCoverage(new Float32Array(S*2),sourceHash,role);assert.equal(boundNativeVocalRoleCoverage(noEvidence,planRole),null);
 assert.equal(measureNativeVocalRoleCoverage(master,"c".repeat(64),role),null);
 assert.equal(measureNativeVocalRoleCoverage(master,sourceHash,selected(new Float32Array(20))),null);
});
test("same-source stereo measurement does not cancel opposite-polarity vocal channels or fabricate activity from a quiet original",()=>{
 const pcm=new Float32Array(S*2);for(let i=0;i<S;i++){pcm[i*2]=.1;pcm[i*2+1]=-.1;}
 const p=measureNativeVocalRoleCoverage(master,sourceHash,selected(pcm));assert.equal(boundNativeVocalRoleCoverage(p,planRole)?.fraction,1);
 pcm[pcm.length-1]=NaN;assert.equal(measureNativeVocalRoleCoverage(master,sourceHash,selected(pcm)),null);
});

test("canonical PCM16 worker evidence exactly matches plan-decoded samples without another full float allocation",async()=>{
 const {measureNativeVocalRoleCoverageWav}=await import("./native-vocal-role-coverage");
 const {encodeWav16,decodeWav16}=await import("../mixer/synth");
 const bytes=encodeWav16(inWindows([0,12,17,32,55]),44100),role=selected(decodeWav16(bytes)!.samples);
 assert.deepEqual(measureNativeVocalRoleCoverageWav(master,sourceHash,role,bytes),measureNativeVocalRoleCoverage(master,sourceHash,role));
 const damaged=bytes.subarray(0,bytes.length-4);assert.equal(measureNativeVocalRoleCoverageWav(master,sourceHash,role,damaged),null);
 const wrong=bytes.slice();new DataView(wrong.buffer).setUint32(24,48000,true);assert.equal(measureNativeVocalRoleCoverageWav(master,sourceHash,role,wrong),null);
});
