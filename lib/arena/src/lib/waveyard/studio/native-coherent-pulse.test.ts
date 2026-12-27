import test from "node:test";import assert from "node:assert/strict";import {measureCoherentPulse,describeSourcePulseCorroboration,weightedPulseEnvelopeSet,weightedAnalysisPulseEnvelopeSet} from "./native-coherent-pulse";
const frames=16000,frameMs=10;function env(f:(t:number)=>number){return Float32Array.from({length:frames},(_,i)=>f(i/100));}
test("bounded complete fixed pulse",()=>{const x=measureCoherentPulse({coarseBpm:90.666,frameMs,envelope:env(t=>Math.max(0,Math.cos(2*Math.PI*t*90/60))**12)});assert(x?.stable);assert(Math.abs(x.bpm-90)<.02);});
test("held-out phase jump abstains",()=>{const x=measureCoherentPulse({coarseBpm:90.666,frameMs,envelope:env(t=>Math.max(0,Math.cos(2*Math.PI*(t*90/60+(t>80?.35:0))))**12)});assert(!x?.stable);});
test("missing late pulse abstains",()=>{const x=measureCoherentPulse({coarseBpm:90.666,frameMs,envelope:env(t=>t<80?Math.max(0,Math.cos(2*Math.PI*t*90/60))**12:0)});assert(!x?.stable);});
test("incompatible tempo stays rejected",()=>{const x=measureCoherentPulse({coarseBpm:90,frameMs,envelope:env(t=>Math.max(0,Math.cos(2*Math.PI*t*99/60))**12)});assert(!x?.stable);});

test("fast observed subdivision remains measurable without inventing a tempo",()=>{
 const x=measureCoherentPulse({coarseBpm:267,frameMs,envelope:env(t=>Math.max(0,Math.cos(2*Math.PI*t*266/60))**12)});assert(x?.stable);assert(Math.abs(x.bpm-266)<.02);
});
test("fast subdivision still requires independent late pulse support",()=>{
 const x=measureCoherentPulse({coarseBpm:266,frameMs,envelope:env(t=>Math.max(0,Math.cos(2*Math.PI*(t*266/60+(t>80?.35:0))))**12)});assert(!x?.stable);
});
test("too coarse envelope for fast subdivision cannot produce a clock",()=>{
 assert.equal(measureCoherentPulse({coarseBpm:400,frameMs:30,envelope:env(()=>.2)}),null);
 assert.equal(measureCoherentPulse({coarseBpm:481,frameMs,envelope:env(()=>.2)}),null);
});
const evidence=(bpm:number,stable:boolean)=>({bpm,stable,train:.3,runner:{bpm:bpm+1,strength:.08,phaseDegrees:0},quarters:Array.from({length:4},()=>({strength:.2,phaseDegrees:0})),maxPhaseDegrees:stable?10:62});
test("a stable raw band corroborates frequency but not broadband phase",()=>{
 const drums=evidence(268,true),broadband=evidence(268.04,false);
 const r=describeSourcePulseCorroboration({drums,broadband,bands:{low:evidence(268,true),middle:evidence(268.09,false),upper:evidence(268.03,false)}});
 assert.equal(r.status,"frequency-corroborated-phase-ambiguous");
 if(r.status==="frequency-corroborated-phase-ambiguous")assert.deepEqual(r.supportiveBands,["low"]);
});
test("a different supported spectral pulse or unstable isolated drums cannot corroborate",()=>{
 const drums=evidence(268,true),broadband=evidence(268.04,false);
 assert.equal(describeSourcePulseCorroboration({drums,broadband,bands:{low:evidence(268,true),middle:evidence(262,true),upper:null}}).status,"unverified");
 assert.equal(describeSourcePulseCorroboration({drums:evidence(268,false),broadband,bands:{low:evidence(268,true),middle:null,upper:null}}).status,"unverified");
});
test("no stable raw band cannot rescue an unstable entire mix",()=>{
 assert.equal(describeSourcePulseCorroboration({drums:evidence(268,true),broadband:evidence(268.04,false),bands:{low:null,middle:null,upper:null}}).status,"unverified");
 assert.equal(describeSourcePulseCorroboration({drums:evidence(268,true),broadband:evidence(268.04,true),bands:{low:null,middle:null,upper:null}}).status,"broadband-clock-supported");
});
test("worker mono spectral envelopes match the equivalent duplicated stereo source",()=>{
 const mono=Float32Array.from({length:22050*2},(_,i)=>Math.sin(i*.071)*.2+Math.sin(i*.057)*(i%303<27?.3:0));
 const stereo=new Float32Array(mono.length*4);for(let i=0;i<mono.length;i++)stereo.fill(mono[i]!,i*4,i*4+4);
 const a=weightedPulseEnvelopeSet(stereo),b=weightedAnalysisPulseEnvelopeSet(mono);
 for(const key of ["all","low","middle","upper"] as const){assert.equal(a[key].frameMs,b[key].frameMs);assert.deepEqual(a[key].envelope,b[key].envelope);}
});
