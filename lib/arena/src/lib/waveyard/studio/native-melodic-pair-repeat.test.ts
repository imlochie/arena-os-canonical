import test from "node:test";import assert from "node:assert/strict";
import {validateNativeMelodicPairRepeat,melodicPairRepeatRoles} from "./native-melodic-pair-repeat-geometry";
import {verifyNativeMelodicPairRepeatPrepared,verifyNativeMelodicPairRepeatSources,fitNativeMelodicPairRepeat} from "./native-melodic-pair-repeat";
import {validateNativeInstrumentPocketPlan} from "./native-instrument-pocket";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const sr=44100,source=60*sr-5733,gap=5733,lead=112*sr,ratio=1,rest=lead-source-gap,sha=(x:string)=>x.repeat(64);
function fixture(){
 const nativePass={timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null};
 const fittedPass=(at:number,n:number)=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(n/44.1,n/44.1,ratio)!});
 const roles=([ "vocals","drums","bass","other"] as const).map((role,i):NativeRolePlacement=>{const native=i<2,n=native?lead:source;return {role,native,sourceId:native?"A":"B",sourceChecksumSha256:sha(native?"a":"b"),stemChecksumSha256:sha(String(i+1)),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,...(!native?{restartGapFrames:gap}:{}),passes:native?[nativePass]:[fittedPass(0,source),fittedPass(source+gap,rest)]};});
 const half={events:80,beforeMean:.26,beforeP90:.29,afterMean:.025,afterP90:.08},quiet={leadingFrames:8820,trailingFrames:source%441+8820};
 const plan:NativeRoleClockPlan={leadSourceId:"A",durationFrames:lead,masterBpm:120,roles,nativeMelodicPairRepeat:{version:"coherent-melodic-pair-repeat-v1",sourceId:"B",sourceChecksumSha256:sha("b"),leadSourceId:"A",leadSourceChecksumSha256:sha("a"),bassChecksum:sha("3"),otherChecksum:sha("4"),gapFrames:gap,beatPeriodMs:500,trainSignedBeats:[-.26,-.26],nearestBeat:120,firstFrames:source,repeatStartFrame:source+gap,bassSourceQuiet:quiet,bassPreparedQuiet:quiet,roles:[{role:"bass",halves:[half,half]},{role:"other",halves:[half,half]}]}};
 return {plan,roles};
}
test("one exact coherent repeat proof retains both donor first passes and native lead, rejects forged half, gap, identity or geometry",()=>{
 const {plan}=fixture();assert(melodicPairRepeatRoles(plan));assert(validateNativeMelodicPairRepeat(plan));assert(validateNativeInstrumentPocketPlan(plan));assert(!validateNativeInstrumentPocketPlan({...plan,nativeMelodicPairRepeat:undefined}));assert(!validateNativeMelodicPairRepeat({...plan,nativeMelodicPairRepeat:undefined}));
 const p=plan.nativeMelodicPairRepeat!;
 assert(!validateNativeMelodicPairRepeat({...plan,nativeMelodicPairRepeat:{...p,gapFrames:gap-1}}));
 assert(!validateNativeMelodicPairRepeat({...plan,nativeMelodicPairRepeat:{...p,bassChecksum:sha("5")}}));
 assert(!validateNativeMelodicPairRepeat({...plan,nativeMelodicPairRepeat:{...p,roles:p.roles.map(x=>({...x,halves:[x.halves[0],{...x.halves[1],afterP90:.27}]}))}}));
 assert(!validateNativeMelodicPairRepeat({...plan,roles:plan.roles.map(r=>r.role==="other"?{...r,restartGapFrames:gap-1}:r)}));
 assert(!validateNativeMelodicPairRepeat({...plan,roles:plan.roles.map(r=>r.role==="drums"?{...r,entryFrame:1}:r)}));
 assert(!validateNativeMelodicPairRepeat({...plan,roles:plan.roles.map(r=>r.role==="bass"?{...r,pitchSemitones:1}:r)}));
});
test("forged quiet edges and empty or missing selected banks cannot validate or authorize a repeat",()=>{
 const {plan,roles}=fixture(),s=roles.map((r):NativeRolePcm=>({role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:sr,pcm:new Float32Array(r.preparedSourceFrames*2)}));
 assert(!verifyNativeMelodicPairRepeatSources(plan,s));assert(!verifyNativeMelodicPairRepeatPrepared(plan,roles[2]!,s[2]!.pcm));
 const proposed={...plan,nativeMelodicPairRepeat:undefined};assert.equal(fitNativeMelodicPairRepeat(proposed,[],s),proposed);
 const tampered={...plan,nativeMelodicPairRepeat:{...plan.nativeMelodicPairRepeat!,bassPreparedQuiet:{leadingFrames:100,trailingFrames:100}}};assert(!validateNativeMelodicPairRepeat(tampered));
});
