import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRoleGroupBalance} from "./native-role-group-balance";

export type BassBudgetWindow={half:0|1;originalPower:number;nativePower:number;donorPower:number;crossPower:number};
const db=(p:number)=>10*Math.log10(Math.max(1e-20,p));
const med=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]!;
function combined(w:BassBudgetWindow,gain:number){return Math.max(0,w.nativePower+gain*gain*w.donorPower+2*gain*w.crossPower);}
export function chooseNativeBassBudget(windows:readonly BassBudgetWindow[]){
 const active=windows.filter(w=>w.originalPower>=10**(-35/10)&&[w.originalPower,w.nativePower,w.donorPower,w.crossPower].every(Number.isFinite)&&w.nativePower>=0&&w.donorPower>=0);
 const halves=[0,1].map(h=>active.filter(w=>w.half===h));
 if(halves.some(h=>h.length<24))return null;
 const info=halves.map(h=>{
  const diffs=h.map(w=>db(combined(w,1))-db(w.originalPower));
  const excess=h.filter((w,i)=>diffs[i]!>2);
  return {medianDb:med(diffs),share:excess.length/h.length,donorDominance:excess.filter(w=>w.donorPower>=w.nativePower).length/Math.max(1,excess.length)};
 });
 if(info.some(h=>h.medianDb<2||h.medianDb>12||h.share<.6||h.donorDominance<.7)||Math.abs(info[0]!.medianDb-info[1]!.medianDb)>2)return null;
 const correction=-Math.min(6,(info[0]!.medianDb+info[1]!.medianDb)/2),gain=Math.round(10**(correction/20)*1e6)/1e6;
 const after=halves.map(h=>med(h.map(w=>db(combined(w,gain))-db(w.originalPower))));
 if(after.some((x,i)=>x< -2||Math.abs(x)>Math.abs(info[i]!.medianDb)-1.5))return null;
 return {correction,gain,info,after};
}
/** Compare the actual prepared blend with the native original's complete
 * low-frequency energy budget, not with a potentially under-level separated
 * native bass lane. Attenuate only a dominant incoming bass, never fill
 * rests, boost a stem, infer missing notes, or alter native backing. */
export function fitNativeDeepBassBudget(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],original:{sourceId:string;sourceChecksumSha256:string;pcm:Float32Array}|null):NativeRoleGroupBalance{
 const result:NativeRoleGroupBalance={status:"unverified",anchorSourceId:plan.leadSourceId,fittedRoles:["bass"],volume:{vocals:1,drums:1,bass:1,other:1},appliedDifferenceDb:0,reason:"Complete verified original low-end budget is unavailable."};
 const bass=plan.roles.find(r=>r.role==="bass"),native=plan.roles.filter(r=>r.native);
 if(plan.nativeDeepBacking||!bass||bass.native||native.length!==3||!original||original.sourceId!==plan.leadSourceId||original.pcm.length!==plan.durationFrames*2||native.some(r=>r.sourceChecksumSha256!==original.sourceChecksumSha256||r.passes.length!==1||r.preparedSourceFrames!==plan.durationFrames||r.entryFrame!==0||r.pitchSemitones!==0||r.durationRatio!==1))return result;
 const find=(r:typeof bass)=>selected.find(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===r.preparedSourceFrames*2);
 const donor=find(bass),backing=native.map(r=>find(r));if(!donor||backing.some(s=>!s))return result;
 const prepared=renderNativeRoleTrack(bass,donor,plan.durationFrames);
 const rate=11025,hp=designBiquad({type:"highpass",freqHz:30,q:.7071},rate),lp=designBiquad({type:"lowpass",freqHz:140,q:.7071},rate);
 const hs=[newBiquadState(),newBiquadState(),newBiquadState()],ls=[newBiquadState(),newBiquadState(),newBiquadState()];
 const filter=(v:number,i:number)=>biquadSample(lp,ls[i]!,biquadSample(hp,hs[i]!,v));
 const block=17640,windows:BassBudgetWindow[]=[];
 for(let start=0;start+block<=plan.durationFrames;start+=block){
  let op=0,np=0,dp=0,cp=0;
  for(let f=start;f<start+block;f+=4){
   let o=0,n=0,d=0;
   for(let k=0;k<8;k++){const at=f*2+k;o+=original.pcm[at]!;d+=prepared[at]!;for(const s of backing)n+=s!.pcm[at]!;}
   const x=filter(o/8,0),y=filter(n/8,1),z=filter(d/8,2);op+=x*x;np+=y*y;dp+=z*z;cp+=y*z;
  }
  const count=block/4;
  windows.push({half:start<plan.durationFrames/2?0:1,originalPower:op/count,nativePower:np/count,donorPower:dp/count,crossPower:cp/count});
 }
 const fit=chooseNativeBassBudget(windows);
 if(!fit)return {...result,status:"unchanged",reason:"Actual low-end excess is not consistently attributable to the incoming bass; retain the original fader."};
 return {...result,status:"applied",volume:{...result.volume,bass:fit.gain},desiredDifferenceDb:-(fit.info[0]!.medianDb+fit.info[1]!.medianDb)/2,appliedDifferenceDb:fit.correction,
  reason:"Measured dominant bass exceeds the native original low-frequency budget in both halves; attenuated only the incoming bass."};
}
