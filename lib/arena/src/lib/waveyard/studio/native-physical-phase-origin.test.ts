import assert from "node:assert/strict";
import {test} from "node:test";
import {proveCommonPhysicalPhase,provePhysicalPhaseOrigin,physicalEntryErrorMs,type PhysicalPhaseObservations} from "./native-physical-phase-origin";
const q=(p:number,s=.3)=>Array.from({length:4},()=>({phaseDegrees:p,strength:s}));
const source=(bpm:number,p:number):PhysicalPhaseObservations=>({bpm,drums:q(p),raw:q(p+8),bands:{low:q(p+80),middle:q(p+3),upper:q(p-2)}});
test("cross-metre physical phase keeps a stable donor pocket without choosing a bar",()=>{
 const v=proveCommonPhysicalPhase({lead:source(268,-50),donor:source(266,160),ordinaryRatio:.744});
 assert(v);assert(Math.abs(v.ratio-266/268)<1e-12);assert.equal(v.absoluteEntry,"unverified");assert.deepEqual(v.lead.supportiveBands,["middle","upper"]);
 assert(Math.abs(physicalEntryErrorMs(v,v.entryResidueMs+v.lead.periodMs*10)!)<1e-8);
 assert(physicalEntryErrorMs(v,v.entryResidueMs+v.lead.periodMs/2)!>100);
});
test("held-out phase drift cannot be rescued by matching tempo",()=>{
 const a=source(268,-50); const raw=q(-42);raw[3]={phaseDegrees:20,strength:.3};
 assert.equal(provePhysicalPhaseOrigin({...a,raw}),null);
});
test("weak or contradictory independent bands abstain",()=>{
 const a=source(268,-50);
 assert.equal(provePhysicalPhaseOrigin({...a,bands:{low:q(45),middle:q(-50,.01),upper:q(75)}}),null);
 assert.equal(provePhysicalPhaseOrigin({...a,raw:q(60)}),null);
});
test("ordinary near-unity ratios are not spuriously replaced",()=>{
 assert.equal(proveCommonPhysicalPhase({lead:source(268,-50),donor:source(266,160),ordinaryRatio:.995}),null);
 assert.equal(proveCommonPhysicalPhase({lead:source(268,-50),donor:source(240,160),ordinaryRatio:.744}),null);
});
test("phase wraps around the negative/positive 180-degree boundary",()=>{
 const a=source(270,0);const w=[{phaseDegrees:178,strength:.3},{phaseDegrees:-178,strength:.3},{phaseDegrees:179,strength:.3},{phaseDegrees:-179,strength:.3}];
 assert(provePhysicalPhaseOrigin({...a,drums:w,raw:w,bands:{low:w,middle:w,upper:w}}));
});
