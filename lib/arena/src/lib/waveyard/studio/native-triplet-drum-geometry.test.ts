import test from "node:test";
import assert from "node:assert/strict";
import {measureTripletRepeatEdges,tripletWindowTimes,validateNativeTripletDrumClock,type NativeTripletDrumClockProof} from "./native-triplet-drum-geometry";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const sr=44100,h=(v:string)=>v.repeat(64);
const leadFrames=Math.round(102.1*sr),donorFrames=145*sr,bpm=80,ratio=258/240,prepared=Math.round(donorFrames*ratio),entry=Math.round(62.5*44.1),duration=prepared+entry,offset=4410;
const pulse=(bpm:number)=>({bpm,train:.35,quarters:Array.from({length:4},()=>({strength:.3,phaseDegrees:10})),maxPhaseDegrees:12,stable:true,runner:{strength:.15}});
const level={rmsDb:-70,peakDb:-50};
const e:NativeTripletDrumClockProof={version:"measured-triplet-drum-swap-v1",lead:{sourceId:"A",sourceChecksumSha256:h("a"),stemChecksumSha256:h("b"),frames:leadFrames,nominalBpm:80,raw:pulse(240),drum:pulse(240)},donor:{sourceId:"B",sourceChecksumSha256:h("c"),stemChecksumSha256:h("d"),frames:donorFrames,nominalBpm:86,raw:pulse(258),drum:pulse(258)},prepared:pulse(240),baselineRatio:1.064,durationRatio:ratio,entryFrame:entry,preparedFrames:prepared,repeatOffsetFrame:offset,durationFrames:duration,training:[{delta:90,nativeStrength:.3,donorStrength:.3},{delta:90,nativeStrength:.3,donorStrength:.3}],edges:{bass:{headToCue:level,cue:level,tail:level},other:{headToCue:level,cue:level,tail:level}},windows:tripletWindowTimes(leadFrames,duration).map(([a,b],i)=>({a:a!,b:b!,repeat:i>=4,oldErrorMs:60,newErrorMs:8,oldStrength:.2,newStrength:.3})),bands:[0,1].flatMap(channel=>["low","low-mid","mid","high"].flatMap(band=>[0,1,2,3].map(quarter=>({channel,band,quarter,source:100,beforeMatched:98,afterMatched:95,beforeTimingP90Ms:15,afterTimingP90Ms:15,beforeTextureP10:.99,afterTextureP10:.98,beforeLevelP90Db:2,afterLevelP90Db:2})))),rapid:[]};
const pass={timelineStartFrame:0,durationFrames:leadFrames,sourceOffsetFrame:0,sourceDurationFrames:leadFrames,tempoMap:null};
const native=(role:"vocals"|"bass"|"other",hash:string):NativeRolePlacement=>({role,sourceId:"A",sourceChecksumSha256:h("a"),stemChecksumSha256:h(hash),native:true,entryFrame:0,pitchSemitones:0,durationRatio:1,preparedSourceFrames:leadFrames,preparedOutputFrames:leadFrames,passes:role==="vocals"?[pass]:[pass,{timelineStartFrame:leadFrames,sourceOffsetFrame:offset,durationFrames:duration-leadFrames,sourceDurationFrames:duration-leadFrames,tempoMap:null}],...(role!=="vocals"?{nativeRepeatStartFrame:offset}:{})});
const map=donorClipTempoMap(donorFrames/44.1,prepared/44.1,ratio);assert(map);
const p:NativeRoleClockPlan={leadSourceId:"A",durationFrames:duration,masterBpm:bpm,nativeTripletDrumClock:e,roles:[native("vocals","e"),{role:"drums",sourceId:"B",sourceChecksumSha256:h("c"),stemChecksumSha256:h("d"),native:false,entryFrame:entry,durationRatio:ratio,pitchSemitones:0,preparedSourceFrames:donorFrames,preparedOutputFrames:prepared,passes:[{timelineStartFrame:entry,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:donorFrames,tempoMap:map}]},native("bass","f"),native("other","1")]};
test("triplet clock retains complete original singer and backing, bounded quiet common repeat, and complete incoming drums",()=>{
 assert(validateNativeTripletDrumClock(JSON.parse(JSON.stringify(p))));
 for(const change of [
  (a:any)=>a.masterBpm+=1,(a:any)=>a.nativeTripletDrumClock.lead.raw.stable=false,(a:any)=>a.nativeTripletDrumClock.donor.raw.bpm+=1,
  (a:any)=>a.nativeTripletDrumClock.prepared.bpm+=1,(a:any)=>a.nativeTripletDrumClock.lead.drum.train=Infinity,(a:any)=>a.nativeTripletDrumClock.training[0].delta=60,
  (a:any)=>a.nativeTripletDrumClock.windows[5].newErrorMs=26,(a:any)=>a.nativeTripletDrumClock.windows[4].newStrength=.05,
  (a:any)=>a.nativeTripletDrumClock.windows.slice(2).forEach((x:any)=>x.oldStrength=.05),
  (a:any)=>a.nativeTripletDrumClock.bands[0].afterMatched=80,(a:any)=>a.nativeTripletDrumClock.bands[0].afterTextureP10=.7,(a:any)=>a.nativeTripletDrumClock.edges.bass.headToCue.rmsDb=-20,(a:any)=>a.roles[0].passes[0].durationFrames--,
  (a:any)=>a.roles[2].nativeRepeatStartFrame+=1,(a:any)=>a.roles[3].passes[1].sourceOffsetFrame+=1,
  (a:any)=>a.roles[1].pitchSemitones=1,(a:any)=>a.roles[1].stemChecksumSha256=h("2"),
 ]){const a=JSON.parse(JSON.stringify(p));change(a);assert.equal(validateNativeTripletDrumClock(a),false);}
});
test("repeat source cue only skips verified quiet prefix, never an active note or tail",()=>{
 const pcm=new Float32Array(sr*2*2);assert(measureTripletRepeatEdges(pcm,offset));
 pcm[200]=.8;assert.equal(measureTripletRepeatEdges(pcm,offset),null);pcm[200]=0;
 pcm[(offset+200)*2]=.5;assert.equal(measureTripletRepeatEdges(pcm,offset),null);pcm[(offset+200)*2]=0;
 pcm[pcm.length-200]=.6;assert.equal(measureTripletRepeatEdges(pcm,offset),null);
 assert.equal(measureTripletRepeatEdges(pcm,11026),null);
});


test("level-anchored preparation must carry its own actual level proof",()=>{
 const a=JSON.parse(JSON.stringify(p));a.roles.find((r:any)=>r.role==="drums").renderMode="triplet-drum-level-anchored-v1";assert(!validateNativeTripletDrumClock(a));
 a.nativeTripletDrumClock.levelProof={activeWindows:300,activeLevelDeltaP90Db:.8,stereoDeltaP90:.02,quietViolations:0};assert(validateNativeTripletDrumClock(a));
 a.nativeTripletDrumClock.levelProof.activeLevelDeltaP90Db=1.01;assert(!validateNativeTripletDrumClock(a));
});
