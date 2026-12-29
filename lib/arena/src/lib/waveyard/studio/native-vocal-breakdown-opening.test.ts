import test from "node:test";
import assert from "node:assert/strict";
import {chooseNativeVocalBreakdownOpening} from "./native-vocal-breakdown-opening";
import {breakdownOpeningCandidateFromProof,verifyNativeVocalBreakdownOpening,breakdownSupportImproves} from "./native-vocal-breakdown-opening-geometry";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const sr=44100,voiceFrames=56*sr,duration=90*sr;
const voice:NativeRolePlacement={role:"vocals",native:false,sourceId:"voice",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:voiceFrames,preparedOutputFrames:voiceFrames,durationRatio:1,pitchSemitones:0,entryFrame:0,vocalPlayOnce:true,passes:[{timelineStartFrame:0,durationFrames:voiceFrames,sourceOffsetFrame:0,sourceDurationFrames:voiceFrames,tempoMap:donorClipTempoMap(voiceFrames/44.1,voiceFrames/44.1,1)}]};
const backing:NativeRolePlacement[]=(["drums","bass","other"] as const).map((role,i)=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(i+4).repeat(64),preparedSourceFrames:duration,preparedOutputFrames:duration,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:duration,sourceOffsetFrame:0,sourceDurationFrames:duration,tempoMap:null}]}));
const evidence={bpm:120,rawBpm:120,coverage:1,periodMs:500,interceptMs:0,residualRmsMs:0,quarterBpms:[120,120,120,120]};
const plan:NativeRoleClockPlan={leadSourceId:"lead",masterBpm:120,durationFrames:duration,roles:[voice,...backing],nativeVocalPlayOnce:true,clockRefinement:{durationRatio:1,lead:evidence,donor:evidence,estimatedDriftMs:0}};
const voiceSections=[4,18,32,46],bedSections=voiceSections.map(t=>t+12);
const make=(weak=false):NativeRolePcm[]=>plan.roles.map(r=>{
 const pcm=new Float32Array(r.preparedSourceFrames*2),inside=(s:number,starts:number[])=>starts.some(t=>s>=t&&s<t+5);
 // Synthetic test signals only, no music. Drum activity remains sustained
 // after the single breakdown so later instrumental changes cannot vote for a new cue.
 for(let i=0;i<pcm.length/2;i++){const t=i/sr,on=r.role==="vocals"?inside(t,voiceSections):r.role==="drums"?(t<8||t>=16):!weak&&inside(t,bedSections);const x=on?.18*Math.sin(i*.1):0;pcm[2*i]=pcm[2*i+1]=x;}
 return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:sr,pcm};
});
test("recommend an intact whole vocal after a measured breakdown only if each quarter benefits",()=>{
 const roles=make(),r=chooseNativeVocalBreakdownOpening(plan,roles);assert(r);
 assert(verifyNativeVocalBreakdownOpening(r.plan));
 assert.deepEqual(breakdownOpeningCandidateFromProof(plan,r.proof),r.plan);
 assert.equal(r.proof.openingFrame,16*sr);assert.equal(r.proof.entryFrame,12*sr);
 assert.deepEqual(r.plan.roles.slice(1),backing);
 assert.equal(r.plan.roles[0]!.passes[0]!.sourceDurationFrames,voiceFrames);assert.equal(r.plan.durationFrames,duration);
 assert.equal(chooseNativeVocalBreakdownOpening({...plan,nativeVocalPlayOnce:undefined},roles),null);
 assert.equal(chooseNativeVocalBreakdownOpening(plan,[{...roles[0]!,stemChecksumSha256:"wrong"},...roles.slice(1)]),null);
 assert.equal(chooseNativeVocalBreakdownOpening(plan,make(true)),null);
 for(const p of [{...r.proof,openingFrame:17*sr},{...r.proof,backingStemChecksums:["wrong"]},{...r.proof,candidate:r.proof.baseline}])
  assert.equal(verifyNativeVocalBreakdownOpening(r.plan,p),false);
});
test("refuse improvements confined to a single part or changing the observation denominator",()=>{
 const a=Array.from({length:4},()=>({active:100,full:20,rhythm:40,sparse:10}));
 const b=a.map(x=>({...x,full:30,rhythm:50,sparse:5}));
 assert(breakdownSupportImproves(a,b));
 assert(!breakdownSupportImproves(a,[b[0]!,b[1]!,b[2]!,a[3]!]));
 assert(!breakdownSupportImproves(a,[b[0]!,b[1]!,b[2]!,{...b[3]!,active:99}]));
});
