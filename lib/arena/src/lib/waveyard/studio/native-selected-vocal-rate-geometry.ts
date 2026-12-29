import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
export type Band="all"|"middle"|"upper";
export type CompactPulse={bpm:number;train:number;maxPhaseDegrees:number;quarterStrengths:number[]};
export type SelectedVocalFrequencyWitness={
  phase:"unverified";
  durationRatio:number;
  originalRatio:number;
  leadBpm:number;
  selectedVocalBpm:number;
  sourceEvidence:{vocalStartMs:number;vocalEndMs:number;retainedEnergyShare:number;activeSeconds:number;thresholdDb:number};
  leadPulse:{drums:CompactPulse;bass:CompactPulse};
  voiceBands:Record<Band,{alternate:CompactPulse;nominal:CompactPulse;double:CompactPulse;runnerStrength:number}>;
  sources:{leadSourceId:string;leadSourceChecksumSha256:string;leadDrumChecksumSha256:string;leadBassChecksumSha256:string;leadOtherChecksumSha256:string;donorSourceId:string;donorSourceChecksumSha256:string;donorVocalChecksumSha256:string};
};
const bands=["all","middle","upper"] as const;
const hz=(x:number)=>Number.isFinite(x)&&x>=40&&x<=240;
const hash=(s:string)=>/^[a-f0-9]{64}$/.test(s);
const strongLead=(p:CompactPulse|undefined)=>!!p&&hz(p.bpm)&&Number.isFinite(p.train)&&p.train>=.12&&p.train<=1&&Number.isFinite(p.maxPhaseDegrees)&&p.maxPhaseDegrees>=0&&p.maxPhaseDegrees<=35&&Array.isArray(p.quarterStrengths)&&p.quarterStrengths.length===4&&p.quarterStrengths.every(x=>Number.isFinite(x)&&x>=.1);
const plausibleBand=(p:SelectedVocalFrequencyWitness["voiceBands"][Band]|undefined)=>!!p&&!!p.alternate&&!!p.nominal&&!!p.double&&hz(p.alternate.bpm)&&Number.isFinite(p.alternate.train)&&p.alternate.train>=.15&&p.alternate.train<=1&&Number.isFinite(p.runnerStrength)&&p.runnerStrength>=0&&p.runnerStrength<=p.alternate.train&&Number.isFinite(p.nominal.train)&&p.nominal.train>=0&&p.nominal.train<=1&&Number.isFinite(p.double.train)&&p.double.train>=0&&p.double.train<=1&&p.alternate.train>=2*Math.max(p.nominal.train,p.double.train)&&Number.isFinite(p.alternate.maxPhaseDegrees)&&p.alternate.maxPhaseDegrees>=0&&p.alternate.maxPhaseDegrees<=45&&Array.isArray(p.alternate.quarterStrengths)&&p.alternate.quarterStrengths.length===4&&p.alternate.quarterStrengths.every(x=>Number.isFinite(x)&&x>=.04)&&p.alternate.quarterStrengths.filter(x=>x>=.1).length>=3;
export function validSelectedVocalFrequencyWitness(e:SelectedVocalFrequencyWitness){
 if(!e||e.phase!=="unverified"||!hz(e.leadBpm)||!hz(e.selectedVocalBpm)||!Number.isFinite(e.originalRatio)||e.originalRatio<=0||e.originalRatio>=.75&&e.originalRatio<=1.33||
  e.durationRatio!==e.selectedVocalBpm/e.leadBpm||e.durationRatio<.96||e.durationRatio>1.04||Math.abs(Math.log(e.durationRatio/e.originalRatio))<.12||
  !strongLead(e.leadPulse?.drums)||!strongLead(e.leadPulse?.bass)||e.leadPulse.drums.bpm!==e.leadBpm||Math.abs(e.leadPulse.drums.bpm-e.leadPulse.bass.bpm)>.12||
  !e.voiceBands||!bands.every(k=>e.voiceBands[k]&&plausibleBand(e.voiceBands[k])))return false;
 const bpms=bands.map(k=>e.voiceBands[k].alternate.bpm).sort((a,b)=>a-b);
 if(bpms[2]!-bpms[0]!>.15||bpms[1]!==e.selectedVocalBpm)return false;
 const a=e.sourceEvidence,s=e.sources;
 return !!a&&!!s&&Number.isFinite(a.vocalStartMs)&&a.vocalStartMs>=0&&Number.isFinite(a.vocalEndMs)&&a.vocalEndMs-a.vocalStartMs>=45000&&
  a.retainedEnergyShare>=.99&&a.retainedEnergyShare<=1&&Number.isInteger(a.activeSeconds)&&a.activeSeconds>=40&&a.activeSeconds<=Math.ceil((a.vocalEndMs-a.vocalStartMs)/1000)&&Number.isFinite(a.thresholdDb)&&a.thresholdDb>=-40&&a.thresholdDb<=0&&
  Boolean(s.leadSourceId&&s.donorSourceId&&s.leadSourceId!==s.donorSourceId)&&[s.leadSourceChecksumSha256,s.leadDrumChecksumSha256,s.leadBassChecksumSha256,s.leadOtherChecksumSha256,s.donorSourceChecksumSha256,s.donorVocalChecksumSha256].every(hash)&&s.leadDrumChecksumSha256!==s.leadBassChecksumSha256;
}
/** Reject an otherwise fingerprint-valid plan that changes any of these
 * explicit audition guarantees. Geometry only; exact waveform identity
 * is checked by the role renderer. */
