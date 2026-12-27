import {test} from "node:test";
import assert from "node:assert/strict";
import {nativeVolumeEvaluator} from "./native-volume-curve";
import {evaluateAutomation} from "../types/arrangement-automation";
test("exact sample-frame volume curve follows existing automation at boundaries and seeks",()=>{
 const points=[{timelineMs:100,value:.2},{timelineMs:200,value:.8},{timelineMs:350,value:.4}];
 const f=nativeVolumeEvaluator(points,1);
 for(const frame of [0,4409,4410,4411,8820,9000,15434,15435,22050,999,5000,0]){
  const t=frame/44.1;assert(Math.abs(f(t)-evaluateAutomation(points,t,1))<1e-12);
 }
 assert.equal(nativeVolumeEvaluator([], .65)(1000),.65);
});
