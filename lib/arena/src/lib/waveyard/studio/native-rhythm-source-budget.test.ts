import {test} from "node:test";import assert from "node:assert/strict";import {measureNativeRhythmSourceBudget,nativeRhythmSourceRefusal} from "./native-rhythm-source-budget";import type {NativeRolePcm} from "./native-lead-role-render";
const frames=44100*24,sourceId="fixture",sourceChecksumSha256="a".repeat(64);
function fixture(first:number,second:number,amp=.25,other=false){const source=new Float32Array(frames*2),bass=new Float32Array(source.length),o=new Float32Array(source.length);for(let i=0;i<frames;i++){const x=amp*Math.sin(2*Math.PI*75*i/44100);source[i*2]=source[i*2+1]=x;const y=x*(i<frames/2?first:second);if(other){o[i*2]=o[i*2+1]=y;}else bass[i*2]=bass[i*2+1]=y;}
const roles=["vocals","drums","bass","other"] as const;const bank=roles.map((role,i)=>({role,sourceId,sourceChecksumSha256,stemChecksumSha256:String(i+1).repeat(64),sampleRate:44100 as const,pcm:role==="bass"?bass:role==="other"?o:new Float32Array(source.length)})) as NativeRolePcm[];return {original:{sourceId,sourceChecksumSha256,pcm:source},bank};}
test("complete original reconstruction does not flag a loss",()=>{const f=fixture(1,1),x=measureNativeRhythmSourceBudget(f.original,f.bank);assert.equal(x.status,"no-consistent-loss");assert(x.halves?.every(h=>Math.abs(h.combinedDeltaDb)<.01));});
test("consistent four dB loss is flagged without choosing a gain",()=>{const f=fixture(.63,.63),x=measureNativeRhythmSourceBudget(f.original,f.bank);assert.equal(x.status,"measured-loss");assert(x.halves?.every(h=>h.combinedDeltaDb< -3.9&&h.deficitShare===1));assert(!("gain" in x));});
test("one half alone is not a complete-source loss",()=>{const f=fixture(.63,1);assert.equal(measureNativeRhythmSourceBudget(f.original,f.bank).status,"no-consistent-loss");});
test("a low end belonging to Instruments is not missing Bass",()=>{const f=fixture(1,1,.25,true),x=measureNativeRhythmSourceBudget(f.original,f.bank);assert.equal(x.status,"no-consistent-loss");assert(x.halves?.every(h=>h.rhythmDeltaDb< -30));});
test("quiet and mismatched banks abstain",()=>{const q=fixture(.1,.1,.0001);assert.equal(measureNativeRhythmSourceBudget(q.original,q.bank).status,"unverified");const f=fixture(1,1);f.bank[0]!.sourceChecksumSha256="b".repeat(64);assert.equal(measureNativeRhythmSourceBudget(f.original,f.bank).status,"unverified");});

test("an unavailable fit reports measured source loss without promising a correction",()=>{const f=fixture(.63,.63),budget=measureNativeRhythmSourceBudget(f.original,f.bank);assert.match(nativeRhythmSourceRefusal("Fit refused.",budget),/Fit refused\. Low-end source loss:.*4\.0 \/ 4\.0 dB.*no stem was boosted or replaced/);assert.equal(nativeRhythmSourceRefusal("Fit refused.",undefined),"Fit refused.");const q=fixture(1,1);assert.equal(nativeRhythmSourceRefusal("Fit refused.",measureNativeRhythmSourceBudget(q.original,q.bank)),"Fit refused.");});
function deepFixture(mode:"guitar-first"|"vocal-only"|"cancel"){
 const f=fixture(1,1),source=f.original.pcm,bass=f.bank.find(s=>s.role==="bass")!.pcm,vocals=f.bank.find(s=>s.role==="vocals")!.pcm;
 const guitar=new Float32Array(source.length),piano=new Float32Array(source.length);
 for(let i=0;i<source.length;i++){
  if(mode==="guitar-first"&&i<source.length/2){guitar[i]=bass[i]!;bass[i]=0;}
  if(mode==="vocal-only"){vocals[i]=bass[i]!;bass[i]=0;}
  if(mode==="cancel"){guitar[i]=source[i]!;piano[i]=-source[i]!;}
 }
 f.bank.push({role:"guitar",sourceId,sourceChecksumSha256,stemChecksumSha256:"5".repeat(64),sampleRate:44100,pcm:guitar},{role:"piano",sourceId,sourceChecksumSha256,stemChecksumSha256:"6".repeat(64),sampleRate:44100,pcm:piano});
 return f;
}
test("Deep guitar can carry the low end of a retained backing, not Bass",()=>{
 const f=deepFixture("guitar-first"),a=measureNativeRhythmSourceBudget(f.original,f.bank);
 assert.equal(a.status,"no-consistent-loss");assert.deepEqual(a.deepInstrumentSupport?.map(r=>r.half),[0]);
 assert(a.deepInstrumentSupport![0]!.contributionDb>30);assert(Math.abs(a.deepInstrumentSupport![0]!.backingDeltaDb)<.01);
});
test("low end in original vocals cannot certify Deep backing support",()=>{
 const f=deepFixture("vocal-only"),a=measureNativeRhythmSourceBudget(f.original,f.bank);
 assert.equal(a.status,"no-consistent-loss");assert.equal(a.deepInstrumentSupport,undefined);
});
test("opposite-phase extra lanes do not claim additive backing support",()=>{
 const f=deepFixture("cancel"),a=measureNativeRhythmSourceBudget(f.original,f.bank);
 assert.equal(a.status,"no-consistent-loss");assert.equal(a.deepInstrumentSupport,undefined);
});