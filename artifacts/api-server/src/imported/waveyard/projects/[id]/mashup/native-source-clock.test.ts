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
