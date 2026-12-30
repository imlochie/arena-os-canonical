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
import {DRUM_SELECTIVE_HIGH_ATTACK_MODE} from "./native-drum-attack-proof";
import {prepareSelectiveHighDrumAttacks} from "./drum-selective-high-attack-render";
test("selective high attack version binds a longer complete drum to intact native accompaniment and its independent stereo guard",()=>{
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"B",bass:"A",other:"A"},extendForCompleteDonor:true,groupEntryMs:0,clocks:[mk("A",100,44100*60),mk("B",110,44100*65)]});assert(r.ok);
 const plan=r.plan,dr=plan.roles.find(x=>x.role==="drums")!;
 const q={count:12,beforeTimingP90Ms:8,afterTimingP90Ms:2,beforePeakP10Db:-2,afterPeakP10Db:-.5,beforeLost:0,afterLost:0,beforeOver:0,afterOver:0};
 const row={source:12,beforeMatched:12,afterMatched:12,lostPreviouslyMatched:0,beforeTimingP90Ms:9,afterTimingP90Ms:8,beforeTextureP10:.95,afterTextureP10:.95,beforeBandLevelErrorP90Db:1,afterBandLevelErrorP90Db:1};
 const bandClock=[0,1].map(()=>({bandRows:(["low","low-mid","mid","high"] as const).map(band=>({band,quarters:[row,row,row,row]})),rapidRows:[]}));
 const proof:BoundDrumAttackProof={version:DRUM_SELECTIVE_HIGH_ATTACK_MODE,sourceId:dr.sourceId,sourceChecksumSha256:dr.sourceChecksumSha256,stemChecksumSha256:dr.stemChecksumSha256,sourceFrames:dr.preparedSourceFrames,preparedFrames:dr.preparedOutputFrames,ratio:dr.durationRatio,quarters:[q,q,q,q],activeWindows:400,quietWindows:40,activeLevelDeltaP90Db:.2,stereoDeltaP90:.01,quietViolations:0,selectivePatchCount:32,bandClock} as BoundDrumAttackProof;
 const valid={...plan,nativeDrumAttackProof:proof,roles:plan.roles.map(x=>x===dr?{...x,renderMode:DRUM_SELECTIVE_HIGH_ATTACK_MODE}:x)};
 assert(validateNativeDrumAttackPlan(valid));
 assert(!validateNativeDrumAttackPlan({...valid,nativeDrumAttackProof:{...proof,bandClock:null}}));
 assert(!validateNativeDrumAttackPlan({...valid,nativeDrumAttackProof:{...proof,selectivePatchCount:23}}));
 assert(!validateNativeDrumAttackPlan({...valid,nativeDrumAttackProof:{...proof,bandClock:[{},{}] as never}}));
 const broken=structuredClone(valid);broken.roles.find(x=>x.role==="bass")!.passes[1]!.sourceOffsetFrame=1;assert(!validateNativeDrumAttackPlan(broken));
 const moved=structuredClone(valid);const points=moved.roles.find(x=>x.role==="drums")!.passes[0]!.tempoMap!.points;points[1]!.outputMs+=30;assert(!validateNativeDrumAttackPlan(moved));
 assert(!validateNativeDrumAttackPlan({...valid,groupBalance:{status:"unchanged",appliedDifferenceDb:0,volume:{vocals:1,drums:.9,bass:1,other:1}} as never}));
});
test("selective high attack preparation preserves bytes outside bounded source-selected patches and has a distinct render version",()=>{
 const n=44100*45,s=new Float32Array(n*2);
 for(let i=44100/2;i<n-4410;i+=44100/2)for(let t=0;t<2205;t++){const x=.3*Math.exp(-t/350)*Math.sin(t*.7);s[2*(i+t)]=x;s[2*(i+t)+1]=x*.8;}
 const ratio=1.12,old=timeStretch(s,ratio,44100),r=prepareSelectiveHighDrumAttacks(s,ratio,old);
 assert.equal(r.pcm.length,old.length);assert.ok(r.patches.length>0);let cursor=0;
 for(const p of r.patches){assert(p.begin>=cursor);assert.deepEqual(r.pcm.subarray(cursor*2,p.begin*2),old.subarray(cursor*2,p.begin*2));cursor=p.end;}
 assert.deepEqual(r.pcm.subarray(cursor*2),old.subarray(cursor*2));
 assert.deepEqual(prepareWholeRoleSource(s,ratio,0,DRUM_SELECTIVE_HIGH_ATTACK_MODE),r.pcm);
 assert.throws(()=>prepareWholeRoleSource(s,ratio,1,DRUM_SELECTIVE_HIGH_ATTACK_MODE),/Invalid selective high drum/);
});
