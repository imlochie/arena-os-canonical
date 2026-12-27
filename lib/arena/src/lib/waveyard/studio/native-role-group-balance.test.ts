import {test} from "node:test";
import assert from "node:assert/strict";
import {fitNativeRoleGroupBalance} from "./native-role-group-balance";
import {planNativeRoleClock,type NativeRole,type NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const frames=44100*24;
const roles=["vocals","drums","bass","other"] as const;
const mk=(id:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames,sampleRate:44100,bpm:120,confidence:.9,beatGridMs:Array.from({length:48},(_,i)=>i*500)});
const a=mk("A"),b=mk("B");
const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",bass:"A",drums:"B",other:"B"},clocks:[a,b],extendForCompleteDonor:true});
assert(r.ok);const plan=r.plan;
function lane(source:NativeRoleClock,role:NativeRole,first:number,second=first):NativeRolePcm{
 const freq=role==="bass"?100:role==="other"?199:role==="drums"?73:441;
 const pcm=Float32Array.from({length:frames*2},(_,i)=>Math.sin(Math.floor(i/2)/44100*2*Math.PI*freq)*(i<frames?first:second));
 return {sourceId:source.sourceId,sourceChecksumSha256:source.sourceChecksumSha256,stemChecksumSha256:source.stemChecksums[role]!,role,sampleRate:44100,pcm};
}
const selected=[lane(a,"vocals",.1),lane(a,"bass",.1),lane(b,"drums",.2),lane(b,"other",.2)];
test("apply one attenuation to both same-source replacement roles, keeping original anchor faders",()=>{
 const originals=[lane(a,"drums",.1),lane(a,"other",.1)];
 const fit=fitNativeRoleGroupBalance(plan,selected,originals);
 assert.equal(fit.status,"applied");assert.equal(fit.volume.drums,fit.volume.other);assert(Math.abs(fit.volume.drums-.501187)<.001);
 assert.equal(fit.volume.vocals,1);assert.equal(fit.volume.bass,1);assert.equal(fit.appliedDifferenceDb,-6);
});
test("avoid boosting a quiet genuine donor group; attenuate both original anchor roles together",()=>{
 const original=[lane(a,"drums",.4),lane(a,"other",.4)];
 const fit=fitNativeRoleGroupBalance(plan,selected,original);
 assert.equal(fit.status,"applied");assert.equal(fit.volume.vocals,fit.volume.bass);assert(Math.abs(fit.volume.vocals-.501187)<.001);
 assert.equal(fit.volume.drums,1);assert.equal(fit.volume.other,1);
});
test("abstain on missing, mismatched, quiet, or contradictory evidence",()=>{
 assert.equal(fitNativeRoleGroupBalance(plan,selected,[lane(a,"drums",.1)]).status,"unverified");
 assert.equal(fitNativeRoleGroupBalance(plan,selected,[lane(b,"drums",.1),lane(a,"other",.1)]).status,"unverified");
 assert.equal(fitNativeRoleGroupBalance(plan,selected,[lane(a,"drums",.0001),lane(a,"other",.0001)]).status,"unverified");
 const fit=fitNativeRoleGroupBalance(plan,selected,[lane(a,"drums",.1,.4),lane(a,"other",.1,.4)]);
 assert.equal(fit.status,"unchanged");assert.deepEqual(fit.volume,{vocals:1,drums:1,bass:1,other:1});
});
import {fitNativeVocalSpace,corroboratedSevereMasking} from "./native-role-group-balance";
test("congestion correction requires overlapping sung energy and an excess over original accompaniment in both halves",()=>{
 const tone=(source:NativeRoleClock,role:NativeRole,amp:number,freq:number)=>({
  ...lane(source,role,0),pcm:Float32Array.from({length:frames*2},(_,i)=>amp*Math.sin(Math.floor(i/2)/44100*2*Math.PI*freq))
 });
 const vocals=tone(a,"vocals",.1,260);
 const incoming=[vocals,lane(a,"bass",.1),tone(b,"drums",.04,1800),tone(b,"other",.12,260)];
 const originals=[tone(a,"drums",.04,1800),tone(a,"other",.05,260)];
 const fit=fitNativeVocalSpace(plan,incoming,originals);
 assert.equal(fit.status,"applied");assert.equal(fit.volume.vocals,1);assert.equal(fit.volume.drums,fit.volume.other);assert(fit.volume.other<.8);
 const silent=[{...vocals,pcm:new Float32Array(vocals.pcm.length)},...incoming.slice(1)];
 assert.notEqual(fitNativeVocalSpace(plan,silent,originals).status,"applied");
 const pitchPlan={...plan,roles:plan.roles.map(p=>p.role==="other"?{...p,pitchSemitones:1}:p)};
 const pitched=fitNativeVocalSpace(pitchPlan,incoming,originals);
 assert.equal(pitched.evidenceClock,"prepared-timeline");
 assert.equal(pitched.status,"applied");
 assert.equal(pitched.volume.vocals,1);assert.equal(pitched.volume.bass,1);
 assert.equal(pitched.volume.drums,pitched.volume.other);assert.ok(pitched.appliedDifferenceDb>=-6&&pitched.appliedDifferenceDb<0);
 const sameLevel=[tone(a,"drums",.04,1800),tone(a,"other",.12,260)];
 const unsupported=fitNativeVocalSpace(pitchPlan,incoming,sameLevel);
 assert.equal(unsupported.status,"unverified");assert.equal(unsupported.evidenceClock,undefined);
 assert.deepEqual(unsupported.volume,{vocals:1,drums:1,bass:1,other:1});
 const pitchedSilent=fitNativeVocalSpace(pitchPlan,silent,originals);
 assert.notEqual(pitchedSilent.status,"applied");
 const shiftedVoice={...pitchPlan,roles:pitchPlan.roles.map(p=>p.role==="vocals"?{...p,pitchSemitones:1}:p)};
 assert.equal(fitNativeVocalSpace(shiftedVoice,incoming,originals).status,"unverified");
});
test("vocal evidence halves cover the singer's actual pass, not an extended instrumental tail",()=>{
 const long={...b,frames:frames*2};
 const rr=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",bass:"A",drums:"B",other:"B"},clocks:[a,long],extendForCompleteDonor:true});
 assert(rr.ok);
 const vocal=lane(a,"vocals",.1); // 441 Hz, in 350-700 band
 const orig=lane(a,"other",0);
 const originalTone={...orig,pcm:Float32Array.from({length:frames*2},(_,i)=>.04*Math.sin(Math.floor(i/2)*2*Math.PI*441/44100))};
 const donorTone={...lane(long,"other",0),pcm:Float32Array.from({length:frames*4},(_,i)=>.12*Math.sin(Math.floor(i/2)*2*Math.PI*441/44100))};
 const drum={...lane(long,"drums",0),pcm:new Float32Array(frames*4)};
 const fit=fitNativeVocalSpace(rr.plan,[vocal,lane(a,"bass",.1),drum,donorTone],[lane(a,"drums",0),originalTone]);
 // Keep the test within the allowed original-vs-incoming difference.
 assert.notEqual(fit.maskingEvidence?.find(x=>x.lo===350)?.secondCount,0);
});

