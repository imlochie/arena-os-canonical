import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass,NativeRolePlacement} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRolePcm} from "./native-lead-role-render";
import {measureCoherentPulse,weightedPulseEnvelope,weightedPulseEnvelopeSet} from "./native-coherent-pulse";
import {warpRatioForTempoCandidates} from "./mashup";

type Pulse=NonNullable<ReturnType<typeof measureCoherentPulse>>;
import {validSelectedVocalFrequencyWitness,validateSelectedVocalFrequencyPlan,type SelectedVocalFrequencyWitness,type CompactPulse} from "./native-selected-vocal-rate-geometry";
export {validateSelectedVocalFrequencyPlan,type SelectedVocalFrequencyWitness} from "./native-selected-vocal-rate-geometry";
const hash=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const compact=(x:Pulse):CompactPulse=>({bpm:x.bpm,train:x.train,maxPhaseDegrees:x.maxPhaseDegrees,quarterStrengths:x.quarters.map(q=>q.strength)});
const bands=["all","middle","upper"] as const;
function validRole(s:NativeRolePcm,c:NativeRoleClock,role:"bass"|"drums"|"vocals"){
 return s.role===role&&s.sourceId===c.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&s.stemChecksumSha256===c.stemChecksums[role]&&s.sampleRate===44100&&s.pcm.length===c.frames*2&&/^[a-f0-9]{64}$/.test(s.sourceChecksumSha256)&&/^[a-f0-9]{64}$/.test(s.stemChecksumSha256);
}
/** Frequency evidence, not a beat placement. The energy interval is fixed
 * independently of the desired rate. No source samples may be trimmed. */
export function selectedVocalActivity(pcm:Float32Array){
 const stride=88200;
 if(pcm.length<stride*45||pcm.length%2)return null;
 const bins:number[]=[];let total=0;
 for(let at=0;at<pcm.length;at+=stride){
  let sq=0;const end=Math.min(at+stride,pcm.length);
  for(let i=at;i<end;i++){const v=pcm[i]!;if(!Number.isFinite(v))return null;sq+=v*v}
  bins.push(Math.sqrt(sq/(end-at)));total+=sq;
 }
 if(total<1e-6)return null;
 const p90=[...bins].sort((a,b)=>a-b)[Math.floor(.9*bins.length)]!,threshold=Math.max(.01,p90*10**(-18/20));
 const ids=bins.flatMap((rms,i)=>rms>=threshold?[i]:[]);
 if(ids.length<40)return null;
 const start=ids[0]!,end=Math.min(ids.at(-1)!+1,pcm.length/stride);
 if(end-start<45)return null;
 let kept=0;for(let i=start*stride;i<Math.round(end*stride);i++)kept+=pcm[i]!**2;
 const share=kept/total;
 if(share<.99)return null;
 return {vocalStartMs:start*1000,vocalEndMs:end*1000,retainedEnergyShare:share,activeSeconds:ids.length,thresholdDb:20*Math.log10(threshold)};
}
/** Narrow suggestion made only when the ordinary selected-source duration
 * is outside Native's supported domain. A three-to-two relationship is
 * not enough: fixed, disjoint spectral bands of the actual selected
 * vocalist must identify a common frequency, retained lead rhythm must
 * independently corroborate its own physical rate, and the suggestion may
 * only describe a candidate for audition. It must never authorize phase,
 * transposition, loop trimming or an automatic role plan. */
