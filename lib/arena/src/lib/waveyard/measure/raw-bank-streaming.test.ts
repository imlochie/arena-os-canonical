import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,writeFile,readFile,mkdir,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {resolveToolPath} from "../ffmpeg";
import {decodeSourceToStereoPcm} from "./pcm";
import {encodeWav16,decodeWav16} from "../mixer/synth";
import {LocalStorageProvider} from "../storage";
import {measureNativeRawBankReconstruction,validNativeRawBankReconstruction} from "../studio/native-rhythm-bank-comparison";
import type {NativeRolePcm} from "../studio/native-lead-role-render";
import {measureStoredNativeRawBank,measureNativeRawBankChunks,rawBankRequiredDiskBytes} from "./raw-bank-streaming";
const hash=(v:Uint8Array)=>createHash("sha256").update(v).digest("hex");
const ids={sourceId:"s",sourceChecksumSha256:"a".repeat(64),bankFingerprint:"b".repeat(64),model:"deep_4s"};
const roles=["vocals","drums","bass","other"] as const;
const signal=new AbortController().signal;
test("streaming exact old accumulation with odd quarter and unequal chunk geometry, descriptive over-range",async()=>{
 const n=80003,x=new Float32Array(n*2);
 const lanes=roles.map((role,k)=>({role,sourceId:"s",sourceChecksumSha256:ids.sourceChecksumSha256,stemChecksumSha256:String(k+1).repeat(64),sampleRate:44100,pcm:new Float32Array(n*2)})) as NativeRolePcm[];
 for(let i=0;i<x.length;i++){x[i]=((i%131)-65)/128;for(let k=0;k<4;k++)lanes[k]!.pcm[i]=((i%(51+k))-25)/64;}
 const reader=(pcm:Float32Array)=>({frames:n,read:async(start:number,len:number)=>pcm.subarray(start*2,(start+len)*2),close:async()=>{}});
 const old=measureNativeRawBankReconstruction({sourceId:"s",sourceChecksumSha256:ids.sourceChecksumSha256,pcm:x},lanes,ids)!;
 const v=await measureNativeRawBankChunks(reader(x),lanes.map(l=>({role:l.role,stemChecksumSha256:l.stemChecksumSha256,reader:reader(l.pcm)})),ids,signal);
 assert.deepEqual(v.reconstruction,old);assert(v.overRangeSamples>0);assert(v.rawBankPeak>1);
 assert(validNativeRawBankReconstruction(v.reconstruction,"s",ids.sourceChecksumSha256,{fingerprint:ids.bankFingerprint,model:ids.model,roles}));
});
test("rejects malformed extent, duplicate roles, invalid reads and cancellation",async()=>{
 const reader={frames:8,read:async(_s:number,n:number)=>new Float32Array(n*2),close:async()=>{}};
 const bank=roles.map((role,i)=>({role,stemChecksumSha256:String(i+1).repeat(64),reader}));
 await assert.rejects(measureNativeRawBankChunks({...reader,frames:44100*900+1},bank,ids,signal));
 await assert.rejects(measureNativeRawBankChunks(reader,[...bank.slice(0,3),bank[0]!],ids,signal));
 await assert.rejects(measureNativeRawBankChunks(reader,[...bank.slice(0,3),{...bank[3]!,reader:{...reader,read:async()=>new Float32Array(1)}}],ids,signal));
 const c=new AbortController();const cancelled={...reader,read:async(_s:number,n:number)=>{c.abort();return new Float32Array(n*2);}};
 await assert.rejects(measureNativeRawBankChunks(cancelled,bank,ids,c.signal));
});
test("actual files verify storage checksums and canonical unequal geometry",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"raw-bank-fixture-"));
 try{
  const storage=new LocalStorageProvider(dir),n=201;
  const data=new Float32Array(n*2).fill(.125),bytes=encodeWav16(data,44100);
  await writeFile(join(dir,"source.wav"),bytes);
  const source={storageKey:"source.wav",checksumSha256:hash(bytes)};
  const bound=roles.map(role=>({role,storageKey:role+".wav",checksumSha256:hash(bytes)}));
  await Promise.all(bound.map(r=>writeFile(join(dir,r.storageKey),bytes)));
  const run=async(name:string,sourceArg=source,rolesArg=bound)=>{const tempDir=join(dir,name);await mkdir(tempDir);return measureStoredNativeRawBank({storage,source:sourceArg,roles:rolesArg,identity:{...ids,sourceChecksumSha256:sourceArg.checksumSha256},tempDir,signal,maxSourceBytes:100000});};
  const out=await run("pass");assert.equal(out.reconstruction.frames,n);assert.equal(out.rawBankPeak,.5);assert.equal(out.overRangeSamples,0);
  await assert.rejects(run("bad-hash",source,[...bound.slice(0,3),{...bound[3]!,checksumSha256:"0".repeat(64)}]));
  const shorter=encodeWav16(data.subarray(0,100),44100);await writeFile(join(dir,"other.wav"),shorter);
  await assert.rejects(run("bad-geometry",source,[...bound.slice(0,3),{...bound[3]!,checksumSha256:hash(shorter)}]));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("compressed source uses exact production decode coordinates and old raw sum metric",async()=>{
 const ffmpeg=await resolveToolPath("ffmpeg");assert(ffmpeg,"FFmpeg is required for compressed-source regression.");
 const dir=await mkdtemp(join(tmpdir(),"raw-bank-compressed-"));
 try{
  const storage=new LocalStorageProvider(dir),frames=28303,data=new Float32Array(frames*2);
  for(let i=0;i<data.length;i++)data[i]=((i%143)-71)/128;
  const wav=encodeWav16(data,44100),p=join(dir,"source.wav"),flac=join(dir,"source.flac");await writeFile(p,wav);
  execFileSync(ffmpeg.path,["-v","error","-i",p,"-c:a","flac",flac]);
  const source={storageKey:"source.flac",checksumSha256:hash(await readFile(flac))};
  const bound=roles.map(role=>({role,storageKey:role+".wav",checksumSha256:hash(wav)}));
  await Promise.all(bound.map(r=>writeFile(join(dir,r.storageKey),wav)));
  const identity={...ids,sourceChecksumSha256:source.checksumSha256};
  const original=await decodeSourceToStereoPcm(flac,{}, {},{requireSampleRate:44100});
  const old=measureNativeRawBankReconstruction({sourceId:identity.sourceId,sourceChecksumSha256:identity.sourceChecksumSha256,pcm:original.pcm},bound.map(r=>({role:r.role,sampleRate:44100,sourceId:identity.sourceId,sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:r.checksumSha256,pcm:decodeWav16(wav)!.samples})),identity)!;
  const tempDir=join(dir,"audit");await mkdir(tempDir);
  const measured=await measureStoredNativeRawBank({storage,source,roles:bound,identity,tempDir,signal,maxSourceBytes:1024*1024});
  assert.deepEqual(measured.reconstruction,old);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("source playlist cannot read referenced files and disk bounds account for six-role worst case",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"raw-bank-playlist-"));
 try{
  const storage=new LocalStorageProvider(dir),frames=400,data=new Float32Array(frames*2).fill(.2),wav=encodeWav16(data,44100);
  const playlist=Buffer.from("ffconcat version 1.0\nfile '"+join(dir,"otherwise-valid.wav")+"'\n");
  await writeFile(join(dir,"otherwise-valid.wav"),wav);await writeFile(join(dir,"playlist"),playlist);
  const source={storageKey:"playlist",checksumSha256:hash(playlist)},bound=roles.map(role=>({role,storageKey:role+".wav",checksumSha256:hash(wav)}));
  await Promise.all(bound.map(r=>writeFile(join(dir,r.storageKey),wav)));
  const tempDir=join(dir,"audit");await mkdir(tempDir);
  await assert.rejects(measureStoredNativeRawBank({storage,source,roles:bound,identity:{...ids,sourceChecksumSha256:source.checksumSha256},tempDir,signal,maxSourceBytes:1024*1024}));
  assert.equal(rawBankRequiredDiskBytes(524288000,6),524288000+44100*900*8+6*(44100*900*4+1048576)+128*1024*1024);
  assert.throws(()=>rawBankRequiredDiskBytes(0,6));
 }finally{await rm(dir,{recursive:true,force:true});}
});
