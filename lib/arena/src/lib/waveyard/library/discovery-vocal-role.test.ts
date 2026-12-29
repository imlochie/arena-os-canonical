import test from "node:test";
import assert from "node:assert/strict";
import {discoveryVocalRoleFromMetadata,boundDiscoveryVocalRole} from "./discovery-vocal-role";
const sourceChecksumSha256="a".repeat(64),stemChecksumSha256="b".repeat(64),sourceId="source",stemAssetId="selected",sourceFrames=60*44100;
const evidence={version:"native-vocal-role-coverage-v1",sourceId,sourceChecksumSha256,stemChecksumSha256,sourceFrames,windowFrames:882,quarters:Array.from({length:4},()=>({windows:750,originalActive:750,represented:60}))};
const input={metadata:JSON.stringify({sourceChecksumSha256,engine:"mdx",model:"stems_4",vocalRoleCoverage:evidence}),sourceId,sourceChecksumSha256,stemAssetId,stemChecksumSha256,fileSizeBytes:44+4*sourceFrames,durationSeconds:60,sampleRate:44100,channels:2,format:"wav",codec:"pcm_s16le"};
test("persisted role coverage identifies only the exact current canonical output",()=>{
 const row=discoveryVocalRoleFromMetadata(input);assert.deepEqual(row,{stemAssetId,sourceChecksumSha256,stemChecksumSha256,status:"sparse",fraction:.08});
 assert.equal(boundDiscoveryVocalRole(row,"older"),null);assert.equal(boundDiscoveryVocalRole(row,stemAssetId),row);
 for(const wrong of [{stemChecksumSha256:"c".repeat(64)},{sourceChecksumSha256:"d".repeat(64)},{fileSizeBytes:input.fileSizeBytes+4},{sampleRate:48000},{channels:1},{metadata:"{}"},{metadata:"invalid"}])assert.equal(discoveryVocalRoleFromMetadata({...input,...wrong}),null);
 assert.equal(discoveryVocalRoleFromMetadata({...input,metadata:JSON.stringify({engine:"mdx",model:"deep_6s",sourceChecksumSha256,vocalRoleCoverage:evidence})}),null);
});
