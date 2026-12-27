import test from "node:test";
import assert from "node:assert/strict";
import {measureNativeVocalEndingRisk} from "./native-vocal-ending-risk";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const frames=44100*3,cut=44100;
const plan={durationFrames:frames+cut,roles:[{role:"vocals",native:false,sourceId:"voice",sourceChecksumSha256:"source",stemChecksumSha256:"stem",preparedSourceFrames:frames,passes:[{sourceOffsetFrame:0,sourceDurationFrames:frames,timelineStartFrame:0,durationFrames:frames},{sourceOffsetFrame:0,sourceDurationFrames:cut,timelineStartFrame:frames,durationFrames:cut}]}]} as unknown as NativeRoleClockPlan;
function bank(before:number,after:number):NativeRolePcm{
 const pcm=new Float32Array(frames*2);
 for(let i=cut-4410;i<cut+4410;i++){const x=(i<cut?before:after)*Math.sin(2*Math.PI*220*i/44100);pcm[i*2]=x;pcm[i*2+1]=x;}
 return {sourceId:"voice",sourceChecksumSha256:"source",stemChecksumSha256:"stem",role:"vocals",sampleRate:44100,pcm};
}
test("strong continued material across a partial repeat boundary is reported without editing the plan",()=>{
 const p=JSON.stringify(plan),b=bank(.25,.4),result=measureNativeVocalEndingRisk(plan,b);
 assert.equal(result?.sourceCutMs,1000);assert.ok(result!.before.rmsDb> -20&&result!.after.rmsDb> -15);assert.equal(JSON.stringify(plan),p);
});
test("quiet breath, one-sided entry, weak leakage and wrong bank do not assert an active cut",()=>{
 for(const b of [bank(.25,0),bank(0,.25),bank(.015,.015),{...bank(.25,.4),stemChecksumSha256:"wrong"}])assert.equal(measureNativeVocalEndingRisk(plan,b),null);
});
