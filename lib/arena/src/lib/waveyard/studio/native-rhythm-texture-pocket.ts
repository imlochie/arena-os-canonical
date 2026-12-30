import {analyseDrumTexture,type DrumTextureBand,type DrumTextureEvent} from "./drum-texture-context";
import {downsampleToAnalysisPcm} from "./mashup";
const BANDS=["low","low-mid","mid","high"] as const,N=24;
type Attack={t:number;w:number};
type Window={index:number;score:number;nativeCount:number;donorCount:number};
export type NativeRhythmTextureBand={band:DrumTextureBand;train:number;heldout:number;trainWindows:number;heldoutWindows:number;firstHalfWindows:number;secondHalfWindows:number};
export type NativeRhythmTextureEvidence={version:"rhythm-texture-pocket-v1";periodMs:number;spanMs:number;bands:NativeRhythmTextureBand[]};
const mod=(x:number,d:number)=>(x%d+d)%d;
const median=(x:number[])=>{if(!x.length)return -1;const a=x.slice().sort((a,b)=>a-b);return (a[(a.length-1)>>1]!+a[a.length>>1]!)/2;};
function attacks(events:readonly DrumTextureEvent[],band:DrumTextureBand):Attack[]{
 return events.flatMap(e=>e.bandAttacks?.filter(a=>a.band===band&&a.strength>=.45&&Number.isFinite(a.timestampMs)&&a.timestampMs>=0).map(a=>({t:a.timestampMs,w:a.strength}))??[]);
}
function distribution(events:readonly Attack[],start:number,end:number,period:number){
 const bins=Array<number>(N).fill(0);let count=0;
 for(const a of events){if(a.t<start||a.t>=end)continue;const x=mod(a.t,period)/period*N,i=Math.floor(x),f=x-i;
 bins[i]!+=a.w*(1-f);bins[(i+1)%N]!+=a.w*f;count++;}
 return {bins:bins.map((v,i)=>.5*v+.25*bins[(i+N-1)%N]!+.25*bins[(i+1)%N]!),count};
}
const cosine=(a:number[],b:number[])=>a.reduce((s,x,i)=>s+x*b[i]!,0)/Math.max(1e-9,Math.hypot(...a)*Math.hypot(...b));
/** A broad onset phase conflates kicks, syncopated snares and hats. Verify
 * the recurring phase distribution of independently active acoustic attack
 * groups on the actual rendered timeline, without naming instruments from
 * arbitrary spectra or accepting an unobserved early silence. */
export function measureNativeRhythmTexturePocket(nativeDrums:Float32Array,actualDonor:Float32Array,periodMs:number,spanMs:number):NativeRhythmTextureEvidence|null{
 if(!Number.isFinite(periodMs)||periodMs<250||periodMs>1200||!Number.isFinite(spanMs)||spanMs<45000||spanMs>360000||
 nativeDrums.length<Math.round(spanMs*44.1)*2||actualDonor.length<Math.round(spanMs*44.1)*2)return null;
 const a=analyseDrumTexture(downsampleToAnalysisPcm(nativeDrums)).events,b=analyseDrumTexture(downsampleToAnalysisPcm(actualDonor)).events;
 const bands=BANDS.map(band=>{
  const left=attacks(a,band),right=attacks(b,band),rows:Window[]=[];
  for(let start=0,index=0;start+8*periodMs<=spanMs;start+=8*periodMs,index++){
   const x=distribution(left,start,start+8*periodMs,periodMs),y=distribution(right,start,start+8*periodMs,periodMs);
   if(Math.min(x.count,y.count)<6)continue;
   rows.push({index,score:cosine(x.bins,y.bins),nativeCount:x.count,donorCount:y.count});
  }
  const train=rows.filter(r=>r.index%2===0),heldout=rows.filter(r=>r.index%2===1),first=rows.filter(r=>r.index*8*periodMs<spanMs/2);
  return {band,train:median(train.map(r=>r.score)),heldout:median(heldout.map(r=>r.score)),trainWindows:train.length,heldoutWindows:heldout.length,firstHalfWindows:first.length,secondHalfWindows:rows.length-first.length};
 });
 return {version:"rhythm-texture-pocket-v1",periodMs,spanMs,bands};
}
export function nativeRhythmTextureAccepted(e:NativeRhythmTextureEvidence|null){
 if(!e||e.version!=="rhythm-texture-pocket-v1"||!Number.isFinite(e.periodMs)||e.periodMs<250||e.periodMs>1200||
 !Number.isFinite(e.spanMs)||e.spanMs<45000||e.spanMs>360000||!Array.isArray(e.bands)||e.bands.length!==4||BANDS.some(b=>e.bands.filter(x=>x.band===b).length!==1))return false;
 const good=(b:NativeRhythmTextureBand)=>[b.train,b.heldout].every(x=>Number.isFinite(x)&&x>=.60&&x<=1+1e-9)&&
  [b.trainWindows,b.heldoutWindows,b.firstHalfWindows,b.secondHalfWindows].every(n=>Number.isSafeInteger(n)&&n>=4)&&
  b.firstHalfWindows+b.secondHalfWindows===b.trainWindows+b.heldoutWindows;
 return e.bands.every(good);
}
