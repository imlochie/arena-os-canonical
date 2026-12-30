import {fitNativeMelodicPairRepeat} from "./native-melodic-pair-repeat";
import {reviewNativeInstrumentPitch} from "./native-instrument-render-fit";
import {PROTECTED_SPECTRAL_CLOCK_MODE,validateNativeProtectedSpectralPlan} from "./protected-spectral-clock-geometry";
import {detectBassPitchSegments,detectHarmonyTimeline,detectVocalPitchFrames,detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm,measureVocalBackingPitchBank} from "./mashup";
import {harmonyPitchClasses,HARMONY_TEMPLATE_MIN_MARGIN} from "../types/harmony-analysis";
import {fitFullLengthBass,type FullLengthBassFit} from "./full-length-bass-fit";
import {fitFullLengthInstrument} from "./full-length-instrument-fit";
import {fitNativeRecurringVocalHarmony} from "./native-recurring-vocal-harmony";
import {prepareNativeVocalPitchProof} from "./native-vocal-pitch-proof";
import {fitFullLengthVocalHarmony,fitRepeatedNativeVocalHarmony} from "./full-length-vocal-harmony";
import {donorClipTempoMap,prepareWholeRoleSource} from "./local-tempo-map";
import {planNativeRoleClock,type NativeRoleClockPlan,type NativeRoleClock,type NativeRole,type NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {fitNativeBassCycle,bassCycleRetainsHarmony} from "./native-bass-cycle";
import {fitNativeBassQuietRestart,confirmPreparedBassQuietRestart} from "./native-bass-quiet-restart";
import {fitNativeVocalRestart} from "./native-vocal-restart";
import {measureNativeSilentEdges} from "./native-silent-edge";
import {corroborateNativeGroupVocal,measureNativeGroupVocalRelationship} from "./native-group-vocal-harmony";
import {fitNativeMelodicGroupHarmony} from "./native-melodic-group-harmony";
import {verifyMelodicGroupPhase,verifyPreparedMelodicGroupClock} from "./native-melodic-group-clock";

type Notes=ReturnType<typeof detectBassPitchSegments>;
const ms=(frames:number)=>frames/44.1;
const passes=(r:NativeRolePlacement)=>r.passes.flatMap(p=>p.tempoMap?[{
  timelineStartMs:ms(p.timelineStartFrame),sourceOffsetMs:ms(p.sourceOffsetFrame),durationMs:ms(p.durationFrames),map:p.tempoMap,
}]:[]);
function salience(pcm:Float32Array){
 const bank=measureVocalBackingPitchBank(pcm,44100,"melody");
 return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:w.atMs+bank.hopMs/2,relativeChroma:w.chroma.map(v=>v/Math.max(...w.chroma,1e-9))}));
}
function collection(notes:Notes,duration:number,half:number){
 const bins=Array<number>(12).fill(0);
 for(const n of notes){const span=Math.max(0,Math.min(n.endMs,(half+1)*duration/2)-Math.max(n.startMs,half*duration/2));bins[((n.midiNote%12)+12)%12]!+=span*n.confidence;}
 return bins;
}
/** Additional independent native-bass evidence, never a replacement for the
 * named-chord test: both halves, sufficient coverage, distinct runner-up and
 * original native bass pitch collection must all corroborate the candidate. */
