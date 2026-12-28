import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { canonicalizeDeepOutputPcm, assertDeepOutputRoles, DEEP_PCM_COPY_CHUNK_BYTES } from "./deep-output-pcm";

function wave(pcm:Buffer, options:{metadata?:boolean;extensible?:boolean;rate?:number;format?:number}={}){
  const fmt=Buffer.alloc(options.extensible?40:16);
  fmt.writeUInt16LE(options.format??(options.extensible?0xfffe:1),0);fmt.writeUInt16LE(2,2);
  const rate=options.rate??44100;fmt.writeUInt32LE(rate,4);fmt.writeUInt32LE(rate*4,8);
  fmt.writeUInt16LE(4,12);fmt.writeUInt16LE(16,14);
  if(options.extensible){fmt.writeUInt16LE(22,16);fmt.writeUInt16LE(16,18);fmt.writeUInt32LE(3,20);Buffer.from("0100000000001000800000aa00389b71","hex").copy(fmt,24);}
  function chunk(tag:string,data:Buffer){const h=Buffer.alloc(8);h.write(tag);h.writeUInt32LE(data.length,4);return Buffer.concat([h,data,Buffer.alloc(data.length%2)]);}
  const body=Buffer.concat([Buffer.from("WAVE"),chunk("fmt ",fmt),...(options.metadata?[chunk("JUNK",Buffer.from([1,2,3]))]:[]),chunk("data",pcm),...(options.metadata?[chunk("LIST",Buffer.from("INFO"))]:[])]);
  const h=Buffer.alloc(8);h.write("RIFF");h.writeUInt32LE(body.length,4);
  return Buffer.concat([h,body]);
}
async function trial(fn:(input:string,output:string)=>Promise<void>){
  const d=await mkdtemp(join(tmpdir(),"deep-pcm-proof-"));try{await fn(join(d,"input.wav"),join(d,"output.wav"));}finally{await rm(d,{recursive:true,force:true});}
}
const all=Buffer.alloc(65536*2);
for(let i=-32768;i<=32767;i++)all.writeInt16LE(i,(i+32768)*2);
test("all 65,536 signed sample values survive, including both full-scale endpoints",()=>trial(async(i,o)=>{
  await writeFile(i,wave(all,{metadata:true,extensible:true}));
  const original=await readFile(i);
  const result=await canonicalizeDeepOutputPcm(i,o,all.length/4);
  assert.equal(result.bytes,44+all.length);assert.deepEqual(await readFile(o),wave(all));assert.deepEqual(await readFile(i),original);
  let altered=0;
  for(let n=0;n<all.length;n+=2){const v=all.readInt16LE(n);if(Math.round(v/32768*32767)!==v)altered++;}
  assert.equal(altered,32768); // prior float decode/re-encode was not lossless
}));
test("exact output across multiple bounded copy chunks, no data change",()=>trial(async(i,o)=>{
  const data=Buffer.concat(Array.from({length:9},()=>all));
  assert(data.length>4*DEEP_PCM_COPY_CHUNK_BYTES);
  await writeFile(i,wave(data,{metadata:true}));
  await canonicalizeDeepOutputPcm(i,o,data.length/4);
  assert.deepEqual(await readFile(o),wave(data));
}));
test("short or long output, bad sample rate and non-PCM fail before introducing a file",()=>trial(async(i,o)=>{
  for(const input of [wave(all.subarray(0,all.length-4)),wave(Buffer.concat([all,Buffer.alloc(4)])),wave(all,{rate:48000}),wave(all,{format:3})]){
    await writeFile(i,input);await assert.rejects(canonicalizeDeepOutputPcm(i,o,all.length/4));await assert.rejects(stat(o),{code:"ENOENT"});
  }
}));
test("truncated chunk, invalid RIFF size and duplicate data are rejected",()=>trial(async(i,o)=>{
  const good=wave(all);
  const truncated=good.subarray(0,good.length-1);
  const bad=Buffer.from(good);bad.writeUInt32LE(all.length+4,40);
  const duplicate=Buffer.concat([good,good.subarray(36)]);duplicate.writeUInt32LE(duplicate.length-8,4);
  for(const input of [truncated,bad,duplicate]){await writeFile(i,input);await assert.rejects(canonicalizeDeepOutputPcm(i,o,all.length/4));await assert.rejects(stat(o),{code:"ENOENT"});}
}));
test("existing destination is preserved and never overwritten",()=>trial(async(i,o)=>{
  await writeFile(i,wave(all));await writeFile(o,"untouched");await assert.rejects(canonicalizeDeepOutputPcm(i,o,all.length/4),{code:"EEXIST"});assert.equal(await readFile(o,"utf8"),"untouched");
}));
test("real FFmpeg produces compatible metadata-bearing WAV and decoded PCM remains bit-exact",()=>trial(async(i,o)=>{
  // Nonmusical exhaustive integer test signal; FFmpeg is the real decoder.
  const encode=spawnSync("ffmpeg",["-v","error","-f","s16le","-ar","44100","-ac","2","-i","pipe:0","-c:a","pcm_s16le","-metadata","comment=geometry test",i],{input:all});assert.equal(encode.status,0,encode.stderr?.toString());
  await canonicalizeDeepOutputPcm(i,o,all.length/4);
  const decoded=spawnSync("ffmpeg",["-v","error","-i",o,"-f","s16le","-c:a","pcm_s16le","pipe:1"],{maxBuffer:1<<20});
  assert.equal(decoded.status,0);assert.deepEqual(decoded.stdout,all);assert.deepEqual(await readFile(o),wave(all));
}));
test("six lane bank requires each distinct role and output path exactly once",()=>{
  const roles=["vocals","drums","bass","guitar","piano","other"];const bank=roles.map(stemType=>({stemType,path:stemType+".wav"}));
  assert.doesNotThrow(()=>assertDeepOutputRoles(bank,roles));
  for(const bad of [bank.slice(0,5),[...bank.slice(0,5),bank[0]!],[...bank.slice(0,5),{stemType:"other",path:bank[0]!.path}],[...bank.slice(0,5),{stemType:"unexpected",path:"x.wav"}]])assert.throws(()=>assertDeepOutputRoles(bad,roles));
});
test("four-source and six-source expected role contracts cannot be interchanged",()=>{
  const four=["vocals","drums","bass","other"],six=[...four,"guitar","piano"];
  const bank=(roles:string[])=>roles.map(stemType=>({stemType,path:stemType+".wav"}));
  assert.doesNotThrow(()=>assertDeepOutputRoles(bank(four),four));
  assert.doesNotThrow(()=>assertDeepOutputRoles(bank(six),six));
  assert.throws(()=>assertDeepOutputRoles(bank(four),six));
  assert.throws(()=>assertDeepOutputRoles(bank(six),four));
});
