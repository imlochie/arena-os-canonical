import assert from "node:assert/strict";
import test from "node:test";
import {classifyNativeStartupFault} from "./waveyard-native-startup-fault-classification.mjs";

test("classifies an independently observed impossible source origin",()=>{
 assert.equal(classifyNativeStartupFault({reportedImpossibleCount:1,badRows:[],firstPauseAt:500}),"impossible-source-origin");
});

test("accepts repeated measured PCM clock-split windows when DOM origin is plausible",()=>{
 const badRows=[{at:310},{at:345},{at:380}];
 assert.equal(classifyNativeStartupFault({reportedImpossibleCount:0,badRows,firstPauseAt:410}),"measured-cross-lane-clock-split");
});

test("does not call one transient, post-stop, or healthy-only row a startup fault",()=>{
 assert.equal(classifyNativeStartupFault({reportedImpossibleCount:0,badRows:[{at:310}],firstPauseAt:410}),null);
 assert.equal(classifyNativeStartupFault({reportedImpossibleCount:0,badRows:[{at:310},{at:345}],firstPauseAt:330}),null);
 assert.equal(classifyNativeStartupFault({reportedImpossibleCount:0,badRows:[{at:310},{at:325}],firstPauseAt:410}),null);
 assert.equal(classifyNativeStartupFault({reportedImpossibleCount:0,badRows:[{at:310},{at:345}],firstPauseAt:null}),null);
});
