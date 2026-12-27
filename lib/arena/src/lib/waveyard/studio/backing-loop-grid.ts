/**
 * Repeat only measured beat positions, on the exact source restart clock.
 * A near-coincident endpoint at a restart can be one ordinal reference: keep
 * the measured source-start beat if both neighbouring intervals support it.
 * This only changes the timing reference, never the two actual audio events.
 * Other implausible wrap intervals abstain. This is not a downbeat
 * or seamless-transition certification.
 */
export function repeatMeasuredBackingGrid(
  grid: readonly number[], backingMs: number, requestedMs: number,
): number[] | null {
  if(grid.length<8||!Number.isFinite(backingMs)||backingMs<=0||!Number.isFinite(requestedMs)
    ||requestedMs<=backingMs||requestedMs>3_600_000||
    grid.some((t,i)=>!Number.isFinite(t)||t<0||t>backingMs||i>0&&t<=grid[i-1]!))return null;
  const diffs=grid.slice(1).map((t,i)=>t-grid[i]!).sort((a,b)=>a-b);
  const period=diffs[Math.floor(diffs.length/2)]!;
  if(period<250||period>1500||diffs.some(t=>t<period*.55||t>period*1.75))return null;
  const wrap=backingMs+grid[0]!-grid.at(-1)!;
  const coincident=wrap>=0&&wrap<=Math.min(75,period*.12);
  // Only a boundary reference close enough to be a single beat may coalesce.
  // Both adjacent periods must remain credible after keeping the restart.
  if(coincident){
    const prior=backingMs+grid[0]!-grid.at(-2)!;
    const next=grid[1]!-grid[0]!;
    if(prior<period*.55||prior>period*1.75||next<period*.55||next>period*1.75)return null;
  }else if(wrap<period*.55||wrap>period*1.75)return null;
  const count=Math.ceil(requestedMs/backingMs);
  if(count>32||grid.length*count>100_000)return null;
  const result:number[]=[];
  for(let pass=0;pass<count;pass++)for(const t of grid){
    const at=t+pass*backingMs;
    if(at>requestedMs)break;
    if(pass>0 && t===grid[0] && coincident && result.length){
      // Keep the timestamp at the new source-start pulse, not an average.
      result[result.length-1]=at;
      continue;
    }
    result.push(at);
  }
  return result;
}
