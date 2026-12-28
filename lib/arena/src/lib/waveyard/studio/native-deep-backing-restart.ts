import {prepareWholeRoleSource} from "./local-tempo-map";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

export type NativeDeepBackingRestart={gapFrames:number;restartFrame:number;halves:{events:number;beforeMs:number;afterMs:number;within80:number}[]};
const ms=(frames:number)=>frames/44.1;
function nearest(grid:readonly number[],t:number){
 let lo=0,hi=grid.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(grid[mid]!<t)lo=mid+1;else hi=mid;}
 return Math.min(lo?Math.abs(t-grid[lo-1]!):Infinity,lo<grid.length?Math.abs(t-grid[lo]!):Infinity);
}
/** No source is removed. Require both existing edges of EVERY selected lane
 * to be independently below conservative absolute thresholds in every 10ms
 * window; a quiet guitar/piano lane is not assumed absent. */
export function quietDeepBackingJoin(pcm:Float32Array){
 const edge=8820,hop=441;
 if(pcm.length<edge*4||pcm.length%2)return false;
 for(const from of [0,pcm.length/2-edge])for(let start=from;start<from+edge;start+=hop){
  let sum=0,peak=0;
  for(let i=start*2;i<(start+hop)*2;i++){const v=pcm[i]!;if(!Number.isFinite(v))return false;sum+=v*v;peak=Math.max(peak,Math.abs(v));}
  if(peak>10**(-60/20)||Math.sqrt(sum/(hop*2))>10**(-75/20))return false;
 }
 return true;
}
/** A better beat-grid score is not permission to drop the entire backing
 * under an active singer. Inspect both the original donor and the exact
 * prepared vocal across the proposed gap, including a 50ms guard either
 * side. Measure channels independently; opposite-polarity attacks matter.
 * The final pitch/render transform must be checked again if it changes. */
export function verifyDeepVocalRestartGap(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):boolean{
 const gap=plan.nativeBackingRestart,voice=plan.roles.find(r=>r.role==="vocals"&&!r.native),pass=voice?.passes[0];
 if(!gap||!voice||!pass||voice.passes.length!==1||pass.sourceOffsetFrame!==0||pass.sourceDurationFrames!==voice.preparedSourceFrames||
   pass.timelineStartFrame!==voice.entryFrame||pass.durationFrames!==voice.preparedOutputFrames||
   !Number.isSafeInteger(gap.gapFrames)||gap.gapFrames<2646||gap.gapFrames>8820||!Number.isSafeInteger(gap.restartFrame)||
   !Number.isFinite(voice.durationRatio)||voice.durationRatio<=0)return false;
 const witnesses=selected.filter(s=>s.role==="vocals"&&s.sourceId===voice.sourceId);
 const witness=witnesses[0];
 if(witnesses.length!==1||!witness||witness.sourceChecksumSha256!==voice.sourceChecksumSha256||
   witness.stemChecksumSha256!==voice.stemChecksumSha256||witness.sampleRate!==44100||witness.pcm.length!==voice.preparedSourceFrames*2)return false;
 const margin=2205,from=gap.restartFrame-gap.gapFrames-voice.entryFrame-margin,to=gap.restartFrame-voice.entryFrame+margin;
 const sourceFrom=Math.floor(from/voice.durationRatio),sourceTo=Math.ceil(to/voice.durationRatio);
 const quiet=(pcm:Float32Array,a:number,b:number)=>{
  if(a<0||b>pcm.length/2||b<=a)return false;
  for(let at=a;at<b;at+=441){const end=Math.min(b,at+441);let l=0,r=0,peak=0;
   for(let i=at;i<end;i++){const x=pcm[i*2]!,y=pcm[i*2+1]!;if(!Number.isFinite(x)||!Number.isFinite(y))return false;l+=x*x;r+=y*y;peak=Math.max(peak,Math.abs(x),Math.abs(y));}
   if(peak>10**(-35/20)||Math.sqrt(Math.max(l,r)/(end-at))>10**(-48/20))return false;
  }return true;
 };
 if(!quiet(witness.pcm,sourceFrom,sourceTo))return false;
 try{
  const prepared=prepareWholeRoleSource(witness.pcm,voice.durationRatio,voice.pitchSemitones,voice.renderMode,voice.warpPoints);
  return prepared.length===voice.preparedOutputFrames*2&&quiet(prepared,from,to);
 }catch{return false;}
}

