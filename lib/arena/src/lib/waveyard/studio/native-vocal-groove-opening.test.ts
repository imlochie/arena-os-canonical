import assert from "node:assert/strict";
import {test} from "node:test";
import {proposeVocalGrooveOpening,validateVocalGrooveOpening,verifyGrooveOpeningPreparedVoice,firstSustainedVocalActivity} from "./native-vocal-groove-opening";
import {donorClipTempoMap} from "./local-tempo-map";
import {renderNativeRoleTrack,renderNativeRoleMix} from "./native-lead-role-render";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const sr=44100,S=8*sr,F=16*sr,hash=(s:string)=>s.repeat(64);
// Diagnostic signals only: level transitions on two independently retained
// lanes, an established rhythmic clock, and a complete donor with silence.
const lane=(role:NativeRolePlacement["role"],native:boolean):NativeRolePlacement=>{
 const n=native?F:S;
 return {role,native,sourceId:native?"lead":"voice",sourceChecksumSha256:hash(native?"a":"b"),stemChecksumSha256:hash(({vocals:"c",bass:"d",drums:"e",other:"f",guitar:"1",piano:"2"})[role]),preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:native?null:donorClipTempoMap(n/44.1,n/44.1,1)}],...(!native?{vocalPlayOnce:true as const}:{})};
};
const ref={bpm:120,rawBpm:120,coverage:1,periodMs:500,interceptMs:0,residualRmsMs:0,quarterBpms:[120,120,120,120]};
const plan:NativeRoleClockPlan={leadSourceId:"lead",masterBpm:120,durationFrames:F,nativeVocalPlayOnce:true,clockRefinement:{durationRatio:1,lead:ref,donor:ref,estimatedDriftMs:0},roles:[lane("vocals",false),lane("drums",true),lane("bass",true),lane("other",true)]};
function signals(){
 return plan.roles.map(r=>{
  const pcm=new Float32Array(r.preparedSourceFrames*2),freq=r.role==="vocals"?333:r.role==="bass"?70:r.role==="other"?440:160;
  const start=r.role==="vocals"?2:r.role==="drums"?0:6;
  for(let i=start*sr;i<r.preparedSourceFrames;i++){const v=.25*Math.sin(2*Math.PI*i*freq/sr);pcm[2*i]=pcm[2*i+1]=v;}
  return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:sr,pcm} as NativeRolePcm;
 });
}
test("complete vocal waits for actual bass and instrumental expansion on whole accepted beat periods",()=>{
 const selected=signals(),fit=proposeVocalGrooveOpening(plan,selected);assert.ok(fit);
 assert.equal(fit.proof.beatShift,8);assert.equal(fit.proof.entryFrame,4*sr);
 assert.ok(fit.proof.openingErrorMs<=50);assert.ok(validateVocalGrooveOpening(fit.plan));assert.ok(verifyGrooveOpeningPreparedVoice(fit.plan,selected));
 assert.deepEqual(fit.plan.roles.slice(1),plan.roles.slice(1));assert.equal(fit.plan.durationFrames,F);
 const voice=selected[0]!,before=renderNativeRoleTrack(plan.roles[0]!,voice,F),after=renderNativeRoleTrack(fit.plan.roles[0]!,voice,F);
 assert.deepEqual(after.subarray(8*sr,8*sr+2*S),before.subarray(0,2*S));
 assert.ok(after.subarray(8*sr+2*S).every(x=>x===0));
 assert.equal(validateVocalGrooveOpening({...fit.plan,nativeVocalGrooveOpening:{...fit.proof,entryFrame:1}}),false);
 assert.throws(()=>renderNativeRoleMix({...fit.plan,nativeVocalGrooveOpening:{...fit.proof,entryFrame:1}},selected),/Invalid measured vocal groove opening/);
 const mix=renderNativeRoleMix(fit.plan,selected);for(const r of selected.slice(1))assert.deepEqual(mix.tracks[r.role],r.pcm);
 const changed=selected.map(r=>r.role==="bass"?{...r,pcm:new Float32Array(r.pcm.length)}:r);
 assert.throws(()=>renderNativeRoleMix(fit.plan,changed),/measured backing opening no longer matches/);
 assert.equal(validateVocalGrooveOpening({...fit.plan,nativeVocalGrooveOpening:{...fit.proof,backingStemChecksums:["wrong"]}}),false);
});
test("isolated noise, a bass-only entry, already-active backing, incompatible clock, wrong bank or insufficient room abstain",()=>{
 const selected=signals();const voice=selected[0]!.pcm;
 voice.fill(.4,200,240);assert.equal(firstSustainedVocalActivity(voice),2*sr);
 const other=selected[3]!;
 const early=other.pcm.slice();early.set(early.subarray(12*sr,24*sr),0);
 assert.equal(proposeVocalGrooveOpening(plan,[...selected.slice(0,3),{...other,pcm:early}]),null);
 assert.equal(proposeVocalGrooveOpening(plan,[...selected.slice(0,3),{...other,stemChecksumSha256:"wrong"}]),null);
 assert.equal(proposeVocalGrooveOpening({...plan,clockRefinement:null},selected),null);
 const longer={...plan,roles:plan.roles.map(r=>r.role==="vocals"?{...r,entryFrame:9*sr,passes:[{...r.passes[0]!,timelineStartFrame:9*sr}]}:r)};
 assert.equal(proposeVocalGrooveOpening(longer,selected),null);
});
