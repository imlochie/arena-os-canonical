import test from "node:test";
import assert from "node:assert/strict";
import {proposePhrasePocketOffset,type PocketOffsetEvidence} from "./phrase-pocket-offset";
const row=(role:PocketOffsetEvidence["role"],residualMs:number,i:number)=>({role,sourceAnchorMs:i*350,targetAnchorMs:i*350+residualMs+200,residualMs,confidence:.8});
test("a coherent later backbeat yields a bounded audition offset",()=>{
 const result=proposePhrasePocketOffset([24,36,38,32,49,35,30,42,28,40].map((v,i)=>row("drums",v,i)));
 assert.ok(result);assert.equal(result.kind,"audition-only");assert.equal(result.offsetMs,36);
});
test("mixed timing opinions, duplicate anchors and conflicting stable bass abstain",()=>{
 assert.equal(proposePhrasePocketOffset([-90,80,-40,35,-20,12,55,-44,52,-42].map((v,i)=>row("drums",v,i))),null);
 assert.equal(proposePhrasePocketOffset(Array.from({length:12},()=>row("drums",36,0))),null);
 const d=Array.from({length:10},(_,i)=>row("drums",35,i)),b=Array.from({length:10},(_,i)=>row("bass",-28,i));
 assert.equal(proposePhrasePocketOffset([...d,...b]),null);
});
test("weak bass is not treated as corroboration or a contradiction",()=>{
 const d=Array.from({length:10},(_,i)=>row("drums",36,i));
 const b=[-50,20,15,-10,70,-80,0,18,-8,42].map((v,i)=>row("bass",v,i));
 const q=proposePhrasePocketOffset([...d,...b]);assert.ok(q);assert.equal(q.offsetMs,36);
});
