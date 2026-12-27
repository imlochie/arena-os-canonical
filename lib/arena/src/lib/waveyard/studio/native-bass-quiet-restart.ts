import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass} from "./native-lead-role-clock";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {donorClipTempoMap} from "./local-tempo-map";
import {measureNativeSilentEdges,type NativeSilentEdge} from "./native-silent-edge";
type Half={events:number;beforeMs:number;afterMs:number;afterP90Ms:number;within35:number};
type Edge={leadingFrames:number;trailingFrames:number};
export type NativeBassRestartEvidence={
  sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;
  firstPassSourceFrames:number;gapFrames:number;restartFrame:number;beatPeriodMs:number;
  sourceQuiet:Edge;preparedQuiet?:Edge;
  repeat:Record<"beats"|"attacks"|"notes",Half[]>;
};
const ms=(n:number)=>n/44.1,frames=(n:number)=>Math.round(n*44.1);
const mean=(a:number[])=>a.length?a.reduce((s,x)=>s+x,0)/a.length:Infinity;
const wrap=(x:number,p:number)=>((x+p/2)%p+p)%p-p/2;
const safeEdge=(e:Edge|undefined,gap:number,ratio=1)=>!!e&&Number.isSafeInteger(e.leadingFrames)&&Number.isSafeInteger(e.trailingFrames)&&e.leadingFrames>=4410&&e.trailingFrames>=4410&&(e.leadingFrames+e.trailingFrames)*ratio>=gap;
function signedLag(grid:readonly number[],t:number){
 let lo=0,hi=grid.length;while(lo<hi){const m=(lo+hi)>>>1;if(grid[m]!<t)lo=m+1;else hi=m;}
 const a=grid[lo-1],b=grid[lo];return a===undefined?t-b!:b===undefined?t-a:Math.abs(t-a)<=Math.abs(t-b)?t-a:t-b;
}
const finiteHalf=(h:Half,minimum:number)=>Number.isSafeInteger(h.events)&&h.events>=minimum&&
 [h.beforeMs,h.afterMs,h.afterP90Ms,h.within35].every(Number.isFinite)&&h.beforeMs>=75&&h.afterMs>=0&&h.afterMs<=35&&
 h.beforeMs-h.afterMs>=50&&h.afterP90Ms>=0&&h.afterP90Ms<=85&&h.within35>=.65&&h.within35<=1;
/** A single fitted Bass can wait at an already quiet join, instead of changing
 * the tempo/pitch of its complete first pass. Compare the original repeat
 * against observed grid, attack and note starts independently in both halves. */
