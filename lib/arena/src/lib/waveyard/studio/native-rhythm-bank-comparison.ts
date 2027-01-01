import {closerNativeHighWaveform,recoveredNativeHighBank,validNativeHighBankFidelity,type NativeHighBankFidelity} from "./native-high-bank-fidelity-geometry";
import type {NativeRolePcm} from "./native-lead-role-render";
import type {NativeRhythmSourceBudget} from "./native-rhythm-source-budget";

export type NativeRhythmBankResult={jobId:string;budget:NativeRhythmSourceBudget;high?:NativeHighBankFidelity;reconstruction?:NativeRawBankReconstruction};
export type NativeRhythmBankComparison={
 version:"rhythm-bank-comparison-v1";sourceId:string;sourceChecksumSha256:string;
 banks:[NativeRhythmBankResult,NativeRhythmBankResult];
 status:"alternate-recovers-source"|"alternate-retains-upper-spectrum"|"alternate-preserves-upper-waveform"|"no-verified-alternate"|"unverified";
 recommendedJobId:string|null;reason:string;
};
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/i.test(x);
export type NativeRawBankReconstructionWindow={
 startFrame:number;endFrame:number;sourceMeanSquare:number;bankMeanSquare:number;residualMeanSquare:number;
 snrDb:number|null;combinedDeltaDb:number|null;signedCorrelation:number|null;exactSum:boolean;
};
export type NativeRawBankReconstruction={
 version:"raw-primary-bank-reconstruction-v1";sourceId:string;sourceChecksumSha256:string;
 bankFingerprint:string;model:string;sampleRate:44100;frames:number;roles:{role:NativeRolePcm["role"];stemChecksumSha256:string}[];
 full:NativeRawBankReconstructionWindow;quarters:NativeRawBankReconstructionWindow[];
 roleQuality:"not-established";
};
/** Shared raw accounting state for the in-memory and bounded streaming
 * measurements. Keep sum order, arithmetic and null/zero semantics identical. */
export type NativeRawBankPower={source:number;bank:number;residual:number;cross:number};
export const createNativeRawBankPower=():NativeRawBankPower=>({source:0,bank:0,residual:0,cross:0});
const ratioDb=(a:number,b:number)=>a>0&&b>0?10*Math.log10(a/b):null;
export function finishNativeRawBankWindow(v:NativeRawBankPower,startFrame:number,endFrame:number):NativeRawBankReconstructionWindow{
 const count=(endFrame-startFrame)*2;
 return {startFrame,endFrame,sourceMeanSquare:v.source/count,bankMeanSquare:v.bank/count,residualMeanSquare:v.residual/count,
  snrDb:ratioDb(v.source,v.residual),combinedDeltaDb:ratioDb(v.bank,v.source),
  signedCorrelation:v.source>0&&v.bank>0?Math.max(-1,Math.min(1,v.cross/Math.sqrt(v.source*v.bank))):null,
  exactSum:v.residual===0};
}
/** Exact decoded source coordinates, raw stereo sum at stored primary lane
 * levels. No residual/correction lane, gain alignment, filter, mask, clamp
 * or role-quality inference. All frames, including silent/tail frames, are
 * counted once in four disjoint quarters. Caller verifies actual bytes/job. */
