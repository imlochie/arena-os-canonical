import test from "node:test";
import assert from "node:assert/strict";
import {verifyNativeVocalPhase} from "./native-vocal-phase-proof";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
const f=(ms:number)=>Math.round(ms*44.1);
const clock=(id:string,duration:number,phase:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="lead"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),other:"3".repeat(64),drums:"4".repeat(64)},frames:f(duration),sampleRate:44100,bpm:120,confidence:.95,bpmCandidates:[120,60,240],beatGridMs:Array.from({length:Math.floor(duration/500)-1},(_,i)=>i*500+phase)});
function fixture(){
 const clocks=[clock("lead",200000,250),clock("donor",100000,0)];
 const roleSourceIds={vocals:"donor",bass:"lead",other:"lead",drums:"lead"} as const;
 const create=(entry:number)=>{const result=planNativeRoleClock({leadSourceId:"lead",roleSourceIds,clocks,groupEntryMs:entry,extendForCompleteDonor:true});assert.ok(result.ok);return result.plan};
 const baseline=create(0),candidate=create(250);
 // The ratio is exact here; supply the same verified clock identity a real
 // recovered result would have. Test geometry only, not detector inference.
 const refine=(c:NativeRoleClock)=>{const r=refineVerifiedNativeClock({...c,durationMs:c.frames/44.1});assert.ok(r);return r};
 const refinement={lead:refine(clocks[0]!),donor:refine(clocks[1]!),durationRatio:1,estimatedDriftMs:0};
 baseline.clockRefinement=refinement;candidate.clockRefinement=refinement;
 // Ignore only unmeasured file edges; two beats have no observed target prior
 // to the first native measured beat or after the last.
 const safe=(g:readonly number[])=>g.filter(t=>t>=500&&t<99000);
 clocks[1]!.beatGridMs=safe(clocks[1]!.beatGridMs);
 const voicedAttacksMs=Array.from({length:196},(_,i)=>i*500+620).filter(t=>t<98500);
 return {baseline,candidate,clocks,voicedAttacksMs,protectedVocalMs:voicedAttacksMs};
}
test("a verified common phase move preserves syncopated attacks in both passes",()=>{
 const input=fixture();const proof=verifyNativeVocalPhase(input);assert.ok(proof);assert.equal(proof.passes.length,2);assert.ok(proof.passes.every(p=>p.attacks.every(q=>q.afterMeanMs<1)));
});
test("a bad repeat, lost protected tail, insufficient attacks and changed native bed each abstain",()=>{
 const i=fixture();const candidate=structuredClone(i.candidate),voice=candidate.roles.find(r=>r.role==="vocals")!;
 voice.passes[1]!.timelineStartFrame-=f(150);
 assert.equal(verifyNativeVocalPhase({...i,candidate}),null);
 assert.equal(verifyNativeVocalPhase({...i,protectedVocalMs:[...i.protectedVocalMs,99800]}),null);
 assert.equal(verifyNativeVocalPhase({...i,voicedAttacksMs:i.voicedAttacksMs.slice(0,20)}),null);
 const altered=structuredClone(i.candidate);altered.roles.find(r=>r.role==="vocals")!.passes[0]!.tempoMap!.points[1]!.outputMs+=5;
 assert.equal(verifyNativeVocalPhase({...i,candidate:altered}),null);
 const changed=structuredClone(i.candidate);changed.roles.find(r=>r.role==="bass")!.entryFrame=1;
 assert.equal(verifyNativeVocalPhase({...i,candidate:changed}),null);
});
