import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
import {NATIVE_ROLES} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

import type {NativeHighBankFidelity} from "./native-high-bank-fidelity-geometry";
const sha=(x:string)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const db=(x:number)=>10*Math.log10(Math.max(1e-12,x));
const median=(v:number[])=>[...v].sort((a,b)=>a-b)[Math.floor(v.length/2)]!;
const finite=(n:number)=>Number.isFinite(n);
type Block={half:0|1;original:number;sum:number;cross:number};
/** Independent full-bank waveform fidelity in the 2–8kHz band, at exact
 * original coordinates. Stereo filtering avoids mono cancellation. A
 * gain-aligned residual cannot be improved just by boosting a fader.
 * This does not decide which individual role owns the original sound. */
export function measureNativeHighBankFidelity(original:{sourceId:string;sourceChecksumSha256:string;pcm:Float32Array},bank:readonly NativeRolePcm[]):NativeHighBankFidelity|null{
 const {sourceId,sourceChecksumSha256,pcm}=original,frames=pcm.length/2,rate=44100,block=22050;
 if(!sourceId||!sha(sourceChecksumSha256)||!Number.isSafeInteger(frames)||frames<rate*45||frames>rate*300||bank.length!==4||
  NATIVE_ROLES.some(r=>bank.filter(s=>s.role===r).length!==1)||
  bank.some(s=>s.sourceId!==sourceId||s.sourceChecksumSha256!==sourceChecksumSha256||!sha(s.stemChecksumSha256)||s.sampleRate!==rate||s.pcm.length!==pcm.length))return null;
 const hp=designBiquad({type:"highpass",freqHz:2000,q:.7071},rate),lp=designBiquad({type:"lowpass",freqHz:8000,q:.7071},rate);
 // Two cascaded sections per edge. Never decimate this band.
 const a=Array.from({length:4},()=>newBiquadState()),b=Array.from({length:4},()=>newBiquadState()),c=Array.from({length:4},()=>newBiquadState()),d=Array.from({length:4},()=>newBiquadState());
 const filter=(v:number,i:number)=>biquadSample(lp,d[i]!,biquadSample(lp,c[i]!,biquadSample(hp,b[i]!,biquadSample(hp,a[i]!,v))));
 const roles=bank.map(s=>s.pcm),rows:Block[]=[];
 for(let at=0;at+block<=frames;at+=block){
  let original=0,sum=0,cross=0;
  for(let i=at*2;i<(at+block)*2;i++){const x=pcm[i]!,y=roles[0]![i]!+roles[1]![i]!+roles[2]![i]!+roles[3]![i]!;
   if(!finite(x)||!finite(y))return null;
   const o=filter(x,i%2),s=filter(y,2+i%2);original+=o*o;sum+=s*s;cross+=o*s;}
  rows.push({half:at+block/2<frames/2?0:1,original:original/(block*2),sum:sum/(block*2),cross:cross/(block*2)});
 }
 const power=rows.map(r=>r.original).sort((a,b)=>a-b),floor=Math.max(1e-7,(power[Math.floor(.75*(power.length-1))]??0)*.1);
 const halves=([0,1] as const).map(half=>{
  const selected=rows.filter(r=>r.half===half&&r.original>=floor);
  if(selected.length<20||selected.length<rows.filter(r=>r.half===half).length*.12)return null;
  const o=selected.reduce((s,r)=>s+r.original,0),b=selected.reduce((s,r)=>s+r.sum,0),xy=selected.reduce((s,r)=>s+r.cross,0);
  if(o<=1e-12||b<=1e-12)return null;
  const corr=Math.max(-1,Math.min(1,xy/Math.sqrt(o*b))),delta=selected.map(r=>db(r.sum)-db(r.original));
  return {activeWindows:selected.length,combinedDeltaDb:db(b)-db(o),medianDeltaDb:median(delta),deficitShare:delta.filter(x=>x< -1).length/delta.length,correlation:corr,gainAlignedResidualDb:db(1-corr*corr)};
 });
 return halves[0]&&halves[1]?{version:"complete-bank-upper-spectrum-v1",sourceId,sourceChecksumSha256,frames,halves:[halves[0],halves[1]]}:null;
}