export function fitNativeBassQuietRestart(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];
 quietEdges:NativeSilentEdge;attacksMs:readonly number[];noteStartsMs:readonly number[]}):NativeRoleClockPlan|null{
 const {plan,clocks,quietEdges,attacksMs,noteStartsMs}=input,donors=plan.roles.filter(r=>!r.native),bass=donors[0];
 if(plan.crossPulse||plan.nativeDeepBacking||plan.nativeBassCycle||plan.bassRestartTiming||plan.nativeBackingRestart||
  plan.nativeMelodicRestart||donors.length!==1||bass?.role!=="bass"||bass.passes.length!==2||bass.restartGapFrames||
  plan.roles.length!==4||plan.roles.some(r=>r!==bass&&(!r.native||r.sourceId!==plan.leadSourceId)))return null;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),src=clocks.find(c=>c.sourceId===bass.sourceId);
 if(!lead||!src||clocks.length!==2||lead.frames!==plan.durationFrames||bass.preparedSourceFrames!==src.frames||
  bass.sourceChecksumSha256!==src.sourceChecksumSha256||bass.stemChecksumSha256!==src.stemChecksums.bass||
  !Number.isFinite(bass.durationRatio)||bass.durationRatio<.75||bass.durationRatio>1.33)return null;
 const a=refineVerifiedNativeClock({...lead,durationMs:ms(lead.frames)}),b=refineVerifiedNativeClock({...src,durationMs:ms(src.frames)});
 if(!a||!b||Math.abs(b.periodMs*bass.durationRatio/a.periodMs-1)>.005)return null;
 const first=bass.passes[0]!,repeat=bass.passes[1]!,cycle=ms(bass.preparedOutputFrames),period=a.periodMs;
 if(first.timelineStartFrame!==bass.entryFrame||first.sourceDurationFrames!==src.frames||first.durationFrames!==bass.preparedOutputFrames||
  first.sourceOffsetFrame!==0||repeat.sourceOffsetFrame!==0||repeat.timelineStartFrame!==first.timelineStartFrame+first.durationFrames||
  repeat.timelineStartFrame+repeat.durationFrames!==plan.durationFrames||repeat.durationFrames<44100*50)return null;
 const extra=Math.ceil(cycle/period)*period-cycle,gap=frames(extra);
 if(extra<60||extra>Math.min(150,period*.35)||gap<=0||!safeEdge(quietEdges,gap,bass.durationRatio)||
  quietEdges.roles.length!==1||quietEdges.roles[0]!.role!=="bass"||quietEdges.roles[0]!.leadingFrames!==quietEdges.leadingFrames||quietEdges.roles[0]!.trailingFrames!==quietEdges.trailingFrames||quietEdges.leadingFrames+quietEdges.trailingFrames>src.frames)return null;
 const ratio=bass.durationRatio,origin=ms(first.timelineStartFrame),start=repeat.timelineStartFrame+gap,length=plan.durationFrames-start;
 if(length<44100*50||length>=bass.preparedOutputFrames)return null;
 const sourceN=Math.min(src.frames,Math.ceil(length/ratio));
 const map=donorClipTempoMap(ms(sourceN),ms(length),ratio);if(!map)return null;
 const firstGood=[0,1].every(h=>{
  const errors=src.beatGridMs.filter(t=>t>=h*ms(src.frames)/2&&t<(h+1)*ms(src.frames)/2&&origin+t*ratio<=lead.beatGridMs.at(-1)!).map(t=>Math.abs(signedLag(lead.beatGridMs,origin+t*ratio)));
  return errors.length>=24&&mean(errors)<=65&&errors.filter(e=>e<=80).length/errors.length>=.7;
 });
 if(!firstGood)return null;
 const limit=ms(sourceN);
 const score=(times:readonly number[],minimum:number)=>[0,1].map(h=>{
  const permitted=times.filter(t=>Number.isFinite(t)&&t>=h*limit/2&&t<(h+1)*limit/2&&ms(start)+t*ratio<=lead.beatGridMs.at(-1)!)
   .sort((x,y)=>x-y).filter((t,i,v)=>!i||t-v[i-1]!>=10);
  const rows=permitted.map(t=>{const prior=signedLag(lead.beatGridMs,origin+t*ratio);
   return {before:Math.abs(wrap(signedLag(lead.beatGridMs,ms(repeat.timelineStartFrame)+t*ratio)-prior,period)),
    after:Math.abs(wrap(signedLag(lead.beatGridMs,ms(start)+t*ratio)-prior,period))};});
  const sorted=rows.map(r=>r.after).sort((x,y)=>x-y);
  return {events:rows.length,beforeMs:mean(rows.map(r=>r.before)),afterMs:mean(sorted),afterP90Ms:sorted[Math.ceil(sorted.length*.9)-1]??Infinity,within35:sorted.filter(v=>v<=35).length/Math.max(1,sorted.length)};
 }).filter(h=>finiteHalf(h,minimum));
 const scores={beats:score(src.beatGridMs,20),attacks:score(attacksMs,40),notes:score(noteStartsMs,20)};
 if(Object.values(scores).some(v=>v.length!==2))return null;
 const evidence:NativeBassRestartEvidence={sourceId:bass.sourceId,sourceChecksumSha256:bass.sourceChecksumSha256,
  stemChecksumSha256:bass.stemChecksumSha256,firstPassSourceFrames:src.frames,gapFrames:gap,restartFrame:start,beatPeriodMs:period,
  sourceQuiet:{leadingFrames:quietEdges.leadingFrames,trailingFrames:quietEdges.trailingFrames},repeat:scores};
 const passes:NativeRolePass[]=[first,{timelineStartFrame:start,durationFrames:length,sourceOffsetFrame:0,sourceDurationFrames:sourceN,tempoMap:map}];
 return {...plan,bassRestartTiming:evidence,roles:plan.roles.map(r=>r===bass?{...r,restartGapFrames:gap,passes}:r)};
}
/** Confirm the real prepared waveform still has quiet protected edges. */
export function confirmPreparedBassQuietRestart(plan:NativeRoleClockPlan,prepared:Float32Array,protectedMs:readonly number[]):NativeRoleClockPlan|null{
 const e=plan.bassRestartTiming,b=plan.roles.find(r=>r.role==="bass");if(!e||!b||prepared.length!==b.preparedOutputFrames*2)return null;
 const quiet=measureNativeSilentEdges([{role:"bass",pcm:prepared,protectedMs}]);
 if(!safeEdge(quiet??undefined,e.gapFrames))return null;
 const result={...plan,bassRestartTiming:{...e,preparedQuiet:{leadingFrames:quiet!.leadingFrames,trailingFrames:quiet!.trailingFrames}}};
 return validateNativeBassQuietRestartPlan(result)?result:null;
}
/** The persisted plan may only give the one incoming Bass an explicit gap
 * when the original full pass and every other role stay on their clocks. */
