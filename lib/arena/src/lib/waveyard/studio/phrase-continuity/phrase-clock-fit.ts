/** Phrase-preserving retiming plan. Given two already verified physical beat
 * clocks and a caller-selected ordinal relationship, keep the singer's
 * original fractional beat placement. Each protected phrase is ONE affine
 * source-rate segment; adjustments happen at genuine rests, not syllables.
 * This is an independent planner component, not an audio renderer. */
export type Beat={ordinal:number;timeMs:number;observed:boolean};
export type VerifiedClock={sourceSha256:string;meterId:string;evidenceId:string;ordinalAuthority:"observed-continuity";beats:readonly Beat[]};
export type SourceSpan={kind:"phrase"|"rest";startMs:number;endMs:number;/** Actual vocal attacks inside phrase. */attacksMs:readonly number[];restEvidence?:"verified-quiet"};
export type PhrasePlanSegment={kind:SourceSpan["kind"];sourceStartMs:number;sourceEndMs:number;targetStartMs:number;targetEndMs:number;sourceRate:number;maxInternalAttackErrorMs:number};
export type FitResult={status:"accepted"|"abstain";reason:string;segments:PhrasePlanSegment[];maxAttackErrorMs:number|null};
const SHA=/^[a-f0-9]{64}$/;
function valid(c:VerifiedClock){
 return SHA.test(c.sourceSha256)&&!!c.meterId&&!!c.evidenceId&&c.ordinalAuthority==="observed-continuity"&&c.beats.length>=4&&c.beats.every((b,i,a)=>Number.isSafeInteger(b.ordinal)&&b.ordinal>=0&&Number.isFinite(b.timeMs)&&b.timeMs>=0&&
   (i===0||(b.ordinal===a[i-1]!.ordinal+1&&b.timeMs>a[i-1]!.timeMs)));
}
function segmentIndex(clock:VerifiedClock,time:number){
 let lo=0,hi=clock.beats.length-1;
 if(time<clock.beats[0]!.timeMs||time>clock.beats[hi]!.timeMs)return -1;
 while(hi-lo>1){const m=(lo+hi)>>>1;if(clock.beats[m]!.timeMs<=time)lo=m;else hi=m;}
 return lo;
}
function inverse(clock:VerifiedClock,time:number):number|null{
 const index=segmentIndex(clock,time);if(index<0)return null;
 const a=clock.beats[index]!,b=clock.beats[index+1]!;
 // Only use corroborated endpoints. A predicted interior beat cannot anchor
 // a new phrase; the renderer retains its previously approved arrangement.
 if(!a.observed||!b.observed)return null;
 return a.ordinal+(time-a.timeMs)/(b.timeMs-a.timeMs);
}
function forward(clock:VerifiedClock,ordinal:number):number|null{
 const i=Math.floor(ordinal)-clock.beats[0]!.ordinal,fraction=ordinal-Math.floor(ordinal);
 if(i<0||i>=clock.beats.length)return null;
 const a=clock.beats[i]!;if(!a.observed)return null;
 if(fraction===0)return a.timeMs;
 const b=clock.beats[i+1];if(!b?.observed)return null;
 return a.timeMs+fraction*(b.timeMs-a.timeMs);
}
function median(a:number[]){const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)]!;}
export function fitPhraseClockMap(input:{source:VerifiedClock;target:VerifiedClock;ordinalOffset:number;ordinalOffsetEvidence:string;spans:readonly SourceSpan[];coverage:{startMs:number;endMs:number}}):FitResult{
 const abstain=(reason:string):FitResult=>({status:"abstain",reason,segments:[],maxAttackErrorMs:null});
 const {source,target,spans,coverage,ordinalOffset}=input;
 if(!valid(source)||!valid(target)||source.meterId!==target.meterId||source.evidenceId===target.evidenceId||!Number.isSafeInteger(ordinalOffset)||!input.ordinalOffsetEvidence||!spans.length||
  !Number.isFinite(coverage.startMs)||!Number.isFinite(coverage.endMs)||coverage.endMs<=coverage.startMs||
  spans[0]!.startMs!==coverage.startMs||spans.at(-1)!.endMs!==coverage.endMs)return abstain("missing verified clock or exact source coverage");
 const tPeriod=median(target.beats.slice(1).map((x,i)=>x.timeMs-target.beats[i]!.timeMs));
 const map=(time:number):number|null=>{const ord=inverse(source,time);return ord===null?null:forward(target,ord+ordinalOffset);};
 // The chosen span, not an unrelated later section, defines its nominal rate.
 const mappedStart=map(coverage.startMs),mappedEnd=map(coverage.endMs);
 if(mappedStart===null||mappedEnd===null||mappedEnd<=mappedStart)return abstain("unverified coverage endpoints");
 const baseRate=(coverage.endMs-coverage.startMs)/(mappedEnd-mappedStart);
 if(baseRate<.8||baseRate>1.25)return abstain("tempo relationship outside guarded range");
 const plans:PhrasePlanSegment[]=[];
 for(let i=0;i<spans.length;i++){
  const s=spans[i]!;
  if(!["phrase","rest"].includes(s.kind)||!Number.isFinite(s.startMs)||!Number.isFinite(s.endMs)||s.endMs<=s.startMs||
   (i>0&&s.startMs!==spans[i-1]!.endMs)||s.attacksMs.some((v,j,a)=>!Number.isFinite(v)||v<s.startMs||v>s.endMs||(j>0&&v<=a[j-1]!))||
   (s.kind==="rest"&&(s.attacksMs.length>0||s.restEvidence!=="verified-quiet"))||(s.kind==="phrase"&&s.attacksMs.length===0))return abstain("invalid phrase/rest coverage");
  const start=map(s.startMs),end=map(s.endMs);
  if(start===null||end===null||end<=start)return abstain("unverified phrase boundary");
  if(plans.length&&Math.abs(start-plans.at(-1)!.targetEndMs)>1e-6)return abstain("target spans are discontinuous");
  const duration=s.endMs-s.startMs,targetDuration=end-start,rate=duration/targetDuration;
  if(rate<.8||rate>1.25||Math.abs(rate/baseRate-1)>.08)return abstain("segment stretch outside protected range");
  if(s.kind==="rest"&&targetDuration<Math.min(80,duration/baseRate*.8))return abstain("breathing room would be lost");
  if(s.kind==="phrase"&&(source.beats.some(b=>b.timeMs>s.startMs&&b.timeMs<s.endMs&&!b.observed)||target.beats.some(b=>b.timeMs>start&&b.timeMs<end&&!b.observed)))return abstain("unverified clock inside protected phrase");
  let maxError=0;
  for(const attack of s.attacksMs){
   const intended=map(attack);if(intended===null)return abstain("unverified internal vocal attack");
   const affine=start+(attack-s.startMs)/rate;
   maxError=Math.max(maxError,Math.abs(affine-intended));
  }
  if(maxError>Math.min(35,tPeriod*.07))return abstain("would require uncomfortable internal phrase warping");
  plans.push({kind:s.kind,sourceStartMs:s.startMs,sourceEndMs:s.endMs,targetStartMs:start,targetEndMs:end,sourceRate:rate,maxInternalAttackErrorMs:maxError});
 }
 return {status:"accepted",reason:"all source spans preserved; one uniform rate per phrase with native beat fractions and rests",segments:plans,maxAttackErrorMs:Math.max(...plans.map(s=>s.maxInternalAttackErrorMs))};
}
