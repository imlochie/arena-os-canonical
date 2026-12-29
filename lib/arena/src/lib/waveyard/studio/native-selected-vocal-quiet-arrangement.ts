/** An explicit rhythm/arrangement diagnostic for an already independently
 * corroborated selected-vocal frequency. Never infer a tempo from this
 * operation, silently move an accepted arrangement, or claim bass/harmony
 * agreement. Only verified quiet post-performance intervals can be compacted.
 * Every source interval is represented; every nonquiet frame is copied exactly.
 */
import {pulseQuarterRange,pulseWrap,weightedPulseEnvelopeSet} from "./native-coherent-pulse";
const RATE=44100,WINDOW=441,EDGE=882,MIN_RUN=4410+EDGE*2;
const RMS=10**(-48/20),PEAK=10**(-35/20);
export type QuietCompactionSpan={from:number;to:number;outputFrames:number};
export type QuietArrangementWitness={
 phase:"drum-anchor-hypothesis-not-musical-verification";
 trimFrames:number;durationFrames:number;cycleFrames:number;compactSpans:QuietCompactionSpan[];
 drumTrainingMs:number[];heldout:{quarter:number;band:string;beforeMs:number;afterMs:number;bassAfterMs:number}[];
 quiet:{inputCapacityFrames:number;ratio:number;leadingEnergyShare:number};
};
function quiet(pcm:Float32Array,from:number,to:number):boolean{
 for(let i=from;i<to;i+=WINDOW){const n=Math.min(WINDOW,to-i)*2;let sq=0,pk=0;
  for(let j=i*2;j<i*2+n;j++){const x=pcm[j]!;if(!Number.isFinite(x))return false;sq+=x*x;pk=Math.max(pk,Math.abs(x));}
  if(Math.sqrt(sq/n)>RMS||pk>PEAK)return false;
 }
 return true;
}
function energyShare(pcm:Float32Array,frames:number){let cut=0,total=0;for(let i=0;i<pcm.length;i++){const x=pcm[i]!;if(!Number.isFinite(x))return Infinity;total+=x*x;if(i<2*frames)cut+=x*x;}return total>0?cut/total:Infinity;}
/** Source-only geometry, no reference or artist-specific timing. */
export function proposeQuietCompaction(prepared:Float32Array,activeEndFrame:number,targetFrames:number){
 const n=prepared.length/2,reduction=n-targetFrames;
 if(!Number.isSafeInteger(n)||n>RATE*900||!prepared.every(Number.isFinite)||!Number.isSafeInteger(activeEndFrame)||!Number.isSafeInteger(targetFrames)||activeEndFrame<0||activeEndFrame>=n||reduction<=0||targetFrames<=activeEndFrame)return null;
 const runs:{from:number;to:number}[]=[];let from=-1;
 const start=Math.ceil(activeEndFrame/WINDOW)*WINDOW;
 for(let i=start;i<n;i+=WINDOW){const end=Math.min(n,i+WINDOW);
  if(quiet(prepared,i,end)){if(from<0)from=i;}
  else if(from>=0){if(i-from>=MIN_RUN)runs.push({from:from+EDGE,to:i-EDGE});from=-1;}
 }
 if(from>=0&&n-from>=MIN_RUN)runs.push({from:from+EDGE,to:n-EDGE});
 const capacity=runs.reduce((s,x)=>s+x.to-x.from,0),ratio=(capacity-reduction)/capacity;
 if(!Number.isFinite(ratio)||ratio<.4||ratio>=1)return null;
 let allocated=0;const spans=runs.map((x,i)=>{const len=x.to-x.from,remove=i===runs.length-1?reduction-allocated:Math.floor(reduction*len/capacity);allocated+=remove;return {...x,outputFrames:len-remove};});
 if(allocated!==reduction||spans.some(x=>x.outputFrames<=0||!quiet(prepared,x.from,x.to)))return null;
 return {spans,capacity,ratio};
}
/** Revalidate exact source and all quiet bounds, then area-average only
 * quiet interiors. All other frames, including the active performance and
 * 20ms edges, are preserved exactly. */
