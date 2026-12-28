import { fftInPlace } from "../worker-local/analysis-engine";
import type { VocalPitchFrame } from "../types/vocal-analysis";
import type { MashupSegment, MashupPlan } from "./mashup";

type PitchWindow = { atMs: number; chroma: number[] };
type PitchBank = { windows: PitchWindow[]; hopMs: number; durationMs: number };
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const pc = (m: number) => (m % 12 + 12) % 12;
const mean = (x: readonly number[]) => x.length ? x.reduce((a,b)=>a+b,0)/x.length : 0;

/** Measure actual pitch-class peaks, rather than interpreting weak global key labels.
 * Independent bass and instrumental banks must agree on the collection.
 * Relative major/minor share a collection; this does not claim a tonic or mode.
 */
export function measureVocalBackingPitchBank(stereo: Float32Array, sampleRate: number, role: "bass"|"melody"): PitchBank {
  const durationMs = stereo.length / 2 / sampleRate * 1000;
  const decimation = 4, rate = sampleRate / decimation, size = 8192;
  const hop = Math.round(rate * .24), hopMs = hop / rate * 1000;
  const windows: PitchWindow[] = [];
  if (sampleRate !== 44100 || stereo.length < size * 8) return {windows,hopMs,durationMs};
  const re = new Float64Array(size), im = new Float64Array(size), mags = new Float64Array(size / 2);
  const hann = Float64Array.from({length:size}, (_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)));
  const low = Math.ceil((role==="bass"?35:100)*size/rate);
  const high = Math.floor((role==="bass"?360:2400)*size/rate);
  const frameCount=Math.floor(stereo.length/2/decimation);
  for(let start=0;start+size<=frameCount;start+=hop){
    let energy=0;
    for(let i=0;i<size;i++){
      let s=0;const from=(start+i)*decimation*2;
      for(let j=0;j<decimation*2;j++)s+=stereo[from+j]!;
      const v=s/(decimation*2);energy+=v*v;re[i]=v*hann[i]!;im[i]=0;
    }
    if(energy/size<1e-6)continue;
    fftInPlace(re,im);
    for(let k=low-1;k<=high+1;k++)mags[k]=Math.hypot(re[k]!,im[k]!);
    const peaks:{magnitude:number;midi:number}[]=[];
    for(let k=low;k<=high;k++){
      const m=mags[k]!,l=mags[k-1]!,r=mags[k+1]!;
      if(m<=l||m<=r)continue;
      const offset=.5*(l-r)/(l-2*m+r);
      const midi=69+12*Math.log2((k+offset)*rate/size/440);
      if(Number.isFinite(midi))peaks.push({magnitude:m,midi});
    }
    peaks.sort((a,b)=>b.magnitude-a.magnitude);
    const biggest=peaks[0]?.magnitude??0;
    if(biggest<1)continue;
    const chroma=Array<number>(12).fill(0);
    for(const peak of peaks.slice(0,18)){
      if(peak.magnitude<biggest*.035)continue;
      const note=Math.round(peak.midi);
      chroma[pc(note)]!+=Math.sqrt(peak.magnitude)*(1-Math.min(.5,Math.abs(peak.midi-note)));
    }
    const total=chroma.reduce((a,b)=>a+b,0);
    if(total>0)windows.push({atMs:(start+size/2)/rate*1000,chroma:chroma.map(x=>x/total)});
  }
  return {windows,hopMs,durationMs};
}