export function validateSelectedVocalFrequencyPlan(plan:NativeRoleClockPlan):boolean{
 const e=plan.nativeSelectedVocalFrequency;
 if(!e||!validSelectedVocalFrequencyWitness(e)||!Object.keys(plan).every(k=>["leadSourceId","durationFrames","masterBpm","nativeSelectedVocalFrequency","roles"].includes(k))||
  plan.leadSourceId!==e.sources.leadSourceId||plan.masterBpm!==e.leadBpm||!Number.isSafeInteger(plan.durationFrames)||plan.durationFrames<=0||plan.durationFrames>44100*900||
  plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4)return false;
 const v=plan.roles.find(r=>r.role==="vocals");
 const allowedRoleKeys=["role","sourceId","sourceChecksumSha256","stemChecksumSha256","native","entryFrame","pitchSemitones","durationRatio","preparedSourceFrames","preparedOutputFrames","passes"];
 if(!v||v.native||v.sourceId!==e.sources.donorSourceId||v.sourceChecksumSha256!==e.sources.donorSourceChecksumSha256||v.stemChecksumSha256!==e.sources.donorVocalChecksumSha256||
  v.durationRatio!==e.durationRatio||v.entryFrame!==0||v.pitchSemitones!==0||!Number.isSafeInteger(v.preparedSourceFrames)||v.preparedSourceFrames<=0||v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio)||
  e.sourceEvidence.vocalEndMs>v.preparedSourceFrames/44.1+1e-5||!v.passes.length||v.passes.length>128||v.passes[0]?.durationFrames!==v.preparedOutputFrames)return false;
 for(const role of ["drums","bass","other"] as const){
  const r=plan.roles.find(r=>r.role===role);
  if(!r||!r.native||r.sourceId!==e.sources.leadSourceId||r.sourceChecksumSha256!==e.sources.leadSourceChecksumSha256||
   r.stemChecksumSha256!==(role==="drums"?e.sources.leadDrumChecksumSha256:role==="bass"?e.sources.leadBassChecksumSha256:e.sources.leadOtherChecksumSha256)||!hash(r.stemChecksumSha256)||
   r.pitchSemitones!==0||r.entryFrame!==0||r.durationRatio!==1||r.preparedSourceFrames!==plan.durationFrames||r.preparedOutputFrames!==plan.durationFrames||
   JSON.stringify(r.passes)!==JSON.stringify([{timelineStartFrame:0,durationFrames:plan.durationFrames,sourceOffsetFrame:0,sourceDurationFrames:plan.durationFrames,tempoMap:null}]))return false;
 }
 if(!plan.roles.every(r=>Object.keys(r).every(k=>allowedRoleKeys.includes(k))))return false;
 let at=0;for(const p of v.passes){
  const length=Math.min(v.preparedOutputFrames,plan.durationFrames-at),source=length===v.preparedOutputFrames?v.preparedSourceFrames:Math.min(v.preparedSourceFrames,Math.ceil(length/e.durationRatio));
  if(length<=0||p.timelineStartFrame!==at||p.durationFrames!==length||p.sourceDurationFrames!==source||p.sourceOffsetFrame!==0||
   JSON.stringify(p.tempoMap)!==JSON.stringify(donorClipTempoMap(source/44.1,length/44.1,e.durationRatio)))return false;
  at+=length;
 }
 return at===plan.durationFrames;
}