export function compactVerifiedQuietTail(prepared:Float32Array,activeEndFrame:number,targetFrames:number,spans:readonly QuietCompactionSpan[]){
 const measured=proposeQuietCompaction(prepared,activeEndFrame,targetFrames);
 if(!measured||JSON.stringify(measured.spans)!==JSON.stringify(spans))return null;
 const n=prepared.length/2,out=new Float32Array(targetFrames*2);let read=0,write=0;
 const retain=(from:number,to:number)=>{out.set(prepared.subarray(from*2,to*2),write*2);write+=to-from;};
 for(const q of spans){
  retain(read,q.from);const len=q.to-q.from,scale=len/q.outputFrames;
  for(let j=0;j<q.outputFrames;j++){
   const start=j*scale,end=(j+1)*scale;
   for(let ch=0;ch<2;ch++){let sum=0,weight=0;
    for(let k=Math.floor(start);k<Math.ceil(end);k++){const w=Math.max(0,Math.min(end,k+1)-Math.max(start,k));if(!w)continue;sum+=prepared[(q.from+k)*2+ch]!*w;weight+=w;}
    const value=sum/weight;if(!Number.isFinite(value)||Math.abs(value)>PEAK+1e-7||Math.abs(weight-scale)>1e-7)return null;
    out[(write+j)*2+ch]=value;
   }
  }
  read=q.to;write+=q.outputFrames;
 }
 retain(read,n);return write===targetFrames?out:null;
}
export function measureQuietArrangement(input:{preparedVoice:Float32Array;leadDrums:Float32Array;leadBass:Float32Array;leadBpm:number;activeStartMs:number;activeEndMs:number}):QuietArrangementWitness|null{
 const {preparedVoice,leadDrums,leadBass,leadBpm,activeStartMs,activeEndMs}=input,n=preparedVoice.length/2,frames=leadDrums.length/2;
 if(!preparedVoice.every(Number.isFinite)||!leadDrums.every(Number.isFinite)||!leadBass.every(Number.isFinite)||!Number.isFinite(leadBpm)||leadBpm<60||leadBpm>180||!Number.isSafeInteger(n)||!Number.isSafeInteger(frames)||n>frames||frames>RATE*900||leadBass.length!==leadDrums.length||activeStartMs<0||activeEndMs-activeStartMs<45000||activeEndMs>n/44.1)return null;
 const period=60000/leadBpm,span=activeEndMs-activeStartMs;
 const voice=weightedPulseEnvelopeSet(preparedVoice),drum=weightedPulseEnvelopeSet(leadDrums),bass=weightedPulseEnvelopeSet(leadBass);
 function q(env:typeof voice.all){const a=Math.ceil(activeStartMs/env.frameMs),b=Math.floor(activeEndMs/env.frameMs);return pulseQuarterRange({frameMs:env.frameMs,envelope:env.envelope.subarray(a,b)},leadBpm,span);}
 const d=q(drum.all),b=q(bass.all),v=Object.fromEntries((["all","middle","upper"] as const).map(k=>[k,q(voice[k])]));
 const shift=(a:number,c:number)=>pulseWrap(a-c)*period/360,wrap=(x:number)=>pulseWrap(x/period*360)*period/360;
 const training:number[]=[];
 for(let i=0;i<2;i++)for(const cv of Object.values(v)){if(cv[i]!.strength<.1||d[i]!.strength<.1)return null;training.push(shift(cv[i]!.phaseDegrees,d[i]!.phaseDegrees));}
 const mean=Math.atan2(training.reduce((s,x)=>s+Math.sin(x/period*2*Math.PI),0),training.reduce((s,x)=>s+Math.cos(x/period*2*Math.PI),0))*period/(2*Math.PI);
 if(training.some(x=>Math.abs(wrap(x-mean))>60))return null;
 const negative=mean>0?mean-period:mean,trimFrames=Math.round(-negative*44.1);
 if(trimFrames<441||trimFrames>Math.round(period*44.1)||trimFrames>activeStartMs*44.1||!quiet(preparedVoice,0,trimFrames))return null;
 const leadingEnergyShare=energyShare(preparedVoice,trimFrames);if(leadingEnergyShare>=1e-5)return null;
 const heldout:QuietArrangementWitness["heldout"]=[];
 for(let i=2;i<4;i++)for(const [band,cv] of Object.entries(v)){
  if(cv[i]!.strength<.1||d[i]!.strength<.1)continue;
  const raw=shift(cv[i]!.phaseDegrees,d[i]!.phaseDegrees),bassRaw=shift(cv[i]!.phaseDegrees,b[i]!.phaseDegrees);
  heldout.push({quarter:i+1,band,beforeMs:Math.abs(raw),afterMs:Math.abs(wrap(raw-negative)),bassAfterMs:Math.abs(wrap(bassRaw-negative))});
 }
 if(heldout.length<3||new Set(heldout.map(h=>h.band)).size!==3||heldout.some(h=>h.afterMs>60||h.afterMs>=h.beforeMs))return null;
 const activeEndFrame=Math.ceil(activeEndMs*44.1),bar=period*44.1*4;
 // Only the earliest of at most two full-bar cycles within two bars of the
 // complete prepared vocal; no searching an arbitrary arrangement.
 for(let k=Math.ceil((n-2*bar)/bar);Math.round(k*bar)<n;k++){if(k<=0)continue;const cycleFrames=Math.round(k*bar);
  const compact=proposeQuietCompaction(preparedVoice,activeEndFrame,cycleFrames);if(!compact)continue;
  return {phase:"drum-anchor-hypothesis-not-musical-verification",trimFrames,durationFrames:frames,cycleFrames,compactSpans:compact.spans,drumTrainingMs:training,heldout,quiet:{inputCapacityFrames:compact.capacity,ratio:compact.ratio,leadingEnergyShare}};
 }
 return null;
}
/** Exact explicit diagnostic only. Re-run measured geometry before rendering
 * with source-bound inputs; do not persist this as a normal accepted plan. */
export function renderQuietArrangement(prepared:Float32Array,activeEndMs:number,w:QuietArrangementWitness){
 if(w.phase!=="drum-anchor-hypothesis-not-musical-verification"||!Number.isSafeInteger(w.trimFrames)||w.trimFrames<=0||w.trimFrames>=w.cycleFrames||!Number.isSafeInteger(w.durationFrames)||w.durationFrames<w.cycleFrames||w.durationFrames>RATE*900||!quiet(prepared,0,w.trimFrames)||energyShare(prepared,w.trimFrames)>=1e-5)return null;
 const compact=compactVerifiedQuietTail(prepared,Math.ceil(activeEndMs*44.1),w.cycleFrames,w.compactSpans);if(!compact)return null;
 const out=new Float32Array(w.durationFrames*2);
 for(let at=-w.trimFrames;at<w.durationFrames;at+=w.cycleFrames){const src=Math.max(0,-at),dst=Math.max(0,at),len=Math.min(w.cycleFrames-src,w.durationFrames-dst);if(len>0)out.set(compact.subarray(src*2,(src+len)*2),dst*2);}
 return out;
}