type Candidate = {semitones:number;scaleShare:number;scaleHalves:number[];bassSupport:number[];melodySupport:number[];localSupport:number};
export type JointPlacementEvidence={originalEntryMs:number;selectedEntryMs:number;baselineSupport:number;selectedSupport:number;runnerUpSupport:number;quarterBassGains:number[];quarterMelodyGains:number[]};
export type BackingCollectionEvidence={role:"bass"|"melody";activeWindows:number;expectedWindows:number;leadingCollection:number|null;leadingShare:number;runnerUpShare:number;margin:number;halfWindows:number[];halfShares:number[]};
export type FullLengthVocalHarmonyFit = {status:"measured"|"unavailable";semitones:number;reason:string;collectionRoot?:number;collectionEvidence?:BackingCollectionEvidence[];stableFrames?:number;matchedFrames?:number;scores:Candidate[];jointPlacement?:JointPlacementEvidence};
function scaleScores(windows:readonly PitchWindow[]){
  const total=Array<number>(12).fill(0);
  for(const w of windows)for(let p=0;p<12;p++)total[p]!+=w.chroma[p]!;
  return Array.from({length:12},(_,root)=>({root,share:MAJOR.reduce((s,p)=>s+total[pc(root+p)]!,0)/ Math.max(1, windows.length)}))
    .sort((a,b)=>b.share-a.share);
}
function readWindow(bank:PitchBank,t:number){
  let left=0,right=bank.windows.length;
  while(left<right){const mid=(left+right)>>>1;if(bank.windows[mid]!.atMs<t)left=mid+1;else right=mid;}
  const options=[bank.windows[left-1],bank.windows[left]].filter((w):w is PitchWindow=>Boolean(w)).sort((a,b)=>Math.abs(a.atMs-t)-Math.abs(b.atMs-t));
  return options[0]&&Math.abs(options[0].atMs-t)<=bank.hopMs*.8?options[0]:null;
}
function placedTime(segment:MashupSegment,at:number,ratio:number){
  const t=at-segment.vocalsFromMs;
  const points=segment.localTempoMap?.points;
  if(!points?.length)return segment.mashupStartMs+t*ratio;
  for(let i=1;i<points.length;i++){
    const a=points[i-1]!,b=points[i]!;
    if(t<=b.sourceMs)return segment.mashupStartMs+a.outputMs+(b.outputMs-a.outputMs)*(t-a.sourceMs)/(b.sourceMs-a.sourceMs);
  }
  return segment.mashupStartMs+points.at(-1)!.outputMs;
}

/** Conservative fallback when global key labels cannot authorize a move.
 * A single chroma peak or bass note never decides a transpose. Require an
 * independently corroborated scale collection, sustained singer evidence in
 * both halves, and greater pitch-class support against the actually placed
 * retained layers. No timing or other stem is modified.
 */
