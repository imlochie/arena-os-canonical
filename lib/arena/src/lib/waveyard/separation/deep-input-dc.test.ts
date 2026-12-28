import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {writeDeepSeparationInput} from "./deep-input-dc";

function pcm16(samples:number[]) {
 const b=Buffer.alloc(44+samples.length*2);
 b.write("RIFF",0);b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);
 b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(176400,28);
 b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(samples.length*2,40);
 samples.forEach((s,i)=>b.writeInt16LE(s,44+2*i));return b;
}
const mean=(x:number[])=>x.reduce((a,b)=>a+b,0)/x.length;
const std=(x:number[])=>{const m=mean(x);return Math.sqrt(mean(x.map(v=>(v-m)**2)));};
const temp=async(fn:(path:string)=>Promise<void>)=>{const d=await mkdtemp(join(tmpdir(),"deep-dc-"));try{await fn(join(d,"input.wav"))}finally{await rm(d,{recursive:true,force:true})}};
const decodeFloat=(b:Buffer)=>Array.from({length:(b.length-56)/4},(_,i)=>b.readFloatLE(56+i*4));
test("zero and sub-LSB offset keep original PCM16 bytes exactly",async()=>temp(async p=>{
 for(const x of [[100,-100,500,-500],[100,-99,500,-500]]) {
  const b=pcm16(x),before=Buffer.from(b);const r=await writeDeepSeparationInput(p,b);
  assert.equal(r.mode,"pcm16-unchanged");assert.deepEqual(await readFile(p),before);assert.deepEqual(b,before);
 }
}));
test("positive and negative bias removed once; no clipping and no channel-relative change",async()=>temp(async p=>{
 const cases=[[32767,25000,-32768,30000,26000,-24000],[32767,-27000,-32768,-28000,-27000,20000]];
 for(const x of cases){
  const b=pcm16(x),orig=Buffer.from(b),r=await writeDeepSeparationInput(p,b),out=await readFile(p);
  assert.equal(r.mode,"float32-dc-centered");assert.equal(r.frames,x.length/2);
  assert.equal(out.readUInt16LE(20),3);assert.equal(out.readUInt32LE(24),44100);assert.equal(out.readUInt16LE(22),2);assert.equal(out.readUInt32LE(44),x.length/2);assert.equal(out.length,56+x.length*4);
  const actual=decodeFloat(out),expected=x.map(v=>(v-mean(x))/32768);
  for(let i=0;i<actual.length;i++)assert.ok(Math.abs(actual[i]!-expected[i]!)<6e-8);
  assert.ok(Math.abs(r.centeredCommonMean)<5e-8);assert.ok(Math.max(...actual.map(Math.abs))>1,"a centered peak must not be clipped");
  assert.deepEqual(b,orig);
 }
}));
test("long multi-chunk input preserves first/last samples and Demucs normalization",async()=>temp(async p=>{
 const ints=Array.from({length:140008},(_,i)=>Math.round(95+13000*Math.sin(i*.027)+3300*Math.cos(i*.007)));
 const inPcm=ints.map(x=>x/32768),r=await writeDeepSeparationInput(p,pcm16(ints)),actual=decodeFloat(await readFile(p));
 assert.equal(r.frames,ints.length/2);assert.equal(actual.length,inPcm.length);
 const mono=(x:number[])=>Array.from({length:x.length/2},(_,i)=>(x[2*i]!+x[2*i+1]!)/2);
 const mi=mean(mono(inPcm)),ma=mean(mono(actual)),si=std(mono(inPcm)),sa=std(mono(actual));
 let max=0;for(let i=0;i<actual.length;i++)max=Math.max(max,Math.abs((actual[i]!-ma)/sa-(inPcm[i]!-mi)/si));assert.ok(max<2e-7,"same normalized AC "+max);
}));
test("flat and malformed inputs take safe old behavior or fail explicitly",async()=>temp(async p=>{
 const b=pcm16([250,250,250,250]);const a=await writeDeepSeparationInput(p,b);assert.equal(a.mode,"pcm16-unchanged");assert.deepEqual(await readFile(p),b);
 const corrupt=Buffer.from(b);corrupt.writeUInt16LE(1,22);
 await assert.rejects(writeDeepSeparationInput(p,corrupt),/canonical stereo/);
 await assert.rejects(writeDeepSeparationInput(p,b.subarray(0,-2)),/canonical stereo/);
}));
test("FFmpeg f32le decode retains over-unity values and exact sample count",async()=>temp(async p=>{
 const ints=[32767,-27000,-32768,-28000,-27000,20000];
 await writeDeepSeparationInput(p,pcm16(ints));const file=await readFile(p);
 const raw=execFileSync(process.env.ARENA_FFMPEG_PATH||"ffmpeg",["-v","error","-i",p,"-ar","44100","-ac","2","-f","f32le","-acodec","pcm_f32le","-"]);
 assert.deepEqual(raw,file.subarray(56));
}));


test("Demucs v4 mean-restoration arithmetic cannot multiply a centered DC term across four or six lanes",async()=>temp(async p=>{
 const source=[9000,2000,-4000,8000,1000,11000],original=source.map(x=>x/32768);
 await writeDeepSeparationInput(p,pcm16(source));const centered=decodeFloat(await readFile(p));
 const mono=(x:number[])=>Array.from({length:x.length/2},(_,i)=>(x[2*i]!+x[2*i+1]!)/2);
 const oldMean=mean(mono(original)),newMean=mean(mono(centered));
 for(const count of [4,6]){
  const simulate=(x:number[],mu:number)=>x.map(v=>((v-mu)/count+mu)*count);
  const oldSum=simulate(original,oldMean),newSum=simulate(centered,newMean);
  assert.ok(Math.abs(mean(oldSum)-count*oldMean)<1e-12);
  assert.ok(Math.abs(mean(newSum))<1e-7);
  for(let i=0;i<source.length;i++)assert.ok(Math.abs((oldSum[i]!-mean(oldSum))-newSum[i]!)<1e-7);
 }
}));
