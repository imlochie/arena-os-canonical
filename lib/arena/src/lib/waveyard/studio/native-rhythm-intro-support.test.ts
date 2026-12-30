import {donorClipTempoMap as makeMap,createPersistedClipTempoMap as persistMap,cropPreparedRole as cropRole} from "./local-tempo-map";
import {nativeVolumeEvaluator as volumeEvaluator} from "./native-volume-curve";
import test from "node:test";import assert from "node:assert/strict";
import {measureNativeRhythmIntroLane,validNativeRhythmIntroSupport,nativeRhythmIntroAutomation,addNativeRhythmIntro} from "./native-rhythm-intro-support";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const sr=44100,frames=sr*8,sha=(v:string)=>v.repeat(64);
const mk=(role:"bass"|"drums")=>{
 const original=new Float32Array(frames*2),timeline=new Float32Array(frames*2);
 // Isolated diagnostic PCM values, not an authored composition.
 for(let n=0;n<frames;n++)for(let c=0;c<2;c++){original[n*2+c]=.06*Math.sin(2*Math.PI*70*n/sr);if(n>=sr*4)timeline[n*2+c]=.08*Math.sin(2*Math.PI*90*n/sr);}
 const native={role,sourceId:"lead",sourceChecksumSha256:sha("a"),stemChecksumSha256:sha("b"),sampleRate:44100 as const,pcm:original};
 const donor:NativeRolePlacement={role,native:false,sourceId:"donor",sourceChecksumSha256:sha("c"),stemChecksumSha256:sha("d"),preparedSourceFrames:frames,preparedOutputFrames:frames,entryFrame:0,pitchSemitones:0,durationRatio:1,passes:[{timelineStartFrame:0,durationFrames:frames,sourceDurationFrames:frames,sourceOffsetFrame:0,tempoMap:null}]};
 const lead={...donor,role:"vocals" as const,native:true,sourceId:"lead",sourceChecksumSha256:sha("a")};
 const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:frames,masterBpm:120,roles:[lead,donor]};
 return {native,donor,preparedTimeline:timeline,plan,role};
};
test("drum bridge ends before the first protected donor attack, with exact linear automation",()=>{
 const f=mk("drums"),lane=measureNativeRhythmIntroLane(f);assert(lane);assert.equal(lane.cutoffMs,4000);assert.equal(lane.fadeMs,250);
 assert.deepEqual(nativeRhythmIntroAutomation(lane),[{timelineMs:0,value:1},{timelineMs:3750,value:1},{timelineMs:4000,value:0}]);
 assert(validNativeRhythmIntroSupport(f.plan,{version:"native-rhythm-intro-v1",lanes:[lane]}));
 const sum=f.preparedTimeline.slice();addNativeRhythmIntro(sum,lane,f.native);assert.deepEqual(sum.slice(lane.cutoffFrames*2),f.preparedTimeline.slice(lane.cutoffFrames*2));
 assert(!validNativeRhythmIntroSupport(f.plan,{version:"native-rhythm-intro-v1",lanes:[{...lane,donorEntryFrame:1}]}));
});
test("a protected early drum transient limits the bridge; no native audio or forged role is refused",()=>{
 const f=mk("drums");f.preparedTimeline[sr]=.4;assert.equal(measureNativeRhythmIntroLane(f),null);const g=mk("drums");g.native.pcm.fill(0);assert.equal(measureNativeRhythmIntroLane(g),null);
 const h=mk("drums");assert.equal(measureNativeRhythmIntroLane({...h,native:{...h.native,sourceId:"foreign"}}),null);
});
test("quiet bass support stops before measured donor activity without removing any incoming samples",()=>{
 const f=mk("bass"),lane=measureNativeRhythmIntroLane(f);assert(lane);assert(lane.cutoffMs>=3700&&lane.cutoffMs<=4000);assert(lane.maxQuietRmsDb<=-42);
 const sum=f.preparedTimeline.slice();addNativeRhythmIntro(sum,lane,f.native);assert.deepEqual(sum.slice(lane.cutoffFrames*2),f.preparedTimeline.slice(lane.cutoffFrames*2));
});

test("a quiet leakage-like pitched blip does not prematurely end a sustained bass entry search",()=>{
 const f=mk("bass");for(let n=44100;n<44100+4410;n++)for(let c=0;c<2;c++)f.preparedTimeline[n*2+c]=.004*Math.sin(2*Math.PI*220*n/44100);
 const lane=measureNativeRhythmIntroLane(f);assert(lane);assert(lane.cutoffMs>=3700);
});

test("native intro uses valid exact persisted partial-clip geometry and a shared edge taper",()=>{
 const f=mk("drums"),lane=measureNativeRhythmIntroLane(f);assert(lane);
 const map=makeMap(lane.cutoffMs,lane.cutoffMs,1);assert(map);
 const binding={clipId:"00000000-0000-4000-8000-000000000001",remixTrackId:"00000000-0000-4000-8000-000000000002",stemAssetId:"00000000-0000-4000-8000-000000000003",sourceAssetId:"00000000-0000-4000-8000-000000000004",
 sourceChecksumSha256:lane.nativeSourceChecksumSha256,stemChecksumSha256:lane.nativeStemChecksumSha256,sourceOffsetMs:0,timelineStartMs:0,durationMs:lane.cutoffMs,sessionTempoBpm:120,baseStretchRatio:1};
 const extent={sourceFrames:lane.sourceFrames,preparedFrames:lane.sourceFrames,timelineStartFrame:0,clipFrames:lane.cutoffFrames,pitchSemitones:0,taper:true};
 const saved=persistMap({...binding,map:{...map,uniformStretchRatio:1,preparedRole:extent}});
 assert(saved);assert.deepEqual(saved.preparedRole,extent);
 assert.equal(persistMap({...binding,map:{...map,uniformStretchRatio:1,preparedRole:{...extent,taper:false}}}),null);
 const cropped=cropRole(f.native.pcm,extent,0,lane.cutoffFrames);assert(cropped);
 const gain=volumeEvaluator(nativeRhythmIntroAutomation(lane,.7),.7),sum=new Float32Array(f.preparedTimeline.length);
 addNativeRhythmIntro(sum,lane,f.native,.7);
 for(let i=0;i<lane.cutoffFrames;i++){const g=gain(i/44.1);assert(Math.abs(sum[2*i]!-cropped[2*i]!*g)<1e-7);}
 assert(sum.subarray(lane.cutoffFrames*2).every(x=>x===0));
});
