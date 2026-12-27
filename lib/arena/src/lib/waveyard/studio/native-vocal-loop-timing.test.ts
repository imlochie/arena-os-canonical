import test from "node:test";import assert from "node:assert/strict";
import {matchPreparedVocalAttacks,proposeNativeVocalLoopTiming,quietNativeVocalLoopJoin} from "./native-vocal-loop-timing";
import {validateNativeVocalLoopTiming} from "./native-vocal-loop-timing-geometry";
import {refineSelectedNativeRatio} from "./native-clock-refinement";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
const frame=(ms:number)=>Math.round(ms*44.1);
const leadFrames=frame(167900),donorFrames=frame(221000),grid=(n:number,period:number,first:number)=>Array.from({length:Math.floor((n/44.1-first)/period)+1},(_,i)=>Math.round(first+i*period));
const l:NativeRoleClock={sourceId:"l",sourceChecksumSha256:"lead",stemChecksums:{drums:"d",bass:"b",other:"o"},frames:leadFrames,sampleRate:44100,bpm:90,confidence:.9,beatGridMs:grid(leadFrames,60000/90,259)};
const d:NativeRoleClock={sourceId:"v",sourceChecksumSha256:"donor",stemChecksums:{vocals:"v"},frames:donorFrames,sampleRate:44100,bpm:92.25,confidence:.9,beatGridMs:grid(donorFrames,60000/92.3,87)};
const ref=refineSelectedNativeRatio({lead:{...l,durationMs:l.frames/44.1},donor:{...d,durationMs:d.frames/44.1},usualRatio:92.25/90})!;
const ratio=ref.durationRatio,prepared= Math.round(donorFrames*ratio),entry=frame(259),duration=entry+prepared;
const n=(start:number,len:number)=>({timelineStartFrame:start,durationFrames:len,sourceOffsetFrame:0,sourceDurationFrames:len,tempoMap:null});
const plan={leadSourceId:"l",durationFrames:duration,masterBpm:ref.lead.bpm,clockRefinement:ref,roles:[
 {role:"vocals",sourceId:"v",sourceChecksumSha256:"donor",stemChecksumSha256:"v",preparedSourceFrames:donorFrames,preparedOutputFrames:prepared,native:false,durationRatio:ratio,pitchSemitones:0,entryFrame:entry,passes:[{timelineStartFrame:entry,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:donorFrames,tempoMap:donorClipTempoMap(donorFrames/44.1,prepared/44.1,ratio)}]},
 ...["drums","bass","other"].map((role,i)=>({role,sourceId:"l",sourceChecksumSha256:"lead",stemChecksumSha256:["d","b","o"][i],preparedSourceFrames:leadFrames,preparedOutputFrames:leadFrames,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[n(0,leadFrames),n(leadFrames,duration-leadFrames)]}))
]} as NativeRoleClockPlan;
const seam=leadFrames/44.1;
const attacks=d.beatGridMs.map(t=>t+110).filter(t=>t<donorFrames/44.1&&Math.abs(t*ratio+170-seam-50)>200);
test("joint vocal entry and backing loop correction preserves first performances with corroborated source and actual prepared attacks",()=>{
 const next=proposeNativeVocalLoopTiming({plan,clocks:[l,d],voicedAttacksMs:attacks,preparedAttacksMs:attacks.map(t=>t*ratio+3)});
 assert.ok(next);assert.ok(validateNativeVocalLoopTiming(next));assert.ok(next.nativeVocalBackingTiming!.gapFrames>0);
 assert.ok(next.roles[0]!.entryFrame<plan.roles[0]!.entryFrame);assert.equal(next.roles[0]!.passes[0]!.sourceDurationFrames,donorFrames);
 for(const r of next.roles.slice(1))assert.deepEqual(r.passes[0],plan.roles.find(x=>x.role===r.role)!.passes[0]);
});
test("unverified prepared timing and ambiguous or active edge material abstain",()=>{
 assert.equal(proposeNativeVocalLoopTiming({plan,clocks:[l,d],voicedAttacksMs:attacks,preparedAttacksMs:attacks.map(t=>t*ratio+100)}),null);
 const quiet=new Float32Array(44100*2);assert.equal(quietNativeVocalLoopJoin(quiet),true);quiet[10]=.2;assert.equal(quietNativeVocalLoopJoin(quiet),false);
 assert.equal(matchPreparedVocalAttacks([100,130],[120],1).size,1);
});

test("proof rejects stale entry, incomplete backing restart and a poor held-out prepared phase",()=>{
 const next=proposeNativeVocalLoopTiming({plan,clocks:[l,d],voicedAttacksMs:attacks,preparedAttacksMs:attacks.map(t=>t*ratio+3)})!;
 assert.ok(validateNativeVocalLoopTiming(next));
 assert.equal(validateNativeVocalLoopTiming({...next,nativeVocalBackingTiming:{...next.nativeVocalBackingTiming!,entryFrame:next.nativeVocalBackingTiming!.entryFrame+1}}),false);
 assert.equal(validateNativeVocalLoopTiming({...next,roles:next.roles.map(r=>r.role==="bass"?{...r,nativeBackingRestartGapFrames:0}:r)}),false);
 const proof=next.nativeVocalBackingTiming!,q=proof.preparedAttacks.quarters.map((r,i)=>i===3?{...r,afterMeanMs:90}:r);
 assert.equal(validateNativeVocalLoopTiming({...next,nativeVocalBackingTiming:{...proof,preparedAttacks:{...proof.preparedAttacks,quarters:q}}}),false);
});
