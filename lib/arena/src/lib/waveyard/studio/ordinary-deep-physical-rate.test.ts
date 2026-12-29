import {test} from "node:test";
import assert from "node:assert/strict";
import {planMashup,compareMashupAlignmentCandidates,type MashupSourceProfile} from "./mashup";
import {selectNativeDeepPhysicalRate,type DeepRateWitness} from "./native-deep-physical-rate";
import type {NativeRoleClock} from "./native-lead-role-clock";
import type {OrdinaryDeepPhysicalRateDecision} from "./ordinary-deep-physical-rate";

const clock=(sourceId:string,bpm:number,frames:number):NativeRoleClock=>({
 sourceId,sourceChecksumSha256:(sourceId==="lead"?"a":"b").repeat(64),stemChecksums:{drums:(sourceId==="lead"?"c":"d").repeat(64)},frames,sampleRate:44100,bpm,confidence:.92,
 beatGridMs:Array.from({length:Math.floor(frames/44.1*bpm/60000)},(_,i)=>i*60000/bpm),
});
const lead=clock("lead",129.199,8796254),donor=clock("donor",107.666,8073216);
const profile=(c:NativeRoleClock,role:MashupSourceProfile["role"]):MashupSourceProfile=>({
 role,sourceAssetId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,bpm:c.bpm,bpmConfidence:.95,
 musicalKey:null,beatGridMs:[...c.beatGridMs],beatConfidence:.95,beatGridAlignmentConfidence:.95,
 durationMs:Math.round(c.frames/44.1),sections:[],
});
const voice=profile(donor,"vocals"),bed=profile(lead,"instrumental");
const witnesses:DeepRateWitness[]=[
 {sourceId:lead.sourceId,sourceChecksumSha256:lead.sourceChecksumSha256,drumChecksumSha256:lead.stemChecksums.drums!,sourceFrames:lead.frames,originalBpm:129.199,selectedBpm:lead.bpm,physicalBpm:259.98004,seedBpm:258.398,sourceStatus:"broadband-clock-supported",sourceBands:["low","middle","upper"],drumBands:["low","middle","upper"],selectedFamily:"same-octave"},
 {sourceId:donor.sourceId,sourceChecksumSha256:donor.sourceChecksumSha256,drumChecksumSha256:donor.stemChecksums.drums!,sourceFrames:donor.frames,originalBpm:161.499,selectedBpm:donor.bpm,physicalBpm:159.98902,seedBpm:161.499,sourceStatus:"frequency-corroborated-phase-ambiguous",sourceBands:["low"],drumBands:["low","middle"],selectedFamily:"unsupported-three-to-two"},
];
const baseline=planMashup(voice,bed,{strategy:"full-length",jointTempo:false});
assert(baseline.ok);
const proof=selectNativeDeepPhysicalRate({lead,donor,witnesses,previousRatio:baseline.plan.vocalsStretchRatio});assert(proof);
const physical:OrdinaryDeepPhysicalRateDecision={proof,lead,donor};
test("ordinary Full Length uses the same exact frequency decision as native without reusing rejected donor phase",()=>{
 const plan=planMashup(voice,bed,{strategy:"full-length",jointTempo:false,ordinaryDeepPhysicalRate:physical,allowMeasuredVocalRateCenter:true});
 assert(plan.ok);assert.equal(plan.plan.ordinaryDeepPhysicalRate?.phase,"unverified");
 assert(Math.abs(plan.plan.vocalsStretchRatio-1.23077925)<.00001);
 assert.equal(plan.plan.masterBpm,lead.bpm);assert.equal(plan.plan.bedStretchRatio,undefined);
 assert.equal(plan.plan.backingLoopMs,bed.durationMs);
 assert.equal(plan.plan.segments.length,1);
 assert.equal(plan.plan.segments[0]?.vocalsFromMs,0);assert.equal(plan.plan.segments[0]?.vocalsToMs,voice.durationMs);
 assert.equal(plan.plan.segments[0]?.localTempoMap,undefined);
 assert.equal(plan.plan.phrasePocket,undefined);
 assert(plan.plan.warnings.some(x=>x.includes("phase")&&x.includes("not established")));
 assert.equal(plan.plan.durationMs,plan.plan.segments[0]?.mashupEndMs);
 assert(Math.abs((plan.plan.segments[0]!.mashupEndMs-plan.plan.segments[0]!.mashupStartMs)-voice.durationMs*proof.durationRatio)<1);
 const candidates=compareMashupAlignmentCandidates(voice,bed,{fullLength:{vocals:voice,bed},ordinaryDeepPhysicalRate:physical,allowMeasuredVocalRateCenter:true});
 assert.deepEqual(candidates.find(x=>x.id==="full-length")?.plan,plan.plan);
 assert(candidates.filter(x=>x.id!=="full-length").every(x=>!x.plan?.ordinaryDeepPhysicalRate));
});
test("ordinary rate refuses wrong source, donor drum bank, duration, family, and forged ratios",()=>{
 const bad:OrdinaryDeepPhysicalRateDecision[]=[
  {...physical,proof:{...proof,durationRatio:1.1}},
  {...physical,donor:{...donor,stemChecksums:{drums:"f".repeat(64)}}},
  {...physical,lead:{...lead,frames:lead.frames+441}},
  {...physical,proof:{...proof,donor:{...proof.donor,selectedFamily:"same-octave"}}},
  {...physical,proof:{...proof,previousRatio:.65}},
 ];
 for(const item of bad){
  const out=planMashup(voice,bed,{strategy:"full-length",jointTempo:false,ordinaryDeepPhysicalRate:item});
  assert(out.ok);assert.equal(out.plan.ordinaryDeepPhysicalRate,undefined);assert.equal(out.plan.vocalsStretchRatio,baseline.plan.vocalsStretchRatio);
 }
 const different=planMashup({...voice,sourceChecksumSha256:"f".repeat(64)},bed,{strategy:"full-length",jointTempo:false,ordinaryDeepPhysicalRate:physical});
 assert(different.ok);assert.equal(different.plan.ordinaryDeepPhysicalRate,undefined);
 const altered=planMashup(voice,{...bed,tempoEvidenceScope:"retained-backing"},{strategy:"full-length",jointTempo:false,ordinaryDeepPhysicalRate:physical});
 assert(altered.ok);assert.equal(altered.plan.ordinaryDeepPhysicalRate,undefined);
});
