import assert from "node:assert/strict";
import {test} from "node:test";
import {inspectLocalBandPhase} from "./local-band-phase";
import type {DrumTextureEvent} from "./drum-texture-context";
function texture(phase:number,wrongLate=false):DrumTextureEvent[]{
 return Array.from({length:64},(_,i)=>{
  const at=phase+i*500+(wrongLate&&i>=48?120:0);
  return [{timestampMs:at,strength:.85,bands:["low","mid"],energyShares:[.45,.1,.4,.05],highDecayDb100ms:null,texture:"mixed"},
  {timestampMs:at+250,strength:1,bands:["high"],energyShares:[.01,.01,.03,.95],highDecayDb100ms:null,texture:"high-attack"}] as DrumTextureEvent[];
 }).flat().filter(x=>x.timestampMs<32000);
}
const base={mix:texture(70),drums:texture(73),periodMs:500,startMs:0,endMs:32000,durationMs:32000};
test("distinct shared bands preserve rhythmic phase with loud offbeat attacks",()=>{
 const p=inspectLocalBandPhase(base);assert.equal(p.status,"verified",JSON.stringify(p));assert.ok(Math.abs(p.phaseMs!-71.5)<.1);assert.equal(p.heldOut.length,2);
});
test("a conflicting isolated source, late phase shift, sparse pulses and self-evidence abstain",()=>{
 for(const x of [{...base,drums:texture(180)},{...base,drums:texture(73,true)},{...base,drums:base.drums.filter((_,i)=>i%8===0)},{...base,drums:base.mix}])assert.equal(inspectLocalBandPhase(x).status,"unverified");
});
test("late drift is not hidden by an average or by repeating wide-band events",()=>{
 const drift=texture(73).map(e=>({...e,timestampMs:e.timestampMs+e.timestampMs*.004})).filter(e=>e.timestampMs<32000);
 assert.equal(inspectLocalBandPhase({...base,drums:drift}).status,"unverified");
 const crowded=texture(73).filter(e=>e.timestampMs%8000<1200).flatMap(e=>[e,{...e,timestampMs:e.timestampMs+1},{...e,timestampMs:e.timestampMs+2}]);
 assert.equal(inspectLocalBandPhase({...base,drums:crowded}).status,"unverified");
});
