/**
 * Conservative observed-event pulse tracker. Candidate ONLY: this never
 * writes a warp, changes playback, fills a rest or claims to find the meter.
 * A caller must verify the source hash and independently established meter
 * and two consecutive seed ordinals, then supply two distinct observed
 * event channels. Absence of an event is not absence of music.
 */
export type PulseEvent={timeMs:number;confidence:number};
export type PulseEvidence={
  sourceId:string; meterId:string; evidenceId:string;
  events:readonly PulseEvent[];
};
export type PulseSeed={
  sourceId:string; meterId:string; nominalPeriodMs:number;
  firstOrdinal:number; firstMs:number; secondMs:number;
  // Verified interval covered by both evidence streams. Do not infer or
  // extrapolate beyond it, even if the next predicted beat seems obvious.
  endMs:number;
};
export type ObservedPulse={
  ordinal:number; timeMs:number; corroboratingMs:number;
  primaryIndex:number; corroboratingIndex:number;
};
export type PulseIsland={
  status:"observed-to-boundary"|"unverified"|"abstained";
  reason:"covered-end"|"invalid-evidence"|"seed-not-corroborated"|"insufficient-pulse"|"ambiguous-pulse";
  pulses:ObservedPulse[];
  nextOrdinal:number;
  searchWindowMs?:readonly [number,number];
  observedThroughMs:number|null;
};

const MIN_CONFIDENCE=.8;
const MAX_DISAGREEMENT_MS=20;
const NOMINAL_RANGE=.10;
const LOCAL_RANGE=.08;
const MIN_CONFIRMED_PULSES=11;

function validEvidence(e:PulseEvidence):boolean{
  return !!e.sourceId && !!e.meterId && !!e.evidenceId &&
    e.events.every((p,i)=>Number.isFinite(p.timeMs)&&p.timeMs>=0&&
      Number.isFinite(p.confidence)&&p.confidence>=0&&p.confidence<=1&&
      (i===0||p.timeMs>e.events[i-1]!.timeMs));
}
function lowerBound(e:readonly PulseEvent[],t:number){
  let lo=0,hi=e.length;
  while(lo<hi){const m=(lo+hi)>>>1;if(e[m]!.timeMs<t)lo=m+1;else hi=m;}
  return lo;
}
function strongIn(e:readonly PulseEvent[],lo:number,hi:number,after=-1):number[]{
  const ids:number[]=[];
  for(let i=Math.max(after+1,lowerBound(e,lo));i<e.length&&e[i]!.timeMs<=hi;i++)
    if(e[i]!.confidence>=MIN_CONFIDENCE)ids.push(i);
  return ids;
}
type Pair={a:number;b:number};
type PairResult={kind:"unique";pair:Pair}|{kind:"missing"|"ambiguous"};
/**
 * Two-waveform agreement is not itself proof of a beat: the verified seeds,
 * bounded period and unique observed continuation are also required. Count a
 * single genuinely corroborated pair only; no strongest-onset tiebreaker.
 */
