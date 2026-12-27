import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass} from "./native-lead-role-clock";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {donorClipTempoMap} from "./local-tempo-map";
type Half={events:number;beforeMs:number;afterMs:number;afterP90Ms:number};
export type NativeBassCycleEvidence={oldRatio:number;newRatio:number;entryAdjustmentFrames:number;cycleAdjustmentFrames:number;first:Record<"beats"|"attacks"|"notes",Half[]>;repeat:Record<"beats"|"attacks"|"notes",Half[]>};
const ms=(n:number)=>n/44.1;
const frames=(n:number)=>Math.round(n*44.1);
const median=(xs:number[])=>{xs.sort((a,b)=>a-b);return xs[Math.floor(xs.length/2)]!;};
const phase=(grid:readonly number[],t:number)=>{if(t<grid[0]!||t>grid.at(-1)!)return null;let lo=0,hi=grid.length-1;while(hi-lo>1){const m=(lo+hi)>>>1;if(grid[m]!<=t)lo=m;else hi=m;}return lo+(t-grid[lo]!)/(grid[hi]!-grid[lo]!);};
/** A gap-free alternative to inserting silence at an active bass restart.
 * Only one selected pitched donor whose complete first pass is followed by
 * one repeated prefix. Tiny uniform changes are considered solely when
 * complete verified grids establish a 1:1 family and held-out attacks and
 * independent bass note starts corroborate BOTH halves of BOTH passes.
 * All native tracks, pitch, arrangement length, and source offsets stay
 * intact. Caller must independently re-check harmony and actual rendering. */
export function fitNativeBassCycle(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];attacksMs:readonly number[];noteStartsMs:readonly number[]}):{plan:NativeRoleClockPlan;evidence:NativeBassCycleEvidence}|null{
 const {plan,clocks}=input,donors=plan.roles.filter(r=>!r.native),bass=donors[0];
 if(plan.crossPulse||plan.nativeDeepBacking||plan.nativeBassCycle||donors.length!==1||bass?.role!=="bass"||bass.passes.length!==2||bass.restartGapFrames||plan.roles.length!==4)return null;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),source=clocks.find(c=>c.sourceId===bass.sourceId);
 if(!lead||!source||lead.frames!==plan.durationFrames||bass.sourceChecksumSha256!==source.sourceChecksumSha256||bass.stemChecksumSha256!==source.stemChecksums.bass||bass.preparedSourceFrames!==source.frames)return null;
 const a=refineVerifiedNativeClock({...lead,durationMs:ms(lead.frames)}),b=refineVerifiedNativeClock({...source,durationMs:ms(source.frames)});
 if(!a||!b||Math.abs(b.periodMs*bass.durationRatio/a.periodMs-1)>.005)return null;
 const first=bass.passes[0]!,repeat=bass.passes[1]!,cycle=ms(bass.preparedOutputFrames),period=a.periodMs;
 if(first.sourceDurationFrames!==source.frames||first.durationFrames!==bass.preparedOutputFrames||first.sourceOffsetFrame!==0||repeat.sourceOffsetFrame!==0||repeat.timelineStartFrame!==first.timelineStartFrame+first.durationFrames||repeat.timelineStartFrame+repeat.durationFrames!==plan.durationFrames||repeat.durationFrames<44100*50)return null;
 const integerBeats=Math.ceil(cycle/period),extra=integerBeats*period-cycle;
 if(extra<60||extra>Math.min(150,period*.35)||extra/cycle>.0015)return null;
 const nextLength=frames(cycle+extra),newRatio=nextLength/source.frames,newEntry=first.timelineStartFrame-frames(extra/2),newRepeat=newEntry+nextLength;
 if(newEntry<0||newRepeat<=newEntry||newRepeat>=plan.durationFrames||Math.abs(newRatio/bass.durationRatio-1)>.0015)return null;
 const nextRepeatLength=plan.durationFrames-newRepeat;
 if(nextRepeatLength<=0||nextRepeatLength>nextLength||nextRepeatLength<44100*50)return null;
 const nextRepeatSource=Math.min(source.frames,Math.ceil(nextRepeatLength/newRatio));
 const limit=Math.min(ms(repeat.sourceDurationFrames),ms(nextRepeatSource)),sourceDuration=ms(source.frames);
 const delta=(t:number,r:number,entry:number,pass:number)=>{const from=phase(source.beatGridMs,t),to=phase(lead.beatGridMs,ms(entry)+t*r);return from===null||to===null?null:(to-from-pass*integerBeats)*period;};
 const training=source.beatGridMs.filter(t=>t<sourceDuration/2).flatMap(t=>{const x=delta(t,bass.durationRatio,first.timelineStartFrame,0);return x===null?[]:[x];});
 if(training.length<40)return null;const target=median(training);
 const score=(times:readonly number[],pass:number,minimum:number)=>[0,1].map(h=>{
   const cap=pass?limit:sourceDuration,rows=times.filter(t=>Number.isFinite(t)&&t>=h*cap/2&&t<(h+1)*cap/2).sort((a,b)=>a-b).filter((t,i,ts)=>!i||t-ts[i-1]!>=10).flatMap(t=>{
    const v=delta(t,bass.durationRatio,pass?repeat.timelineStartFrame:first.timelineStartFrame,pass),w=delta(t,newRatio,pass?newRepeat:newEntry,pass);
    return v===null||w===null?[]:[{before:Math.abs(v-target),after:Math.abs(w-target)}];
   });
   const mean=(k:"before"|"after")=>rows.reduce((s,x)=>s+x[k],0)/Math.max(1,rows.length);
   const sorted=rows.map(x=>x.after).sort((a,b)=>a-b);
   return {events:rows.length,beforeMs:mean("before"),afterMs:mean("after"),afterP90Ms:sorted[Math.ceil(sorted.length*.9)-1]??Infinity,minimum};
 });
 const times={beats:source.beatGridMs,attacks:input.attacksMs,notes:input.noteStartsMs};
 const scores=(p:number)=>Object.fromEntries(Object.entries(times).map(([role,v])=>[role,score(v,p,role==="notes"?20:40)])) as Record<keyof typeof times,(Half&{minimum:number})[]>;
 const x=scores(0),y=scores(1);
 if(Object.values(x).flat().some(h=>h.events<h.minimum||h.beforeMs>25||h.afterMs>40||h.afterMs-h.beforeMs>25||h.afterP90Ms>85)||
    Object.values(y).flat().some(h=>h.events<h.minimum||h.beforeMs<75||h.afterMs>40||h.beforeMs-h.afterMs<50||h.afterP90Ms>85))return null;
 const firstMap=donorClipTempoMap(sourceDuration,ms(nextLength),newRatio),repeatMap=donorClipTempoMap(ms(nextRepeatSource),ms(nextRepeatLength),newRatio);
 if(!firstMap||!repeatMap)return null;
 const passes:NativeRolePass[]=[{timelineStartFrame:newEntry,durationFrames:nextLength,sourceOffsetFrame:0,sourceDurationFrames:source.frames,tempoMap:firstMap},{timelineStartFrame:newRepeat,durationFrames:nextRepeatLength,sourceOffsetFrame:0,sourceDurationFrames:nextRepeatSource,tempoMap:repeatMap}];
 const evidence={oldRatio:bass.durationRatio,newRatio,entryAdjustmentFrames:newEntry-first.timelineStartFrame,cycleAdjustmentFrames:nextLength-bass.preparedOutputFrames,first:x,repeat:y};
 return {plan:{...plan,nativeBassCycle:evidence,roles:plan.roles.map(r=>r===bass?{...r,durationRatio:newRatio,entryFrame:newEntry,preparedOutputFrames:nextLength,passes}:r)},evidence};
}

