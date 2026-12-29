import type { HarmonicSalienceWindow } from "./full-length-bass-fit";
import type { BassLineNote } from "../types/bass-harmony-fit";
import type { LocalTempoMap } from "./local-tempo-map";

type Pass = {timelineStartMs:number;sourceOffsetMs:number;durationMs:number;map:LocalTempoMap};
type Measure = {first:number;second:number;firstMs:number;secondMs:number;mean:number};
type Candidate = {pitchSemitones:number;bass:Measure;vocal:Measure;harmony:Measure};
type JointCandidate = Candidate & {vocalPitchSemitones:number;vocalHarmony:Measure};
export type FullLengthInstrumentFit = {status:"measured"|"unavailable";pitchSemitones:number;reason:string;scores:Candidate[];jointVocalPitchSemitones?:number;jointScores?:JointCandidate[]};

function mapTime(map: LocalTempoMap, at:number) {
  for(let i=1;i<map.points.length;i++){
    const a=map.points[i-1]!,b=map.points[i]!;
    if(at<=b.sourceMs)return a.outputMs+(at-a.sourceMs)/(b.sourceMs-a.sourceMs)*(b.outputMs-a.outputMs);
  }
  return map.points.at(-1)!.outputMs;
}
function valid(w:HarmonicSalienceWindow){
  return w.relativeChroma.length===12 && w.relativeChroma.every(v=>Number.isFinite(v)&&v>=0&&v<=1)
    && Math.max(...w.relativeChroma)>0;
}
function placed(windows:readonly HarmonicSalienceWindow[],passes:readonly Pass[]){
  return passes.flatMap(pass=>windows.filter(valid).flatMap(w=>{
    const from=Math.max(0,w.startMs-pass.sourceOffsetMs);
    const to=Math.min(pass.map.points.at(-1)!.sourceMs,w.endMs-pass.sourceOffsetMs);
    if(to<=from)return [];
    const startMs=pass.timelineStartMs+mapTime(pass.map,from);
    const endMs=Math.min(pass.timelineStartMs+pass.durationMs,pass.timelineStartMs+mapTime(pass.map,to));
    return endMs>startMs?[{...w,startMs,endMs}]:[];
  })).sort((a,b)=>a.startMs-b.startMs);
}
function repeated<T extends {startMs:number;endMs:number}>(windows:readonly T[],stride:number,duration:number):T[]{
  const out:T[]=[];
  for(let at=0;at<duration;at+=stride)for(const w of windows){
    const startMs=at+Math.max(0,w.startMs),endMs=Math.min(at+stride,at+w.endMs,duration);
    if(endMs>startMs)out.push({...w,startMs,endMs});
  }
  return out.sort((a,b)=>a.startMs-b.startMs);
}
function cosine(a:readonly number[],b:readonly number[],shift:number):number{
  let dot=0;for(let i=0;i<12;i++)dot+=a[(i-shift+12)%12]!*b[i]!;
  return dot/(Math.hypot(...a)*Math.hypot(...b));
}
function score<T extends {startMs:number;endMs:number}>(source:readonly HarmonicSalienceWindow[],target:readonly T[],
  duration:number, similarity:(s:HarmonicSalienceWindow,t:T)=>number, weight:(t:T)=>number=()=>1):Measure{
  const halves=[{sum:0,ms:0},{sum:0,ms:0}];
  for(const w of source)for(const t of target){
    if(t.endMs<=w.startMs)continue;
    if(t.startMs>=w.endMs)break;
    const lo=Math.max(w.startMs,t.startMs),hi=Math.min(w.endMs,t.endMs);
    for(let h=0;h<2;h++){
      const span=Math.max(0,Math.min(hi,(h+1)*duration/2)-Math.max(lo,h*duration/2))*weight(t);
      if(span<=0)continue;
      halves[h]!.sum+=span*similarity(w,t);halves[h]!.ms+=span;
    }
  }
  const [a,b]=halves as [{sum:number;ms:number},{sum:number;ms:number}];
  return {first:a.ms?a.sum/a.ms:0,second:b.ms?b.sum/b.ms:0,firstMs:a.ms,secondMs:b.ms,mean:a.ms+b.ms?(a.sum+b.sum)/(a.ms+b.ms):0};
}

