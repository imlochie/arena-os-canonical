import {test} from "node:test";import assert from "node:assert/strict";
import type {NativeRolePcm} from "./native-lead-role-render";
import {compareNativeRhythmBanks,measureNativeRawBankReconstruction,validNativeRawBankReconstruction,type NativeRhythmBankResult} from "./native-rhythm-bank-comparison";
const sourceChecksumSha256="a".repeat(64);
// Bound to the rounded two-half measurements from the real same-source
// 198-second Standard/Deep diagnostic (no recording or reference melody).
const before:NativeRhythmBankResult={jobId:"standard",budget:{version:"original-low-budget-v1",sourceId:"source",sourceChecksumSha256,bank:"four",status:"measured-loss",reason:"measured",halves:[{activeWindows:168,deficitShare:.90,combinedDeltaDb:-2.77,rhythmDeltaDb:-7.47},{activeWindows:170,deficitShare:.947,combinedDeltaDb:-2.87,rhythmDeltaDb:-7.20}]}};
const after:NativeRhythmBankResult={jobId:"deep",budget:{version:"original-low-budget-v1",sourceId:"source",sourceChecksumSha256,bank:"deep",status:"no-consistent-loss",reason:"measured",halves:[{activeWindows:168,deficitShare:.018,combinedDeltaDb:-.30,rhythmDeltaDb:-5.44},{activeWindows:170,deficitShare:.035,combinedDeltaDb:-.37,rhythmDeltaDb:-5.16}]}};
test("exact alternate bank recovers full low end in both halves without claiming rhythm fit",()=>{const r=compareNativeRhythmBanks(before,after);assert.equal(r.recommendedJobId,"deep");assert.equal(r.status,"alternate-recovers-source");assert.match(r.reason,/not a claim/);assert.equal(compareNativeRhythmBanks(after,before).recommendedJobId,null);});
test("a different source, bank identity, window coverage or nonfinite evidence cannot recommend a bank",()=>{for(const b of [{...after,jobId:before.jobId},{...after,budget:{...after.budget,sourceChecksumSha256:"b".repeat(64)}},{...after,budget:{...after.budget,halves:[{...after.budget.halves![0],activeWindows:20},after.budget.halves![1]]}},{...after,budget:{...after.budget,halves:[{...after.budget.halves![0],combinedDeltaDb:NaN},after.budget.halves![1]]}}] as NativeRhythmBankResult[])assert.equal(compareNativeRhythmBanks(before,b).status,"unverified");});
test("a louder reconstructed bank or single-half gain cannot justify switching",()=>{for(const v of [4,-2.7]){const b=structuredClone(after);b.budget.halves![1].combinedDeltaDb=v;assert.equal(compareNativeRhythmBanks(before,b).recommendedJobId,null);}});

const source={sourceId:"source",sourceChecksumSha256,pcm:Float32Array.from([.25,-.5,.5,-.25,0,0,-.125,.25,.125,-.25])};
const roles=["vocals","drums","bass","other"] as const;
const identity={bankFingerprint:"c".repeat(64),model:"deep_4s"};
const makeBank=(data:readonly Float32Array[]):NativeRolePcm[]=>data.map((pcm,i)=>({sourceId:source.sourceId,sourceChecksumSha256,
 role:roles[i]!,sampleRate:44100,stemChecksumSha256:String(i+1).repeat(64),pcm}));
