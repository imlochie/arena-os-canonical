import type {NativeRhythmSourceBudget} from "./native-rhythm-source-budget";

export type NativeRhythmBankResult={jobId:string;budget:NativeRhythmSourceBudget};
export type NativeRhythmBankComparison={
 version:"rhythm-bank-comparison-v1";sourceId:string;sourceChecksumSha256:string;
 banks:[NativeRhythmBankResult,NativeRhythmBankResult];
 status:"alternate-recovers-source"|"no-verified-alternate"|"unverified";
 recommendedJobId:string|null;reason:string;
};
const sha=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
const validHalves=(r:NativeRhythmSourceBudget)=>r.status!=="unverified"&&r.halves?.length===2&&r.halves.every(h=>
 Number.isSafeInteger(h.activeWindows)&&h.activeWindows>=20&&Number.isFinite(h.deficitShare)&&h.deficitShare>=0&&h.deficitShare<=1&&
 Number.isFinite(h.combinedDeltaDb)&&Number.isFinite(h.rhythmDeltaDb));
/** Compare only complete separation banks for the SAME original. Do not
 * certify an isolated instrument, clock, or a musical fit from energy. */
export function compareNativeRhythmBanks(a:NativeRhythmBankResult,b:NativeRhythmBankResult):NativeRhythmBankComparison{
 const x=a.budget,y=b.budget;
 const base={version:"rhythm-bank-comparison-v1" as const,sourceId:x.sourceId,sourceChecksumSha256:x.sourceChecksumSha256,banks:[a,b] as [NativeRhythmBankResult,NativeRhythmBankResult]};
 if(!a.jobId||!b.jobId||a.jobId===b.jobId||!x.sourceId||x.sourceId!==y.sourceId||!sha(x.sourceChecksumSha256)||x.sourceChecksumSha256!==y.sourceChecksumSha256||
   !validHalves(x)||!validHalves(y)||x.halves!.some((h,i)=>h.activeWindows!==y.halves![i]!.activeWindows))
  return {...base,status:"unverified",recommendedJobId:null,reason:"Both exact complete source banks need comparable low-frequency observations."};
 // Compare absolute distance from the original, not louder-is-better.
 // Both halves must recover at least 1.5 dB and end within 1.5 dB of it.
 const recovered=x.status==="measured-loss"&&y.status==="no-consistent-loss"&&x.halves!.every((h,i)=>{
  const z=y.halves![i]!;return h.combinedDeltaDb<=-2&&h.deficitShare>=.6&&
    Math.abs(z.combinedDeltaDb)<=1.5&&Math.abs(h.combinedDeltaDb)-Math.abs(z.combinedDeltaDb)>=1.5;
 });
 return recovered?{...base,status:"alternate-recovers-source",recommendedJobId:b.jobId,
  reason:"The alternate complete bank more closely preserves the original low end in both halves. This supports auditioning the complete bank, not a claim that its Bass, Drums or timing are better."}:
  {...base,status:"no-verified-alternate",recommendedJobId:null,reason:"No independently measured complete-bank recovery justifies changing the selected separation."};
}
