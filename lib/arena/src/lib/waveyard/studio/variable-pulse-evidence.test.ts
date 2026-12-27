import {test} from "node:test";
import assert from "node:assert/strict";
import {unwrapVariablePulse,type VariablePulseWindow} from "./variable-pulse-evidence";
function fixture(slope:number):VariablePulseWindow[]{
 let cycle=.08,prior=0,prev=122;
 return Array.from({length:15},(_,i)=>{
  const midMs=11000+i*12000,bpm=122+slope*i;
  if(i)cycle+=(prev+bpm)*(midMs-prior)/60000;
  prior=midMs;prev=bpm;
  const make=(offset:number)=>[0,1,2].map(k=>({bpm:bpm+(k-1)*.04,strength:.6,runnerStrength:.3,phaseDegrees:(cycle+offset+(k-1)*.01)*360}));
  return {midMs,raw:make(.04),drums:make(0)};
 });
}
test("corroborated accelerating or slowing source unwraps in order; stable clock abstains",()=>{
 for(const slope of [.24,-.24]){const a=unwrapVariablePulse(fixture(slope),190000);assert(a);assert.equal(a.length,15);assert(a.every((x,i)=>!i||x.drumCycle>a[i-1]!.drumCycle));}
 assert.equal(unwrapVariablePulse(fixture(0),190000),null);
});
test("uncertain, contradictory and incomplete observation sequences abstain",()=>{
 const a=fixture(.25);
 const contradiction=a.map((x,i)=>i===6?{...x,raw:x.raw.map(v=>({...v,phaseDegrees:v.phaseDegrees+100}))}:x);
 assert.equal(unwrapVariablePulse(contradiction,190000),null);
 const missing=a.filter((_,i)=>i!==4&&i!==5);
 assert.equal(unwrapVariablePulse(missing,190000),null);
 assert.equal(unwrapVariablePulse(a.slice(4),190000),null);
 assert.equal(unwrapVariablePulse(a.map(x=>({...x,raw:x.raw.map(v=>({...v,strength:.02}))})),190000),null);
});
