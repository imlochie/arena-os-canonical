import assert from "node:assert/strict";
import test from "node:test";
import {measureRetainedPocketRegression} from "./native-retained-pocket";
const f=(ms:number)=>Math.round(ms*44.1);
function makeBand(spanMs:number,offsetMs=0,quiet=false){
 const frameMs=10;
 const envelope=Float32Array.from({length:Math.floor(spanMs/frameMs)},(_,i)=>quiet?0:
  Math.exp(-1 * ((((i*frameMs-offsetMs+250)%500+500)%500-250)/18)**2));
 return {frameMs,envelope};
}
function bands(spanMs:number,offset=0,upperQuiet=false){
 const b=makeBand(spanMs,offset);
 return {all:b,low:b,middle:b,upper:upperQuiet?makeBand(spanMs,offset,true):b};
}
function scenario(restartShift:number,phase=0,upperQuiet=false){
 const nativeFrames=f(90000),prepared=bands(180000,phase,upperQuiet),retained=bands(90000,phase);
 return measureRetainedPocketRegression({bpm:120,nativeFrames,nativeBass:retained,nativeOther:retained,
  baseline:{bands:prepared,entryFrame:0,restartFrame:nativeFrames,endFrame:f(180000)},
  candidate:{bands:prepared,entryFrame:0,restartFrame:nativeFrames+f(restartShift),endFrame:f(180000)}});
}
test("physically shifted reprise must not disconnect retained role across distinct windows",()=>{
 const q=scenario(120);
 assert.equal(q.status,"regression");
 assert(q.summaries.some(s=>s.role==="bass"&&s.windows>=4&&s.worsened===s.windows&&s.medianRepriseChangeMs!>100));
});
test("identical role-relative geometry is not a regression",()=>{
 assert.equal(scenario(0).status,"no-proven-regression");
 assert.equal(scenario(0,75).status,"no-proven-regression");
});
test("a single supported band cannot manufacture independent confidence",()=>{
 const q=scenario(120,0,true);
 assert.equal(q.status,"inconclusive");
 assert(q.summaries.every(s=>s.windows===0));
});
test("a full beat restart is not treated as an offset regression",()=>{
 assert.equal(scenario(500).status,"no-proven-regression");
});
test("intentional nonzero pocket on both passes remains unchanged",()=>{
 const nativeFrames=f(90000),prepared=bands(180000,90),retained=bands(90000);
 const setup={bands:prepared,entryFrame:0,restartFrame:nativeFrames,endFrame:f(180000)};
 assert.equal(measureRetainedPocketRegression({bpm:120,nativeFrames,nativeBass:retained,nativeOther:retained,
  baseline:setup,candidate:{...setup}}).status,"no-proven-regression");
});
test("destroying an established syncopated relationship fails even if absolute phase moves closer to zero",()=>{
 const nativeFrames=f(90000),prepared=bands(180000,120),retained=bands(90000);
 const baseline={bands:prepared,entryFrame:0,restartFrame:nativeFrames,endFrame:f(180000)};
 const candidate={...baseline,restartFrame:nativeFrames+f(120)};
 const q=measureRetainedPocketRegression({bpm:120,nativeFrames,nativeBass:retained,nativeOther:retained,baseline,candidate});
 assert.equal(q.status,"regression");
 assert(q.summaries.some(s=>s.brokenPreviouslyStable>=4&&s.medianDistanceChangeMs!<0));
});
