import {detectHarmonyTimeline,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {harmonyPitchClasses,HARMONY_TEMPLATE_MIN_MARGIN} from "../types/harmony-analysis";
import {downsampleToAnalysisPcm} from "./mashup";
import {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
import {prepareWholeRoleSource} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

type Bank=ReturnType<typeof measureVocalBackingPitchBank>;
type Row={note:number;quarter:number;timeMs:number;bass:readonly number[];other:readonly number[];chord:readonly number[]|null};
type CountSupport={n:number;support:number};
type Score={pitchSemitones:number;localSupport:number;bass:CountSupport[];other:CountSupport[];chords:CountSupport[];distinctChords:CountSupport[]};
type PitchCheck={verified:boolean;quarters:{n:number;eligible:number;exact:number;medianSimilarity:number}[]};
export type NativeMelodicGroupHarmony={kind:"coherent-melodic-group";status:"measured"|"unavailable";reason:string;pitchSemitones:number;stableFrames:number;matchedFrames:number;scores:Score[];renderChecks?:{bass:PitchCheck;other:PitchCheck}};
const pc=(n:number)=>(n%12+12)%12;
const ms=(f:number)=>f/44.1;
const mean=(xs:readonly number[])=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const median=(xs:readonly number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]??0;
const sha=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
const validChroma=(x:readonly number[])=>x.length===12&&x.every(v=>Number.isFinite(v)&&v>=0)&&Math.abs(x.reduce((a,b)=>a+b,0)-1)<.01;
const unavailable=(reason:string,stableFrames=0,matchedFrames=0,scores:Score[]=[]):NativeMelodicGroupHarmony=>({kind:"coherent-melodic-group",status:"unavailable",reason,pitchSemitones:0,stableFrames,matchedFrames,scores});

/** Bass and Instruments are a single tonal ensemble. Compare native singer
 * notes against actual placed observations, holding its pitch immutable.
 * A positive result means transpose BOTH donor lanes by that amount. */
export function chooseNativeMelodicGroupHarmony(rows:readonly Row[],stableFrames:number):NativeMelodicGroupHarmony{
 const sorted=rows.filter(r=>Number.isInteger(r.note)&&Number.isFinite(r.timeMs)&&Number.isInteger(r.quarter)&&r.quarter>=0&&r.quarter<4&&validChroma(r.bass)&&validChroma(r.other)).sort((a,b)=>a.timeMs-b.timeMs);
 const distinct=sorted.filter((r,i)=>!i||r.note!==sorted[i-1]!.note||r.timeMs-sorted[i-1]!.timeMs>=150);
 const fail=(why:string,scores:Score[]=[])=>unavailable(why,stableFrames,sorted.length,scores);
 if(stableFrames<120||sorted.length<stableFrames*.65||new Set(sorted.map(r=>pc(r.note))).size<4||
  [0,1,2,3].some(q=>sorted.filter(r=>r.quarter===q).length<40))return fail("Too little sustained native vocalist evidence in all four quarters of the placed accompaniment.");
 const scores=Array.from({length:9},(_,i)=>{
  const pitchSemitones=i-4,groups=[0,1,2,3].map(q=>sorted.filter(r=>r.quarter===q)),d=[0,1,2,3].map(q=>distinct.filter(r=>r.quarter===q));
  const score=(g:readonly Row[],lane:"bass"|"other"):CountSupport=>({n:g.length,support:mean(g.map(r=>r[lane][pc(r.note-pitchSemitones)]!))});
  const chords=(g:readonly Row[]):CountSupport=>{const a=g.filter(r=>r.chord);return {n:a.length,support:mean(a.map(r=>Number(r.chord!.includes(pc(r.note-pitchSemitones)))))};};
  const bass=groups.map(g=>score(g,"bass")),other=groups.map(g=>score(g,"other"));
  return {pitchSemitones,localSupport:mean([...bass,...other].map(z=>z.support)),bass,other,chords:groups.map(chords),distinctChords:d.map(chords)};
 });
 const ranked=[...scores].sort((a,b)=>b.localSupport-a.localSupport),best=ranked[0]!,runner=ranked[1]!,base=scores[4]!;
 if(best.localSupport-runner.localSupport<.025||best.chords.some((z,q)=>z.n<24||z.n<.25*best.bass[q]!.n||best.distinctChords[q]!.n<12))return fail("Bass, Instruments and named chords do not independently establish a unique complete group transpose.",scores);
 const result={stableFrames,matchedFrames:sorted.length,scores};
 if(!best.pitchSemitones){
  if(best.chords.every(z=>z.support>=.5))return {kind:"coherent-melodic-group",status:"measured",reason:"Original donor Bass and Instruments pitch ranks strongest against the native singer. Audition the result.",pitchSemitones:0,...result};
  return fail("Original pitch ranks strongest, but named chord support is incomplete.",scores);
 }
 if(best.localSupport-base.localSupport<.04||
  (["bass","other"] as const).some(l=>best[l].some((z,q)=>z.support-base[l][q]!.support<.025))||
  best.chords.some((z,q)=>z.support<.5||z.support-base.chords[q]!.support<.15||best.distinctChords[q]!.support<.5||best.distinctChords[q]!.support-base.distinctChords[q]!.support<.15)||
  mean(best.chords.map(z=>z.support))-Math.max(...scores.filter(s=>s!==best).map(s=>mean(s.chords.map(z=>z.support))))<.05)
  return fail("The proposed group pitch does not improve both pitched stem lanes and named chords in every quarter.",scores);
 return {kind:"coherent-melodic-group",status:"measured",reason:"Independent placed Bass, Instruments and named chords support one shared donor transpose without changing the native vocalist.",pitchSemitones:best.pitchSemitones,...result};
}
function readWindow(bank:Bank,t:number){
 let lo=0,hi=bank.windows.length;
 while(lo<hi){const mid=(lo+hi)>>>1;if(bank.windows[mid]!.atMs<t)lo=mid+1;else hi=mid;}
 const w=[bank.windows[lo-1],bank.windows[lo]].filter(Boolean).sort((a,b)=>Math.abs(a!.atMs-t)-Math.abs(b!.atMs-t))[0];
 return w&&Math.abs(w.atMs-t)<=bank.hopMs*.8?w:null;
}
const cosine=(a:readonly number[],b:readonly number[],shift:number)=>a.reduce((s,v,i)=>s+v*b[pc(i+shift)]!,0)/(Math.hypot(...a)*Math.hypot(...b)||1);
/** Re-measure the actual prepared source. Reject a wrong direction, unchanged
 * output, or ambiguous harmonic distribution, even if the plan was right. */
export function verifyPreparedMelodicGroupPitch(before:Bank,after:Bank,ratio:number,shift:number):PitchCheck{
 const quarters=[0,1,2,3].map(q=>{
  const eligible=before.windows.filter(w=>Math.min(3,Math.floor(w.atMs/before.durationMs*4))===q&&validChroma(w.chroma)&&Math.max(...w.chroma)>=.16);
  const matches=eligible.flatMap(w=>{
   const z=readWindow(after,w.atMs*ratio);
   if(!z||!validChroma(z.chroma))return [];
   const ranks=Array.from({length:12},(_,i)=>({shift:i,score:cosine(w.chroma,z.chroma,i)})).sort((a,b)=>b.score-a.score);
   const intended=ranks.find(r=>r.shift===pc(shift))!;
   return [{exact:ranks[0]!.shift===pc(shift)&&ranks[0]!.score-ranks[1]!.score>=.025,similarity:intended.score}];
  });
  return {n:matches.length,eligible:eligible.length,exact:matches.filter(x=>x.exact).length/Math.max(1,matches.length),medianSimilarity:median(matches.map(x=>x.similarity))};
 });
 return {quarters,verified:Number.isInteger(shift)&&Math.abs(shift)<=4&&Number.isFinite(ratio)&&ratio>0&&Math.abs(after.durationMs-before.durationMs*ratio)<=1&&quarters.every(q=>q.n>=40&&q.n>=.7*q.eligible&&q.exact>=.75&&q.medianSimilarity>=.8)};
}
const complete=(r:NativeRolePlacement)=>r.passes[0]?.sourceOffsetFrame===0&&r.passes[0]?.sourceDurationFrames===r.preparedSourceFrames&&r.passes[0]?.durationFrames===r.preparedOutputFrames;
const uniform=(r:NativeRolePlacement)=>r.passes.every(p=>p.sourceOffsetFrame===0&&p.tempoMap&&p.tempoMap.points.every(x=>Math.abs(x.outputMs-x.sourceMs*r.durationRatio)<.1)&&Math.abs(p.durationFrames-p.sourceDurationFrames*r.durationRatio)<=2);
/** Only a separately verified native clock can enter this fitter. A common
 * pitch does not establish tempo, onset alignment or musical phrase placement. */
export function fitNativeMelodicGroupHarmony(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const no=(reason:string)=>({plan,harmony:unavailable(reason)});
 const voice=plan.roles.find(r=>r.role==="vocals"),drums=plan.roles.find(r=>r.role==="drums"),bass=plan.roles.find(r=>r.role==="bass"),other=plan.roles.find(r=>r.role==="other");
 if(plan.nativeDeepBacking||plan.roles.length!==4||!voice||!drums||!bass||!other||!voice.native||!drums.native||bass.native||other.native||
  voice.sourceId!==plan.leadSourceId||drums.sourceId!==voice.sourceId||bass.sourceId===voice.sourceId||other.sourceId!==bass.sourceId||
  !sha(voice.sourceChecksumSha256)||!sha(bass.sourceChecksumSha256)||drums.sourceChecksumSha256!==voice.sourceChecksumSha256||other.sourceChecksumSha256!==bass.sourceChecksumSha256||
  voice.pitchSemitones!==0||drums.pitchSemitones!==0||bass.pitchSemitones!==0||other.pitchSemitones!==0||voice.durationRatio!==1||drums.durationRatio!==1||
  voice.passes.length!==1||!complete(voice)||voice.entryFrame!==0||voice.passes[0]!.timelineStartFrame!==0||
  bass.preparedSourceFrames!==other.preparedSourceFrames||bass.preparedOutputFrames!==other.preparedOutputFrames||bass.entryFrame!==other.entryFrame||bass.durationRatio!==other.durationRatio||
  bass.durationRatio<.75||bass.durationRatio>1.33||!complete(bass)||!complete(other)||!uniform(bass)||!uniform(other)||JSON.stringify(bass.passes)!==JSON.stringify(other.passes))
  return no("A complete native vocalist and drums plus a shared, verified Bass/ Instruments donor clock are required.");
 const find=(r:NativeRolePlacement)=>{const m=selected.filter(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&sha(s.stemChecksumSha256)&&s.sampleRate===44100&&s.pcm.length===r.preparedSourceFrames*2);return m.length===1?m[0]:undefined;};
 const v=find(voice),b=find(bass),o=find(other);
 if(!v||!b||!o||!find(drums))return no("The current verified source and stem identities must match all four saved picks.");
 const f=detectVocalPitchFrames(downsampleToAnalysisPcm(v.pcm)).filter(x=>x.voiced&&x.confidence>=.75&&x.confidence<=1&&x.nearestMidiNote!==null&&Number.isInteger(x.nearestMidiNote));
 const stable=f.filter((x,i)=>i>=2&&i+2<f.length&&f[i-2]!.nearestMidiNote===x.nearestMidiNote&&f[i+2]!.nearestMidiNote===x.nearestMidiNote&&f[i+2]!.timestampMs-f[i-2]!.timestampMs<=160);
 if(stable.length<120)return no("Too little stable native vocalist pitch to establish an automatic group transpose.");
 const banks={bass:measureVocalBackingPitchBank(b.pcm,44100,"bass"),other:measureVocalBackingPitchBank(o.pcm,44100,"melody")};
 const chords=detectHarmonyTimeline(downsampleToAnalysisPcm(o.pcm),2).flatMap(c=>{const pcs=harmonyPitchClasses(c);return pcs&&c.confidence>=HARMONY_TEMPLATE_MIN_MARGIN?[{start:c.startMs,end:c.endMs,pcs}]:[];});
 const rows=stable.flatMap(x=>{
  const t=x.timestampMs*44.1,p=bass.passes.find(p=>t>=p.timelineStartFrame&&t<p.timelineStartFrame+p.durationFrames);
  if(!p)return [];
  const sourceMs=ms(t-p.timelineStartFrame)/bass.durationRatio;
  // The source analysis window cannot straddle a pass seam.
  if(sourceMs<400||sourceMs>ms(p.sourceDurationFrames)-400)return [];
  const a=readWindow(banks.bass,sourceMs),c=readWindow(banks.other,sourceMs);
  return a&&c?[{note:x.nearestMidiNote!,quarter:Math.min(3,Math.floor(t/voice.preparedSourceFrames*4)),timeMs:x.timestampMs,bass:a.chroma,other:c.chroma,chord:chords.find(z=>sourceMs>=z.start&&sourceMs<z.end)?.pcs??null}]:[];
 });
 let harmony=chooseNativeMelodicGroupHarmony(rows,stable.length);
 if(harmony.pitchSemitones!==0){
  try{
   const check=(r:NativeRolePlacement,s:NativeRolePcm,role:"bass"|"other")=>{
    const prepared=prepareWholeRoleSource(s.pcm,r.durationRatio,harmony.pitchSemitones);
    if(prepared.length!==r.preparedOutputFrames*2)throw Error("Prepared role frame count changed.");
    return verifyPreparedMelodicGroupPitch(banks[role],measureVocalBackingPitchBank(prepared,44100,role==="bass"?"bass":"melody"),r.durationRatio,harmony.pitchSemitones);
   };
   const bassCheck=check(bass,b,"bass"),otherCheck=check(other,o,"other");
   harmony={...harmony,renderChecks:{bass:bassCheck,other:otherCheck}};
   if(!bassCheck.verified||!otherCheck.verified)harmony={...harmony,status:"unavailable",pitchSemitones:0,reason:"Both actual prepared melodic lanes could not independently verify the same pitch move; retain both original pitches."};
  }catch{harmony={...harmony,status:"unavailable",pitchSemitones:0,reason:"The prepared melodic group pitch could not be verified; retain both original pitches."};}
 }
 return {plan:{...plan,roles:plan.roles.map(r=>r===bass||r===other?{...r,pitchSemitones:harmony.pitchSemitones}:r)},harmony};
}
