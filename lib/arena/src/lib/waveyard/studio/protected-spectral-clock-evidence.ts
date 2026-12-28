import {fftInPlace} from "../separation/fft";
import {protectedSpectralClockStretch} from "../elastic-spectral-clock";
import {spectralLaneProofAccepted, type SpectralLaneProof} from "./protected-spectral-clock-geometry";
const SR=44100,N=8192,DS=4,LO=Math.ceil(25*N/(SR/DS)),HI=Math.floor(5000*N/(SR/DS));
const HANN=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
const quantile=(x:number[],q:number)=>{const sorted=x.sort((a,b)=>a-b);return sorted[Math.floor((sorted.length-1)*q)]??NaN;};
type SpectrumBundle={combined:Float64Array|null;channels:[Float64Array|null,Float64Array|null]};
function spectrum(pcm:Float32Array,center:number):SpectrumBundle|null{
 const start=center-N*DS/2;if(start<0||start+N*DS>pcm.length/2)return null;
 const power=new Float64Array(HI-LO+1),re=new Float64Array(N),im=new Float64Array(N),channels:[Float64Array|null,Float64Array|null]=[null,null];let total=0;
 for(const ch of [0,1] as const){
  let energy=0;const channelPower=new Float64Array(power.length);
  for(let i=0;i<N;i++){
   let sum=0;for(let d=0;d<DS;d++)sum+=pcm[(start+i*DS+d)*2+ch]!;
   re[i]=sum/DS*HANN[i]!;im[i]=0;energy+=re[i]!**2;
  }
  total+=energy;fftInPlace(re,im);
  for(let k=LO;k<=HI;k++){const v=re[k]!**2+im[k]!**2;power[k-LO]!+=v;channelPower[k-LO]=v;}
  if(energy/N>=1e-6){const sum=channelPower.reduce((a,b)=>a+b,0);if(Number.isFinite(sum)&&sum>0)channels[ch]=channelPower.map(x=>x/sum);}
 }
 const energy=power.reduce((a,b)=>a+b,0),combined=total/N>=1e-6&&Number.isFinite(energy)&&energy>0?power.map(x=>x/energy):null;
 return {combined,channels};
}
const cosine=(a:Float64Array,b:Float64Array|null)=>b?a.reduce((sum,x,i)=>sum+Math.sqrt(x*b[i]!),0):0;
const share=(a:Float64Array|null,mask:Uint8Array)=>a?a.reduce((sum,x,i)=>sum+(mask[i]?x:0),0):0;
function stableMask(a:Float64Array){
 const peaks:number[]=[];for(let i=0;i<a.length;i++)if(a[i]!>=(a[i-1]??0)&&a[i]!>(a[i+1]??0))peaks.push(i);
 peaks.sort((i,j)=>a[j]!-a[i]!);const mask=new Uint8Array(a.length);let chosen=0;
 for(const i of peaks){if(mask[i])continue;for(let j=Math.max(0,i-2);j<=Math.min(a.length-1,i+2);j++)mask[j]=1;if(++chosen>=8)break;}
 return mask;
}
/** Source-selected stable, independently observed spectral neighborhoods.
 * A shared attack clock or unchanged chroma alone cannot prove tone fidelity:
 * sidebands outside the original peaks must remain low. Unobserved regions
 * contribute no approval and every quarter requires sufficient coverage. */
