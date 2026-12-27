import {describe,it} from "node:test";import assert from "node:assert/strict";import * as api from "./elastic";import {guardTrain,interleave,fallbackCases,exactHash,GUARD_FS,GUARD_ONSETS_S} from "./elastic-drum-attack-fixtures";
function score(a:Float32Array,ideal:Float32Array,r:number,onsets:number[]){const w=Math.round(.015*GUARD_FS);const peak=(z:Float32Array,i:number)=>{let p=0,j=i;for(let t=Math.max(0,i-w);t<Math.min(z.length,i+w);t++)if(Math.abs(z[t]!)>p){p=Math.abs(z[t]!);j=t;}return {p,j};};const ratios=[],errs=[];for(const t of onsets){const at=Math.round(t*r*GUARD_FS),x=peak(a,at),y=peak(ideal,at);ratios.push(x.p/Math.max(y.p,1e-9));errs.push(Math.abs(x.j-y.j)/GUARD_FS*1000);}return {mean:ratios.reduce((a,b)=>a+b,0)/ratios.length,min:Math.min(...ratios),err:errs.reduce((a,b)=>a+b,0)/errs.length};}
describe("explicit drum attack alignment",()=>{
 it("preserves the existing timeStretch and pitch paths and abstains outside ratio bounds",async()=>{
  const got=await fallbackCases(api);assert.equal(got["pitchShift -7st"]!.sha256,"dbea92ba07636cb1f1271d5eb15f6a68e3498e76396bbd14c1812603ee7d34ec");
  const x=interleave(guardTrain(1));for(const r of [.67,.7,1,1.5])assert.equal(await exactHash(api.timeStretchDrumAttacks(x,r,GUARD_FS)),await exactHash(api.timeStretch(x,r,GUARD_FS)));
  const trace=api.inspectTimeStretchChoices(x,1.024389054588897,GUARD_FS);
  assert.equal(trace.choices.length,154);
  assert.equal(await exactHash(trace.pcm),"23f9edd1716d24774232c27de09b81ca8e3aaacdbb90c4832f9e257840f660ef");
  assert.equal(await exactHash(api.timeStretch(x,1.024389054588897,GUARD_FS)),await exactHash(trace.pcm));
  assert.notEqual(await exactHash(api.timeStretchDrumAttacks(x,1.024389054588897,GUARD_FS)),await exactHash(trace.pcm));

 });
 it("improves both channels over the existing timeStretch on held-out calibration signals",()=>{
  const variants=[{}, {wNoise:0},{wSine:0},{stereo:false},{rests:false},{onsetsS:[.1,.35,.6,.85,1.1,1.35,1.6,1.85,2.1,2.35,2.6]}];
  for(const [r,mode] of [[.8,"quality"],[.93,"fast"],[1.08,"fast"],[1.25,"quality"],[1.4,"quality"]] as const)for(const v of variants){const input=guardTrain(1,v),ideal=guardTrain(r,v),x=interleave(input),old=api.timeStretch(x,r,GUARD_FS,undefined,mode),next=api.timeStretchDrumAttacks(x,r,GUARD_FS,mode);
   assert.equal(next.length,2*Math.round(input.left.length*r));
   for(let ch=0;ch<2;ch++){const baseline=score(Float32Array.from({length:old.length/2},(_,i)=>old[i*2+ch]!),ch===0?ideal.left:ideal.right,r,v.onsetsS??GUARD_ONSETS_S),candidate=score(Float32Array.from({length:next.length/2},(_,i)=>next[i*2+ch]!),ch===0?ideal.left:ideal.right,r,v.onsetsS??GUARD_ONSETS_S);assert(candidate.mean>=baseline.mean-.001);assert(candidate.min>=baseline.min-.001);assert(candidate.err<=baseline.err+.25);}
  }
 });
});
