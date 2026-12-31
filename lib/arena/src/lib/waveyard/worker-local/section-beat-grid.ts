import { normaliseIsolatedDrumTempoEvidence } from "../types/drum-analysis";
import { usableBeatGrid } from "../types/beat-grid";

type Attack = {timestampMs:number; confidence:number; strength:number};

export type SectionBeatGridSelection = {
  beatGridMs: number[];
  source: "source" | "isolated-drums";
  beatConfidence: number | null;
};

/**
 * Prefer the trusted source grid unless paired source and isolated-drum attacks
 * independently corroborate an existing same-family isolated clock. For a
 * missing/low-confidence source grid, retain the existing validated-drum fallback.
 */
export function selectSectionBeatGrid(input: {
  sourceBeatGrid: unknown;
  sourceBeatConfidence: unknown;
  isolatedDrum?: {
    bpm: unknown;
    bpmConfidence: unknown;
    beatGrid: unknown;
    beatConfidence: unknown;
  } | null;
  durationMs: number;
  pairedAttacks?: {source: readonly Attack[]; drums: readonly Attack[]};
}): SectionBeatGridSelection | null {
  const sourceBeatGridMs = usableBeatGrid(input.sourceBeatGrid);
  const sourceConfidence = typeof input.sourceBeatConfidence === "number"
    && Number.isFinite(input.sourceBeatConfidence)
    && input.sourceBeatConfidence >= 0
    && input.sourceBeatConfidence <= 1
    ? input.sourceBeatConfidence
    : null;
  const isolatedDrum = input.isolatedDrum
    ? normaliseIsolatedDrumTempoEvidence({
      ...input.isolatedDrum,
      durationMs: input.durationMs,
    })
    : null;
  if (sourceBeatGridMs && sourceConfidence !== null && sourceConfidence >= 0.5
      && !(isolatedDrum && isolatedDrum.beatConfidence >= 0.9 && input.pairedAttacks
        && corroborateSectionPulse(sourceBeatGridMs, isolatedDrum.beatGridMs, input.pairedAttacks, input.durationMs))) {
    return {beatGridMs:sourceBeatGridMs,source:"source",beatConfidence:sourceConfidence};
  }
  if (isolatedDrum) {
    return {
      beatGridMs: isolatedDrum.beatGridMs,
      source: "isolated-drums",
      beatConfidence: isolatedDrum.beatConfidence,
    };
  }
  return sourceBeatGridMs
    ? { beatGridMs: sourceBeatGridMs, source: "source", beatConfidence: sourceConfidence }
    : null;
}


const nearest = (grid: readonly number[], time: number) => {
  let lo=0,hi=grid.length;
  while(lo<hi){const m=(lo+hi)>>>1;if(grid[m]!<time)lo=m+1;else hi=m;}
  if(lo===0)return 0;
  if(lo===grid.length)return lo-1;
  return time-grid[lo-1]! <= grid[lo]!-time ? lo-1:lo;
};
const quantile=(v: readonly number[],q:number)=> {
  const x=[...v].sort((a,b)=>a-b), i=(x.length-1)*q, lo=Math.floor(i);
  return x[lo]!+(x[Math.ceil(i)]!-x[lo]!)*(i-lo);
};
const periods=(grid:readonly number[])=>grid.slice(1).map((t,i)=>t-grid[i]!);

/**
 * Same physical pulse family only. Independently measured source/isolated-drum
 * attacks must agree on event identity before scoring the two existing clocks.
 * Fixed alternate 16-s blocks, nearest-event uniqueness and half/third-phase
 * rivals prevent a dense drum track or one convenient passage deciding alone.
 * This does not classify meter or downbeats, or synthesize a new beat map.
 */
export function corroborateSectionPulse(source:readonly number[],drums:readonly number[],
  attacks:{source:readonly Attack[]; drums:readonly Attack[]},durationMs:number):boolean {
  if(source.length<16||drums.length<16||durationMs<48000)return false;
  const sp=quantile(periods(source),.5), dp=quantile(periods(drums),.5);
  if(Math.abs(sp/dp-1)>.02 || dp<=0 || drums.some((t,i)=>Math.abs(t-(drums[0]!+i*(drums.at(-1)!-drums[0]!)/(drums.length-1)))>Math.max(30,dp*.12)))return false;
  // Use only the overlapping verified physical extent, no extrapolated edges.
  const start=Math.max(source[0]!,drums[0]!), end=Math.min(source.at(-1)!,drums.at(-1)!,durationMs);
  if(end-start<durationMs*.8)return false;
  const eligible=(events:readonly Attack[])=>events.filter(e=>Number.isFinite(e.timestampMs)&&e.timestampMs>=start&&e.timestampMs<=end&&Number.isFinite(e.confidence)&&Number.isFinite(e.strength)&&e.confidence>=.5&&e.strength>=.15).map(e=>e.timestampMs).sort((a,b)=>a-b);
  const a=eligible(attacks.source), b=eligible(attacks.drums);
  if(!a.length||!b.length)return false;
  const partition=(t:number)=>Math.floor(t/16000)%2;
  const pairs=a.flatMap((t,i)=>{
    const j=nearest(b,t), u=b[j]!;
    return Math.abs(t-u)<=24&&nearest(a,u)===i&&partition(t)===partition(u)?[[t,u] as const]:[];
  });
  for(const fold of [0,1]){
    const p=pairs.filter(([t])=>partition(t)===fold);
    if(p.length<32 || new Set(p.map(([t])=>Math.floor(t/16000))).size<3)return false;
    const stats=(grid:readonly number[])=>{
      const errors=p.map(([t,u])=>{
        const i=nearest(grid,t),j=nearest(grid,u);
        return {same:i===j,e:Math.max(Math.abs(t-grid[i]!),Math.abs(u-grid[j]!))};
      });
      return {hit:errors.filter(x=>x.same&&x.e<=30).length/p.length,
        median:quantile(errors.map(x=>x.e),.5),p90:quantile(errors.map(x=>x.e),.9)};
    };
    const old=stats(source),next=stats(drums);
    if(next.hit<.5||next.hit-old.hit<.2||old.median-next.median<15||next.p90>old.p90+10)return false;
    for(const phase of [-.5,-1/3,1/3,.5]){
      if(stats(drums.map(t=>t+phase*dp)).hit>=next.hit*.8)return false;
    }
  }
  return true;
}
