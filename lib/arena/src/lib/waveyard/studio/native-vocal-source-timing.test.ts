import test from "node:test";import assert from "node:assert/strict";
import {measurePreparedVocalTiming} from "./native-vocal-source-timing";
const sr=8000,F=sr*8;
const pulses:readonly (readonly [number,number])[]=[[.7,1.23],[2.1,2.6],[3.2,3.93],[4.43,4.9],[5.7,6.8],[7.23,7.52]];
function level(t:number,shift=0,drop=false){let e=.001;for(const [a,b] of pulses){if(drop&&a===3.2)continue;const d=t-shift-a,l=b-a;
 if(d>=0&&d<l)e+=.2*Math.min(1,d/.025,(l-d)/.045)*(1+.15*Math.sin(d*27));}return e;}
const pcm=(frames:number,clock:(t:number)=>number,gain=1,shift=0,drop=false)=>Float32Array.from({length:frames*2},(_,i)=>gain*level(clock(Math.floor(i/2)/sr),shift,drop)*Math.sin(Math.floor(i/2)*.219));
const src=pcm(F,t=>t);const linear=[{sourceFrame:0,outputFrame:0},{sourceFrame:F,outputFrame:F}];
test("identity and fader change preserve source-selected attacks and releases",()=>{
 const a=measurePreparedVocalTiming(src,pcm(F,t=>t,.25),sr,linear)!;
 assert(a.sourceEvents>=9);assert(a.rows.filter(x=>x.status==="matched").length>=9);
 assert(a.rows.every(x=>x.lagMs===null||Math.abs(x.lagMs)<=5));});
test("actual delayed vocal envelope is measured, not dismissed as tempo",()=>{
 const a=measurePreparedVocalTiming(src,pcm(F,t=>t,1,.08),sr,linear)!;
 assert(a.rows.filter(x=>x.status==="matched"&&Math.abs(x.lagMs!-80)<=10).length>=9);});
test("missing phrase is not silently deleted from source-selected denominator",()=>{
 const a=measurePreparedVocalTiming(src,pcm(F,t=>t,1,0,true),sr,linear)!;
 const gone=a.rows.filter(x=>x.sourceFrame/sr>3&&x.sourceFrame/sr<4);
 assert(gone.length>=2);assert(gone.every(x=>x.status!=="matched"));assert.deepEqual(a.sourceEvents,measurePreparedVocalTiming(src,src,sr,linear)!.sourceEvents);});
test("nonlinear exact clock predicts source event geometry without a fake shift",()=>{
 const out=sr*9,knots=[{sourceFrame:0,outputFrame:0},{sourceFrame:sr*4,outputFrame:sr*5},{sourceFrame:F,outputFrame:out}];
 const a=measurePreparedVocalTiming(src,pcm(out,t=>t<5?t/1.25:t-1),sr,knots)!;
 assert(a.rows.filter(x=>x.status==="matched").length>=8);assert(a.rows.every(x=>x.lagMs===null||Math.abs(x.lagMs)<=10));});
test("wrong frame endpoints and nonmonotonic knots reject; quiet source abstains",()=>{
 assert.equal(measurePreparedVocalTiming(src,src,sr,[{sourceFrame:0,outputFrame:0},{sourceFrame:F,outputFrame:F-1}]),null);
 assert.equal(measurePreparedVocalTiming(src,src,sr,[{sourceFrame:0,outputFrame:0},{sourceFrame:1,outputFrame:0},{sourceFrame:F,outputFrame:F}]),null);
 assert.equal(measurePreparedVocalTiming(new Float32Array(F*2),src,sr,linear),null);});

test("ongoing level with no corresponding phrase cannot be matched",()=>{
 const constant=Float32Array.from({length:F*2},(_,i)=>.13*Math.sin(Math.floor(i/2)*.219));
 const a=measurePreparedVocalTiming(src,constant,sr,linear)!;
 assert(a.sourceEvents>=9);assert(a.rows.every(x=>x.status!=="matched"));
});
test("a large shift beyond the search is not accepted as an exact match",()=>{
 const a=measurePreparedVocalTiming(src,pcm(F,t=>t,1,.30),sr,linear)!;
 assert(a.rows.filter(x=>x.status==="matched").length<a.sourceEvents/2);
});
