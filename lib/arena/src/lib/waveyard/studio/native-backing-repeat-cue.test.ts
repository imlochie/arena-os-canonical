import test from "node:test";import assert from "node:assert/strict";
import {chooseNativeBackingRepeatCue,validateNativeBackingRepeatCue,manualBackingRepeatCueFrames} from "./native-backing-repeat-cue-geometry";
import {recommendNativeBackingRepeatCue,measureNativeBackingRepeatActivity} from "./native-backing-repeat-cue";
import {renderNativeRoleTrack,renderNativeRoleMix,type NativeRolePcm} from "./native-lead-role-render";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const sr=44100,n=sr*32,repeat=sr*10,total=n+repeat,sha=(x:string)=>x.repeat(64);
const pass=(at:number,d:number,sourceOffsetFrame=0)=>({timelineStartFrame:at,durationFrames:d,sourceOffsetFrame,sourceDurationFrames:d,tempoMap:null});
function fixture(){
 const bedRoles=["drums","bass","other"] as const,bed=bedRoles.map((role,i)=>({role,native:true,sourceId:"bed",sourceChecksumSha256:sha("a"),stemChecksumSha256:sha(String(i+1)),preparedSourceFrames:n,preparedOutputFrames:n,entryFrame:0,durationRatio:1,pitchSemitones:0,passes:[pass(0,n),pass(n,repeat)]}));
 const v:NativeRolePlacement={role:"vocals",native:false,sourceId:"voice",sourceChecksumSha256:sha("b"),stemChecksumSha256:sha("c"),preparedSourceFrames:total,preparedOutputFrames:total,entryFrame:0,durationRatio:1,pitchSemitones:0,passes:[{...pass(0,total),tempoMap:donorClipTempoMap(total/44.1,total/44.1,1)}]};
 const plan={leadSourceId:"bed",durationFrames:total,masterBpm:120,clockRefinement:{durationRatio:1},roles:[v,...bed]} as NativeRoleClockPlan;
 const selected=plan.roles.map(r=>{const pcm=new Float32Array(r.preparedSourceFrames*2);for(let i=0;i<pcm.length;i+=2){const f=i/2,x=(r.role==="bass"||r.role==="other")&&f<12*sr?.0002:.08+(f%101)/10000;pcm[i]=x;pcm[i+1]=-x*.8;}return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:44100,pcm} as NativeRolePcm;});
 return {plan,selected};
}
test("one explicit repeat source cue moves all three backing passes together, preserves complete first pass and voice byte-for-byte",()=>{
 const {plan,selected}=fixture(),cue=12001,alt=chooseNativeBackingRepeatCue(plan,cue);assert(alt&&validateNativeBackingRepeatCue(alt));const at=manualBackingRepeatCueFrames(cue)!;
 assert.equal(alt.durationFrames,plan.durationFrames);assert.deepEqual(alt.roles[0],plan.roles[0]);
 for(const r of alt.roles){const orig=plan.roles.find(x=>x.role===r.role)!,s=selected.find(x=>x.role===r.role)!;
  const before=renderNativeRoleTrack(orig,s,total),after=renderNativeRoleTrack(r,s,total);
  if(r.role==="vocals"){assert.deepEqual(after,before);continue;}
  assert.deepEqual(r.passes[0],orig.passes[0]);assert.equal(r.passes[1]!.sourceOffsetFrame,at);assert.equal(r.passes[1]!.timelineStartFrame,n);
  assert.deepEqual(after.slice(0,n*2),before.slice(0,n*2));assert.equal(after[(n+600)*2],s.pcm[(at+600)*2]);assert.equal(Math.abs(after[n*2]!),0);
  assert.equal(Math.abs(after.at(-1)!),0);
 }
 assert.equal(chooseNativeBackingRepeatCue(plan,31000),null);assert.equal(chooseNativeBackingRepeatCue(plan,0),null);
 const tampered={...alt,roles:alt.roles.map(r=>r.role==="drums"?{...r,nativeRepeatStartFrame:at+1,passes:[r.passes[0]!,{...r.passes[1]!,sourceOffsetFrame:at+1}]}:r)};
 assert.equal(validateNativeBackingRepeatCue(tampered),false);assert.throws(()=>renderNativeRoleMix(tampered,selected),/Invalid coherent/);
 assert.equal(validateNativeBackingRepeatCue({...alt,nativeBackingRepeatCue:{...alt.nativeBackingRepeatCue!,sourceStartFrame:at+1}}),false);
});
test("suggest only a measured simultaneous backing expansion, explicitly preserving rhythm uncertainty and exact same source windows",()=>{
 const {plan,selected}=fixture(),original=JSON.stringify(plan),recommended=recommendNativeBackingRepeatCue(plan,selected);assert(recommended);assert(Math.abs(recommended.sourceStartMs-12000)<=100);
 assert.equal(recommended.activity.originalBasslessVocalDrumSeconds,10);assert(recommended.activity.candidateBassDrumVocalSeconds>=9);
 const alt=chooseNativeBackingRepeatCue(plan,recommended.sourceStartMs);assert(alt);assert.deepEqual(measureNativeBackingRepeatActivity(alt,selected),recommended.activity);
 assert.equal(JSON.stringify(plan),original);assert.equal(recommendNativeBackingRepeatCue(alt,selected),null);
 const wrong=selected.map(r=>r.role==="bass"?{...r,stemChecksumSha256:sha("d")}:r);assert.equal(recommendNativeBackingRepeatCue(plan,wrong),null);
 const bassless=selected.map(r=>r.role==="bass"?{...r,pcm:new Float32Array(r.pcm.length)}:r);assert.equal(recommendNativeBackingRepeatCue(plan,bassless),null);
});
test("measured rhythm-body audition supports an exact coarse clock and sparse staccato bass entrance without claiming phase",()=>{
 const {plan,selected}=fixture();delete plan.clockRefinement;
 const drums=selected.find(x=>x.role==="drums")!,other=selected.find(x=>x.role==="other")!,bass=selected.find(x=>x.role==="bass")!;
 drums.pcm.fill(0,0,12*sr*2);other.pcm.fill(.08,0,12*sr*2);
 // A short rest after the onset must not disqualify a sustained rhythmic body.
 bass.pcm.fill(0,Math.round(12.15*sr)*2,Math.round(12.25*sr)*2);
 const original=JSON.stringify(plan),r=recommendNativeBackingRepeatCue(plan,selected);assert(r);assert.equal(r.version,"backing-rhythm-body-audition-v1");
 assert.equal(r.activity.originalQuietRhythmVocalSeconds,10);assert(r.activity.candidateFullRhythmBodyVocalSeconds!>=9);
 const alt=chooseNativeBackingRepeatCue(plan,r.sourceStartMs);assert(alt&&validateNativeBackingRepeatCue(alt));
 assert.deepEqual(alt.roles[0],plan.roles[0]);assert.equal(JSON.stringify(plan),original);
 assert.deepEqual(measureNativeBackingRepeatActivity(alt,selected),r.activity);
});
