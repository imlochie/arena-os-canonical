import test from "node:test";
import assert from "node:assert/strict";
import {chooseAutomaticVocalOutro} from "./native-automatic-vocal-outro";
import {automaticVocalOutroProofMatches} from "./native-automatic-vocal-outro-geometry";
import {donorClipTempoMap} from "./local-tempo-map";
import {renderNativeRoleTrack} from "./native-lead-role-render";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const sr=44100,voiceFrames=32*sr,tail=10*sr,duration=voiceFrames+tail;
const vocalPass=(t:number,n:number)=>({timelineStartFrame:t,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(n/44.1,n/44.1,1)});
const voice:NativeRolePlacement={role:"vocals",native:false,sourceId:"voice",sourceChecksumSha256:"1".repeat(64),stemChecksumSha256:"2".repeat(64),preparedSourceFrames:voiceFrames,preparedOutputFrames:voiceFrames,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[vocalPass(0,voiceFrames),vocalPass(voiceFrames,tail)]};
const backing:NativeRolePlacement[]=(["drums","bass","other"] as const).map((role,i)=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"3".repeat(64),stemChecksumSha256:String(i+4).repeat(64),preparedSourceFrames:duration,preparedOutputFrames:duration,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:duration,sourceOffsetFrame:0,sourceDurationFrames:duration,tempoMap:null}]}));
const plan:NativeRoleClockPlan={leadSourceId:"lead",masterBpm:120,durationFrames:duration,roles:[voice,...backing]};
const make=(endQuiet=true,tailActive=true,cutActive=true):NativeRolePcm[]=>plan.roles.map(r=>{
 const pcm=new Float32Array(r.preparedSourceFrames*2);
 for(let i=0;i<pcm.length/2;i++){const quiet=r.role==="vocals"?endQuiet&&i>=voiceFrames-sr||!cutActive&&Math.abs(i-tail)<sr:!tailActive&&i>=voiceFrames;const x=quiet?0:.25*Math.sin(i/15);pcm[i*2]=pcm[i*2+1]=x;}
 return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:sr,pcm};
});
test("auto chooses a complete quiet vocal and active native outro over a cut-off partial repeat",()=>{
 const roles=make(),r=chooseAutomaticVocalOutro(plan,roles);assert(r);assert(automaticVocalOutroProofMatches(r.plan,r.proof));
 assert.equal(r.plan.durationFrames,plan.durationFrames);assert.deepEqual(r.plan.roles.slice(1),plan.roles.slice(1));assert.deepEqual(r.plan.roles[0]!.passes,[voice.passes[0]]);
 assert.equal(r.proof.activeBackingFrames,tail);
 const a=renderNativeRoleTrack(voice,roles[0]!,duration),b=renderNativeRoleTrack(r.plan.roles[0]!,roles[0]!,duration);
 assert.deepEqual(a.subarray(0,voiceFrames*2),b.subarray(0,voiceFrames*2));
 assert(b.subarray(voiceFrames*2).every(x=>x===0));assert(a.subarray(voiceFrames*2).some(x=>Math.abs(x)>.1));
 assert.equal(plan.nativeVocalPlayOnce,undefined);
});
test("an audible original ending, weak bed, quiet repeated cut, wrong bank or explicit edit abstains",()=>{
 for(const roles of [make(false),make(true,false),make(true,true,false)])assert.equal(chooseAutomaticVocalOutro(plan,roles),null);
 const roles=make();assert.equal(chooseAutomaticVocalOutro(plan,[{...roles[0]!,stemChecksumSha256:"wrong"},...roles.slice(1)]),null);
 assert.equal(chooseAutomaticVocalOutro({...plan,nativeManualVocalCue:{entryMs:0,entryFrame:0}},roles),null);
 const r=chooseAutomaticVocalOutro(plan,roles)!;for(const bad of [{...r.proof,activeBackingFrames:0},{...r.proof,sourceCutFrame:tail+1},{...r.proof,preparedEnd:{rmsDb:-20,peakDb:-10}}])assert.equal(automaticVocalOutroProofMatches(r.plan,bad),false);
});
