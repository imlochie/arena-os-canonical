import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass} from "./native-lead-role-clock";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {donorClipTempoMap} from "./local-tempo-map";

type PhaseEvidence={events:number;beforeMs:number;afterMs:number;within35:number};
export type NativeVocalRestartEvidence={
 gapFrames:number;beatPeriodMs:number;firstPassSourceFrames:number;
 passes:{startFrame:number;gapFrames:number;beatHalves:PhaseEvidence[];vocalHalves:PhaseEvidence[]}[];
};
const ms=(n:number)=>n/44.1;
const frames=(n:number)=>Math.round(n*44.1);
const mean=(x:number[])=>x.length?x.reduce((a,b)=>a+b,0)/x.length:Infinity;
const wrap=(n:number,p:number)=>((n+p/2)%p+p)%p-p/2;
function signedLag(grid:readonly number[],time:number):number{
 let lo=0,hi=grid.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(grid[mid]!<time)lo=mid+1;else hi=mid;}
 const a=grid[lo-1],b=grid[lo];
 return a===undefined?time-b!:b===undefined?time-a:Math.abs(time-a)<=Math.abs(time-b)?time-a:time-b;
}
const stable=(c:NativeRoleClock)=>refineVerifiedNativeClock({bpm:c.bpm,confidence:c.confidence,durationMs:ms(c.frames),beatGridMs:c.beatGridMs});

/** Preserve the first audible performance exactly. An incoming vocalist
 * alone may wait through an already quiet source restart to re-enter on
 * the same relative pulse phase. No source trim, no new music, no
 * rhythmic-bed gap, no reference-mix input or forced first-entry change. */
export function fitNativeVocalRestart(input:{
 plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];
 quietEdges:{leadingFrames:number;trailingFrames:number};
 /** Isolated vocal attacks corroborated by nearby stable voiced frames. */
 voicedAttacksMs:readonly number[];
}):{plan:NativeRoleClockPlan;evidence:NativeVocalRestartEvidence}|null{
 const {plan,clocks,quietEdges,voicedAttacksMs}=input;
 const voice=plan.roles.find(r=>r.role==="vocals");
 if(!voice||voice.native||voice.passes.length<2||plan.crossPulse||
   plan.roles.some(r=>r.role!=="vocals"&&!r.native))return null;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===voice.sourceId);
 if(!lead||!donor||plan.durationFrames!==lead.frames||voice.preparedSourceFrames!==donor.frames||
   voice.sourceChecksumSha256!==donor.sourceChecksumSha256||voice.stemChecksumSha256!==donor.stemChecksums.vocals)return null;
 const a=stable(lead),b=stable(donor);
 if(!a||!b||Math.abs(b.periodMs*voice.durationRatio/a.periodMs-1)>.015)return null;
 const cycle=ms(voice.preparedOutputFrames),period=a.periodMs,first=voice.passes[0]!;
 if(first.sourceDurationFrames!==voice.preparedSourceFrames||first.durationFrames!==voice.preparedOutputFrames||
   first.sourceOffsetFrame!==0||voice.passes.some((p,i)=>p.sourceOffsetFrame!==0||
      i>0&&p.timelineStartFrame!==voice.passes[i-1]!.timelineStartFrame+voice.passes[i-1]!.durationFrames))return null;
 // If the whole source is already near an integral beat number, do not
 // insert a nearly full extra beat merely to correct a tiny discrepancy.
 const drift=Math.abs(cycle-Math.round(cycle/period)*period);
 const extra=Math.ceil(cycle/period)*period-cycle,gapFrames=frames(extra);
 if(drift<60||extra<60||extra>Math.min(400,period*.8)||
   ms(quietEdges.leadingFrames)<100||ms(quietEdges.trailingFrames)<100||
   ms(quietEdges.leadingFrames+quietEdges.trailingFrames)*voice.durationRatio<extra)return null;
 const origin=ms(first.timelineStartFrame),ratio=voice.durationRatio,leadGrid=lead.beatGridMs,donorGrid=donor.beatGridMs;
 const firstErrors=[0,1].map(half=>{
  const group=donorGrid.filter(t=>(t<ms(donor.frames)/2?0:1)===half&&origin+t*ratio<=leadGrid.at(-1)!);
  const errors=group.map(t=>Math.abs(signedLag(leadGrid,origin+t*ratio)));
  return errors.length>=24&&mean(errors)<=65&&errors.filter(e=>e<=80).length/errors.length>=.70;
 });
 if(!firstErrors.every(Boolean))return null;
 const evidence:NativeVocalRestartEvidence={gapFrames,beatPeriodMs:period,firstPassSourceFrames:first.sourceDurationFrames,passes:[]};
 const passes:NativeRolePass[]=[first];
 const test=(times:readonly number[],limit:number,oldStart:number,newStart:number,minimum:number):PhaseEvidence[]|null=>{
  const events=times.filter(t=>Number.isFinite(t)&&t>=0&&t<limit&&
    origin+t*ratio<=leadGrid.at(-1)!&&ms(newStart)+t*ratio<=leadGrid.at(-1)!);
  const halves=[0,1].map(half=>events.filter(t=>(t<limit/2?0:1)===half));
  if(halves.some(h=>h.length<minimum))return null;
  const stats=halves.map(h=>{
    const errors=h.map(t=>{
      const firstLag=signedLag(leadGrid,origin+t*ratio);
      return {before:Math.abs(wrap(signedLag(leadGrid,ms(oldStart)+t*ratio)-firstLag,period)),
       after:Math.abs(wrap(signedLag(leadGrid,ms(newStart)+t*ratio)-firstLag,period))};
    });
    return {events:h.length,beforeMs:mean(errors.map(e=>e.before)),afterMs:mean(errors.map(e=>e.after)),
      within35:errors.filter(e=>e.after<=35).length/errors.length};
  });
  return stats.every(s=>s.beforeMs>=60&&s.afterMs<=35&&s.beforeMs-s.afterMs>=30&&s.within35>=.65)?stats:null;
 };
 for(let i=1;i<voice.passes.length;i++){
  const old=voice.passes[i]!,prev=passes.at(-1)!;
  const start=prev.timelineStartFrame+prev.durationFrames+gapFrames;
  if(start>=plan.durationFrames)return null; // never remove an entire pre-existing repeat
  const n=Math.min(voice.preparedOutputFrames,plan.durationFrames-start);
  const sourceN=n===voice.preparedOutputFrames?voice.preparedSourceFrames:Math.min(voice.preparedSourceFrames,Math.ceil(n/ratio));
  const map=donorClipTempoMap(ms(sourceN),ms(n),ratio);
  if(!map)return null;
  const limit=ms(sourceN);
  const beats=test(donorGrid,limit,old.timelineStartFrame,start,20),
   accents=test(voicedAttacksMs,limit,old.timelineStartFrame,start,15);
  if(!beats||!accents)return null;
  passes.push({timelineStartFrame:start,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:sourceN,tempoMap:map});
  evidence.passes.push({startFrame:start,gapFrames,beatHalves:beats,vocalHalves:accents});
 }
 if(passes.at(-1)!.timelineStartFrame+passes.at(-1)!.durationFrames!==plan.durationFrames)return null;
 return {plan:{...plan,vocalRestartTiming:evidence,roles:plan.roles.map(r=>r===voice?{...r,passes,restartGapFrames:gapFrames}:r)},evidence};
}
