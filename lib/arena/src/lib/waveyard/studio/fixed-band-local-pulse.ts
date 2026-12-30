import {weightedPulseEnvelopeSet,pulseWrap} from "./native-coherent-pulse";
import {measureAliasTimelinePulse} from "./native-meter-alias";

type Envelopes=ReturnType<typeof weightedPulseEnvelopeSet>;
export type LocalPulseBand="all"|"low"|"middle"|"upper";
const BANDS:readonly LocalPulseBand[]=["all","low","middle","upper"];
const wrap=(cycles:number)=>pulseWrap(cycles*360)/360;
const mean=(v:readonly number[])=>Math.atan2(v.reduce((s,x)=>s+Math.sin(2*Math.PI*x),0),v.reduce((s,x)=>s+Math.cos(2*Math.PI*x),0))/(2*Math.PI);
type CoarseWindow={lo:number;hi:number;mid:number;holdLo:number;holdHi:number;holdMid:number;bpm:number};
export type LocalPulsePhaseSample={midMs:number;bpm:number;rawStrength:number;drumStrength:number;rawPhase:number;drumPhase:number};
export type LocalPulseAnchor={midMs:number;bpm:number;phase:number;cycle:number};
export type LocalPulseWithheld={midMs:number;absoluteCycleError:number};
export type FixedBandLocalPulseIsland={band:LocalPulseBand;startMs:number;endMs:number;anchors:LocalPulseAnchor[];heldOut:LocalPulseWithheld[];trainingAttempted:number;trainingQualified:number};

/** Validate distinct raw and isolated-drum phases and unwrap only a contiguous
 * island. A missing withheld observation is a failed check, not a smaller
 * denominator. The last holdout (outside the trained span) is deliberately not
 * supplied by the caller. No source phase extrapolation or global beat count. */
export function verifyLocalPulseIsland(band:LocalPulseBand,training:readonly LocalPulsePhaseSample[],held:readonly LocalPulsePhaseSample[]):FixedBandLocalPulseIsland|null{
 if(!BANDS.includes(band)||training.length<9||training.length%3!==0||held.length!==training.length/3-1)return null;
 const first=training[0]!.midMs;
 if(training.some((x,i)=>Math.abs(x.midMs-(first+16000*Math.floor(i/3)+4000*(i%3)))>1e-6)||
    held.some((x,i)=>Math.abs(x.midMs-(first+16000*i+12000))>1e-6))return null;
 const good=(x:LocalPulsePhaseSample)=>[x.midMs,x.bpm,x.rawStrength,x.drumStrength,x.rawPhase,x.drumPhase].every(Number.isFinite)&&x.midMs>=0&&x.bpm>=45&&x.bpm<=240&&Math.min(x.rawStrength,x.drumStrength)>=.1&&Math.max(x.rawStrength,x.drumStrength)<=1&&Math.abs(wrap(x.rawPhase-x.drumPhase))<=.13;
 if(training.some((x,i)=>!Number.isFinite(x.midMs)||i>0&&x.midMs<=training[i-1]!.midMs)||held.some((x,i)=>!Number.isFinite(x.midMs)||i>0&&x.midMs<=held[i-1]!.midMs))return null;
 const anchors:LocalPulseAnchor[]=[];
 for(const x of training){if(!good(x))continue;
  const phase=mean([x.rawPhase,x.drumPhase]),last=anchors.at(-1);
  if(!last){anchors.push({midMs:x.midMs,bpm:x.bpm,phase,cycle:phase});continue;}
  const delta=x.midMs-last.midMs,expected=(x.bpm+last.bpm)*delta/120000,cycle=phase+Math.round(last.cycle+expected-phase);
  if(delta<=0||delta>12000||cycle<=last.cycle||Math.abs(cycle-last.cycle-expected)>.25)return null;
  anchors.push({midMs:x.midMs,bpm:x.bpm,phase,cycle});
 }
 if(anchors.length<9||anchors.length/training.length<.85)return null;
 const withheld:LocalPulseWithheld[]=[];
 for(const x of held){
  if(!good(x))return null;
  const i=anchors.findIndex(a=>a.midMs>=x.midMs);
  if(i<=0||anchors[i]!.midMs===x.midMs)return null;
  const a=anchors[i-1]!,b=anchors[i]!,cycle=a.cycle+(b.cycle-a.cycle)*(x.midMs-a.midMs)/(b.midMs-a.midMs);
  const error=Math.abs(wrap(mean([x.rawPhase,x.drumPhase])-cycle));
  if(error>.15)return null;
  withheld.push({midMs:x.midMs,absoluteCycleError:error});
 }
 return {band,startMs:anchors[0]!.midMs,endMs:anchors.at(-1)!.midMs,anchors,heldOut:withheld,trainingAttempted:training.length,trainingQualified:anchors.length};
}

