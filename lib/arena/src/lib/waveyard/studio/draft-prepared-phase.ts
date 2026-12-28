import type {NativeClockRefinement} from "./native-clock-refinement";
import type {describeSourcePulseCorroboration,measureCoherentPulse} from "./native-coherent-pulse";
import type {qualifyLocalVocalPhraseClock} from "./native-local-vocal-phrase";
import {matchPreparedVocalAttacks} from "./native-vocal-loop-timing";
type Pulse=NonNullable<ReturnType<typeof measureCoherentPulse>>;
type PulseWitness=ReturnType<typeof describeSourcePulseCorroboration>;
const ms=(n:number)=>n/44.1;
const wrap=(x:number,p:number)=>((x+p/2)%p+p)%p-p/2;
const sha=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
const ordered=(g:readonly number[],span:number)=>g.length>=96&&g.length<=5000&&g.every((x,i)=>Number.isFinite(x)&&x>=0&&x<span&&(!i||x>g[i-1]!));
type QualifiedClock={sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;grid:readonly number[];fit:NativeClockRefinement;witness:"raw-spectral"|"independent-grid-and-three-two-drum"};
const scoreableFit=(f:NativeClockRefinement)=>Number.isFinite(f.periodMs)&&f.periodMs>=250&&f.periodMs<=1500&&Number.isFinite(f.interceptMs)&&Number.isFinite(f.bpm)&&Math.abs(f.bpm-60000/f.periodMs)<=.01&&f.coverage>=.95&&f.coverage<=1&&f.residualRmsMs>=0&&f.residualRmsMs<=35&&f.quarterBpms.length===4&&f.quarterBpms.every(x=>Number.isFinite(x)&&Math.abs(x-f.bpm)<=.15);
/** An offbeat-heavy source can have strong independent mix/drum beat-grid
 * agreement even when its broadband novelty has no Fourier peak at that
 * metrical family. Only the independently measured 3:2 drum subdivision
 * corroborates this alternate witness; a grid alone never suffices.
 * The caller derives every measurement from checksum-verified PCM. */
