import {detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import type {VocalPitchFrame} from "../types/vocal-analysis";
const valid=(f:VocalPitchFrame)=>f.voiced&&f.confidence>=.75&&f.confidence<=1&&f.midiFloat!==null&&Number.isFinite(f.midiFloat)&&Number.isFinite(f.timestampMs);
const q=(xs:number[],p:number)=>[...xs].sort((a,b)=>a-b)[Math.floor((xs.length-1)*p)]??null;
/** Independent source-selected voiced pitch contours. The nearest observed
 * frame is chosen by timing only, never by matching the desired note. Missing
 * observations count against coverage and no expected transposition occurs. */
export function measureNativeMappedVocalPitch(source:Float32Array,before:Float32Array,after:Float32Array,ratio:number){
 const S=source.length/2,F=before.length/2;if(!Number.isSafeInteger(S)||!Number.isSafeInteger(F)||F!==Math.round(S*ratio)||after.length!==before.length)return null;
 const sourcePitch=detectVocalPitchFrames(downsampleToAnalysisPcm(source)),prior=detectVocalPitchFrames(downsampleToAnalysisPcm(before)).filter(valid),next=detectVocalPitchFrames(downsampleToAnalysisPcm(after)).filter(valid);
 function nearest(xs:VocalPitchFrame[],t:number){
  let lo=0,hi=xs.length;while(lo<hi){const m=(lo+hi)>>>1;if(xs[m]!.timestampMs<t)lo=m+1;else hi=m;}
  const a=xs[lo-1],b=xs[lo];const found=!a?b:!b?a:Math.abs(a.timestampMs-t)<=Math.abs(b.timestampMs-t)?a:b;
  return found&&Math.abs(found.timestampMs-t)<=24?found:null;
 }
 const rows=Array.from({length:4},()=>({eligible:0,old:[] as number[],next:[] as number[],lost:0}));
 for(let i=1;i+1<sourcePitch.length;i+=2){
  const a=sourcePitch[i-1]!,s=sourcePitch[i]!,b=sourcePitch[i+1]!;
  if(!valid(s)||!valid(a)||!valid(b)||Math.abs(a.midiFloat!-s.midiFloat!)>.6||Math.abs(b.midiFloat!-s.midiFloat!)>.6)continue;
  const r=rows[Math.min(3,Math.floor(s.timestampMs/(S/44.1)*4))]!;r.eligible++;
  const x=nearest(prior,s.timestampMs*ratio),y=nearest(next,s.timestampMs*ratio);
  if(x)r.old.push(Math.abs(x.midiFloat!-s.midiFloat!));if(y)r.next.push(Math.abs(y.midiFloat!-s.midiFloat!));if(x&&!y)r.lost++;
 }
 const summary=rows.map(r=>({eligible:r.eligible,beforeMatched:r.old.length,afterMatched:r.next.length,lost:r.lost,beforeP90Semitones:q(r.old,.9),afterP90Semitones:q(r.next,.9),
 beforeMedianSemitones:q(r.old,.5),afterMedianSemitones:q(r.next,.5)}));
 return summary;
}
export function nativeMappedVocalPitchAccepted(rows:ReturnType<typeof measureNativeMappedVocalPitch>):boolean{
 return !!rows&&rows.length===4&&rows.every(r=>r.eligible>=18&&r.afterMatched>=.85*r.eligible&&r.afterMatched>=r.beforeMatched&&r.lost<=Math.max(1,r.eligible*.03)&&
  r.beforeP90Semitones!==null&&r.afterP90Semitones!==null&&r.afterP90Semitones<=Math.max(.3,r.beforeP90Semitones+.1)&&r.afterP90Semitones<=.65&&r.afterMedianSemitones!==null&&r.afterMedianSemitones<=.25);
}
