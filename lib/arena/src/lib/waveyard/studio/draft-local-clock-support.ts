import type {SelectedAttack} from "./native-grid-phase";
export type DraftLocalClockSupport={phaseOffsetMs:number;periodMs:number;quarters:{observed:number;beatSlots:number;covered:number;support:number;offPhaseSupport:number;phaseErrorMs:number|null}[];verified:boolean};
const median=(xs:number[])=>{const a=[...xs].sort((x,y)=>x-y);return a[Math.floor(a.length/2)]??0;};
/** Verify a measured source grid locally at the selected draft's extent.
 * Fit only the alternating first/third quarters. The second/fourth are
 * held out. A predicted grid by itself cannot establish timing confidence;
 * attacks must actually support the same phase rather than a displaced one.
 * Report only; never synthesize a source clock or authorize an edit. */
export function measureDraftLocalClockSupport(input:{grid:readonly number[];attacks:readonly SelectedAttack[];startMs:number;endMs:number}):DraftLocalClockSupport|null{
 const {grid,attacks,startMs,endMs}=input;
 if(!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs-startMs<8000||
  grid.length<18||grid.length>10000||!grid.every((t,i)=>Number.isFinite(t)&&t>=0&&(!i||t>grid[i-1]!)))return null;
 const local=grid.filter(t=>t>=startMs&&t<endMs);
 if(local.length<16)return null;
 const period=median(local.slice(1).map((t,i)=>t-local[i]!));
 // Keep each measured inter-beat interval. Reject gaps suggesting a missing or doubled beat, not ordinary tempo variation.
 if(period<250||period>1500||local.slice(1).some((t,i)=>{const step=t-local[i]!;return step<Math.max(200,period*.60)||step>Math.min(1800,period*1.5)}))return null;
 const offGrid=grid.slice(1).map((t,i)=>(t+grid[i]!)/2);
 const width=(endMs-startMs)/4;
 const eligible=attacks.filter(a=>Number.isFinite(a.timestampMs)&&a.timestampMs>=startMs&&a.timestampMs<endMs&&
  Number.isFinite(a.strength)&&a.strength>=.15&&a.strength<=1&&Number.isFinite(a.confidence)&&a.confidence>=.5&&a.confidence<=1);
 const closest=(t:number,g:readonly number[])=>{let lo=0,hi=g.length-1;while(hi-lo>1){const m=(lo+hi)>>>1;if(g[m]!<=t)lo=m;else hi=m;}return Math.abs(t-g[lo]!)<=Math.abs(t-g[hi]!)?lo:hi;};
 const quantify=(q:number,phase:number)=>{
  const a=startMs+q*width,b=a+width,events=eligible.filter(x=>x.timestampMs>=a&&x.timestampMs<b);
  const selected=new Set<number>();let total=0,hit=0,off=0;const errors:number[]=[];
  for(const e of events){const weight=e.strength*e.confidence;total+=weight;
   const ix=closest(e.timestampMs-phase,grid),delta=e.timestampMs-grid[ix]!-phase;
   const localPeriod=Math.min(grid[ix]!-(grid[ix-1]??grid[ix]!-period),(grid[ix+1]??grid[ix]!+period)-grid[ix]!);
   const tol=Math.min(35,localPeriod*.075);
   if(Math.abs(delta)<=tol){hit+=weight;selected.add(ix);errors.push(delta);}
   const j=closest(e.timestampMs-phase,offGrid);
   if(Math.abs(e.timestampMs-offGrid[j]!-phase)<=Math.min(35,(grid[j+1]!-grid[j]!)*.075))off+=weight;
  }
  const beatSlots=local.filter(t=>t>=a&&t<b).length;
  return {observed:events.length,beatSlots,covered:selected.size,support:total?hit/total:0,offPhaseSupport:total?off/total:0,phaseErrorMs:errors.length?median(errors):null};
 };
 const options=Array.from({length:17},(_,i)=>(i-8)*5).filter(o=>Math.abs(o)<=period*.12);
 const trained=options.map(offset=>{const rows=[0,2].map(q=>quantify(q,offset));return {offset,score:rows.reduce((s,r)=>s+r.support-r.offPhaseSupport,0),error:rows.reduce((s,r)=>s+Math.abs(r.phaseErrorMs??period),0)};}).sort((a,b)=>b.score-a.score||a.error-b.error||Math.abs(a.offset)-Math.abs(b.offset))[0];
 if(!trained)return null;
 const quarters=Array.from({length:4},(_,q)=>quantify(q,trained.offset));
 // A whole quarter with only a few transients, offbeat-dominant content or
 // systematic phase drift is not silently counted as confidence.
 const verified=quarters.every(r=>r.observed>=6&&r.beatSlots>=4&&r.covered>=Math.max(3,Math.ceil(r.beatSlots*.45))&&r.support>=.40&&r.support-r.offPhaseSupport>=.18&&r.phaseErrorMs!==null&&Math.abs(r.phaseErrorMs)<=18);
 return {phaseOffsetMs:trained.offset,periodMs:period,quarters,verified};
}
