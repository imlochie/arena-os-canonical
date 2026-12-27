/** Report-only alternative evidence for cross-pulse fits. Measure whether
 * selected-role accents actually follow the source's measured beat grid in
 * every quarter, rather than requiring melody to repeat every 2 or 3 beats.
 * Fit a small phase correction on the first half only; the second is held
 * out. No source choice, tempo change or stem edit occurs here. */
export type SelectedAttack={timestampMs:number;strength:number;confidence:number};
export type GridPhaseReport={offsetMs:number;quarters:{events:number;weight:number;support:number;offGridControl:number}[];supported:boolean};
export function measureSelectedRoleGridPhase({grid,attacks,durationMs}:{
 grid:readonly number[];attacks:readonly SelectedAttack[];durationMs:number;
}):GridPhaseReport|null{
 if(!Number.isFinite(durationMs)||durationMs<45000||grid.length<40||!grid.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=durationMs+2&&(!i||v>grid[i-1]!))||
  (grid.at(-1)!-grid[0]!)/durationMs<.85)return null;
 const slots=grid.flatMap((t,i)=>i<grid.length-1?[{t,step:(grid[i+1]!-t)/2},{t:(t+grid[i+1]!)/2,step:(grid[i+1]!-t)/2}]:[]);
 const step=slots.map(x=>x.step).sort((a,b)=>a-b)[Math.floor(slots.length/2)]!;
 if(!Number.isFinite(step)||step<100||step>800)return null;
 const selected=attacks.filter(a=>Number.isFinite(a.timestampMs)&&a.timestampMs>=grid[0]!&&a.timestampMs<=grid.at(-1)!&&
  Number.isFinite(a.strength)&&a.strength>=.15&&a.strength<=1&&Number.isFinite(a.confidence)&&a.confidence>=.5&&a.confidence<=1);
 const tol=Math.min(35,step*.14);
 const quarter=(q:number,offset:number)=>{
  const xs=selected.filter(x=>x.timestampMs>=q*durationMs/4&&x.timestampMs<(q+1)*durationMs/4);
  let weight=0,hit=0,control=0;
  for(const e of xs){
   const w=e.strength*e.confidence;weight+=w;
   // Binary search in observed grid rather than generating BPM-derived slots.
   function dist(off:number,midpoint:boolean){
    const t=e.timestampMs-off;let lo=0,hi=slots.length;
    while(lo<hi){const m=(lo+hi)>>>1;const s=slots[m]!;if(s.t+(midpoint?s.step/2:0)<t)lo=m+1;else hi=m;}
    return Math.min(...[slots[lo-1],slots[lo]].filter(Boolean).map(s=>Math.abs(s!.t+(midpoint?s!.step/2:0)-t)));
   }
   if(dist(offset,false)<=tol)hit+=w;
   if(dist(offset,true)<=tol)control+=w;
  }
  return {events:xs.length,weight,support:weight?hit/weight:0,offGridControl:weight?control/weight:0};
 };
 const options=Array.from({length:9},(_,i)=>(i-4)*5);
 const best=options.map(offset=>({offset,score:[quarter(0,offset),quarter(1,offset)].reduce((sum,x)=>sum+x.support,0)}))
  .sort((a,b)=>b.score-a.score||Math.abs(a.offset)-Math.abs(b.offset))[0]!;
 const quarters=Array.from({length:4},(_,i)=>quarter(i,best.offset));
 return {offsetMs:best.offset,quarters,supported:quarters.every(q=>q.events>=12&&q.support>=.60&&q.support-q.offGridControl>=.25)};
}