export function nativeBassCorroboration(fit:FullLengthBassFit,native:Notes,donor:Notes,nativeMs:number,donorMs:number){
 const spec=fit.salienceScores??[],best=spec[0],zero=spec.find(x=>x.pitchSemitones===0);
 const named=fit.scores.find(x=>x.pitchSemitones===best?.pitchSemitones),base=fit.scores.find(x=>x.pitchSemitones===0);
 if(!best||!zero||!named||!base||best.pitchSemitones===0||native.length<24||donor.length<24)return null;
 const support=(shift:number)=>[0,1].map(i=>{const a=collection(native,nativeMs,i),raw=collection(donor,donorMs,i),b=raw.map((_,j)=>raw[(j-shift+12)%12]!);return a.reduce((p,v,j)=>p+v*b[j]!,0)/(Math.hypot(...a)*Math.hypot(...b)||1);});
 const baseline=support(0),candidate=support(best.pitchSemitones);
 if(best.first-zero.first<.20||best.second-zero.second<.20||best.mean-(spec[1]?.mean??1)<.05
   ||best.coveredMs<base.examinedMs*.75||best.firstMs<8000||best.secondMs<8000||base.judgedMs<12000
   ||base.distinctPitches<3||base.bedChordChanges<3||base.contradictionShare-named.contradictionShare<.20
   ||named.contradictionShare>.35||named.supportShare-base.supportShare<.15
   ||!candidate.every((v,j)=>v-baseline[j]!>=.25))return null;
 return {pitchSemitones:best.pitchSemitones,collectionBefore:baseline,collectionAfter:candidate};
}
/** Project immutable native source evidence through the actual saved passes:
 * a singer contributes once; a retained backing role contributes its exact
 * repeated prefix. Never synthesize a note across a cut or from silence. */
export function placeNativeEvidence<T extends {startMs:number;endMs:number}>(windows:readonly T[],placement:NativeRolePlacement):T[]{
 if(!placement.native||placement.durationRatio!==1||placement.pitchSemitones!==0)return [];
 return placement.passes.flatMap(p=>windows.flatMap(w=>{
   const from=Math.max(ms(p.sourceOffsetFrame),w.startMs),to=Math.min(ms(p.sourceOffsetFrame+p.sourceDurationFrames),w.endMs);
   return to>from?[{...w,startMs:ms(p.timelineStartFrame-p.sourceOffsetFrame)+from,endMs:ms(p.timelineStartFrame-p.sourceOffsetFrame)+to}]:[];
 })).sort((a,b)=>a.startMs-b.startMs);
}
/** Enumerate the existing harmony entry alternatives; an independently
 * measured placement can opt out without losing its original rate/map. */
