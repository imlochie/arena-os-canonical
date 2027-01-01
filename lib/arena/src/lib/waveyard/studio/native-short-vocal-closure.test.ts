import test from "node:test";
import assert from "node:assert/strict";
import {chooseAutomaticVocalOutro,chooseShortNativeVocalOutro,verifyShortVocalOutroBacking,verifyShortVocalOutroAudio} from "./native-automatic-vocal-outro";
import {shortVocalOutroProofMatches} from "./native-automatic-vocal-outro-geometry";
import {renderNativeRoleStaticMaster,renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const R=44100,n=80*R,total=90*R,h=(x:string)=>x.repeat(64),voiceId="incoming",bedId="native";
const vocal:NativeRolePlacement={role:"vocals",native:false,sourceId:voiceId,sourceChecksumSha256:h("a"),stemChecksumSha256:h("b"),preparedSourceFrames:n,preparedOutputFrames:n,entryFrame:0,durationRatio:1,pitchSemitones:0,passes:[{timelineStartFrame:0,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(n/44.1,n/44.1,1)},{timelineStartFrame:n,durationFrames:10*R,sourceOffsetFrame:0,sourceDurationFrames:10*R,tempoMap:donorClipTempoMap(10000,10000,1)}]};
const role=(r:"drums"|"bass"|"other",hash:string):NativeRolePlacement=>({role:r,native:true,sourceId:bedId,sourceChecksumSha256:h("c"),stemChecksumSha256:h(hash),preparedSourceFrames:total,preparedOutputFrames:total,entryFrame:0,durationRatio:1,pitchSemitones:0,passes:[{timelineStartFrame:0,durationFrames:total,sourceOffsetFrame:0,sourceDurationFrames:total,tempoMap:null}]});
const plan:NativeRoleClockPlan={leadSourceId:bedId,masterBpm:100,durationFrames:total,roles:[vocal,role("drums","d"),role("bass","e"),role("other","f")]};
function wave(frames:number,windows:[number,number,number][],frequency=180){const pcm=new Float32Array(frames*2);for(const [lo,hi,gain] of windows)for(let i=lo*R;i<hi*R;i++){const x=gain*(.7*Math.sin(2*Math.PI*frequency*i/R)+.2*Math.sin(4*Math.PI*frequency*i/R)+.1*Math.sin(6*Math.PI*frequency*i/R));pcm[i*2]=pcm[i*2+1]=x;}return pcm;}
const bind=(r:NativeRolePlacement,pcm:Float32Array):NativeRolePcm=>({role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:R,pcm});
const voice=bind(vocal,wave(n,[[7,13,.4],[64,78,.2]])),drums=bind(plan.roles[1]!,wave(total,[[0,2,.3],[80,82,.3]],180)),bass=bind(plan.roles[2]!,wave(total,[[80,81,.2]],90)),other=bind(plan.roles[3]!,wave(total,[[80,88,.8]],180));const selected=[voice,drums,bass,other];
test("short voiced partial reprise is removed only with complete vocal and independently mature native tonal closure",()=>{
 assert.equal(chooseAutomaticVocalOutro(plan,selected),null);const result=chooseShortNativeVocalOutro(plan,selected);assert(result);const p=result.proof,r=result.plan.roles[0]!;
 assert(shortVocalOutroProofMatches(result.plan,p));assert.equal(p.outroFrames,10*R);assert.equal(p.tonalRole,"other");assert.equal(p.tonalActiveFrames,8*R);assert.equal(p.terminalQuietFrames,2*R);assert.deepEqual(r.passes,[vocal.passes[0]]);assert.deepEqual(result.plan.roles.slice(1),plan.roles.slice(1));assert(verifyShortVocalOutroBacking(result.plan,selected));assert(verifyShortVocalOutroAudio(result.plan,voice,voice.pcm));
 const old=renderNativeRoleStaticMaster(plan,selected),next=renderNativeRoleStaticMaster(result.plan,selected);assert.equal(old.masterGain,next.masterGain);assert.equal(next.pcm.length,old.pcm.length);let early=0;for(let i=0;i<n*2;i++)early=Math.max(early,Math.abs(old.pcm[i]!-next.pcm[i]!));assert.equal(early,0);
 const rendered=renderNativeRoleTrack(r,voice,total);for(let i=n*2;i<rendered.length;i++)assert.equal(rendered[i],0);
 let difference=0;for(let i=n*2;i<next.pcm.length;i++){const expected=Math.fround(Math.fround(Math.fround(drums.pcm[i]!+bass.pcm[i]!)+other.pcm[i]!)*next.masterGain);difference=Math.max(difference,Math.abs(next.pcm[i]!-expected));}assert.equal(difference,0);
});
test("no voiced cut, stale role, terminal active backing, unsupported tonal tail, or explicit cue cannot remove a repeat",()=>{
 const badVoice={...voice,pcm:wave(n,[[0,6,.4]])};assert.equal(chooseShortNativeVocalOutro(plan,[badVoice,drums,bass,other]),null);
 const stale={...other,stemChecksumSha256:h("8")};assert.equal(chooseShortNativeVocalOutro(plan,[voice,drums,bass,stale]),null);
 const noClosure={...other,pcm:wave(total,[[80,90,.8]])};assert.equal(chooseShortNativeVocalOutro(plan,[voice,drums,bass,noClosure]),null);
 const noSupport={...other,pcm:wave(total,[[80,81,.8]])};assert.equal(chooseShortNativeVocalOutro(plan,[voice,drums,bass,noSupport]),null);
 assert.equal(chooseShortNativeVocalOutro({...plan,nativeManualVocalCue:{entryMs:0,entryFrame:0}},selected),null);
 const result=chooseShortNativeVocalOutro(plan,selected)!;assert(result);assert(!verifyShortVocalOutroBacking(result.plan,[voice,drums,bass,noClosure]));assert(!verifyShortVocalOutroAudio(result.plan,{...voice,pcm:badVoice.pcm},badVoice.pcm));assert(!shortVocalOutroProofMatches(result.plan,{...result.proof,tonalActiveFrames:1}));
});
