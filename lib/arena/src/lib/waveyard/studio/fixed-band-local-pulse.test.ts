import {test} from "node:test";
import assert from "node:assert/strict";
import {verifyLocalPulseIsland,type LocalPulsePhaseSample} from "./fixed-band-local-pulse";
const sample=(midMs:number,patch:Partial<LocalPulsePhaseSample>={}):LocalPulsePhaseSample=>({midMs,bpm:150,rawStrength:.25,drumStrength:.3,rawPhase:0,drumPhase:0,...patch});
const train=Array.from({length:5},(_,i)=>[2000,6000,10000].map(d=>sample(i*16000+d))).flat();
const held=Array.from({length:4},(_,i)=>sample(i*16000+14000));
test("fixed same-band local ordinal survives every independent withheld window",()=>{
 const p=verifyLocalPulseIsland("upper",train,held);assert.ok(p);assert.equal(p.heldOut.length,4);assert.equal(p.trainingQualified,15);assert.equal(p.startMs,2000);assert.equal(p.endMs,74000);assert.ok(p.heldOut.every(w=>w.absoluteCycleError<1e-9));
});
test("weak missing or contradictory withheld evidence may not be censored",()=>{
 assert.equal(verifyLocalPulseIsland("upper",train,held.slice(0,-1)),null);
 assert.equal(verifyLocalPulseIsland("upper",train,held.map((x,i)=>i===2?{...x,midMs:x.midMs+40}:x)),null);
 assert.equal(verifyLocalPulseIsland("upper",train,held.map((x,i)=>i===2?{...x,rawStrength:0}:x)),null);
 assert.equal(verifyLocalPulseIsland("upper",train,held.map((x,i)=>i===2?{...x,rawPhase:.3,drumPhase:.3}:x)),null);
 assert.equal(verifyLocalPulseIsland("upper",train,held.map((x,i)=>i===2?{...x,drumPhase:.4}:x)),null);
});
test("no ordinal can bridge an unsupported 16-second gap",()=>{
 const missing=train.map(x=>x.midMs>=24000&&x.midMs<=40000?{...x,rawStrength:0}:x);
 assert.equal(verifyLocalPulseIsland("upper",missing,held),null);
});
import {compareLocalPulseIslandRates} from "./fixed-band-local-pulse";
test("compare qualified physical rates only at exact accepted backing geometry, not an invented phase",()=>{
 const s=verifyLocalPulseIsland("upper",train,held)!;
 const l=verifyLocalPulseIsland("low",train,held)!;
 const r=compareLocalPulseIslandRates({source:[s],lead:[l],ratio:1.2,entryFrame:0,leadPasses:[{timelineStartFrame:0,durationFrames:80*44100,sourceOffsetFrame:0}]});
 assert.ok(r.length>=9);assert.ok(r.every(x=>x.differenceBpm===-25&&x.measuredLocalRatio===1&&x.sourceBand==="upper"&&x.leadBand==="low"));
 assert.deepEqual(compareLocalPulseIslandRates({source:[s],lead:[l],ratio:1.2,entryFrame:100*44100,leadPasses:[{timelineStartFrame:0,durationFrames:80*44100,sourceOffsetFrame:0}]}),[]);
});

test("conflicting qualified bands abstain instead of selecting the best mashup score",()=>{
 const a=verifyLocalPulseIsland("upper",train,held)!;
 // Numeric contradictory local rate metadata deliberately simulates a
 // separate island whose rhythm family is incompatible with the first.
 const b={...a,band:"low" as const,anchors:a.anchors.map(q=>({...q,bpm:151}))};
 assert.deepEqual(compareLocalPulseIslandRates({source:[a,b],lead:[a],ratio:1,entryFrame:0,leadPasses:[{timelineStartFrame:0,durationFrames:80*44100,sourceOffsetFrame:0}]}),[]);
});
