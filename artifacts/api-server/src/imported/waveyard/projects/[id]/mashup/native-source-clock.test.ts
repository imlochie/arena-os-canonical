import test from "node:test";
import assert from "node:assert/strict";
import {incompatibleWeakClock,corroboratedWeakClock,nativeSpectralFrequencyCorroborated,analyseSelectedInstrumentSourceClock,analyseSelectedInstrumentTargetClock} from "./native-source-clock";

test("conflicting weak tempo families require independent recurrence, not a confident projected grid",()=>{
 const a={bpm:156.605,bpmConfidence:.13},b={bpm:136,bpmConfidence:.029};
 assert.equal(incompatibleWeakClock(a,b,false),true);
 assert.equal(incompatibleWeakClock(a,b,true),false,"verified drum phase remains eligible");
 assert.equal(incompatibleWeakClock({...a,bpmConfidence:.982},b,false),false,"strong full mix remains eligible");
 assert.equal(incompatibleWeakClock(a,{...b,bpmConfidence:.676},false),false,"strong drums remain eligible");
 assert.equal(incompatibleWeakClock(a,{...b,bpm:78.5},false),false,"octave-compatible family remains eligible");
});
const pulse=(periodMs:number,first:number,second:number,firstSupport=1,secondSupport=1,windows=4)=>({periodMs,first,second,firstSupport,secondSupport,windows});
test("a shared recurring selected pulse must be supported in both halves of both sources",()=>{
 const strong=pulse(500,.3,.3);
 assert.equal(corroboratedWeakClock([strong],[strong]),true);
 for(const weak of [pulse(500,.31,.08),pulse(500,.31,.31,1,.5),pulse(500,.31,.31,1,1,3),pulse(666,.31,.31)]){
  assert.equal(corroboratedWeakClock([strong],[weak]),false);
  assert.equal(corroboratedWeakClock([weak],[strong]),false);
 }
});

test("native spectral drum tempo requires independently corroborated source bands, with conflict veto",()=>{
 const reliable=(bpm:number)=>({bpm,stable:true});
 assert.equal(nativeSpectralFrequencyCorroborated(90,reliable(90.03),[null,reliable(89.95),null]),true);
 assert.equal(nativeSpectralFrequencyCorroborated(90,reliable(90.03),[reliable(89.95),reliable(91.2),null]),false);
 assert.equal(nativeSpectralFrequencyCorroborated(90,reliable(90.03),[null,null,null]),false);
 assert.equal(nativeSpectralFrequencyCorroborated(90,{bpm:90,stable:false},[reliable(90)]),false);
});

test("selected role cannot borrow an unrelated bank clock, short material or a copied original",()=>{
 const small=new Float32Array(44100*2),different=new Float32Array(44100*2);
 assert.equal(analyseSelectedInstrumentSourceClock(small,small),null);
 assert.equal(analyseSelectedInstrumentSourceClock(small,different),null);
 assert.equal(analyseSelectedInstrumentSourceClock(small,new Float32Array(2)),null);
 assert.equal(analyseSelectedInstrumentTargetClock({sourceId:"lead",sourceChecksumSha256:"a".repeat(64),drumChecksumSha256:"b".repeat(64),original:small,drums:different,selected:{bpm:120,confidence:.9,beatGridMs:[0,500],bpmCandidates:[60,120,240]}}),null);
});

import {corroborateTripleAlias,tripleAliasReadingsEligible,tripleAliasFixedPhaseDistances,tripleAliasHeldOutAccepted,tripleAliasStableFrequencyAccepted} from "./native-source-triple-alias";
test("three-to-two source alias requires original weak tempo and independently strong selected drum estimate",()=>{
 const raw={bpm:120,bpmConfidence:.1,beatConfidence:.82},drums={bpm:80,bpmConfidence:.66,beatConfidence:.96};
 assert.equal(tripleAliasReadingsEligible(raw,drums),true);
 for(const [a,b] of [[{...raw,bpm:100},drums],[{...raw,bpmConfidence:.2},drums],[{...raw,bpmConfidence:NaN},drums],[{...raw,beatConfidence:.69},drums],[raw,{...drums,bpmConfidence:.49}],[raw,{...drums,beatConfidence:1.01}],[raw,{...drums,bpm:Infinity}],[raw,{...drums,bpm:120}]]){
  assert.equal(tripleAliasReadingsEligible(a!,b!),false);
 }
 const small=new Float32Array(44100*2);
 assert.equal(corroborateTripleAlias(small,small,raw,drums),null);
 assert.equal(corroborateTripleAlias(small,new Float32Array(2),raw,drums),null);
 assert.equal(corroborateTripleAlias(small,new Float32Array(small.length),raw,drums),null);
});
test("all independently stable alternate-family bands must agree on frequency",()=>{
 const p=(bpm:number,stable=true)=>({bpm,stable});
 assert.equal(tripleAliasStableFrequencyAccepted(248,[p(248.01),p(247.94),p(200,false),null]),true);
 assert.equal(tripleAliasStableFrequencyAccepted(248,[p(248),p(248.14)]),false);
 assert.equal(tripleAliasStableFrequencyAccepted(248,[p(NaN),p(248)]),false);
 assert.equal(tripleAliasStableFrequencyAccepted(248,[p(248,false),null]),false);
});
test("fixed-grid double-phase witness must verify three independent bands and all four quarters",()=>{
 const q=(phaseDegrees:number,strength=.25)=>Array.from({length:4},()=>({phaseDegrees,strength}));
 // Origin 125ms at 120 BPM is −90°; its double is −180°.
 assert.deepEqual(tripleAliasFixedPhaseDistances(125,120,[q(180),q(-180),q(180)]),Array.from({length:3},()=>[0,0,0,0]));
 assert.equal(tripleAliasFixedPhaseDistances(125,120,[q(180),q(180),q(140)]),null,"one incoherent band cannot qualify");
 assert.equal(tripleAliasFixedPhaseDistances(125,120,[q(180),q(180),q(180,.09)]),null,"weak band cannot qualify");
 assert.equal(tripleAliasFixedPhaseDistances(0,120,[q(180),q(180),q(180)]),null,"an origin incompatible with the observed double grid cannot qualify");
 const missing=q(180);missing.pop();assert.equal(tripleAliasFixedPhaseDistances(125,120,[q(180),q(180),missing]),null);
});
test("both untouched held-out quarters need absolute and normalized attack improvement and meaningful support",()=>{
 const row=()=>({count:50,old:{median:175,support:.15},next:{median:55,support:.45}});
 const rows=()=>Array.from({length:2},()=>Array.from({length:4},row));
 assert.equal(tripleAliasHeldOutAccepted(rows(),80,120),true);
 for(const mutate of [(x:ReturnType<typeof rows>)=>{x[1]![3]!.count=39;},(x:ReturnType<typeof rows>)=>{x[0]![2]!.next={median:55,support:.24};},(x:ReturnType<typeof rows>)=>{x[1]![2]!.next={median:135,support:.45};},(x:ReturnType<typeof rows>)=>{x[1]![3]!.next.median=NaN;}]){
  const x=rows();mutate(x);assert.equal(tripleAliasHeldOutAccepted(x,80,120),false);
 }
});
