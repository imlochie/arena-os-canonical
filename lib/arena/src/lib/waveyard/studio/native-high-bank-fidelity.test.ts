import {test} from "node:test";
import assert from "node:assert/strict";
import {measureNativeHighBankFidelity} from "./native-high-bank-fidelity";
import {closerNativeHighWaveform,recoveredNativeHighBank,validNativeHighBankFidelity,type NativeHighBankFidelity} from "./native-high-bank-fidelity-geometry";
import {compareNativeRhythmBanks,type NativeRhythmBankResult} from "./native-rhythm-bank-comparison";
const sr=44100,n=45*sr,h=(x:string)=>x.repeat(64),id="source",sha=h("a");
const budget={version:"original-low-budget-v1" as const,sourceId:id,sourceChecksumSha256:sha,bank:"four" as const,status:"no-consistent-loss" as const,reason:"verified",halves:[0,1].map(()=>({activeWindows:80,deficitShare:.1,combinedDeltaDb:-.2,rhythmDeltaDb:-2})) as [{activeWindows:number;deficitShare:number;combinedDeltaDb:number;rhythmDeltaDb:number},{activeWindows:number;deficitShare:number;combinedDeltaDb:number;rhythmDeltaDb:number}]};
const make=(level:number,corr:number):NativeHighBankFidelity=>({version:"complete-bank-upper-spectrum-v1",sourceId:id,sourceChecksumSha256:sha,frames:n,halves:[0,1].map(()=>({activeWindows:80,combinedDeltaDb:level,medianDeltaDb:level,deficitShare:level<-1?.8:.1,correlation:corr,gainAlignedResidualDb:10*Math.log10(Math.max(1e-12,1-corr*corr))})) as NativeHighBankFidelity["halves"]});
test("upper-spectrum alternate requires both original fidelity and energy recovery, without low-end damage",()=>{
 const a=make(-4,.72),b=make(-.9,.98);
 assert(validNativeHighBankFidelity(a,id,sha));assert(recoveredNativeHighBank(a,b));
 const first:NativeRhythmBankResult={jobId:"A",budget,high:a},second:NativeRhythmBankResult={jobId:"B",budget,high:b};
 assert.equal(compareNativeRhythmBanks(first,second).status,"alternate-retains-upper-spectrum");
 assert.equal(compareNativeRhythmBanks(first,second).recommendedJobId,"B");
 assert.equal(compareNativeRhythmBanks(second,first).recommendedJobId,null);
 assert.equal(compareNativeRhythmBanks(first,{...second,budget:{...budget,halves:budget.halves.map(h=>({...h,combinedDeltaDb:-3})) as typeof budget.halves}}).recommendedJobId,null);
 for(const bad of [make(-.9,.72),make(4,.98),{...b,frames:n+1},{...b,sourceChecksumSha256:h("b")},{...b,halves:[b.halves[0],{...b.halves[1],activeWindows:23}] as typeof b.halves},{...b,halves:[b.halves[0],{...b.halves[1],gainAlignedResidualDb:-80}] as typeof b.halves}]){
  assert.equal(compareNativeRhythmBanks(first,{...second,high:bad}).recommendedJobId,null);
 }
});
test("actual diagnostic stereo high-band source recovery rejects gain-only or misbound banks",()=>{
 const original=new Float32Array(n*2),old=new Float32Array(n*2),improved=new Float32Array(n*2),gainOnly=new Float32Array(n*2),silence=new Float32Array(n*2);
 for(let i=0;i<n;i++){const v=.04*Math.sin(2*Math.PI*3500*i/sr),other=.015*Math.sin(2*Math.PI*4700*i/sr);
  for(const c of [0,1]){const x=c?-1:1;original[2*i+c]=x*v;old[2*i+c]=x*(.55*v+other);improved[2*i+c]=x*(.9*v+.15*other);gainOnly[2*i+c]=old[2*i+c]!*1.5;}}
 const bank=(d:Float32Array)=>(["vocals","drums","bass","other"] as const).map((role,i)=>({role,sourceId:id,sourceChecksumSha256:sha,stemChecksumSha256:h(String(i+1)),sampleRate:44100,pcm:role==="drums"?d:silence}));
 const s={sourceId:id,sourceChecksumSha256:sha,pcm:original};
 const a=measureNativeHighBankFidelity(s,bank(old)),b=measureNativeHighBankFidelity(s,bank(improved)),c=measureNativeHighBankFidelity(s,bank(gainOnly));assert(a&&b&&c);
 assert(recoveredNativeHighBank(a,b));assert(!recoveredNativeHighBank(a,c));
 assert(Math.abs(a.halves[0].gainAlignedResidualDb-c.halves[0].gainAlignedResidualDb)<.001);
 assert.equal(measureNativeHighBankFidelity(s,bank(old).map(x=>({...x,sourceChecksumSha256:h("b")}))),null);
});

test("waveform recovery is a distinct finding, not an energy-recovery claim",()=>{
 const a=make(-2.7,.84),b=make(-2.1,.998);
 assert(!recoveredNativeHighBank(a,b));assert(closerNativeHighWaveform(a,b));
 assert.equal(compareNativeRhythmBanks({jobId:"A",budget,high:a},{jobId:"B",budget,high:b}).status,"alternate-preserves-upper-waveform");
 assert(!closerNativeHighWaveform(a,make(-3.8,.998)));
 assert(!closerNativeHighWaveform(a,make(-2.1,.94)));
});
