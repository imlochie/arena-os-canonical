/** An explicit rhythm/arrangement diagnostic for an already independently
 * corroborated selected-vocal frequency. Never infer a tempo from this
 * operation, silently move an accepted arrangement, or claim bass/harmony
 * agreement. Only verified quiet post-performance intervals can be compacted.
 * Every source interval is represented; every nonquiet frame is copied exactly.
 */
import {pulseQuarterRange,pulseWrap,weightedPulseEnvelopeSet} from "./native-coherent-pulse";
import {quiet,energyShare,proposeQuietCompaction,type QuietArrangementWitness} from "./native-selected-vocal-quiet-render";
export {proposeQuietCompaction,compactVerifiedQuietTail,renderQuietArrangement} from "./native-selected-vocal-quiet-render";
export type {QuietCompactionSpan,QuietArrangementWitness} from "./native-selected-vocal-quiet-render";
const RATE=44100;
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
