/** Selected melodic pair clock hypothesis. The incoming ensemble may have
 * repeated low-register and high-register accents that disappear when the
 * entire mix is reduced to one onset envelope. Require independent, active
 * fixed bands and all four source quarters; a close BPM ratio alone cannot
 * justify this candidate. This witness does not approve placement, ending,
 * harmony, native restart, or prepared audio. */
import {fftInPlace, ANALYSIS_PCM_RATE} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm,warpRatioForTempoCandidates} from "./mashup";
import type {NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import type {NativeCrossPulse,PulseEvidence} from "./native-cross-pulse";

const BANDS=[[35,170],[170,600],[600,2200],[2200,5000]] as const;
const SR=ANALYSIS_PCM_RATE,N=2048,HOP=Math.round(SR*.01),FRAME_MS=1000*HOP/SR;
const db=(p:number)=>10*Math.log10(Math.max(1e-12,p));
const quantile=(a:Float32Array,q:number)=>{const sorted=Float32Array.from(a).sort();return sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))]??0;};
export type RoleBandQuarter={recurrence:number;activePowerDb:number;frames:number};
export type MelodicCrossMeterWitness={
 crossPulse:NativeCrossPulse;
 roles:{drums:RoleBandQuarter[][];bass:RoleBandQuarter[][];other:RoleBandQuarter[][]};
 sourceChecksums:{lead:string;donor:string;drums:string;bass:string;other:string};
};

function verifyRole(role:NativeRolePcm,clock:NativeRoleClock,name:"drums"|"bass"|"other"){
 return role.role===name&&role.sourceId===clock.sourceId&&role.sourceChecksumSha256===clock.sourceChecksumSha256&&role.stemChecksumSha256===clock.stemChecksums[name]&&
  /^[a-f0-9]{64}$/.test(role.sourceChecksumSha256)&&/^[a-f0-9]{64}$/.test(role.stemChecksumSha256)&&role.sampleRate===44100&&
  Number.isSafeInteger(clock.frames)&&clock.frames>=44100*45&&clock.frames<=44100*360&&role.pcm.length===2*clock.frames;
}

/** Independent log spectral novelty per bin, no broadband normalization.
 * Band strength is measured independently of recurrence, so quiet bleed
 * cannot create the required evidence. */
export function measureRoleBandNovelty(pcm:Float32Array,bands:readonly number[]){
 const mono=downsampleToAnalysisPcm(pcm);
 if(!mono.every(Number.isFinite))return null;
 const count=Math.max(0,Math.floor((mono.length-N)/HOP)+1);
 if(!count||!bands.length||bands.some(b=>!Number.isInteger(b)||b<0||b>=BANDS.length)||new Set(bands).size!==bands.length)return null;
 const win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
 const scale=win.reduce((a,b)=>a+b,0),real=new Float64Array(N),imag=new Float64Array(N),prior=new Float64Array(N/2);
 const powers=bands.map(()=>new Float32Array(count)),flux=bands.map(()=>new Float32Array(count));
 const selectedBins=bands.map(b=>Array.from({length:N/2},(_,i)=>i).filter(i=>i*SR/N>=BANDS[b]![0]&&i*SR/N<BANDS[b]![1]));
 if(selectedBins.some(a=>!a.length))return null;
 for(let i=0;i<count;i++){
  for(let j=0;j<N;j++){real[j]=mono[i*HOP+j]!*win[j]!;imag[j]=0;}
  fftInPlace(real,imag);
  for(const [b,bins] of selectedBins.entries()){
   let power=0,positive=0;
   for(const k of bins){const magnitude=Math.hypot(real[k]!,imag[k]!)/scale,v=Math.log1p(magnitude*1000);power+=magnitude*magnitude;positive+=i?Math.max(0,v-prior[k]!):0;prior[k]=v;}
   powers[b]![i]=power;flux[b]![i]=positive/bins.length;
  }
 }
 return {flux,powers,count,frameMs:FRAME_MS,centerMs:1000*N/(2*SR)};
}
function roleBands(pcm:Float32Array,bands:readonly number[],periodMs:number):RoleBandQuarter[][]|null{
 const evidence=measureRoleBandNovelty(pcm,bands);if(!evidence)return null;
 const {flux,powers,count}=evidence,lag=Math.round(periodMs/FRAME_MS);
 if(count<lag*16||lag<1)return null;
 return bands.map((_,b)=>Array.from({length:4},(_,q)=>{
  const from=Math.floor(count*q/4),to=Math.floor(count*(q+1)/4),x=flux[b]!.subarray(from,to),mean=x.reduce((a,v)=>a+v,0)/x.length;
  let recurrence=-1;
  for(let k=Math.max(1,lag-Math.round(.01*lag));k<=lag+Math.round(.01*lag);k++){
   if(x.length<4*k)continue;
   let sum=0,aa=0,bb=0;for(let i=k;i<x.length;i++){const a=x[i]!-mean,b=x[i-k]!-mean;sum+=a*b;aa+=a*a;bb+=b*b;}
   if(aa>1e-9&&bb>1e-9)recurrence=Math.max(recurrence,sum/Math.sqrt(aa*bb));
  }
  return {recurrence,frames:x.length,activePowerDb:db(quantile(powers[b]!.subarray(from,to),.9))};
 }));
}
const accepted=(bands:RoleBandQuarter[][])=>bands.length===2&&bands.every(b=>b.length===4&&b.every(q=>q.recurrence>=.15&&q.activePowerDb>=-45));
const summarize=(roles:RoleBandQuarter[][][],periodMs:number):PulseEvidence=>{
 const quarter=Array.from({length:4},(_,q)=>Math.min(...roles.flatMap(role=>role.map(b=>b[q]!.recurrence))));
 return {periodMs,windows:4,first:Math.min(quarter[0]!,quarter[1]!),second:Math.min(quarter[2]!,quarter[3]!),firstSupport:1,secondSupport:1};
};

