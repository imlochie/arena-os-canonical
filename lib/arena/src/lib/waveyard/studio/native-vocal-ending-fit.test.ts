import test from "node:test";import assert from "node:assert/strict";
import {donorClipTempoMap} from "./local-tempo-map";
import {fitNativeVocalEnding} from "./native-vocal-ending-fit";
import {validateNativeVocalEndingGeometry} from "./native-vocal-ending-geometry";
import {renderNativeRoleTrack} from "./native-lead-role-render";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";import type {NativeRolePcm} from "./native-lead-role-render";
const sr=44100,frames=sr*6,cut=Math.round(sr*2.8),lead=frames+cut;
const pass=(start:number,n:number,s:number)=>({timelineStartFrame:start,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:s,tempoMap:donorClipTempoMap(s/44.1,n/44.1,1)});
const v={role:"vocals",native:false,sourceId:"v",sourceChecksumSha256:"s",stemChecksumSha256:"h",preparedSourceFrames:frames,preparedOutputFrames:frames,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,frames,frames),pass(frames,cut,cut)]};
const roles=[v,...["drums","bass","other"].map(role=>({role,native:true,sourceId:"lead"}))];
const plan={durationFrames:lead,masterBpm:90,leadSourceId:"lead",roles} as unknown as NativeRoleClockPlan;
function bank(quiet:boolean):NativeRolePcm{const pcm=new Float32Array(frames*2);for(let i=0;i<frames;i++){const t=i/sr,x=quiet&&t>=2.45&&t<2.76?0:.4*Math.sin(2*Math.PI*220*t);pcm[i*2]=x;pcm[i*2+1]=x;}return {sourceId:"v",sourceChecksumSha256:"s",stemChecksumSha256:"h",role:"vocals",sampleRate:44100,pcm};}
test("only shorten the partial repeat at a corroborated quiet boundary, preserving first pass and lead length",()=>{
 const s=bank(true),next=fitNativeVocalEnding(plan,[s]);assert.ok(next.nativeVocalEnding);
 let vetoed=0;assert.equal(fitNativeVocalEnding(plan,[s],()=>{vetoed++;return false;}),plan);assert.ok(vetoed>0);assert.equal(next.durationFrames,lead);assert.ok(validateNativeVocalEndingGeometry(next));
 const voice=next.roles[0]!,old=renderNativeRoleTrack(plan.roles[0]!,s,lead),after=renderNativeRoleTrack(voice,s,lead);
 assert.deepEqual(after.slice(0,frames*2),old.slice(0,frames*2));assert.ok(after.slice((lead-voice.vocalEndingGapFrames!)*2).every(x=>x===0));
 assert.equal(next.roles[1],plan.roles[1]);assert.equal(validateNativeVocalEndingGeometry({...next,nativeVocalEnding:{...next.nativeVocalEnding!,gapFrames:99999}}),false);
});
test("continuous vocal, wrong source and unproved geometry abstain",()=>{
 assert.equal(fitNativeVocalEnding(plan,[bank(false)]),plan);assert.equal(fitNativeVocalEnding(plan,[{...bank(true),stemChecksumSha256:"wrong"}]),plan);
});

test("unchanged unity balance analysis may coexist with a checked quiet ending, never an applied gain",()=>{
 const groupBalance={status:"unchanged" as const,anchorSourceId:"lead",fittedRoles:[],volume:{vocals:1,bass:1,drums:1,other:1},appliedDifferenceDb:0,reason:"No gain change."};
 const base={...plan,groupBalance};
 const result=fitNativeVocalEnding(base,[bank(true)]);
 assert.ok(result.nativeVocalEnding);
 assert.deepEqual(result.groupBalance,groupBalance);
 assert.ok(validateNativeVocalEndingGeometry(result));
 const changed={...base,groupBalance:{...groupBalance,volume:{...groupBalance.volume,vocals:.9}}};
 assert.equal(fitNativeVocalEnding(changed,[bank(true)]),changed);
 assert.equal(validateNativeVocalEndingGeometry({...result,groupBalance:changed.groupBalance}),false);
});