function peak(env:Envelopes[LocalPulseBand],seed:number,w:Pick<CoarseWindow,"lo"|"hi"|"mid"|"holdLo"|"holdHi">){
 const rows=[];for(let bpm=seed*.92;bpm<=seed*1.08;bpm+=.1){const p=measureAliasTimelinePulse(env,[0],bpm,w.lo,w.hi);rows.push({bpm,...p});}
 rows.sort((a,b)=>b.strength-a.strength);const best=rows[0]!,runner=rows.find(x=>Math.abs(x.bpm-best.bpm)>2.5);
 if(!runner||runner.strength<=0||best.strength<.1||best.strength<1.35*runner.strength)return null;
 const held=measureAliasTimelinePulse(env,[0],best.bpm,w.holdLo,w.holdHi);if(held.strength<.1)return null;
 return {bpm:best.bpm,phase:wrap(best.phaseDegrees/360+best.bpm*w.mid/60000)};
}

/** Independent fixed-band clock observations. Train 12 seconds, withhold 4.
 * Band choice cannot chase a desired mix: every predetermined band is measured,
 * with a contiguous same-band run of at least three coarse windows. A caller
 * must bind both exact source identities before using this evidence, and must
 * separately establish target orientation and actual rendered vocal timing.
 * This function has no rendering authority. */
export function measureFixedBandLocalPulseIslands(raw:Envelopes,drums:Envelopes,seedBpm:number,durationMs:number):FixedBandLocalPulseIsland[]{
 if(raw===drums||!Number.isFinite(seedBpm)||seedBpm<50||seedBpm>220||!Number.isFinite(durationMs)||durationMs<45000||durationMs>600000||
  BANDS.some(b=>raw[b].envelope===drums[b].envelope||raw[b].envelope.length!==drums[b].envelope.length||raw[b].frameMs!==drums[b].frameMs||
   raw[b].frameMs<=0||raw[b].frameMs>30||60000/(seedBpm*1.08)<8*raw[b].frameMs||
   Math.abs(raw[b].envelope.length*raw[b].frameMs-durationMs)>100||!raw[b].envelope.every(Number.isFinite)||!drums[b].envelope.every(Number.isFinite)))return [];
 const result:FixedBandLocalPulseIsland[]=[];
 for(const band of BANDS){
  const groups:CoarseWindow[][]=[];
  for(let lo=0;lo+16000<=durationMs;lo+=16000){
   const w={lo,hi:lo+12000,mid:lo+6000,holdLo:lo+12000,holdHi:lo+16000,holdMid:lo+14000};
   const a=peak(raw[band],seedBpm,w),b=peak(drums[band],seedBpm,w);
   if(!a||!b||Math.abs(a.bpm-b.bpm)>.5||Math.abs(wrap(a.phase-b.phase))>.12)continue;
   if(!groups.length||w.mid-groups.at(-1)!.at(-1)!.mid!==16000)groups.push([]);
   groups.at(-1)!.push({...w,bpm:(a.bpm+b.bpm)/2});
  }
  for(const group of groups.filter(g=>g.length>=3)){
   const bpmAt=(t:number)=>{if(t<=group[0]!.mid)return group[0]!.bpm;if(t>=group.at(-1)!.mid)return group.at(-1)!.bpm;const i=group.findIndex(x=>x.mid>=t),a=group[i-1]!,b=group[i]!;return a.bpm+(b.bpm-a.bpm)*(t-a.mid)/(b.mid-a.mid);};
   const sample=(midMs:number):LocalPulsePhaseSample=>{const bpm=bpmAt(midMs),a=measureAliasTimelinePulse(raw[band],[0],bpm,midMs-2000,midMs+2000),b=measureAliasTimelinePulse(drums[band],[0],bpm,midMs-2000,midMs+2000);
    return {midMs,bpm,rawStrength:a.strength,drumStrength:b.strength,rawPhase:wrap(a.phaseDegrees/360+bpm*midMs/60000),drumPhase:wrap(b.phaseDegrees/360+bpm*midMs/60000)};};
   const train=group.flatMap(g=>[g.lo+2000,g.lo+6000,g.lo+10000].map(sample)),held=group.slice(0,-1).map(g=>sample(g.holdMid));
   const proof=verifyLocalPulseIsland(band,train,held);if(proof)result.push(proof);
  }
 }
 return result;
}

