import {test} from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {DRUM_ATTACK_RENDER_MODE,drumAttackProofAccepted,validateNativeDrumAttackPlan,fitNativeDrumAttackPreparation,type BoundDrumAttackProof} from "./native-drum-attack-proof";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {timeStretch,timeStretchDrumAttacks} from "../elastic";
const mk=(sourceId:string,bpm:number,frames:number):NativeRoleClock=>({sourceId,sourceChecksumSha256:(sourceId==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:150},(_,i)=>i*60000/bpm)});
function fixture(){
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"B",bass:"A",other:"A"},clocks:[mk("A",120,44100*60),mk("B",110,44100*50)]});assert(r.ok);
 const dr=r.plan.roles.find(p=>p.role==="drums")!;
 const q={count:12,beforeTimingP90Ms:6,afterTimingP90Ms:2,beforePeakP10Db:-4,afterPeakP10Db:-.3,beforeLost:1,afterLost:0,beforeOver:0,afterOver:0};
 const proof:BoundDrumAttackProof={version:DRUM_ATTACK_RENDER_MODE,sourceId:dr.sourceId,sourceChecksumSha256:dr.sourceChecksumSha256,stemChecksumSha256:dr.stemChecksumSha256,sourceFrames:dr.preparedSourceFrames,preparedFrames:dr.preparedOutputFrames,ratio:dr.durationRatio,quarters:[q,q,q,q],activeWindows:400,quietWindows:40,activeLevelDeltaP90Db:.6,stereoDeltaP90:.03,quietViolations:0};
 return {original:r.plan,proof,plan:{...r.plan,nativeDrumAttackProof:proof,roles:r.plan.roles.map(p=>p===dr?{...p,renderMode:DRUM_ATTACK_RENDER_MODE}:p)}};
}
test("proof requires whole-source improvement, independent quarter coverage, no collateral degradation",()=>{
 const {proof}=fixture();assert(drumAttackProofAccepted(proof));
 for(const p of [{...proof,quarters:proof.quarters.slice(0,3)},{...proof,quietViolations:1},{...proof,activeLevelDeltaP90Db:1.1},{...proof,stereoDeltaP90:.2},{...proof,quarters:proof.quarters.map(q=>({...q,afterTimingP90Ms:15}))},{...proof,quarters:proof.quarters.map(q=>({...q,afterLost:2}))},{...proof,preparedFrames:proof.preparedFrames+1}])assert.equal(drumAttackProofAccepted(p),false);
});
test("version requires exact selected drum identity: no proof, altered source or other roles cannot authorize it",()=>{
 const {plan,proof,original}=fixture();assert(validateNativeDrumAttackPlan(plan));
 assert(!validateNativeDrumAttackPlan(original));assert(!validateNativeDrumAttackPlan({...plan,nativeDrumAttackProof:undefined}));
 assert(!validateNativeDrumAttackPlan({...plan,nativeDrumAttackProof:{...proof,stemChecksumSha256:"f".repeat(64)}}));
 assert(!validateNativeDrumAttackPlan({...plan,roles:plan.roles.map(p=>p.role==="bass"?{...p,renderMode:DRUM_ATTACK_RENDER_MODE}:p)}));
 assert.equal(fitNativeDrumAttackPreparation(original,[]),original);
});
test("legacy prepared role is unchanged and explicit version uses only opted-in DSP",()=>{
 const s=Float32Array.from({length:44100*2},(_,i)=>Math.sin(i*.1)*.2),ratio=.93;
 assert.deepEqual(prepareWholeRoleSource(s,ratio,0),timeStretch(s,ratio,44100));
 assert.deepEqual(prepareWholeRoleSource(s,ratio,0,DRUM_ATTACK_RENDER_MODE),timeStretchDrumAttacks(s,ratio,44100));
 assert.throws(()=>prepareWholeRoleSource(s,ratio,2,DRUM_ATTACK_RENDER_MODE),/Invalid drum/);
});