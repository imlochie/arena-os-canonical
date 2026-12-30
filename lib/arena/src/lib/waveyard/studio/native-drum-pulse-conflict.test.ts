import test from "node:test";
import assert from "node:assert/strict";
import {describeNativeDrumPulseConflict,eligibleNativeDrumPulseConflict} from "./native-drum-pulse-conflict";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

const R=44100,frames=160*R,h=(x:string)=>x.repeat(64);
const clock=(sourceId:string, checksum:string, drum:string, bpm:number):NativeRoleClock=>({sourceId,sourceChecksumSha256:h(checksum),stemChecksums:{drums:h(drum)},frames,sampleRate:R,bpm,confidence:.9,beatGridMs:[]});
const lead=clock("lead","a","b",80),donor=clock("donor","c","d",100);
const placement=(role:NativeRolePlacement["role"],native:boolean):NativeRolePlacement=>({role,native,sourceId:native?lead.sourceId:donor.sourceId,
 sourceChecksumSha256:native?lead.sourceChecksumSha256:donor.sourceChecksumSha256,stemChecksumSha256:native?h("e"):h("d"),preparedSourceFrames:frames,
 preparedOutputFrames:native?frames:Math.round(frames*1.25),durationRatio:native?1:1.25,pitchSemitones:0,entryFrame:0,passes:[]});
const plan:NativeRoleClockPlan={leadSourceId:lead.sourceId,masterBpm:lead.bpm,durationFrames:Math.round(frames*1.25),roles:[placement("vocals",true),placement("bass",true),placement("other",true),placement("drums",false)]};
// Diagnostic periodic noise-amplitude calibration, not musical material.
// Sharp periodic pulses expose both the beat and its doubled harmonic.
function pulses(bpm:number,phaseJump=false,isolated=false){
 const pcm=new Float32Array(frames*2),period=60/bpm;
 for(let i=0;i<frames;i++){
  const t=i/R+(phaseJump&&i>frames/2?period*.37:0),n=Math.floor(t/period),age=t-n*period;
  const level=Math.exp(-age*75);
  const sample=level*(isolated?(.17*Math.sin(i*.075)+.075*Math.sin(i*.297)):(.13*Math.sin(i*.061)+.09*Math.sin(i*.213)+.07*Math.sin(i*.491)));
  pcm[2*i]=pcm[2*i+1]=sample;
 }
 return pcm;
}
const a=pulses(120),b=pulses(100);
const drum=(c:NativeRoleClock,pcm:Float32Array):NativeRolePcm=>({sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:c.stemChecksums.drums!,role:"drums",sampleRate:R,pcm});
const input={plan,lead,donor,leadOriginal:a,donorOriginal:b,leadDrums:drum(lead,pulses(120,false,true)),donorDrums:drum(donor,pulses(100,false,true))};

test("coarse-only selected drum mismatch requires corroborated physical evidence without changing the original plan",()=>{
 const before=JSON.stringify(plan);assert(eligibleNativeDrumPulseConflict(plan));
 const result=describeNativeDrumPulseConflict(input);assert(result);
 assert.equal(result.lead.factor,1.5);assert.equal(result.donor.factor,1);
 assert(Math.abs(result.lead.bpm-120)<.12);assert(Math.abs(result.donor.bpm-100)<.12);
 assert(Math.abs(result.physicalRatio-100/120)<.005);assert.equal(result.proposedRatio,1.25);
 assert.equal(JSON.stringify(plan),before);
 assert.equal(result.leadDrumChecksum,lead.stemChecksums.drums);assert.equal(result.donorDrumChecksum,donor.stemChecksums.drums);
});
test("geometry-ineligible, untrusted source and existing rhythmic witness never create a refusal",()=>{
 for(const patch of [{clockRefinement:{}},{crossPulse:{}},{nativeDrumPhysicalClock:{}},{nativeTripletDrumClock:{}},{nativeSharedClockDrumRestart:{}},{nativeMeterAlias:{}},{nativeVariableDrumProof:{}},{nativeRepeatedDrumPocket:{}},{nativeDrumEntry:{}},{nativeStructuredRhythm:{}},{nativeCoherentRhythm:{}}]){
  const p={...plan,...patch} as NativeRoleClockPlan;assert.equal(eligibleNativeDrumPulseConflict(p),false);assert.equal(describeNativeDrumPulseConflict({...input,plan:p}),null);
 }
 for(const r of [1,.92,1.08]){
  const p={...plan,roles:plan.roles.map(role=>role.native?role:{...role,durationRatio:r})};assert.equal(eligibleNativeDrumPulseConflict(p),false);
 }
 const changed={...input,donorDrums:{...input.donorDrums,stemChecksumSha256:h("f")}};
 assert.equal(describeNativeDrumPulseConflict(changed),null);
 assert.equal(describeNativeDrumPulseConflict({...input,leadDrums:{...input.leadDrums,stemChecksumSha256:h("f")}}),null);
 assert.equal(describeNativeDrumPulseConflict({...input,lead:{...lead,confidence:NaN}}),null);
 assert.equal(describeNativeDrumPulseConflict({...input,leadOriginal:new Float32Array(1)}),null);
 assert.equal(describeNativeDrumPulseConflict({...input,lead:{...lead,confidence:.69}}),null);
 assert.equal(describeNativeDrumPulseConflict({...input,donorDrums:{...input.donorDrums,sourceChecksumSha256:h("f")}}),null);
});
test("unproven alternate source family and contradictory isolated drums remain non-refusing",()=>{
 assert.equal(describeNativeDrumPulseConflict({...input,leadOriginal:pulses(120,true)}),null);
 assert.equal(describeNativeDrumPulseConflict({...input,leadDrums:drum(lead,pulses(80))}),null);
});
