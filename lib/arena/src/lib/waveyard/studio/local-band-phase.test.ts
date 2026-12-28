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
test("band phase follows actual independent peaks rather than the louder grouped band",()=>{
 // The mix is dominated by a low peak 10ms before the midpoint;
 // the separated drums by a mid peak 10ms after it, but individual
 // band peaks agree across both sources. Neither level mix may
 // masquerade as a different timing clock.
 const source=(groupShift:number):DrumTextureEvent[]=>texture(70).map(e=>e.bands.includes("low")?{
  ...e,timestampMs:e.timestampMs+groupShift,bandAttacks:[
   {band:"low",timestampMs:e.timestampMs-10,strength:.9,energyShare:.5},
   {band:"mid",timestampMs:e.timestampMs+10,strength:.9,energyShare:.4},
  ],
 }:e);
 const mix=source(-10),drums=source(10);
 // The phase origin should lie between the two exact band attacks.
 const measured=inspectLocalBandPhase({...base,mix,drums});
 assert.equal(measured.status,"verified",JSON.stringify(measured));
 assert.ok(Math.abs(measured.phaseMs!-70)<.1);
 const old=inspectLocalBandPhase({...base,mix:mix.map(({bandAttacks,...e})=>e),drums:drums.map(({bandAttacks,...e})=>e)});
 assert.ok(Math.abs(measured.training.find(x=>x.view==="mix"&&x.band==="middle")!.phaseMs-
  old.training.find(x=>x.view==="mix"&&x.band==="middle")!.phaseMs)>19.9);
});
test("per-band evidence with invalid geometry does not borrow the grouped attack timestamp",()=>{
 const corrupt=texture(73).map(e=>({...e,bandAttacks:e.bands.map(band=>({band,timestampMs:e.timestampMs+120,strength:.9,energyShare:.5}))}));
 assert.equal(inspectLocalBandPhase({...base,drums:corrupt}).status,"unverified");
});
