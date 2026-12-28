import test from "node:test";
import assert from "node:assert/strict";
import {screenQuietPockets,refineQuietPocket} from "./quiet-pocket-refine";
const sr=44100;
function signal({anti=false,quietNoise=0,click=false}={}){
 const x=new Float32Array(sr*4*2);
 for(let i=0;i<x.length/2;i++){const t=i/sr,active=t<.5||(t>=1&&t<2)||(t>=2.5);const f=active?.3*Math.sin(i*.09):quietNoise*Math.sin(i*.14);x[2*i]=f;x[2*i+1]=anti?-f:f;}
 if(click){for(let j=Math.round(sr*.72);j<Math.round(sr*.72)+8;j++)x[j*2]=.6;}
 return x;
}
function bytes(x:Float32Array){return Buffer.from(x.buffer,x.byteOffset,x.byteLength);}
function options(pcm:Float32Array,shiftFrames:number){
 const gaps=screenQuietPockets(pcm,sr)!.gaps;
 return {pcm,sampleRate:sr,leftGapStartFrame:gaps[0]?.startFrame??-1,rightGapStartFrame:gaps[1]?.startFrame??-1,shiftFrames,placementEvidence:"verified caller-selected cue"};
}
test("both signs move exact whole protected phrase, no pitch or duration change",()=>{
 for(const shift of [-Math.round(.048*sr),Math.round(.048*sr)]){
  const pcm=signal({quietNoise:.0001}),orig=bytes(pcm).slice(),o=options(pcm,shift),res=refineQuietPocket(o);
  assert.equal(res.status,"accepted");if(res.status!=="accepted")return;
  assert.equal(res.pcm.length,pcm.length);assert.equal(res.targetPhrase.startFrame-res.sourcePhrase.startFrame,shift);
  assert.deepEqual(bytes(res.pcm.subarray(2*res.targetPhrase.startFrame,2*res.targetPhrase.endFrame)),bytes(pcm.subarray(2*res.sourcePhrase.startFrame,2*res.sourcePhrase.endFrame)));
  const {startFrame,endFrame}=res.sourceClockUnchangedOutside;
  assert.deepEqual(bytes(res.pcm.subarray(0,2*startFrame)),bytes(pcm.subarray(0,2*startFrame)));
  assert.deepEqual(bytes(res.pcm.subarray(2*endFrame)),bytes(pcm.subarray(2*endFrame)));
  // Join samples retain endpoints exactly, including nonzero quiet background.
  for(const [s,t] of [[startFrame,startFrame],[res.sourcePhrase.startFrame-1,res.targetPhrase.startFrame-1],[res.sourcePhrase.endFrame,res.targetPhrase.endFrame],[endFrame-1,endFrame-1]])assert.deepEqual(res.pcm.slice(t*2,t*2+2),pcm.slice(s*2,s*2+2));
  assert.deepEqual(bytes(pcm),orig);
 }
});
test("stereo cancellation is not silence",()=>{const x=signal({anti:true});assert.equal(screenQuietPockets(x,sr)!.gaps.length,2);assert.equal(screenQuietPockets(x.map((_,i)=>.2*Math.sin(Math.floor(i/2)*.1)*(i%2?-1:1)),sr)!.gaps.length,0);});
test("quiet breath-like signal is not automatically deleted",()=>assert.equal(screenQuietPockets(signal({quietNoise:.008}),sr)!.gaps.length,0));
test("brief high peak vetoes a candidate quiet region",()=>{const s=screenQuietPockets(signal({click:true}),sr)!;const click=Math.round(.72*sr);assert.ok(s.gaps.every(g=>!(g.startFrame<=click&&click<g.endFrame)));});
test("all silence and unbounded edge not treated as an interior phrase",()=>{assert.equal(screenQuietPockets(new Float32Array(sr*4),sr)!.gaps.length,0);const x=signal();x.fill(0,0,sr);assert.equal(screenQuietPockets(x,sr)!.gaps.length,1);});
test("stale coordinates, large shift, missing cue and corrupted waveform abstain",()=>{const x=signal(),o=options(x,2000);assert.equal(refineQuietPocket({...o,leftGapStartFrame:o.leftGapStartFrame+1}).status,"abstain");assert.equal(refineQuietPocket({...o,shiftFrames:sr}).status,"abstain");assert.equal(refineQuietPocket({...o,placementEvidence:""}).status,"abstain");x[19]=NaN;assert.equal(refineQuietPocket(o).status,"abstain");});
test("zero shift exact and short gap refuses oversized movement",()=>{const x=signal(),o=options(x,0);const zero=refineQuietPocket(o);assert.equal(zero.status,"accepted");if(zero.status==="accepted")assert.deepEqual(bytes(zero.pcm),bytes(x));const y=signal();for(let i=sr*.5|0;i<sr*.77;i++)y[i*2]=y[i*2+1]=.2*Math.sin(i*.1);assert.equal(refineQuietPocket(options(y,Math.round(sr*.075))).status,"abstain");});
