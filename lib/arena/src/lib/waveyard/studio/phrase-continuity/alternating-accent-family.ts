import type {Band,ClockResult,View} from "./steady-source-clock";
type Parity="even"|"odd";
type Quarter={slots:number;matchedSlots:number;evenMean:number;oddMean:number;contrast:number;dominant:Parity|null;dominantCoverage:number};
type BandEvidence={band:Band;mix:Quarter[];drums:Quarter[];trainingParity:Parity|null;heldOutAgrees:boolean};
export type AlternatingAccentFamily={status:"measured"|"unverified";reason:string;physicalPeriodMs:number|null;alternatingPeriodMs:number|null;bands:BandEvidence[];eligibleForBarPlacement:false};
const bands:Band[]=["low","mid","high"];
const sha=/^[a-f0-9]{64}$/;
const valid=(v:View,d:number)=>Number.isFinite(v.durationMs)&&Math.abs(v.durationMs-d)<.01&&bands.every(b=>
 v.bands[b].every((e,i)=>Number.isFinite(e.timeMs)&&e.timeMs>=0&&e.timeMs<=d&&Number.isFinite(e.strength)&&e.strength>=0&&e.strength<=1&&(!i||e.timeMs>v.bands[b][i-1]!.timeMs)));
function quarter(view:View,band:Band,period:number,origin:number,q:number):Quarter{
 const start=view.durationMs*q/4,end=view.durationMs*(q+1)/4;
 const lo=Math.max(0,Math.ceil((start-origin)/period)),hi=Math.ceil((end-origin)/period);
 const values=new Map<number,number>();
 // Each physical pulse slot contributes at most one peak. Empty slots count
 // as zero; a double transient cannot create independent support.
 for(const e of view.bands[band]){
  if(e.timeMs<start||e.timeMs>=end||e.strength<=0)continue;
  const index=Math.round((e.timeMs-origin)/period);
  if(index<lo||index>=hi||Math.abs(e.timeMs-(origin+index*period))>.12*period)continue;
  values.set(index,Math.max(values.get(index)??0,e.strength));
 }
 const sums=[0,0],counts=[0,0],hits=[0,0];
 for(let i=lo;i<hi;i++){
  const parity=i%2,value=values.get(i)??0;
  counts[parity]!++;sums[parity]!+=value;if(value>0)hits[parity]!++;
 }
 const evenMean=sums[0]!/Math.max(1,counts[0]!),oddMean=sums[1]!/Math.max(1,counts[1]!);
 const contrast=(evenMean-oddMean)/Math.max(1e-9,evenMean+oddMean);
 const dominant:Parity|null=contrast>0?"even":contrast<0?"odd":null,side=dominant==="odd"?1:0;
 return {slots:hi-lo,matchedSlots:values.size,evenMean,oddMean,contrast,dominant,dominantCoverage:hits[side]!/Math.max(1,counts[side]!)};
}
function supports(q:Quarter,parity:Parity,threshold:number){
 return q.slots>=24&&q.matchedSlots>=Math.max(12,q.slots*.3)&&q.dominant===parity&&q.dominantCoverage>=.5&&Math.abs(q.contrast)>=threshold;
}
/** Report a recurring two-pulse accent *family*, not meter, beat level, or
 * bar origin. First-half selection and frozen held-out quarters must agree
 * in distinct spectral bands in both original mix and isolated drums. */
export function inspectAlternatingAccentFamily(clock:ClockResult,mix:View,drums:View):AlternatingAccentFamily{
 const result:AlternatingAccentFamily={status:"unverified",reason:"Physical pulse or independently measured source identity is not verified.",physicalPeriodMs:null,alternatingPeriodMs:null,bands:[],eligibleForBarPlacement:false};
 const p=clock.periodMs,o=clock.phaseMs,d=mix.durationMs;
 if(clock.status!=="stable-beat-phase"||p===null||o===null||!Number.isFinite(p)||p<200||p>1500||!Number.isFinite(o)||o<0||o>=p||
  clock.holdout.length!==2||clock.holdout.some(q=>q.mixBands<2||q.drumBands<2||q.sharedBands<1)||
  !sha.test(mix.sourceSha256)||mix.assetSha256!==mix.sourceSha256||drums.sourceSha256!==mix.sourceSha256||
  !sha.test(drums.assetSha256)||drums.assetSha256===mix.assetSha256||!mix.evidenceId||!drums.evidenceId||mix.evidenceId===drums.evidenceId||
  !valid(mix,d)||!valid(drums,d)||d/p<96||clock.gridMs.length<96||clock.gridMs.length!==Math.floor((d-o)/p)+1||
  clock.gridMs.some((t,i)=>!Number.isFinite(t)||Math.abs(t-(o+i*p))>.01))return result;
 result.physicalPeriodMs=p;
 for(const band of bands){
  const a=Array.from({length:4},(_,q)=>quarter(mix,band,p,o,q));
  const b=Array.from({length:4},(_,q)=>quarter(drums,band,p,o,q));
  const selected=a[0]!.dominant;
  const trainingParity=selected&&[a[0]!,a[1]!,b[0]!,b[1]!].every(q=>supports(q,selected,.25))?selected:null;
  const heldOutAgrees=!!trainingParity&&[a[2]!,a[3]!,b[2]!,b[3]!].every(q=>supports(q,trainingParity,.20));
  result.bands.push({band,mix:a,drums:b,trainingParity,heldOutAgrees});
 }
 const corroborated=result.bands.filter(b=>b.heldOutAgrees);
 if(!corroborated.some(b=>b.trainingParity==="even")||!corroborated.some(b=>b.trainingParity==="odd")){
  result.reason="No independently verified contrasting accent bands alternate on the frozen physical clock.";return result;
 }
 result.status="measured";result.alternatingPeriodMs=2*p;
 result.reason="Contrasting spectral accent families alternate across two physical pulses in both views and both held-out quarters. Meter and bar placement remain unverified.";
 return result;
}
