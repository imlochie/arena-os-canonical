import {detectVocalPitchFrames,detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
import {truePeakDb} from "../mixer/meters";
import {renderNativeRoleTrack,renderNativeRoleStaticMaster,type NativeRolePcm} from "./native-lead-role-render";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {nativeVolumeEvaluator} from "./native-volume-curve";
import type {AutomationPoint} from "../types/arrangement-automation";
const BLOCK=17640,STRIDE=44100,MAX_GAIN=10**(3/20);
const db=(x:number)=>10*Math.log10(Math.max(x,1e-20));
const median=(a:number[])=>a.length?a.sort((x,y)=>x-y)[Math.floor(a.length/2)]!:null;
type Half={n:number;wideDb:number|null;midDb:number|null};
type SourceHalf={n:number;strong:number;correlation:number|null;projectionDb:number|null;vocalToBackingDb:number|null};
export type DeepVocalSourceEvidence={halves:SourceHalf[]};
export type DeepVocalBalance={
 status:"applied"|"unchanged"|"unverified";reason:string;
 original?:Half[];incoming?:Half[];source?:DeepVocalSourceEvidence;
 activeGainDb?:number[];masterGain?:number;points?:AutomationPoint[];
 quietRests?:QuietVocalRest[];protectedRestMs?:number;
};
function presence(pcm:Float32Array){
 const out=new Int32Array(Math.ceil(pcm.length/2/BLOCK));
 for(const f of detectVocalPitchFrames(downsampleToAnalysisPcm(pcm)))if(f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null)out[Math.floor(f.timestampMs/400)]++;
 return out;
}
/** Report-only projection of the already separated vocal onto the original
 * mix minus the other measured lanes. Never saves/reconstructs a residual.
 * A gain proposal needs genuine active vocalist evidence in both halves. */
export function measureDeepVocalSourceEvidence(source:Float32Array,vocal:Float32Array,backing:Float32Array):DeepVocalSourceEvidence|null{
 if(source.length!==vocal.length||source.length!==backing.length||source.length%2||source.length<44100*2*20)return null;
 const p=presence(vocal),rows:{half:number;correlation:number;projectionDb:number;ratioDb:number}[]=[];
 for(let at=0;at+BLOCK*2<=source.length;at+=BLOCK*2){
  if(p[at/(BLOCK*2)]!<4)continue;
  let vv=0,rr=0,vr=0,bb=0;
  for(let i=at;i<at+BLOCK*2;i++){const v=vocal[i]!,b=backing[i]!,r=source[i]!-b;vv+=v*v;rr+=r*r;vr+=v*r;bb+=b*b;}
  if(vv/(BLOCK*2)<1e-5||bb/(BLOCK*2)<1e-5||rr<=0)continue;
  rows.push({half:at<source.length/2?0:1,correlation:vr/Math.sqrt(vv*rr),projectionDb:20*Math.log10(Math.max(.0001,vr/vv)),ratioDb:db(vv/bb)});
 }
 return {halves:[0,1].map(h=>{const r=rows.filter(x=>x.half===h),strong=r.filter(x=>x.correlation>=.7);return {n:r.length,strong:strong.length,
  correlation:median(r.map(x=>x.correlation)),projectionDb:median(strong.map(x=>x.projectionDb)),vocalToBackingDb:median(r.map(x=>x.ratioDb))};})};
}
function powers(p:Float32Array){
 const hp=designBiquad({type:"highpass",freqHz:250,q:.7071},11025),lp=designBiquad({type:"lowpass",freqHz:3200,q:.7071},11025);
 const hs=[newBiquadState(),newBiquadState()],ls=[newBiquadState(),newBiquadState()],out:{wide:number;mid:number}[]=[];
 for(let at=0;at+BLOCK*2<=p.length;at+=BLOCK*2){let wide=0,mid=0;
  for(let i=at;i<at+BLOCK*2;i+=8)for(let c=0;c<2;c++){
   const v=(p[i+c]!+p[i+c+2]!+p[i+c+4]!+p[i+c+6]!)/4;
   wide+=v*v;const y=biquadSample(lp,ls[c]!,biquadSample(hp,hs[c]!,v));mid+=y*y;
  }out.push({wide:wide/(BLOCK/2),mid:mid/(BLOCK/2)});
 }return out;
}
function voiceBalance(v:Float32Array,b:Float32Array,entry=0,extent=v.length/2){
 const vp=powers(v),bp=powers(b),p=presence(v);
 const sorted=vp.map(w=>w.wide).sort((a,b)=>a-b);const floor=Math.max(1e-5,(sorted[Math.floor(sorted.length*.8)]??0)*10**(-15/10));
 const rows=vp.flatMap((w,i)=>{
  const at=i*BLOCK+BLOCK/2;
  if(at<entry||at>=entry+extent||p[i]!<4||w.wide<floor||!bp[i]||bp[i]!.wide<1e-5||bp[i]!.mid<1e-7)return [];
  return [{half:at<entry+extent/2?0:1,wide:db(w.wide/bp[i]!.wide),mid:db(w.mid/bp[i]!.mid),atFrame:at}];
 });
 return {rows,halves:[0,1].map(h=>{const r=rows.filter(x=>x.half===h);return {n:r.length,wideDb:median(r.map(x=>x.wide)),midDb:median(r.map(x=>x.mid))};})};
}
export function corroboratedDeepVocalDeficit(original:readonly Half[],incoming:readonly Half[],source:DeepVocalSourceEvidence){
 return original.length===2&&incoming.length===2&&source.halves.length===2&&[0,1].every(h=>{
  const a=original[h]!,b=incoming[h]!,s=source.halves[h]!;
  return a.n>=40&&b.n>=40&&s.n>=40&&s.strong/s.n>=.6&&
    [a.wideDb,a.midDb,b.wideDb,b.midDb,s.correlation,s.projectionDb,s.vocalToBackingDb].every(x=>x!==null&&Number.isFinite(x))&&
    s.correlation!>=.7&&Math.abs(s.projectionDb!)<=1&&a.wideDb!-b.wideDb!>=5&&a.midDb!-b.midDb!>=5&&s.vocalToBackingDb!-b.wideDb!>=4;
 });
}
export type QuietVocalRest={fromMs:number;toMs:number};
/** A low-energy interval is not always a rest: both measured pitch and
 * spectral attacks protect nearby material, including unpitched consonants.
 * Conservative 100 ms power/peak windows, relative and absolute bounds,
 * >=1 s continuous low activity. Only optional gain is withheld; no audio
 * is cut, muted, or reconstructed. */
export function measureQuietVocalRests(voice:Float32Array):QuietVocalRest[]{
 const frames=voice.length/2,hop=4410;
 if(!Number.isSafeInteger(frames)||frames<hop*10)return [];
 const windows:{fromMs:number;toMs:number;rmsDb:number;peakDb:number}[]=[];
 for(let at=0;at+hop<=frames;at+=hop){
  let power=0,peak=0;
  for(let i=at*2;i<(at+hop)*2;i++){const v=voice[i]!;if(!Number.isFinite(v))return [];power+=v*v;peak=Math.max(peak,Math.abs(v));}
  windows.push({fromMs:at/44.1,toMs:(at+hop)/44.1,rmsDb:db(power/(hop*2)),peakDb:20*Math.log10(Math.max(1e-10,peak))});
 }
 const sorted=windows.map(w=>w.rmsDb).sort((a,b)=>a-b),p90=sorted[Math.floor(sorted.length*.9)]!;
 if(p90< -40)return [];
 const mono=downsampleToAnalysisPcm(voice);
 const events=[...detectVocalPitchFrames(mono).filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null).map(f=>f.timestampMs),
  ...detectSpectralAttacks(mono).filter(a=>a.confidence>=.5&&a.strength>=.15).map(a=>a.timestampMs)].sort((a,b)=>a-b);
 const runs:QuietVocalRest[]=[];let from:number|null=null,to=0,cursor=0;
 for(const w of windows){
  while(cursor<events.length&&events[cursor]!<w.fromMs-150)cursor++;
  const quiet=w.rmsDb<=Math.min(-45,p90-30)&&w.peakDb<=-32&&!(cursor<events.length&&events[cursor]!<=w.toMs+150);
  if(quiet){if(from===null)from=w.fromMs;to=w.toMs;}
  else if(from!==null){if(to-from>=1000)runs.push({fromMs:from,toMs:to});from=null;}
 }
 if(from!==null&&to-from>=1000)runs.push({fromMs:from,toMs:to});
 // Four exact knots per rest, within the existing 1,024 point contract.
 const capacity=Math.max(0,Math.floor((1024-(Math.ceil(frames/STRIDE)+1))/4));
 return runs.sort((a,b)=>(b.toMs-b.fromMs)-(a.toMs-a.fromMs)||a.fromMs-b.fromMs).slice(0,capacity).sort((a,b)=>a.fromMs-b.fromMs);
}
/** Intersect the existing headroom envelope with a rest-only cap, using
 * exact integer-ms rest edges plus 300 ms smooth fades. The result cannot
 * exceed either piecewise linear cap, and remains at unity throughout rests. */