test("severe vocal-band overflow needs corroborated source-level excess, two adjacent bands and both halves",()=>{
 const fit=fitNativeRoleGroupBalance(plan,selected,[lane(a,"drums",.057),lane(a,"other",.057)]);
 assert.equal(fit.status,"applied");assert.equal(fit.appliedDifferenceDb,-6);
 const severe=[{lo:180,hi:350,first:12.88,second:15.58,firstShare:.86,secondShare:.895,firstCount:100,secondCount:57},
 {lo:350,hi:700,first:16.53,second:15.54,firstShare:.812,secondShare:.858,firstCount:133,secondCount:120}];
 assert.equal(corroboratedSevereMasking(fit,severe),true);
 assert.equal(corroboratedSevereMasking(fit,severe.slice(0,1)),false);
 assert.equal(corroboratedSevereMasking(fit,[severe[0]!,{...severe[1]!,secondShare:.3}]),false);
 assert.equal(corroboratedSevereMasking({...fit,status:"unverified"},severe),false);
 assert.equal(corroboratedSevereMasking({...fit,desiredDifferenceDb:-4},severe),false);
 assert.equal(corroboratedSevereMasking({...fit,desiredDifferenceDb:-13},severe),false);
 assert.equal(corroboratedSevereMasking(fit,[severe[0]!,{...severe[1]!,first:20}]),false);
});
