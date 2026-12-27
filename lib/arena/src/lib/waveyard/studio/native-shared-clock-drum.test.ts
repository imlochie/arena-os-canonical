import test from "node:test";import assert from "node:assert/strict";
import {validateSharedClockDrumRestart,type SharedClockDrumRestart} from "./native-shared-clock-drum";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const frames=(s:number)=>Math.round(s*44100),ms=(f:number)=>f/44.1;
function fixture():NativeRoleClockPlan{
 const lead=frames(191.7),restart=frames(192),gap=restart-lead,oldEntry=frames(.1),entry=frames(.4),prepared=frames(235),duration=entry+prepared,tail=duration-restart;
 const sha="a".repeat(64),donorSha="b".repeat(64);
 const lane=(role:NativeRolePlacement["role"]):NativeRolePlacement=>{const native=role!=="drums";const f=native?lead:prepared;return {role,sourceId:native?"a":"b",sourceChecksumSha256:native?sha:donorSha,stemChecksumSha256:native?sha:donorSha,native,durationRatio:1,pitchSemitones:0,preparedSourceFrames:f,preparedOutputFrames:f,entryFrame:native?0:entry,passes:native?[{timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null},...(role==="vocals"?[]:[{timelineStartFrame:restart,durationFrames:tail,sourceOffsetFrame:0,sourceDurationFrames:tail,tempoMap:null}])]:[{timelineStartFrame:entry,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:prepared,tempoMap:donorClipTempoMap(ms(prepared),ms(prepared),1)}],...(role==="bass"||role==="other"?{nativeBackingRestartGapFrames:gap}:{})};};
 const q={rmsDb:-70,peakDb:-55},edge={tail:q,end20:q,end5:q,head:q,mode:"quiet-tail" as const};
 const rows=(after:boolean):SharedClockDrumRestart["after"]=>{const result:SharedClockDrumRestart["after"]=[],seam=ms(lead),base=after?ms(restart):seam,span=ms((after?entry:oldEntry)+prepared);
 for(const role of ["drums","other"] as const)for(const band of ["all","middle"] as const)for(const subdivision of [1,2] as const){
 for(let lo=4000;lo+16000<seam-2000;lo+=16000)result.push({role,band,subdivision,pass:0,startMs:lo,endMs:lo+16000,native:.2,incoming:.3,errorMs:after?10:subdivision===1?-200:30});
 for(let lo=base+4000;lo+12000<span;lo+=12000)result.push({role,band,subdivision,pass:1,startMs:lo,endMs:lo+12000,native:.2,incoming:.3,errorMs:after?10:0});
 }return result;};
 return {leadSourceId:"a",durationFrames:duration,masterBpm:120,roles:["vocals","drums","bass","other"].map(r=>lane(r as NativeRolePlacement["role"])),nativeSharedClockDrumRestart:{sourceBpm:120,leadFrames:lead,originalEntryFrame:oldEntry,entryFrame:entry,gapFrames:gap,restartFrame:restart,before:rows(false),after:rows(true),bassEdge:edge,otherEdge:edge}};
}
test("complete native first performance and exact shared restart validate",()=>assert(validateSharedClockDrumRestart(fixture())));
test("invalid phase proof, altered selected source, missing gap or clipped donor refuses",()=>{
 const edits=[(p:NativeRoleClockPlan)=>p.nativeSharedClockDrumRestart!.after[0]!.errorMs=100,(p:NativeRoleClockPlan)=>p.nativeSharedClockDrumRestart!.after.pop(),(p:NativeRoleClockPlan)=>p.nativeSharedClockDrumRestart!.before[0]!.errorMs=0,(p:NativeRoleClockPlan)=>p.roles[2]!.sourceChecksumSha256="c".repeat(64),(p:NativeRoleClockPlan)=>p.roles[3]!.nativeBackingRestartGapFrames=0,(p:NativeRoleClockPlan)=>p.roles[1]!.passes[0]!.sourceDurationFrames--,(p:NativeRoleClockPlan)=>p.nativeSharedClockDrumRestart!.bassEdge.head.rmsDb=-22];
 for(const edit of edits){const q=fixture();edit(q);assert.equal(validateSharedClockDrumRestart(q),false);}
});
