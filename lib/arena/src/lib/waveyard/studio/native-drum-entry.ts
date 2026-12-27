import {planNativeRoleClock,type NativeRoleClock,type NativeRoleClockPlan} from "./native-lead-role-clock";
import {measureNativePhaseTransfer} from "./native-role-phase-transfer";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectDrumTransients,detectSpectralAttacks} from "../worker-local/analysis-engine";

type Attack={timestampMs:number;strength:number;confidence:number};
type Quarter={n:number;grid:number;off:number;bass:number};
type Evidence={entryAdjustmentFrames:number;before:Quarter[];after:Quarter[];native:Quarter[]};
export type NativeDrumEntryEvidence=Evidence;
type Inputs={plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];nativeDrums:readonly Attack[];donorDrums:readonly Attack[];nativeBass:readonly Attack[]};
const good=(e:Attack)=>Number.isFinite(e.timestampMs)&&e.timestampMs>=0&&Number.isFinite(e.strength)&&e.strength>=.15&&e.strength<=1&&Number.isFinite(e.confidence)&&e.confidence>=.5&&e.confidence<=1;
const nearest=(ts:readonly number[],t:number)=>{let lo=0,hi=ts.length;while(lo<hi){const mid=(lo+hi)>>>1;if(ts[mid]!<t)lo=mid+1;else hi=mid;}return Math.min(Math.abs((ts[lo]??Infinity)-t),Math.abs((ts[lo-1]??-Infinity)-t));};
const fullSupport=(q:Quarter,base:Quarter)=>q.n>=12&&q.grid>=.60&&q.grid-q.off>=.25&&q.grid>=base.grid-.10&&q.bass>=base.bass-.12;
const improvement=(q:Quarter,b:Quarter)=>q.grid>=b.grid+.04&&q.grid-q.off>=b.grid-b.off+.04&&q.bass>=b.bass-.03;
function context(input:Inputs){
 const {plan,clocks}=input,donors=plan.roles.filter(r=>!r.native),drum=donors[0];
 if(plan.crossPulse||plan.nativeDeepBacking||plan.nativeDrumEntry||plan.roles.length!==4||donors.length!==1||drum?.role!=="drums"||drum.pitchSemitones!==0)return null;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===drum.sourceId);
 // Restrict to a complete, unchanged native timeline. Extended or cross-pulse
 // arrangements need independent evidence before any automatic drum correction.
 if(!lead||!donor||plan.durationFrames!==lead.frames||drum.passes[0]?.sourceDurationFrames!==donor.frames||drum.passes[0]?.sourceOffsetFrame!==0||drum.preparedSourceFrames!==donor.frames||drum.stemChecksumSha256!==donor.stemChecksums.drums||drum.sourceChecksumSha256!==donor.sourceChecksumSha256)return null;
 const total=lead.frames/44.1,grid=lead.beatGridMs;
 if(input.nativeDrums.filter(good).length<48||input.nativeBass.filter(good).length<48)return null;
 const transfer=measureNativePhaseTransfer({sourceGrid:donor.beatGridMs,leadGrid:grid,sourceDurationMs:donor.frames/44.1,leadDurationMs:total,attacks:input.donorDrums.filter(good),durationRatio:drum.durationRatio,entryMs:drum.entryFrame/44.1});
 if(!transfer?.stable)return null;
 const slots=grid.flatMap((t,i)=>i<grid.length-1?[t,(t+grid[i+1]!)/2]:[t]),off=slots.slice(0,-1).map((t,i)=>(t+slots[i+1]!)/2),bass=input.nativeBass.filter(good).map(e=>e.timestampMs).sort((a,b)=>a-b);
 const score=(events:readonly Attack[])=>Array.from({length:4},(_,i)=>{
   let n=0,w=0,g=0,o=0,b=0;const lo=i*total/4,hi=(i+1)*total/4;
   for(const e of events){const t=e.timestampMs;if(!good(e)||t<lo||t>=hi||t<1000||t>=total-1000)continue;const weight=e.strength*e.confidence;n++;w+=weight;g+=weight*Number(nearest(slots,t)<=35);o+=weight*Number(nearest(off,t)<=35);b+=weight*Number(nearest(bass,t)<=35);}
   return {n,grid:g/(w||1),off:o/(w||1),bass:b/(w||1)};
 });
 const project=(placement:typeof drum)=>placement.passes.flatMap(p=>input.donorDrums.filter(e=>good(e)&&e.timestampMs>=p.sourceOffsetFrame/44.1&&e.timestampMs<(p.sourceOffsetFrame+p.sourceDurationFrames)/44.1).map(e=>({...e,timestampMs:p.timelineStartFrame/44.1+(e.timestampMs-p.sourceOffsetFrame/44.1)*placement.durationRatio}))).filter(e=>e.timestampMs<total);
 const native=score(input.nativeDrums),before=score(project(drum));
 return {lead,donor,drum,score,project,native,before};
}
/** A stable donor pulse is necessary but not sufficient. Train one small entry
 * shift on the first half, require improvement in every quarter, and preserve
 * the complete performance, original lead duration and all non-drum roles.
 * Source projection alone does not authorize production placement. */
