/** A source clock from a stable, complete, independently analyzed beat grid.
 * The autocorrelation BPM is quantized by its hop size. Over a full song, a
 * sub-BPM rounding error can drift by a beat even with a correctly chosen
 * octave. Fit only a nearly affine measured grid, never a variable tempo. */
export type NativeClockRefinement={
 bpm:number;periodMs:number;interceptMs:number;rawBpm:number;coverage:number;residualRmsMs:number;
 quarterBpms:number[];
};
function regression(grid:readonly number[],from:number,to:number){
 const n=to-from;if(n<24)return null;
 const mid=(from+to-1)/2;
 let mean=0;for(let i=from;i<to;i++)mean+=grid[i]!;mean/=n;
 let xx=0,xy=0;for(let i=from;i<to;i++){const x=i-mid;xx+=x*x;xy+=x*(grid[i]!-mean);}
 const slope=xy/xx,intercept=mean-slope*mid;
 let rss=0;for(let i=from;i<to;i++)rss+=(grid[i]!-(intercept+slope*i))**2;
 return {periodMs:slope,interceptMs:intercept,residualRmsMs:Math.sqrt(rss/n)};
}
export function refineVerifiedNativeClock(input:{bpm:number;confidence:number;durationMs:number;beatGridMs:readonly number[]}):NativeClockRefinement|null{
 const {bpm,confidence,durationMs,beatGridMs:g}=input;
 if(!Number.isFinite(bpm)||bpm<40||bpm>240||!Number.isFinite(confidence)||confidence<.7||
  !Number.isFinite(durationMs)||durationMs<45000||g.length<96||g.length>5000||
  !g.every((x,i)=>Number.isFinite(x)&&x>=0&&x<=durationMs+2&&(!i||x>g[i-1]!)))return null;
 const coverage=(g.at(-1)!-g[0]!)/durationMs;if(coverage<.9)return null;
 const full=regression(g,0,g.length);if(!full||full.periodMs<=0)return null;
 const refinedBpm=60000/full.periodMs;
 if(Math.abs(refinedBpm/bpm-1)>.02||full.residualRmsMs>.13*full.periodMs)return null;
 const quarters=Array.from({length:4},(_,i)=>regression(g,Math.floor(i*g.length/4),Math.floor((i+1)*g.length/4)));
 if(!quarters.every(x=>x&&x.residualRmsMs<=.16*full.periodMs&&Math.abs(x.periodMs/full.periodMs-1)<=.006))return null;
 // Explicit reject missing/duplicated grid beats and gross outliers rather
 // than smoothing through a mistaken bar count.
 for(let i=1;i<g.length;i++)if((g[i]!-g[i-1]!)<.65*full.periodMs||(g[i]!-g[i-1]!)>1.35*full.periodMs)return null;
 return {bpm:refinedBpm,rawBpm:bpm,coverage,periodMs:full.periodMs,interceptMs:full.interceptMs,residualRmsMs:full.residualRmsMs,
  quarterBpms:quarters.map(x=>60000/x!.periodMs)};
}

/** If the existing coarse octave resolver snaps a near-unity warp to exactly
 * one, retain the small measured difference only when it would accumulate
 * into a real error over a complete source pass. */
export function refineNearUnityNativeRatio(input:{
 lead:{bpm:number;confidence:number;durationMs:number;beatGridMs:readonly number[]};
 donor:{bpm:number;confidence:number;durationMs:number;beatGridMs:readonly number[]};
 usualRatio:number;
}):{durationRatio:number;lead:NativeClockRefinement;donor:NativeClockRefinement;estimatedDriftMs:number}|null{
 if(input.usualRatio!==1)return null;
 const lead=refineVerifiedNativeClock(input.lead),donor=refineVerifiedNativeClock(input.donor);
 if(!lead||!donor)return null;
 const raw=donor.bpm/lead.bpm,durationRatio=raw*2**Math.round(-Math.log2(raw));
 const estimatedDriftMs=Math.abs(durationRatio-1)*input.donor.durationMs;
 if(Math.abs(durationRatio-1)>.02||estimatedDriftMs<50)return null;
 return {durationRatio,lead,donor,estimatedDriftMs};
}

/** Refine the already chosen pulse family, not the musical choice itself.
 * A coarse non-unity tempo still has quantization error. Correct it only
 * with complete stable source grids and an independently justified family.
 * Never use this to make a rejected coarse warp pass its range gate. */
export function refineSelectedNativeRatio(input:{
 lead:{bpm:number;confidence:number;durationMs:number;beatGridMs:readonly number[]};
 donor:{bpm:number;confidence:number;durationMs:number;beatGridMs:readonly number[]};
 usualRatio:number;
 family?:number;
}):ReturnType<typeof refineNearUnityNativeRatio>{
 const {usualRatio}=input;
 if(!Number.isFinite(usualRatio)||usualRatio<.75||usualRatio>1.33)return null;
 const lead=refineVerifiedNativeClock(input.lead),donor=refineVerifiedNativeClock(input.donor);
 if(!lead||!donor)return null;
 const raw=input.donor.bpm/input.lead.bpm;
 const family=input.family??[.5,1,2].sort((a,b)=>Math.abs(raw*a-usualRatio)-Math.abs(raw*b-usualRatio))[0]!;
 if(![.5,1,2,2/3,3/2].includes(family)||Math.abs(raw*family/usualRatio-1)>.015)return null;
 const durationRatio=donor.bpm/lead.bpm*family;
 const estimatedDriftMs=Math.abs(durationRatio-usualRatio)*input.donor.durationMs;
 if(durationRatio<.75||durationRatio>1.33||Math.abs(durationRatio/usualRatio-1)>.02||estimatedDriftMs<50)return null;
 return {durationRatio,lead,donor,estimatedDriftMs};
}
