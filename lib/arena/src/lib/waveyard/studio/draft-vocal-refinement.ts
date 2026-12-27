import {diagnoseRepeatedPocketContour,type PocketPhaseWindow} from "./draft-repeat-pocket-diagnostic";
type Sha=string;
type ClipSnapshot={
 clipId:string;stemAssetId:string;sourceChecksumSha256:Sha;stemChecksumSha256:Sha;
 revision:number;timelineStartMs:number;durationMs:number;sourceOffsetMs:number;
 transformFingerprint:string;
};
type ClockEvidence={
 /* Input clocks are already projected through the exact current clip
  * and retained backing transforms. Do not infer any uniform rate here. */
 donorTimelineBeatMs:readonly number[];
 backingTimelineBeatMs:readonly number[];
 donorSourceId:string;backingSourceId:string;
 donorSourceChecksumSha256:Sha;backingSourceChecksumSha256:Sha;
 donorEvidenceChecksumSha256:Sha;backingEvidenceChecksumSha256:Sha;
 confidence:number;
};
type Interval={startMs:number;endMs:number};
export type DraftRefineProposal={
 basis:ClipSnapshot;backingSourceChecksumSha256:Sha;arrangementFingerprint:string;timelineDeltaMs:number;proposedStartMs:number;
 evidence:{primaryBeforeP90Ms:number;primaryAfterP90Ms:number;
 secondaryBeforeP90Ms:number;secondaryAfterP90Ms:number;measurements:number[];
 decision:"bounded-whole-clip-phase-refinement"};
};
const validGrid=(g:readonly number[])=>g.length>=9&&g.length<=10_000&&
 g.every((v,i)=>Number.isFinite(v)&&v>=0&&(!i||v>g[i-1]!));
const quantile=(xs:number[],p:number)=>[...xs].sort((a,b)=>a-b)[Math.min(xs.length-1,Math.floor(xs.length*p))]!;
const sha=(s:string)=>/^[a-f0-9]{64}$/i.test(s);
function closest(g:readonly number[],v:number){
 let lo=0,hi=g.length-1;while(hi-lo>1){const mid=(hi+lo)>>>1;if(g[mid]!<=v)lo=mid;else hi=mid;}
 return Math.abs(g[lo]!-v)<=Math.abs(g[hi]!-v)?lo:hi;
}
function measure(e:ClockEvidence,clip:ClipSnapshot,maxDelta:number){
 const {donorTimelineBeatMs:d,backingTimelineBeatMs:b}=e;
 if(!validGrid(d)||!validGrid(b)||e.confidence<.8||e.confidence>1||!Number.isFinite(e.confidence))return null;
 const anchors=d.filter(t=>t>=clip.timelineStartMs&&t<=clip.timelineStartMs+clip.durationMs);
 if(anchors.length<9||anchors.at(-1)!-anchors[0]!<Math.min(4000,clip.durationMs*.6))return null;
 const pairs=anchors.map(t=>({t,i:closest(b,t)}));
 if(pairs.some((x,i)=>x.i<1||x.i>=b.length-1||(i>0&&x.i!==pairs[i-1]!.i+1)))return null;
 const errors=pairs.map(x=>b[x.i]!-x.t);
 const periods=pairs.map(x=>Math.min(b[x.i]!-b[x.i-1]!,b[x.i+1]!-b[x.i]!));
 const margin=Math.min(maxDelta,.35*quantile(periods,.1));
 if(errors.some(x=>Math.abs(x)>margin+20))return null;
 // A single global shift must independently explain both alternating
 // subsets. It cannot correct drift, a wrong pulse family or local warp.
 const even=errors.filter((_,i)=>i%2===0),odd=errors.filter((_,i)=>i%2===1);
 const a=quantile(even,.5),o=quantile(odd,.5);
 const first=quantile(errors.slice(0,Math.floor(errors.length/2)),.5);
 const last=quantile(errors.slice(Math.floor(errors.length/2)),.5);
 if(Math.abs(a-o)>15||Math.abs(first-last)>18)return null;
 const shift=Math.round(quantile(errors,.5));
 if(Math.abs(shift)>margin||Math.abs(shift)<10)return null;
 return {shift,errors,margin,measurements:errors.length};
}
/** Optional draft refinement, not an automatic beat snap. The user first
 * chooses a rough clip. Require two independent, exact-clock observations
 * to agree on a small uniform timeline move; preserve every source frame,
 * pause, transform and the surrounding arrangement. */
