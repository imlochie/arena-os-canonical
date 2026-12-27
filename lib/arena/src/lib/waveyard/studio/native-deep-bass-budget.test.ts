import test from "node:test";
import assert from "node:assert/strict";
import {chooseNativeBassBudget,type BassBudgetWindow} from "./native-deep-bass-budget";
function fixture():BassBudgetWindow[]{return Array.from({length:100},(_,i)=>({half:i<50?0:1,originalPower:.04,nativePower:.005,donorPower:.14,crossPower:0}));}
test("native low-band budget attenuates a verified dominant donor, not the retained backing",()=>{
 const r=chooseNativeBassBudget(fixture());assert(r);assert(r.correction< -4&&r.correction>=-6);assert(r.after.every(x=>Math.abs(x)<1.5));
});
test("quiet original, late disagreement, excess not attributable to donor, or inadequate coverage abstain",()=>{
 const a=fixture();
 assert.equal(chooseNativeBassBudget(a.slice(0,40)),null);
 assert.equal(chooseNativeBassBudget(a.map(w=>({...w,originalPower:1e-7}))),null);
 assert.equal(chooseNativeBassBudget(a.map(w=>w.half===1?{...w,donorPower:.02}:w)),null);
 assert.equal(chooseNativeBassBudget(a.map(w=>({...w,nativePower:.14,donorPower:.005}))),null);
});