export function qualifyDraftPhaseClock(input:{
 sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;grid:readonly number[];fit:NativeClockRefinement;confidence:number;
 rawPulse:PulseWitness;rawGridFit?:NativeClockRefinement|null;isolatedGridFit?:NativeClockRefinement|null;rawConfidence?:number;isolatedConfidence?:number;threeTwoDrum?:Pulse|null;
}):QualifiedClock|null{
 const {sourceChecksumSha256,drumChecksumSha256,frames,grid,fit,confidence,rawPulse,rawGridFit:raw,isolatedGridFit:drum,threeTwoDrum:p}=input;
 if(!sha(sourceChecksumSha256)||!sha(drumChecksumSha256)||sourceChecksumSha256===drumChecksumSha256||!Number.isSafeInteger(frames)||frames<44100*45||frames>44100*540||
  !ordered(grid,ms(frames))||!scoreableFit(fit)||!Number.isFinite(confidence)||confidence<.7||confidence>1)return null;
 // Bind the submitted physical clock to its exact grid, not merely the BPM.
 const residual=Math.sqrt(grid.reduce((s,t,i)=>s+(t-fit.interceptMs-i*fit.periodMs)**2,0)/grid.length);
 if(!Number.isFinite(residual)||Math.abs(residual-fit.residualRmsMs)>1)return null;
 const base={sourceChecksumSha256,drumChecksumSha256,frames,grid,fit};
 if(rawPulse.status!=="unverified"&&Math.abs(rawPulse.bpm-fit.bpm)<=.16)return {...base,witness:"raw-spectral"};
 if(rawPulse.status!=="unverified"||!["no common physical subdivision estimate","insufficient whole-source pulse evidence"].includes(rawPulse.reason))return null;
 if(!raw||!drum||!scoreableFit(raw)||!scoreableFit(drum)||!Number.isFinite(input.rawConfidence)||input.rawConfidence!<.85||input.rawConfidence!>1||
  !Number.isFinite(input.isolatedConfidence)||input.isolatedConfidence!<.8||input.isolatedConfidence!>1||!p||!p.stable||p.train<.15||p.quarters.length!==4||
  p.quarters.some(q=>q.strength<.12)||p.maxPhaseDegrees>25||!p.runner||p.train<p.runner.strength*1.35||Math.abs(p.bpm/1.5-fit.bpm)>.10)return null;
 // Independent source and isolated grid phases must agree at both ends,
 // including the physically selected grid, rather than averaging conflicting
 // tempo/phase readings into an apparently precise estimate.
 const same=(a:NativeClockRefinement,b:NativeClockRefinement)=>{
  const count=Math.round(ms(frames)/fit.periodMs),phase=(i:number)=>Math.abs(wrap(a.interceptMs-b.interceptMs+i*(a.periodMs-b.periodMs),fit.periodMs));
  return Math.abs(a.periodMs/b.periodMs-1)<=.0005&&phase(0)<=10&&phase(count)<=15&&a.quarterBpms.every((v,i)=>Math.abs(v-b.quarterBpms[i]!)<=.15);
 };
 if(!same(raw,drum)||!same(raw,fit)||!same(drum,fit))return null;
 return {...base,witness:"independent-grid-and-three-two-drum"};
}
type LocalClock=NonNullable<ReturnType<typeof qualifyLocalVocalPhraseClock>>;
type DraftClock=QualifiedClock|LocalClock;
type Interval={startFrame:number;endFrame:number};
type PhaseRow={n:number;eligible:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
type PhaseProof={beats:PhaseRow[];sourceAttacks:PhaseRow[];preparedAttacks:PhaseRow[]};
const nearestLag=(g:readonly number[],t:number)=>{
 if(t<g[0]!||t>g.at(-1)!)return null;let lo=0,hi=g.length;while(lo<hi){const m=(lo+hi)>>>1;if(g[m]!<t)lo=m+1;else hi=m;}
 const a=g[lo-1],b=g[lo];return a===undefined?t-b!:b===undefined?t-a:Math.abs(t-a)<=Math.abs(t-b)?t-a:t-b;
};
const validEvents=(a:readonly number[],span:number)=>a.length>0&&a.length<=20000&&a.every((t,i)=>Number.isFinite(t)&&t>=0&&t<span&&(!i||t>a[i-1]!));
/** Local fallback needs independently identifiable prepared attacks. A dense
 * pair of neighbouring consonants must not both claim the same measured
 * transient. Keep only mutually closest events with a 12ms runner-up margin.
 * Unmatched source attacks stay in the proof denominator. */
function matchLocalPreparedAttacks(source:readonly number[],prepared:readonly number[],ratio:number){
 const projected=source.map(t=>t*ratio),matches=new Map<number,number>();
 const nearest=(events:readonly number[],t:number)=>{
  let lo=0,hi=events.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(events[mid]!<t)lo=mid+1;else hi=mid;}
  const candidates=[lo-2,lo-1,lo,lo+1].filter(i=>i>=0&&i<events.length).sort((a,b)=>Math.abs(events[a]!-t)-Math.abs(events[b]!-t));
  const i=candidates[0],runner=candidates[1];
  if(i===undefined||Math.abs(events[i]!-t)>65||(runner!==undefined&&Math.abs(events[runner]!-t)-Math.abs(events[i]!-t)<12))return null;
  return i;
 };
 for(const [i,t] of projected.entries()){
  const j=nearest(prepared,t);
  if(j!==null&&nearest(projected,prepared[j]!)===i)matches.set(source[i]!,prepared[j]!);
 }
 return matches;
}

/** Report-only whole-clip suggestion for an already rough-positioned,
 * immutable prepared vocal slice. No new render, pitch, tempo, edit or
 * learning. Compare the same original rhythmic events to the actual
 * prepared vocal, not their absolute distance to a beat. Backing must be
 * one verified native pass and no other vocal overlap may be introduced. */