/** One bounded restart only. Preserve the vocal, every complete native
 * backing pass and the arrangement length. Compare actual source-grid
 * observations in both halves of the repeated portion before deciding. */
export function fitNativeDeepBackingRestart(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 if(!plan.nativeDeepBacking||plan.nativeBackingRestart||plan.crossPulse)return plan;
 const voice=plan.roles.find(r=>r.role==="vocals"),bed=plan.roles.filter(r=>r.native);
 if(!voice||voice.native||voice.passes.length!==1||bed.length!==5||bed.some(r=>r.role==="vocals"||r.passes.length!==2)||voice.passes[0]!.sourceDurationFrames!==voice.preparedSourceFrames)return plan;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===voice.sourceId);
 if(!lead||!donor||voice.sourceChecksumSha256!==donor.sourceChecksumSha256||voice.stemChecksumSha256!==donor.stemChecksums.vocals)return plan;
 const clock=refineVerifiedNativeClock({...lead,durationMs:ms(lead.frames)});
 if(!clock||donor.confidence<.7||!donor.beatGridMs.every((t,i)=>Number.isFinite(t)&&t>=0&&t<=ms(donor.frames)+2&&(!i||t>donor.beatGridMs[i-1]!)))return plan;
 const cycle=ms(lead.frames),extra=Math.ceil(cycle/clock.periodMs)*clock.periodMs-cycle,gapFrames=Math.round(extra*44.1);
 if(extra<60||extra>Math.min(200,clock.periodMs*.45)||plan.durationFrames<=lead.frames+gapFrames)return plan;
 const repeat=plan.durationFrames-lead.frames;
 if(repeat>lead.frames||repeat-gapFrames<44100*25)return plan;
 if(bed.some(r=>{
  const source=selected.filter(s=>s.role===r.role&&s.sourceId===lead.sourceId);
  return r.sourceId!==lead.sourceId||r.sourceChecksumSha256!==lead.sourceChecksumSha256||r.stemChecksumSha256!==lead.stemChecksums[r.role]||r.preparedSourceFrames!==lead.frames||
   r.passes[0]!.timelineStartFrame!==0||r.passes[0]!.durationFrames!==lead.frames||r.passes[1]!.timelineStartFrame!==lead.frames||
   source.length!==1||source[0]!.sourceChecksumSha256!==r.sourceChecksumSha256||source[0]!.stemChecksumSha256!==r.stemChecksumSha256||source[0]!.sampleRate!==44100||
   source[0]!.pcm.length!==lead.frames*2||!quietDeepBackingJoin(source[0]!.pcm);
 }))return plan;
 const times=donor.beatGridMs.map(t=>ms(voice.entryFrame)+t*voice.durationRatio);
 const halves=[0,1].map(h=>{
  const lo=cycle+ms(repeat)*h/2+5000,hi=cycle+ms(repeat)*(h+1)/2-1000;
  const rows=times.filter(t=>t>=lo&&t<hi&&t-cycle-ms(gapFrames)>=lead.beatGridMs[0]!&&t-cycle<=lead.beatGridMs.at(-1)!);
  const before=rows.map(t=>nearest(lead.beatGridMs,t-cycle)),after=rows.map(t=>nearest(lead.beatGridMs,t-cycle-ms(gapFrames)));
  return {events:rows.length,beforeMs:before.reduce((s,x)=>s+x,0)/Math.max(1,rows.length),afterMs:after.reduce((s,x)=>s+x,0)/Math.max(1,rows.length),within80:after.filter(x=>x<=80).length/Math.max(1,rows.length)};
 });
 if(!halves.every(h=>h.events>=20&&h.beforeMs-h.afterMs>=25&&h.afterMs<=55&&h.within80>=.8))return plan;
 const start=lead.frames+gapFrames,n=plan.durationFrames-start;
 const candidate={...plan,nativeBackingRestart:{gapFrames,restartFrame:start,halves},roles:plan.roles.map(r=>r.native?{...r,nativeBackingRestartGapFrames:gapFrames,passes:[r.passes[0]!,{timelineStartFrame:start,durationFrames:n,sourceDurationFrames:n,sourceOffsetFrame:0,tempoMap:null}]}:r)};
 return verifyDeepVocalRestartGap(candidate,selected)?candidate:plan;
}
