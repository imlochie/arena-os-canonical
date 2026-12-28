import {fftInPlace} from "../separation/fft";
import type {VocalTimingKnot} from "./native-vocal-source-timing";
const SR=44100,N=4096,LO=8,HI=744,STEP=Math.round(SR*.373),HANN=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N));
const q=(xs:number[],p:number)=>[...xs].sort((a,b)=>a-b)[Math.floor((xs.length-1)*p)]??null;
function at(ks:readonly VocalTimingKnot[],t:number){
 const i=ks.findIndex(k=>k.sourceFrame>=t);if(i<=0)return null;const a=ks[i-1]!,b=ks[i]!;
 return Math.round(a.outputFrame+(t-a.sourceFrame)*(b.outputFrame-a.outputFrame)/(b.sourceFrame-a.sourceFrame));
}
function window(pcm:Float32Array,t:number,ch:number){
 const start=t-N/2;if(start<0||start+N>pcm.length/2)return null;
 const re=new Float64Array(N),im=new Float64Array(N);let sum=0;
 for(let i=0;i<N;i++){const x=pcm[(start+i)*2+ch]!;if(!Number.isFinite(x))return null;sum+=x*x;re[i]=x*HANN[i]!;}
 const db=10*Math.log10(Math.max(1e-16,sum/N));if(db< -44)return {db,power:null};
 fftInPlace(re,im);const power=Float64Array.from({length:HI-LO+1},(_,i)=>re[LO+i]!**2+im[LO+i]!**2);
 const energy=power.reduce((s,x)=>s+x,0);return {db,power:energy>1e-10?power.map(x=>x/energy):null};
}
const sim=(a:Float64Array,b:Float64Array|null)=>b?a.reduce((s,x,i)=>s+Math.sqrt(x*b[i]!),0):0;
function mask(a:Float64Array){
 const peaks=Array.from(a.keys()).filter(i=>a[i]!>(a[i-1]??0)&&a[i]!>=(a[i+1]??0)).sort((i,j)=>a[j]!-a[i]!);
 const m=new Uint8Array(a.length);let n=0;for(const i of peaks){if(m[i])continue;for(let j=Math.max(0,i-1);j<=Math.min(a.length-1,i+1);j++)m[j]=1;if(++n>=5)break;}
 return m;
}
const share=(p:Float64Array|null,m:Uint8Array)=>p?p.reduce((s,v,i)=>s+(m[i]?v:0),0):0;
/** The same source-selected stable spectral and intensity windows in the
 * actual before/after render, separately in left and right. A timing win
 * cannot excuse new missing voiced material, modulation sidebands, a channel
 * loss or shifted stable spectral peaks. Unpitched material is not assigned
 * a fabricated note; its dynamics and actual attacks are checked separately. */
export function measureDeliveryPauseToneRaw(source:Float32Array,baseline:Float32Array,candidate:Float32Array,oldMap:readonly VocalTimingKnot[],newMap:readonly VocalTimingKnot[],stride=STEP){
 const frames=source.length/2;if(!Number.isSafeInteger(frames)||frames<SR*45||!Number.isSafeInteger(stride)||stride<Math.round(SR*.075)||stride>SR)return null;
 const make=()=>({oldLevel:[] as number[],newLevel:[] as number[],oldCos:[] as number[],newCos:[] as number[],oldShare:[] as number[],newShare:[] as number[]});
 const groups=Array.from({length:4},()=>[make(),make()]);
 for(let t=SR;t<frames-SR;t+=stride){
  const x=at(oldMap,t),y=at(newMap,t);if(x===null||y===null)return null;const row=groups[Math.min(3,Math.floor(t/frames*4))]!;
  for(const ch of [0,1]){
   const s=window(source,t,ch);if(!s?.power||s.db< -36)continue;
   const l=window(source,t-Math.round(SR*.025),ch),r=window(source,t+Math.round(SR*.025),ch);
   // Source-selected level-stable windows, not silence or sliding transients.
   if(!l?.power||!r?.power||Math.max(Math.abs(l.db-s.db),Math.abs(r.db-s.db))>2)continue;
   const pre=window(baseline,x,ch),post=window(candidate,y,ch),g=row[ch]!;
   g.oldLevel.push(Math.abs((pre?.db??-120)-s.db));g.newLevel.push(Math.abs((post?.db??-120)-s.db));
   if(sim(s.power,l.power)<.96||sim(s.power,r.power)<.96)continue;
   const m=mask(s.power),present=share(s.power,m);if(present<.65)continue;
   g.oldCos.push(Math.min(1,sim(s.power,pre?.power??null)));g.newCos.push(Math.min(1,sim(s.power,post?.power??null)));
   g.oldShare.push(Math.min(1,share(pre?.power??null,m)/present));g.newShare.push(Math.min(1,share(post?.power??null,m)/present));
  }
 }
 const result=groups.map(row=>row.map(g=>({active:g.oldLevel.length,baselineLevelP90Db:q(g.oldLevel,.9),candidateLevelP90Db:q(g.newLevel,.9),stable:g.oldCos.length,
 baselineCosineP10:q(g.oldCos,.1),candidateCosineP10:q(g.newCos,.1),baselinePeakShareP10:q(g.oldShare,.1),candidatePeakShareP10:q(g.newShare,.1)})));
 return result;
}
export function measureDeliveryPauseTone(source:Float32Array,baseline:Float32Array,candidate:Float32Array,oldMap:readonly VocalTimingKnot[],newMap:readonly VocalTimingKnot[],stride=STEP){
 const result=measureDeliveryPauseToneRaw(source,baseline,candidate,oldMap,newMap,stride);
 if(!result)return null;
 // An intentionally silent channel is allowed, an active but scarcely
 // measured channel isn't silently averaged into the other channel.
 if(result.some(row=>row.every(v=>v.active<8)||row.some(v=>v.active>0&&(v.active<8||v.candidateLevelP90Db===null||v.baselineLevelP90Db===null||
 v.candidateLevelP90Db>Math.max(2.5,v.baselineLevelP90Db+.75)||v.stable>=6&&(v.candidateCosineP10!<.85||v.candidateCosineP10!<v.baselineCosineP10!-.05||
 v.candidatePeakShareP10!<.8||v.candidatePeakShareP10!<v.baselinePeakShareP10!-.05)))))return null;
 return result;
}
