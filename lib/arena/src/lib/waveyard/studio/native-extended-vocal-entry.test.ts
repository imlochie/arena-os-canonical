import test from "node:test";
import assert from "node:assert/strict";
import {proposeExtendedVocalEntry} from "./native-extended-vocal-entry";
import {validateNativeExtendedVocalEntry} from "./native-extended-vocal-entry-geometry";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
const f=(ms:number)=>Math.round(ms*44.1);
const clock=(id:string,duration:number,phase:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="lead"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),other:"3".repeat(64),drums:"4".repeat(64)},frames:f(duration),sampleRate:44100,bpm:120,confidence:.95,bpmCandidates:[120,60,240],beatGridMs:Array.from({length:Math.floor(duration/500)-1},(_,i)=>i*500+phase)});
function fixture(){
 const lead=clock("lead",100000,200),donor=clock("donor",150000,0),clocks=[lead,donor];
 const result=planNativeRoleClock({leadSourceId:"lead",roleSourceIds:{vocals:"donor",bass:"lead",other:"lead",drums:"lead"},clocks,groupEntryMs:0,extendForCompleteDonor:true});assert(result.ok);
 const refine=(c:NativeRoleClock)=>{const r=refineVerifiedNativeClock({...c,durationMs:c.frames/44.1});assert(r);return r};
 result.plan.clockRefinement={lead:refine(lead),donor:refine(donor),durationRatio:1,estimatedDriftMs:0};
 const voicedAttacksMs=Array.from({length:298},(_,i)=>i*500+625).filter(t=>t<149000);
 return {plan:result.plan,clocks,voicedAttacksMs};
}
test("coarse phase candidate extends the complete vocal and all native backing without changing source timing",()=>{
 const i=fixture(),r=proposeExtendedVocalEntry(i);assert(r);
 assert.equal(r.evidence.entryFrames,f(200));assert.equal(r.plan.durationFrames,i.plan.durationFrames+f(200));
 const old=i.plan.roles.find(r=>r.role==="vocals")!,v=r.plan.roles.find(r=>r.role==="vocals")!;
 assert.equal(v.passes[0]!.sourceDurationFrames,old.preparedSourceFrames);assert.deepEqual(v.passes[0]!.tempoMap,old.passes[0]!.tempoMap);
 assert.equal(v.passes[0]!.timelineStartFrame,f(200));assert(r.evidence.attacks.every(q=>q.afterMeanMs<1));
 for(const bed of r.plan.roles.filter(r=>r.native)){const orig=i.plan.roles.find(x=>x.role===bed.role)!;assert.deepEqual(bed.passes[0],orig.passes[0]);assert.equal(bed.passes[1]!.timelineStartFrame,orig.passes[1]!.timelineStartFrame);assert.equal(bed.passes[1]!.durationFrames,orig.passes[1]!.durationFrames+f(200));}
});
test("held-out disagreement, tampered source, already selected entry and sparse attacks abstain",()=>{
 const i=fixture(),clocks=structuredClone(i.clocks);clocks[1]!.beatGridMs=clocks[1]!.beatGridMs.map(t=>t>=37500&&t<75000?t+200:t);
 assert.equal(proposeExtendedVocalEntry({...i,clocks}),null);
 const altered=structuredClone(i.plan);altered.roles.find(r=>r.role==="bass")!.stemChecksumSha256="f".repeat(64);
 assert.equal(proposeExtendedVocalEntry({...i,plan:altered}),null);
 assert.equal(proposeExtendedVocalEntry({...i,voicedAttacksMs:i.voicedAttacksMs.slice(0,10)}),null);
 const r=proposeExtendedVocalEntry(i);assert(r);assert.equal(proposeExtendedVocalEntry({...i,plan:r.plan}),null);
});
test("saved proof binds exact source, timing geometry and every quarter",()=>{
 const i=fixture(),r=proposeExtendedVocalEntry(i);assert(r);
 const saved={...r.plan,nativeExtendedVocalEntry:r.evidence};assert(validateNativeExtendedVocalEntry(saved));
 const bad=structuredClone(saved);bad.nativeExtendedVocalEntry!.attacks[2]!.afterP90Ms=499;
 assert(!validateNativeExtendedVocalEntry(bad));
 const bad2=structuredClone(saved);bad2.roles.find(r=>r.role==="vocals")!.entryFrame++;
 assert(!validateNativeExtendedVocalEntry(bad2));
 const bad3=structuredClone(saved);bad3.nativeExtendedVocalEntry!.donorVocalChecksumSha256="f".repeat(64);
 assert(!validateNativeExtendedVocalEntry(bad3));
});