export function protectQuietVocalRests(points:readonly AutomationPoint[],rests:readonly QuietVocalRest[],durationMs:number):AutomationPoint[]{
 const evalBase=nativeVolumeEvaluator(points,1),keys=new Set(points.map(p=>p.timelineMs));
 for(const r of rests)for(const t of [Math.max(0,r.fromMs-300),r.fromMs,r.toMs,Math.min(durationMs,r.toMs+300)])keys.add(t);
 return [...keys].sort((a,b)=>a-b).map(t=>{
  let value=evalBase(t);
  for(const r of rests){
   const distance=t<r.fromMs?r.fromMs-t:t>r.toMs?t-r.toMs:0;
   value=Math.min(value,1+(MAX_GAIN-1)*Math.min(1,distance/300));
  }
  return {timelineMs:t,value};
 });
}
/** Smooth donor-only boost. Adjacent one-second knot minima never exceed a
 * block's sample-peak headroom; intersample conflicts reserve the offending
 * block and its neighbors at unity. Whole-mix true peak is checked again.
 * The saved master gain must equal the unchanged native audition's gain. */
export function deepVocalHeadroomCurve(backing:Float32Array,voice:Float32Array,masterGain:number,rests:readonly QuietVocalRest[]=[]){
 if(backing.length!==voice.length||backing.length%2||backing.length<2||!Number.isFinite(masterGain)||masterGain<=0||masterGain>1)return null;
 const frames=voice.length/2,cap=.95/masterGain*.995;
 const bounds:number[]=[];
 for(let frame=0;frame<frames;frame+=STRIDE){
  let gain=MAX_GAIN;
  for(let i=frame*2;i<Math.min(voice.length,(frame+STRIDE)*2);i++){
   const v=voice[i]!,b=backing[i]!;if(!Number.isFinite(v)||!Number.isFinite(b))return null;
   if(Math.abs(v)>1e-8)gain=Math.min(gain,v>0?(cap-b)/v:(-cap-b)/v);
  }bounds.push(Math.max(1,gain));
 }
 let points=Array.from({length:bounds.length+1},(_,i)=>({timelineMs:i*1000,value:Math.min(bounds[Math.max(0,i-1)]!,bounds[Math.min(bounds.length-1,i)]!)}));
 if(rests.some(r=>!Number.isSafeInteger(r.fromMs)||!Number.isSafeInteger(r.toMs)||r.fromMs<0||r.toMs<=r.fromMs||r.toMs>Math.floor(frames/44.1)))return null;
 if(rests.length)points=protectQuietVocalRests(points,rests,Math.ceil(frames/44.1));
 if(points.length>1024)return null;
 const mix=new Float32Array(voice.length);
 for(let attempt=0;attempt<8;attempt++){
  // Quantize before peak verification to match the persisted real-valued fader.
  points=points.map(p=>({...p,value:Math.max(1,Math.floor(p.value*1e6)/1e6)}));
  const evaluate=nativeVolumeEvaluator(points,1);
  for(let i=0;i<voice.length;i+=2){const g=evaluate(i/2/44.1);mix[i]=backing[i]!+voice[i]!*g;mix[i+1]=backing[i+1]!+voice[i+1]!*g;}
  if(10**(truePeakDb(mix,44100)/20)*masterGain<=.9500001)return points;
  const bad:number[]=[];
  for(let i=0;i<bounds.length;i++){const a=Math.max(0,i*STRIDE-32),b=Math.min(frames,(i+1)*STRIDE+32);if(10**(truePeakDb(mix.subarray(a*2,b*2),44100)/20)*masterGain>.9500001)bad.push(i);}
  if(!bad.length)points=points.map(p=>({...p,value:1+(p.value-1)*.75}));
  else points=points.map(p=>bad.some(i=>p.timelineMs>=Math.max(0,i-1)*1000&&p.timelineMs<=(i+2)*1000)?{...p,value:1}:p);
 }return null;
}
export function fitNativeDeepVocalBalance(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],reference:NativeRolePcm|null,source:DeepVocalSourceEvidence|null):DeepVocalBalance{
 const unavailable=(reason:string):DeepVocalBalance=>({status:"unverified",reason});
 if(!plan.nativeDeepBacking||plan.deepVocalBalance||!reference||!source||reference.role!=="vocals"||reference.sourceId!==plan.leadSourceId)return unavailable("Complete native vocalist and original donor evidence are required.");
 const vocal=plan.roles.find(r=>r.role==="vocals"),native=plan.roles.filter(r=>r.native);
 if(!vocal||vocal.native||native.length!==5||vocal.pitchSemitones!==0||reference.sampleRate!==44100||reference.sourceChecksumSha256!==native[0]!.sourceChecksumSha256||reference.pcm.length!==native[0]!.preparedSourceFrames*2)return unavailable("Deep native roles or source clock mismatch.");
 const backing=new Float32Array(plan.durationFrames*2),originalBacking=new Float32Array(reference.pcm.length);
 const find=(r:typeof vocal)=>selected.find(s=>s.role===r!.role&&s.sourceId===r!.sourceId);
 for(const r of native){const s=find(r);if(!s)return unavailable("Native backing source missing.");const p=renderNativeRoleTrack(r,s,plan.durationFrames);
  for(let i=0;i<p.length;i++)backing[i]+=p[i]!;for(let i=0;i<s.pcm.length;i++)originalBacking[i]+=s.pcm[i]!;
 }
 const voiceSource=find(vocal);if(!voiceSource)return unavailable("Donor source missing.");
 const voice=renderNativeRoleTrack(vocal,voiceSource,plan.durationFrames),a=voiceBalance(reference.pcm,originalBacking),b=voiceBalance(voice,backing,vocal.entryFrame,plan.durationFrames-vocal.entryFrame);
 const evidence={original:a.halves,incoming:b.halves,source};
 if(!corroboratedDeepVocalDeficit(a.halves,b.halves,source))return {status:"unchanged",reason:"No consistent, independently supported vocal level deficit.",...evidence};
 const {masterGain}=renderNativeRoleStaticMaster(plan,selected);
 const quietRests=measureQuietVocalRests(voice);
 const points=deepVocalHeadroomCurve(backing,voice,masterGain,quietRests);if(!points)return {status:"unchanged",reason:"No safe unchanged-backing headroom.",...evidence};
 const ev=nativeVolumeEvaluator(points,1),activeGainDb=[0,1].map(h=>median(b.rows.filter(x=>x.half===h).map(x=>20*Math.log10(ev(x.atFrame/44.1))))??0);
 if(activeGainDb.some(x=>x<2))return {status:"unchanged",reason:"Peak-safe change is too small in part of the performance.",...evidence};
 return {status:"applied",reason:"The incoming vocal is consistently buried; an editable, peak-safe vocal-only gain curve preserves measured quiet rests, the original backing and master gain.",masterGain,points,activeGainDb,quietRests,protectedRestMs:quietRests.reduce((sum,r)=>sum+r.toMs-r.fromMs,0),...evidence};
}
