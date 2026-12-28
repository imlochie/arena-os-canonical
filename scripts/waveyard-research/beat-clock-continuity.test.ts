import assert from "node:assert/strict";
import {test} from "node:test";
import {auditBeatClockContinuity,type ObservedClock,type ProposedClock} from "./beat-clock-continuity";
import {buildBackingGrid,type BackingOnsets} from "./upstream/grid";

const sourceId="verified-source-fixture";
const meterId="quarter-pulse-verified-fixture";
const timestamps=(period:(time:number)=>number,duration=120000)=>{
  const result:number[]=[];
  for(let t=0;t<=duration;t+=period(t)) result.push(t);
  return result;
};
function clock(times:readonly number[],evidenceId:string,offset=0):ObservedClock{
  return {sourceId,meterId,evidenceId,beats:times.map((timeMs,ordinal)=>({ordinal,timeMs:timeMs+offset,confidence:1}))};
}
function proposal(times:readonly number[]):ProposedClock{return {sourceId,meterId,evidenceId:"candidate",beatTimesMs:times}}
function audit(reference:readonly number[],candidate:readonly number[]){
  return auditBeatClockContinuity(clock(reference,"independent-a"),clock(reference,"independent-b",6),proposal(candidate));
}
// Actual Arena production grid function at 55b7bbef; timestamps only, no audio
// fixture, no synthetic composition, no separator inference. Explicit supplied
// grid bypasses global tempo estimation.
function arenaGrid(times:number[],duration=120000):number[]{
  const global=timestamps(()=>500,duration);
  const onsets:BackingOnsets={
    envelope:{values:new Float32Array(0),frameMs:1,originMs:0},
    strengthAt:(t)=>times.some(x=>Math.abs(x-t)<=2)?1:0,
    onsetTimesMs:times,onsetStrengths:times.map(()=>1),
  };
  const grid=buildBackingGrid(new Float32Array(0),44100,onsets,{beatGridMs:global,durationMs:duration});
  assert.ok(grid);
  return grid.beatTimesMs;
}
test("steady reference and subtly inaccurate global estimates stay consistent",()=>{
 for(const period of [500,491]){
   const truth=timestamps(()=>period);
   const report=audit(truth,arenaGrid(truth));
   assert.equal(report.status,"consistent");
   assert.equal(report.issues.length,0);
 }
});
test("genuine gradually changing reference intervals are not themselves defects",()=>{
 const truth=timestamps(t=>480+40*t/120000);
 assert.equal(audit(truth,truth.map(t=>t+10)).status,"consistent");
});
test("published local grid can duplicate a beat despite P90 of zero",()=>{
 const truth=timestamps(t=>480+40*t/120000),candidate=arenaGrid(truth);
 const report=audit(truth,candidate);
 assert.equal(truth.length,241);
 assert.equal(candidate.length,242);
 assert.equal(report.p90NearestErrorMs,0);
 assert.ok(report.issues.some(x=>x.reason==="duplicate"));
 assert.equal(report.status,"defect");
 console.log(JSON.stringify({case:"slow ramp",reference:truth.length,candidate:candidate.length,p90:report.p90NearestErrorMs,issues:report.issues}));
});
test("larger gradual change preserves total count but still slips ordinal",()=>{
 const truth=timestamps(t=>460+80*t/120000),candidate=arenaGrid(truth);
 assert.equal(truth.length,candidate.length);
 const report=audit(truth,candidate);
 assert.equal(report.status,"defect");
 assert.ok(report.issues.some(x=>x.reason==="missing"));
 assert.ok(report.issues.some(x=>x.reason==="duplicate"));
});
test("tempo switch can drop an ordinal without large average residual",()=>{
 const truth=timestamps(t=>t<60000?500:480),candidate=arenaGrid(truth);
 assert.equal(candidate.length,truth.length-1);
 const report=audit(truth,candidate);
 assert.equal(report.status,"defect");
 assert.ok(report.issues.some(x=>x.reason==="missing"));
});
test("missing/duplicate beats are independent defects even when all other beats align",()=>{
 const truth=timestamps(()=>500,20000);
 const duplicate=[...truth,5100].sort((a,b)=>a-b);
 assert.ok(audit(truth,duplicate).issues.some(x=>x.reason==="duplicate"));
 assert.ok(audit(truth,truth.filter(t=>t!==5000)).issues.some(x=>x.reason==="missing"));
});
test("half/double metrical identity mismatch abstains; undeclared alias is detected",()=>{
 const truth=timestamps(()=>500,20000);
 assert.equal(auditBeatClockContinuity(clock(truth,"a"),clock(truth,"b"),{...proposal(timestamps(()=>250,20000)),meterId:"eighth"}).status,"unverified");
 assert.equal(audit(truth,timestamps(()=>250,20000)).status,"defect");
});
test("distinct but weak corroboration produces a partial result, not invented beats",()=>{
 const truth=timestamps(()=>500,30000), a=clock(truth,"a"), b=clock(truth,"b");
 const weak={...b,beats:b.beats.map(x=>x.ordinal>=25&&x.ordinal<=35?{...x,confidence:.2}:x)};
 const c=truth.filter(t=>t<12500||t>17500);
 const report=auditBeatClockContinuity(a,weak,proposal(c));
 assert.equal(report.status,"partial");assert.equal(report.issues.length,0);
 assert.ok(report.uncheckedAnchors>=11);
});
test("same evidence, source, nonmonotonic reference, and meter guards",()=>{
 const truth=timestamps(()=>500,20000),a=clock(truth,"a"),b=clock(truth,"b"),c=proposal(truth);
 assert.equal(auditBeatClockContinuity(a,a,c).status,"unverified");
 assert.equal(auditBeatClockContinuity(a,{...b,sourceId:"different"},c).status,"unverified");
 assert.equal(auditBeatClockContinuity(a,{...b,beats:[...b.beats].reverse()},c).status,"unverified");
 assert.equal(auditBeatClockContinuity(a,{...b,meterId:"different"},c).status,"unverified");
 assert.equal(auditBeatClockContinuity(a,clock(truth,"b",50),c).status,"unverified");
});
test("deliberate phase error is visible without pretending to correct it",()=>{
 const truth=timestamps(()=>500,20000);
 const report=audit(truth,truth.map(t=>t+85));
 assert.equal(report.status,"defect");
 assert.ok(report.issues.every(x=>x.reason==="phase"));
});
test("phase bins do not treat unverified edges or quiet islands as gaps",()=>{
 const truth=timestamps(()=>500,30000);
 const a=clock(truth,"a"),b=clock(truth,"b");
 const trimmed={...b,beats:b.beats.filter(x=>x.ordinal>=10&&x.ordinal<=50)};
 const candidate=truth.filter(t=>t>=5000&&t<=25000);
 const report=auditBeatClockContinuity(a,trimmed,proposal(candidate));
 assert.equal(report.status,"partial");
 assert.equal(report.issues.length,0);
 assert.equal(report.runs[0]?.firstOrdinal,11);
 assert.equal(report.runs[0]?.lastOrdinal,49);
});
test("duplicate timestamps invalidate proposal rather than treating them as two beats",()=>{
 const truth=timestamps(()=>500,10000);
 assert.equal(audit(truth,[...truth,10000]).status,"unverified");
});
test("missed anchors and excess beats never cancel each other in a perfect count",()=>{
 const truth=timestamps(()=>500,30000);
 const sameCount=truth.map((t,i)=>i===20?truth[19]!+100:t).sort((a,b)=>a-b);
 const report=audit(truth,sameCount);
 assert.equal(truth.length,sameCount.length);
 assert.ok(report.issues.some(x=>x.reason==="missing"));
 assert.ok(report.issues.some(x=>x.reason==="duplicate"));
 assert.equal(report.status,"defect");
});
