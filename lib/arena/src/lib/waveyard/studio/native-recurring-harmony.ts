import type {ChordQuality} from "../types/harmony-analysis";
export type RecurringChordLabel={root:number|null;quality:ChordQuality;confidence:number};
export type RecurringHarmonyBeat={ordinal:number;startMs:number;endMs:number;chroma:readonly number[];peak:readonly number[];bass:readonly number[];
 direct:RecurringChordLabel|null;chromaLabel:RecurringChordLabel|null;peakLabel:RecurringChordLabel|null};
const cos=(a:readonly number[],b:readonly number[])=>a.reduce((s,v,k)=>s+v*b[k]!,0)/(Math.hypot(...a)*Math.hypot(...b)||1);
const med=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]??0;
const vector=(x:readonly number[])=>x.length===12&&x.every(v=>Number.isFinite(v)&&v>=0);
const named=(x:RecurringChordLabel|null):x is RecurringChordLabel&{root:number}=>!!x&&Number.isInteger(x.root)&&x.root!>=0&&x.root!<12&&x.quality!=="unknown"&&Number.isFinite(x.confidence)&&x.confidence>=.04;
const same=(a:RecurringChordLabel,b:RecurringChordLabel)=>a.root===b.root&&a.quality===b.quality;
const similar=(a:RecurringHarmonyBeat,b:RecurringHarmonyBeat)=>cos(a.chroma,b.chroma)>=.90&&cos(a.peak,b.peak)>=.90&&cos(a.bass,b.bass)>=.80;
/** Repeating harmony can corroborate an ambiguous current beat only when
 * independent chroma, spectral pitch peaks and bass activity recur at the
 * same ordinal. No new chords are invented, no quiet beat is filled, and
 * held-out directly named chords must verify the learned phase. */
export function corroborateRecurringHarmony(beats:readonly RecurringHarmonyBeat[],durationMs:number){
 if(!Number.isFinite(durationMs)||durationMs<60000||beats.length<90||beats.some((b,i)=>!Number.isSafeInteger(b.ordinal)||b.ordinal<0||i>0&&b.ordinal!==beats[i-1]!.ordinal+1||!Number.isFinite(b.startMs)||!Number.isFinite(b.endMs)||b.startMs<0||b.endMs<=b.startMs||b.endMs>durationMs+2||i>0&&Math.abs(b.startMs-beats[i-1]!.endMs)>2||![b.chroma,b.peak,b.bass].every(vector)))return null;
 const map=new Map(beats.map(b=>[b.ordinal,b])),lags=[4,8,16,32];
 const periods=lags.map(lag=>({lag,quarters:[0,1,2,3].map(q=>{
  const pairs=beats.filter(x=>x.startMs>=q*durationMs/4&&x.startMs<(q+1)*durationMs/4).flatMap(x=>{const y=map.get(x.ordinal-lag);return y&&[x.chroma,x.peak,x.bass,y.chroma,y.peak,y.bass].every(v=>Math.hypot(...v)>0)?[{chroma:cos(x.chroma,y.chroma),peak:cos(x.peak,y.peak),bass:cos(x.bass,y.bass)}]:[];});
  return {n:pairs.length,chroma:med(pairs.map(x=>x.chroma)),peak:med(pairs.map(x=>x.peak)),bass:med(pairs.map(x=>x.bass))};
 })}));
 // Choose the smallest recurrence from TRAINING quarters only. The same
 // recurrence must hold in both later quarters; do not retry other offsets.
 const p=periods.find(x=>x.quarters.slice(0,2).every(q=>q.n>=20&&q.chroma>=.90&&q.peak>=.85&&q.bass>=.75));
 if(!p||!p.quarters.slice(2).every(q=>q.n>=20&&q.chroma>=.90&&q.peak>=.85&&q.bass>=.75))return {status:"unverified" as const,periods,reason:"no held-out corroborated recurring harmonic pulse",predictions:[]};
 const period=p.lag,training=beats.filter(x=>x.startMs<durationMs/2&&named(x.direct));
 const exemplars=new Map<number,RecurringHarmonyBeat[]>();
 for(let phase=0;phase<period;phase++){
  const rows=training.filter(x=>x.ordinal%period===phase);if(rows.length<3)continue;
  // A changed verse at the same meter position is not interchangeable.
  if(rows.every(x=>same(x.direct!,rows[0]!.direct!)))exemplars.set(phase,rows);
 }
 const infer=(row:RecurringHarmonyBeat)=>{
  if([row.chroma,row.peak,row.bass].some(x=>Math.hypot(...x)<=0))return null;
  const examples=(exemplars.get(row.ordinal%period)??[]).filter(x=>Math.abs(row.ordinal-x.ordinal)>=period&&similar(row,x));
  if(examples.length<2)return null;const candidate=examples[0]!.direct!;
  if(!named(candidate)||[row.chromaLabel,row.peakLabel,row.direct].some(x=>named(x)&&!same(x,candidate)))return null;
  return {ordinal:row.ordinal,startMs:row.startMs,endMs:row.endMs,label:candidate,supportingOrdinals:examples.map(x=>x.ordinal),
   minChroma:Math.min(...examples.map(x=>cos(row.chroma,x.chroma))),minPeak:Math.min(...examples.map(x=>cos(row.peak,x.peak))),minBass:Math.min(...examples.map(x=>cos(row.bass,x.bass)))};
 };
 // Test against known direct labels with those labels hidden from the predictor.
 // Retain the current measured vectors; the label cannot veto a wrong guess.
 const held=beats.filter(x=>x.startMs>=durationMs/2&&named(x.direct)).flatMap(x=>{const y=infer({...x,direct:null,chromaLabel:null,peakLabel:null});return y?[{row:x,pred:y,correct:same(x.direct!,y.label)}]:[];});
 const heldMatch=held.filter(x=>x.correct).length,heldPhases=new Set(held.map(x=>x.row.ordinal%period)).size;
 if(held.length<12||heldPhases<4||heldMatch!==held.length||![2,3].every(q=>held.filter(x=>x.row.startMs>=q*durationMs/4&&x.row.startMs<(q+1)*durationMs/4).length>=4))return {status:"unverified" as const,periods,reason:"recurrence did not independently verify every predicted held-out named chord",held:held.length,heldMatch,heldPhases,predictions:[]};
 const predictions=beats.filter(b=>!named(b.direct)).flatMap(b=>{const p=infer(b);return p?[p]:[];});
 return {status:"measured" as const,periods,period,held:held.length,heldMatch,heldPhases,predictions};
}
