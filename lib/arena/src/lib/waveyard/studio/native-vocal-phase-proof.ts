import type { NativeRoleClock,NativeRoleClockPlan,NativeRolePass } from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
type Quarter = { events:number; beforeMeanMs:number; afterMeanMs:number; beforeP90Ms:number; afterP90Ms:number };
export type NativeVocalPhaseProof = { passes:{beats:Quarter[];attacks:Quarter[]}[] };
const ms=(n:number)=>n/44.1;
const wrap=(n:number,p:number)=>((n+p/2)%p+p)%p-p/2;
function lag(g:readonly number[],t:number):number|null {
 // Never extrapolate the verified pulse beyond the measured source.
 if(t<g[0]!||t>g.at(-1)!)return null;
 let lo=0,hi=g.length;
 while(lo<hi){const m=(lo+hi)>>>1;if(g[m]!<t)lo=m+1;else hi=m;}
 const a=g[lo-1],b=g[lo];
 return a===undefined?t-b!:b===undefined?t-a:Math.abs(t-a)<=Math.abs(t-b)?t-a:t-b;
}
function same(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}
const stats=(a:number[],b:number[]):Quarter=>{
 const mean=(v:number[])=>v.reduce((x,y)=>x+y,0)/v.length;
 const p90=(v:number[])=>[...v].sort((x,y)=>x-y)[Math.floor(v.length*.9)]!;
 return {events:a.length,beforeMeanMs:mean(a),afterMeanMs:mean(b),beforeP90Ms:p90(a),afterP90Ms:p90(b)};
};
/** Comparative phase evidence for an incoming vocalist, measured on every
 * saved native backing pass. This does not choose a phrase, edit audio, or
 * change the source clock. Compare the SAME source events on both timelines.
 * Vocal attacks are scored relative to their original beat phase (including
 * pickups and syncopation), never forced to land on the nearest beat.
 * A candidate that loses any protected vocal event or fails a quarter abstains.
 */
