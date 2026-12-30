import type {NativeRoleClockPlan,NativeRolePlacement,NativeRolePass} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {weightedPulseEnvelopeSet,measureCoherentPulse,pulseWrap} from "./native-coherent-pulse";
import {measureCoherentPulseBands} from "./native-coherent-pulse-batch";
import {measureAliasTimelinePulse} from "./native-meter-alias";
import {measureInstrumentTransfer} from "./native-instrument-rate";
import {instrumentPocketQuietEdges} from "./native-instrument-pocket";
import {prepareWholeRoleSource,cropPreparedRole,donorClipTempoMap} from "./local-tempo-map";
import {measureVocalBackingPitchBank,downsampleToAnalysisPcm} from "./mashup";
import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";
import {validSelectedInstrumentSourceWitness,validSelectedInstrumentTargetWitness,selectedInstrumentTransferPreserved,selectedInstrumentPhaseAccepted,selectedInstrumentHarmonyRetained,selectedInstrumentRepeatGap,validateNativeSelectedInstrumentClockPlan,type NativeSelectedInstrumentClockProof,type SelectedInstrumentRoleWitness,type SelectedInstrumentTargetWitness,type SelectedInstrumentPhaseSummary} from "./native-selected-instrument-clock-geometry";

const ms=(n:number)=>n/44.1;
const median=(xs:number[])=>{const s=xs.slice().sort((a,b)=>a-b);return (s[(s.length-1)>>1]!+s[s.length>>1]!)/2;};
const salience=(pcm:Float32Array)=>{const bank=measureVocalBackingPitchBank(pcm,44100,"melody");return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:Math.min(bank.durationMs,w.atMs+bank.hopMs/2),relativeChroma:w.chroma.map(x=>x/Math.max(...w.chroma,1e-9))}));};
function track(r:NativeRolePlacement,prepared:Float32Array,frames:number){
 const out=new Float32Array(frames*2);
 for(const p of r.passes){const part=cropPreparedRole(prepared,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:p.timelineStartFrame,clipFrames:p.durationFrames,pitchSemitones:r.pitchSemitones,taper:true},0,p.durationFrames);if(!part)return null;out.set(part,p.timelineStartFrame*2);}
 return out;
}
type Env=ReturnType<typeof weightedPulseEnvelopeSet>;
/** Validate actual PREPARED source clocks against the native drum spectral
 * clock in disjoint complete 8s windows, excluding both seam margins.
 * A role can have an intentional different subdivision; do not infer full
 * beat ordinal from that subdivision. The full pulse must be independently
 * present in at least two fixed bands in each qualified window. */
function phaseProof(target:Env,prepared:Env,p:NativeRolePass,bpm:number,repeat:boolean):SelectedInstrumentPhaseSummary|null{
 const period=60000/bpm,start=ms(p.timelineStartFrame),end=start+ms(p.durationFrames),span=end-start,rows:number[]=[],quarters=Array<number>(repeat?1:4).fill(0);
 let windows=0,qualifiedWindows=0;
 for(let a=start+1000;a+8000<=end-1000;a+=8000){
  windows++;const b=a+8000,errors:number[]=[];
  for(const k of ["all","middle","upper"] as const){
   const x=measureAliasTimelinePulse(target[k],[0],bpm,a,b),y=measureAliasTimelinePulse(prepared[k],[start],bpm,a,b);
   if(x.strength>=.1&&y.strength>=.1)errors.push(Math.abs(pulseWrap(y.phaseDegrees-x.phaseDegrees))*period/360);
  }
  if(errors.length>=2){qualifiedWindows++;rows.push(...errors);quarters[repeat?0:Math.min(3,Math.floor((a+4000-start)/span*4))]!++;}
 }
 if(!rows.length)return null;
 const sorted=rows.sort((a,b)=>a-b);
 return {windows,qualifiedWindows,medianMs:median(sorted),p90Ms:sorted[Math.ceil(.9*sorted.length)-1]!,maxMs:sorted.at(-1)!,quarters};
}
/** Preserve a full selected Instruments source when the discarded drums
 * could not establish its clock. The original role layout and target lead
 * are unchanged. A physically justified quiet restart is allowed only if
 * actual prepared role phase AND actual Bass/vocal harmonic support pass.
 * Otherwise the caller must keep the original automatic refusal. */
/** Report an actual measured phase refusal, never a reusable acceptance receipt. */
export type SelectedInstrumentPreparedPhaseFailure={stage:"actual-prepared-first-reprise-phase-not-verified";ratio:number;preparedFrames:number;entryFrame:number;sampleRate:44100;
 source:Pick<SelectedInstrumentRoleWitness,"sourceId"|"sourceChecksumSha256"|"stemChecksumSha256"|"frames"|"bpm">;
 target:Pick<SelectedInstrumentTargetWitness,"sourceId"|"sourceChecksumSha256"|"drumChecksumSha256"|"frames"|"bpm">;
 preparedBpm:number;first:SelectedInstrumentPhaseSummary|null;reprise:SelectedInstrumentPhaseSummary|null};
