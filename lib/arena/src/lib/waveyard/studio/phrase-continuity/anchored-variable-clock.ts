/** Continuous beat ordinal tracker for the planner when two real observations
 * corroborate a known initial beat level/ordinal. A missing attack is not
 * another beat: bridge at most two unmarked positions only when the number of
 * intervals is unique and a following corroborated anchor confirms the path.
 * Inferred slots are marked as such, not treated as attacks or a downbeat. */
export type PulseEvent={timeMs:number;confidence:number};
export type Evidence={sourceId:string;meterId:string;evidenceId:string;events:readonly PulseEvent[]};
export type Seed={sourceId:string;meterId:string;nominalPeriodMs:number;firstOrdinal:number;firstMs:number;secondMs:number;endMs:number};
export type ClockPoint={ordinal:number;timeMs:number;observed:boolean;corroboratingMs:number|null};
export type TrackedClock={status:"complete"|"partial"|"unverified";reason:string;points:ClockPoint[];observedCount:number;bridgedCount:number;canPlaceAt:(ordinal:number)=>boolean};
const CONF=.8,PAIR_MS=20,MAX_GAP=3,NOMINAL=.10,LOCAL=.08;
type Anchor={a:number;b:number;t:number;s:number};
function valid(e:Evidence){return !!e.sourceId&&!!e.meterId&&!!e.evidenceId&&e.events.every((v,i,a)=>Number.isFinite(v.timeMs)&&v.timeMs>=0&&Number.isFinite(v.confidence)&&v.confidence>=0&&v.confidence<=1&&(!i||v.timeMs>a[i-1]!.timeMs))}
function lower(e:readonly PulseEvent[],t:number){let l=0,h=e.length;while(l<h){const m=(l+h)>>>1;if(e[m]!.timeMs<t)l=m+1;else h=m;}return l;}
function median(v:number[]){const a=[...v].sort((a,b)=>a-b);return a[Math.floor(a.length/2)]!;}
function pairs(a:Evidence,b:Evidence,lo:number,hi:number,afterA=-1,afterB=-1,end=Infinity):Anchor[]{
 const out:Anchor[]=[];
 for(let i=Math.max(afterA+1,lower(a.events,lo));i<a.events.length&&a.events[i]!.timeMs<=Math.min(hi,end);i++){
  const x=a.events[i]!;if(x.confidence<CONF)continue;
  for(let j=Math.max(afterB+1,lower(b.events,x.timeMs-PAIR_MS));j<b.events.length&&b.events[j]!.timeMs<=Math.min(x.timeMs+PAIR_MS,end);j++){
   const y=b.events[j]!;if(y.confidence>=CONF)out.push({a:i,b:j,t:x.timeMs,s:y.timeMs});
  }
 }
 return out;
}
export function trackAnchoredVariableClock(a:Evidence,b:Evidence,seed:Seed):TrackedClock{
 const points:ClockPoint[]=[];
 function done(status:TrackedClock["status"],reason:string):TrackedClock{
  return {status,reason,points,observedCount:points.filter(p=>p.observed).length,bridgedCount:points.filter(p=>!p.observed).length,canPlaceAt:(ordinal)=>status!=="unverified"&&points.some(p=>p.ordinal===ordinal&&p.observed)};
 }
 if(!valid(a)||!valid(b)||a.sourceId!==seed.sourceId||b.sourceId!==seed.sourceId||a.meterId!==seed.meterId||b.meterId!==seed.meterId||a.evidenceId===b.evidenceId||
  !Number.isInteger(seed.firstOrdinal)||seed.firstOrdinal<0||![seed.firstMs,seed.secondMs,seed.endMs,seed.nominalPeriodMs].every(Number.isFinite)||seed.nominalPeriodMs<200||seed.nominalPeriodMs>1500||
  seed.firstMs<0||seed.secondMs<=seed.firstMs||seed.endMs<seed.secondMs||Math.abs((seed.secondMs-seed.firstMs)/seed.nominalPeriodMs-1)>NOMINAL)
  return done("unverified","invalid source, meter or seed");
 const first=pairs(a,b,seed.firstMs-PAIR_MS,seed.firstMs+PAIR_MS,-1,-1,seed.endMs);
 if(first.length!==1)return done("unverified","first seed ambiguous or absent");
 const second=pairs(a,b,seed.secondMs-PAIR_MS,seed.secondMs+PAIR_MS,first[0]!.a,first[0]!.b,seed.endMs);
 if(second.length!==1)return done("unverified","second seed ambiguous or absent");
 const p=seed.nominalPeriodMs,minimum=p*(1-NOMINAL),maximum=p*(1+NOMINAL);
 let prev=first[0]!;
 const append=(x:Anchor)=>points.push({ordinal:seed.firstOrdinal+points.length,timeMs:x.t,observed:true,corroboratingMs:x.s});
 append(prev);append(second[0]!);
 const recent=[second[0]!.t-prev.t];prev=second[0]!;
 if(recent[0]!<minimum||recent[0]!>maximum)return done("unverified","actual seed interval outside verified meter");
 function intervalBounds(local:number){return [Math.max(minimum,local*(1-LOCAL)),Math.min(maximum,local*(1+LOCAL))] as const;}
 while(points.length<100000){
  const [min,max]=intervalBounds(median(recent));
  if(prev.t+min>seed.endMs)return done(points.filter(x=>x.observed).length>=11?"complete":"unverified","verified boundary reached");
  let next:Anchor|null=null,span=0;
  for(let k=1;k<=MAX_GAP;k++){
   const lo=prev.t+k*min,hi=prev.t+k*max;
   if(lo>seed.endMs)break;
   // The windows for one/two/three intervals must not overlap.
   if(k>1&&lo<=prev.t+(k-1)*max)return done("partial","beat count ambiguous");
   const found=pairs(a,b,lo,hi,prev.a,prev.b,seed.endMs);
   if(found.length>1)return done("partial","multiple corroborated anchors");
   if(found.length===1){next=found[0]!;span=k;break;}
  }
  if(!next)return done("partial","no corroborated anchor within bounded gap");
  const local=(next.t-prev.t)/span;
  if(span>1){
   // Never bridge to a lone match. Require one ordinary subsequent beat,
   // without using that observation to change the inferred beat count.
   const [confirmMin,confirmMax]=intervalBounds(local);
   const confirmation=pairs(a,b,next.t+confirmMin,next.t+confirmMax,next.a,next.b,seed.endMs);
   if(confirmation.length!==1)return done("partial","gap lacks subsequent confirmation");
   for(let n=1;n<span;n++)points.push({ordinal:seed.firstOrdinal+points.length,timeMs:prev.t+n*local,observed:false,corroboratingMs:null});
  }
  append(next);
  recent.push(local);if(recent.length>3)recent.shift();
  prev=next;
 }
 return done("partial","point guard reached");
}
