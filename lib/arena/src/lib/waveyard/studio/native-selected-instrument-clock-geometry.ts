import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {InstrumentTransferSummary} from "./native-instrument-rate";
import type {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";

type Hits={n:number;support:number};
export type SelectedInstrumentRoleWitness={
 sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;frames:number;bpm:number;originMs:number;
 sourceHits:readonly {events:number;support:number}[];roleHits:readonly {events:number;support:number}[];
 maxSourcePhaseMs:number;maxRolePhaseMs:number;maxCrossPhaseMs:number;
};
export type SelectedInstrumentTargetWitness={
 sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;bpm:number;originMs:number;
 doubleCrossMs:readonly number[];drumHits:readonly Hits[];rawDoubleHits:readonly Hits[];
};
export type SelectedInstrumentPhaseSummary={windows:number;qualifiedWindows:number;medianMs:number;p90Ms:number;maxMs:number;quarters:readonly number[]};
type Support=NonNullable<ReturnType<typeof measureRenderedInstrumentSupport>>;
export type NativeSelectedInstrumentClockProof={
 version:"selected-instrument-role-clock-v1";
 source:SelectedInstrumentRoleWitness;target:SelectedInstrumentTargetWitness;
 ratio:number;pitchSemitones:number;entryFrame:number;gapFrames:number;preparedFrames:number;
 transfer:InstrumentTransferSummary;
 preparedBpm:number;preparedBands:number[];
 first:SelectedInstrumentPhaseSummary;repeat:SelectedInstrumentPhaseSummary;
 before:Support;after:Support;
};
const sha=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/i.test(x);
const finite=(x:number)=>Number.isFinite(x);
const frames=(x:number)=>Number.isSafeInteger(x)&&x>=44100*90&&x<=44100*300;
const bounded=(x:number,min:number,max:number)=>finite(x)&&x>=min&&x<=max;
const validHits=(xs:readonly {events:number;support:number}[])=>Array.isArray(xs)&&xs.length===4&&xs.every(x=>Number.isSafeInteger(x.events)&&x.events>=40&&bounded(x.support,.22,1));
const targetHits=(xs:readonly Hits[])=>Array.isArray(xs)&&xs.length===4&&xs.every(x=>Number.isSafeInteger(x.n)&&x.n>=40&&bounded(x.support,.22,1));
export function validSelectedInstrumentSourceWitness(x:SelectedInstrumentRoleWitness){return !!x&&typeof x.sourceId==="string"&&sha(x.sourceChecksumSha256)&&sha(x.stemChecksumSha256)&&frames(x.frames)&&
 bounded(x.bpm,60,180)&&bounded(x.originMs,0,60000/x.bpm)&&validHits(x.sourceHits)&&validHits(x.roleHits)&&
 bounded(x.maxSourcePhaseMs,0,35)&&bounded(x.maxRolePhaseMs,0,35)&&bounded(x.maxCrossPhaseMs,0,40);}
export function validSelectedInstrumentTargetWitness(x:SelectedInstrumentTargetWitness){return !!x&&typeof x.sourceId==="string"&&sha(x.sourceChecksumSha256)&&sha(x.drumChecksumSha256)&&frames(x.frames)&&
 bounded(x.bpm,60,180)&&bounded(x.originMs,0,60000/x.bpm)&&Array.isArray(x.doubleCrossMs)&&x.doubleCrossMs.length===4&&x.doubleCrossMs.every(v=>bounded(v,0,25))&&targetHits(x.drumHits)&&targetHits(x.rawDoubleHits);}
/** Report only the already unsupported, exact whole-donor extension shape.
 * This is not a reusable fit receipt and establishes no prepared-role or
 * reprise quality. Unknown/mutated roles keep the original refusal. */
export function describeSelectedInstrumentClockUnsupportedGeometry(plan:NativeRoleClockPlan,source:SelectedInstrumentRoleWitness,target:SelectedInstrumentTargetWitness){
 const r=plan.roles.find(x=>x.role==="other"),d=plan.roles.find(x=>x.role==="drums");
 if(!r||!d||r.native||!d.native||!validSelectedInstrumentSourceWitness(source)||!validSelectedInstrumentTargetWitness(target)||
  plan.nativeDeepBacking||plan.crossPulse||plan.nativeMeterAlias||plan.nativeSelectedInstrumentClock||plan.roles.length!==4||new Set(plan.roles.map(x=>x.role)).size!==4||
  plan.leadSourceId!==target.sourceId||plan.masterBpm!==target.bpm||source.sourceId===target.sourceId||
  r.sourceId!==source.sourceId||r.sourceChecksumSha256!==source.sourceChecksumSha256||r.stemChecksumSha256!==source.stemChecksumSha256||r.preparedSourceFrames!==source.frames||
  d.sourceId!==target.sourceId||d.sourceChecksumSha256!==target.sourceChecksumSha256||d.stemChecksumSha256!==target.drumChecksumSha256||
  r.renderMode||r.warpPoints||r.quietPhraseRotation||r.restartGapFrames||r.durationRatio!==source.bpm/target.bpm||!bounded(r.durationRatio,.75,1.33)||
  r.preparedOutputFrames!==Math.round(source.frames*r.durationRatio)||r.passes.length!==1||!Number.isSafeInteger(r.entryFrame)||r.entryFrame<0||
  !Number.isSafeInteger(plan.durationFrames)||plan.durationFrames!==r.entryFrame+r.preparedOutputFrames||plan.durationFrames<=target.frames)return null;
 const nativeRepriseFrames=plan.durationFrames-target.frames;
 const a=r.passes[0]!;
 if(a.timelineStartFrame!==r.entryFrame||a.sourceOffsetFrame!==0||a.sourceDurationFrames!==source.frames||a.durationFrames!==r.preparedOutputFrames)return null;
 if(!plan.roles.filter(x=>x!==r).every(x=>{
  if(!x.native||x.sourceId!==target.sourceId||x.sourceChecksumSha256!==target.sourceChecksumSha256||!sha(x.stemChecksumSha256)||
   x.entryFrame!==0||x.durationRatio!==1||x.pitchSemitones!==0||x.preparedSourceFrames!==target.frames||x.preparedOutputFrames!==target.frames||
   x.renderMode||x.warpPoints||x.quietPhraseRotation||x.restartGapFrames)return false;
  const first=x.passes[0],second=x.passes[1];
  if(!first||first.timelineStartFrame!==0||first.sourceOffsetFrame!==0||first.durationFrames!==target.frames||first.sourceDurationFrames!==target.frames||first.tempoMap!==null)return false;
  if(x.role==="vocals")return x.passes.length===1;
  return (x.role==="drums"||x.role==="bass")&&x.passes.length===2&&!!second&&second.timelineStartFrame===target.frames&&
   second.sourceOffsetFrame===0&&second.durationFrames===nativeRepriseFrames&&second.sourceDurationFrames===nativeRepriseFrames&&second.tempoMap===null;
 }))return null;
 return {stage:"complete-donor-native-reprise-not-verified" as const,nativeFrames:target.frames,preparedFrames:r.preparedOutputFrames,entryFrame:r.entryFrame,arrangementFrames:plan.durationFrames,nativeRepriseFrames,selectedPassCount:1 as const,sampleRate:44100 as const};
}
export function selectedInstrumentTransferPreserved(x:InstrumentTransferSummary,sourceFrames:number){
 const opportunities=Math.floor((sourceFrames/44.1-21000)/8000)+1;
 return !!x&&Number.isSafeInteger(x.matched)&&x.matched>=12&&x.matched>=opportunities*.7&&Number.isSafeInteger(x.heldout)&&x.heldout>=6&&x.heldout<x.matched&&
 bounded(x.afterMedianMs,0,15)&&bounded(x.afterP90Ms,0,30)&&bounded(x.afterCorrelation,.5,1+1e-8);
}
export function selectedInstrumentPhaseAccepted(p:SelectedInstrumentPhaseSummary,repeat:boolean,periodMs:number){
 return !!p&&Number.isSafeInteger(p.windows)&&p.windows>=(repeat?2:8)&&Number.isSafeInteger(p.qualifiedWindows)&&p.qualifiedWindows>=(repeat?2:8)&&p.qualifiedWindows<=p.windows&&
 p.qualifiedWindows/p.windows>=.7&&Array.isArray(p.quarters)&&p.quarters.length===(repeat?1:4)&&p.quarters.every(n=>Number.isSafeInteger(n)&&n>=1)&&p.quarters.reduce((sum,n)=>sum+n,0)===p.qualifiedWindows&&
 bounded(p.medianMs,0,30)&&bounded(p.p90Ms,p.medianMs,60)&&bounded(p.maxMs,p.p90Ms,periodMs/4);
}
export function selectedInstrumentHarmonyRetained(a:Support,b:Support){
 const good=(s:Support)=>!!s&&bounded(s.activeMs,10000,900000)&&[s.bass,s.vocal].every(x=>[x.first,x.second,x.mean].every(v=>bounded(v,0,1+1e-8))&&bounded(x.firstMs,4000,900000)&&bounded(x.secondMs,4000,900000))&&s.bass.firstMs>=8000&&s.bass.secondMs>=8000;
 return good(a)&&good(b)&&b.activeMs>=a.activeMs*.95&&(["bass","vocal"] as const).every(k=>b[k].firstMs>=a[k].firstMs*.95&&b[k].secondMs>=a[k].secondMs*.95&&b[k].first>=a[k].first-.025&&b[k].second>=a[k].second-.025&&b[k].mean>=a[k].mean-.015);
}
export function selectedInstrumentRepeatGap(preparedFrames:number,bpm:number){
 if(!Number.isSafeInteger(preparedFrames)||preparedFrames<=0||!bounded(bpm,60,180))return null;
 const p=60000/bpm,cycle=preparedFrames/44.1;
 if(Math.abs(cycle-Math.round(cycle/p)*p)<30)return 0;
 const tail=Math.ceil(cycle/p)*p-cycle;
 const n=Math.round(tail*44.1);
 return n<=17640?n:null;
}
export function validateNativeSelectedInstrumentClockPlan(plan:NativeRoleClockPlan){
 const x=plan.nativeSelectedInstrumentClock;if(!x)return true;
 const r=plan.roles.find(x=>x.role==="other"),d=plan.roles.find(x=>x.role==="drums");
 if(x.version!=="selected-instrument-role-clock-v1"||!validSelectedInstrumentSourceWitness(x.source)||!validSelectedInstrumentTargetWitness(x.target)||!r||!d||r.native||!d.native||plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||!plan.roles.some(r=>r.role==="vocals")||!plan.roles.some(r=>r.role==="bass")||
  plan.nativeDeepBacking||plan.crossPulse||plan.nativeMeterAlias||plan.nativeInstrumentPocket||plan.nativeInstrumentRate||plan.nativeInstrumentSpectral||r.renderMode||r.warpPoints||r.quietPhraseRotation||
  x.source.sourceId!==r.sourceId||x.source.sourceChecksumSha256!==r.sourceChecksumSha256||x.source.stemChecksumSha256!==r.stemChecksumSha256||x.source.frames!==r.preparedSourceFrames||
  x.target.sourceId!==plan.leadSourceId||x.target.sourceChecksumSha256!==d.sourceChecksumSha256||x.target.drumChecksumSha256!==d.stemChecksumSha256||x.target.frames!==plan.durationFrames||
  plan.masterBpm!==x.target.bpm||x.ratio!==x.source.bpm/x.target.bpm||!bounded(x.ratio,.75,1.33)||r.durationRatio!==x.ratio||x.pitchSemitones!==r.pitchSemitones||!Number.isInteger(x.pitchSemitones)||Math.abs(x.pitchSemitones)>4||
  x.preparedFrames!==Math.round(r.preparedSourceFrames*x.ratio)||r.preparedOutputFrames!==x.preparedFrames||!Number.isSafeInteger(x.entryFrame)||x.entryFrame<0||x.entryFrame!==r.entryFrame||
  x.gapFrames!==selectedInstrumentRepeatGap(x.preparedFrames,x.target.bpm)||x.gapFrames!==(r.restartGapFrames??0)||r.passes.length!==2||
  !selectedInstrumentTransferPreserved(x.transfer,x.source.frames)||!finite(x.preparedBpm)||Math.abs(x.preparedBpm-x.target.bpm)>.12||!Array.isArray(x.preparedBands)||x.preparedBands.length<2||x.preparedBands.length>3||x.preparedBands.some(b=>!finite(b)||Math.abs(b-x.target.bpm)>.12)||
  !selectedInstrumentPhaseAccepted(x.first,false,60000/x.target.bpm)||!selectedInstrumentPhaseAccepted(x.repeat,true,60000/x.target.bpm)||!selectedInstrumentHarmonyRetained(x.before,x.after))return false;
 const [a,b]=r.passes,second=x.entryFrame+x.preparedFrames+x.gapFrames,n=plan.durationFrames-second;
 if(!a||!b||a.timelineStartFrame!==x.entryFrame||a.sourceOffsetFrame!==0||a.sourceDurationFrames!==r.preparedSourceFrames||a.durationFrames!==x.preparedFrames||
  b.timelineStartFrame!==second||b.sourceOffsetFrame!==0||b.durationFrames!==n||n<44100*18||n>=x.preparedFrames||b.sourceDurationFrames!==Math.min(r.preparedSourceFrames,Math.ceil(n/x.ratio))||
  x.first.windows!==Math.floor((a.durationFrames/44.1-2000)/8000)||x.repeat.windows!==Math.floor((b.durationFrames/44.1-2000)/8000))return false;
 if([a,b].some(p=>{const t=p.tempoMap?.points;return !t||t.length<2||Math.abs(t[0]!.sourceMs)>.03||Math.abs(t[0]!.outputMs)>.03||
   Math.abs(t.at(-1)!.sourceMs-p.sourceDurationFrames/44.1)>.05||Math.abs(t.at(-1)!.outputMs-p.durationFrames/44.1)>.05||
   t.some((k,i)=>!finite(k.sourceMs)||!finite(k.outputMs)||Math.abs(k.outputMs-k.sourceMs*x.ratio)>.1||i>0&&(k.sourceMs<=t[i-1]!.sourceMs||k.outputMs<=t[i-1]!.outputMs));}))return false;
 return plan.roles.filter(k=>k!==r).every(k=>k.native&&k.sourceId===plan.leadSourceId&&k.sourceChecksumSha256===x.target.sourceChecksumSha256&&k.entryFrame===0&&k.pitchSemitones===0&&k.durationRatio===1&&k.preparedSourceFrames===plan.durationFrames&&k.preparedOutputFrames===plan.durationFrames&&k.passes.length===1&&k.passes[0]!.timelineStartFrame===0&&k.passes[0]!.sourceOffsetFrame===0&&k.passes[0]!.sourceDurationFrames===plan.durationFrames&&k.passes[0]!.durationFrames===plan.durationFrames&&k.passes[0]!.tempoMap===null);
}
