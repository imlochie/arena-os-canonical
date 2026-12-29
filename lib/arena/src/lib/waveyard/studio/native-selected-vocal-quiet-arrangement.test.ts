import test from "node:test";import assert from "node:assert/strict";
import {compactVerifiedQuietTail,proposeQuietCompaction,renderQuietArrangement} from "./native-selected-vocal-quiet-arrangement";
const R=44100;
function fixture(){
 const pcm=new Float32Array(R*6*2);
 for(let i=0;i<pcm.length;i++)pcm[i]=i<R*2*2?0.1:0.0005*Math.sin(i*.071);
 // A bounded audible burst in the nominal quiet suffix cannot be compacted.
 for(let i=R*3*2;i<R*3.1*2;i++)pcm[i]=.08;
 return pcm;
}
test("compact only independently quiet regions, preserve audible frames and edge geometry exactly",()=>{
 const pcm=fixture(),capacity=proposeQuietCompaction(pcm,R*2,R*4);
 assert(capacity);const out=compactVerifiedQuietTail(pcm,R*2,R*4,capacity.spans);assert(out);assert.equal(out.length,R*4*2);
 let from=0,to=0;for(const s of capacity.spans){
  assert(s.from>=R*2);const len=s.from-from;
  assert.deepEqual(out.subarray(to*2,(to+len)*2),pcm.subarray(from*2,s.from*2));
  to+=len+s.outputFrames;from=s.to;
 }
 assert.deepEqual(out.subarray(to*2),pcm.subarray(from*2));assert.equal(capacity.spans.reduce((sum,s)=>sum+s.to-s.from-s.outputFrames,0),R*2);
});
test("reject insufficient quiet budget, tampered ranges, and altered source samples",()=>{
 const pcm=fixture(),p=proposeQuietCompaction(pcm,R*2,R*4);assert(p);
 assert.equal(proposeQuietCompaction(pcm,R*2,R*2+1),null);
 const bad=p.spans.map((s,i)=>i?{...s}:{...s,from:s.from-1});
 assert.equal(compactVerifiedQuietTail(pcm,R*2,R*4,bad),null);
 pcm[p.spans[0]!.from*2]=.25;assert.equal(compactVerifiedQuietTail(pcm,R*2,R*4,p.spans),null);
});
