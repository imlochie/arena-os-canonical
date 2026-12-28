import {measureDraftLocalClockSupport} from "./draft-local-clock-support";
import type {SelectedAttack} from "./native-grid-phase";

/** A pause extension moves every later word. Density alone is not evidence
 * that the resulting pickup is in the pocket. Compare source-relative beat
 * fractions on independently observed drum clocks, not nearest-grid vocals. */
export type DeliveryPauseClocks={
 donorGrid:readonly number[];leadGrid:readonly number[];
 donorDrums:readonly SelectedAttack[];leadDrums:readonly SelectedAttack[];
};
export type DeliveryPausePhaseQuarter={events:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
export type DeliveryPausePhaseProof={extraMs:number;ordinalOffset:number;donorPhaseOffsetMs:number;leadPhaseOffsetMs:number;beats:DeliveryPausePhaseQuarter[];attacks:DeliveryPausePhaseQuarter[]};
const median=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]!;
const stats=(a:number[],b:number[]):DeliveryPausePhaseQuarter=>{
 const mean=(x:number[])=>x.reduce((s,v)=>s+v,0)/x.length;
 const p90=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor((x.length-1)*.9)]!;
 return {events:a.length,beforeMeanMs:mean(a),afterMeanMs:mean(b),beforeP90Ms:p90(a),afterP90Ms:p90(b)};
};
function phase(grid:readonly number[],t:number):number|null{
 if(!Number.isFinite(t)||t<grid[0]!||t>grid.at(-1)!)return null;
 let lo=0,hi=grid.length-1;while(hi-lo>1){const i=(lo+hi)>>>1;if(grid[i]!<=t)lo=i;else hi=i;}
 return lo+(t-grid[lo]!)/(grid[hi]!-grid[lo]!);
}
function time(grid:readonly number[],index:number):number|null{
 if(!Number.isFinite(index)||index<0||index>grid.length-1)return null;
 const i=Math.floor(index);return grid[i]!+(index-i)*((grid[i+1]??grid[i]!)-grid[i]!);
}
function validGrid(g:readonly number[]){
 if(g.length<32||g.length>10000||g.some((t,i)=>!Number.isFinite(t)||t<0||(i>0&&t<=g[i-1]!)))return false;
 const steps=g.slice(1).map((t,i)=>t-g[i]!);const p=median(steps);
 return p>=250&&p<=1500&&steps.every(s=>s>=p*.6&&s<=p*1.5);
}
/** Select on early/alternating beat observations; evaluate the same integer
 * beat ordinals and the original offbeat vocal attacks in every later
 * quarter. No beat wrapping, ordinal hopping, or learning from a held-out
 * failure. A candidate cannot improve the pickup by spoiling a later verse.
 * The caller has already verified exact selected stem identity. */
