
import test from "node:test";import assert from "node:assert/strict";
import {fitNativeDrumQuietTail} from "./native-drum-quiet-tail";import {validateNativeDrumQuietTailGeometry} from "./native-drum-quiet-tail-geometry";import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";import {donorClipTempoMap} from "./local-tempo-map";import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const S=44100,n=S*4,tail=Math.round(S*.3),frames=n+tail,hash=(x:string)=>x.repeat(64);
const make=(role:"vocals"|"drums"|"bass"|"other",native:boolean):NativeRolePlacement=>({role,sourceId:native?"lead":"donor",sourceChecksumSha256:hash(native?"a":"b"),stemChecksumSha256:hash(({vocals:"c",drums:"d",bass:"e",other:"f"})[role]),native,preparedSourceFrames:native?frames:n,preparedOutputFrames:native?frames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:native?[{timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap:null}]:[{timelineStartFrame:0,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(4000,4000,1)},{timelineStartFrame:n,durationFrames:tail,sourceOffsetFrame:0,sourceDurationFrames:tail,tempoMap:donorClipTempoMap(300,300,1)}]});
const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:frames,masterBpm:120,roles:[make("vocals",true),make("drums",false),make("bass",true),make("other",true)]};
const pcm=(r:NativeRolePlacement):NativeRolePcm=>({role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:44100,pcm:new Float32Array(r.preparedSourceFrames*2)});
const selected=plan.roles.map(pcm),drum=selected.find(s=>s.role==="drums")!;
for(let i=0;i<drum.pcm.length/2;i++){drum.pcm[2*i]=.2*(i%2?1:-1);drum.pcm[2*i+1]=drum.pcm[2*i]!;}
const nativeDrums=pcm(make("drums",true));nativeDrums.stemChecksumSha256=hash("1");
const leadOriginal={sourceId:"lead",checksum:hash("a"),pcm:new Float32Array(frames*2)};
test("remove only a tiny unnecessary new drum repeat when original and all native tails are quiet",()=>{
 const next=fitNativeDrumQuietTail({plan,selected,nativeDrums,leadOriginal});assert(next.nativeDrumQuietTail);assert(validateNativeDrumQuietTailGeometry(next));assert.equal(next.durationFrames,plan.durationFrames);
 const v=next.roles.find(r=>r.role==="drums")!,old=renderNativeRoleTrack(plan.roles[1]!,drum,frames),after=renderNativeRoleTrack(v,drum,frames);
 assert.deepEqual(after.subarray(0,n*2),old.subarray(0,n*2));assert(after.subarray(n*2).every(x=>x===0));assert(old.subarray(n*2).some(x=>Math.abs(x)>.1));assert.equal(next.roles[0],plan.roles[0]);
 assert.equal(validateNativeDrumQuietTailGeometry({...next,nativeDrumQuietTail:{...next.nativeDrumQuietTail!,gapFrames:tail+1}}),false);
});
test("active native original mix or retained lane, wrong identity, inaudible repeat all abstain",()=>{
 const raw=leadOriginal.pcm.slice();raw[raw.length-100]=1;assert.equal(fitNativeDrumQuietTail({plan,selected,nativeDrums,leadOriginal:{...leadOriginal,pcm:raw}}),plan);
 const retained=selected.map(s=>s.role==="bass"?{...s,pcm:raw}:s);assert.equal(fitNativeDrumQuietTail({plan,selected:retained,nativeDrums,leadOriginal}),plan);
 assert.equal(fitNativeDrumQuietTail({plan,selected,nativeDrums:{...nativeDrums,sourceChecksumSha256:hash("9")},leadOriginal}),plan);
 const silent=selected.map(s=>s.role==="drums"?{...s,pcm:new Float32Array(s.pcm.length)}:s);assert.equal(fitNativeDrumQuietTail({plan,selected:silent,nativeDrums,leadOriginal}),plan);
});
