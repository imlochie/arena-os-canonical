import {test} from "node:test";
import assert from "node:assert/strict";
import {refineVerifiedNativeClock,refineNearUnityNativeRatio} from "./native-clock-refinement";
const grid=(bpm:number)=>Array.from({length:300},(_,i)=>Math.round(i*60000/bpm+60+18*Math.sin(i)));
const call=(g:readonly number[],bpm=123)=>refineVerifiedNativeClock({bpm,confidence:.9,durationMs:g.at(-1)!+300,beatGridMs:g});
test("recover fractional tempo hidden by coarse autocorrelation bin",()=>{
 const a=call(grid(122.98)),b=call(grid(124.025));assert(a&&b);
 assert(Math.abs(a.bpm-122.98)<.001);assert(Math.abs(b.bpm-124.025)<.001);
 assert(Math.abs(a.bpm/b.bpm-.99157)<.0001);
});
test("abstain on tempo changes, missing beat, low confidence, or incomplete grid",()=>{
 const g=grid(123);const unstable=g.map((x,i)=>x+Math.max(0,i-150)*5);
 assert.equal(call(unstable),null);
 assert.equal(call(g.filter((_,i)=>i!==130)),null);
 assert.equal(refineVerifiedNativeClock({bpm:123,confidence:.5,durationMs:g.at(-1)!+300,beatGridMs:g}),null);
 assert.equal(refineVerifiedNativeClock({bpm:123,confidence:.9,durationMs:g.at(-1)!*1.4,beatGridMs:g}),null);
});

test("retain a small but consequential drift only for two verified full clocks",()=>{
 const profile=(bpm:number)=>{const g=grid(bpm);return {bpm:123,confidence:.9,durationMs:g.at(-1)!+300,beatGridMs:g};};
 const a=profile(122.98),b=profile(124.025);
 const x=refineNearUnityNativeRatio({lead:a,donor:b,usualRatio:1});assert(x);assert(x.estimatedDriftMs>500);
 assert(Math.abs(x.durationRatio-124.025/122.98)<.0001);
 assert.equal(refineNearUnityNativeRatio({lead:a,donor:b,usualRatio:1.06}),null);
 assert.equal(refineNearUnityNativeRatio({lead:a,donor:a,usualRatio:1}),null);
});

import {refineSelectedNativeRatio} from "./native-clock-refinement";
test("refine non-unity and crosspulse choices without changing pulse family or rescuing rejected coarse warps",()=>{
 const profile=(bpm:number,coarse:number)=>{const g=grid(bpm);return {bpm:coarse,confidence:.9,durationMs:g.at(-1)!+300,beatGridMs:g};};
 const lead=profile(99.85,100),donor=profile(90.92,91);
 const x=refineSelectedNativeRatio({lead,donor,usualRatio:.91});assert(x);assert(Math.abs(x.durationRatio-90.92/99.85)<.0001);
 const a=profile(90.1,90),b=profile(134.7,135);
 const cross=refineSelectedNativeRatio({lead:a,donor:b,usualRatio:1,family:2/3});assert(cross);assert(Math.abs(cross.durationRatio-134.7/90.1*2/3)<.0001);
 assert.equal(refineSelectedNativeRatio({lead:a,donor:b,usualRatio:.74}),null);
 assert.equal(refineSelectedNativeRatio({lead:a,donor:b,usualRatio:1,family:1}),null);
 assert.equal(refineSelectedNativeRatio({lead:{...lead,confidence:.5},donor,usualRatio:.91}),null);
});
