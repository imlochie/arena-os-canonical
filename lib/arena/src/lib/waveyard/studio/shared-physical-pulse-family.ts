import {measureCoherentPulse,type PulseSpectralGroup} from "./native-coherent-pulse";
import {inspectAlternatingAccentFamily,type AlternatingAccentFamily} from "./phrase-continuity/alternating-accent-family";
import {buildSteadySourceClock,type View,type ClockResult} from "./phrase-continuity/steady-source-clock";
type Envelope={envelope:Float32Array;frameMs:number};
type EnvelopeSet=Record<PulseSpectralGroup,Envelope>;
type Measurement=NonNullable<ReturnType<typeof measureCoherentPulse>>;
const bands=["low","middle","upper"] as const;
const validBpm=(x:number)=>Number.isFinite(x)&&x>=40&&x<=240;
const SHA=/^[a-f0-9]{64}$/;
const groups=["all",...bands] as const;
function hasFullGeometry(set:EnvelopeSet,durationMs:number){
 return groups.every(group=>{
  const e=set[group];
  return e&&Number.isFinite(e.frameMs)&&e.frameMs>0&&e.frameMs<=30&&
    Math.abs(e.envelope.length*e.frameMs-durationMs)<=100;
 })&&new Set(groups.map(group=>set[group].envelope)).size===groups.length;
}

export type PhysicalPulseFamilyReport={
  seedBpm:number;
  seedRelation:"direct"|"three-to-two-common-cycle"|"three-to-two-common-subdivision";
  status:"unsupported-frequency"|"frequency-corroborated"|"phase-corroborated";
  reason:string;
  measuredBpm:number|null;
  mix:Record<PulseSpectralGroup,Measurement|null>;
  drums:Record<PulseSpectralGroup,Measurement|null>;
  sharedBands:string[];
  phase:Omit<ClockResult,"gridMs">&{gridCount:number}|null;
  alternatingAccentFamily?:AlternatingAccentFamily;
};
function agreement(a:Measurement|null,b:Measurement|null):boolean{
  return !!a&&!!b&&a.stable&&b.stable&&Math.abs(a.bpm-b.bpm)<=.16;
}
function measurements(e:EnvelopeSet,seedBpm:number){
  return Object.fromEntries((["all",...bands] as const).map(b=>[b,measureCoherentPulse({...e[b],coarseBpm:seedBpm})])) as Record<PulseSpectralGroup,Measurement|null>;
}
/**
 * Corroborate a physical repeating frequency in the exact original and
 * isolated drums. Explore only mutually suggested tempo-family levels
 * already present in the source measurements; do not search every BPM or
 * silently choose a half/double interpretation. Two held-out quarters and
 * the existing band-specific phase planner are required. This is **not a
 * meter/downbeat or lyric/phrase placement decision**.
 */
export function inspectSharedPhysicalPulseFamilies(input:{
 mix:EnvelopeSet;drums:EnvelopeSet;mixSeeds:readonly number[];drumSeeds:readonly number[];
 mixView:View;drumView:View;durationMs:number;
}):PhysicalPulseFamilyReport[]{
 const {mix,drums,mixSeeds,drumSeeds,mixView,drumView,durationMs}=input;
 if(!Number.isFinite(durationMs)||durationMs<45000||durationMs>900000||
  !SHA.test(mixView.sourceSha256)||!SHA.test(drumView.assetSha256)||
  mixView.sourceSha256!==drumView.sourceSha256||mixView.assetSha256!==mixView.sourceSha256||
  mixView.assetSha256===drumView.assetSha256||!mixView.evidenceId||!drumView.evidenceId||!Number.isFinite(mixView.durationMs)||!Number.isFinite(drumView.durationMs)||
  mixView.evidenceId===drumView.evidenceId||Math.abs(mixView.durationMs-durationMs)>.01||
  Math.abs(drumView.durationMs-durationMs)>.01||!hasFullGeometry(mix,durationMs)||!hasFullGeometry(drums,durationMs)||
  groups.some(group=>groups.some(other=>mix[group].envelope===drums[other].envelope)))return [];
 const pairs=mixSeeds.filter(validBpm).slice(0,8).flatMap(a=>drumSeeds.filter(validBpm).slice(0,8).map(b=>[a,b] as const));
 type Seed={bpm:number;relation:PhysicalPulseFamilyReport["seedRelation"]};
 const direct:Seed[]=pairs.filter(([a,b])=>Math.abs(a/b-1)<=.035).map(([a,b])=>({bpm:(a+b)/2,relation:"direct"}));
 // A three-against-two estimate is neither a beat nor a meter decision.
 // Only test the common physical cycle and common subdivision, separately,
 // when the independently suggested seeds themselves support that relation.
 const related:Seed[]=pairs.flatMap(([a,b])=>{
   const high=Math.max(a,b),low=Math.min(a,b);
   if(Math.abs(high/low-1.5)>.015)return [];
   return [{bpm:(high/3+low/2)/2,relation:"three-to-two-common-cycle" as const},
     {bpm:(high*2+low*3)/2,relation:"three-to-two-common-subdivision" as const}];
 });
 const unique:Seed[]=[];
 for(const seed of [...direct.sort((a,b)=>a.bpm-b.bpm),...related.sort((a,b)=>a.bpm-b.bpm)])
   if(validBpm(seed.bpm)&&!unique.some(a=>Math.abs(a.bpm/seed.bpm-1)<=.015))unique.push(seed);
 return unique.slice(0,6).map(({bpm:seedBpm,relation:seedRelation})=>{
   const m=measurements(mix,seedBpm),d=measurements(drums,seedBpm);
   const result:PhysicalPulseFamilyReport={seedBpm,seedRelation,status:"unsupported-frequency",reason:"Independent broadband recurrence not corroborated.",measuredBpm:null,
     mix:m,drums:d,sharedBands:[],phase:null};
   if(!agreement(m.all,d.all))return result;
   const bpm=(m.all!.bpm+d.all!.bpm)/2;
   const common=bands.filter(b=>agreement(m[b],d[b])&&Math.abs(m[b]!.bpm-bpm)<=.16&&Math.abs(d[b]!.bpm-bpm)<=.16);
   result.sharedBands=[...common];
   if(common.length<2||[m,d].some(view=>bands.some(b=>view[b]?.stable&&Math.abs(view[b]!.bpm-bpm)>.16)))
     return {...result,reason:"Fewer than two shared spectral bands or a conflicting stable band."};
   result.status="frequency-corroborated";result.measuredBpm=bpm;
   result.reason="Physical recurrence corroborated; phase not yet verified.";
   // Reuse the existing held-out actual-event phase verifier. The frequency
   // result only grants a bounded period, not any metrical/ordinal authority.
   const phase=buildSteadySourceClock({sourceSha256:mixView.sourceSha256,durationMs,periodMs:60000/bpm,
     evidenceId:"physical-frequency:"+bpm.toFixed(6),verifiedBySourceMeasurement:true},mixView,drumView);
   const {gridMs,...summary}=phase;
   result.phase={...summary,gridCount:gridMs.length};
   if(phase.status==="stable-beat-phase"){
    result.status="phase-corroborated";result.reason="Independent recurrence and held-out phase supported; meter and bar origin still unverified.";
    result.alternatingAccentFamily=inspectAlternatingAccentFamily(phase,mixView,drumView);
   }
   return result;
 });
}