type HarmonicCycleScore={pitchSemitones:number;contradictionShare:number;supportShare:number;examinedMs:number;judgedMs:number};
type HarmonicCycleSalience={pitchSemitones:number;first:number;second:number;mean:number;coveredMs:number};
/** A tiny timing compromise must not buy repeat alignment by losing the
 * established harmonic fit. Check placed chord and half-specific energy
 * independently against the original decision; never retune native stems. */
export function bassCycleRetainsHarmony(before:{score:HarmonicCycleScore;salience:HarmonicCycleSalience},after:{score:HarmonicCycleScore;salience:HarmonicCycleSalience}){
 const a=before.score,b=after.score,x=before.salience,y=after.salience;
 return a.pitchSemitones===b.pitchSemitones&&a.pitchSemitones===x.pitchSemitones&&b.pitchSemitones===y.pitchSemitones&&
 [a.contradictionShare,b.contradictionShare,a.supportShare,b.supportShare,x.first,x.second,x.mean,y.first,y.second,y.mean].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&
 [a.examinedMs,b.examinedMs,a.judgedMs,b.judgedMs,x.coveredMs,y.coveredMs].every(v=>Number.isFinite(v)&&v>0)&&
 b.contradictionShare<=a.contradictionShare+.02&&b.supportShare>=a.supportShare-.02&&
 b.examinedMs>=a.examinedMs*.98&&b.judgedMs>=a.judgedMs*.98&&y.coveredMs>=x.coveredMs*.98&&
 y.first>=x.first-.015&&y.second>=x.second-.015&&y.mean>=x.mean-.01;
}