/** Zero-shift support on PCM that has already been placed and rendered.
 * All windows use the final common clock; do not apply a hypothetical
 * chroma rotation or inferred donor timing again. */
export function measureRenderedInstrumentSupport(input:{source:readonly HarmonicSalienceWindow[];retainedBass:readonly BassLineNote[];vocal:readonly HarmonicSalienceWindow[];durationMs:number}){
 const {durationMs}=input;
 if(!Number.isFinite(durationMs)||durationMs<=0)return null;
 const validTime=(w:{startMs:number;endMs:number})=>Number.isFinite(w.startMs)&&Number.isFinite(w.endMs)&&w.startMs>=0&&w.endMs>w.startMs&&w.endMs<=durationMs+1;
 const source=input.source.filter(w=>valid(w)&&validTime(w)).sort((a,b)=>a.startMs-b.startMs);
 const vocal=input.vocal.filter(w=>valid(w)&&validTime(w)).sort((a,b)=>a.startMs-b.startMs);
 const bass=input.retainedBass.filter(n=>validTime(n)&&n.confidence>=.6&&Number.isInteger(n.midiNote)).sort((a,b)=>a.startMs-b.startMs);
 if(!source.length||!vocal.length||!bass.length)return null;
 const b=score(source,bass,durationMs,(w,n)=>w.relativeChroma[((n.midiNote%12)+12)%12]!,n=>n.confidence);
 const v=score(source,vocal,durationMs,(w,n)=>cosine(w.relativeChroma,n.relativeChroma,0));
 return {bass:b,vocal:v,activeMs:source.reduce((sum,w)=>sum+w.endMs-w.startMs,0)};
}
/** Decide one pitched donor role against the retained bass AND the actual
 * placed vocalist, plus any independently retained pitched instruments.
 * A frequency overlap is evidence, not a claim of musical perception.
 * Never shift an original singer to rescue a single instrument role. */