export function fitNativeSelectedInstrumentClock(input:{plan:NativeRoleClockPlan;selected:readonly NativeRolePcm[];source:SelectedInstrumentRoleWitness;target:SelectedInstrumentTargetWitness;onPhaseRefusal?:(failure:SelectedInstrumentPreparedPhaseFailure)=>void}):NativeRoleClockPlan|null{
 const {plan,selected,source,target}=input,r=plan.roles.find(v=>v.role==="other"),d=plan.roles.find(v=>v.role==="drums");
 if(!r||!d||r.native||!d.native||!validSelectedInstrumentSourceWitness(source)||!validSelectedInstrumentTargetWitness(target)||plan.nativeSelectedInstrumentClock||
  plan.roles.length!==4||plan.roles.filter(x=>x.native).length!==3||plan.durationFrames!==target.frames||plan.masterBpm!==target.bpm||
  r.sourceId!==source.sourceId||r.sourceChecksumSha256!==source.sourceChecksumSha256||r.stemChecksumSha256!==source.stemChecksumSha256||r.preparedSourceFrames!==source.frames||
  d.sourceId!==target.sourceId||d.sourceChecksumSha256!==target.sourceChecksumSha256||d.stemChecksumSha256!==target.drumChecksumSha256||
  r.durationRatio!==source.bpm/target.bpm||r.renderMode||r.warpPoints||r.quietPhraseRotation||r.restartGapFrames||r.passes.length!==2||r.passes[0]!.sourceOffsetFrame!==0||
  r.passes[0]!.sourceDurationFrames!==r.preparedSourceFrames||r.passes[0]!.durationFrames!==r.preparedOutputFrames)return null;
 const get=(name:string)=>{const e=plan.roles.find(r=>r.role===name);const s=selected.find(a=>a.role===name);return e&&s&&s.sourceId===e.sourceId&&s.sourceChecksumSha256===e.sourceChecksumSha256&&s.stemChecksumSha256===e.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===e.preparedSourceFrames*2?s.pcm:null;};
 const src=get("other"),drum=get("drums"),bass=get("bass"),voice=get("vocals");if(!src||!drum||!bass||!voice)return null;
 const prepared=prepareWholeRoleSource(src,r.durationRatio,r.pitchSemitones);
 if(prepared.length!==r.preparedOutputFrames*2)return null;
 const gap=selectedInstrumentRepeatGap(r.preparedOutputFrames,target.bpm);if(gap===null||gap>0&&(!instrumentPocketQuietEdges(src)||!instrumentPocketQuietEdges(prepared)))return null;
 const second=r.entryFrame+r.preparedOutputFrames+gap,remaining=plan.durationFrames-second,n=Math.min(r.preparedSourceFrames,Math.ceil(remaining/r.durationRatio));
 if(remaining<44100*18||remaining>=r.preparedOutputFrames)return null;
 const tempoMap=donorClipTempoMap(ms(n),ms(remaining),r.durationRatio);if(!tempoMap)return null;
 const changed:NativeRolePlacement={...r,...(gap?{restartGapFrames:gap}:{}),passes:[r.passes[0]!,{timelineStartFrame:second,durationFrames:remaining,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap}]};
 const transfer=measureInstrumentTransfer(src,prepared,prepared,r.durationRatio);
 if(!transfer||!selectedInstrumentTransferPreserved(transfer,source.frames))return null;
 const a=weightedPulseEnvelopeSet(drum),b=weightedPulseEnvelopeSet(prepared),actual=measureCoherentPulse({...b.all,coarseBpm:target.bpm});
 const bands=measureCoherentPulseBands(b,target.bpm),stable=[bands.low,bands.middle,bands.upper].filter(v=>v?.stable).map(v=>v!.bpm);
 if(!actual?.stable||Math.abs(actual.bpm-target.bpm)>.12||stable.length<2||stable.some(x=>Math.abs(x-target.bpm)>.12))return null;
 const first=phaseProof(a,b,changed.passes[0]!,target.bpm,false),repeat=phaseProof(a,b,changed.passes[1]!,target.bpm,true);
 if(!first||!repeat||!selectedInstrumentPhaseAccepted(first,false,60000/target.bpm)||!selectedInstrumentPhaseAccepted(repeat,true,60000/target.bpm)){
  input.onPhaseRefusal?.({stage:"actual-prepared-first-reprise-phase-not-verified",ratio:r.durationRatio,preparedFrames:r.preparedOutputFrames,entryFrame:r.entryFrame,sampleRate:44100,
   source:{sourceId:source.sourceId,sourceChecksumSha256:source.sourceChecksumSha256,stemChecksumSha256:source.stemChecksumSha256,frames:source.frames,bpm:source.bpm},
   target:{sourceId:target.sourceId,sourceChecksumSha256:target.sourceChecksumSha256,drumChecksumSha256:target.drumChecksumSha256,frames:target.frames,bpm:target.bpm},
   preparedBpm:actual.bpm,first,reprise:repeat});
  return null;
 }
 const oldTrack=track(r,prepared,plan.durationFrames),newTrack=track(changed,prepared,plan.durationFrames);if(!oldTrack||!newTrack)return null;
 const bassNotes=detectBassPitchSegments(downsampleToAnalysisPcm(bass)),vocal=salience(voice),durationMs=ms(plan.durationFrames);
 const before=measureRenderedInstrumentSupport({source:salience(oldTrack),retainedBass:bassNotes,vocal,durationMs}),after=measureRenderedInstrumentSupport({source:salience(newTrack),retainedBass:bassNotes,vocal,durationMs});
 if(!before||!after||!selectedInstrumentHarmonyRetained(before,after))return null;
 const evidence:NativeSelectedInstrumentClockProof={version:"selected-instrument-role-clock-v1",source,target,ratio:r.durationRatio,pitchSemitones:r.pitchSemitones,entryFrame:r.entryFrame,gapFrames:gap,preparedFrames:r.preparedOutputFrames,transfer,preparedBpm:actual.bpm,preparedBands:stable,first,repeat,before,after};
 const result={...plan,roles:plan.roles.map(x=>x===r?changed:x),nativeSelectedInstrumentClock:evidence};
 return validateNativeSelectedInstrumentClockPlan(result)?result:null;
}