export type LocalPulseRateComparison={sourceMs:number;timelineMs:number;leadSourceMs:number;sourceBand:LocalPulseBand;leadBand:LocalPulseBand;sourceBpm:number;leadBpm:number;expectedOutputBpm:number;differenceBpm:number;measuredLocalRatio:number};
type LeadPass={timelineStartFrame:number;durationFrames:number;sourceOffsetFrame:number};
/** Compare only the physical rate of independently qualified source and
 * backing islands on the exact accepted affine placement. Different bands
 * may establish the same physical rate without authorizing a phase or
 * downbeat relationship. Overlapping bands are chosen by source-only
 * withheld quality, not by how well they match the other track. */
export function compareLocalPulseIslandRates(input:{source:readonly FixedBandLocalPulseIsland[];lead:readonly FixedBandLocalPulseIsland[];ratio:number;entryFrame:number;leadPasses:readonly LeadPass[]}):LocalPulseRateComparison[]{
 const {source,lead,ratio,entryFrame,leadPasses}=input;
 if(!Number.isFinite(ratio)||ratio<.75||ratio>1.33||!Number.isSafeInteger(entryFrame)||entryFrame<0||
  leadPasses.some((p,i)=>!Number.isSafeInteger(p.timelineStartFrame)||p.timelineStartFrame<0||!Number.isSafeInteger(p.durationFrames)||p.durationFrames<=0||!Number.isSafeInteger(p.sourceOffsetFrame)||p.sourceOffsetFrame<0||i>0&&p.timelineStartFrame<leadPasses[i-1]!.timelineStartFrame+leadPasses[i-1]!.durationFrames))return [];
 const quality=(i:FixedBandLocalPulseIsland)=>Math.max(...i.heldOut.map(h=>h.absoluteCycleError));
 const covering=(xs:readonly FixedBandLocalPulseIsland[],t:number)=>{
  const observed=xs.filter(x=>x.startMs<=t&&t<=x.endMs&&x.heldOut.length>=2&&x.anchors.length>=9)
   .flatMap(island=>{const bpm=bpmAt(island,t);return bpm===null||!Number.isFinite(bpm)||bpm<45||bpm>240?[]:[{island,bpm}];});
  // Multiple qualifying bands that disagree on local physical tempo are
  // ambiguous, even when one has a smaller phase residual. Never select
  // the band which happens to make the proposed mashup look better.
  if(!observed.length||Math.max(...observed.map(x=>x.bpm))-Math.min(...observed.map(x=>x.bpm))>.5)return undefined;
  return observed.sort((a,b)=>quality(a.island)-quality(b.island)||b.island.heldOut.length-a.island.heldOut.length||BANDS.indexOf(a.island.band)-BANDS.indexOf(b.island.band))[0]!;
 };
 function bpmAt(island:FixedBandLocalPulseIsland,time:number):number|null{
  const i=island.anchors.findIndex(a=>a.midMs>=time);if(i<0)return null;
  if(i===0)return time===island.anchors[0]!.midMs?island.anchors[0]!.bpm:null;
  const a=island.anchors[i-1]!,b=island.anchors[i]!;if(b.midMs-a.midMs>12000)return null;
  return a.bpm+(b.bpm-a.bpm)*(time-a.midMs)/(b.midMs-a.midMs);
 }
 const rows:LocalPulseRateComparison[]=[];
 for(const t of [...new Set(source.flatMap(x=>x.anchors.map(a=>a.midMs)))].sort((a,b)=>a-b)){
  const s=covering(source,t);if(!s)continue;
  const y=entryFrame+t*44.1*ratio,pass=leadPasses.find(p=>y>=p.timelineStartFrame&&y<p.timelineStartFrame+p.durationFrames);
  if(!pass)continue;
  const sourceBpm=s.bpm,leadSourceMs=(y-pass.timelineStartFrame+pass.sourceOffsetFrame)/44.1,l=covering(lead,leadSourceMs);
  if(!l)continue;const leadBpm=l.bpm;
  const expectedOutputBpm=sourceBpm/ratio;
  rows.push({sourceMs:t,timelineMs:y/44.1,leadSourceMs,sourceBand:s.island.band,leadBand:l.island.band,sourceBpm,leadBpm,expectedOutputBpm,differenceBpm:expectedOutputBpm-leadBpm,measuredLocalRatio:sourceBpm/leadBpm});
 }
 return rows;
}