export function fitFullLengthVocalHarmony(input:{
  frames:readonly VocalPitchFrame[];segments:readonly MashupSegment[];
  ratio:number;sourceDurationMs:number;durationMs:number;
  bass:PitchBank;melody:PitchBank;
  /** Exact scheduled retained source restart from Full Length; no invented chord continuation. */
  backingLoopMs?:number;
  backingRestartGapMs?:number;
}):FullLengthVocalHarmonyFit{
  const unavailable=(reason:string,scores:Candidate[]=[]):FullLengthVocalHarmonyFit=>({status:"unavailable",semitones:0,reason,scores});
  const {bass,melody,frames,sourceDurationMs,durationMs,segments,ratio}=input;
  const loop=input.backingLoopMs,gap=input.backingRestartGapMs??0;
  const verifiedLoop=loop!==undefined&&Number.isFinite(loop)&&loop>0
    &&Math.abs(loop-bass.durationMs)<=1&&Math.abs(loop-melody.durationMs)<=1
    &&durationMs>loop&&durationMs/loop<=128;
  if(!Number.isFinite(gap)||gap<0||gap>400||gap>0&&!verifiedLoop)return unavailable("Unverified retained backing restart gap.");
  if(!Number.isFinite(sourceDurationMs)||sourceDurationMs<20000||!Number.isFinite(durationMs)||durationMs<20000||
    !Number.isFinite(ratio)||ratio<=0||segments.length!==1||!frames.length||
    Math.abs(bass.durationMs-melody.durationMs)>2||(loop!==undefined&&!verifiedLoop)
    ||(!verifiedLoop&&durationMs>Math.min(bass.durationMs,melody.durationMs)+2))
    return unavailable("Independent complete retained backing and one complete vocal pass are required.");
  const segment=segments[0]!;
  if(segment.vocalsFromMs!==0||Math.abs(segment.vocalsToMs-sourceDurationMs)>2)return unavailable("Complete uncut vocal source is required.");
  const banks=[bass,melody];
  const scales=banks.map(b=>scaleScores(b.windows));
  // Report the distinct failure modes without treating absent bass activity,
  // an ambiguous collection or an actual bass/melody disagreement as a vote
  // for transposition. These are aggregate observations, not notes/lyrics.
  const collectionEvidence:BackingCollectionEvidence[]=banks.map((bank,i)=>{
    const best=scales[i]![0]!,runner=scales[i]![1]!;
    const halves=[0,1].map(h=>bank.windows.filter(w=>(w.atMs<bank.durationMs/2?0:1)===h));
    return {role:i===0?"bass":"melody",activeWindows:bank.windows.length,expectedWindows:Number.isFinite(bank.hopMs)&&bank.hopMs>0?Math.max(0,Math.round(bank.durationMs/bank.hopMs)):0,leadingCollection:bank.windows.length?best.root:null,leadingShare:best.share,runnerUpShare:runner.share,margin:best.share-runner.share,
      halfWindows:halves.map(w=>w.length),halfShares:halves.map(w=>scaleScores(w).find(x=>x.root===best.root)!.share)};
  });
  const unverifiedCollection=(reason:string)=>({...unavailable(reason),collectionEvidence});
  if(banks.some(b=>b.windows.length<80)||scales.some(s=>s[0]!.share<.78||s[0]!.share-s[1]!.share<.025)
    ||scales[0]![0]!.root!==scales[1]![0]!.root)return unverifiedCollection("Bass and melody do not independently identify one clear pitch collection.");
  const root=scales[0]![0]!.root;
  for(const bank of banks)for(let half=0;half<2;half++){
    const subset=bank.windows.filter(w=>(w.atMs<bank.durationMs/2?0:1)===half);
    const collection=scaleScores(subset).find(s=>s.root===root);
    if(subset.length<30||!collection||collection.share<.73)return unverifiedCollection("Retained pitch collection is not supported across both halves.");
  }
  const eligible=frames.filter(f=>f.voiced&&f.confidence>=.75&&f.confidence<=1&&f.nearestMidiNote!==null&&Number.isInteger(f.nearestMidiNote));
  const stable=eligible.filter((f,i)=>i>=2&&i<eligible.length-2&&eligible[i-2]!.nearestMidiNote===f.nearestMidiNote&&eligible[i+2]!.nearestMidiNote===f.nearestMidiNote
    &&eligible[i+2]!.timestampMs-eligible[i-2]!.timestampMs<=160);
  const placed=stable.flatMap(f=>{
    const t=placedTime(segment,f.timestampMs,ratio);
    if(t<segment.mashupStartMs||t>=segment.mashupEndMs)return [];
    // Use the same source-time wrap as the actual retained backing. The bank's
    // analysis windows exclude the edges rather than extrapolating across a seam.
    const sourceTime=verifiedLoop?t%(loop!+gap):t;
    if(verifiedLoop&&sourceTime>=loop!)return [];
    const b=readWindow(bass,sourceTime),m=readWindow(melody,sourceTime);
    return b&&m?[{note:f.nearestMidiNote!,half:f.timestampMs<sourceDurationMs/2?0:1,b:b.chroma,m:m.chroma}]:[];
  });
  if(stable.length<120||placed.length<stable.length*.65||
    [0,1].some(h=>placed.filter(n=>n.half===h).length<40)||
    new Set(placed.map(n=>pc(n.note))).size<4)return {...unavailable("Too little stable, time-aligned vocal pitch evidence across the complete performance."),collectionEvidence,stableFrames:stable.length,matchedFrames:placed.length};
  const collection=new Set(MAJOR.map(p=>pc(p+root)));
  const scores:Candidate[]=[];
  for(let semitones=-4;semitones<=4;semitones++){
    const pitch=(n:{note:number})=>pc(n.note+semitones);
    const group=[0,1].map(h=>placed.filter(n=>n.half===h));
    const scaleHalves=group.map(g=>mean(g.map(n=>collection.has(pitch(n))?1:0)));
    const bassSupport=group.map(g=>mean(g.map(n=>n.b[pitch(n)]!)));
    const melodySupport=group.map(g=>mean(g.map(n=>n.m[pitch(n)]!)));
    scores.push({semitones,scaleShare:mean(placed.map(n=>collection.has(pitch(n))?1:0)),scaleHalves,bassSupport,melodySupport,
      localSupport:mean(placed.map(n=>(n.b[pitch(n)]!+n.m[pitch(n)]!)/2))});
  }
  const base=scores.find(s=>s.semitones===0)!;
  const ranked=[...scores].sort((a,b)=>b.scaleShare-a.scaleShare);
  const best=ranked[0]!,runner=ranked[1]!;
  const result={collectionRoot:root,collectionEvidence,stableFrames:stable.length,matchedFrames:placed.length,scores};
  if(!best.semitones||best.scaleShare<.75||best.scaleShare-base.scaleShare<.15||best.scaleShare-runner.scaleShare<.035||
    [0,1].some(h=>best.scaleHalves[h]!-base.scaleHalves[h]!<.10||best.bassSupport[h]!-base.bassSupport[h]!<.01||best.melodySupport[h]!-base.melodySupport[h]!<.01)||
    best.localSupport-base.localSupport<.035||best.localSupport<Math.max(...scores.map(s=>s.localSupport))-.025)
    return {status:"measured",semitones:0,reason:"No uniquely corroborated vocal pitch move improves the collection and both retained layers throughout the performance.",...result};
  return {status:"measured",semitones:best.semitones,reason:verifiedLoop?"Independent retained bass and melodic pitch evidence supports this vocal-only transpose across both halves, including the actual backing restart.":"An independently measured bass and instrumental pitch collection plus sustained vocal fit on both halves supports this vocal-only transpose.",...result};
}

