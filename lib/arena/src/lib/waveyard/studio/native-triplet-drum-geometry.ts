import {TRIPLET_DRUM_LEVEL_MODE,tripletDrumLevelProofAccepted,type TripletDrumLevelProof} from "./native-triplet-drum-prepare";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

type Pulse={bpm:number;train:number;quarters:{strength:number;phaseDegrees:number}[];maxPhaseDegrees:number;stable:boolean;runner:{strength:number}|null};
type Source={sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;frames:number;nominalBpm:number;raw:Pulse;drum:Pulse};
type Level={rmsDb:number;peakDb:number};
export type TripletRepeatEdges={headToCue:Level;cue:Level;tail:Level};
type Window={a:number;b:number;repeat:boolean;oldErrorMs:number;newErrorMs:number;oldStrength:number;newStrength:number};
export type TripletBandRow={channel:number;band:string;quarter:number;source:number;beforeMatched:number;afterMatched:number;beforeTimingP90Ms:number|null;afterTimingP90Ms:number|null;beforeTextureP10:number|null;afterTextureP10:number|null;beforeLevelP90Db:number|null;afterLevelP90Db:number|null};
export type TripletRapidRow={channel:number;startMs:number;endMs:number;source:number;beforeMatched:number;afterMatched:number;beforeGapP90Ms:number|null;afterGapP90Ms:number|null};
export type NativeTripletDrumClockProof={
 version:"measured-triplet-drum-swap-v1";lead:Source;donor:Source;prepared:Pulse;baselineRatio:number;durationRatio:number;
 entryFrame:number;preparedFrames:number;repeatOffsetFrame:number;durationFrames:number;
 training:{delta:number;nativeStrength:number;donorStrength:number}[];
 edges:{bass:TripletRepeatEdges;other:TripletRepeatEdges};windows:Window[];bands:TripletBandRow[];rapid:TripletRapidRow[];levelProof?:TripletDrumLevelProof;
};
const sha=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const close=(a:number,b:number,t=1e-7)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=t;
const mod=(x:number,m:number)=>(x%m+m)%m;
const pul=(p:Pulse)=>!!p&&p.stable===true&&Number.isFinite(p.bpm)&&p.bpm>=120&&p.bpm<=480&&Number.isFinite(p.train)&&p.train>=.12&&p.train<=1&&Number.isFinite(p.maxPhaseDegrees)&&p.maxPhaseDegrees<=35&&p.maxPhaseDegrees>=0&&
 p.quarters?.length===4&&p.quarters.every(q=>Number.isFinite(q.strength)&&q.strength>=.1&&q.strength<=1&&Number.isFinite(q.phaseDegrees)&&Math.abs(q.phaseDegrees)<=180)&&!!p.runner&&Number.isFinite(p.runner.strength)&&p.runner.strength>=0&&p.runner.strength<=1&&p.train>=1.35*p.runner.strength;
const source=(p:Source)=>!!p&&typeof p.sourceId==="string"&&sha(p.sourceChecksumSha256)&&sha(p.stemChecksumSha256)&&Number.isSafeInteger(p.frames)&&p.frames>=44100*90&&
 pul(p.raw)&&pul(p.drum)&&close(p.raw.bpm,p.drum.bpm,.16)&&close(p.drum.bpm,3*p.nominalBpm,.02*3*p.nominalBpm);
const quiet=(v:Level)=>!!v&&Number.isFinite(v.rmsDb)&&Number.isFinite(v.peakDb)&&v.rmsDb<=-48&&v.peakDb<=-35;
export function measureTripletRepeatEdges(pcm:Float32Array,offset:number):TripletRepeatEdges|null{
 const frames=pcm.length/2;if(!Number.isSafeInteger(frames)||!Number.isSafeInteger(offset)||offset<=0||offset>11025||offset+882>=frames)return null;
 const level=(a:number,b:number):Level=>{let sum=0,peak=0;for(let i=a*2;i<b*2;i++){const v=pcm[i]!;if(!Number.isFinite(v))return {rmsDb:Infinity,peakDb:Infinity};sum+=v*v;peak=Math.max(peak,Math.abs(v));}return {rmsDb:10*Math.log10(Math.max(1e-20,sum/(2*(b-a)))),peakDb:20*Math.log10(Math.max(1e-10,peak))};};
 const result={headToCue:level(0,offset),cue:level(Math.max(0,offset-882),offset+882),tail:level(frames-4410,frames)};
 return Object.values(result).every(quiet)?result:null;
}
export function tripletWindowTimes(nativeFrames:number,durationFrames:number){
 const t=nativeFrames/44.1,end=durationFrames/44.1;
 return [[4000,t/4],[t/4,t/2],[t/2,3*t/4],[3*t/4,t-1000],[t+3000,t+20000],[t+20000,t+40000],[t+40000,end-1000]];
}
/** Different verified rates have different mapped event windows. Require
 * absolute per-band retained attacks and bounded degradation versus the
 * separately measured old rate, not identical packet/attack indices. */
