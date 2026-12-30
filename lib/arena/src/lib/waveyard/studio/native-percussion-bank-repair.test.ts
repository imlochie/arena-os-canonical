import test from "node:test";
import assert from "node:assert/strict";
import {deriveNativePercussionBank,encodeExactPercussionBankWav} from "./native-percussion-bank-repair";
import {decodeWav16} from "../mixer/synth";
const sr=44100,frames=sr*30;
const hash=(x:number)=>x.toString(16).padStart(64,"0");
const quant=(x:number)=>Math.round(x*32768)/32768;
const empty=()=>new Float32Array(frames*2);
function fixture(){
 const src=empty(),drums=empty(),other=empty(),altDrum=empty(),altOther=empty(),silence=empty();
 // Deterministic aperiodic bursts; three percussion witnesses, plus an independently
 // agreed instrument-only window. No track or composition is reproduced.
 for(const center of [2.005,5.005,8.005]){
  for(let f=Math.round((center-.028)*sr);f<Math.round((center+.028)*sr);f++){
   const t=f/sr-center,amp=.28*Math.exp(-((t/.012)**2)),wave=amp*(.7*Math.cos(2*Math.PI*3313*t)+.3*Math.cos(2*Math.PI*5423*t));
   for(let c=0;c<2;c++){const i=f*2+c,x=wave*(c?.81:1);altDrum[i]=quant(x);other[i]=quant(x*.65);drums[i]=quant(x*.35);src[i]=other[i]!+drums[i]!;}
  }
 }
 for(let f=10*sr;f<11*sr;f++){const x=quant(.11*Math.sin(2*Math.PI*2800*f/sr));for(let c=0;c<2;c++){const i=f*2+c;other[i]=altOther[i]=src[i]=x;}}
 const sourceId="source",sourceChecksumSha256=hash(1),sampleRate=44100 as const;
 const mk=(jobId:string,model:string,d:Float32Array,o:Float32Array,offset:number)=>({jobId,model,fingerprint:hash(offset),roles:(["bass","drums","other","vocals"] as const).map((role,i)=>({role,sourceId,sourceChecksumSha256,sampleRate,stemChecksumSha256:hash(offset+i+1),pcm:role==="drums"?d:role==="other"?o:silence}))});
 return {original:{sourceId,sourceChecksumSha256,sampleRate,pcm:src},base:mk("a","stems_4",drums,other,10),witness:mk("b","deep_4s",altDrum,altOther,20),drums,other};
}
test("transfers only independently corroborated percussion while retaining exact integer source sum",()=>{
 const f=fixture(),out=deriveNativePercussionBank(f.original,f.base,f.witness);assert.equal(out.report.status,"corroborated");assert.equal(out.report.events.length,3);assert.ok(out.report.controls>=3);
 assert.ok(out.drums&&out.other);for(let i=0;i<f.drums.length;i++){if(f.drums[i]!+f.other[i]!==out.drums[i]!+out.other[i]!)assert.fail("sum changed");if(i>=10*sr*2&&i<11*sr*2&&f.other[i]!==out.other[i])assert.fail("instrument control changed");}
 assert.deepEqual(out.report.baseRoles,Object.fromEntries(f.base.roles.map(r=>[r.role,r.stemChecksumSha256])));
});
test("refuses stale source, same model, incomplete bank, and off-grid PCM",()=>{
 const f=fixture();assert.equal(deriveNativePercussionBank(f.original,f.base,{...f.witness,model:f.base.model}).report.status,"unverified");
 assert.equal(deriveNativePercussionBank(f.original,f.base,{...f.witness,roles:f.witness.roles.slice(1)}).report.status,"unverified");
 assert.equal(deriveNativePercussionBank({...f.original,sourceChecksumSha256:hash(2)},f.base,f.witness).report.status,"unverified");
 f.drums[0]=.123456;assert.equal(deriveNativePercussionBank(f.original,f.base,f.witness).report.status,"unverified");
});
test("requires corroboration rather than simply inventing drum energy",()=>{
 const f=fixture(),none=deriveNativePercussionBank(f.original,f.base,{...f.witness,roles:f.witness.roles.map(x=>({...x,pcm:x.role==="drums"?empty():x.pcm}))});
 assert.equal(none.report.status,"no-corroborated-transfer");assert.equal(none.drums,null);assert.equal(none.other,null);
});
test("exact bank WAV writes both signed extremes and preserves all PCM values",()=>{
 const pcm=Float32Array.from([-1,32767/32768,16384/32768,-16384/32768,1/32768,-1/32768,0,0]);
 assert.deepEqual(decodeWav16(encodeExactPercussionBankWav(pcm))!.samples,pcm);
 assert.throws(()=>encodeExactPercussionBankWav(Float32Array.from([.123456,0])));
});
