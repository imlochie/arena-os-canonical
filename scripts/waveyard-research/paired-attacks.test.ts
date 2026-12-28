import assert from "node:assert/strict";import test from "node:test";
import {envelope,attacks,pairAttacks,relativeEvidence,reidentify} from "./paired-attacks";
const sr=16000,frames=sr*4;
// Short nonmusical asymmetric test pulses, deliberate relative offsets.
function pcm(delayMs:number,omit=false){
 const out=new Float32Array(frames*2);
 for(const [i,t] of [0.5,1.2,1.9,2.6,3.3].entries()){
  if(omit&&i===2)continue;
  const start=Math.round((t+delayMs/1000)*sr);
  for(let n=0;n<sr*.07;n++){const s=n/sr,env=.45*Math.min(1,s/.003)*Math.exp(-s*45)*(1+.2*Math.sin(s*110));const v=env*Math.sin(2*Math.PI*730*s);out[2*(start+n)]=v;out[2*(start+n)+1]=-v;}
 }
 return out;
}
test("identity and known cross-role movement are measured, including antiphase stereo",()=>{
 const a=envelope(pcm(0),sr),b=envelope(pcm(10),sr),p=pairAttacks(attacks(a),attacks(b));
 assert.equal(p.length,5);
 const clean=relativeEvidence(a,b,a,b,p,1);assert.equal(clean.bothMatched,5);assert(clean.relativeErrorsMs.every(x=>x===0));
 const moved=relativeEvidence(a,b,envelope(pcm(-5),sr),envelope(pcm(25),sr),p,1);assert.equal(moved.bothMatched,5);assert(moved.relativeErrorsMs.every(x=>x!==null&&Math.abs(x-20)<=2.5));
});
test("a removed attack is counted as unmatched, not zero timing error",()=>{
 const a=envelope(pcm(0),sr),b=envelope(pcm(10),sr),p=pairAttacks(attacks(a),attacks(b));const r=relativeEvidence(a,b,a,envelope(pcm(10,true),sr),p,1);
 assert.equal(r.bothMatched,4);assert.equal(r.onlyOneMatched,1);assert.equal(r.relativeErrorsMs[2],null);
});
test("competing source candidates and unrelated peaks abstain",()=>{
 assert.deepEqual(pairAttacks([{bin:100,strength:12}],[{bin:98,strength:12},{bin:102,strength:12}]),[]);
 const a=envelope(pcm(0),sr);assert.equal(reidentify(a,envelope(pcm(80),sr),attacks(a)[0]!,1),null);
});