export function proposeDraftPreparedPhase(input:{
 lead:DraftClock;donor:DraftClock;vocalChecksumSha256:string;ratio:number;preparedFrames:number;clipStartFrame:number;clipFrames:number;parentStartFrame:number;
 backingStartFrame:number;backingSourceOffsetFrame:number;backingFrames:number;targetFrames:number;
 voicedAttacksMs:readonly number[];preparedAttacksMs:readonly number[];otherVocalIntervals:readonly Interval[];
}):{deltaMs:number;proposedStartFrame:number;proof:PhaseProof;leadWitness:DraftClock["witness"];donorWitness:DraftClock["witness"]}|null{
 const {lead,donor,vocalChecksumSha256,ratio,preparedFrames,clipStartFrame,clipFrames,parentStartFrame,backingStartFrame,backingSourceOffsetFrame,backingFrames,targetFrames,voicedAttacksMs,preparedAttacksMs,otherVocalIntervals}=input;
 if(!sha(vocalChecksumSha256)||lead.sourceChecksumSha256===donor.sourceChecksumSha256||!Number.isFinite(ratio)||ratio<.75||ratio>1.33||
  ![preparedFrames,clipStartFrame,clipFrames,parentStartFrame,backingStartFrame,backingSourceOffsetFrame,backingFrames,targetFrames].every(Number.isSafeInteger)||
  preparedFrames!==Math.round(donor.frames*ratio)||clipFrames<44100*8||clipStartFrame<0||parentStartFrame<0||parentStartFrame+clipFrames>preparedFrames||
  backingStartFrame<0||backingSourceOffsetFrame<0||backingFrames<=0||backingSourceOffsetFrame+backingFrames>lead.frames||
  backingStartFrame+backingFrames>targetFrames||clipStartFrame<backingStartFrame||clipStartFrame+clipFrames>backingStartFrame+backingFrames||
  Math.abs(donor.fit.periodMs*ratio/lead.fit.periodMs-1)>.015||
  !validEvents(voicedAttacksMs,ms(donor.frames))||!validEvents(preparedAttacksMs,ms(preparedFrames)))return null;
 const period=lead.fit.periodMs;
 const sourceFrom=ms(parentStartFrame)/ratio,sourceTo=ms(parentStartFrame+clipFrames)/ratio,span=sourceTo-sourceFrom;
 const localLead=lead.witness==="local-original-and-drums-heldout",localDonor=donor.witness==="local-original-and-drums-heldout";
 if(localLead!==localDonor)return null;
 let deltaMs:number,beatEvidence:readonly number[]=donor.grid;
 if(lead.witness==="local-original-and-drums-heldout"&&donor.witness==="local-original-and-drums-heldout"){
  // Draft-only local fallback: each clock independently verified the same
  // native beat level and phase on raw mix AND isolated drums. Train the
  // translation on alternating donor beats, then score the withheld beats
  // and original/prepared vocal attacks across all four clip quarters.
  const at=ms(clipStartFrame-parentStartFrame-backingStartFrame+backingSourceOffsetFrame);
  if(clipFrames<44100*16||clipFrames>44100*40||
    donor.range.startMs>sourceFrom||donor.range.endMs<sourceTo||
    lead.range.startMs>at+sourceFrom*ratio-150||lead.range.endMs<at+sourceTo*ratio+150)return null;
  const grid=donor.grid.filter(t=>t>=sourceFrom&&t<sourceTo);
  const train=grid.filter((_,i)=>i%2===0),held=grid.filter((_,i)=>i%2===1);
  const median=(xs:number[])=>[...xs].sort((x,y)=>x-y)[Math.floor(xs.length/2)]!;
  const halves=[0,1].map(q=>train.filter(t=>t>=sourceFrom+span*q/2&&t<sourceFrom+span*(q+1)/2)
   .flatMap(t=>{const lag=nearestLag(lead.grid,at+t*ratio);return lag===null?[]:[wrap(lag,period)];}));
  if(halves.some(h=>h.length<6))return null;
  const left=median(halves[0]!),right=median(halves[1]!);
  if(Math.sign(left)!==Math.sign(right)||Math.abs(left-right)>15)return null;
  deltaMs=Math.round(-median(halves.flat()));
  beatEvidence=held;
 }else{
  if(!("interceptMs" in lead.fit)||!("interceptMs" in donor.fit))return null;
  const leadOrigin=ms(backingStartFrame-backingSourceOffsetFrame)+lead.fit.interceptMs,donorOrigin=ms(clipStartFrame-parentStartFrame)+donor.fit.interceptMs*ratio;
  deltaMs=Math.round(wrap(leadOrigin-donorOrigin,period));
 }
 const proposedStartFrame=clipStartFrame+Math.round(deltaMs*44.1);
 if(Math.abs(deltaMs)<10||Math.abs(deltaMs)>150||proposedStartFrame<backingStartFrame||proposedStartFrame+clipFrames>backingStartFrame+backingFrames)return null;
 const overlap=(a:number,b:number,c:Interval)=>Math.max(0,Math.min(b,c.endFrame)-Math.max(a,c.startFrame));
 if(otherVocalIntervals.some(x=>!Number.isSafeInteger(x.startFrame)||!Number.isSafeInteger(x.endFrame)||x.startFrame<0||x.endFrame<=x.startFrame||
  overlap(proposedStartFrame,proposedStartFrame+clipFrames,x)>overlap(clipStartFrame,clipStartFrame+clipFrames,x)))return null;
 const matched=localLead?matchLocalPreparedAttacks(voicedAttacksMs,preparedAttacksMs,ratio):matchPreparedVocalAttacks(voicedAttacksMs,preparedAttacksMs,ratio);
 const mean=(a:number[])=>a.reduce((s,v)=>s+v,0)/Math.max(1,a.length),p90=(a:number[])=>[...a].sort((x,y)=>x-y)[Math.floor(.9*a.length)]??Infinity;
 // Short phrases still need two independently populated halves with the same
 // minimum event counts. Tighten residual/improvement gates, never fill gaps.
 const short=clipFrames<44100*16,parts=short?2:4;
 const evaluate=(events:readonly number[],actual:boolean):PhaseRow[]=>Array.from({length:parts},(_,q)=>{
  const selected=events.filter(t=>t>=sourceFrom+span*q/parts&&t<sourceFrom+span*(q+1)/parts);
  const rows=selected.flatMap(t=>{
   const a=actual?matched.get(t):t*ratio;if(a===undefined||a<ms(parentStartFrame)||a>=ms(parentStartFrame+clipFrames))return [];
   const t0=ms(clipStartFrame-parentStartFrame-backingStartFrame+backingSourceOffsetFrame)+a;
   const t1=ms(proposedStartFrame-clipStartFrame)+t0,source=nearestLag(donor.grid,t),before=nearestLag(lead.grid,t0),after=nearestLag(lead.grid,t1);
   if(source===null||before===null||after===null)return [];
   return [{before:Math.abs(wrap(before-source*ratio,period)),after:Math.abs(wrap(after-source*ratio,period))}];
  });
  return {n:rows.length,eligible:selected.length,beforeMeanMs:mean(rows.map(r=>r.before)),afterMeanMs:mean(rows.map(r=>r.after)),beforeP90Ms:p90(rows.map(r=>r.before)),afterP90Ms:p90(rows.map(r=>r.after))};
 });
 const proof={beats:evaluate(beatEvidence,false),sourceAttacks:evaluate(voicedAttacksMs,false),preparedAttacks:evaluate(voicedAttacksMs,true)};
 const pass=(rows:PhaseRow[],n:number,c:number)=>rows.every(q=>q.n>=n&&q.n>=c*q.eligible&&q.afterMeanMs<=(short?25:35)&&q.afterP90Ms<=(short?50:80)&&q.beforeMeanMs-q.afterMeanMs>=(short?20:15)&&q.beforeP90Ms-q.afterP90Ms>=(short?15:10));
 if(!pass(proof.beats,localLead?3:6,.9)||!pass(proof.sourceAttacks,5,.95)||!pass(proof.preparedAttacks,5,.7))return null;
 return {deltaMs,proposedStartFrame,proof,leadWitness:lead.witness,donorWitness:donor.witness};
}


/** Reassemble consecutive immutable prepared-cache reads within the existing
 * 15-second range budget. Do not re-render, crossfade, pad, or skip missing
 * samples. At most 120s of a draft plus bounded analysis margins. */
export async function assembleDraftPreparedWindow(input:{from:number;to:number;preparedFrames:number;read:(from:number,to:number)=>Promise<Float32Array|null>}):Promise<Float32Array|null>{
 const {from,to,preparedFrames,read}=input;
 if(![from,to,preparedFrames].every(Number.isSafeInteger)||from<0||to<=from||to>preparedFrames||to-from>44100*121)return null;
 const out=new Float32Array((to-from)*2),chunkFrames=44100*10;
 for(let at=from;at<to;){const end=Math.min(to,at+chunkFrames),part=await read(at,end);if(!part||part.length!==(end-at)*2)return null;out.set(part,(at-from)*2);at=end;}
 return out;
}