test("a longer partial-repeat tail may stop before the next phrase only at an independently sustained rest",()=>{
 const s=bank(false);
 for(let i=Math.round(sr*2.05);i<Math.round(sr*2.4);i++)s.pcm[i*2]=s.pcm[i*2+1]=0;
 const next=fitNativeVocalEnding(plan,[s]),proof=next.nativeVocalEnding;
 assert.ok(proof);
 assert.ok(proof.gapFrames>9702&&proof.gapFrames<=35280);
 assert.ok(validateNativeVocalEndingGeometry(next));
 const old=renderNativeRoleTrack(plan.roles[0]!,s,lead),after=renderNativeRoleTrack(next.roles[0]!,s,lead);
 assert.deepEqual(after.slice(0,frames*2),old.slice(0,frames*2));
 assert.ok(after.slice((lead-proof.gapFrames)*2).every(x=>x===0));
 assert.equal(next.roles[1],plan.roles[1]);
 // A brief quiet valley at the same location is not a sustained rest.
 const narrow=bank(false);
 for(let i=Math.round(sr*2.17);i<Math.round(sr*2.29);i++)narrow.pcm[i*2]=narrow.pcm[i*2+1]=0;
 assert.equal(fitNativeVocalEnding(plan,[narrow]),plan);
 // A saved wider ending must be validated against actual audio, not only
 // trusted from its earlier metadata.
 assert.throws(()=>renderNativeRoleTrack(next.roles[0]!,narrow,lead),/Unverified vocal ending gap/);
});

import {chooseNativeVocalPlayOnce,validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
test("explicit instrumental outro preserves complete first vocal and every native backing sample",()=>{
 const nativeRoles=(["drums","bass","other"] as const).map(role=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"l",stemChecksumSha256:role,preparedSourceFrames:lead,preparedOutputFrames:lead,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null}]}));
 const base={...plan,roles:[plan.roles[0]!,...nativeRoles]};
 const once=chooseNativeVocalPlayOnce(base);assert.ok(once);assert.ok(validateNativeVocalPlayOnce(once));
 assert.equal(once.durationFrames,base.durationFrames);assert.deepEqual(once.roles.slice(1),base.roles.slice(1));
 const s=bank(false),old=renderNativeRoleTrack(base.roles[0]!,s,lead),after=renderNativeRoleTrack(once.roles[0]!,s,lead);
 assert.deepEqual(after.slice(0,frames*2),old.slice(0,frames*2));assert.ok(after.slice(frames*2).every(x=>x===0));
 const cropped={...once.roles[0]!,passes:[{...once.roles[0]!.passes[0]!,durationFrames:frames-100}]};
 assert.equal(validateNativeVocalPlayOnce({...once,roles:[cropped,...nativeRoles]}),false);
 assert.throws(()=>renderNativeRoleTrack(cropped,s,lead),/Invalid complete vocal outro/);
 assert.equal(chooseNativeVocalPlayOnce({...base,roles:[base.roles[0]!,{...nativeRoles[0]!,native:false},...nativeRoles.slice(1)]}),null);
 assert.equal(validateNativeVocalPlayOnce({...once,nativeVocalPlayOnce:undefined}),false);
});

import {localVocalPlacement} from "./native-local-vocal-geometry";
import {vocalIntensityPlacement} from "./native-vocal-intensity-geometry";
test("explicit once-only selection cannot silently acquire a conflicting nonlinear preparation even with no tail",()=>{
 const S=sr*60,F=sr*66,ratio=1.1;
 const voice={...plan.roles[0]!,preparedSourceFrames:S,preparedOutputFrames:F,durationRatio:ratio,
  passes:[{timelineStartFrame:0,durationFrames:F,sourceOffsetFrame:0,sourceDurationFrames:S,tempoMap:donorClipTempoMap(S/44.1,F/44.1,ratio)}]};
 const nativeRoles=(["drums","bass","other"] as const).map(role=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"l",stemChecksumSha256:role,preparedSourceFrames:F,preparedOutputFrames:F,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:F,sourceOffsetFrame:0,sourceDurationFrames:F,tempoMap:null}]}));
 const base={...plan,durationFrames:F,roles:[voice,...nativeRoles]};
 assert.ok(localVocalPlacement(base));assert.ok(vocalIntensityPlacement(base));
 const once=chooseNativeVocalPlayOnce(base);assert.ok(once);assert.ok(validateNativeVocalPlayOnce(once));
 assert.equal(localVocalPlacement(once),null);assert.equal(vocalIntensityPlacement(once),null);
});

