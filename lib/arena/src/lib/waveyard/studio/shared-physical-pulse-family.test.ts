import assert from "node:assert/strict";
import test from "node:test";
import {inspectSharedPhysicalPulseFamilies} from "./shared-physical-pulse-family";
import type {View} from "./phrase-continuity/steady-source-clock";
const durationMs=160000;
function env(period:number,phase=0){
 const envelope=Float32Array.from({length:durationMs/10},(_,i)=>Math.max(0,Math.cos(2*Math.PI*(i*10-phase)/period))**12);
 const band=()=>({envelope:Float32Array.from(envelope),frameMs:10});return {all:band(),low:band(),middle:band(),upper:band()};
}
function view(asset:string,phase=0,lateShift=0):View{
 const events=Array.from({length:durationMs/400},(_,i)=>({timeMs:i*400+phase+(i>=durationMs/800?lateShift:0),strength:.9})).filter(e=>e.timeMs>=0&&e.timeMs<durationMs);
 return {sourceSha256:"a".repeat(64),assetSha256:asset.repeat(64),evidenceId:asset+"-events",durationMs,bands:{low:events,mid:events,high:events}};
}
test("measured physical recurrence can authorize a phase report but never meter",()=>{
 const result=inspectSharedPhysicalPulseFamilies({mix:env(400),drums:env(400,1),mixSeeds:[150],drumSeeds:[150],mixView:view("a"),drumView:view("b",1),durationMs});
 assert.equal(result.length,1);
 assert.equal(result[0]!.status,"phase-corroborated",JSON.stringify(result[0]));
 assert.equal(result[0]!.phase?.eligibleForBarPlacement,false);
 assert.ok(Math.abs(result[0]!.measuredBpm!-150)<.03);
});
test("a shared physical frequency does not erase held-out phase disagreement",()=>{
 const result=inspectSharedPhysicalPulseFamilies({mix:env(400),drums:env(400),mixSeeds:[150],drumSeeds:[150],mixView:view("a"),drumView:view("b",0,120),durationMs});
 assert.equal(result[0]!.status,"frequency-corroborated");
 assert.notEqual(result[0]!.phase?.status,"stable-beat-phase");
});
test("unrelated seeds, different drum pulse or copied view never authorize a shared clock",()=>{
 const base={mix:env(400),drums:env(480),mixSeeds:[150],drumSeeds:[125],mixView:view("a"),drumView:view("b"),durationMs};
 assert.deepEqual(inspectSharedPhysicalPulseFamilies(base),[]);
 assert.equal(inspectSharedPhysicalPulseFamilies({...base,drumSeeds:[150]})[0]!.status,"unsupported-frequency");
 assert.deepEqual(inspectSharedPhysicalPulseFamilies({...base,drums:env(400),drumSeeds:[150],drumView:view("a")}),[]);
});

test("missing provenance, mismatched geometry and copied spectral views cannot qualify",()=>{
 const e=env(400),d=env(400);
 const base={mix:e,drums:d,mixSeeds:[150],drumSeeds:[150],mixView:view("a"),drumView:view("b"),durationMs};
 assert.deepEqual(inspectSharedPhysicalPulseFamilies({...base,drums:e}),[]);
 assert.deepEqual(inspectSharedPhysicalPulseFamilies({...base,mix:{...e,upper:e.low}}),[]);
 assert.deepEqual(inspectSharedPhysicalPulseFamilies({...base,drumView:{...base.drumView,durationMs:durationMs+20}}),[]);
 assert.deepEqual(inspectSharedPhysicalPulseFamilies({...base,mixView:{...base.mixView,evidenceId:""}}),[]);
});

test("a measured common cycle may reconcile 3:2 estimates without declaring the beat",()=>{
 const base={mix:env(1000),drums:env(1000,1),mixSeeds:[180],drumSeeds:[120],mixView:view("a"),drumView:view("b",1),durationMs};
 const result=inspectSharedPhysicalPulseFamilies(base);
 assert.equal(result.length,1);
 assert.equal(result[0]!.seedBpm,60);
 assert.equal(result[0]!.seedRelation,"three-to-two-common-cycle");
 assert.notEqual(result[0]!.status,"unsupported-frequency");
 assert.equal(result[0]!.phase?.eligibleForBarPlacement,false);
 const wrong=inspectSharedPhysicalPulseFamilies({...base,drums:env(480)});
 assert.equal(wrong[0]!.status,"unsupported-frequency");
 assert.deepEqual(inspectSharedPhysicalPulseFamilies({...base,drumSeeds:[127]}),[]);
});
