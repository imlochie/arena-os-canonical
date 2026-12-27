import {weightedPulseEnvelopeSet,pulseWrap} from "./native-coherent-pulse";
import {measureAliasTimelinePulse} from "./native-meter-alias";
import {measurePhysicalDrumRestartEdge} from "./native-drum-physical-clock";
import {prepareWholeRoleSource,taperPreparedRoleRange,donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const ms=(f:number)=>f/44.1;
const mod=(a:number,b:number)=>(a%b+b)%b;
type Edge=NonNullable<ReturnType<typeof measurePhysicalDrumRestartEdge>>;
type Row={role:"drums"|"other";band:"all"|"middle";subdivision:1|2;pass:0|1;startMs:number;endMs:number;native:number;incoming:number;errorMs:number};
export type SharedClockDrumRestart={originalEntryFrame:number;entryFrame:number;gapFrames:number;restartFrame:number;leadFrames:number;sourceBpm:number;before:Row[];after:Row[];bassEdge:Edge;otherEdge:Edge};
const accepted=(r:Row)=>Number.isFinite(r.errorMs)&&Math.abs(r.errorMs)<=(r.subdivision===1?50:45)&&r.native>=.10&&r.native<=1&&r.incoming>=.10&&r.incoming<=1;
const groups=["drums","other"] as const,bands=["all","middle"] as const,subdivisions=[1,2] as const;
function enough(rows:Row[],seam:number){
 return groups.every(role=>bands.every(band=>subdivisions.every(subdivision=>{
  const q=rows.filter(r=>r.role===role&&r.band===band&&r.subdivision===subdivision&&accepted(r));
  return q.filter(x=>x.pass===0).length>=6&&q.filter(x=>x.pass===1).length>=2&&
   [0,1,2].every(i=>q.some(x=>x.pass===0&&x.startMs>=i*seam/3&&x.startMs<(i+1)*seam/3));
 })));
}
const validEdge=(x:Edge)=>x&&[x.tail,x.end20,x.end5,x.head].every(v=>v&&Number.isFinite(v.rmsDb)&&Number.isFinite(v.peakDb))&&x.mode==="quiet-tail"&&x.tail.rmsDb<=-48&&x.tail.peakDb<=-35&&x.head.rmsDb<=-45&&x.head.peakDb<=-35;
/** A recovered source pulse does not authorize a mix. This narrow arrangement
 * needs a complete prepared incoming drum performance, actual phase agreement
 * with two original source roles and a quiet coherent backing restart. */
export function fitSharedClockDrumRestart(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];nativeDrums:NativeRolePcm;donorDrums:NativeRolePcm;nativeBass:NativeRolePcm;nativeOther:NativeRolePcm}):NativeRoleClockPlan|null{
 const {plan,clocks,nativeDrums,donorDrums,nativeBass,nativeOther}=input;
 const l=clocks.find(c=>c.sourceId===plan.leadSourceId),d=clocks.find(c=>c.sourceId===donorDrums.sourceId);
 const v=plan.roles.find(r=>r.role==="vocals"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other"),dr=plan.roles.find(r=>r.role==="drums");
 if(!l||!d||!v||!b||!o||!dr||plan.roles.length!==4||plan.nativeDeepBacking||plan.crossPulse||plan.nativeDrumPhysicalClock||plan.nativeDrumEntry||plan.nativeMeterAlias||plan.nativeBackingRestart||plan.nativeMelodicRestart||
  !v.native||!b.native||!o.native||dr.native||dr.pitchSemitones!==0||dr.passes.length!==1||dr.passes[0]?.sourceDurationFrames!==d.frames||dr.passes[0]?.sourceOffsetFrame!==0||
  plan.durationFrames<=l.frames||plan.masterBpm<60||plan.masterBpm>180||dr.durationRatio<.92||dr.durationRatio>1.08)return null;
 const valid=(s:NativeRolePcm,c:NativeRoleClock,r:NativeRolePlacement|undefined,role:string)=>s.role===role&&s.sourceId===c.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&s.sampleRate===44100&&s.pcm.length===c.frames*2&&(!r||s.stemChecksumSha256===r.stemChecksumSha256);
 if(!valid(nativeDrums,l,undefined,"drums")||!valid(donorDrums,d,dr,"drums")||!valid(nativeBass,l,b,"bass")||!valid(nativeOther,l,o,"other"))return null;
 const bassEdge=measurePhysicalDrumRestartEdge(nativeBass.pcm),otherEdge=measurePhysicalDrumRestartEdge(nativeOther.pcm);
 if(!bassEdge||!otherEdge||!validEdge(bassEdge)||!validEdge(otherEdge))return null;
 const bpm=plan.masterBpm,period=60000/bpm,seam=ms(l.frames),restart=Math.round(Math.ceil(seam/(2*period))*2*period*44.1),gapFrames=restart-l.frames;
 if(gapFrames<=0||gapFrames>17640)return null;
 const prepared=prepareWholeRoleSource(donorDrums.pcm,dr.durationRatio,0);
 if(prepared.length!==dr.preparedOutputFrames*2||!taperPreparedRoleRange(prepared,{sourceFrames:d.frames,preparedFrames:dr.preparedOutputFrames,timelineStartFrame:0,clipFrames:dr.preparedOutputFrames,pitchSemitones:0,taper:true},0,dr.preparedOutputFrames))return null;
 const native={drums:weightedPulseEnvelopeSet(nativeDrums.pcm),other:weightedPulseEnvelopeSet(nativeOther.pcm)},incoming=weightedPulseEnvelopeSet(prepared);
 const score=(role:Row["role"],band:Row["band"],subdivision:1|2,pass:0|1,startMs:number,endMs:number,entry:number,base:number):Row=>{
  const a=measureAliasTimelinePulse(native[role][band],[base],bpm*subdivision,startMs,endMs),z=measureAliasTimelinePulse(incoming[band],[entry],bpm*subdivision,startMs,endMs);
  return {role,band,subdivision,pass,startMs,endMs,native:a.strength,incoming:z.strength,errorMs:pulseWrap(z.phaseDegrees-a.phaseDegrees)/360*period/subdivision};
 };
 const oldEntry=ms(dr.entryFrame),oldSpan=ms(plan.durationFrames),train=[4_000,20_000].map(lo=>score("drums","all",1,0,lo,lo+16_000,oldEntry,0));
 if(train.some(r=>r.native<.10||r.incoming<.10||Math.abs(r.errorMs)<100)||Math.abs(train[0]!.errorMs-train[1]!.errorMs)>45)return null;
 const error=(train[0]!.errorMs+train[1]!.errorMs)/2,delta=mod(error,period),entryFrame=dr.entryFrame+Math.round(delta*44.1);
 if(entryFrame<=dr.entryFrame||delta>period||entryFrame>44100)return null;
 const durationFrames=entryFrame+dr.preparedOutputFrames,tail=durationFrames-restart;
 if(tail<=0||tail>l.frames)return null;
 const rows=(entry:number,base:number,span:number)=>{
  const out:Row[]=[];
  for(const role of groups)for(const band of bands)for(const subdivision of subdivisions){
   for(let lo=4000;lo+16000<seam-2000;lo+=16000)out.push(score(role,band,subdivision,0,lo,lo+16000,entry,0));
   for(let lo=Math.max(base,seam)+4000;lo+12000<span;lo+=12000)out.push(score(role,band,subdivision,1,lo,lo+12000,entry,base));
  }return out;
 };
 const before=rows(oldEntry,seam,oldSpan),after=rows(ms(entryFrame),ms(restart),ms(durationFrames));
 if(!enough(after,seam)||after.some(r=>r.native>=.10&&r.incoming>=.10&&!accepted(r)))return null;
 const map=donorClipTempoMap(ms(d.frames),ms(dr.preparedOutputFrames),dr.durationRatio);if(!map)return null;
 const proof:SharedClockDrumRestart={originalEntryFrame:dr.entryFrame,entryFrame,gapFrames,restartFrame:restart,leadFrames:l.frames,sourceBpm:bpm,before,after,bassEdge,otherEdge};
 const next:NativeRoleClockPlan={...plan,durationFrames,nativeSharedClockDrumRestart:proof,roles:plan.roles.map(r=>r.role==="vocals"?r:r.role==="drums"?{...r,entryFrame,passes:[{timelineStartFrame:entryFrame,durationFrames:r.preparedOutputFrames,sourceOffsetFrame:0,sourceDurationFrames:d.frames,tempoMap:map}]}:{...r,nativeBackingRestartGapFrames:gapFrames,passes:[r.passes[0]!,{timelineStartFrame:restart,durationFrames:tail,sourceOffsetFrame:0,sourceDurationFrames:tail,tempoMap:null}]})};
 return validateSharedClockDrumRestart(next)?next:null;
}
function exactRows(rows:readonly Row[],seam:number,base:number,span:number,bpm:number){
 const expected:Array<Pick<Row,"role"|"band"|"subdivision"|"pass"|"startMs"|"endMs">>=[];
 for(const role of groups)for(const band of bands)for(const subdivision of subdivisions){
  for(let lo=4000;lo+16000<seam-2000;lo+=16000)expected.push({role,band,subdivision,pass:0,startMs:lo,endMs:lo+16000});
  for(let lo=Math.max(base,seam)+4000;lo+12000<span;lo+=12000)expected.push({role,band,subdivision,pass:1,startMs:lo,endMs:lo+12000});
 }
 return rows.length===expected.length&&rows.every((r,i)=>r&&Object.entries(expected[i]!).every(([k,v])=>r[k as keyof Row]===v)&&
  [r.native,r.incoming].every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Number.isFinite(r.errorMs)&&Math.abs(r.errorMs)<=30000/bpm/r.subdivision+1e-6);
}
const firstNative=(r:NativeRolePlacement,n:number)=>r.native&&r.entryFrame===0&&r.durationRatio===1&&r.pitchSemitones===0&&r.preparedSourceFrames===n&&r.preparedOutputFrames===n&&
 r.passes[0]?.timelineStartFrame===0&&r.passes[0]?.durationFrames===n&&r.passes[0]?.sourceDurationFrames===n&&r.passes[0]?.sourceOffsetFrame===0&&r.passes[0]?.tempoMap===null;
export function validateSharedClockDrumRestart(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeSharedClockDrumRestart,v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other");
 if(!p||!v||!d||!b||!o||plan.roles.length!==4||plan.nativeDeepBacking||plan.nativeBackingRestart||plan.nativeMeterAlias||plan.nativeDrumPhysicalClock||plan.nativeDrumEntry||plan.nativeMelodicRestart||plan.crossPulse||
  ![p.originalEntryFrame,p.entryFrame,p.gapFrames,p.restartFrame,p.leadFrames].every(Number.isSafeInteger)||p.originalEntryFrame<0||p.entryFrame>44100||p.leadFrames<=0||!Number.isFinite(p.sourceBpm)||p.sourceBpm!==plan.masterBpm||p.sourceBpm<60||p.sourceBpm>180||p.gapFrames<=0||p.gapFrames>17640||
  p.entryFrame<=p.originalEntryFrame||p.entryFrame-p.originalEntryFrame>Math.round(60000/p.sourceBpm*44.1)||p.restartFrame!==p.leadFrames+p.gapFrames||p.restartFrame!==Math.round(Math.ceil(ms(p.leadFrames)/(120000/p.sourceBpm))*120000/p.sourceBpm*44.1)||
  !validEdge(p.bassEdge)||!validEdge(p.otherEdge)||!Array.isArray(p.before)||!Array.isArray(p.after)||
  !firstNative(v,p.leadFrames)||v.sourceId!==plan.leadSourceId||v.passes.length!==1||v.nativeBackingRestartGapFrames!==undefined||
  d.native||d.sourceId===plan.leadSourceId||!Number.isFinite(d.durationRatio)||d.durationRatio<.92||d.durationRatio>1.08||d.preparedOutputFrames!==Math.round(d.preparedSourceFrames*d.durationRatio)||d.pitchSemitones!==0||d.entryFrame!==p.entryFrame||d.passes.length!==1||d.passes[0]?.timelineStartFrame!==d.entryFrame||d.passes[0]?.sourceOffsetFrame!==0||d.passes[0]?.sourceDurationFrames!==d.preparedSourceFrames||
  d.passes[0]?.durationFrames!==d.preparedOutputFrames||plan.durationFrames!==p.entryFrame+d.preparedOutputFrames)return false;
 const seam=ms(p.leadFrames),oldSpan=ms(p.originalEntryFrame+d.preparedOutputFrames);
 if(!exactRows(p.before,seam,seam,oldSpan,p.sourceBpm)||!exactRows(p.after,seam,ms(p.restartFrame),ms(plan.durationFrames),p.sourceBpm)||!enough(p.after,seam)||p.after.some(r=>r.native>=.10&&r.incoming>=.10&&!accepted(r)))return false;
 const train=p.before.filter(r=>r.role==="drums"&&r.band==="all"&&r.subdivision===1&&r.pass===0).slice(0,2);
 if(train.length!==2||train.some(r=>r.native<.10||r.incoming<.10||Math.abs(r.errorMs)<100)||Math.abs(train[0]!.errorMs-train[1]!.errorMs)>45||
  p.entryFrame-p.originalEntryFrame!==Math.round(mod((train[0]!.errorMs+train[1]!.errorMs)/2,60000/p.sourceBpm)*44.1))return false;
 const map=donorClipTempoMap(ms(d.preparedSourceFrames),ms(d.preparedOutputFrames),d.durationRatio);
 if(!map||JSON.stringify(d.passes[0]?.tempoMap)!==JSON.stringify(map))return false;
 const tail=plan.durationFrames-p.restartFrame;if(tail<=0||tail>p.leadFrames)return false;
 return [b,o].every(r=>firstNative(r,p.leadFrames)&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===v.sourceChecksumSha256&&r.nativeBackingRestartGapFrames===p.gapFrames&&r.passes.length===2&&r.passes[0]?.timelineStartFrame===0&&r.passes[0]?.sourceDurationFrames===p.leadFrames&&r.passes[1]?.timelineStartFrame===p.restartFrame&&r.passes[1]?.durationFrames===tail&&r.passes[1]?.sourceOffsetFrame===0&&r.passes[1]?.sourceDurationFrames===tail&&r.passes[1]?.tempoMap===null);
}