const lane=(f:number)=>Float32Array.from(source.pcm,v=>v*f);
const measure=(data:readonly Float32Array[])=>measureNativeRawBankReconstruction(source,makeBank(data),identity)!;
test("raw reconstruction keeps stored gains and the complete signed stereo frame geometry",()=>{
 const r=measure([lane(.5),lane(0),lane(0),lane(0)]);
 assert.equal(r.version,"raw-primary-bank-reconstruction-v1");assert.equal(r.bankFingerprint,identity.bankFingerprint);
 assert.equal(r.model,identity.model);assert.equal(r.frames,5);assert.equal(r.sampleRate,44100);
 assert.equal(r.full.snrDb,10*Math.log10(4));assert.equal(r.full.combinedDeltaDb,10*Math.log10(.25));
 assert.equal(r.full.signedCorrelation,1);assert.equal(r.full.exactSum,false);
 assert.deepEqual(r.quarters.map(w=>[w.startFrame,w.endFrame]),[[0,1],[1,2],[2,3],[3,5]]);
 assert.equal(r.quarters[2]!.snrDb,null);assert.equal(r.quarters[2]!.signedCorrelation,null);
 assert.equal(r.full.residualMeanSquare,r.full.sourceMeanSquare/4);
 assert.deepEqual(r.roles.map(x=>x.role),roles);
});
test("perfect reconstruction cannot certify swapped roles, one full-source lane, or equal-and-opposite leakage",()=>{
 const noise=Float32Array.from(source.pcm,(_,i)=>i%2?.125:-.125);
 const a=measure([lane(.25),lane(.25),lane(.25),lane(.25)]);
 const assigned=measure([lane(.25),lane(.75),lane(0),lane(0)]),swapped=measure([lane(.75),lane(.25),lane(0),lane(0)]);
 assert.deepEqual(assigned.full,swapped.full);
 const b=measure([lane(1),lane(0),lane(0),lane(0)]);
 const c=measure([lane(0),lane(0),lane(0),lane(1)]);
 const d=measure([lane(1),noise,Float32Array.from(noise,v=>-v),lane(0)]);
 for(const r of [a,b,c,d,assigned,swapped]){assert.equal(r.full.exactSum,true);assert.equal(r.full.snrDb,null);assert.equal(r.full.residualMeanSquare,0);assert.equal(r.roleQuality,"not-established");}
});
test("inverted polarity or wrong-coordinate bank is measured as raw error, not repaired by gain alignment",()=>{
 const r=measure([lane(-1),lane(0),lane(0),lane(0)]);
 assert.equal(r.full.signedCorrelation,-1);assert.equal(r.full.combinedDeltaDb,0);assert.equal(r.full.snrDb,10*Math.log10(.25));
 const tail=lane(1);tail[tail.length-1]=0;
 const t=measure([tail,lane(0),lane(0),lane(0)]);
 assert.equal(t.quarters[0]!.exactSum,true);assert.equal(t.quarters[3]!.exactSum,false);
 assert.ok(t.full.residualMeanSquare>0);
});
test("only complete exact-identity primary geometry is measured; incomplete, correction and nonfinite refused",()=>{
 const valid=makeBank([lane(1),lane(0),lane(0),lane(0)]);
 for(const b of [valid.slice(1),[...valid,{...valid[0]!,role:"guitar"}],
  [{...valid[0]!,sourceChecksumSha256:"d".repeat(64)},...valid.slice(1)],
  [{...valid[0]!,stemChecksumSha256:""},...valid.slice(1)],[{...valid[0]!,pcm:Float32Array.of(1,2)},...valid.slice(1)],
  [{...valid[0]!,pcm:Float32Array.from(source.pcm,()=>NaN)},...valid.slice(1)]])assert.equal(measureNativeRawBankReconstruction(source,b as NativeRolePcm[],identity),null);
 assert.equal(measureNativeRawBankReconstruction(source,valid,{...identity,bankFingerprint:"bad"}),null);
 const deep=[...valid,{...valid[1]!,role:"piano" as const,stemChecksumSha256:"6".repeat(64)},{...valid[1]!,role:"guitar" as const,stemChecksumSha256:"5".repeat(64)}];
 const r=measureNativeRawBankReconstruction(source,deep,identity)!;assert.equal(r.roles.length,6);assert.equal(r.full.exactSum,true);
});
test("descriptive reconstruction never modifies previous recommendation criteria or selected bank",()=>{
 const perfect=measure([lane(1),lane(0),lane(0),lane(0)]),poor=measure([lane(-1),lane(0),lane(0),lane(0)]);
 const observed=compareNativeRhythmBanks({...before,reconstruction:perfect},{...after,reconstruction:poor});
 const original=compareNativeRhythmBanks(before,after);
 assert.equal(observed.status,original.status);assert.equal(observed.recommendedJobId,original.recommendedJobId);
 assert.equal(observed.reason,original.reason);assert.equal(observed.banks[0].reconstruction,perfect);
});

test("browser reply evidence rejects stale bank identities and malformed quarter or numeric data",()=>{
 const r=measure([lane(.5),lane(0),lane(0),lane(0)]),bank={fingerprint:identity.bankFingerprint,model:identity.model,roles};
 const checked=(v:typeof r)=>validNativeRawBankReconstruction(v,source.sourceId,sourceChecksumSha256,bank);
 assert.equal(checked(r),true);
 for(const v of [{...r,bankFingerprint:"d".repeat(64)},{...r,model:"stems_4"},
   {...r,quarters:[{...r.quarters[0]!,endFrame:2},...r.quarters.slice(1)]},
   {...r,full:{...r.full,snrDb:NaN}},{...r,full:{...r.full,snrDb:77}},
   {...r,full:{...r.full,signedCorrelation:0}},
   {...r,full:{...r.full,sourceMeanSquare:r.full.sourceMeanSquare*2,bankMeanSquare:r.full.bankMeanSquare*2,residualMeanSquare:r.full.residualMeanSquare*2}},
   {...r,roles:[{...r.roles[0]!,stemChecksumSha256:["1".repeat(64)] as unknown as string},...r.roles.slice(1)]},
   {...r,roles:[r.roles[0]!,r.roles[0]!,...r.roles.slice(2)]}])assert.equal(checked(v),false);
});

test("reply reconciliation accepts exact sum, opposite polarity and silence at every quarter without a numerical floor",()=>{
 const bank={fingerprint:identity.bankFingerprint,model:identity.model,roles};
 for(const r of [measure([lane(1),lane(0),lane(0),lane(0)]),measure([lane(-1),lane(0),lane(0),lane(0)]),
  measure([lane(0),lane(0),lane(0),lane(0)])])assert(validNativeRawBankReconstruction(r,source.sourceId,sourceChecksumSha256,bank));
 const quiet={...source,pcm:Float32Array.from(source.pcm,()=>0)};
 const r=measureNativeRawBankReconstruction(quiet,makeBank([lane(0),lane(0),lane(0),lane(0)]),identity)!;
 assert(validNativeRawBankReconstruction(r,source.sourceId,sourceChecksumSha256,bank));
});