export function fitFullLengthInstrument(input:{
  source:readonly HarmonicSalienceWindow[];retainedHarmony:readonly HarmonicSalienceWindow[];
  retainedBass:readonly BassLineNote[];vocal:readonly HarmonicSalienceWindow[];
  instrumentPasses:readonly Pass[];vocalPasses:readonly Pass[];
  vocalPitchSemitones:number;durationMs:number;backingLoopMs?:number;
}):FullLengthInstrumentFit{
  const none=(reason:string,scores:Candidate[]=[]):FullLengthInstrumentFit=>({status:"unavailable",pitchSemitones:0,reason,scores});
  const stride=input.backingLoopMs??input.durationMs;
  if(!Number.isFinite(stride)||stride<=0||input.durationMs/stride>1000)return none("Invalid backing clock.");
  const source=placed(input.source,input.instrumentPasses),voice=placed(input.vocal,input.vocalPasses);
  const harmony=repeated(input.retainedHarmony.filter(valid),stride,input.durationMs);
  const bass=repeated(input.retainedBass.filter(n=>n.confidence>=.6),stride,input.durationMs);
  if(!source.length||!bass.length||!voice.length)return none("Independent source, retained bass or vocal evidence is unavailable.");
  const scores:Candidate[]=[];
  for(let pitchSemitones=-4;pitchSemitones<=4;pitchSemitones++){
    scores.push({pitchSemitones,
      bass:score(source,bass,input.durationMs,(w,n)=>w.relativeChroma[((n.midiNote-pitchSemitones)%12+12)%12]!,n=>n.confidence),
      vocal:score(source,voice,input.durationMs,(w,v)=>cosine(w.relativeChroma,v.relativeChroma,pitchSemitones-input.vocalPitchSemitones)),
      harmony:score(source,harmony,input.durationMs,(w,h)=>cosine(w.relativeChroma,h.relativeChroma,pitchSemitones)),
    });
  }
  const base=scores.find(s=>s.pitchSemitones===0)!;
  const activeMs=source.reduce((sum,w)=>sum+w.endMs-w.startMs,0);
  if(base.bass.firstMs<8000||base.bass.secondMs<8000||base.bass.firstMs+base.bass.secondMs<.4*activeMs
    ||base.vocal.firstMs<4000||base.vocal.secondMs<4000)return none("Not enough independent bass and singer overlap in both halves.",scores);
  const candidates=scores.filter(s=>s.pitchSemitones!==0
    &&s.bass.first-base.bass.first>=.12&&s.bass.second-base.bass.second>=.12
    &&s.vocal.first>=base.vocal.first-.03&&s.vocal.second>=base.vocal.second-.03
    &&(base.harmony.firstMs<4000||s.harmony.first>=base.harmony.first-.05)
    &&(base.harmony.secondMs<4000||s.harmony.second>=base.harmony.second-.05))
    .sort((a,b)=>b.bass.mean-a.bass.mean||Math.abs(a.pitchSemitones)-Math.abs(b.pitchSemitones));
  const best=candidates[0],runner=candidates[1];
  if(!best||runner&&best.bass.mean-runner.bass.mean<.04){
    // This is a NEW automatic arrangement, not a persisted live Fit. Test a
    // shared transposition of its two donor parts only if the singer also
    // independently fits the retained harmony better. Never retune the singer
    // merely to rescue the instrumental score.
    const vocalHarmonyBase=score(voice,harmony,input.durationMs,(v,h)=>cosine(v.relativeChroma,h.relativeChroma,input.vocalPitchSemitones));
    const jointScores:JointCandidate[]=scores.flatMap(s=>{
      const vocalPitchSemitones=input.vocalPitchSemitones+s.pitchSemitones;
      if(!s.pitchSemitones||Math.abs(vocalPitchSemitones)>4)return [];
      return [{...s,vocalPitchSemitones,
        vocal:score(source,voice,input.durationMs,(w,v)=>cosine(w.relativeChroma,v.relativeChroma,s.pitchSemitones-vocalPitchSemitones)),
        vocalHarmony:score(voice,harmony,input.durationMs,(v,h)=>cosine(v.relativeChroma,h.relativeChroma,vocalPitchSemitones))}];
    });
    const vocalActiveMs=voice.reduce((sum,w)=>sum+w.endMs-w.startMs,0);
    const enoughHarmony=vocalHarmonyBase.firstMs>=8000&&vocalHarmonyBase.secondMs>=8000
      &&vocalHarmonyBase.firstMs+vocalHarmonyBase.secondMs>=.4*vocalActiveMs
      &&base.harmony.firstMs>=8000&&base.harmony.secondMs>=8000;
    const joint=enoughHarmony?jointScores.filter(s=>
      s.bass.first-base.bass.first>=.12&&s.bass.second-base.bass.second>=.12
      &&s.vocal.first>=base.vocal.first-.03&&s.vocal.second>=base.vocal.second-.03
      &&s.harmony.first>=base.harmony.first&&s.harmony.second>=base.harmony.second
      &&s.vocalHarmony.first-vocalHarmonyBase.first>=.05&&s.vocalHarmony.second-vocalHarmonyBase.second>=.05
    ).sort((a,b)=>(b.bass.mean+b.vocalHarmony.mean)-(a.bass.mean+a.vocalHarmony.mean)):[];
    if(joint[0]&&(!joint[1]||(joint[0].bass.mean+joint[0].vocalHarmony.mean)-(joint[1].bass.mean+joint[1].vocalHarmony.mean)>=.06)){
      return {status:"measured",pitchSemitones:joint[0].pitchSemitones,jointVocalPitchSemitones:joint[0].vocalPitchSemitones,
        reason:"Coordinated donor vocal and instrument transposition improves independent retained harmony and bass evidence in both halves, preserving their relative pitch.",scores,jointScores};
    }
    return {status:"measured",pitchSemitones:0,reason:"No distinct instrumental or coordinated donor shift improves both halves without degrading the singer or retained harmony.",scores,jointScores};
  }
  return {status:"measured",pitchSemitones:best.pitchSemitones,
    reason:"Independent Instruments pitch fits the retained bass in both halves while protecting the placed singer and retained pitched layers.",scores};
}
