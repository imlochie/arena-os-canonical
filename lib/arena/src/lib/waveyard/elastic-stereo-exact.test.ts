import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {resampleBuffer,pitchShift} from "./elastic";
const sha=(x:Float32Array)=>createHash("sha256").update(Buffer.from(x.buffer,x.byteOffset,x.byteLength)).digest("hex");
test("shared stereo sinc accumulation preserves legacy sample bytes",()=>{
 const x=new Float32Array(44100*2+14);
 for(let i=0;i<x.length/2;i++){if(i%137===0)x[2*i]=.5;if(i%277===13)x[2*i+1]=-.25;if(i%997<7)x[2*i+1]=.125;}
 for(const [rate,frames,expected] of [
  [22050,22054,"9c2c7332e54fc0582e2450a8e71b86407d2f3c8e06e06a0e4351fccd729f4c57"],
  [32000,32005,"1acd40230f72b0edf924bb922c8703845ac10ba13f65c46a0b1fb4ba3844d248"],
  [48000,48008,"6c634af7330ef420cfe7e6b59801998a177362326681c19c3680078a2527e6e1"],
  [88200,88214,"a163f303d1ff3202ef11665d04eb5737903e0c717ef7a3f81ed0f5b610b568c4"],
 ] as const){const y=resampleBuffer(x,44100,rate);assert.equal(y.length,frames*2);assert.equal(sha(y),expected);}
 assert.equal(sha(pitchShift(x,-4,44100)),"4ee2d11900310483909f67c5ccc9009051e2ad0d3c5f54eed634abd6537e33df");
 assert.equal(sha(pitchShift(x,4,44100)),"dbc772ff1f289190cec7f1fc1d0aaa637a169e3dbd55809004462727c12d7e74");
 for(const r of [0,-1,NaN,Infinity,44100])assert.deepEqual(resampleBuffer(x,44100,r),x);
});
