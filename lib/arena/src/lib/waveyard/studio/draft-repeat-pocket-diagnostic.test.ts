import {test} from "node:test";
import assert from "node:assert/strict";
import {diagnoseRepeatedPocketContour,type PocketPhaseWindow} from "./draft-repeat-pocket-diagnostic";
const make=(first:number[],later:number[])=>[first,later].flatMap((a,pass)=>a.map((deltaMs,i):PocketPhaseWindow=>({pass,localStartMs:2000+12000*i,durationMs:12000,activeVocalAttacks:20,leadStrength:.2,donorStrength:.25,deltaMs})));
const run=(windows:PocketPhaseWindow[])=>diagnoseRepeatedPocketContour({periodMs:492,windows});
test("repeated section variation holds against the next donor passage",()=>{
 const r=run(make([-43,19,58,43,33],[-34,21,60,55,47]));assert(r);assert.equal(r.decision,"do-not-infer-global-vocal-shift");assert.equal(r.matchedWindows,5);assert.equal(r.heldOutContourP90Ms,14);assert.equal(r.heldOutFlatP90Ms,67);
});
test("constant phase offset is not recurring section variation",()=>assert.equal(run(make([35,36,31,38,35],[34,35,33,36,35])),null));
test("new donor drift does not corroborate a repeated contour",()=>assert.equal(run(make([-43,19,58,43,33],[28,81,116,99,91])),null));
test("one weak repeat window leaves insufficient observed support",()=>{const w=make([-43,19,58,43,33],[-34,21,60,55,47]);w[7]!.donorStrength=.02;assert.equal(run(w),null);});
test("different local offsets or overlapping windows refuse comparison",()=>{const w=make([-43,19,58,43,33],[-34,21,60,55,47]);w[7]!.localStartMs+=2000;assert.equal(run(w),null);});
test("phase wrap ambiguity is not treated as a repeat",()=>assert.equal(run(make([-230,19,58,43,220],[230,21,60,55,-220])),null));
