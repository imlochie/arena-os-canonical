/** Read-only musical subdivision evidence. A role can be syncopated without
 * being late: evaluate several declared rhythmic lattices, not a fixed eighth
 * note grid. Candidate timing is supplied by the independently measured source
 * clock, and detector phase is fitted only on its first half. The midpoint
 * control and held-out quarters prevent a dense lattice from winning by chance.
 * No automatic tempo/entry/pitch decision or source modification occurs here. */
import type { SelectedAttack } from "./native-grid-phase";

export type SubdivisionTiming =
 | {kind:"uniform";durationRatio:number;entryMs:number}
 | {kind:"piecewise";anchors:readonly {sourceMs:number;timelineMs:number}[];nominalRatio:number};
export type SubdivisionQuarter = {events:number;weight:number;support:number;midpointControl:number;meanGridErrorMs:number};
export type SubdivisionReport = {subdivision:2|3|4|6;medianSlotMs:number;toleranceMs:number;detectorOffsetMs:number;quarters:SubdivisionQuarter[];supported:boolean};

function mapper(timing:SubdivisionTiming):((t:number)=>number)|null {
 if(timing.kind==="uniform"){
  if(!Number.isFinite(timing.durationRatio)||timing.durationRatio<.7||timing.durationRatio>1.4||!Number.isFinite(timing.entryMs)||timing.entryMs<0)return null;
  return t=>timing.entryMs+t*timing.durationRatio;
 }
 const a=timing.anchors;
 if(!Number.isFinite(timing.nominalRatio)||timing.nominalRatio<.75||timing.nominalRatio>1.33||a.length<4||a.length>256||
  !a.every((x,i)=>Number.isFinite(x.sourceMs)&&Number.isFinite(x.timelineMs)&&x.sourceMs>=0&&x.timelineMs>=0&&
   (!i||(x.sourceMs>a[i-1]!.sourceMs&&x.timelineMs>a[i-1]!.timelineMs&&Math.abs((x.timelineMs-a[i-1]!.timelineMs)/(x.sourceMs-a[i-1]!.sourceMs)/timing.nominalRatio-1)<=.025))))return null;
 // Diagnostic extrapolation uses the first/last bounded slope. It never
 // inserts, drops or reorders selected events. Rendering remains separate.
 const map=(t:number)=>{let lo=0,hi=a.length;while(lo<hi){const mid=(lo+hi)>>>1;if(a[mid]!.sourceMs<=t)lo=mid+1;else hi=mid;}const i=Math.max(0,Math.min(a.length-2,lo-1)),x=a[i]!,y=a[i+1]!;return x.timelineMs+(t-x.sourceMs)*(y.timelineMs-x.timelineMs)/(y.sourceMs-x.sourceMs)};
 return map(0)>=0?map:null;
}
export function measureMappedSubdivision(input:{grid:readonly number[];attacks:readonly SelectedAttack[];durationMs:number;subdivision:2|3|4|6;timing:SubdivisionTiming}):SubdivisionReport|null {
 const {grid,attacks,durationMs,subdivision,timing}=input, map=mapper(timing);
 if(!map||![2,3,4,6].includes(subdivision)||!Number.isFinite(durationMs)||durationMs<45000||
  grid.length<40||grid.length>5000||!grid.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=durationMs+2&&(!i||v>grid[i-1]!))||
  (grid.at(-1)!-grid[0]!)/durationMs<.85)return null;
 const slots=grid.flatMap((t,i)=>i<grid.length-1?Array.from({length:subdivision},(_,j)=>({t:t+(grid[i+1]!-t)*j/subdivision,step:(grid[i+1]!-t)/subdivision})):[]);
 const ordered=slots.map(x=>x.step).sort((a,b)=>a-b),step=ordered[Math.floor(ordered.length/2)]!;
 if(!Number.isFinite(step)||step<60||step>800||slots.some(s=>Math.abs(s.step/step-1)>.4))return null;
 const tol=Math.min(30,step*.15);
 // Deduplicate detector echoes within 10ms, retain strongest evidence. A
 // repeated attack cannot manufacture confidence by being counted twice.
 const events=attacks.filter(x=>Number.isFinite(x.timestampMs)&&x.timestampMs>=0&&Number.isFinite(x.strength)&&x.strength>=.15&&x.strength<=1&&Number.isFinite(x.confidence)&&x.confidence>=.5&&x.confidence<=1)
  .map(a=>({t:map(a.timestampMs),w:a.strength*a.confidence})).filter(a=>Number.isFinite(a.t)&&a.t>=0&&a.t<durationMs).sort((a,b)=>a.t-b.t);
 const unique:typeof events=[];
 for(const event of events){const last=unique.at(-1);if(last&&event.t-last.t<10){if(event.w>last.w)unique[unique.length-1]=event;}else unique.push(event);}
 const distance=(t:number,midpoint:boolean)=>{let lo=0,hi=slots.length;while(lo<hi){let m=(lo+hi)>>>1;const s=slots[m]!;if(s.t+(midpoint?s.step/2:0)<t)lo=m+1;else hi=m;}return Math.min(...[slots[lo-1],slots[lo]].filter(Boolean).map(s=>Math.abs(s!.t+(midpoint?s!.step/2:0)-t)));};
 const quarter=(q:number,offset:number):SubdivisionQuarter=>{
  let events=0,weight=0,hit=0,control=0,error=0;
  for(const x of unique){if(x.t<q*durationMs/4||x.t>=(q+1)*durationMs/4)continue;const t=x.t-offset;if(t<grid[0]!||t>grid.at(-1)!)continue;
   events++;weight+=x.w;const dist=distance(t,false);error+=dist*x.w;if(dist<=tol)hit+=x.w;if(distance(t,true)<=tol)control+=x.w;}
  return {events,weight,support:weight?hit/weight:0,midpointControl:weight?control/weight:0,meanGridErrorMs:weight?error/weight:step};
 };
 const options=Array.from({length:13},(_,i)=>(i-6)*5).map(offset=>{
  const train=[quarter(0,offset),quarter(1,offset)];return {offset,score:Math.min(...train.map(q=>q.support-q.midpointControl)),error:train.reduce((sum,q)=>sum+q.meanGridErrorMs,0)};});
 options.sort((a,b)=>b.score-a.score||a.error-b.error||Math.abs(a.offset)-Math.abs(b.offset)||a.offset-b.offset);
 const detectorOffsetMs=options[0]!.offset,quarters=Array.from({length:4},(_,q)=>quarter(q,detectorOffsetMs));
 return {subdivision,medianSlotMs:step,toleranceMs:tol,detectorOffsetMs,quarters,
  supported:quarters.every(q=>q.events>=20&&q.support>=.6&&q.support-q.midpointControl>=.25)};
}