export function proposeNativeDrumEntry(input:Inputs){
 const c=context(input);if(!c||c.before.every((q,i)=>fullSupport(q,c.native[i]!)))return null;
 const {plan}=input,roles=Object.fromEntries(plan.roles.map(r=>[r.role,r.sourceId])) as Record<"vocals"|"bass"|"drums"|"other",string>;
 const candidates=Array.from({length:31},(_,i)=>(i-15)*10).filter(d=>d!==0&&c.drum.entryFrame/44.1+d>=0&&Math.abs(d)<=Math.min(150,60000/c.lead.bpm*.25)).flatMap(d=>{
  const next=planNativeRoleClock({leadSourceId:plan.leadSourceId,roleSourceIds:roles,clocks:input.clocks,extendForCompleteDonor:true,groupEntryMs:c.drum.entryFrame/44.1+d});
  if(!next.ok||next.plan.durationFrames!==plan.durationFrames||next.plan.masterBpm!==plan.masterBpm)return [];
  const p=next.plan.roles.find(r=>r.role==="drums")!;
  if(p.durationRatio!==c.drum.durationRatio||p.passes[0]?.sourceDurationFrames!==c.donor.frames||p.pitchSemitones!==0||JSON.stringify(next.plan.roles.filter(r=>r.role!=="drums"))!==JSON.stringify(plan.roles.filter(r=>r.role!=="drums")))return [];
  const q=c.score(c.project(p));return [{d,plan:next.plan,q,training:(q[0]!.grid+q[1]!.grid-q[0]!.off-q[1]!.off)/2}];
 }).sort((a,b)=>b.training-a.training||Math.abs(a.d)-Math.abs(b.d)||a.d-b.d);
 const candidate=candidates[0];if(!candidate||!candidate.q.every((q,i)=>fullSupport(q,c.native[i]!)&&improvement(q,c.before[i]!)))return null;
 return {plan:candidate.plan,entryAdjustmentFrames:candidate.plan.roles.find(r=>r.role==="drums")!.entryFrame-c.drum.entryFrame,score:c.score,native:c.native};
}
/** Independently measure the actual stretched drum PCM before and after. No
 * threshold relaxation or projected fit can stand in for this second check. */
export function verifyNativeDrumEntry(_input:Inputs,candidate:ReturnType<typeof proposeNativeDrumEntry>,beforeEvents:readonly Attack[],afterEvents:readonly Attack[]):NativeDrumEntryEvidence|null{
 if(!candidate)return null;
 const before=candidate.score(beforeEvents),after=candidate.score(afterEvents),native=candidate.native;
 if(!after.every((q,i)=>fullSupport(q,native[i]!)&&improvement(q,before[i]!)))return null;
 return {entryAdjustmentFrames:candidate.entryAdjustmentFrames,before,after,native};
}
export function fitNativeDrumEntry(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];nativeDrums:NativeRolePcm;donorDrums:NativeRolePcm;nativeBass:NativeRolePcm}):NativeRoleClockPlan{
 const {plan,clocks,nativeDrums,donorDrums,nativeBass}=input,lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===donorDrums.sourceId);
 const donorRole=plan.roles.find(r=>r.role==="drums"&&!r.native),bass=plan.roles.find(r=>r.role==="bass"&&r.native);
 if(!lead||!donor||!donorRole||!bass||nativeDrums.role!=="drums"||nativeDrums.sourceId!==lead.sourceId||nativeDrums.sourceChecksumSha256!==lead.sourceChecksumSha256||nativeDrums.pcm.length!==lead.frames*2||nativeDrums.sampleRate!==44100||
 donorDrums.role!=="drums"||donorDrums.stemChecksumSha256!==donorRole.stemChecksumSha256||donorDrums.sourceChecksumSha256!==donorRole.sourceChecksumSha256||donorDrums.pcm.length!==donor.frames*2||donorDrums.sampleRate!==44100||
 nativeBass.role!=="bass"||nativeBass.sourceId!==lead.sourceId||nativeBass.sourceChecksumSha256!==lead.sourceChecksumSha256||nativeBass.stemChecksumSha256!==bass.stemChecksumSha256||nativeBass.pcm.length!==lead.frames*2||nativeBass.sampleRate!==44100)return plan;
 const transients=(pcm:Float32Array)=>detectDrumTransients(downsampleToAnalysisPcm(pcm));
 const data={plan,clocks,nativeDrums:transients(nativeDrums.pcm),donorDrums:transients(donorDrums.pcm),nativeBass:detectSpectralAttacks(downsampleToAnalysisPcm(nativeBass.pcm))};
 const candidate=proposeNativeDrumEntry(data);if(!candidate)return plan;
 const actual=(p:NativeRoleClockPlan)=>transients(renderNativeRoleTrack(p.roles.find(r=>r.role==="drums")!,donorDrums,p.durationFrames));
 const evidence=verifyNativeDrumEntry(data,candidate,actual(plan),actual(candidate.plan));
 return evidence?{...candidate.plan,nativeDrumEntry:evidence}:plan;
}