export function measureSelectedVocalFrequency(input:{lead:NativeRoleClock;donor:NativeRoleClock;voice:NativeRolePcm;leadDrums:NativeRolePcm;leadBass:NativeRolePcm}):SelectedVocalFrequencyWitness|null{
 const {lead,donor,voice,leadDrums,leadBass}=input;
 if(lead.sourceId===donor.sourceId||lead.confidence<.7||donor.confidence<.7||!validRole(voice,donor,"vocals")||!validRole(leadDrums,lead,"drums")||!validRole(leadBass,lead,"bass")||
  leadDrums.stemChecksumSha256===leadBass.stemChecksumSha256||leadDrums.pcm===leadBass.pcm||!hash(lead.stemChecksums.other??""))return null;
 const ordinary=warpRatioForTempoCandidates(donor.bpmCandidates,lead.bpmCandidates,donor.bpm,lead.bpm).ratio;
 if(!Number.isFinite(ordinary)||ordinary>=.75&&ordinary<=1.33)return null;
 const aliases=[1.5,2/3].filter(f=>Math.abs(Math.log(donor.bpm*f/lead.bpm))<=Math.log(1.04));
 if(aliases.length!==1)return null;
 const activity=selectedVocalActivity(voice.pcm);if(!activity)return null;
 const d=measureCoherentPulse({...weightedPulseEnvelope(leadDrums.pcm),coarseBpm:lead.bpm});
 const b=measureCoherentPulse({...weightedPulseEnvelope(leadBass.pcm),coarseBpm:lead.bpm});
 if(!d?.stable||!b?.stable||Math.abs(d.bpm-b.bpm)>.12)return null;
 const env=weightedPulseEnvelopeSet(voice.pcm);
 const evidence={} as SelectedVocalFrequencyWitness["voiceBands"];
 const bpms:number[]=[];
 for(const group of bands){
  const e=env[group],from=Math.ceil(activity.vocalStartMs/e.frameMs),to=Math.floor(activity.vocalEndMs/e.frameMs),envelope=e.envelope.subarray(from,to);
  const probe=(k:number)=>measureCoherentPulse({envelope,frameMs:e.frameMs,coarseBpm:k});
  const alternate=probe(donor.bpm*aliases[0]!),nominal=probe(donor.bpm),double=probe(donor.bpm*2);
  if(!alternate||!nominal||!double||!alternate.runner||alternate.train<.15||alternate.train<2*Math.max(nominal.train,double.train)||
    // Coherent frequency across all strong quarters; weaker last phrase
    // is not deemed a beat phase. Retain the uncertainty explicitly.
    alternate.quarters.length!==4||alternate.quarters.some(q=>q.strength<.04)||
    alternate.quarters.filter(q=>q.strength>=.1).length<3||alternate.maxPhaseDegrees>45)return null;
  bpms.push(alternate.bpm);evidence[group]={alternate:compact(alternate),nominal:compact(nominal),double:compact(double),runnerStrength:alternate.runner.strength};
 }
 bpms.sort((a,b)=>a-b);
 if(bpms[2]!-bpms[0]!>.15)return null;
 const selected=bpms[1]!,durationRatio=selected/d.bpm;
 if(durationRatio<.96||durationRatio>1.04||Math.abs(Math.log(durationRatio/ordinary))<.12)return null;
 return {phase:"unverified",durationRatio,originalRatio:ordinary,leadBpm:d.bpm,selectedVocalBpm:selected,sourceEvidence:activity,leadPulse:{drums:compact(d),bass:compact(b)},voiceBands:evidence,sources:{
  leadSourceId:lead.sourceId,leadSourceChecksumSha256:lead.sourceChecksumSha256,leadDrumChecksumSha256:leadDrums.stemChecksumSha256,leadBassChecksumSha256:leadBass.stemChecksumSha256,leadOtherChecksumSha256:lead.stemChecksums.other!,donorSourceId:donor.sourceId,donorSourceChecksumSha256:donor.sourceChecksumSha256,donorVocalChecksumSha256:voice.stemChecksumSha256}};
}

/** An explicitly requested audition may use the measured frequency and leave
 * phrase phase unverified. This is not an automatic fallback. Full native
 * accompaniment, original vocal pitch, and complete first donor performance
 * are immutable. Repeated voice uses the same whole prepared buffer. */
export function createSelectedVocalFrequencyPlan(lead:NativeRoleClock,donor:NativeRoleClock,e:SelectedVocalFrequencyWitness):NativeRoleClockPlan|null{
 if(!validSelectedVocalFrequencyWitness(e)||lead.confidence<.7||donor.confidence<.7||warpRatioForTempoCandidates(donor.bpmCandidates,lead.bpmCandidates,donor.bpm,lead.bpm).ratio!==e.originalRatio||lead.sourceId!==e.sources.leadSourceId||donor.sourceId!==e.sources.donorSourceId||lead.sourceChecksumSha256!==e.sources.leadSourceChecksumSha256||donor.sourceChecksumSha256!==e.sources.donorSourceChecksumSha256||
  lead.stemChecksums.drums!==e.sources.leadDrumChecksumSha256||lead.stemChecksums.bass!==e.sources.leadBassChecksumSha256||donor.stemChecksums.vocals!==e.sources.donorVocalChecksumSha256||
  lead.stemChecksums.other!==e.sources.leadOtherChecksumSha256||lead.sampleRate!==44100||donor.sampleRate!==44100||!Number.isSafeInteger(lead.frames)||!Number.isSafeInteger(donor.frames)||lead.frames<=0||donor.frames<=0||lead.frames>44100*900||
  e.sourceEvidence.vocalEndMs>donor.frames/44.1+1e-5)return null;
 const n=Math.round(donor.frames*e.durationRatio);
 if(n>lead.frames||n<=0||Math.ceil(lead.frames/n)>128)return null;
 const passes:NativeRolePass[]=[];
 for(let at=0;at<lead.frames;at+=n){
  const length=Math.min(n,lead.frames-at),sourceFrames=length===n?donor.frames:Math.min(donor.frames,Math.ceil(length/e.durationRatio));
  const map=donorClipTempoMap(sourceFrames/44.1,length/44.1,e.durationRatio);if(!map)return null;
  passes.push({timelineStartFrame:at,durationFrames:length,sourceOffsetFrame:0,sourceDurationFrames:sourceFrames,tempoMap:map});
 }
 const roles:NativeRolePlacement[]=(["vocals","drums","bass","other"] as const).map(role=>{
  const native=role!=="vocals",c=native?lead:donor;
  return {role,sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:c.stemChecksums[role]!,native,entryFrame:0,pitchSemitones:0,durationRatio:native?1:e.durationRatio,
   preparedSourceFrames:c.frames,preparedOutputFrames:native?c.frames:n,passes:native?[{timelineStartFrame:0,durationFrames:lead.frames,sourceOffsetFrame:0,sourceDurationFrames:lead.frames,tempoMap:null}]:passes};
 });
 const plan:NativeRoleClockPlan={leadSourceId:lead.sourceId,durationFrames:lead.frames,masterBpm:e.leadBpm,nativeSelectedVocalFrequency:e,roles};
 return validateSelectedVocalFrequencyPlan(plan)?plan:null;
}
