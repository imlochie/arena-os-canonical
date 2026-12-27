import test from "node:test";
import assert from "node:assert/strict";
import {repeatMeasuredBackingGrid} from "./backing-loop-grid";
test("repeat exact measured positions rather than a fabricated uniform clock",()=>{
 const g=[30,540,1030,1550,2050,2540,3050,3540];
 assert.deepEqual(repeatMeasuredBackingGrid(g,4000,8050),[...g,...g.map(t=>t+4000),8030]);
});
test("near-coincident boundary references coalesce; irregular restart abstains",()=>{
 const g=Array.from({length:9},(_,i)=>i*500);
 assert.deepEqual(repeatMeasuredBackingGrid(g,4000,4500),[...g,4500]);
 assert.equal(repeatMeasuredBackingGrid(g,4100,8000),null);
 assert.deepEqual(repeatMeasuredBackingGrid(g,4050,4600),[...g.slice(0,-1),4050,4550]);
 assert.equal(repeatMeasuredBackingGrid(g,6000,8000),null);
});
