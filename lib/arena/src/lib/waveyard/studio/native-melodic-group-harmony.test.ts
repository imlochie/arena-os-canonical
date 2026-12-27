import assert from "node:assert/strict";
import test from "node:test";
import {chooseNativeMelodicGroupHarmony,verifyPreparedMelodicGroupPitch} from "./native-melodic-group-harmony";
const pc=(v:number)=>(v%12+12)%12;
const chroma=(n:number)=>Array.from({length:12},(_,i)=>i===pc(n)?.78:.02);
const rows=(bassShift:number,otherShift=bassShift)=>Array.from({length:240},(_,i)=>{
 const note=[60,62,64,67,69][i%5]!,target=note-bassShift;
 return {note,quarter:Math.floor(i/60),timeMs:i*200,bass:chroma(target),other:chroma(note-otherShift),
  chord:[[0,4,7],[0,-4,3],[0,-7,-3]][i%3]!.map(x=>pc(target+x))};
});
test("one common donor transpose, not the inverse native singer transpose",()=>{
 const a=chooseNativeMelodicGroupHarmony(rows(2),240);
 assert.equal(a.status,"measured");assert.equal(a.pitchSemitones,2);
 const b=chooseNativeMelodicGroupHarmony(rows(-3),240);
 assert.equal(b.status,"measured");assert.equal(b.pitchSemitones,-3);
 assert.equal(chooseNativeMelodicGroupHarmony(rows(0),240).pitchSemitones,0);
});
test("refuse conflicting melodic roles, incomplete holds and ambiguous named harmony",()=>{
 assert.equal(chooseNativeMelodicGroupHarmony(rows(2,-2),240).status,"unavailable");
 assert.equal(chooseNativeMelodicGroupHarmony(rows(2).slice(0,179),240).status,"unavailable");
 assert.equal(chooseNativeMelodicGroupHarmony(rows(2).map(r=>({...r,chord:null})),240).status,"unavailable");
 const disagree=rows(2).map(r=>r.quarter===3?{...r,other:chroma(r.note)}:r);
 assert.equal(chooseNativeMelodicGroupHarmony(disagree,240).status,"unavailable");
});
const bank=(shift:number,ratio=1)=>({durationMs:96000*ratio,hopMs:240,
 windows:Array.from({length:396},(_,i)=>({atMs:(480+240*i)*ratio,chroma:chroma([36,38,43,45,47][i%5]!+shift)}))});
test("actual prepared pitch verifier rejects unchanged, wrong-sign and sparse-late lanes",()=>{
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),bank(2,1.01),1.01,2).verified,true);
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),bank(-3,.99),.99,-3).verified,true);
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),bank(0),1,2).verified,false);
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),bank(-2),1,2).verified,false);
 const late=bank(2);late.windows=late.windows.filter(w=>w.atMs<72000);
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),late,1,2).verified,false);
});

import {melodicOtherLevelsAccepted} from "./native-melodic-group-clock";
test("small stable instrument overlap-add attenuation is distinct from lost phrases and filled rests",()=>{
 const rows=Array.from({length:4},(_,i)=>({active:100,activeMedianDb:-.55-i*.05,activeP90AbsDb:1.4,quiet:8,quietSourceP90Db:-60,quietPreparedP90Db:-60}));
 assert.equal(melodicOtherLevelsAccepted(rows),true);
 assert.equal(melodicOtherLevelsAccepted(rows.map((q,i)=>i===3?{...q,activeMedianDb:-1.3}:q)),false);
 assert.equal(melodicOtherLevelsAccepted(rows.map((q,i)=>i===3?{...q,activeP90AbsDb:4}:q)),false);
 assert.equal(melodicOtherLevelsAccepted(rows.map((q,i)=>i===3?{...q,quietPreparedP90Db:-40}:q)),false);
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),bank(0,1.01),1.01,0).verified,true);
 assert.equal(verifyPreparedMelodicGroupPitch(bank(0),bank(2,1.01),1.01,0).verified,false);
});