export function nativeHarmonyPlacementCandidates(input:{plan:NativeRoleClockPlan;clocks:NativeRoleClock[];roleSourceIds:Record<NativeRole,string>;fixedPlacement?:boolean;extended:boolean;donorCount:number;entryFrame:number;periodMs:number}){
 const {plan,clocks,roleSourceIds}=input;
 return input.fixedPlacement||input.extended||input.donorCount>1?[plan]:Array.from({length:4},(_,i)=>planNativeRoleClock({leadSourceId:plan.leadSourceId,roleSourceIds,clocks,groupEntryMs:ms(input.entryFrame)+i*input.periodMs})).flatMap(x=>x.ok?[x.plan]:[]);
}
export function fitNativeRoleHarmony(input:{plan:NativeRoleClockPlan;clocks:NativeRoleClock[];roleSourceIds:Record<NativeRole,string>;selected:NativeRolePcm[];originalNativeBass?:Float32Array;fixedPlacement?:boolean;allowSourceEnvelope?:boolean}){
 let {plan}=input;const {clocks,roleSourceIds,selected}=input;
 const donor=plan.roles.filter(r=>!r.native);
 const find=(role:NativeRole)=>selected.find(s=>s.role===role)!.pcm;
 const unchanged={plan,harmony:{status:"unavailable",reason:"Independent harmonic fit requires one pitched replacement against native accompaniment.",pitchSemitones:0}};
 // Do not retune the two coherent tonal parts independently. Only an already
 // verified common clock and independently measured group harmony can move them.
 if(donor.length===2&&donor.some(r=>r.role==="bass")&&donor.some(r=>r.role==="other")){
  let phase=verifyMelodicGroupPhase(plan,clocks,selected);
  if(!phase&&!input.fixedPlacement){try{const alternative=fitNativeMelodicPairRepeat(plan,clocks,selected);if(alternative!==plan){const measured=verifyMelodicGroupPhase(alternative,clocks,selected);if(measured){plan=alternative;phase=measured;}}}catch{/* Missing or failed independent evidence preserves the ordinary refusal. */}}
  if(!phase)return {...unchanged,harmony:{...unchanged.harmony,reason:"The complete melodic pair and its repeats do not independently verify their original rhythmic phase on the native lead."}};
  const fit=fitNativeMelodicGroupHarmony(plan,selected);
  if(plan.nativeMelodicPairRepeat&&fit.harmony.pitchSemitones!==0)return {...unchanged,harmony:{...unchanged.harmony,reason:"The verified melodic repeat requires separate pitch-specific quiet-edge evidence."}};
  const withProof=(p:NativeRoleClockPlan,proof:NonNullable<ReturnType<typeof verifyPreparedMelodicGroupClock>>):NativeRoleClockPlan=>{
   const result:NativeRoleClockPlan={...p,roles:proof.spectralClockRender?p.roles.map(r=>r.role==="bass"||r.role==="other"?{...r,renderMode:PROTECTED_SPECTRAL_CLOCK_MODE}:r):proof.bassRenderMode?p.roles.map(r=>r.role==="bass"?{...r,renderMode:proof.bassRenderMode}:r):p.roles,nativeMelodicGroupClock:proof};
   if(proof.spectralClockRender&&!validateNativeProtectedSpectralPlan(result))throw Error("Protected spectral group evidence did not bind to the complete selected pair.");
   return result;
  };
  let proof=verifyPreparedMelodicGroupClock(fit.plan,clocks,selected,phase,!plan.nativeMelodicPairRepeat&&input.allowSourceEnvelope!==false);
  if(!proof&&fit.harmony.pitchSemitones!==0){
   proof=verifyPreparedMelodicGroupClock(plan,clocks,selected,phase,input.allowSourceEnvelope!==false);
   if(proof)return {plan:withProof(plan,proof),harmony:{...fit.harmony,status:"unavailable",pitchSemitones:0,reason:"The paired pitch move did not verify actual source attacks and levels; the original donor pitches are retained."}};
  }
  if(plan.nativeMelodicPairRepeat&&(proof?.bassRenderMode||proof?.spectralClockRender))proof=null;
  if(!proof)return {...unchanged,harmony:{...unchanged.harmony,reason:"The actual prepared Bass and Instruments did not independently verify paired attacks, pitch and quiet/active levels."}};
  return {...fit,plan:withProof(fit.plan,proof)};
 }
 const donorVocal=donor.find(r=>r.role==="vocals");
 if(donorVocal){
  const bass=plan.roles.find(r=>r.role==="bass")!,melody=plan.roles.find(r=>r.role==="other")!;
  if(!bass.native||!melody.native||!donorVocal.passes.length||
   donorVocal.passes[0]!.sourceDurationFrames!==donorVocal.preparedSourceFrames||
   donorVocal.passes.some(p=>!p.tempoMap||p.sourceOffsetFrame!==0))
   return {...unchanged,harmony:{...unchanged.harmony,reason:"Donor vocalist needs complete native tonal backing and verified source-zero vocal passes for automatic pitch evidence."}};
  const vocalPcm=find("vocals"),mono=downsampleToAnalysisPcm(vocalPcm),pitchFrames=detectVocalPitchFrames(mono);
  let fittedPlan=plan;
  if(donor.length===1&&donorVocal.passes.length>1&&plan.clockRefinement){
   const period=plan.clockRefinement.lead.periodMs,cycle=ms(donorVocal.preparedOutputFrames);
   const drift=Math.abs(cycle-Math.round(cycle/period)*period),extra=Math.ceil(cycle/period)*period-cycle;
   if(drift>=60&&extra>=60&&extra<=Math.min(400,period*.8)){
    const voiced=pitchFrames.filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null);
    const attacks=detectSpectralAttacks(mono).filter(a=>a.confidence>=.5&&a.strength>=.15);
    const voicedAttacks=attacks.filter(a=>voiced.some(f=>Math.abs(f.timestampMs-a.timestampMs)<=100)).map(a=>a.timestampMs);
    const silence=measureNativeSilentEdges([{role:"vocals",pcm:vocalPcm,protectedMs:[...voiced.map(f=>f.timestampMs),...attacks.map(a=>a.timestampMs)]}]);
    const restart=silence?fitNativeVocalRestart({plan,clocks,quietEdges:silence,voicedAttacksMs:voicedAttacks}):null;
    if(restart)fittedPlan=restart.plan;
   }
  }
  const fittedVoice=fittedPlan.roles.find(r=>r.role==="vocals")!;
  const durationMs=ms(fittedPlan.durationFrames),nativeMs=ms(bass.preparedSourceFrames);
  const input={
   frames:pitchFrames,
   segments:fittedVoice.passes.map(p=>({mashupStartMs:ms(p.timelineStartFrame),mashupEndMs:ms(p.timelineStartFrame+p.durationFrames),vocalsFromMs:0,
    vocalsToMs:ms(p.sourceDurationFrames),crossfadeMs:0,rationale:"Complete incoming vocal on verified native backing clock; do not re-anchor its internal phrases.",localTempoMap:p.tempoMap!})),
   ratio:donorVocal.durationRatio,sourceDurationMs:ms(donorVocal.preparedSourceFrames),durationMs,
   bass:measureVocalBackingPitchBank(find("bass"),44100,"bass"),melody:measureVocalBackingPitchBank(find("other"),44100,"melody"),
   ...(durationMs>nativeMs?{backingLoopMs:nativeMs,...(fittedPlan.nativeVocalBackingTiming?{backingRestartGapMs:ms(fittedPlan.nativeVocalBackingTiming.gapFrames)}:fittedPlan.nativeMeterAlias?{backingRestartGapMs:ms(fittedPlan.nativeMeterAlias.backingRestart.gapFrames)}:{})}:{})};
  const fit=input.segments.length>1?fitRepeatedNativeVocalHarmony({...input,...(fittedPlan.vocalRestartTiming?{verifiedRestartGapMs:ms(fittedPlan.vocalRestartTiming.gapFrames)}:{})}):fitFullLengthVocalHarmony(input);
  const recurring=fit.status==="unavailable"&&donor.length===1?fitNativeRecurringVocalHarmony(fittedPlan,clocks,selected,pitchFrames):null;
  const candidate=fit.status==="measured"?fit.semitones:recurring?.status==="measured"?recurring.semitones:0,source=selected.find(r=>r.role==="vocals");
  const proof=candidate&&source?prepareNativeVocalPitchProof(fittedVoice,source,pitchFrames,candidate):null;
  const semitones=proof?candidate:0;
  if(candidate&&!proof)return {plan:fittedPlan,harmony:{...fit,status:"unavailable",pitchSemitones:0,reason:"The exact prepared vocal does not independently reproduce the proposed pitch in every quarter; retain the original singer.",...(recurring?{recurringCore:recurring.summary,recurringPassFits:recurring.passFits}: {})}};
  return {plan:{...fittedPlan,...(proof?{nativeVocalPitchProof:proof}:{}),roles:fittedPlan.roles.map(r=>r.role==="vocals"?{...r,pitchSemitones:semitones}:r)},
   harmony:{status:recurring?.status==="measured"?"measured":fit.status,reason:recurring?.status==="measured"?"Every actual singer pass agrees with independently verified local backing cores. Audition for musical feel.":recurring?"Local backing chord cores are verified, but complete placed vocal evidence remains inconclusive; retain original pitch.":fit.reason,pitchSemitones:semitones,scores:fit.scores,...(proof?{renderCheck:proof}:{}),...(recurring?{recurringCore:recurring.summary,recurringPassFits:recurring.passFits}:{}),
    ...("passFits" in fit?{passFits:fit.passFits}:{stableFrames:fit.stableFrames,matchedFrames:fit.matchedFrames,collectionEvidence:fit.collectionEvidence})}};
 }
 const pitched=donor.filter(r=>r.role==="bass"||r.role==="other");
 if(pitched.length!==1||donor.some(r=>r.role!==pitched[0]!.role&&r.role!=="drums"))return unchanged;

 const target=pitched[0]!;
 const durationMs=ms(plan.durationFrames),period=60000/plan.masterBpm;
 const nativeRole=(role:NativeRole)=>plan.roles.find(r=>r.role===role)!;
 const nativeFrames=nativeRole("vocals").preparedSourceFrames;
 const extended=plan.durationFrames>nativeFrames;
 const backingLoopMs=extended?ms(nativeFrames):undefined;
 // A phase search cannot be allowed to change the validated extended timeline.
 // Do not rerun a phase-shifting search for two coherently selected donor
 // rhythm lanes. Their existing shared attack clock is a performance.
 const candidates=nativeHarmonyPlacementCandidates({plan,clocks,roleSourceIds,fixedPlacement:input.fixedPlacement,extended,donorCount:donor.length,entryFrame:target.entryFrame,periodMs:period});
 if(!candidates.length)return unchanged;
 if(target.role==="bass"){
  const notes=detectBassPitchSegments(downsampleToAnalysisPcm(find("bass")));
  const rawNative=input.originalNativeBass?detectBassPitchSegments(downsampleToAnalysisPcm(input.originalNativeBass)):[];
  const native=extended?placeNativeEvidence(rawNative,nativeRole("other")):rawNative;
  const mel=find("other");
  const chords=detectHarmonyTimeline(downsampleToAnalysisPcm(mel),2).flatMap(c=>{
   const pcs=harmonyPitchClasses(c);return pcs&&c.confidence>=HARMONY_TEMPLATE_MIN_MARGIN?[{startMs:c.startMs,endMs:c.endMs,root:pcs[0]??null,pitchClasses:pcs}]:[];
  });
  const windows=salience(mel);
  const retainedVoice=donor.length===2&&donor.some(r=>r.role==="drums")&&nativeRole("vocals").native&&rawNative.length>=24?detectVocalPitchFrames(downsampleToAnalysisPcm(find("vocals"))):[];
  const scorePlan=(p:NativeRoleClockPlan)=>{
   const r=p.roles.find(x=>x.role==="bass")!;
   const fit=fitFullLengthBass({notes,chords,passes:passes(r),durationMs,backingLoopMs,salience:windows});
   const corroboration=nativeBassCorroboration(fit,native,notes,durationMs,ms(target.preparedSourceFrames));
   // A measured existing gate or independent three-way corroboration. No
   // change to the old path and no automatic vocalist transposition.
   const named=[...fit.scores].sort((a,b)=>a.contradictionShare-b.contradictionShare)[0],zero=fit.scores.find(x=>x.pitchSemitones===0);
   const spec=fit.salienceScores?.[0],specZero=fit.salienceScores?.find(x=>x.pitchSemitones===0);
   // A two-lane rhythm replacement retains the singer's original relationship
   // to its bass as an independent witness. Never infer pitch through silence.
   const groupVocal=retainedVoice.length&&fit.pitchSemitones===0&&!corroboration&&named&&zero&&spec&&specZero&&named.pitchSemitones!==0&&named.pitchSemitones===spec.pitchSemitones&&
    zero.judgedMs>=12000&&zero.distinctPitches>=3&&zero.bedChordChanges>=3&&zero.contradictionShare-named.contradictionShare>=.20&&named.contradictionShare<=.35&&named.supportShare-zero.supportShare>=.15&&
    spec.first-specZero.first>=.10&&spec.second-specZero.second>=.10&&spec.coveredMs>=zero.examinedMs*.75
    ?corroborateNativeGroupVocal({candidate:named.pitchSemitones,namedWinner:named.pitchSemitones,spectralWinner:spec.pitchSemitones,
       nativeDurationMs:ms(nativeFrames),durationRatio:r.durationRatio,entryMs:ms(r.entryFrame),nativeBass:rawNative,donorBass:notes,nativeVocal:retainedVoice}):null;
   // A disagreement is not an invitation to promote the spectral winner.
   // Report the independent retained-vocal relationship without passing a
   // fabricated named winner to the original strict approval function.
   const conflictWitness=retainedVoice.length&&fit.pitchSemitones===0&&!corroboration&&named&&spec&&named.pitchSemitones!==spec.pitchSemitones&&spec.pitchSemitones!==0
    ?measureNativeGroupVocalRelationship({candidate:spec.pitchSemitones,nativeDurationMs:ms(nativeFrames),durationRatio:r.durationRatio,entryMs:ms(r.entryFrame),nativeBass:rawNative,donorBass:notes,nativeVocal:retainedVoice}):null;
   const rhythmPitchConflict=conflictWitness&&named&&spec?{namedCandidate:named.pitchSemitones,spectralCandidate:spec.pitchSemitones,namedJudgedMs:named.judgedMs,namedExaminedMs:named.examinedMs,retainedWitnessSupportsSpectral:conflictWitness.accepted,retainedWitnessMean:conflictWitness.mean}:null;
   const pitch=corroboration?.pitchSemitones??(groupVocal?.accepted?groupVocal.candidate:fit.pitchSemitones);
   const spectral=fit.salienceScores?.find(x=>x.pitchSemitones===pitch);
   return {p,fit,corroboration,groupVocal,rhythmPitchConflict,pitch,spectral};
  };
  const scored=candidates.map(scorePlan);
  let best=scored[0]!;
  for(const x of scored.slice(1))if(x.pitch!==0&&x.spectral&&
   (!best.pitch||!best.spectral||x.spectral.mean-best.spectral.mean>.025&&x.spectral.first-best.spectral.first>.015&&x.spectral.second-best.spectral.second>.015))best=x;
  // A selected Bass may restart out of the lead pocket even when its full
  // performance tempo is correct. Consider a tiny gap-free compromise only
  // after measured harmonic fit, and keep the old arrangement if either
  // placement or harmonic evidence regresses.
  if(!input.fixedPlacement&&best.pitch!==0&&best.spectral&&best.p.roles.find(r=>r.role==="bass")?.passes.length===2&&donor.length===1){
   const attacks=detectSpectralAttacks(downsampleToAnalysisPcm(find("bass"))).filter(x=>x.confidence>=.5&&x.strength>=.15).map(x=>x.timestampMs);
   const cycle=fitNativeBassCycle({plan:best.p,clocks,attacksMs:attacks,noteStartsMs:notes.filter(n=>n.confidence>=.5).map(n=>n.startMs)});
   if(cycle){
    const candidate=scorePlan(cycle.plan),before=best.fit.scores.find(s=>s.pitchSemitones===best.pitch),after=candidate.fit.scores.find(s=>s.pitchSemitones===candidate.pitch);
    if(candidate.pitch===best.pitch&&before&&after&&candidate.spectral&&bassCycleRetainsHarmony({score:before,salience:best.spectral},{score:after,salience:candidate.spectral}))best=candidate;
   }
  }
  // A quiet source seam offers a separate option which never changes the
  // first pass or its rate. Keep the exact same pitch and the established
  // harmonic-retention guard, including when pitch selection abstains.
  const fittedBass=best.p.roles.find(r=>r.role==="bass");
  if(!input.fixedPlacement&&!best.p.nativeBassCycle&&!best.p.bassRestartTiming&&best.spectral&&donor.length===1&&
    fittedBass?.passes.length===2&&best.p.clockRefinement){
   const p=best.p.clockRefinement.lead.periodMs,cycle=ms(fittedBass.preparedOutputFrames),gap=Math.ceil(cycle/p)*p-cycle;
   if(gap>=60&&gap<=Math.min(150,p*.35)){
    const pcm=find("bass"),sourceAttacks=detectSpectralAttacks(downsampleToAnalysisPcm(pcm)).filter(x=>x.confidence>=.5&&x.strength>=.15).map(x=>x.timestampMs);
    const trustedNotes=notes.filter(n=>n.confidence>=.5);
    const protectedMs=[...sourceAttacks,...trustedNotes.flatMap(n=>[n.startMs,n.endMs])];
    const quiet=measureNativeSilentEdges([{role:"bass",pcm,protectedMs}]);
    const restart=quiet?fitNativeBassQuietRestart({plan:best.p,clocks,quietEdges:quiet,attacksMs:sourceAttacks,noteStartsMs:trustedNotes.map(n=>n.startMs)}):null;
    if(restart){
      const candidate=scorePlan(restart),before=best.fit.scores.find(s=>s.pitchSemitones===best.pitch),after=candidate.fit.scores.find(s=>s.pitchSemitones===candidate.pitch);
      if(candidate.pitch===best.pitch&&before&&after&&candidate.spectral&&bassCycleRetainsHarmony({score:before,salience:best.spectral},{score:after,salience:candidate.spectral})){
       const prepared=prepareWholeRoleSource(pcm,fittedBass.durationRatio,best.pitch);
       const approved=confirmPreparedBassQuietRestart(restart,prepared,protectedMs.map(t=>t*fittedBass.durationRatio));
       if(approved)best={...candidate,p:approved};
      }
    }
   }
  }
  return {plan:{...best.p,roles:best.p.roles.map(r=>r.role==="bass"?{...r,pitchSemitones:best.pitch}:r)},
   harmony:{status:best.pitch?"measured":best.fit.status,reason:best.corroboration?"Named chord improvement, placed pitch energy and native bass collection independently agree.":best.groupVocal?.accepted?"Named chords and spectral pitch agree with the retained singer and original bass in every quarter.":best.fit.reason,pitchSemitones:best.pitch,scores:best.fit.scores,salienceScores:best.fit.salienceScores,corroboration:best.corroboration,...(best.groupVocal?.accepted?{groupVocalCorroboration:best.groupVocal}:{}),...(best.pitch===0&&best.rhythmPitchConflict?{rhythmPitchConflict:best.rhythmPitchConflict}:{})}};
 }
 if(target.role==="other"){
  const source=salience(find("other")),vocal=salience(find("vocals")),bass=detectBassPitchSegments(downsampleToAnalysisPcm(find("bass")));
  const vocalPasses=nativeRole("vocals").passes.map(p=>({timelineStartMs:ms(p.timelineStartFrame),sourceOffsetMs:ms(p.sourceOffsetFrame),
   durationMs:ms(p.durationFrames),map:donorClipTempoMap(ms(p.sourceDurationFrames),ms(p.durationFrames),1)!}));
  const scored=candidates.map(p=>{
   const r=p.roles.find(x=>x.role==="other")!;
   const fit=fitFullLengthInstrument({source,retainedHarmony:[],retainedBass:bass,vocal,instrumentPasses:passes(r),vocalPasses,vocalPitchSemitones:0,durationMs,backingLoopMs});
   const pitch=fit.jointVocalPitchSemitones===undefined?fit.pitchSemitones:0;
   return {p,fit,pitch,score:fit.scores.find(x=>x.pitchSemitones===pitch)};
  });
  let best=scored[0]!;
  for(const x of scored.slice(1))if(x.pitch&&x.score&&(!best.score||
    x.score.bass.first-best.score.bass.first>.035&&x.score.bass.second-best.score.bass.second>.035&&
    x.score.vocal.first>=best.score.vocal.first-.025&&x.score.vocal.second>=best.score.vocal.second-.025))best=x;
  const renderReview=best.pitch?reviewNativeInstrumentPitch(plan,best.p,selected,best.pitch):null;
  if(renderReview&&renderReview.status!=="accepted")return {plan,harmony:{status:renderReview.status==="rejected"?"measured":"unavailable",
   reason:renderReview.reason+" Original Instruments pitch and placement retained.",pitchSemitones:0,scores:best.fit.scores,renderedInstrumentPitchReview:renderReview}};
  return {plan:{...best.p,roles:best.p.roles.map(r=>r.role==="other"?{...r,pitchSemitones:best.pitch}:r)},
   harmony:{status:best.pitch?"measured":best.fit.status,reason:renderReview?renderReview.reason:best.fit.jointVocalPitchSemitones!==undefined?"Joint singer pitch change withheld: the native lead vocalist is immutable.":best.fit.reason,pitchSemitones:best.pitch,scores:best.fit.scores,...(renderReview?{renderedInstrumentPitchReview:renderReview}:{})}};
 }
 return unchanged;
}