import {recommendNativeVocalOutro} from "./native-vocal-ending-risk";
test("recommend the proven complete-vocal alternate only for an audible partial repeat, without changing the current plan",()=>{
 const nativeRoles= (["drums","bass","other"] as const).map(role=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"l",stemChecksumSha256:role,preparedSourceFrames:lead,preparedOutputFrames:lead,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null}]}));
 const base={...plan,roles:[plan.roles[0]!,...nativeRoles]},original=JSON.stringify(base);
 const voice=bank(false);
 assert.deepEqual(recommendNativeVocalOutro(base,voice),{kind:"audible-cut-in-partial-repeat",sourceCutFrame:cut,outroFrames:cut});
 assert.equal(JSON.stringify(base),original);
 assert.equal(recommendNativeVocalOutro(base,{...voice,stemChecksumSha256:"wrong"}),null);
 assert.equal(recommendNativeVocalOutro({...base,roles:[base.roles[0]!,{...nativeRoles[0]!,native:false},...nativeRoles.slice(1)]},voice),null);
 const quiet=bank(false);quiet.pcm.fill(0,(cut-4410)*2,(cut+4410)*2);
 assert.equal(recommendNativeVocalOutro(base,quiet),null);
 assert.equal(recommendNativeVocalOutro(chooseNativeVocalPlayOnce(base)!,voice),null);
});
test("Deep instrumental outro retains all five complete original lanes and refuses a dropped or moved named lane",()=>{
 const nativeRoles=(["drums","bass","other","guitar","piano"] as const).map(role=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"l",stemChecksumSha256:role,preparedSourceFrames:lead,preparedOutputFrames:lead,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null}]}));
 const base={...plan,nativeDeepBacking:true as const,roles:[plan.roles[0]!,...nativeRoles]};
 assert.deepEqual(recommendNativeVocalOutro(base,bank(false)),{kind:"audible-cut-in-partial-repeat",sourceCutFrame:cut,outroFrames:cut});
 const once=chooseNativeVocalPlayOnce(base);assert(once);assert(validateNativeVocalPlayOnce(once));assert.equal(once.roles.length,6);
 assert.equal(once.roles[0]!.passes.length,1);assert.deepEqual(once.roles.slice(1),nativeRoles);
 assert.equal(chooseNativeVocalPlayOnce({...base,roles:base.roles.filter(r=>r.role!=="piano")}),null);
 assert.equal(chooseNativeVocalPlayOnce({...base,roles:base.roles.map(r=>r.role==="guitar"?{...r,entryFrame:1}:r)}),null);
});

