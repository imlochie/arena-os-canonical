import type { DrumTextureEvent, DrumTextureBand } from "./drum-texture-context";

type Event = Pick<DrumTextureEvent, "timestampMs" | "strength" | "bands">;
type Span = { startMs: number; endMs: number };
const bands: readonly DrumTextureBand[] = ["low", "low-mid", "mid", "high"];
const cells = 16;
const mod = (n:number,m:number) => ((n%m)+m)%m;
const cosine = (a:readonly number[],b:readonly number[]) => {
 const d=Math.hypot(...a)*Math.hypot(...b);
 return d>0?a.reduce((sum,x,i)=>sum+x*b[i]!,0)/d:0;
};
const rotate=(a:readonly number[],n:number)=>a.map((_,i)=>a[mod(i+n,cells)]!);

/**
 * Band-resolved, two-beat accent pattern at an independently verified clock.
 * The absolute phase origin is shared across both performances, not inferred
 * as a bar or downbeat. A one-beat flip can align broadband subdivisions but
 * reverse low and high accents. Insufficient contrast must abstain.
 *
 * A profile is evidence, not a kick/snare label or a new placement. Only use
 * complete cycles inside the measured interval so boundary truncation cannot
 * invent alternating accents. Normalise each band independently and retain
 * its activity count; do not declare one loud band musical proof.
 */
export function measureTwoBeatAccentProfile(events:readonly Event[],periodMs:number,range:Span){
 if(!Number.isFinite(periodMs)||periodMs<180||periodMs>1500||
  !Number.isFinite(range.startMs)||!Number.isFinite(range.endMs)||
  range.startMs<0||range.endMs<=range.startMs||
  events.some(e=>!Number.isFinite(e.timestampMs)||e.timestampMs<0||!Number.isFinite(e.strength)||e.strength<0||e.strength>1||e.bands.some(b=>!bands.includes(b))))return null;
 const cycle=2*periodMs,first=Math.ceil(range.startMs/cycle),last=Math.floor(range.endMs/cycle),cycles=last-first;
 if(cycles<12)return null;
 const weights=bands.map(()=>new Array(cells).fill(0) as number[]);
 const hitCycles=bands.map(()=>new Set<number>());
 for(const e of events){
  if(e.timestampMs<first*cycle||e.timestampMs>=last*cycle||e.strength<.15)continue;
  const k=Math.floor(e.timestampMs/cycle),cell=mod(e.timestampMs,cycle)/cycle*cells,i=Math.floor(cell),f=cell-i;
  for(const b of new Set(e.bands)){
   const at=bands.indexOf(b); hitCycles[at]!.add(k);
   weights[at]![i]!+=e.strength*(1-f);
   weights[at]![(i+1)%cells]!+=e.strength*f;
  }
 }
 return {cycles,profiles:bands.map((band,i)=>{
  const v=weights[i]!,n=hitCycles[i]!.size,mag=Math.hypot(...v);
  const vector=mag>0?v.map(x=>x/mag):v;
  const contrast=1-cosine(vector,rotate(vector,cells/2));
  return {band,vector,coveredCycles:n,coverage:n/cycles,contrast};
 })};
}
type Profile=NonNullable<ReturnType<typeof measureTwoBeatAccentProfile>>;

/** No fit if the same band has no stable alternating accent in both halves.
 * Compare held-out windows to their own source's training pattern, then test
 * shared phase against the one-beat alternative. Neither arbitrary polarity
 * nor a single percussive category may decide the arrangement. */