/** Only the selected roles may establish the alternative. Input clocks and
 * stem geometry are bound; no unselected donor drum, reference recording,
 * manual rate, time shift or pitch is accepted. The ordinary domain remains
 * unchanged, and downstream full arrangement checks are mandatory. */
export function measureNativeMelodicCrossMeter(input:{lead:NativeRoleClock;donor:NativeRoleClock;leadDrums:NativeRolePcm;donorBass:NativeRolePcm;donorOther:NativeRolePcm}):MelodicCrossMeterWitness|null{
 const {lead,donor,leadDrums,donorBass,donorOther}=input;
 if(lead.sourceId===donor.sourceId||![lead.confidence,donor.confidence].every(v=>Number.isFinite(v)&&v>=.7&&v<=1)||lead.sampleRate!==44100||donor.sampleRate!==44100||
  ![lead.bpm,donor.bpm].every(v=>Number.isFinite(v)&&v>=40&&v<=300)||
  !verifyRole(leadDrums,lead,"drums")||!verifyRole(donorBass,donor,"bass")||!verifyRole(donorOther,donor,"other")||
  donorBass.pcm===donorOther.pcm||donorBass.stemChecksumSha256===donorOther.stemChecksumSha256)return null;
 const ordinary=warpRatioForTempoCandidates(donor.bpmCandidates,lead.bpmCandidates,donor.bpm,lead.bpm).ratio;
 if(!Number.isFinite(ordinary)||ordinary>=.75&&ordinary<=1.33)return null;
 const modes=([[2,3],[3,2]] as const).map(([leadBeats,donorBeats])=>({leadBeats,donorBeats,durationRatio:leadBeats*donor.bpm/(donorBeats*lead.bpm)}))
  .filter(m=>Math.abs(Math.log(m.durationRatio))<=Math.log(1.04)&&Math.abs(Math.log(ordinary))-Math.abs(Math.log(m.durationRatio))>=.16);
 if(modes.length!==1)return null;
 const mode=modes[0]!,lp=mode.leadBeats*60000/lead.bpm,dp=mode.donorBeats*60000/donor.bpm;
 const drums=roleBands(leadDrums.pcm,[0,1],lp),bass=roleBands(donorBass.pcm,[0,1],dp),other=roleBands(donorOther.pcm,[2,3],dp);
 if(!drums||!bass||!other||![drums,bass,other].every(accepted))return null;
 return {crossPulse:{...mode,lead:summarize([drums],lp),donor:summarize([bass,other],dp)},roles:{drums,bass,other},
  sourceChecksums:{lead:lead.sourceChecksumSha256,donor:donor.sourceChecksumSha256,drums:leadDrums.stemChecksumSha256,bass:donorBass.stemChecksumSha256,other:donorOther.stemChecksumSha256}};
}
