import test from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {proposeNativeDrumEntry,verifyNativeDrumEntry} from "./native-drum-entry";
const clock=(id:string,frames:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:id==="lead"?"a".repeat(64):"b".repeat(64),sampleRate:44100,frames,bpm:120,confidence:.95,beatGridMs:Array.from({length:Math.floor(frames/44.1/500)+1},(_,i)=>i*500),stemChecksums:Object.fromEntries(["drums","bass","other","vocals"].map(r=>[r,(id==="lead"?"c":"d").repeat(64)]))});
const lead=clock("lead",44100*120),donor=clock("donor",44100*90),clocks=[lead,donor],roleSourceIds={vocals:"lead",bass:"lead",other:"lead",drums:"donor"};
const original=planNativeRoleClock({leadSourceId:"lead",roleSourceIds,clocks,extendForCompleteDonor:true});assert(original.ok);
const attacks=(grid:readonly number[],shift=0)=>grid.slice(1,-1).map(t=>({timestampMs:t+shift,strength:.9,confidence:.9}));
const input={plan:original.plan,clocks,nativeDrums:attacks(lead.beatGridMs),nativeBass:attacks(lead.beatGridMs),donorDrums:attacks(donor.beatGridMs,-65)};
const project=(plan:typeof original.plan)=>{const p=plan.roles.find(r=>r.role==="drums")!;return p.passes.flatMap(pass=>input.donorDrums.filter(e=>e.timestampMs<pass.sourceDurationFrames/44.1).map(e=>({...e,timestampMs:pass.timelineStartFrame/44.1+e.timestampMs*p.durationRatio})));};
test("proposes bounded pocket adjustment without moving native lanes or shortening donor",()=>{
 const candidate=proposeNativeDrumEntry(input);assert(candidate);
 assert(candidate.entryAdjustmentFrames>0&&candidate.entryAdjustmentFrames<=150*44.1);
 assert.equal(candidate.plan.durationFrames,input.plan.durationFrames);
 assert.deepEqual(candidate.plan.roles.filter(r=>r.role!=="drums"),input.plan.roles.filter(r=>r.role!=="drums"));
 assert.equal(candidate.plan.roles.find(r=>r.role==="drums")!.passes[0]!.sourceDurationFrames,donor.frames);
 const verified=verifyNativeDrumEntry(input,candidate,project(input.plan),project(candidate.plan));assert(verified);
 assert(verified.after.every(q=>q.grid>=.60));
 assert.equal(verifyNativeDrumEntry(input,candidate,project(input.plan),project(input.plan)),null,"actual failed improvement refuses projection");
});
test("does not repair a stable existing drum pocket",()=>assert.equal(proposeNativeDrumEntry({...input,donorDrums:attacks(donor.beatGridMs)}),null));
test("first-half fit does not override conflicting late delivery",()=>{
 const late=attacks(donor.beatGridMs).map(e=>({...e,timestampMs:e.timestampMs+(e.timestampMs<=45000?-65:65)}));
 assert.equal(proposeNativeDrumEntry({...input,donorDrums:late}),null);
});
test("abstains on sparse rhythm evidence and on mixed donor roles",()=>{
 assert.equal(proposeNativeDrumEntry({...input,nativeBass:input.nativeBass.slice(0,10)}),null);
 const changed=planNativeRoleClock({leadSourceId:"lead",roleSourceIds:{...roleSourceIds,other:"donor"},clocks,extendForCompleteDonor:true});assert(changed.ok);
 assert.equal(proposeNativeDrumEntry({...input,plan:changed.plan}),null);
});
