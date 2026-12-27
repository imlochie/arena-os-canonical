import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
import {NATIVE_ROLES,NATIVE_DEEP_ROLES,type NativePhysicalRole} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

type Half={activeWindows:number;deficitShare:number;combinedDeltaDb:number;rhythmDeltaDb:number};
export type NativeRhythmSourceBudget={
 version:"original-low-budget-v1";deepInstrumentSupport?:{half:0|1;backingDeltaDb:number;withoutExtraDeltaDb:number;contributionDb:number;supportShare:number}[];status:"measured-loss"|"no-consistent-loss"|"unverified";
 sourceId:string;sourceChecksumSha256:string;bank:"four"|"deep";halves?:[Half,Half];reason:string;
};
const db=(x:number)=>10*Math.log10(Math.max(x,1e-20));
const med=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]!;
const sha=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
/** Measure full original and recombined separation on their exact unchanged
 * source clock. Rhythm-only energy is descriptive: another lane may contain
 * legitimate low-frequency music. Never infer a gain, lost note or bad role
 * from the full-band difference; this flags source-bank loss before fitting. */
export function measureNativeRhythmSourceBudget(original:{sourceId:string;sourceChecksumSha256:string;pcm:Float32Array},bank:readonly NativeRolePcm[]):NativeRhythmSourceBudget{
 const expected:readonly NativePhysicalRole[]=bank.length===6?NATIVE_DEEP_ROLES:NATIVE_ROLES;
 const base={version:"original-low-budget-v1" as const,sourceId:original.sourceId,sourceChecksumSha256:original.sourceChecksumSha256,bank:bank.length===6?"deep" as const:"four" as const};
 const unverified=(reason:string):NativeRhythmSourceBudget=>({...base,status:"unverified",reason});
 if(!original.sourceId||!sha(original.sourceChecksumSha256)||original.pcm.length%2||original.pcm.length<44100*2*20||
  bank.length!==expected.length||expected.some(r=>bank.filter(s=>s.role===r).length!==1)||
  bank.some(s=>s.sourceId!==original.sourceId||s.sourceChecksumSha256!==original.sourceChecksumSha256||!sha(s.stemChecksumSha256)||s.sampleRate!==44100||s.pcm.length!==original.pcm.length))return unverified("Complete same-source separation evidence is unavailable.");
 const drums=bank.find(s=>s.role==="drums")!.pcm,bass=bank.find(s=>s.role==="bass")!.pcm;
 const deep=bank.length===6,voice=bank.find(s=>s.role==="vocals")!.pcm,guitar=bank.find(s=>s.role==="guitar")?.pcm,piano=bank.find(s=>s.role==="piano")?.pcm;
 const lanes=bank.map(s=>s.pcm),rate=11025,block=22052; // 500ms, rounded to a whole 4-frame decimation step
 const hp=designBiquad({type:"highpass",freqHz:30,q:.7071},rate),lp=designBiquad({type:"lowpass",freqHz:180,q:.7071},rate);
 const hs=Array.from({length:deep?10:6},()=>newBiquadState()),ls=Array.from({length:deep?10:6},()=>newBiquadState());
 const filter=(v:number,i:number)=>biquadSample(lp,ls[i]!,biquadSample(hp,hs[i]!,v));
 const frames=original.pcm.length/2,rows:{half:0|1;source:number;combined:number;rhythm:number;backing:number;withoutExtra:number}[]=[];
 for(let start=0;start+block<=frames;start+=block){let op=0,cp=0,rp=0,bp=0,ep=0;
  for(let f=start;f<start+block;f+=4){for(let ch=0;ch<2;ch++){
   let o=0,c=0,r=0,v=0,e=0;
   for(let k=0;k<4;k++){const n=(f+k)*2+ch;o+=original.pcm[n]!;r+=drums[n]!+bass[n]!;for(const lane of lanes)c+=lane[n]!;if(deep){v+=voice[n]!;e+=guitar![n]!+piano![n]!;}}
   if(!Number.isFinite(o)||!Number.isFinite(c)||!Number.isFinite(r))return unverified("Non-finite source samples.");
   const x=filter(o/4,ch),y=filter(c/4,2+ch),z=filter(r/4,4+ch);op+=x*x;cp+=y*y;rp+=z*z;
   if(deep){const b=filter((c-v)/4,6+ch),w=filter((c-v-e)/4,8+ch);bp+=b*b;ep+=w*w;}
  }}
  const count=block/2;rows.push({half:start+block/2<frames/2?0:1,source:op/count,combined:cp/count,rhythm:rp/count,backing:bp/count,withoutExtra:ep/count});
 }
 const powers=rows.map(r=>r.source).sort((a,b)=>a-b),floor=Math.max(1e-5,(powers[Math.floor(.75*(powers.length-1))]??0)*.1);
 const halves=[0,1].map(h=>{const selected=rows.filter(r=>r.half===h&&r.source>=floor);
  if(selected.length<20||selected.length/Math.max(1,rows.filter(r=>r.half===h).length)<.12)return null;
  const combined=selected.map(r=>db(r.combined)-db(r.source)),rhythm=selected.map(r=>db(r.rhythm)-db(r.source));
  return {activeWindows:selected.length,deficitShare:combined.filter(x=>x< -1).length/combined.length,combinedDeltaDb:med(combined),rhythmDeltaDb:med(rhythm)};
 });
 if(!halves[0]||!halves[1])return unverified("Not enough audible low-frequency source energy in both halves.");
 const measured=[halves[0],halves[1]] as [Half,Half],loss=measured.every(h=>h.combinedDeltaDb<=-2&&h.deficitShare>=.6);
 // Measure nonvocal backing with and without both extra lanes.
 const deepInstrumentSupport=deep?[0,1].flatMap(half=>{
  const selected=rows.filter(r=>r.half===half&&r.source>=floor);
  const backing=selected.map(r=>db(r.backing)-db(r.source)),without=selected.map(r=>db(r.withoutExtra)-db(r.source));
  const contribution=selected.map(r=>db(r.backing)-db(r.withoutExtra));
  const supportShare=selected.filter((r,i)=>backing[i]!>=-3&&contribution[i]!>=3).length/selected.length;
  const backingDeltaDb=med(backing),withoutExtraDeltaDb=med(without),contributionDb=med(contribution);
  return backingDeltaDb>=-3&&contributionDb>=3&&supportShare>=.65?[{half:half as 0|1,backingDeltaDb,withoutExtraDeltaDb,contributionDb,supportShare}]:[];
 }):[];
 return {...base,...(deepInstrumentSupport.length?{deepInstrumentSupport}:{}),status:loss?"measured-loss":"no-consistent-loss",halves:measured,reason:loss?"The separated source loses measurable low end even before fitting. Try a complete alternate separation; a louder bass fader is not a separation repair.":"The complete separation does not show consistent low-end loss by this check; individual stem quality is not certified."};
}
/** A refusal still needs to explain any verified separation defect. No
 * evidence is returned as a promise that an alternate engine will fit. */
export function nativeRhythmSourceRefusal(reason:string,budget:NativeRhythmSourceBudget|undefined):string{
 if(budget?.status!=="measured-loss"||!budget.halves)return reason;
 return `${reason} Low-end source loss: the incoming separation loses ${budget.halves.map(h=>Math.abs(h.combinedDeltaDb).toFixed(1)).join(" / ")} dB in the two halves before fitting. Try a complete alternate separation or another pairing; no stem was boosted or replaced.`;
}