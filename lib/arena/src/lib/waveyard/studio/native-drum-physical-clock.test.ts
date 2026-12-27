import assert from "node:assert/strict";
import test from "node:test";
import {measurePhysicalDrumRestartEdge,validatePhysicalDrumClockPlan,type NativeDrumPhysicalClockEvidence} from "./native-drum-physical-clock";
import {type NativeRoleClockPlan,type NativeRolePlacement} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
const pcm=()=>new Float32Array(44100*2);
test("complete quiet or terminal-decay edge is evidence; active head/abrupt end are not",()=>{
 const q=pcm();assert.equal(measurePhysicalDrumRestartEdge(q)?.mode,"quiet-tail");
 const fade=pcm();fade.fill(.008,fade.length-8820,fade.length-1764);fade.fill(.0007,fade.length-1764);
 const e=measurePhysicalDrumRestartEdge(fade);assert.equal(e?.mode,"verified-terminal-decay");assert(e!.tail.rmsDb-e!.end20.rmsDb>15);
 const loud=fade.slice();loud.fill(.03,loud.length-1764);assert.equal(measurePhysicalDrumRestartEdge(loud),null);
 const head=fade.slice();head.fill(.03,0,8820);assert.equal(measurePhysicalDrumRestartEdge(head),null);
 const boundary=fade.slice();boundary[boundary.length-1]=NaN;assert.equal(measurePhysicalDrumRestartEdge(boundary),null);
});
const checksum="a".repeat(64);
function fixture(){
 const leadFrames=10429440,donorFrames=12736512,bpm=100.83634,ratio=103.00182/bpm,entry=2424,prepared=Math.round(donorFrames*ratio),duration=entry+prepared,period=60000/bpm;
 const restart=Math.round(Math.ceil(leadFrames/44.1/(2*period))*2*period*44.1),gap=restart-leadFrames;
 const edge=measurePhysicalDrumRestartEdge(pcm())!;
 const row={fullErrorMs:10,doubleErrorMs:5,nativeFullStrength:.2,nativeDoubleStrength:.3,donorFullStrength:.2,donorDoubleStrength:.3,bassHalfStrength:.2};
 const evidence:NativeDrumPhysicalClockEvidence={nominalLeadBpm:101.333,nominalDonorBpm:103.359,leadBpm:bpm,donorBpm:103.00182,durationRatio:ratio,entryFrame:entry,preparedFrames:prepared,
  before:{quarters:Array.from({length:4},()=>({...row,fullErrorMs:100})),seams:[row,row]},after:{quarters:[row,row,row,row],seams:[row,row]},
  backingRestart:{restartFrame:restart,gapFrames:gap,tailBass:edge,tailOther:edge}};
 const roles=(["vocals","drums","bass","other"] as const).map((role):NativeRolePlacement=>{
  const native=role!=="drums",f=native?leadFrames:donorFrames;
  return {role,sourceId:native?"a":"b",sourceChecksumSha256:checksum,stemChecksumSha256:checksum,preparedSourceFrames:f,preparedOutputFrames:native?f:prepared,native,durationRatio:native?1:ratio,pitchSemitones:0,entryFrame:native?0:entry,
   ...(native&&role!=="vocals"?{nativeBackingRestartGapFrames:gap}:{}),
   passes:native?[{timelineStartFrame:0,durationFrames:f,sourceOffsetFrame:0,sourceDurationFrames:f,tempoMap:null},...(role==="vocals"?[]:[{timelineStartFrame:restart,durationFrames:duration-restart,sourceOffsetFrame:0,sourceDurationFrames:duration-restart,tempoMap:null}])]:
    [{timelineStartFrame:entry,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:f,tempoMap:donorClipTempoMap(f/44.1,prepared/44.1,ratio)}]};
 });
 return {leadSourceId:"a",durationFrames:duration,masterBpm:bpm,roles,nativeDrumPhysicalClock:evidence} satisfies NativeRoleClockPlan;
}
test("physical drum evidence binds unshifted singer, exact donor and coherent complete backing restart",()=>{
 const p=fixture();assert(validatePhysicalDrumClockPlan(p));const muts=[(q:NativeRoleClockPlan)=>q.roles[0]!.nativeBackingRestartGapFrames=1,(q:NativeRoleClockPlan)=>q.roles[1]!.entryFrame++, (q:NativeRoleClockPlan)=>q.roles[2]!.passes[1]!.timelineStartFrame++,(q:NativeRoleClockPlan)=>q.nativeDrumPhysicalClock!.after.quarters[0]!.fullErrorMs=80];
 for(const mutate of muts){const q=structuredClone(p);mutate(q);assert.equal(validatePhysicalDrumClockPlan(q),false);}
});