import {chooseNativeManualVocalCue,manualVocalCueFrames,validateNativeManualVocalCue} from "./native-manual-vocal-cue";
import {renderNativeRoleMix} from "./native-lead-role-render";
test("manual cue preserves a complete vocal and exact retained backing, including its repeat",()=>{
 const n=sr*4,voiceFrames=sr*6;
 const voice={...v,sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"1".repeat(64),preparedSourceFrames:voiceFrames,preparedOutputFrames:voiceFrames,passes:[pass(0,voiceFrames,voiceFrames)]};
 const backing=(["drums","bass","other"] as const).map((role,i)=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"b".repeat(64),stemChecksumSha256:String(i+2).repeat(64),
  preparedSourceFrames:n,preparedOutputFrames:n,durationRatio:1,pitchSemitones:0,entryFrame:0,
  passes:[{timelineStartFrame:0,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null},{timelineStartFrame:n,durationFrames:voiceFrames-n,sourceOffsetFrame:0,sourceDurationFrames:voiceFrames-n,tempoMap:null}]}));
 const base={leadSourceId:"lead",durationFrames:voiceFrames,masterBpm:90,roles:[voice,...backing]} as NativeRoleClockPlan;
 const next=chooseNativeManualVocalCue(base,125);assert(next);assert(validateNativeManualVocalCue(next));const delta=manualVocalCueFrames(125)!;
 assert.equal(next.durationFrames,voiceFrames+delta);
 assert.equal(next.roles[0]!.entryFrame,delta);assert.equal(next.roles[0]!.passes[0]!.sourceDurationFrames,voiceFrames);
 for(let i=1;i<4;i++){assert.deepEqual(next.roles[i]!.passes[0],base.roles[i]!.passes[0]);assert.equal(next.roles[i]!.passes[1]!.timelineStartFrame,n);assert.equal(next.roles[i]!.passes[1]!.durationFrames,voiceFrames+delta-n);}
 const s:NativeRolePcm={...bank(false),sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"1".repeat(64)};
 const a=renderNativeRoleTrack(base.roles[0]!,s,base.durationFrames),b=renderNativeRoleTrack(next.roles[0]!,s,next.durationFrames);
 assert.ok(b.slice(0,delta*2).every(x=>x===0));assert.deepEqual(b.slice(delta*2),a);
 for(const role of backing){
   const pcm=new Float32Array(n*2);for(let i=0;i<pcm.length;i++)pcm[i]=((i%113)-56)/1000;
   const s:NativeRolePcm={role:role.role,sourceId:role.sourceId,sourceChecksumSha256:role.sourceChecksumSha256,stemChecksumSha256:role.stemChecksumSha256,sampleRate:44100,pcm};
   const old=renderNativeRoleTrack(base.roles.find(r=>r.role===role.role)!,s,base.durationFrames);
   const moved=renderNativeRoleTrack(next.roles.find(r=>r.role===role.role)!,s,next.durationFrames);
   assert.deepEqual(moved.slice(0,n*2),old.slice(0,n*2));
   // A terminal prefix may grow, but the unchanged source loop begins at the same frame.
   assert.deepEqual(moved.slice(n*2,(voiceFrames-441)*2),old.slice(n*2,(voiceFrames-441)*2));
 }
 assert.equal(chooseNativeManualVocalCue(base,3000),null,"no new backing repeat may be introduced");
 assert.equal(chooseNativeManualVocalCue(base,-1),null);assert.equal(chooseNativeManualVocalCue(base,15001),null);
 assert.equal(validateNativeManualVocalCue({...next,nativeManualVocalCue:{entryMs:126,entryFrame:delta}}),false);
 assert.throws(()=>renderNativeRoleMix({...next,nativeManualVocalCue:{entryMs:126,entryFrame:delta}},[]),/Invalid manual vocal cue geometry/);
});

test("a manual cue on complete-vocal once preserves the original backing and refuses a cropped singer",()=>{
 const nativeRoles=(["drums","bass","other"] as const).map((role,i)=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"b".repeat(64),stemChecksumSha256:String(i+2).repeat(64),
 preparedSourceFrames:lead,preparedOutputFrames:lead,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null}]}));
 const base={...plan,roles:[plan.roles[0]!,...nativeRoles]};
 assert.equal(chooseNativeManualVocalCue(base,125),null,"a partial vocal repeat needs an explicitly selected once arrangement");
 const once=chooseNativeVocalPlayOnce(base)!;
 const moved=chooseNativeManualVocalCue(once,250);assert(moved);assert(validateNativeManualVocalCue(moved));
 assert.deepEqual(moved.roles.slice(1),once.roles.slice(1));assert.equal(moved.durationFrames,lead);
 assert.equal(moved.roles[0]!.passes[0]!.sourceDurationFrames,frames);
 assert.equal(chooseNativeManualVocalCue(once,3000),null);
 assert.equal(validateNativeManualVocalCue({...moved,roles:moved.roles.map(r=>r.role==="vocals"?{...r,entryFrame:r.entryFrame+1}:r)}),false);
 assert.equal(validateNativeManualVocalCue({...moved,nativeManualVocalCue:{entryMs:-1,entryFrame:null}} as unknown as NativeRoleClockPlan),false);
 assert.equal(validateNativeManualVocalCue({...moved,roles:moved.roles.map(r=>r.role==="bass"?{...r,sourceChecksumSha256:"other-source"}:r)}),false);
});