export function chooseDeliveryPausePhase(input:{
 clocks:DeliveryPauseClocks;cutMs:number;sourceEndMs:number;mapSourceMs:(ms:number)=>number;
 voiceAttacksMs:readonly number[];maximumExtraMs:number;minimumExtraMs?:number;
}):DeliveryPausePhaseProof|null{
 const {clocks:c,cutMs,sourceEndMs,mapSourceMs,voiceAttacksMs,maximumExtraMs,minimumExtraMs=10}=input;
 if(!validGrid(c.donorGrid)||!validGrid(c.leadGrid)||!Number.isFinite(cutMs)||cutMs<16000||sourceEndMs-cutMs<16000||
 !Number.isSafeInteger(maximumExtraMs)||maximumExtraMs<10||maximumExtraMs>70||!Number.isSafeInteger(minimumExtraMs)||minimumExtraMs<10||minimumExtraMs>maximumExtraMs||
 !voiceAttacksMs.length||voiceAttacksMs.some((t,i)=>!Number.isFinite(t)||t<0||t>sourceEndMs||(i>0&&t<=voiceAttacksMs[i-1]!)))return null;
 // The pre-cut region establishes the correspondence. A separate measured
 // clock witness covers the complete suffix, including the last pickup.
 const sourceStart=cutMs-16000,leadStart=mapSourceMs(sourceStart),leadEnd=mapSourceMs(sourceEndMs)+maximumExtraMs;
 const sourceClock=measureDraftLocalClockSupport({grid:c.donorGrid,attacks:c.donorDrums,startMs:sourceStart,endMs:sourceEndMs});
 const leadClock=measureDraftLocalClockSupport({grid:c.leadGrid,attacks:c.leadDrums,startMs:leadStart,endMs:leadEnd});
 if(!sourceClock?.verified||!leadClock?.verified)return null;
 const donor=c.donorGrid.map(t=>t+sourceClock.phaseOffsetMs),lead=c.leadGrid.map(t=>t+leadClock.phaseOffsetMs);
 const pre=donor.flatMap((t,i)=>{
  if(t<sourceStart||t>=cutMs-250)return [];
  const p=phase(lead,mapSourceMs(t));return p===null?[]:[{i,offset:p-i}];
 });
 if(pre.length<16)return null;
 const anchor=median(pre.map(x=>x.offset)),ordinal=Math.round(anchor);
 // A different half/double-time interpretation needs independent mapping;
 // never let a nearest grid point switch the intended beat under a word.
 if(Math.abs(anchor-ordinal)>.13||pre.filter(x=>Math.abs(x.offset-ordinal)<=.15).length<.9*pre.length)return null;
 const sourceBeats=donor.filter(t=>t>=cutMs+150&&t<sourceEndMs);
 const width=(sourceEndMs-cutMs)/4;
 // Include the same source events in the before and after denominator.
 const errors=(times:readonly number[])=>times.flatMap(t=>{
  if(t<cutMs+150||t>=sourceEndMs)return [];
  const p=phase(donor,t),actual=mapSourceMs(t),expected=p===null?null:time(lead,p+ordinal);
  return [{q:Math.min(3,Math.floor((t-cutMs)/width)),before:expected===null||!Number.isFinite(actual)?null:actual-expected}];
 });
 const beats=errors(sourceBeats),voice=errors(voiceAttacksMs);
 if([...beats,...voice].some(x=>x.before===null))return null;
 const groups=(rows:typeof beats)=>Array.from({length:4},(_,q)=>rows.filter(x=>x.q===q).map(x=>x.before!));
 const b=groups(beats),v=groups(voice);
 if(b.some(x=>x.length<6)||v.some(x=>x.length<5))return null;
 // Find the shift from training beats, bounded by the measured rest budget.
 // Score every candidate on exactly these same rows, not on moving windows.
 const train=[...b[0]!,...b[2]!],options=Array.from({length:maximumExtraMs-minimumExtraMs+1},(_,j)=>j+minimumExtraMs);
 const loss=(shift:number)=>train.reduce((s,e)=>s+Math.abs(e+shift),0);
 options.sort((a,b)=>loss(a)-loss(b)||a-b);const extraMs=options[0]!;
 const make=(g:number[][])=>g.map(x=>stats(x.map(Math.abs),x.map(e=>Math.abs(e+extraMs))));
 const beatScores=make(b),attackScores=make(v);
 // An average over an entire quarter can hide the very pickup that the
 // listener wanted fixed. Protect the first few individual events too.
 const immediate=(xs:typeof beats)=>xs.slice(0,4).every(x=>Math.abs(x.before!+extraMs)<=Math.abs(x.before!)+5&&Math.abs(x.before!+extraMs)<=55);
 if(!immediate(beats)||!immediate(voice))return null;
 const accept=(qs:DeliveryPausePhaseQuarter[])=>qs.every(x=>x.afterMeanMs<=x.beforeMeanMs+2&&x.afterP90Ms<=x.beforeP90Ms+3&&x.afterMeanMs<=45&&x.afterP90Ms<=80)&&
  [1,3].every(i=>qs[i]!.beforeMeanMs-qs[i]!.afterMeanMs>=8)&&qs[0]!.beforeMeanMs-qs[0]!.afterMeanMs>=8;
 if(!accept(beatScores)||!accept(attackScores))return null;
 return {extraMs,ordinalOffset:ordinal,donorPhaseOffsetMs:sourceClock.phaseOffsetMs,leadPhaseOffsetMs:leadClock.phaseOffsetMs,beats:beatScores,attacks:attackScores};
}