function uniquePair(a:PulseEvidence,b:PulseEvidence,lo:number,hi:number,lastA=-1,lastB=-1,coveredEndMs=Infinity):PairResult{
  const candidates:Pair[]=[];
  for(const ai of strongIn(a.events,lo,Math.min(hi,coveredEndMs),lastA)){
    const t=a.events[ai]!.timeMs;
    for(const bi of strongIn(b.events,t-MAX_DISAGREEMENT_MS,Math.min(t+MAX_DISAGREEMENT_MS,coveredEndMs),lastB))
      candidates.push({a:ai,b:bi});
  }
  return candidates.length===1?{kind:"unique",pair:candidates[0]!}:
    {kind:candidates.length?"ambiguous":"missing"};
}
function median(v:readonly number[]):number{
  const s=[...v].sort((a,b)=>a-b);
  return s[Math.floor(s.length/2)]!;
}
export function trackObservedPulseIsland(primary:PulseEvidence,secondary:PulseEvidence,seed:PulseSeed):PulseIsland{
  const pulses:ObservedPulse[]=[];
  const result=(status:PulseIsland["status"],reason:PulseIsland["reason"],searchWindowMs?:readonly[number,number]):PulseIsland=>({
    status,reason,pulses,nextOrdinal:pulses.length?pulses.at(-1)!.ordinal+1:seed.firstOrdinal,
    searchWindowMs,observedThroughMs:pulses.at(-1)?.timeMs??null,
  });
  if(!validEvidence(primary)||!validEvidence(secondary)||
      primary.evidenceId===secondary.evidenceId||
      primary.sourceId!==seed.sourceId||secondary.sourceId!==seed.sourceId||
      primary.meterId!==seed.meterId||secondary.meterId!==seed.meterId||
      !Number.isSafeInteger(seed.firstOrdinal)||seed.firstOrdinal<0||
      ![seed.nominalPeriodMs,seed.firstMs,seed.secondMs,seed.endMs].every(Number.isFinite)||
      seed.nominalPeriodMs<200||seed.nominalPeriodMs>2000||
      seed.firstMs<0||seed.firstMs>=seed.secondMs||seed.secondMs>seed.endMs||
      Math.abs((seed.secondMs-seed.firstMs)/seed.nominalPeriodMs-1)>NOMINAL_RANGE)
    return result("unverified","invalid-evidence");
  const first=uniquePair(primary,secondary,seed.firstMs-MAX_DISAGREEMENT_MS,seed.firstMs+MAX_DISAGREEMENT_MS,-1,-1,seed.endMs);
  if(first.kind!=="unique")return result("unverified","seed-not-corroborated");
  const second=uniquePair(primary,secondary,seed.secondMs-MAX_DISAGREEMENT_MS,seed.secondMs+MAX_DISAGREEMENT_MS,first.pair.a,first.pair.b,seed.endMs);
  if(second.kind!=="unique")return result("unverified","seed-not-corroborated");
  const append=(pair:Pair)=>{
    pulses.push({ordinal:seed.firstOrdinal+pulses.length,timeMs:primary.events[pair.a]!.timeMs,
      corroboratingMs:secondary.events[pair.b]!.timeMs,primaryIndex:pair.a,corroboratingIndex:pair.b});
  };
  const measuredPeriod=primary.events[second.pair.a]!.timeMs-primary.events[first.pair.a]!.timeMs;
  if(Math.abs(measuredPeriod/seed.nominalPeriodMs-1)>NOMINAL_RANGE)return result("unverified","seed-not-corroborated");
  append(first.pair);append(second.pair);
  const recent=[measuredPeriod];
  const minNominal=seed.nominalPeriodMs*(1-NOMINAL_RANGE);
  const maxNominal=seed.nominalPeriodMs*(1+NOMINAL_RANGE);
  while(true){
    const previous=pulses.at(-1)!;
    const local=median(recent);
    // An ordinal advances exactly once from the last *observed* event.
    // Nothing is rounded against an independently drifting song-origin phase.
    // The fixed metrical range prevents gradual halving/doubling.
    const minInterval=Math.max(minNominal,local*(1-LOCAL_RANGE));
    const maxInterval=Math.min(maxNominal,local*(1+LOCAL_RANGE));
    const lo=previous.timeMs+minInterval;
    const hi=Math.min(previous.timeMs+maxInterval,seed.endMs);
    if(lo>seed.endMs)
      return result(pulses.length>=MIN_CONFIRMED_PULSES?"observed-to-boundary":"unverified","covered-end");
    const found=uniquePair(primary,secondary,lo,hi,previous.primaryIndex,previous.corroboratingIndex,seed.endMs);
    if(found.kind!=="unique"){
      // A missing event straddling the covered end is still unknown, not
      // silently marked complete. The caller can explicitly narrow coverage.
      return result("abstained",found.kind==="ambiguous"?"ambiguous-pulse":"insufficient-pulse",[lo,hi]);
    }
    const nextTime=primary.events[found.pair.a]!.timeMs;
    recent.push(nextTime-previous.timeMs);if(recent.length>3)recent.shift();
    append(found.pair);
  }
}