export function compareTwoBeatAccents(input:{
 lead:readonly Event[];donor:readonly Event[];periodMs:number;
 train:Span;heldOut:readonly Span[];
}){
 const {lead,donor,periodMs,train,heldOut}=input;
 if(heldOut.length<2||heldOut.some((x,i)=>x.startMs<train.endMs||i>0&&x.startMs<heldOut[i-1]!.endMs))return null;
 const l=measureTwoBeatAccentProfile(lead,periodMs,train),d=measureTwoBeatAccentProfile(donor,periodMs,train);
 if(!l||!d)return null;
 const substantial=(p:Profile["profiles"][number])=>p.coverage>=.45&&p.contrast>=.08;
 const selected=l.profiles.flatMap((p,i)=>{
  const q=d.profiles[i]!;
  return substantial(p)&&substantial(q)?[i]:[];
 });
 const diverse=(xs:readonly DrumTextureBand[])=>xs.some(b=>b==="low"||b==="low-mid")&&xs.some(b=>b==="mid"||b==="high");
 const trainingSupport=l.profiles.map((p,i)=>({band:p.band,leadCoverage:p.coverage,donorCoverage:d.profiles[i]!.coverage,leadContrast:p.contrast,donorContrast:d.profiles[i]!.contrast}));
 if(!diverse(selected.map(i=>bands[i]!)))return {status:"unverified" as const,reason:"no independently contrasting low and upper bands",bands:[],trainingSupport,windows:[]};
 const windows=[train,...heldOut].map(range=>{
  const lp=measureTwoBeatAccentProfile(lead,periodMs,range),dp=measureTwoBeatAccentProfile(donor,periodMs,range);
  if(!lp||!dp)return {range,bands:[],status:"unverified" as const};
  const measured=selected.map(i=>{
   const p=lp.profiles[i]!,q=dp.profiles[i]!;
   const lStable=cosine(p.vector,l.profiles[i]!.vector),dStable=cosine(q.vector,d.profiles[i]!.vector);
   const aligned=cosine(p.vector,q.vector),flipped=cosine(p.vector,rotate(q.vector,cells/2));
   const reliable=substantial(p)&&substantial(q)&&lStable>=.75&&dStable>=.75;
   return {band:p.band,leadContrast:p.contrast,donorContrast:q.contrast,leadStability:lStable,donorStability:dStable,aligned,flipped,margin:aligned-flipped,reliable};
  });
  const supports=measured.filter(x=>x.reliable&&x.aligned>=.65&&x.margin>=.08);
  const contradicts=measured.filter(x=>x.reliable&&x.flipped>=.65&&x.margin<=-.08);
  const status=diverse(supports.map(x=>x.band))&&!contradicts.length?"aligned" as const:
   diverse(contradicts.map(x=>x.band))&&!supports.length?"one-beat-alternative" as const:"unverified" as const;
  return {range,bands:measured,status};
 });
 const status=windows.every(w=>w.status==="aligned")?"aligned" as const:
  windows.every(w=>w.status==="one-beat-alternative")?"one-beat-alternative" as const:"unverified" as const;
 return {status,reason:status==="unverified"?"contrasting bands disagree or do not hold across the full span":"consistent observed two-beat contrast",bands:selected.map(i=>bands[i]!),trainingSupport,windows};
}

/** Use a shared *measured* variable beat clock, not a single average BPM.
 * Both performances are mapped through the very same lead grid, so a donor
 * drifting or landing on the wrong beat remains displaced. The mapping is
 * analysis coordinates only; it never quantizes, changes, or plays audio.
 * Reject ambiguous missing/doubled intervals and do not extrapolate. */
export function compareMeasuredGridTwoBeatAccents(input:{
 lead:readonly Event[];donor:readonly Event[];leadGridMs:readonly number[];
 train:Span;heldOut:readonly Span[];
}){
 const {lead,donor,leadGridMs:g,train,heldOut}=input;
 if(g.length<75||g.length>10000||g.some((t,i)=>!Number.isFinite(t)||t<0||i>0&&t<=g[i-1]!))return null;
 // Validate only the complete contiguous clock covered by the comparison.
 // An unrelated intro/outro grid gap cannot establish or invalidate a local
 // clock. Missing/double beats inside it still refuse the entire comparison.
 if(heldOut.length<2||[train,...heldOut].some(r=>!Number.isFinite(r.startMs)||!Number.isFinite(r.endMs)||r.endMs<=r.startMs))return null;
 const lo=Math.min(train.startMs,...heldOut.map(r=>r.startMs)),hi=Math.max(train.endMs,...heldOut.map(r=>r.endMs));
 if(lo<g[0]!||hi>g.at(-1)!)return null;
 const periods=g.slice(1).flatMap((t,i)=>t>lo&&g[i]!<hi?[t-g[i]!]:[]);
 if(periods.length<72)return null;
 const sorted=[...periods].sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)]!;
 if(median<180||median>1500||periods.some((p,i)=>p<median*.65||p>median*1.45||
   i>0&&(p/periods[i-1]!<.70||p/periods[i-1]!>1.43)))return null;
 const position=(t:number)=>{
  if(!Number.isFinite(t)||t<g[0]!||t>g.at(-1)!)return null;
  if(t===g.at(-1))return (g.length-1)*500;
  let lo=0,hi=g.length-1;while(hi-lo>1){const m=(lo+hi)>>>1;if(g[m]!<=t)lo=m;else hi=m;}
  return (lo+(t-g[lo]!)/(g[lo+1]!-g[lo]!))*500;
 };
 const convert=(r:Span)=>{const a=position(r.startMs),b=position(r.endMs);return a===null||b===null||b<=a?null:{startMs:a,endMs:b};};
 const t=convert(train),h=heldOut.map(convert);if(!t||h.some(x=>!x))return null;
 const all=[train,...heldOut],contains=(s:number)=>all.some(r=>s>=r.startMs&&s<r.endMs);
 const map=(events:readonly Event[])=>{
  if(events.some(e=>!Number.isFinite(e.timestampMs)||e.timestampMs<0||!Number.isFinite(e.strength)||e.strength<0||e.strength>1||e.bands.some(b=>!bands.includes(b))))return null;
  return events.filter(e=>contains(e.timestampMs)).map(e=>({...e,timestampMs:position(e.timestampMs)!}));
 };
 const l=map(lead),d=map(donor);if(!l||!d)return null;
 return compareTwoBeatAccents({lead:l,donor:d,periodMs:500,train:t,heldOut:h as Span[]});
}
