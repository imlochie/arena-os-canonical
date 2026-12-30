import test from "node:test";import assert from "node:assert/strict";
import {mkdtemp,writeFile,rm} from "node:fs/promises";import {tmpdir} from "node:os";import {join} from "node:path";import {createHash} from "node:crypto";
import {readVerifiedNativeRecoveryRange} from "./recovery-range";
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
test("local range response verifies actual bytes and revalidates changed file identity",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"waveyard-poisoned-test-"));try{
 const file=join(dir,"signal.wav"),bytes=Buffer.alloc(48);bytes.write("RIFF");bytes.writeUInt32LE(40,4);bytes.write("WAVEfmt ",8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(176400,28);bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write("data",36);bytes.writeUInt32LE(4,40);bytes.writeInt16LE(1234,44);
 const binding={id:"stem",sourceAssetId:"source",separationJobId:"job",role:"bass",checksumSha256:sha(bytes),frames:1};await writeFile(file,bytes);
 const header=await readVerifiedNativeRecoveryRange(file,binding,"bytes=0-43");assert.equal(header.status,206);assert.equal(header.headers.get("X-Waveyard-Native-Recovery"),JSON.stringify(binding));assert.deepEqual(Buffer.from(await header.arrayBuffer()),bytes.subarray(0,44));
 const pcm=await readVerifiedNativeRecoveryRange(file,binding,"bytes=44-47");assert.deepEqual(Buffer.from(await pcm.arrayBuffer()),bytes.subarray(44));
 await assert.rejects(()=>readVerifiedNativeRecoveryRange(file,binding,"bytes=0-48"),/extent/);
 bytes.writeInt16LE(5678,44);await writeFile(file,bytes);await assert.rejects(()=>readVerifiedNativeRecoveryRange(file,binding,"bytes=44-47"),/checksum/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