export function measureNativeRawBankReconstruction(
 original:{sourceId:string;sourceChecksumSha256:string;pcm:Float32Array},
 bank:readonly NativeRolePcm[],identity:{bankFingerprint:string;model:string}
):NativeRawBankReconstruction|null{
 const frames=original.pcm.length/2;
 const expected=bank.length===6?["vocals","drums","bass","other","guitar","piano"]:["vocals","drums","bass","other"];
 if(!original.sourceId||!sha(original.sourceChecksumSha256)||!sha(identity.bankFingerprint)||!identity.model||
   !Number.isSafeInteger(frames)||frames<4||frames>44100*300||bank.length!==expected.length||
   expected.some(role=>bank.filter(s=>s.role===role).length!==1)||
   bank.some(s=>s.sourceId!==original.sourceId||s.sourceChecksumSha256!==original.sourceChecksumSha256||
      !sha(s.stemChecksumSha256)||s.sampleRate!==44100||s.pcm.length!==original.pcm.length))return null;
 const ordered=expected.map(role=>bank.find(s=>s.role===role)!);
 const lanes=ordered.map(s=>s.pcm),total=createNativeRawBankPower(),quarters:NativeRawBankReconstructionWindow[]=[];
 for(let q=0;q<4;q++){
  const start=Math.floor(frames*q/4),end=Math.floor(frames*(q+1)/4),v=createNativeRawBankPower();
  for(let i=start*2;i<end*2;i++){
   const x=original.pcm[i]!;
   let y=0;for(const lane of lanes)y+=lane[i]!;
   if(!Number.isFinite(x)||!Number.isFinite(y))return null;
   const d=x-y;v.source+=x*x;v.bank+=y*y;v.residual+=d*d;v.cross+=x*y;
  }
  total.source+=v.source;total.bank+=v.bank;total.residual+=v.residual;total.cross+=v.cross;
  quarters.push(finishNativeRawBankWindow(v,start,end));
 }
 return {version:"raw-primary-bank-reconstruction-v1",sourceId:original.sourceId,sourceChecksumSha256:original.sourceChecksumSha256,
  bankFingerprint:identity.bankFingerprint,model:identity.model,sampleRate:44100,frames,
  roles:ordered.map(s=>({role:s.role,stemChecksumSha256:s.stemChecksumSha256})),
  full:finishNativeRawBankWindow(total,0,frames),quarters,roleQuality:"not-established"};
}
/** Reply geometry and source binding, not independent verification of its PCM. */
export function validNativeRawBankReconstruction(r:NativeRawBankReconstruction,sourceId:string,sourceChecksumSha256:string,bank:{fingerprint:string|null;model:string|null;roles:readonly string[]},maxFrames=44100*300):boolean{
 if(!r||r.version!=="raw-primary-bank-reconstruction-v1"||r.sourceId!==sourceId||r.sourceChecksumSha256!==sourceChecksumSha256||
   !sha(r.sourceChecksumSha256)||r.bankFingerprint!==bank.fingerprint||!sha(r.bankFingerprint)||r.model!==bank.model||!r.model||
   r.sampleRate!==44100||!Number.isSafeInteger(r.frames)||r.frames<4||r.frames>maxFrames||!Number.isSafeInteger(maxFrames)||maxFrames>44100*900||r.roleQuality!=="not-established"||
   !Array.isArray(r.roles)||r.roles.length!==bank.roles.length||!bank.roles.every(role=>r.roles.filter(s=>s?.role===role&&sha(s.stemChecksumSha256)).length===1)||
   !Array.isArray(r.quarters)||r.quarters.length!==4)return false;
 const metric=(x:number|null,y:number|null)=>x===null?y===null:y!==null&&Number.isFinite(x)&&Math.abs(x-y)<1e-7;
 // Scale-relative comparison tolerates the accumulation order and cancellation
 // near an exact sum, without treating zero or tiny actual powers as arbitrary.
 const near=(a:number,b:number,scale:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Number.isFinite(scale)&&
   Math.abs(a-b)<=1e-8*scale;
 const valid=(w:NativeRawBankReconstructionWindow,start:number,end:number)=>{
  if(!w||w.startFrame!==start||w.endFrame!==end||![w.sourceMeanSquare,w.bankMeanSquare,w.residualMeanSquare].every(v=>Number.isFinite(v)&&v>=0)||
    w.exactSum!==(w.residualMeanSquare===0)||!metric(w.snrDb,ratioDb(w.sourceMeanSquare,w.residualMeanSquare))||
    !metric(w.combinedDeltaDb,ratioDb(w.bankMeanSquare,w.sourceMeanSquare)))return false;
  const a=w.sourceMeanSquare,b=w.bankMeanSquare,c=w.signedCorrelation;
  if(a>0&&b>0?(c===null||!Number.isFinite(c)||Math.abs(c)>1):c!==null)return false;
  // Avoid overflow in sqrt(a*b) for malformed finite reply numbers.
  return near(w.residualMeanSquare,a+b-2*(c??0)*Math.sqrt(a)*Math.sqrt(b),Math.max(a,b,w.residualMeanSquare));
 };
 if(!valid(r.full,0,r.frames)||!r.quarters.every((w,i)=>valid(w,Math.floor(i*r.frames/4),Math.floor((i+1)*r.frames/4))))return false;
 return (["sourceMeanSquare","bankMeanSquare","residualMeanSquare"] as const).every(key=>{
  const weighted=r.quarters.reduce((sum,w)=>sum+w[key]*((w.endFrame-w.startFrame)/r.frames),0);
  return near(r.full[key],weighted,Math.max(r.full[key],weighted));
 });
}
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
 if(recovered)return {...base,status:"alternate-recovers-source",recommendedJobId:b.jobId,
  reason:"The alternate complete bank more closely preserves the original low end in both halves. This supports auditioning the complete bank, not a claim that its Bass, Drums or timing are better."};
 const comparableHigh=a.high&&b.high&&x.bank==="four"&&y.bank==="four"&&validNativeHighBankFidelity(a.high,x.sourceId,x.sourceChecksumSha256)&&validNativeHighBankFidelity(b.high,y.sourceId,y.sourceChecksumSha256)&&
  x.halves!.every((h,i)=>Math.abs(y.halves![i]!.combinedDeltaDb)<=Math.abs(h.combinedDeltaDb)+1);
 if(comparableHigh&&recoveredNativeHighBank(a.high!,b.high!))return {...base,status:"alternate-retains-upper-spectrum",recommendedJobId:b.jobId,
  reason:"The alternate complete four-stem bank retains more of the original upper spectrum and substantially reduces gain-aligned waveform error in both halves without worsening low-end recovery. Audition the complete bank; this does not prove which isolated drum estimates are better or change the musical clock."};
 if(comparableHigh&&closerNativeHighWaveform(a.high!,b.high!))return {...base,status:"alternate-preserves-upper-waveform",recommendedJobId:b.jobId,
  reason:"The alternate complete four-stem bank reduces gain-aligned upper-frequency waveform error by at least 10 dB in both halves without material energy or low-end deterioration. It may still lose upper-frequency level. Audition the complete bank; this does not establish isolated drum quality or better timing."};
 return {...base,status:"no-verified-alternate",recommendedJobId:null,reason:"No independently measured complete-bank recovery justifies changing the selected separation."};
}
