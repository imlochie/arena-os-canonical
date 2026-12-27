import { compareVocalDrumAttackContext } from "./vocal-drum-context";
type Span={startMs:number;endMs:number};
type Point={sourceMs:number;outputMs:number};
export type DeliveryContextCandidate={
 shift:number;cost:number;motif:number;entryMs:number;points:readonly Point[];
 medianErrorMs:number;p90ErrorMs:number;
};
type Half={eligible:number;measured:number;newlyExposedCount:number;preservedCount:number;nativeRapidContacts:number};
type Pair={baseline:Half;candidate:Half};
export type DeliveryContextDecision={selectedIndex:number;entryDeltaMs:number;train:Pair;heldOut:Pair;kind:"measured-rapid-texture-tie-break"};
const valid=(c:DeliveryContextCandidate)=>[c.shift,c.cost,c.motif,c.entryMs,c.medianErrorMs,c.p90ErrorMs].every(Number.isFinite)&&c.entryMs>=0&&
 Number.isInteger(c.shift)&&c.points.length>=2&&c.points[0]!.sourceMs===0&&c.points[0]!.outputMs===0&&
 c.points.every((p,i)=>Number.isFinite(p.sourceMs)&&Number.isFinite(p.outputMs)&&p.sourceMs>=0&&p.outputMs>=0&&(!i||p.sourceMs>c.points[i-1]!.sourceMs&&p.outputMs>c.points[i-1]!.outputMs));
/** Choose among *already musically and geometrically admissible* whole-vocal
 * placements. Never snap syllables, cut a pause, shift backing or override a
 * motif/bar preference. Rapid percussion contact is a proxy for crowding,
 * not a claim of audible conflict. Train on first-half attack context alone;
 * accept only when the independent second half confirms the same benefit.
 * The existing baseline stays authoritative on missing/conflicting evidence. */
export function chooseDeliveryContextCandidate(input:{
 candidates:readonly DeliveryContextCandidate[];sourceAttackMs:readonly number[];
 donorRuns:readonly Span[];leadRuns:readonly Span[];
 donorPatternRegions?:readonly Span[];leadPatternRegions?:readonly Span[];
}):DeliveryContextDecision|null{
 const {candidates,sourceAttackMs,donorRuns,leadRuns}=input,base=candidates[0];
 if(!base||!valid(base)||candidates.length<2||!donorRuns.length||!leadRuns.length||
  (input.donorPatternRegions===undefined)!==(input.leadPatternRegions===undefined))return null;
 const span=base.points.at(-1)!.sourceMs;
 const at=(points:readonly Point[],t:number)=>{
  let lo=0,hi=points.length-1;while(hi-lo>1){const mid=(hi+lo)>>>1;if(points[mid]!.sourceMs<=t)lo=mid;else hi=mid;}
  const a=points[lo]!,b=points[hi]!;return a.outputMs+(t-a.sourceMs)/(b.sourceMs-a.sourceMs)*(b.outputMs-a.outputMs);
 };
 // A similar total length can conceal a local syllable or pause warp.
 // Compare all breakpoints of both continuous maps before a tie-break.
 const preservesDelivery=(c:DeliveryContextCandidate)=>[...base.points,...c.points].every(p=>
  Math.abs(at(base.points,p.sourceMs)-at(c.points,p.sourceMs))<=35);
 const quality=(c:DeliveryContextCandidate)=>valid(c)&&c.shift!==base.shift&&
  Math.abs(c.shift-base.shift)<=8&&((c.shift-base.shift)%4===0)&&
  c.cost<=base.cost+.18&&c.motif>=base.motif-.03&&
  c.medianErrorMs<=base.medianErrorMs+5&&c.p90ErrorMs<=base.p90ErrorMs+10&&
  c.points.at(-1)!.sourceMs===span&&preservesDelivery(c);
 const half=(c:DeliveryContextCandidate,i:number,source:readonly Span[],target:readonly Span[])=>{
  const times=sourceAttackMs.filter(t=>t>=i*span/2&&t<(i+1)*span/2);
  return compareVocalDrumAttackContext({sourceAttackMs:times,donorGrid:c.points.map(p=>p.sourceMs),leadGrid:c.points.map(p=>p.outputMs+c.entryMs),shift:0,donorRuns:source,leadRuns:target});
 };
 const baseline=[0,1].map(i=>half(base,i,donorRuns,leadRuns));if(baseline.some(x=>!x))return null;
 const improve=(b:Half,c:Half)=>b.measured===c.measured&&b.eligible===c.eligible&&
  b.newlyExposedCount>=5&&b.newlyExposedCount-c.newlyExposedCount>=Math.max(3,Math.ceil(b.newlyExposedCount*.2))&&
  c.nativeRapidContacts===b.nativeRapidContacts&&c.preservedCount>=b.preservedCount;
 const noNewPattern=(c:DeliveryContextCandidate,i:number)=>{
  if(input.donorPatternRegions===undefined||input.leadPatternRegions===undefined)return true;
  const a=half(base,i,input.donorPatternRegions,input.leadPatternRegions),b=half(c,i,input.donorPatternRegions,input.leadPatternRegions);
  return !!a&&!!b&&b.measured===a.measured&&b.newlyExposedCount<=a.newlyExposedCount&&b.preservedCount>=a.preservedCount;
 };
 const choices=candidates.flatMap((c,i)=>{
  if(!i||!quality(c))return [];
  const train=half(c,0,donorRuns,leadRuns);
  return train&&improve(baseline[0]!,train)&&noNewPattern(c,0)?[{c,i,train}]:[];
 }).sort((a,b)=>a.train.newlyExposedCount-b.train.newlyExposedCount||a.c.cost-b.c.cost||a.i-b.i);
 const winner=choices[0];if(!winner)return null;
 const heldOut=half(winner.c,1,donorRuns,leadRuns);
 if(!heldOut||!improve(baseline[1]!,heldOut)||!noNewPattern(winner.c,1))return null;
 const summary=(x:Half):Half=>({eligible:x.eligible,measured:x.measured,newlyExposedCount:x.newlyExposedCount,preservedCount:x.preservedCount,nativeRapidContacts:x.nativeRapidContacts});
 return {selectedIndex:winner.i,entryDeltaMs:winner.c.entryMs-base.entryMs,train:{baseline:summary(baseline[0]!),candidate:summary(winner.train)},
  heldOut:{baseline:summary(baseline[1]!),candidate:summary(heldOut)},kind:"measured-rapid-texture-tie-break"};
}
