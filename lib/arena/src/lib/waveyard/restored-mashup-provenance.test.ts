import test from "node:test";import assert from "node:assert/strict";import {bindRestoredMashupProvenance,restoredMashupProvenance} from "./restored-mashup-provenance";
const before={tracks:[],mashupPlan:{clipTimingMaps:[{clipId:"c",timelineStartMs:500,points:[{sourceMs:0,outputMs:0}]}],instantMixContract:{depthBase64:"AA=="}}};
const after={...before,mashupPlan:{...before.mashupPlan,clipTimingMaps:[{...before.mashupPlan.clipTimingMaps[0],timelineStartMs:544}]}};
test("restore appends selected timing and mix metadata rather than newest map",()=>{
 const r=restoredMashupProvenance(JSON.stringify(before),JSON.stringify(after));assert(r?.appendCheckpoint);
 const actual={name:"restored live rows",tracks:[]};
 const bound=bindRestoredMashupProvenance(actual,r.plan);
 assert.deepEqual(bound.mashupPlan,before.mashupPlan);assert.equal(bound.name,actual.name);
 assert.equal(after.mashupPlan.clipTimingMaps[0].timelineStartMs,544);
 assert.deepEqual(restoredMashupProvenance(JSON.stringify(bound),JSON.stringify(bound)),{appendCheckpoint:false,plan:before.mashupPlan});
});
test("restore to non-mashup clears later provenance",()=>{
 const r=restoredMashupProvenance('{"tracks":[]}',JSON.stringify(after));assert.deepEqual(r,{appendCheckpoint:true,plan:null});
 const live={tracks:[]};assert.deepEqual(bindRestoredMashupProvenance(live,r!.plan),live);
});
test("restore unchanged plan needs no additional checkpoint even with key order differences",()=>{
 const reordered=JSON.stringify({mashupPlan:{instantMixContract:before.mashupPlan.instantMixContract,clipTimingMaps:before.mashupPlan.clipTimingMaps}});
 assert.equal(restoredMashupProvenance(JSON.stringify(before),reordered)?.appendCheckpoint,false);
});
test("bad selected provenance refuses, bad latest is replaced by valid selected",()=>{
 assert.equal(restoredMashupProvenance('{"mashupPlan":[]}',JSON.stringify(after)),null);
 assert.equal(restoredMashupProvenance(JSON.stringify(before),"bad")?.appendCheckpoint,true);
});