export function tripletBandRetentionAccepted(bands:readonly TripletBandRow[],rapid:readonly TripletRapidRow[]){
 if(!Array.isArray(bands)||bands.length!==32||!Array.isArray(rapid)||rapid.length>500)return false;
 const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
 const counts=(r:{source:number;beforeMatched:number;afterMatched:number})=>[r.source,r.beforeMatched,r.afterMatched].every(x=>Number.isSafeInteger(x)&&x>=0)&&r.beforeMatched<=r.source&&r.afterMatched<=r.source;
 const ids=new Set<string>();let witnessed=0;
 for(const r of bands){
  const id=[r.channel,r.band,r.quarter].join(":");
  if(ids.has(id)||![0,1].includes(r.channel)||!["low","low-mid","mid","high"].includes(r.band)||![0,1,2,3].includes(r.quarter)||!counts(r))return false;
  ids.add(id);if(!r.source)continue;
  if(r.source<6){if(r.afterMatched<r.beforeMatched)return false;continue;}
  witnessed+=r.afterMatched;
  if(r.afterMatched<.85*r.source||r.afterMatched<r.beforeMatched-.05*r.source||
    !finite(r.afterTimingP90Ms)||r.afterTimingP90Ms<0||r.afterTimingP90Ms>30||
    !finite(r.beforeTimingP90Ms)||r.afterTimingP90Ms>r.beforeTimingP90Ms+10||
    !finite(r.afterTextureP10)||r.afterTextureP10<.9||r.afterTextureP10>1||!finite(r.beforeTextureP10)||r.afterTextureP10<r.beforeTextureP10-.04||
    !finite(r.afterLevelP90Db)||r.afterLevelP90Db<0||r.afterLevelP90Db>4||!finite(r.beforeLevelP90Db)||r.afterLevelP90Db>r.beforeLevelP90Db+1.5)return false;
 }
 for(const r of rapid)if(![0,1].includes(r.channel)||!finite(r.startMs)||!finite(r.endMs)||r.startMs<0||r.endMs<=r.startMs||!counts(r)||r.afterMatched<r.beforeMatched||r.afterMatched<.85*r.source||
  r.beforeGapP90Ms!==null&&(!finite(r.beforeGapP90Ms)||!finite(r.afterGapP90Ms)||r.afterGapP90Ms>r.beforeGapP90Ms+10))return false;
 return witnessed>=24;
}
export function validateNativeTripletDrumClock(plan:NativeRoleClockPlan):boolean{
 const e=plan.nativeTripletDrumClock;if(!e||e.version!=="measured-triplet-drum-swap-v1"||!source(e.lead)||!source(e.donor)||!pul(e.prepared)||!close(e.prepared.bpm,e.lead.drum.bpm,.16)||
  plan.nativeDeepBacking||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeBackingRepeatCue||plan.nativeMeterAlias||plan.nativeMelodicRestart||plan.nativeDrumEntry||plan.nativeVariableDrumProof||plan.nativeDrumAttackProof||
  !tripletBandRetentionAccepted(e.bands,e.rapid)||plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||e.lead.sourceId!==plan.leadSourceId||e.donor.sourceId===e.lead.sourceId||e.donor.frames<=e.lead.frames||e.lead.frames>44100*300||e.donor.frames>44100*300)return false;
 const bpm=e.lead.drum.bpm/3,period=60000/e.lead.drum.bpm,ratio=e.donor.drum.bpm/e.lead.drum.bpm;
 if(!close(plan.masterBpm,bpm)||!close(e.durationRatio,ratio)||ratio<.92||ratio>1.12||e.baselineRatio<.92||e.baselineRatio>1.12||Math.abs(ratio-e.baselineRatio)>.02||Math.abs(ratio-e.baselineRatio)<.0003||
  !Number.isSafeInteger(e.entryFrame)||e.entryFrame<0||e.entryFrame>Math.round(period*44.1)||e.preparedFrames!==Math.round(e.donor.frames*ratio)||
  e.durationFrames!==e.entryFrame+e.preparedFrames||e.durationFrames!==plan.durationFrames||e.repeatOffsetFrame!==Math.round(mod(e.lead.frames/44.1,4*60000/bpm)*44.1)||e.repeatOffsetFrame<=0||e.repeatOffsetFrame>11025||
  e.durationFrames-e.lead.frames<=0||e.durationFrames-e.lead.frames+e.repeatOffsetFrame>e.lead.frames)return false;
 if(!Array.isArray(e.training)||e.training.length!==2||e.training.some(q=>!Number.isFinite(q.delta)||Math.abs(q.delta)>180||!Number.isFinite(q.nativeStrength)||!Number.isFinite(q.donorStrength)||q.nativeStrength<.1||q.nativeStrength>1||q.donorStrength<.1||q.donorStrength>1))return false;
 const x=e.training.reduce((s,r)=>s+Math.cos(r.delta*Math.PI/180),0),y=e.training.reduce((s,r)=>s+Math.sin(r.delta*Math.PI/180),0);
 if(Math.hypot(x,y)<1.75||e.entryFrame!==Math.round(mod(Math.atan2(y,x)*180/Math.PI,360)*period/360*44.1))return false;
 if(!e.edges||!Object.values(e.edges).every(x=>!!x&&Object.values(x).length===3&&Object.values(x).every(quiet))||!e.edges.bass||!e.edges.other)return false;
 const times=tripletWindowTimes(e.lead.frames,e.durationFrames);
 if(!Array.isArray(e.windows)||e.windows.length!==times.length||e.windows.some((w,i)=>!close(w.a,times[i]![0]!)||!close(w.b,times[i]![1]!)||w.b-w.a<5000||w.repeat!==(i>=4)||
  !Number.isFinite(w.oldErrorMs)||w.oldErrorMs<0||w.oldErrorMs>period/2+1||!Number.isFinite(w.newErrorMs)||w.newErrorMs<0||w.newErrorMs>25||!Number.isFinite(w.oldStrength)||w.oldStrength<0||w.oldStrength>1||!Number.isFinite(w.newStrength)||w.newStrength<.1||w.newStrength>1))return false;
 const held=e.windows.slice(2).filter(w=>w.oldStrength>=.1);if(held.length<3||held.some(w=>w.newErrorMs>w.oldErrorMs+5)||held.filter(w=>w.oldErrorMs-w.newErrorMs>=10).length<3||
  held.reduce((s,w)=>s+w.oldErrorMs-w.newErrorMs,0)/held.length<15)return false;
 const drum=plan.roles.find(r=>r.role==="drums");
 if(!drum||drum.native||drum.sourceId!==e.donor.sourceId||drum.sourceChecksumSha256!==e.donor.sourceChecksumSha256||drum.stemChecksumSha256!==e.donor.stemChecksumSha256||drum.preparedSourceFrames!==e.donor.frames||
  !close(drum.durationRatio,ratio)||drum.pitchSemitones!==0||drum.entryFrame!==e.entryFrame||drum.preparedOutputFrames!==e.preparedFrames||drum.passes.length!==1||(drum.renderMode===TRIPLET_DRUM_LEVEL_MODE?!tripletDrumLevelProofAccepted(e.levelProof):drum.renderMode!==undefined||e.levelProof!==undefined))return false;
 const dp=drum.passes[0]!;if(dp.timelineStartFrame!==e.entryFrame||dp.durationFrames!==e.preparedFrames||dp.sourceOffsetFrame!==0||dp.sourceDurationFrames!==e.donor.frames||!dp.tempoMap)return false;
 return plan.roles.filter(r=>r.role!=="drums").every(r=>{
  if(!r.native||r.sourceId!==e.lead.sourceId||r.sourceChecksumSha256!==e.lead.sourceChecksumSha256||!sha(r.stemChecksumSha256)||r.entryFrame!==0||r.durationRatio!==1||r.pitchSemitones!==0||
    r.preparedSourceFrames!==e.lead.frames||r.preparedOutputFrames!==e.lead.frames||r.nativeBackingRestartGapFrames!==undefined||r.renderMode!==undefined)return false;
  const a=r.passes[0];if(!a||a.timelineStartFrame!==0||a.durationFrames!==e.lead.frames||a.sourceOffsetFrame!==0||a.sourceDurationFrames!==e.lead.frames||a.tempoMap!==null)return false;
  if(r.role==="vocals")return r.passes.length===1&&r.nativeRepeatStartFrame===undefined;
  const b=r.passes[1];return r.passes.length===2&&r.nativeRepeatStartFrame===e.repeatOffsetFrame&&!!b&&b.timelineStartFrame===e.lead.frames&&b.durationFrames===e.durationFrames-e.lead.frames&&b.sourceOffsetFrame===e.repeatOffsetFrame&&b.sourceDurationFrames===b.durationFrames&&b.tempoMap===null;
 });
}
export function verifyNativeTripletRepeatEdges(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]){
 const e=plan.nativeTripletDrumClock;if(!e)return true;if(!validateNativeTripletDrumClock(plan))return false;
 return (["bass","other"] as const).every(role=>{
  const r=plan.roles.find(r=>r.role===role),s=stems.find(s=>s.role===role&&s.sourceId===r?.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.pcm.length===e.lead.frames*2);
  return !!s&&JSON.stringify(measureTripletRepeatEdges(s.pcm,e.repeatOffsetFrame))===JSON.stringify(e.edges[role]);
 });
}
