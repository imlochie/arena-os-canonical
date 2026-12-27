import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
import type {NativeRolePcm} from "./native-lead-role-render";
type Bank={jobId:string;vocals:NativeRolePcm;other:NativeRolePcm};
type Original={sourceId:string;sourceChecksumSha256:string;sampleRate:44100;pcm:Float32Array};
type Span={startFrame:number;endFrame:number;strongerVocalJobId:string;otherAssignmentJobId:string;medianVocalDifferenceDb:number;medianOtherCorrelation:number;medianOriginalCorrelation:number;windows:number};
export type NativeVocalBankDisagreement={version:"vocal-bank-disagreement-v1";sourceId:string;sourceChecksumSha256:string;jobIds:[string,string];status:"role-disagreement"|"no-persistent-disagreement"|"unverified";reason:string;spans:Span[]};
const sha=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
const med=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]!;
const db=(x:number)=>10*Math.log10(Math.max(x,1e-20));
const corr=(p:number,a:number,b:number)=>p/Math.sqrt(Math.max(a*b,1e-30));
/** Exact-source comparison only. This flags persistent role assignment disagreements,
 * not missing vocal truth: the louder vocal stem may itself be instrumental bleed.
 * The caller has already verified each asset's bytes, job and exact source identity.
 * No shift, reconstruction, gain, or output audio is produced. */
export function measureNativeVocalBankDisagreement(original:Original,a:Bank,b:Bank):NativeVocalBankDisagreement{
 const base={version:"vocal-bank-disagreement-v1" as const,sourceId:original.sourceId,sourceChecksumSha256:original.sourceChecksumSha256,jobIds:[a.jobId,b.jobId] as [string,string]};
 const unavailable=(reason:string):NativeVocalBankDisagreement=>({...base,status:"unverified",reason,spans:[]});
 const frames=original.pcm.length/2;
 const lanes=[a.vocals,a.other,b.vocals,b.other];
 if(!original.sourceId||!sha(original.sourceChecksumSha256)||original.sampleRate!==44100||!Number.isInteger(frames)||frames<44100*8||frames>44100*900||
 !a.jobId||!b.jobId||a.jobId===b.jobId||lanes.some((x,i)=>x.role!==(i%2?"other":"vocals")||x.sourceId!==original.sourceId||x.sourceChecksumSha256!==original.sourceChecksumSha256||x.sampleRate!==44100||x.pcm.length!==original.pcm.length||!sha(x.stemChecksumSha256))||
 a.vocals.stemChecksumSha256===a.other.stemChecksumSha256||b.vocals.stemChecksumSha256===b.other.stemChecksumSha256)
 return unavailable("Two distinct completed four-role banks on the exact same original clock are required.");
 const audio=[original.pcm,...lanes.map(x=>x.pcm)];
 if(audio.some(x=>!x.every(Number.isFinite)))return unavailable("Non-finite source samples.");
 const rate=11025,block=22052;
 const hp=designBiquad({type:"highpass",freqHz:180,q:.7071},rate),lp=designBiquad({type:"lowpass",freqHz:4000,q:.7071},rate);
 const hs=Array.from({length:10},()=>newBiquadState()),ls=Array.from({length:10},()=>newBiquadState());
 const vals=new Float64Array(5),spans:Span[]=[];
 type Row={start:number;direction:0|1;delta:number;otherCorr:number;rawCorr:number};
 let group:Row[]=[];
 const flush=()=>{if(group.length>=8){const dir=group[0]!.direction;spans.push({startFrame:group[0]!.start,endFrame:group.at(-1)!.start+block,strongerVocalJobId:dir===0?a.jobId:b.jobId,otherAssignmentJobId:dir===0?b.jobId:a.jobId,
 medianVocalDifferenceDb:med(group.map(r=>r.delta)),medianOtherCorrelation:med(group.map(r=>r.otherCorr)),medianOriginalCorrelation:med(group.map(r=>r.rawCorr)),windows:group.length});}group=[];};
 let active=0;
 for(let start=0;start+block<=frames;start+=block){
  const power=new Float64Array(5);let aRaw=0,bRaw=0,aOther=0,bOther=0;
  for(let f=start;f<start+block;f+=4){for(let ch=0;ch<2;ch++){
   for(let i=0;i<5;i++){let v=0;for(let k=0;k<4;k++)v+=audio[i]![(f+k)*2+ch]!;const j=i*2+ch,x=biquadSample(lp,ls[j]!,biquadSample(hp,hs[j]!,v/4));vals[i]=x;power[i]!+=x*x;}
   aRaw+=vals[1]!*vals[0]!;bRaw+=vals[3]!*vals[0]!;aOther+=vals[1]!*vals[4]!;bOther+=vals[3]!*vals[2]!;
  }}
  const count=block/2;const levels=[db(power[1]!/count),db(power[3]!/count)];
  if(Math.max(...levels)>=-45&&db(power[0]!/count)>=-45)active++;
  const dir=levels[0]!>=levels[1]!?0:1,voice=dir===0?1:3,other=dir===0?4:2;
  const delta=levels[dir]!-levels[1-dir]!,rawCorr=corr(dir===0?aRaw:bRaw,power[voice]!,power[0]!),
   otherCorr=corr(dir===0?aOther:bOther,power[voice]!,power[other]!),
   projection=(dir===0?aOther:bOther)/Math.max(power[voice]!,1e-30);
  if(levels[dir]!>=-45&&db(power[0]!/count)>=-45&&delta>=12&&rawCorr>=.5&&otherCorr>=.65&&projection>=.25){
   if(group.length&&group[0]!.direction!==dir)flush();
   group.push({start,direction:dir,delta,otherCorr,rawCorr});
  }else flush();
 }
 flush();
 if(active<8)return unavailable("Insufficient active vocal-like source energy for a reliable comparison.");
 return {...base,status:spans.length?"role-disagreement":"no-persistent-disagreement",spans,
 reason:spans.length?"The two banks persistently assign overlapping source signal differently between Vocals and Instruments. Neither bank is verified as the true vocal; audition the alternatives before changing stems.":"No sustained, corroborated Vocals versus Instruments assignment disagreement met this check. This does not certify separation quality."};
}