export function validateNativeBassQuietRestartPlan(plan:NativeRoleClockPlan){
 const e=plan.bassRestartTiming,b=plan.roles.find(r=>r.role==="bass"),donors=plan.roles.filter(r=>!r.native);
 if(!e||!b||b.native||b.renderMode||donors.length!==1||plan.roles.length!==4||plan.nativeDeepBacking||plan.crossPulse||plan.nativeBassCycle||
  plan.nativeBackingRestart||plan.nativeMelodicRestart||plan.roles.some(r=>r!==b&&(r.sourceId!==plan.leadSourceId||!r.native||r.restartGapFrames!==undefined))||
  b.sourceId!==e.sourceId||b.sourceChecksumSha256!==e.sourceChecksumSha256||b.stemChecksumSha256!==e.stemChecksumSha256||
  !Number.isFinite(b.durationRatio)||b.durationRatio<.75||b.durationRatio>1.33||b.preparedOutputFrames!==Math.round(b.preparedSourceFrames*b.durationRatio)||
  e.firstPassSourceFrames!==b.preparedSourceFrames||!Number.isSafeInteger(e.gapFrames)||e.gapFrames<2646||e.gapFrames>6615||
  b.restartGapFrames!==e.gapFrames||!Number.isFinite(e.beatPeriodMs)||e.beatPeriodMs<250||e.beatPeriodMs>1500||
  ms(e.gapFrames)>e.beatPeriodMs*.35+.01||!safeEdge(e.sourceQuiet,e.gapFrames,b.durationRatio)||!safeEdge(e.preparedQuiet,e.gapFrames)||
  e.sourceQuiet.leadingFrames+e.sourceQuiet.trailingFrames>b.preparedSourceFrames||e.preparedQuiet!.leadingFrames+e.preparedQuiet!.trailingFrames>b.preparedOutputFrames||
  !e.repeat||!Object.entries({beats:20,attacks:40,notes:20}).every(([key,min])=>{const v=e.repeat[key as keyof typeof e.repeat];return Array.isArray(v)&&v.length===2&&v.every(h=>finiteHalf(h,min));})||b.passes.length!==2)return false;
 const f=b.passes[0]!,r=b.passes[1]!;
 const exactMap=(p:NativeRolePass)=>{
  const expected=donorClipTempoMap(ms(p.sourceDurationFrames),ms(p.durationFrames),b.durationRatio);
  const actual=p.tempoMap;
  return !!expected&&!!actual&&actual.entryShiftMs===0&&actual.points.length===expected.points.length&&actual.points.every((q,i)=>
   Number.isFinite(q.sourceMs)&&Number.isFinite(q.outputMs)&&Math.abs(q.sourceMs-expected.points[i]!.sourceMs)<1e-6&&Math.abs(q.outputMs-expected.points[i]!.outputMs)<1e-6);
 };
 return exactMap(f)&&exactMap(r)&&f.timelineStartFrame===b.entryFrame&&f.sourceOffsetFrame===0&&f.sourceDurationFrames===b.preparedSourceFrames&&f.durationFrames===b.preparedOutputFrames&&
  r.timelineStartFrame===e.restartFrame&&r.timelineStartFrame===f.timelineStartFrame+f.durationFrames+e.gapFrames&&r.sourceOffsetFrame===0&&
  r.durationFrames>=44100*50&&r.timelineStartFrame+r.durationFrames===plan.durationFrames&&r.durationFrames<b.preparedOutputFrames&&
  r.sourceDurationFrames===Math.min(b.preparedSourceFrames,Math.ceil(r.durationFrames/b.durationRatio))&&
  plan.roles.filter(r=>r.native).every(r=>r.entryFrame===0&&r.durationRatio===1&&r.pitchSemitones===0&&r.passes.length===1&&r.preparedSourceFrames===plan.durationFrames);
}