/** Do not split a strong stereo-only vocal or a quiet average containing a
 * consonant. Check every 10ms block on both channels, including peaks. */
export function verifiedStereoVocalCut(pcm:Float32Array,cutMs:number,sampleRate=44100):boolean{
 const cut=Math.round(cutMs*sampleRate/1000),radius=Math.round(sampleRate*.05),cell=Math.round(sampleRate*.01);
 if(!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||pcm.length%2||!Number.isFinite(cutMs)||cut-radius<0||cut+radius>pcm.length/2)return false;
 for(let a=cut-radius;a<cut+radius;a+=cell){const b=Math.min(a+cell,cut+radius);let l=0,r=0,peak=0;
  for(let i=a;i<b;i++){const x=pcm[2*i]!,y=pcm[2*i+1]!;if(!Number.isFinite(x)||!Number.isFinite(y))return false;l+=x*x;r+=y*y;peak=Math.max(peak,Math.abs(x),Math.abs(y));}
  if(Math.sqrt(Math.max(l,r)/(b-a))>10**(-45/20)||peak>10**(-35/20))return false;
 }
 return true;
}

import type {VocalTimingObservation} from "./native-vocal-source-timing";
/** Recheck the actual prepared source attacks, not the planner's idealized
 * offsets. Every quarter uses only the same source-selected observations.
 * Missing or ambiguous output events remain in the coverage denominator. */
export function verifyRenderedDeliveryPausePhase(input:{
 clocks:DeliveryPauseClocks;proof:DeliveryPausePhaseProof;cutMs:number;sourceEndMs:number;timelineStartMs:number;
 baseline:readonly VocalTimingObservation[];candidate:readonly VocalTimingObservation[];sampleRate:number;
}):DeliveryPausePhaseQuarter[]|null{
 const {clocks,proof,cutMs,sourceEndMs,timelineStartMs,baseline,candidate,sampleRate}=input;
 if(!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000)return null;
 const donor=clocks.donorGrid.map(t=>t+proof.donorPhaseOffsetMs),lead=clocks.leadGrid.map(t=>t+proof.leadPhaseOffsetMs),width=(sourceEndMs-cutMs)/4;
 if(width<=0||!validGrid(clocks.donorGrid)||!validGrid(clocks.leadGrid))return null;
 const byFrame=new Map(candidate.map(x=>[x.sourceFrame,x]));
 const rows=Array.from({length:4},()=>({eligible:0,before:[] as number[],after:[] as number[]}));
 let pickup=0;
 const ms=(frames:number)=>frames/sampleRate*1000;
 for(const a of baseline){
  const t=ms(a.sourceFrame);if(a.kind!=="attack"||t<cutMs+150||t>=sourceEndMs)continue;
  const q=rows[Math.min(3,Math.floor((t-cutMs)/width))]!;q.eligible++;
  const b=byFrame.get(a.sourceFrame);
  if(!b||a.status!=="matched"||b.status!=="matched"||a.lagMs===null||b.lagMs===null){
   if(pickup<4)return null;
   continue;
  }
  const p=phase(donor,t),expected=p===null?null:time(lead,p+proof.ordinalOffset);
  if(expected===null)return null;
  const x=Math.abs(timelineStartMs+ms(a.expectedOutputFrame)+a.lagMs-expected),y=Math.abs(timelineStartMs+ms(b.expectedOutputFrame)+b.lagMs-expected);
  if(pickup++<4&&(y>x+7||y>55))return null;
  if(y>Math.max(30,x+7)||y>90)return null;
  q.before.push(x);q.after.push(y);
 }
 if(rows.some(x=>x.before.length<5||x.before.length<.8*x.eligible))return null;
 const scores=rows.map(x=>stats(x.before,x.after));
 return scores.every(x=>x.afterMeanMs<=x.beforeMeanMs+3&&x.afterP90Ms<=x.beforeP90Ms+5&&x.afterMeanMs<=50&&x.afterP90Ms<=90)&&
 [0,1,3].every(i=>scores[i]!.beforeMeanMs-scores[i]!.afterMeanMs>=8)?scores:null;
}
