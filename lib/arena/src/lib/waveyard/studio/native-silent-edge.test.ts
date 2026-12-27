import {test} from "node:test";
import assert from "node:assert/strict";
import {measureNativeSilentEdges} from "./native-silent-edge";
const SR=44100;
const audio=(first:number,last:number)=>Float32Array.from({length:SR*8*2},(_,i)=>{const t=i/2/SR;return t>=first&&t<last?.1*Math.sin(i*.02):0;});
test("all selected roles must corroborate a shared quiet edge",()=>{
 const x=measureNativeSilentEdges([{role:"vocals",pcm:audio(.3,7.3),protectedMs:[240]},{role:"drums",pcm:audio(.1,7.7),protectedMs:[]}]);
 assert(x);assert.equal(x.leadingFrames,4410);assert.equal(x.trailingFrames,13230);
});
test("quiet pitched or attack evidence protects the source, and collapsed lane cannot claim silence",()=>{
 const x=measureNativeSilentEdges([{role:"vocals",pcm:audio(.5,7),protectedMs:[160,7800]}]);
 assert(x);assert(x.leadingFrames<=Math.floor(.125*SR));assert(x.trailingFrames<=Math.floor(.165*SR));
 assert.equal(measureNativeSilentEdges([{role:"vocals",pcm:new Float32Array(SR*8*2),protectedMs:[]}]),null);
});
