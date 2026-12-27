import {test} from "node:test";
import assert from "node:assert/strict";
import {proposeNativeCrossPulse} from "./native-cross-pulse";
const frameMs=10;
const pulse=(p:number,len=12000)=>({frameMs,envelope:Float32Array.from({length:len},(_,i)=>Math.pow(Math.max(0,Math.cos(i*frameMs*2*Math.PI/p)),6))});
test("two native pulses and three donor pulses independently repeat; choose minimal stretch",()=>{
 const x=proposeNativeCrossPulse({leadBpm:90,donorBpm:135,usualRatio:.75,lead:pulse(2*60000/90),donor:pulse(3*60000/135)});
 assert(x);assert.equal(x.durationRatio,1);assert.equal(x.leadBeats,2);assert.equal(x.donorBeats,3);
});
test("close bpm ratio is not permission to change clock without repeated active rhythm",()=>{
 const silence={frameMs,envelope:new Float32Array(12000)};
 assert.equal(proposeNativeCrossPulse({leadBpm:90,donorBpm:135,usualRatio:.75,lead:pulse(1333.33),donor:silence}),null);
 const later=pulse(1333.33);later.envelope.fill(0,6000);
 assert.equal(proposeNativeCrossPulse({leadBpm:90,donorBpm:135,usualRatio:.75,lead:pulse(1333.33),donor:later}),null);
 assert.equal(proposeNativeCrossPulse({leadBpm:90,donorBpm:135,usualRatio:1,lead:pulse(1333.33),donor:pulse(1333.33)}),null);
 assert.equal(proposeNativeCrossPulse({leadBpm:90,donorBpm:120,usualRatio:.75,lead:pulse(1333.33),donor:pulse(1333.33)}),null);
});
