import {pulseWrap, type weightedPulseEnvelopeSet} from "./native-coherent-pulse";
import {measureAliasTimelinePulse} from "./native-meter-alias";

type Bands=ReturnType<typeof weightedPulseEnvelopeSet>;
type Candidate={bands:Bands;entryFrame:number;restartFrame:number;endFrame:number};
const ms=(x:number)=>x/44.1;
const median=(xs:number[])=>{
 const sorted=[...xs].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]!;
};
/**
 * A source-relative no-harm check, not a new beat-position estimator.
 * A physically plausible restart can line up with the discarded drums and
 * still disconnect the Bass/Other that are actually playing. Compare the
 * same source windows on both actual prepared donor timelines. A phase
 * offset isn't intrinsically bad: protect a strongly repeated first-pass
 * relationship even if a candidate moves closer to zero phase. Otherwise
 * require both increased absolute phase distance and increased departure
 * from that arrangement's own first pass. Count distinct windows, not correlated spectral measurements.
 * Sparse or conflicting evidence is explicitly inconclusive.
 */
export function measureRetainedPocketRegression(input:{
 bpm:number;nativeFrames:number;nativeBass:Bands;nativeOther:Bands;
 baseline:Candidate;candidate:Candidate;
}){
 const {bpm,nativeFrames,baseline,candidate}=input;
 const summaries:{role:"bass"|"other";subdivision:number;windows:number;worsened:number;brokenPreviouslyStable:number;medianDistanceChangeMs:number|null;medianRepriseChangeMs:number|null;regression:boolean}[]=[];
 if(!Number.isFinite(bpm)||bpm<=0||![nativeFrames,...[baseline,candidate].flatMap(c=>[c.entryFrame,c.restartFrame,c.endFrame])].every(Number.isSafeInteger)||
  nativeFrames<=0||[baseline,candidate].some(c=>c.entryFrame<0||c.restartFrame<nativeFrames||c.endFrame<=c.restartFrame))return {status:"inconclusive" as const,summaries};
 const commonSpan=Math.min(ms(nativeFrames),ms(baseline.endFrame-baseline.restartFrame),ms(candidate.endFrame-candidate.restartFrame));
 for(const role of ["bass","other"] as const)for(const subdivision of [1,2]){
  const rhythm=bpm*subdivision,period=60000/rhythm,retained=(role==="bass"?input.nativeBass.low:input.nativeOther.middle);
  const rows:{distance:number;reprise:number;beforeReprise:number;afterReprise:number}[]=[];
  // Only odd, fixed source windows; no overlapping windows or phase
  // search on this evidence. Both spectral bands must corroborate.
  for(let index=1;1000+(index+1)*8000<=commonSpan-1000;index+=2){
   const lo=1000+index*8000,hi=lo+8000;
   if(lo<Math.max(ms(baseline.entryFrame),ms(candidate.entryFrame)))continue;
   const evidence:{distance:number;reprise:number;beforeReprise:number;afterReprise:number}[]=[];
   for(const band of ["middle","upper"] as const){
    const roleFirst=measureAliasTimelinePulse(retained,[0],rhythm,lo,hi);
    const read=(a:Candidate)=>{
     const restart=ms(a.restartFrame),entry=ms(a.entryFrame);
     const first=measureAliasTimelinePulse(a.bands[band],[entry],rhythm,lo,hi);
     const repeated=measureAliasTimelinePulse(a.bands[band],[entry],rhythm,restart+lo,restart+hi);
     const roleRepeated=measureAliasTimelinePulse(retained,[restart],rhythm,restart+lo,restart+hi);
     const delta=repeated.phaseDegrees-roleRepeated.phaseDegrees;
     const distance=Math.abs(pulseWrap(delta))/360*period;
     const reprise=Math.abs(pulseWrap(delta-(first.phaseDegrees-roleFirst.phaseDegrees)))/360*period;
     return {distance,reprise,strength:Math.min(first.strength,repeated.strength,roleFirst.strength,roleRepeated.strength)};
    };
    const before=read(baseline),after=read(candidate);
    if(![before.strength,after.strength,before.distance,after.distance,before.reprise,after.reprise].every(Number.isFinite)||Math.min(before.strength,after.strength)<.10)continue;
    evidence.push({distance:after.distance-before.distance,reprise:after.reprise-before.reprise,beforeReprise:before.reprise,afterReprise:after.reprise});
   }
   if(evidence.length!==2)continue;
   // Use the smaller signal instead of increasing confidence merely
   // because a broadband transient appears in two bands.
   rows.push({distance:Math.min(...evidence.map(x=>x.distance)),reprise:Math.min(...evidence.map(x=>x.reprise)),beforeReprise:Math.max(...evidence.map(x=>x.beforeReprise)),afterReprise:Math.min(...evidence.map(x=>x.afterReprise))});
  }
  const windows=rows.length,worsened=rows.filter(r=>r.distance>10&&r.reprise>10).length;
  const medianDistanceChangeMs=windows?median(rows.map(r=>r.distance)):null,medianRepriseChangeMs=windows?median(rows.map(r=>r.reprise)):null;
  // An existing first-pass/reprise relationship is not arbitrary zero
  // phase. If both bands independently repeat within 20 ms, then both
  // depart by >=60 ms, protect that recurring groove irrespective of
  // absolute phase, which can be intentionally syncopated.
  const brokenPreviouslyStable=rows.filter(r=>r.beforeReprise<=20&&r.afterReprise>=60).length;
  const regression=windows>=4&&(brokenPreviouslyStable/windows>=.75||
   worsened/windows>=.75&&medianDistanceChangeMs!>=25&&medianRepriseChangeMs!>=25);
  summaries.push({role,subdivision,windows,worsened,brokenPreviouslyStable,medianDistanceChangeMs,medianRepriseChangeMs,regression});
 }
 return {status:summaries.some(r=>r.regression)?"regression" as const:summaries.some(r=>r.windows>=4)?"no-proven-regression" as const:"inconclusive" as const,summaries};
}
