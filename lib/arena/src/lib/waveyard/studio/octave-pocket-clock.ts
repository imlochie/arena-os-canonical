/**
 * Observed octave grids are two *hypotheses*, never new beat detections.
 * A decimated grid cannot hide a missing/doubled raw pulse. It is used only
 * to remeasure intact-source descriptors at a common physical pulse rate.
 */
export function observedOctaveGrids(grid:readonly number[],durationMs:number):Array<{parity:0|1;grid:number[]}>{
 if(!Number.isFinite(durationMs)||durationMs<30000||grid.length<66||
  grid.some((t,i)=>!Number.isFinite(t)||t<0||t>durationMs||i>0&&t<=grid[i-1]!))return [];
 const periods=grid.slice(1).map((t,i)=>t-grid[i]!).sort((a,b)=>a-b),period=periods[Math.floor(periods.length/2)]!;
 if(period<250||period>750||(grid.at(-1)!-grid[0]!)/durationMs<.85||
  periods.some(x=>x<period*.65||x>period*1.35))return [];
 return ([0,1] as const).map(parity=>({parity,grid:grid.filter((_,i)=>i%2===parity)}));
}
type Point={sourceMs:number;outputMs:number};
type Placement={entryMs:number;points:readonly Point[]};
const valid=(x:Placement)=>Number.isFinite(x.entryMs)&&x.entryMs>=0&&x.points.length>=2&&x.points[0]!.sourceMs===0&&x.points[0]!.outputMs===0&&
 x.points.every((p,i)=>Number.isFinite(p.sourceMs)&&Number.isFinite(p.outputMs)&&p.sourceMs>=0&&p.outputMs>=0&&(!i||p.sourceMs>x.points[i-1]!.sourceMs&&p.outputMs>x.points[i-1]!.outputMs));
function mapAt(points:readonly Point[],t:number){
 let lo=0,hi=points.length-1;while(hi-lo>1){const m=(lo+hi)>>>1;if(points[m]!.sourceMs<=t)lo=m;else hi=m;}
 const a=points[lo]!,b=points[hi]!;return a.outputMs+(t-a.sourceMs)/(b.sourceMs-a.sourceMs)*(b.outputMs-a.outputMs);
}
/** Both independently measured parity views must support effectively the
 * same full-performance placement. Never use a parity with a better score
 * to replace another conflicting interpretation. Compare every point of the
 * continuous maps on the common absolute clock, not merely song lengths. */
export function consensusOctavePocketPlacement(a:Placement,b:Placement){
 if(!valid(a)||!valid(b)||a.points.at(-1)!.sourceMs!==b.points.at(-1)!.sourceMs||
   Math.abs(a.entryMs-b.entryMs)>35)return null;
 const points=[...a.points,...b.points];
 const maxDeltaMs=Math.max(...points.map(p=>Math.abs(a.entryMs+mapAt(a.points,p.sourceMs)-b.entryMs-mapAt(b.points,p.sourceMs))));
 return maxDeltaMs<=35?{maxDeltaMs,sourceSpanMs:a.points.at(-1)!.sourceMs,parities:[0,1] as const}:null;
}
