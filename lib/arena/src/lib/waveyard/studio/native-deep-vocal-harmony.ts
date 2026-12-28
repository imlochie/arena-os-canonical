import {detectHarmonyTimeline,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {harmonyPitchClasses,HARMONY_TEMPLATE_MIN_MARGIN} from "../types/harmony-analysis";
import {downsampleToAnalysisPcm} from "./mashup";
import {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
import {prepareWholeRoleSource} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

type Lane="bass"|"other"|"guitar"|"piano"|"melody";
type Row={note:number;quarter:number;timeMs:number;chroma:Record<Lane,readonly number[]|null>;chord:readonly number[]|null};
type WindowScore={n:number;support:number};
export type NativeDeepBackingCoverage={quarter:number;placed:number;matched:number;namedMatched?:number;bass:number;other:number;guitar:number;piano:number;melody:number}[];
type HarmonyScore={pitchSemitones:number;localSupport:number;lanes:Record<Lane,WindowScore[]>;chords:WindowScore[];distinctChords:WindowScore[]};
type HarmonyWitness="guitar-piano-and-complete-melody";
type NamedLaneCandidate={status:"unverified-for-automatic-render";pitchSemitones:number;witness:HarmonyWitness;matchedFrames:number};
export type NativeDeepPassCheck={namedLaneCandidate?:NamedLaneCandidate;timelineStartFrame:number;durationFrames:number;sourceDurationFrames:number;status:"measured"|"unavailable";reason:string;pitchSemitones:number;stableFrames:number;matchedFrames:number;backingCoverage?:NativeDeepBackingCoverage;renderQuarters?:{n:number;stable:number;median:number;exact:number}[]};
export type NativeDeepHarmony={witness?:HarmonyWitness;namedLaneCandidate?:NamedLaneCandidate;passChecks?:NativeDeepPassCheck[];status:"measured"|"unavailable";reason:string;pitchSemitones:number;stableFrames:number;matchedFrames:number;backingCoverage?:NativeDeepBackingCoverage;scores:HarmonyScore[];renderCheck?:{frames:number;quarters:{n:number;stable:number;median:number;exact:number}[]}};
const pc=(n:number)=>(n%12+12)%12;
const mean=(xs:readonly number[])=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const lanes=["bass","other","guitar","piano","melody"] as const;

/** Pure decision from actual placed observations. The aggregate melody is NOT
 * an independent vote from Other. It is a guard against losing Deep extra
 * lanes. Only bass and the complete native melody rank the candidates. */
export function chooseNativeDeepHarmony(rows:readonly Row[],stableFrames:number):NativeDeepHarmony{
 return chooseDeepHarmony(rows,stableFrames,false);
}
function chooseDeepHarmony(rows:readonly Row[],stableFrames:number,named:boolean):NativeDeepHarmony{
 const distinct=rows.filter((r,i)=>!i||r.note!==rows[i-1]!.note||r.timeMs-rows[i-1]!.timeMs>=150);
 const baseEvidence={stableFrames,matchedFrames:rows.length};
 const unavailable=(reason:string,scores:HarmonyScore[]=[]):NativeDeepHarmony=>({status:"unavailable",reason,pitchSemitones:0,...baseEvidence,scores});
 if(stableFrames<120||rows.length<stableFrames*.65||new Set(rows.map(r=>pc(r.note))).size<4||
  [0,1,2,3].some(q=>rows.filter(r=>r.quarter===q).length<40))return unavailable("Too little sustained vocalist evidence across the complete performance.");
 const scores=Array.from({length:9},(_,i)=>{
  const pitchSemitones=i-4,groups=[0,1,2,3].map(q=>rows.filter(r=>r.quarter===q)),d=[0,1,2,3].map(q=>distinct.filter(r=>r.quarter===q));
  const score=(g:readonly Row[],lane:Lane):WindowScore=>{const a=g.filter(r=>r.chroma[lane]);return {n:a.length,support:mean(a.map(r=>r.chroma[lane]![pc(r.note+pitchSemitones)]!))};};
  const chords=(g:readonly Row[]):WindowScore=>{const a=g.filter(r=>r.chord);return {n:a.length,support:mean(a.map(r=>Number(r.chord!.includes(pc(r.note+pitchSemitones)))))};};
  const laneScores=Object.fromEntries(lanes.map(l=>[l,groups.map(g=>score(g,l))])) as Record<Lane,WindowScore[]>;
  return {pitchSemitones,localSupport:mean([...laneScores.bass,...laneScores.melody].map(z=>z.support)),lanes:laneScores,chords:groups.map(chords),distinctChords:d.map(chords)};
 });
 const ranked=[...scores].sort((a,b)=>b.localSupport-a.localSupport),best=ranked[0]!,runner=ranked[1]!,base=scores[4]!;
 const checkedChords=best.chords.every((z,q)=>z.n>=24&&z.n>=.25*best.lanes.bass[q]!.n&&best.distinctChords[q]!.n>=12);
 if(!checkedChords||best.localSupport-runner.localSupport<.025)return unavailable("The placed accompaniment does not uniquely corroborate a complete vocal pitch decision.",scores);
 if(!best.pitchSemitones){
  if(best.chords.every(z=>z.support>=.5))return {status:"measured",reason:"Original pitch ranks strongest against independently retained bass, complete melody and named chords. Audition the musical result.",pitchSemitones:0,...baseEvidence,scores};
  return unavailable("Original pitch ranks strongest, but named chord evidence remains incomplete.",scores);
 }
 if(best.localSupport-base.localSupport<.04||(named?["bass","guitar","piano","melody"]:["bass","other","melody"]).some(l=>best.lanes[l as Lane].some((z,q)=>z.support-base.lanes[l as Lane][q]!.support<.025))||
  (named?["other","guitar","piano"]:["guitar","piano"]).some(l=>best.lanes[l as Lane].some((z,q)=>z.n>=20&&z.support-base.lanes[l as Lane][q]!.support<-.02))||
  best.chords.some((z,q)=>z.support<.5||z.support-base.chords[q]!.support<.15||best.distinctChords[q]!.support<.5||best.distinctChords[q]!.support-base.distinctChords[q]!.support<.15)||
  mean(best.chords.map(z=>z.support))-Math.max(...scores.filter(s=>s!==best).map(s=>mean(s.chords.map(z=>z.support))))<.05)
  return unavailable("Local bass, melody, sparse lanes and independently named chord observations do not all support the same transpose.",scores);
 return {status:"measured",reason:"Complete-performance bass and melody support, retained extra-lane checks, and independently named chord evidence agree on a vocal-only pitch move.",pitchSemitones:best.pitchSemitones,...baseEvidence,scores};
}

/** Alternative evidence for a six-stem bank whose residual Other lane is
 * sparse. Do not override a measured result or any substantive harmonic
 * disagreement: this path is reached ONLY when legacy coverage itself fails.
 * Both actual named melodic lanes must corroborate the same move, not the
 * aggregate melody counted twice. The same original render and repeat gates
 * still apply. No claim that every separated lane is free of leakage. */
export function chooseNativeDeepNamedHarmonyFallback(placed:readonly Row[],stableFrames:number):NativeDeepHarmony|null{
 const legacy=placed.filter(r=>r.chroma.bass&&r.chroma.other&&r.chroma.melody);
 const quarter=(rows:readonly Row[],q:number)=>rows.filter(r=>r.quarter===q);
 if(legacy.length>=.65*stableFrames&&[0,1,2,3].every(q=>quarter(legacy,q).length>=40))return null;
 const named=placed.filter(r=>r.chroma.bass&&r.chroma.guitar&&r.chroma.piano&&r.chroma.melody);
 if(named.length<.65*stableFrames||named.length>stableFrames||
  [0,1,2,3].some(q=>quarter(named,q).length<40||quarter(named,q).length<.65*quarter(placed,q).length))return null;
 // Confirm missing residual really is the limiting lane. All other pitch
 // evidence remains available over the same placed time observations.
 if(![0,1,2,3].some(q=>quarter(legacy,q).length<.65*quarter(named,q).length))return null;
 const decision=chooseDeepHarmony(named,stableFrames,true);
 if(decision.status!=="measured")return null;
 const shift=decision.pitchSemitones,alternatives=Array.from({length:9},(_,i)=>i-4).filter(i=>i!==shift);
 const support=(rows:readonly Row[],lane:Lane,pitch:number)=>mean(rows.map(r=>r.chroma[lane]![pc(r.note+pitch)]!));
 const distinct=(rows:readonly Row[])=>rows.filter((r,i)=>!i||r.note!==rows[i-1]!.note||r.timeMs-rows[i-1]!.timeMs>=150);
 for(let q=0;q<4;q++){
  const events=distinct(quarter(named,q));
  // Split actual independent note events in time, not duplicate F0 frames.
  // Each half of every quarter must independently select the same candidate.
  const split=events[Math.floor(events.length/2)]?.timeMs;
  if(split===undefined)return null;
  for(const half of [events.filter(r=>r.timeMs<split),events.filter(r=>r.timeMs>=split)]){
   if(half.length<12||new Set(half.map(r=>pc(r.note))).size<4)return null;
   for(const lane of ["bass","guitar","piano","melody"] as const){
    const chosen=support(half,lane,shift);
    if(chosen-Math.max(...alternatives.map(p=>support(half,lane,p)))<.025)return null;
   }
   const namedChords=half.filter(r=>r.chord);
   if(namedChords.length<12||mean(namedChords.map(r=>Number(r.chord!.includes(pc(r.note+shift)))))<.5)return null;
   if(shift!==0&&mean(namedChords.map(r=>Number(r.chord!.includes(pc(r.note+shift)))))-mean(namedChords.map(r=>Number(r.chord!.includes(pc(r.note)))))<.15)return null;
  }
  // Evaluate the real residual wherever it exists (even outside jointly
  // matched named windows); sparse but meaningful contradictory observations
  // must not be lost merely because the other two lanes are absent.
  const residual=distinct(quarter(placed,q).filter(r=>r.chroma.other));
  if(residual.length>=12&&support(residual,"other",shift)<support(residual,"other",0)-.02)return null;
 }
 return {...decision,witness:"guitar-piano-and-complete-melody",reason:"Other residual is sparse; independently measured Bass, Guitar, Piano, complete melody and named chords agree across separate note-event partitions."};
}

/** Preserve the exact old eligibility gate. Explain whether sparse backing
 * lanes, not sparse delivery, caused the loss of matched observations. */
export function describeNativeDeepBackingCoverage(rows:readonly Row[],stableFrames:number){
 const coverage=[0,1,2,3].map(quarter=>{
  const g=rows.filter(r=>r.quarter===quarter);
  return {quarter,placed:g.length,matched:g.filter(r=>r.chroma.bass&&r.chroma.other&&r.chroma.melody).length,namedMatched:g.filter(r=>r.chroma.bass&&r.chroma.guitar&&r.chroma.piano&&r.chroma.melody).length,
   bass:g.filter(r=>r.chroma.bass).length,other:g.filter(r=>r.chroma.other).length,guitar:g.filter(r=>r.chroma.guitar).length,piano:g.filter(r=>r.chroma.piano).length,melody:g.filter(r=>r.chroma.melody).length};
 });
 const matched=coverage.reduce((s,r)=>s+r.matched,0);
 const sparse=coverage.filter(q=>q.placed>=40&&q.matched<40||q.placed>=40&&q.matched<.65*q.placed);
 const names=(l:"bass"|"other"|"melody")=>sparse.some(q=>q[l]<.65*q.placed);
 const missing=[...(names("bass")?["Bass"]:[]),...(names("other")?["Other residual"]:[]),...(names("melody")?["complete melody"]:[])];
 const guitarCarries=sparse.some(q=>q.guitar>=.65*q.placed&&q.other<.65*q.placed);
 const reason=stableFrames>=120&&(matched<.65*stableFrames||coverage.some(q=>q.matched<40))&&missing.length?
  "Sustained vocalist evidence exists, but "+missing.join(" and ")+" do not cover enough of the placed performance for this pitch check."+(guitarCarries?" Guitar has useful observations where the Other residual is sparse; this is not independent proof of a transpose.":""):"";
 return {coverage,reason};
}
/** Do not pool a repeated singer into apparently independent source evidence. */
export function agreeNativeDeepPlacedPasses(checks:readonly NativeDeepPassCheck[]):number|null{
 if(!checks.length||checks.length>3)return null;
 const pitch=checks[0]!.pitchSemitones;
 return Number.isInteger(pitch)&&Math.abs(pitch)<=4&&checks.every(c=>c.status==="measured"&&c.pitchSemitones===pitch&&Number.isSafeInteger(c.stableFrames)&&Number.isSafeInteger(c.matchedFrames)&&c.stableFrames>=120&&c.matchedFrames>=c.stableFrames*.65&&c.matchedFrames<=c.stableFrames)?pitch:null;
}
export function verifyNativeDeepRepeatPitch(plan:NativeRoleClockPlan,voice:NativeRolePlacement):boolean{
 if(voice.passes.length===1)return true;
 const h=plan.nativeDeepHarmony,checks=h?.passChecks;
 return !!checks&&checks.length===voice.passes.length&&agreeNativeDeepPlacedPasses(checks)===voice.pitchSemitones&&checks.every((c,i)=>{
  const p=voice.passes[i]!;
  return p.timelineStartFrame===c.timelineStartFrame&&p.durationFrames===c.durationFrames&&p.sourceDurationFrames===c.sourceDurationFrames&&p.sourceOffsetFrame===0&&!!c.renderQuarters&&c.renderQuarters.length===4&&c.renderQuarters.every(q=>Number.isFinite(q.exact)&&q.exact>=.8&&q.exact<=1&&q.median===voice.pitchSemitones&&Number.isSafeInteger(q.n)&&Number.isSafeInteger(q.stable)&&q.n>=30&&q.n<=q.stable&&q.n>=.7*q.stable);
 });
}
type MeasuredNote={timestampMs:number;nearestMidiNote:number|null};
export function verifyPreparedVocalPitch(stable:readonly MeasuredNote[],after:readonly MeasuredNote[],sourceDurationMs:number,ratio:number,shift:number){
 const quarters=[0,1,2,3].map(q=>{
  const picked=stable.filter(f=>Math.min(3,Math.floor(f.timestampMs/sourceDurationMs*4))===q);
  const offsets=picked.flatMap(f=>{
   const t=f.timestampMs*ratio;let lo=0,hi=after.length;
   while(lo<hi){const mid=(lo+hi)>>>1;if(after[mid]!.timestampMs<t)lo=mid+1;else hi=mid;}
   const b=[after[lo-1],after[lo]].filter(Boolean).sort((a,b)=>Math.abs(a!.timestampMs-t)-Math.abs(b!.timestampMs-t))[0];
   return b&&b.nearestMidiNote!==null&&f.nearestMidiNote!==null&&Math.abs(b.timestampMs-t)<=60?[b.nearestMidiNote-f.nearestMidiNote]:[];
  });
  const median=[...offsets].sort((a,b)=>a-b)[Math.floor(offsets.length/2)]??0;
  return {n:offsets.length,stable:picked.length,median,exact:offsets.filter(x=>x===shift).length/Math.max(1,offsets.length)};
 });
 return {quarters,verified:quarters.every(q=>q.n>=30&&q.n>=.7*q.stable&&q.median===shift&&q.exact>=.80)};
}
/** Partition the placed singer performance, not the song's backing length.
 * An instrumental outro or leading instrumental opening is not a missing
 * vocal observation. Each repeat still has its own independent quarters. */
export function nativeDeepPlacedVocalQuarter(timeFrame:number,pass:{timelineStartFrame:number;durationFrames:number}):number|null{
 if(!Number.isFinite(timeFrame)||!Number.isSafeInteger(pass.timelineStartFrame)||!Number.isSafeInteger(pass.durationFrames)||pass.durationFrames<=0||
  timeFrame<pass.timelineStartFrame||timeFrame>=pass.timelineStartFrame+pass.durationFrames)return null;
 return Math.min(3,Math.floor(4*(timeFrame-pass.timelineStartFrame)/pass.durationFrames));
}
/** Analyse only immutable selected audio, and project into the actual pass
 * maps (including a measured backing gap). Never extrapolate through silence,
 * count a repeated singer as independent evidence, or shift any native lane. */
export function fitNativeDeepVocalHarmony(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const no=(reason:string)=>({plan,harmony:{status:"unavailable" as const,reason,pitchSemitones:0,stableFrames:0,matchedFrames:0,scores:[] as HarmonyScore[]}});
 const voice=plan.roles.find(r=>r.role==="vocals"),bed=plan.roles.filter(r=>r.native);
 if(!plan.nativeDeepBacking||plan.nativeDeepHarmony||!voice||voice.native||(voice.passes.length<1||voice.passes.length>3||voice.passes.some((p,i)=>p.sourceOffsetFrame!==0||!p.tempoMap||i<voice.passes.length-1&&p.sourceDurationFrames!==voice.preparedSourceFrames))||voice.pitchSemitones!==0||bed.length!==5||voice.passes[0]!.sourceDurationFrames!==voice.preparedSourceFrames||voice.passes[0]!.sourceOffsetFrame!==0)return no("A complete incoming vocalist with all five retained backing lanes is required.");
 const find=(r:typeof voice)=>{const matches=selected.filter(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===r.preparedSourceFrames*2);return matches.length===1?matches[0]:undefined;};
 const vocalist=find(voice),bass=bed.find(r=>r.role==="bass");
 if(!vocalist||!bass||bed.some(r=>r.pitchSemitones!==0||r.durationRatio!==1||r.preparedSourceFrames!==bass.preparedSourceFrames||JSON.stringify(r.passes)!==JSON.stringify(bass.passes)||!find(r)))return no("Current source identities and exact native backing passes must agree.");
 const f=detectVocalPitchFrames(downsampleToAnalysisPcm(vocalist.pcm)).filter(x=>x.voiced&&x.confidence>=.75&&x.confidence<=1&&x.nearestMidiNote!==null&&Number.isInteger(x.nearestMidiNote));
 const stable=f.filter((x,i)=>i>=2&&i+2<f.length&&f[i-2]!.nearestMidiNote===x.nearestMidiNote&&f[i+2]!.nearestMidiNote===x.nearestMidiNote&&f[i+2]!.timestampMs-f[i-2]!.timestampMs<=160);
 if(stable.length<120)return no("Too little stable pitched delivery for an automatic vocal transpose.");
 const bank=(role:Exclude<Lane,"melody">)=>measureVocalBackingPitchBank(find(bed.find(r=>r.role===role)!)!.pcm,44100,role==="bass"?"bass":"melody");
 const sum=new Float32Array(bass.preparedSourceFrames*2);
 for(const r of bed.filter(r=>["other","guitar","piano"].includes(r.role))){const pcm=find(r)!.pcm;for(let i=0;i<sum.length;i++)sum[i]+=pcm[i]!;}
 const banks={bass:bank("bass"),other:bank("other"),guitar:bank("guitar"),piano:bank("piano"),melody:measureVocalBackingPitchBank(sum,44100,"melody")};
 const chords=detectHarmonyTimeline(downsampleToAnalysisPcm(sum),2).flatMap(c=>{const pcs=harmonyPitchClasses(c);return pcs&&c.confidence>=HARMONY_TEMPLATE_MIN_MARGIN?[{start:c.startMs,end:c.endMs,pcs}]:[];});
 const at=(role:Lane,t:number)=>{const bank=banks[role];let lo=0,hi=bank.windows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(bank.windows[mid]!.atMs<t)lo=mid+1;else hi=mid;}const w=[bank.windows[lo-1],bank.windows[lo]].filter(Boolean).sort((a,b)=>Math.abs(a!.atMs-t)-Math.abs(b!.atMs-t))[0];return w&&Math.abs(w.atMs-t)<=bank.hopMs*.8?w.chroma:null;};
 const placed=voice.passes.map(p=>{
  const frames=stable.filter(x=>x.timestampMs*44.1<p.sourceDurationFrames&&x.timestampMs*44.1*voice.durationRatio<p.durationFrames);
  const placedRows=frames.flatMap(x=>{
   const time=p.timelineStartFrame+x.timestampMs*44.1*voice.durationRatio;
   if(time<p.timelineStartFrame||time>=p.timelineStartFrame+p.durationFrames)return [];
   const b=bass.passes.find(r=>time>=r.timelineStartFrame&&time<r.timelineStartFrame+r.durationFrames);
   if(!b)return [];
   const t=(time-b.timelineStartFrame+b.sourceOffsetFrame)/44.1,chroma=Object.fromEntries(lanes.map(l=>[l,at(l,t)])) as Row["chroma"];
   const quarter=nativeDeepPlacedVocalQuarter(time,p);if(quarter===null)return [];
   return [{note:x.nearestMidiNote!,quarter,timeMs:time/44.1,chroma,chord:chords.find(c=>t>=c.start&&t<c.end)?.pcs??null}];
  });
  const rows=placedRows.filter(r=>r.chroma.bass&&r.chroma.other&&r.chroma.melody);
  const count=voice.passes.length===1?stable.length:frames.length;
  const legacy=chooseNativeDeepHarmony(rows,count);
  const independentNamedAssets=new Set(["bass","guitar","piano"].map(role=>bed.find(r=>r.role===role)?.stemChecksumSha256)).size===3;
  const alternative=legacy.status==="unavailable"&&legacy.reason.startsWith("Too little sustained vocalist evidence")&&independentNamedAssets?chooseNativeDeepNamedHarmonyFallback(placedRows,count):null;
  // Do not promote the alternative from abstract pitch-class controls alone.
  // Preserve the candidate separately; actual acoustic positive and real
  // song verification are still required before automatic pitch changes.
  const namedLaneCandidate:NamedLaneCandidate|undefined=alternative?{status:"unverified-for-automatic-render",pitchSemitones:alternative.pitchSemitones,witness:"guitar-piano-and-complete-melody",matchedFrames:alternative.matchedFrames}:undefined;
  const chosen=legacy,evidence=describeNativeDeepBackingCoverage(placedRows,count);
  const fit={...chosen,...(namedLaneCandidate?{namedLaneCandidate}:{}),backingCoverage:evidence.coverage,...(chosen.status==="unavailable"&&chosen.reason.startsWith("Too little sustained vocalist evidence")&&evidence.reason?{reason:evidence.reason}:{})};
  const check:NativeDeepPassCheck={...(fit.namedLaneCandidate?{namedLaneCandidate:fit.namedLaneCandidate}:{}),timelineStartFrame:p.timelineStartFrame,durationFrames:p.durationFrames,sourceDurationFrames:p.sourceDurationFrames,status:fit.status,reason:fit.reason,pitchSemitones:fit.pitchSemitones,stableFrames:fit.stableFrames,matchedFrames:fit.matchedFrames,backingCoverage:fit.backingCoverage};
  return {fit,frames,check};
 });
 let harmony=placed[0]!.fit;
 if(placed.length>1){
  const checks=placed.map(p=>p.check),consensus=agreeNativeDeepPlacedPasses(checks);
  harmony={...harmony,passChecks:checks,...(consensus===null?{status:"unavailable" as const,pitchSemitones:0,reason:"The first complete vocalist and every repeated passage must independently support the same pitch; at least one placed passage is unverified."+(checks.find(c=>c.status==="unavailable"&&c.reason.startsWith("Sustained vocalist evidence exists"))?.reason?" "+checks.find(c=>c.status==="unavailable"&&c.reason.startsWith("Sustained vocalist evidence exists"))!.reason:"")}:{pitchSemitones:consensus,reason:"Every placed vocal passage independently supports the same pitch against the actual retained backing."})};
 }
 if(harmony.pitchSemitones!==0){
  // Verify the actual rendered vocal before permitting the planned move.
  // The cache retains only evidence, never the large prepared buffer.
  try {
   const prepared=prepareWholeRoleSource(vocalist.pcm,voice.durationRatio,harmony.pitchSemitones);
   if(prepared.length!==voice.preparedOutputFrames*2)throw Error("Prepared frame count changed.");
   const after=detectVocalPitchFrames(downsampleToAnalysisPcm(prepared)).filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null);
   const check=verifyPreparedVocalPitch(stable,after,voice.preparedSourceFrames/44.1,voice.durationRatio,harmony.pitchSemitones);
   if(harmony.passChecks){
    harmony.passChecks=harmony.passChecks.map((p,i)=>{
     const extent=p.sourceDurationFrames/44.1;
     const local=verifyPreparedVocalPitch(placed[i]!.frames,after.filter(f=>f.timestampMs*44.1<p.durationFrames),extent,voice.durationRatio,harmony.pitchSemitones);
     return {...p,renderQuarters:local.quarters};
    });
   }
   harmony={...harmony,renderCheck:{frames:prepared.length/2,quarters:check.quarters}};
   const planWithPitch={...plan,nativeDeepHarmony:harmony};
   const voiceWithPitch={...voice,pitchSemitones:harmony.pitchSemitones};
   if(!check.verified||!verifyNativeDeepRepeatPitch(planWithPitch,voiceWithPitch))harmony={...harmony,status:"unavailable",pitchSemitones:0,reason:"The actual prepared vocal did not reproduce the intended pitch consistently; retain the original pitch."};
  }catch{
   harmony={...harmony,status:"unavailable",pitchSemitones:0,reason:"The prepared vocal pitch could not be verified; retain original pitch."};
  }
 }
 return {plan:{...plan,nativeDeepHarmony:harmony,roles:plan.roles.map(r=>r===voice?{...r,pitchSemitones:harmony.pitchSemitones}:r)},harmony};
}
