/** Report-only measure of whether a 1:1 donor timing map preserves its own
 * musical beat phase, including syncopation or deliberately late attacks.
 * Unlike nearest-grid scoring, offbeat material is not inherently a defect.
 * The unwrapped beat index exposes cumulative drift, including whole-beat
 * slips. A constant phase offset is estimated on the first half only.
 * No source material is changed and no automatic fit is authorized. */
import type { SelectedAttack } from "./native-grid-phase";
export type PhaseTransferQuarter={events:number;meanAbsoluteBeats:number;p90AbsoluteBeats:number;medianSignedBeats:number};
export type PhaseTransferReport={coverage:number;sourceCoverage:number;leadCoverage:number;trainingOffsetBeats:number;quarter:PhaseTransferQuarter[];stable:boolean};
function validGrid(grid:readonly number[],duration:number){
 if(!Number.isFinite(duration)||duration<45000||grid.length<40||grid.length>5000||
  !grid.every((x,i)=>Number.isFinite(x)&&x>=0&&x<=duration+2&&(!i||x>grid[i-1]!)))return false;
 const intervals=grid.slice(1).map((t,i)=>t-grid[i]!).sort((a,b)=>a-b),m=intervals[Math.floor(intervals.length/2)]!;
 return (grid.at(-1)!-grid[0]!)/duration>=.85&&m>=250&&m<=1500&&intervals.every(x=>x>=m*.65&&x<=m*1.35);
}
function phase(grid:readonly number[],t:number):number|null{
 if(t<grid[0]!||t>grid.at(-1)!)return null;
 let lo=0,hi=grid.length-1;while(hi-lo>1){const m=(hi+lo)>>>1;if(grid[m]!<=t)lo=m;else hi=m;}
 return lo+(t-grid[lo]!)/(grid[hi]!-grid[lo]!);
}
function quantile(values:number[],q:number){const sorted=values.sort((a,b)=>a-b);return sorted[Math.ceil(q*sorted.length)-1]??0;}
export function measureNativePhaseTransfer(input:{sourceGrid:readonly number[];leadGrid:readonly number[];sourceDurationMs:number;leadDurationMs:number;attacks:readonly SelectedAttack[];durationRatio:number;entryMs:number}):PhaseTransferReport|null{
 const {sourceGrid:s,leadGrid:l,sourceDurationMs:sd,leadDurationMs:ld,durationRatio:r,entryMs:e}=input;
 if(!validGrid(s,sd)||!validGrid(l,ld)||!Number.isFinite(r)||r<.75||r>1.33||!Number.isFinite(e)||e<0)return null;
 const start=Math.max(s[0]!, (l[0]!-e)/r),end=Math.min(s.at(-1)!, (l.at(-1)!-e)/r);
 const coverage=(end-start)/Math.min(sd,ld/r);
 if(coverage<.85||end-start<45000)return null;
 const dedup:SelectedAttack[]=[];
 for(const a of input.attacks.filter(a=>Number.isFinite(a.timestampMs)&&a.timestampMs>=start&&a.timestampMs<=end&&Number.isFinite(a.strength)&&a.strength>=.15&&a.strength<=1&&Number.isFinite(a.confidence)&&a.confidence>=.5&&a.confidence<=1).sort((a,b)=>a.timestampMs-b.timestampMs)){
  const last=dedup.at(-1);if(last&&a.timestampMs-last.timestampMs<10){if(a.strength*a.confidence>last.strength*last.confidence)dedup[dedup.length-1]=a;}else dedup.push(a);
 }
 const rows=dedup.flatMap(a=>{const from=phase(s,a.timestampMs),to=phase(l,e+r*a.timestampMs);return from===null||to===null?[]:[{q:Math.min(3,Math.floor(4*(a.timestampMs-start)/(end-start))),delta:to-from}];});
 const train=rows.filter(x=>x.q<2).map(x=>x.delta);if(train.length<40)return null;
 const trainingOffsetBeats=quantile(train,.5);
 const quarter=Array.from({length:4},(_,q)=>{const d=rows.filter(x=>x.q===q).map(x=>x.delta-trainingOffsetBeats);return {events:d.length,meanAbsoluteBeats:d.length?d.reduce((sum,x)=>sum+Math.abs(x),0)/d.length:1e9,p90AbsoluteBeats:d.length?quantile(d.map(Math.abs),.9):1e9,medianSignedBeats:d.length?quantile(d,.5):1e9};});
 return {coverage,sourceCoverage:(end-start)/sd,leadCoverage:(end-start)*r/ld,trainingOffsetBeats,quarter,stable:quarter.every(x=>x.events>=20&&x.meanAbsoluteBeats<=.1&&x.p90AbsoluteBeats<=.2)};
}