/** The same incoming singer can play a complete pass and restart from
 * source zero. Each playback pass must independently support the same pitch
 * move against the backing at its actual position. Replayed observations
 * never inflate the single-pass stability/coverage gates, and a cropped
 * final prefix cannot lend evidence from notes that will not play. */
export function fitRepeatedNativeVocalHarmony(input:Parameters<typeof fitFullLengthVocalHarmony>[0]&{verifiedRestartGapMs?:number}){
 const {segments,sourceDurationMs,durationMs,frames}=input;
 const gap=input.verifiedRestartGapMs??0;
 const unavailable=(reason:string)=>({status:"unavailable" as const,semitones:0,reason,scores:[] as Candidate[],passFits:[] as ReturnType<typeof fitFullLengthVocalHarmony>[]});
 if(!Number.isFinite(gap)||gap<0||gap>400||segments.length<2||segments.length>128||!Number.isFinite(sourceDurationMs)||sourceDurationMs<20000||
   !Number.isFinite(durationMs)||segments.some((s,i)=>{
    const last=i===segments.length-1,prev=segments[i-1],map=s.localTempoMap,points=map?.points;
    return s.vocalsFromMs!==0||!Number.isFinite(s.vocalsToMs)||s.vocalsToMs<=0||
     s.vocalsToMs>sourceDurationMs+2||(!last&&Math.abs(s.vocalsToMs-sourceDurationMs)>2)||
     !Number.isFinite(s.mashupStartMs)||!Number.isFinite(s.mashupEndMs)||s.mashupStartMs<0||
     s.mashupEndMs<=s.mashupStartMs||s.mashupEndMs>durationMs+2||s.crossfadeMs!==0||
     (prev&&Math.abs(s.mashupStartMs-prev.mashupEndMs-gap)>2)||
     !map||!points||points.length<2||
     Math.abs(points[0]!.sourceMs)>2||Math.abs(points[0]!.outputMs)>2||
     Math.abs(points.at(-1)!.sourceMs-s.vocalsToMs)>2||
     Math.abs(points.at(-1)!.outputMs-(s.mashupEndMs-s.mashupStartMs))>2||
     points.some((p,j)=>!Number.isFinite(p.sourceMs)||!Number.isFinite(p.outputMs)||
      j>0&&(p.sourceMs<=points[j-1]!.sourceMs||p.outputMs<=points[j-1]!.outputMs));
   })||Math.abs(segments.at(-1)!.mashupEndMs-durationMs)>2)
  return unavailable("Repeated vocal pitch fit requires a complete first pass, exact restarts (including any verified quiet gap) and the actual final prefix.");
 const passFits=segments.map(s=>fitFullLengthVocalHarmony({...input,segments:[s],
  sourceDurationMs:s.vocalsToMs,frames:frames.filter(f=>f.timestampMs>=0&&f.timestampMs<s.vocalsToMs)}));
 if(passFits.some(f=>f.status!=="measured"))
  return {...unavailable("At least one actual vocal pass or final prefix lacks independent pitch evidence; leave the singer unchanged."),passFits};
 const pitch=passFits[0]!.semitones;
 if(!passFits.every(f=>f.semitones===pitch))
  return {...unavailable("Actual vocal restarts disagree about the pitch move; leave the singer unchanged."),passFits};
 return {status:"measured" as const,semitones:pitch,reason:pitch?
  "Every actual complete vocal pass and final prefix independently supports the same transpose against its own backing placement.":
  "Every actual complete vocal pass and final prefix supports retaining the original vocal pitch.",
  scores:[] as Candidate[],passFits};
}

