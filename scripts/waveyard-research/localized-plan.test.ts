import test from "node:test";import assert from "node:assert/strict";
import {localize} from "./localized-plan";import {inspectTimeStretchChoices} from "../../lib/arena/src/lib/waveyard/elastic";import {replaySharedUniformStretch,type Role,type SharedPlan} from "./shared-stretch";
const sr=16000,frames=sr*4,ratio=1.06,hop=320,frame=640;
const pcm=new Float32Array(frames*2);for(let i=0;i<frames;i++){pcm[2*i]=.2*Math.sin(2*Math.PI*89*i/sr);pcm[2*i+1]=-.15*Math.cos(2*Math.PI*111*i/sr)}
function plan(role:Role|"consensus",change:number):SharedPlan{
 const outputFrames=Math.round(frames*ratio),choices=Array.from({length:Math.ceil(outputFrames/hop)},(_,i)=>({outputFrame:i*hop,inputFrame:i===0?0:Math.max(0,Math.round(i*hop/ratio)+change)}));
 return {sourceBankId:"fixture",guideRole:role,sampleRate:sr,ratio,inputFrames:frames,outputFrames,choices};
}
const independent=[plan("bass",-120),plan("drums",120),plan("other",-20)],common=plan("consensus",0);
test("only event-supporting hops of implicated lanes change; outside sample geometry exact",()=>{
 const c=localize(independent,common,[{roles:["bass","drums"],sourceFrames:[16000,16160],errorMs:[-12,8]}])!;
 assert(c);assert.equal(c.selectedPairs,1);assert(c.changedHops.get("bass")!.length>0);assert.deepEqual(c.changedHops.get("other"),[]);
 for(const p of independent){const r=p.guideRole as Role,changed=c.changedHops.get(r)!,updated=c.plans.get(r)!;const a=replaySharedUniformStretch({role:r,bankId:"fixture",pcm},p)!,b=replaySharedUniformStretch({role:r,bankId:"fixture",pcm},updated)!;
 assert.equal(a.length,b.length);let count=0;
 for(let i=0;i<p.outputFrames;i++){if(changed.some(h=>i>=h*hop&&i<h*hop+frame)){count++;continue;}assert.equal(a[2*i],b[2*i]);assert.equal(a[2*i+1],b[2*i+1]);}
 assert.equal(count,c.affectedFrames.get(r));assert(p.choices.every((x,i)=>!changed.includes(i)||x.inputFrame!==updated.choices[i]!.inputFrame));}
});
test("preserve independent trace when event timing is already close or at unverified boundary",()=>{
 const c=localize(independent,common,[{roles:["bass","drums"],sourceFrames:[16000,16160],errorMs:[5,7]},{roles:["bass","drums"],sourceFrames:[10,20],errorMs:[-10,10]}])!;
 assert.equal(c.selectedPairs,0);for(const p of independent)assert.deepEqual(c.plans.get(p.guideRole as Role),p);
});
test("reject mismatched bank/clock, foreign role, malformed event, and malformed common trace",()=>{
 assert.equal(localize(independent,{...common,sourceBankId:"other"},[]),null);
 assert.equal(localize(independent,{...common,ratio:1.1},[]),null);
 assert.equal(localize(independent,common,[{roles:["piano","bass"],sourceFrames:[16000,16160],errorMs:[-10,10]}]),null);
 assert.equal(localize(independent,common,[{roles:["drums","bass"],sourceFrames:[0,16000],errorMs:[-10,10]}]),null);
 assert.equal(localize(independent,common,[{roles:["drums","bass"],sourceFrames:[16000,16160],errorMs:[NaN,10]}]),null);
 assert.equal(localize(independent,{...common,choices:common.choices.slice(1)},[]),null);
});
