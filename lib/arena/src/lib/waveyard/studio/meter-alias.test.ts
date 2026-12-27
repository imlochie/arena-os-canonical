import test from "node:test";
import assert from "node:assert/strict";
import {selectThreeToTwoMeterAlias,type MeterMotif} from "./meter-alias";
const motif=(lag:number,score:number):MeterMotif=>({lag,median:score,quarters:[score,score,score,score],counts:[40,40,40,40]});
const grid=(bpm:number)=>Array.from({length:500},(_,i)=>Math.round(i*60000/bpm));
const base={bpm:92.285,grid:grid(92.285),phaseConfidence:.908,autocorrelation:.61,backbeatDb:8.27,
 bass:[motif(4,.03),motif(8,.04),motif(16,.08),motif(32,.28)],other:[motif(4,.03),motif(8,.03),motif(16,.036),motif(32,.08)]};
const alternate={bpm:base.bpm*1.5,grid:grid(base.bpm*1.5),phaseConfidence:1,autocorrelation:.598,backbeatDb:10.60,
 bass:[motif(4,.02),motif(8,.08),motif(16,.239),motif(32,.24)],other:[motif(4,.01),motif(8,.014),motif(16,.059),motif(32,.045)]};
test("a recurring 16-beat native motif, three repeats of the old alias, and stronger backbeat justify the 3:2 alternative",()=>{
 const result=selectThreeToTwoMeterAlias(base,alternate);assert.ok(result);
 assert.equal(result.newCycle,16);assert.equal(result.oldCycle,32);
 assert.ok(Math.abs(result.sourceCycleMs/result.alternateCycleMs-3)<.02);
 assert.equal(result.bpm,base.bpm*1.5);
});
test("ambiguous rhythm, one-role support, weak local coverage and other tempo families abstain",()=>{
 assert.equal(selectThreeToTwoMeterAlias(base,{...alternate,backbeatDb:8.5}),null);
 assert.equal(selectThreeToTwoMeterAlias(base,{...alternate,other:[motif(16,.015)]}),null);
 assert.equal(selectThreeToTwoMeterAlias({...base,bass:[motif(16,.22),motif(32,.28)]},alternate),null);
 assert.equal(selectThreeToTwoMeterAlias(base,{...alternate,bpm:base.bpm*2}),null);
 assert.equal(selectThreeToTwoMeterAlias(base,{...alternate,autocorrelation:.4}),null);
 assert.equal(selectThreeToTwoMeterAlias(base,{...alternate,bass:[{...motif(16,.24),counts:[40,2,2,40]}]}),null);
 assert.equal(selectThreeToTwoMeterAlias(base,{...alternate,bass:[{...motif(16,.24),quarters:[.24,-.1,.24,.24]}]}),null);
 assert.ok(selectThreeToTwoMeterAlias(base,{...alternate,bass:[{...motif(16,.24),counts:[40,2,40,40]}]}),"a sparse rest quarter does not falsify three supported quarters");
});
