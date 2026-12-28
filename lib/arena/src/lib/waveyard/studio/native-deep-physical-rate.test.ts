import {test} from "node:test";import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {selectNativeDeepPhysicalRate,verifyNativeDeepPhysicalRatePlan,type DeepRateWitness} from "./native-deep-physical-rate";
const mk=(id:string,bpm:number,frames:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="lead"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),bass:"3".repeat(64),other:"4".repeat(64),guitar:"5".repeat(64),piano:"6".repeat(64)},frames,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:100},(_,i)=>i*60000/bpm)});
const lead=mk("lead",99.384,8734464),donor=mk("donor",107.666,8073216),previousRatio=donor.bpm/lead.bpm;
const witnesses:DeepRateWitness[]=[
 {sourceId:lead.sourceId,sourceChecksumSha256:lead.sourceChecksumSha256,drumChecksumSha256:lead.stemChecksums.drums!,sourceFrames:lead.frames,originalBpm:99.384,selectedBpm:lead.bpm,physicalBpm:199.99264,seedBpm:198.768,sourceStatus:"broadband-clock-supported",sourceBands:["low","middle","upper"],drumBands:["low","middle","upper"],selectedFamily:"same-octave"},
 {sourceId:donor.sourceId,sourceChecksumSha256:donor.sourceChecksumSha256,drumChecksumSha256:donor.stemChecksums.drums!,sourceFrames:donor.frames,originalBpm:161.499,selectedBpm:donor.bpm,physicalBpm:159.99902,seedBpm:161.499,sourceStatus:"frequency-corroborated-phase-ambiguous",sourceBands:["low"],drumBands:["low","middle"],selectedFamily:"unsupported-three-to-two"}
];
const selected={leadSourceId:lead.sourceId,roleSourceIds:{vocals:donor.sourceId,drums:lead.sourceId,bass:lead.sourceId,other:lead.sourceId},clocks:[lead,donor],nativeDeepBacking:true,extendForCompleteDonor:true};
test("corroborated frequency-only Deep rate preserves native backing and complete incoming voice without claiming phase",()=>{
 const legacy=planNativeRoleClock(selected);assert(legacy.ok);assert(Math.abs(legacy.plan.roles[0]!.durationRatio-previousRatio)<1e-8);
 const evidence=selectNativeDeepPhysicalRate({lead,donor,witnesses,previousRatio});assert(evidence);assert(Math.abs(evidence.durationRatio-.80002454)<1e-5);
 const fitted=planNativeRoleClock({...selected,nativeDeepPhysicalRate:evidence});assert(fitted.ok);assert.equal(fitted.plan.nativeDeepPhysicalRate?.phase,"unverified");assert.equal(fitted.plan.clockRefinement,undefined);
 const v=fitted.plan.roles.find(r=>r.role==="vocals")!;assert.equal(v.entryFrame,0);assert.equal(v.preparedSourceFrames,donor.frames);
 assert.equal(v.passes[0]!.sourceDurationFrames,donor.frames);assert.equal(v.durationRatio,evidence.durationRatio);
 for(const r of fitted.plan.roles.filter(r=>r.native)){assert.equal(r.durationRatio,1);assert.equal(r.preparedSourceFrames,lead.frames);assert.equal(r.passes[0]!.durationFrames,lead.frames);}
 assert(verifyNativeDeepPhysicalRatePlan(fitted.plan));assert(!verifyNativeDeepPhysicalRatePlan({...fitted.plan,roles:fitted.plan.roles.map(r=>r.role==="vocals"?{...r,entryFrame:100}:r)}));
 assert(!planNativeRoleClock({...selected,nativeDeepBacking:false,nativeDeepPhysicalRate:evidence}).ok);
});
test("mismatched sources, incomplete independent bands and same-family clocks refuse rate override",()=>{
 for(const patch of [{sourceChecksumSha256:"c".repeat(64)},{sourceFrames:donor.frames+1},{drumBands:["low"]},{sourceBands:["upper"]},{selectedFamily:"same-octave"}]){
  const altered=[witnesses[0]!,{...witnesses[1]!,...patch}] as DeepRateWitness[];
  assert.equal(selectNativeDeepPhysicalRate({lead,donor,witnesses:altered,previousRatio}),null);
 }
 assert.equal(selectNativeDeepPhysicalRate({lead,donor,witnesses:[witnesses[0]!],previousRatio}),null);
 assert.equal(selectNativeDeepPhysicalRate({lead,donor,witnesses,previousRatio:.8}),null);
 const evidence=selectNativeDeepPhysicalRate({lead,donor,witnesses,previousRatio});assert(evidence);
 assert(!planNativeRoleClock({...selected,nativeDeepPhysicalRate:{...evidence,durationRatio:1}}).ok);
});
