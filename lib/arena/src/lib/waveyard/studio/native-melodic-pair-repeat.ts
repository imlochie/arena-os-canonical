import type {NativeRoleClockPlan,NativeRoleClock,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {melodicPairRepeatRoles,validateNativeMelodicPairRepeat,quietBassRepeatEdge,type NativeMelodicPairRepeatProof,type MelodicRepeatHalf} from "./native-melodic-pair-repeat-geometry";
import {measureNativePhaseTransfer} from "./native-role-phase-transfer";
import {measureNativeSilentEdges} from "./native-silent-edge";
import {instrumentPocketQuietEdges} from "./native-instrument-pocket";
import {prepareWholeRoleSource,donorClipTempoMap} from "./local-tempo-map";
import {detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
const ms=(n:number)=>n/44.1;
const quant=(x:number[],q:number)=>[...x].sort((a,b)=>a-b)[Math.ceil(q*x.length)-1]??NaN;
const phase=(g:readonly number[],t:number)=>{if(t<g[0]!||t>g.at(-1)!)return null;let l=0,r=g.length-1;while(r-l>1){const m=(l+r)>>>1;if(g[m]!<=t)l=m;else r=m;}return l+(t-g[l]!)/(g[r]!-g[l]!);};
const bind=(r:NativeRolePlacement,selected:readonly NativeRolePcm[])=>{const a=selected.filter(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===r.preparedSourceFrames*2);return a.length===1?a[0]:undefined;};
const sameQuiet=(a:{leadingFrames:number;trailingFrames:number}|undefined,b:{leadingFrames:number;trailingFrames:number})=>!!a&&a.leadingFrames===b.leadingFrames&&a.trailingFrames===b.trailingFrames;
const bassEdges=(pcm:Float32Array)=>{const quiet=measureNativeSilentEdges([{role:"bass",pcm,protectedMs:[]}]);return quiet?{leadingFrames:quiet.leadingFrames,trailingFrames:quiet.trailingFrames}:undefined;};
export function fitNativeMelodicPairRepeat(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 const e=melodicPairRepeatRoles(plan);if(!e||plan.nativeMelodicPairRepeat||plan.nativeMelodicGroupClock||plan.groupBalance||e.b.restartGapFrames!==undefined||e.o.restartGapFrames!==undefined)return plan;
 const {v,b,o,first,repeat}=e;if(repeat.timelineStartFrame!==first.timelineStartFrame+first.durationFrames)return plan;
 const lead=clocks.find(x=>x.sourceId===v.sourceId&&x.sourceChecksumSha256===v.sourceChecksumSha256),donor=clocks.find(x=>x.sourceId===b.sourceId&&x.sourceChecksumSha256===b.sourceChecksumSha256);
 if(!lead||!donor||clocks.length!==2||lead.confidence<.7||donor.confidence<.7||lead.frames!==v.preparedSourceFrames||donor.frames!==b.preparedSourceFrames||!plan.roles.every(r=>bind(r,selected)))return plan;
 const period=plan.clockRefinement?.lead.periodMs??60000/plan.masterBpm,ratio=b.durationRatio,firstMs=ms(first.timelineStartFrame),secondMs=ms(repeat.timelineStartFrame),limit=ms(repeat.sourceDurationFrames);
 if(!Number.isFinite(period))return plan;
 const banks=[b,o].map(r=>{const s=bind(r,selected)!,attacks=detectSpectralAttacks(downsampleToAnalysisPcm(s.pcm)),witness=measureNativePhaseTransfer({sourceGrid:donor.beatGridMs,leadGrid:lead.beatGridMs,sourceDurationMs:ms(donor.frames),leadDurationMs:ms(lead.frames),attacks,durationRatio:ratio,entryMs:firstMs});return {r,s,attacks,witness};});
 if(banks.some(x=>!x.witness?.stable||x.witness.sourceCoverage<.9)||Math.abs(banks[0]!.witness!.trainingOffsetBeats-banks[1]!.witness!.trainingOffsetBeats)>.1)return plan;
 const events=banks.map(x=>x.attacks.filter(a=>a.confidence>=.5&&a.strength>=.15&&a.timestampMs>=0&&a.timestampMs<limit).map(a=>a.timestampMs));
 // Parameter is chosen only from the first half of each repeat.
 const deltas=events.map(xs=>xs.filter(t=>t<limit/2).flatMap(t=>{const a=phase(lead.beatGridMs,firstMs+t*ratio),b=phase(lead.beatGridMs,secondMs+t*ratio);return a===null||b===null?[]:[b-a];}));
 if(deltas.some(x=>x.length<40))return plan;
 const rounded=deltas.map(x=>Math.round(quant(x,.5))),signed=deltas.map((x,i)=>quant(x.map(q=>q-rounded[i]!),.5)) as [number,number];
 if(rounded[0]!==rounded[1]||!signed.every(x=>x<-.1&&x>=-.35)||Math.abs(signed[0]-signed[1])>.05)return plan;
 const gap=Math.round(-.5*(signed[0]+signed[1])*period*44.1);
 if(gap<2646||gap>6615)return plan;
 const start=repeat.timelineStartFrame+gap,length=plan.durationFrames-start,sourceN=Math.min(b.preparedSourceFrames,Math.ceil(length/ratio)),newLimit=ms(sourceN),map=donorClipTempoMap(newLimit,ms(length),ratio);
 if(length<44100*45||!map)return plan;
 const roleProof=events.map((xs,i)=>{
  const halves=[0,1].map(h=>{
   const a=xs.filter(t=>t<newLimit&&(h===0?t<limit/2:t>=limit/2)).flatMap(t=>{const q=phase(lead.beatGridMs,firstMs+t*ratio),before=phase(lead.beatGridMs,secondMs+t*ratio),after=phase(lead.beatGridMs,ms(start)+t*ratio);return q===null||before===null||after===null?[]:[{before:Math.abs(before-q-rounded[i]!),after:Math.abs(after-q-rounded[i]!)}];});
   return {events:a.length,beforeMean:a.reduce((s,x)=>s+x.before,0)/Math.max(a.length,1),beforeP90:quant(a.map(x=>x.before),.9),afterMean:a.reduce((s,x)=>s+x.after,0)/Math.max(a.length,1),afterP90:quant(a.map(x=>x.after),.9)};
  }) as [MelodicRepeatHalf,MelodicRepeatHalf];
  return {role:banks[i]!.r.role as "bass"|"other",halves};
 });
 const src=banks[0]!.s.pcm,other=banks[1]!.s.pcm,sourceQuiet=bassEdges(src);
 if(!quietBassRepeatEdge(sourceQuiet,gap,ratio)||!instrumentPocketQuietEdges(other))return plan;
 const prepared=prepareWholeRoleSource(src,ratio,0),preparedOther=prepareWholeRoleSource(other,ratio,0),preparedQuiet=bassEdges(prepared);
 if(prepared.length!==b.preparedOutputFrames*2||preparedOther.length!==o.preparedOutputFrames*2||!quietBassRepeatEdge(preparedQuiet,gap)||!instrumentPocketQuietEdges(preparedOther))return plan;
 const proof:NativeMelodicPairRepeatProof={version:"coherent-melodic-pair-repeat-v1",sourceId:b.sourceId,sourceChecksumSha256:b.sourceChecksumSha256,leadSourceId:v.sourceId,leadSourceChecksumSha256:v.sourceChecksumSha256,bassChecksum:b.stemChecksumSha256,otherChecksum:o.stemChecksumSha256,gapFrames:gap,beatPeriodMs:period,trainSignedBeats:signed,nearestBeat:rounded[0]!,firstFrames:first.durationFrames,repeatStartFrame:start,bassSourceQuiet:sourceQuiet!,bassPreparedQuiet:preparedQuiet!,roles:roleProof};
 const passes=[first,{timelineStartFrame:start,durationFrames:length,sourceOffsetFrame:0,sourceDurationFrames:sourceN,tempoMap:map}];
 const next={...plan,nativeMelodicPairRepeat:proof,roles:plan.roles.map(r=>r===b||r===o?{...r,restartGapFrames:gap,passes}:r)};
 return validateNativeMelodicPairRepeat(next)?next:plan;
}
export function verifyNativeMelodicPairRepeatSources(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const p=plan.nativeMelodicPairRepeat;if(!p)return true;const e=melodicPairRepeatRoles(plan);if(!e)return false;
 const b=bind(e.b,selected),o=bind(e.o,selected);
 return !!b&&!!o&&sameQuiet(bassEdges(b.pcm),p.bassSourceQuiet)&&instrumentPocketQuietEdges(o.pcm);
}
export function verifyNativeMelodicPairRepeatPrepared(plan:NativeRoleClockPlan,role:NativeRolePlacement,pcm:Float32Array){
 const p=plan.nativeMelodicPairRepeat;if(!p)return true;
 return role.role==="bass"?sameQuiet(bassEdges(pcm),p.bassPreparedQuiet):role.role==="other"?instrumentPocketQuietEdges(pcm):true;
}
