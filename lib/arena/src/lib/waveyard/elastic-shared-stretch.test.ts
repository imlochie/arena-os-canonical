import test from "node:test";
import assert from "node:assert/strict";
import { decodeSharedStretchSchedule,makeSharedStretchSchedule,replaySharedStretch,timeStretch,inspectTimeStretchChoices, type SharedStretchSchedule } from "./elastic";
const sr=44100,N=sr*8,ratio=1.13;
const at=[.4,.87,1.4,1.98,2.45,3.03,3.47,3.99,4.41,4.89,5.5,6.03,6.42,6.99,7.46].map(t=>Math.round(t*sr));
function control(hz:number,n=N){const a=new Float32Array(n*2);for(let i=0;i<n;i++){a[i*2+1]=.19*Math.sin(2*Math.PI*hz*i/sr);for(const j of at)if(i>=j&&i<j+441)a[i*2]=.04*Math.sin(Math.PI*(i-j)/441);}return a;}
function peak(p:Float32Array,j:number,r=ratio){const nominal=Math.round((j+220)*r);let best=-1,m=0;for(let f=Math.max(0,nominal-2500);f<Math.min(p.length/2,nominal+2500);f++){const v=Math.abs(p[f*2]!);if(v>m){m=v;best=f;}}return {frame:best,level:m};}
function measures(p:Float32Array[],r=ratio){let missing=0,errors:number[]=[];for(const j of at){const a=peak(p[0]!,j,r),b=peak(p[1]!,j,r);if(a.level<.02||b.level<.02)missing++;else errors.push(Math.abs(a.frame-b.frame)/44.1);}return {missing,max:Math.max(...errors),mean:errors.reduce((a,b)=>a+b,0)/errors.length};}
test("actual shared renderer restores all source markers and identical relative attacks",()=>{
 const src=[control(97),control(327)],before=src.map(p=>timeStretch(p,ratio,sr));
 const plan=makeSharedStretchSchedule(src,ratio,sr);assert(plan);assert.equal(plan.outputFrames,Math.round(N*ratio));
 const choices=decodeSharedStretchSchedule(plan,N,ratio,sr);assert(choices);
 const sum=Float32Array.from(src[0]!, (x,i)=>x+src[1]![i]!);
 assert.deepEqual(Array.from(choices),inspectTimeStretchChoices(sum,ratio,sr).choices.map(c=>c.inputFrame));
 const out=src.map(p=>replaySharedStretch(p,plan));
 assert.equal(measures(before).missing,3);assert(measures(before).max>38);
 assert.deepEqual(measures(out),{missing:0,max:0,mean:0});
 assert.equal(out[0]!.length,plan.outputFrames*2);
 assert.deepEqual(replaySharedStretch(src[0]!,JSON.parse(JSON.stringify(plan))),out[0]);
 const main=timeStretch(sum,ratio,sr);let max=0;for(let i=0;i<main.length;i++)max=Math.max(max,Math.abs(main[i]!-out[0]![i]!-out[1]![i]!));assert(max<2e-7,`nonlinear grouped sum ${max}`);
});
test("replay refuses mismatched source geometry, cancelled guide and malformed or out-of-bounds offsets",()=>{
 const a=control(97,N/4),b=control(327,N/4),plan=makeSharedStretchSchedule([a,b],ratio,sr);assert(plan);
 assert.equal(makeSharedStretchSchedule([a,new Float32Array(a.length)],ratio,sr),null);
 assert.equal(makeSharedStretchSchedule([a,Float32Array.from(a,x=>-x)],ratio,sr),null);
 assert.equal(makeSharedStretchSchedule([a,b.subarray(2)],ratio,sr),null);
 assert.throws(()=>replaySharedStretch(a.subarray(2),plan));
 const variants:Partial<SharedStretchSchedule>[]=[{sourceFrames:plan.sourceFrames+1},{outputFrames:plan.outputFrames+1},{ratio:1.12},{sampleRate:48000},{offsets:plan.offsets.slice(4)},{offsets:"//8="+plan.offsets.slice(4)},{points:[{inputFrame:0,outputFrame:0},{inputFrame:0,outputFrame:plan.outputFrames}]}];
 for(const patch of variants)assert.equal(decodeSharedStretchSchedule({...plan,...patch},a.length/2,ratio,sr),null);
});
test("mapped clock chooses once and replays exact non-unity output; unity map remains explicit",()=>{
 const n=sr*2,a=control(123,n),b=control(403,n),r=.96,o=Math.round(n*r);
 const points=[{inputFrame:0,outputFrame:0},{inputFrame:n/2,outputFrame:Math.round(o*.51)},{inputFrame:n,outputFrame:o}];
 const plan=makeSharedStretchSchedule([a,b],r,sr,points);assert(plan);assert.deepEqual(plan.points,points);
 const out=replaySharedStretch(a,plan);assert.equal(out.length,o*2);const sum=Float32Array.from(a,(x,i)=>x+b[i]!);
 assert.deepEqual(replaySharedStretch(sum,plan),timeStretch(sum,r,sr,points));
 const unity=makeSharedStretchSchedule([a,b],1,sr,[{inputFrame:0,outputFrame:0},{inputFrame:n,outputFrame:n}]);assert(unity);
 assert.deepEqual(replaySharedStretch(sum,unity),timeStretch(sum,1,sr,unity.points));
});