export function verifyNativeVocalPhase(input:{
 baseline:NativeRoleClockPlan; candidate:NativeRoleClockPlan;
 clocks:readonly NativeRoleClock[]; voicedAttacksMs:readonly number[];
 protectedVocalMs:readonly number[];
}):NativeVocalPhaseProof|null {
 const {baseline:a,candidate:b,clocks,voicedAttacksMs,protectedVocalMs}=input;
 if(a.leadSourceId!==b.leadSourceId||a.durationFrames!==b.durationFrames||a.crossPulse||b.crossPulse||!a.clockRefinement||!same(a.clockRefinement,b.clockRefinement))return null;
 const av=a.roles.find(r=>r.role==="vocals"),bv=b.roles.find(r=>r.role==="vocals"),bed=a.roles.find(r=>r.role==="drums");
 if(!av||!bv||av.native||bv.native||!bed||!bed.native||a.roles.some(r=>r.role!=="vocals"&&!r.native)||!same(a.roles.filter(r=>r.role!=="vocals"),b.roles.filter(r=>r.role!=="vocals")))return null;
 const lead=clocks.find(c=>c.sourceId===a.leadSourceId),donor=clocks.find(c=>c.sourceId===av.sourceId);
 if(!lead||!donor||lead.confidence<.7||donor.confidence<.7||lead.sourceChecksumSha256!==bed.sourceChecksumSha256||lead.stemChecksums.drums!==bed.stemChecksumSha256||bed.preparedSourceFrames!==lead.frames||donor.sourceChecksumSha256!==av.sourceChecksumSha256||donor.stemChecksums.vocals!==av.stemChecksumSha256||donor.frames!==av.preparedSourceFrames)return null;
 if(!same({...av,entryFrame:0,restartGapFrames:0,passes:[]},{...bv,entryFrame:0,restartGapFrames:0,passes:[]})||av.passes.length!==bv.passes.length||!av.passes.length)return null;
 const ratio=av.durationRatio,period=a.clockRefinement.lead.periodMs;
 if(!Number.isFinite(ratio)||ratio<=0||!Number.isFinite(period)||period<=0||Math.abs(a.clockRefinement.durationRatio-ratio)>1e-9||Math.abs(a.clockRefinement.donor.periodMs*ratio/period-1)>.015)return null;
 const grids=[lead.beatGridMs,donor.beatGridMs];
 if(grids.some(g=>g.length<9||g.some((t,i)=>!Number.isFinite(t)||t<0||(i>0&&t<=g[i-1]!))))return null;
 if(!voicedAttacksMs.length||!protectedVocalMs.length||[...voicedAttacksMs,...protectedVocalMs].some(t=>!Number.isFinite(t)||t<0||t>=ms(donor.frames)))return null;
 const complete=(p:NativeRolePass)=>p.sourceDurationFrames===donor.frames&&p.durationFrames===av.preparedOutputFrames;
 if(!complete(av.passes[0]!)||!complete(bv.passes[0]!))return null;
 const nativeLag=(t:number):number|null=>{
   const p=bed.passes.find(p=>t>=ms(p.timelineStartFrame)&&t<ms(p.timelineStartFrame+p.durationFrames));
   return p?lag(lead.beatGridMs,t-ms(p.timelineStartFrame-p.sourceOffsetFrame)):null;
 };
 const output:NativeVocalPhaseProof={passes:[]};
 for(let i=0;i<av.passes.length;i++){
  const p=av.passes[i]!,q=bv.passes[i]!;
  if(p.sourceOffsetFrame!==0||q.sourceOffsetFrame!==0||!p.tempoMap||!q.tempoMap||p.durationFrames<=0||q.durationFrames<=0||
     p.timelineStartFrame<0||q.timelineStartFrame<0||p.timelineStartFrame+p.durationFrames>a.durationFrames||q.timelineStartFrame+q.durationFrames>b.durationFrames||
     (i<av.passes.length-1&&(!complete(p)||!complete(q)))||
     (i>0&&(p.timelineStartFrame<av.passes[i-1]!.timelineStartFrame+av.passes[i-1]!.durationFrames||q.timelineStartFrame<bv.passes[i-1]!.timelineStartFrame+bv.passes[i-1]!.durationFrames)))return null;
  if(![p,q].every(x=>Number.isSafeInteger(x.sourceDurationFrames)&&x.sourceDurationFrames>0&&x.sourceDurationFrames<=donor.frames&&[x.timelineStartFrame,x.durationFrames].every(Number.isSafeInteger)&&same(x.tempoMap,donorClipTempoMap(ms(x.sourceDurationFrames),ms(x.durationFrames),ratio))))return null;
  const oldEnd=ms(p.sourceDurationFrames),newEnd=ms(q.sourceDurationFrames),end=Math.min(oldEnd,newEnd);
  // Different final partial lengths cannot silently discard (or introduce) a
  // protected onset/voiced frame. Audio-tail silence must be checked upstream.
  if(protectedVocalMs.some(t=>t>=end&&t<Math.max(oldEnd,newEnd)))return null;
  const score=(times:readonly number[],minimum:number):Quarter[]|null=>{
   const results:Quarter[]=[];
   for(let j=0;j<4;j++){
    const before:number[]=[],after:number[]=[];
    for(const t of times){
     if(t<end*j/4||t>=end*(j+1)/4)continue;
     const original=lag(donor.beatGridMs,t),old=nativeLag(ms(p.timelineStartFrame)+t*ratio),next=nativeLag(ms(q.timelineStartFrame)+t*ratio);
     if(original===null||old===null||next===null)return null;
     before.push(Math.abs(wrap(old-original*ratio,period)));
     after.push(Math.abs(wrap(next-original*ratio,period)));
    }
    if(before.length<minimum)return null;
    const s=stats(before,after);
    // Every quarter must be reasonable and not regress; a genuine correction
    // must improve materially in at least one quarter of each pass.
    if(s.afterMeanMs>65||s.afterP90Ms>110||s.afterMeanMs>s.beforeMeanMs+3||s.afterP90Ms>s.beforeP90Ms+5)return null;
    results.push(s);
   }
   return results.some(s=>s.beforeMeanMs-s.afterMeanMs>=25)?results:null;
  };
  const beats=score(donor.beatGridMs,12),attacks=score(voicedAttacksMs,8);
  if(!beats||!attacks)return null;
  output.passes.push({beats,attacks});
 }
 return output;
}