/** When a repeating backing has ambiguous global key labels, compare a small
 * set of independently re-fitted nearby phrase placements and vocal pitches.
 * Every candidate retains the complete performance, original backing and
 * verified paired-beat fit. The same stable singer frames must be measured in
 * both backing layers for every candidate. No single transient or chorus wins.
 */
export function chooseJointLoopVocalPlacement(input:{
  baseline:MashupPlan;candidates:readonly MashupPlan[];frames:readonly VocalPitchFrame[];
  sourceDurationMs:number;bass:PitchBank;melody:PitchBank;
}):{plan:MashupPlan;fit:FullLengthVocalHarmonyFit}|null{
  const {baseline,bass,melody,sourceDurationMs}=input;
  const loop=baseline.backingLoopMs,baseSegment=baseline.segments[0],baseMap=baseSegment?.localTempoMap;
  if(!loop||!baseSegment||!baseMap||baseline.segments.length!==1||baseline.phrasePocket||baseline.vocalsPitchSemitones!==0
    ||Math.abs(loop-bass.durationMs)>1||Math.abs(loop-melody.durationMs)>1||sourceDurationMs<20000)return null;
  const baseFit=baseMap.correctedFit;
  const valid=(p:MashupPlan)=>{
    const s=p.segments[0],m=s?.localTempoMap,f=m?.correctedFit;
    return p.alignmentStrategy==="full-length"&&p.backingLoopMs===loop&&p.masterBpm===baseline.masterBpm
      &&Math.abs(p.vocalsStretchRatio-baseline.vocalsStretchRatio)<1e-8&&p.segments.length===1&&s&&m&&f
      &&s.vocalsFromMs===0&&Math.abs(s.vocalsToMs-sourceDurationMs)<=1&&s.mashupStartMs>=0
      &&Math.abs(s.mashupStartMs-baseSegment.mashupStartMs)<=240000/baseline.masterBpm*2.1
      &&Math.abs(f.comparedBeats-baseFit.comparedBeats)<=2&&f.comparedBeats>=24
      &&f.matchedBeats/f.comparedBeats>=.85&&f.meanErrorMs<=Math.min(45,baseFit.meanErrorMs+5);
  };
  if(!valid(baseline))return null;
  const eligible=input.frames.filter(f=>f.voiced&&f.confidence>=.75&&f.confidence<=1&&f.nearestMidiNote!==null&&Number.isInteger(f.nearestMidiNote));
  const stable=eligible.filter((f,i)=>i>=2&&i<eligible.length-2&&eligible[i-2]!.nearestMidiNote===f.nearestMidiNote&&eligible[i+2]!.nearestMidiNote===f.nearestMidiNote
    &&eligible[i+2]!.timestampMs-eligible[i-2]!.timestampMs<=160);
  if(stable.length<120)return null;
  const plans=[baseline,...input.candidates.slice(0,4).filter(valid)].filter((p,i,a)=>a.findIndex(q=>q.segments[0]!.mashupStartMs===p.segments[0]!.mashupStartMs)===i);
  if(plans.length<2)return null;
  const observed=plans.map(plan=>{
    const s=plan.segments[0]!;
    return {plan,frames:stable.map(f=>{
      const t=placedTime(s,f.timestampMs,plan.vocalsStretchRatio);
      if(t<s.mashupStartMs||t>=s.mashupEndMs)return null;
      const source=t%loop,b=readWindow(bass,source),m=readWindow(melody,source);
      return b&&m?{note:f.nearestMidiNote!,quarter:Math.min(3,Math.floor(f.timestampMs/sourceDurationMs*4)),b:b.chroma,m:m.chroma}:null;
    })};
  }).filter(o=>o.frames.filter(Boolean).length>=stable.length*.65);
  if(observed.length<2||observed[0]!.plan!==baseline)return null;
  const common=stable.flatMap((_,i)=>observed.every(o=>o.frames[i]!==null)?[i]:[]);
  if(common.length<stable.length*.65||[0,1,2,3].some(q=>common.filter(i=>observed[0]!.frames[i]!.quarter===q).length<24))return null;
  const scores=observed.flatMap(o=>Array.from({length:9},(_,i)=>{
    const semitones=i-4,placed=common.map(j=>o.frames[j]!);
    const groups=[0,1,2,3].map(q=>placed.filter(f=>f.quarter===q));
    const b=mean(placed.map(f=>f.b[pc(f.note+semitones)]!)),m=mean(placed.map(f=>f.m[pc(f.note+semitones)]!));
    return {plan:o.plan,semitones,b,m,score:(b+m)/2,quarterB:groups.map(g=>mean(g.map(f=>f.b[pc(f.note+semitones)]!))),quarterM:groups.map(g=>mean(g.map(f=>f.m[pc(f.note+semitones)]!)))};
  })).sort((a,b)=>b.score-a.score);
  const base=scores.find(s=>s.plan===baseline&&s.semitones===0)!,best=scores[0]!,runner=scores[1]!;
  const baseBest=Math.max(...scores.filter(s=>s.plan===baseline).map(s=>s.score));
  const bg=best.quarterB.map((n,i)=>n-base.quarterB[i]!),mg=best.quarterM.map((n,i)=>n-base.quarterM[i]!);
  // A strong independent win on both parts, with no meaningful regression
  // in any quarter, must also beat all neighboring entry/pitch alternatives.
  if(best.plan===baseline||best.score-baseBest<.01||best.score-runner.score<.012
    ||best.b-base.b<.03||best.m-base.m<.03||bg.some(n=>n<-.005)||mg.some(n=>n<-.005)
    ||bg.filter((n,i)=>n>=.02&&mg[i]!>=.02).length<3)return null;
  const selectedEntryMs=best.plan.segments[0]!.mashupStartMs;
  return {plan:best.plan,fit:{status:"measured",semitones:best.semitones,stableFrames:stable.length,matchedFrames:common.length,scores:[],
    reason:"A nearby complete-performance phrase placement and vocal pitch jointly improve independent retained bass and melody support across the actual repeated backing; every candidate was refitted on the lead clock.",
    jointPlacement:{originalEntryMs:baseSegment.mashupStartMs,selectedEntryMs,baselineSupport:base.score,selectedSupport:best.score,runnerUpSupport:runner.score,quarterBassGains:bg,quarterMelodyGains:mg}}};
}