export function measureStableSpectralQuarters(source:Float32Array,before:Float32Array,after:Float32Array,ratio:number){
 const frames=source.length/2;if(!Number.isSafeInteger(frames)||frames<SR*12||before.length!==Math.round(frames*ratio)*2||after.length!==before.length)return null;
 const make=()=>({before:numberArray(),after:numberArray(),beforeShare:numberArray(),afterShare:numberArray()});
 const q=Array.from({length:4},()=>({combined:make(),channels:[make(),make()] as const}));
 for(let t=Math.round(SR*.6);t<frames-SR*.6;t+=Math.round(SR*.8)){
  const src=spectrum(source,t);if(!src?.combined)continue;
  const a=spectrum(source,t-Math.round(SR*.12)),b=spectrum(source,t+Math.round(SR*.12));
  const prior=spectrum(before,Math.round(t*ratio)),next=spectrum(after,Math.round(t*ratio)),row=q[Math.min(3,Math.floor(t/frames*4))]!;
  const add=(s:Float64Array|null,x:Float64Array|null,y:Float64Array|null,pre:Float64Array|null,post:Float64Array|null,out:ReturnType<typeof make>)=>{
   if(!s||cosine(s,x)<.965||cosine(s,y)<.965)return;
   const mask=stableMask(s),present=share(s,mask);if(present<.65)return;
   out.before.push(Math.min(1,cosine(s,pre)));out.after.push(Math.min(1,cosine(s,post)));
   out.beforeShare.push(Math.min(1,share(pre,mask)/present));out.afterShare.push(Math.min(1,share(post,mask)/present));
  };
  add(src.combined,a?.combined??null,b?.combined??null,prior?.combined??null,next?.combined??null,row.combined);
  for(const ch of [0,1] as const)add(src.channels[ch],a?.channels[ch]??null,b?.channels[ch]??null,prior?.channels[ch]??null,next?.channels[ch]??null,row.channels[ch]);
 }
 const summarize=(row:ReturnType<typeof make>)=>({checked:row.after.length,beforeCosineP10:row.after.length?quantile(row.before,.1):null,afterCosineP10:row.after.length?quantile(row.after,.1):null,beforePeakShareP10:row.after.length?quantile(row.beforeShare,.1):null,afterPeakShareP10:row.after.length?quantile(row.afterShare,.1):null});
 return q.map(row=>({...summarize(row.combined),channels:[summarize(row.channels[0]),summarize(row.channels[1])] as [ReturnType<typeof summarize>,ReturnType<typeof summarize>]}));
}
function numberArray():number[]{return [];}
function peak(pcm:Float32Array,channel:number,lo:number,hi:number){let value=0,frame=lo;for(let i=Math.max(0,lo);i<Math.min(pcm.length/2,hi);i++){const v=Math.abs(pcm[i*2+channel]!);if(v>value){value=v;frame=i;}}return {value,frame};}
export function measureProtectedSpectralLane(source:Float32Array,before:Float32Array,candidate:ReturnType<typeof protectedSpectralClockStretch>,ratio:number):SpectralLaneProof|null{
 const after=candidate.pcm,frames=source.length/2;if(after.length!==before.length||after.length!==Math.round(frames*ratio)*2)return null;
 const spectra=measureStableSpectralQuarters(source,before,after,ratio);if(!spectra)return null;
 const q=Array.from({length:4},()=>({checked:0,lostBefore:0,lostAfter:0,before:numberArray(),after:numberArray(),level:numberArray()}));
 for(const event of candidate.transferred){
  const row=q[Math.min(3,Math.floor(event.sourceStart/frames*4))]!;
  // The event detector selected candidates from source PCM alone. Compare
  // the source peak with both actual output waveforms, including misses.
  for(const ch of event.channels){
   const src=peak(source,ch,event.sourceStart,event.sourceStart+Math.round(SR*.05));if(src.value<.016)continue;
   const target=event.outputStart+src.frame-event.sourceStart,prior=peak(before,ch,target-Math.round(SR*.04),target+Math.round(SR*.04)),next=peak(after,ch,target-Math.round(SR*.04),target+Math.round(SR*.04));
   row.checked++;if(prior.value<src.value*.5)row.lostBefore++;if(next.value<src.value*.5)row.lostAfter++;
   row.before.push(Math.abs(prior.frame-target)/44.1);row.after.push(Math.abs(next.frame-target)/44.1);row.level.push(Math.abs(20*Math.log10(Math.max(1e-12,next.value/src.value))));
  }
 }
 const proof={spectra,attacks:q.map(row=>({checked:row.checked,lostBefore:row.lostBefore,lostAfter:row.lostAfter,beforeTimingP90Ms:quantile(row.before,.9),afterTimingP90Ms:quantile(row.after,.9),peakErrorP90Db:quantile(row.level,.9)}))};
 return spectralLaneProofAccepted(proof)?proof:null;
}