export function proposeDraftVocalRefinement(input:{
 clip:ClipSnapshot;targetDurationMs:number;maximumMoveMs:number;backingSourceChecksumSha256:Sha;arrangementFingerprint:string;
 primary:ClockEvidence;secondary:ClockEvidence;otherVocalIntervals:readonly Interval[];
 repeatedBackingPocket?:{periodMs:number;windows:readonly PocketPhaseWindow[];arrangementFingerprint:string;transformFingerprint:string;backingSourceChecksumSha256:Sha;revision:number};
}):DraftRefineProposal|null{
 const {clip,targetDurationMs,maximumMoveMs,primary,secondary,otherVocalIntervals,backingSourceChecksumSha256,arrangementFingerprint}=input;
 if(!clip.clipId||!clip.stemAssetId||!sha(clip.sourceChecksumSha256)||!sha(clip.stemChecksumSha256)||
  !clip.transformFingerprint||!arrangementFingerprint||!Number.isSafeInteger(clip.revision)||clip.revision<0||
  ![clip.timelineStartMs,clip.durationMs,clip.sourceOffsetMs,targetDurationMs,maximumMoveMs].every(Number.isFinite)||
  clip.timelineStartMs<0||clip.durationMs<=0||clip.sourceOffsetMs<0||targetDurationMs<=0||maximumMoveMs<10||maximumMoveMs>150||
  !sha(backingSourceChecksumSha256)||[primary,secondary].some(e=>e.donorSourceChecksumSha256!==clip.sourceChecksumSha256||e.backingSourceChecksumSha256!==backingSourceChecksumSha256||!sha(e.donorEvidenceChecksumSha256)||!sha(e.backingEvidenceChecksumSha256))||
  primary.donorEvidenceChecksumSha256===secondary.donorEvidenceChecksumSha256||primary.backingEvidenceChecksumSha256===secondary.backingEvidenceChecksumSha256||
  !primary.donorSourceId||!primary.backingSourceId||!secondary.donorSourceId||!secondary.backingSourceId||
  primary.donorSourceId===secondary.donorSourceId||primary.backingSourceId===secondary.backingSourceId)return null;
 // A recurring section-dependent discrepancy is not one global offset.
 const repeated=input.repeatedBackingPocket;
 if(repeated&&(repeated.arrangementFingerprint!==arrangementFingerprint||repeated.transformFingerprint!==clip.transformFingerprint||repeated.backingSourceChecksumSha256!==backingSourceChecksumSha256||repeated.revision!==clip.revision||diagnoseRepeatedPocketContour(repeated)))return null;
 const a=measure(primary,clip,maximumMoveMs),b=measure(secondary,clip,maximumMoveMs);
 if(!a||!b||Math.abs(a.shift-b.shift)>15||Math.sign(a.shift)!==Math.sign(b.shift))return null;
 const delta=Math.round((a.shift+b.shift)/2);
 if(Math.abs(delta)>Math.min(a.margin,b.margin))return null;
 const beforeA=quantile(a.errors.map(Math.abs),.9),beforeB=quantile(b.errors.map(Math.abs),.9);
 const afterA=quantile(a.errors.map(x=>Math.abs(x-delta)),.9),afterB=quantile(b.errors.map(x=>Math.abs(x-delta)),.9);
 if(afterA>30||afterB>30||beforeA-afterA<10||beforeB-afterB<10)return null;
 const start=clip.timelineStartMs+delta,end=start+clip.durationMs;
 if(start<0||end>targetDurationMs)return null;
 // Never introduce or expand an overlap with another user-selected vocal.
 const overlap=(l:number,r:number,x:Interval)=>Math.max(0,Math.min(r,x.endMs)-Math.max(l,x.startMs));
 if(otherVocalIntervals.some(x=>!Number.isFinite(x.startMs)||!Number.isFinite(x.endMs)||x.startMs<0||x.endMs<=x.startMs||
   overlap(start,end,x)>overlap(clip.timelineStartMs,clip.timelineStartMs+clip.durationMs,x)))return null;
 return {basis:{...clip},backingSourceChecksumSha256,arrangementFingerprint,timelineDeltaMs:delta,proposedStartMs:start,
  evidence:{primaryBeforeP90Ms:beforeA,primaryAfterP90Ms:afterA,secondaryBeforeP90Ms:beforeB,secondaryAfterP90Ms:afterB,
   measurements:[a.measurements,b.measurements],decision:"bounded-whole-clip-phase-refinement"}};
}
/** Never apply stale proposals after drag, split, transform, undo or save. */
export function draftRefinementStillCurrent(proposal:DraftRefineProposal,current:ClipSnapshot,arrangementFingerprint:string,backingSourceChecksumSha256:Sha){
 const b=proposal.basis;
 return proposal.arrangementFingerprint===arrangementFingerprint&&proposal.backingSourceChecksumSha256===backingSourceChecksumSha256&&
 b.clipId===current.clipId&&b.stemAssetId===current.stemAssetId&&
 b.sourceChecksumSha256===current.sourceChecksumSha256&&b.stemChecksumSha256===current.stemChecksumSha256&&
 b.revision===current.revision&&b.timelineStartMs===current.timelineStartMs&&b.durationMs===current.durationMs&&
 b.sourceOffsetMs===current.sourceOffsetMs&&b.transformFingerprint===current.transformFingerprint;
}
