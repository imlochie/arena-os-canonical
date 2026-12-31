import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeStructuredRhythmProof} from "./native-structured-rhythm-fit";
import type {measureFusedBassLevels,measuredFusedBassPitch,pairedAttackQuarters} from "./native-fused-bass-evidence";
import {fusedBassLevelsAccepted,fusedBassPitchAccepted,pairedAttackQuartersAccepted} from "./native-fused-bass-geometry";
import {validNativeRhythmIntroSupport,type NativeRhythmIntroSupport,type NativeRhythmIntroLane} from "./native-rhythm-intro-geometry";
import {fusedBassTransformEligible} from "./local-tempo-map";

type ChordRow={noteOverlapMs:number;namedChordMs:number;member:number};
export type StructuredBassPreparationRow={
 levels:NonNullable<ReturnType<typeof measureFusedBassLevels>>;
 pitch:ReturnType<typeof measuredFusedBassPitch>;
 pair:NonNullable<ReturnType<typeof pairedAttackQuarters>>;
 phase:number[];phaseStrength:number[];sourcePhaseStrength:number[];
 voiceQuarters:NativeStructuredRhythmProof["voiceQuarters"];
 chord:ChordRow[];
 truePeakDb:number;peak:number;first:number;last:number;
 intro:NativeRhythmIntroLane|null;
};
export type NativeStructuredBassPreparation={
 version:"structured-fused-bass-v1";sourceId:string;sourceChecksumSha256:string;bassChecksumSha256:string;drumChecksumSha256:string;
 nativeBassChecksumSha256:string;sourceFrames:number;preparedFrames:number;timelineFrames:number;entryFrame:number;ratio:number;pitch:number;
 baseline:StructuredBassPreparationRow;final:StructuredBassPreparationRow;intro:NativeRhythmIntroSupport;preparedPcmSha256:string;
};
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const unit=(x:number)=>finite(x)&&x>=0&&x<=1;
const count=(x:number)=>Number.isSafeInteger(x)&&x>=0;
const sha=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const numeric=(x:unknown)=>x===null||finite(x);
const four=(x:unknown):x is any[]=>Array.isArray(x)&&x.length===4&&x.every(v=>v!==null&&v!==undefined);
function sameIntroGeometry(x:NativeRhythmIntroLane,y:NativeRhythmIntroLane){
 const {maxQuietRmsDb:a,maxShortPeakDb:b,...one}=x,{maxQuietRmsDb:c,maxShortPeakDb:d,...two}=y;
 return JSON.stringify(one)===JSON.stringify(two);
}
function validRow(r:StructuredBassPreparationRow){
 return !!r&&four(r.levels)&&r.levels.every(q=>count(q.active)&&count(q.quiet)&&[q.activeMedianDb,q.activeP90AbsDb,q.quietSourceP90Db,q.quietPreparedP90Db].every(numeric)&&
    q.activeP90AbsDb!==null&&q.activeP90AbsDb>=0&&q.activeMedianDb!==null&&Math.abs(q.activeMedianDb)<=q.activeP90AbsDb)&&fusedBassLevelsAccepted(r.levels)
  &&four(r.pitch)&&r.pitch.every(q=>finite(q.expectedMs)&&finite(q.coverage)&&unit(q.exact))&&fusedBassPitchAccepted(r.pitch)
  &&four(r.pair)&&r.pair.every(q=>count(q.active)&&count(q.matched)&&q.matched<=q.active&&unit(q.coverage)&&q.coverage===q.matched/(q.active||1)&&
    [q.medianRelativeMs,q.p90RelativeMs,q.p90BassMs,q.p90DrumsMs].every(x=>finite(x)&&x>=0))&&pairedAttackQuartersAccepted(r.pair)
  &&four(r.phase)&&r.phase.every(x=>finite(x)&&Math.abs(x)<=35)
  &&four(r.phaseStrength)&&four(r.sourcePhaseStrength)&&[...r.phaseStrength,...r.sourcePhaseStrength].every(x=>unit(x)&&x>=.03)
  &&four(r.voiceQuarters)&&r.voiceQuarters.every(q=>[q.actualDissonance,q.nativeDissonance,q.unshiftedDissonance].every(unit)
    &&[q.confidentVoiceFrames,q.actualOverlap,q.nativeOverlap].every(count)&&q.actualOverlap<=q.confidentVoiceFrames&&q.nativeOverlap<=q.confidentVoiceFrames)
  &&Array.isArray(r.chord)&&r.chord.length>=1&&r.chord.length<=3&&r.chord.every(q=>!!q&&finite(q.noteOverlapMs)&&q.noteOverlapMs>=0&&finite(q.namedChordMs)&&q.namedChordMs>=q.noteOverlapMs&&unit(q.member))
  &&finite(r.truePeakDb)&&r.truePeakDb<=0&&unit(r.peak)&&r.first===0&&r.last===0;
}
/** Only an already accepted, intact structured arrangement can add this
 * preparation. Original evidence is retained as a separate historical proof.
 * The actual final Bass preparation must independently improve dynamics
 * and preserve attacks, notes, vocal/Other context and exact intro geometry. */
export function validateStructuredBassPreparation(plan:NativeRoleClockPlan,p=plan.nativeStructuredBassPreparation):boolean{
 if(p===undefined)return !plan.nativeStructuredRhythm||!plan.roles.some(r=>r.renderMode==="fused-bass-v1");
 const e=plan.nativeStructuredRhythm,b=plan.roles.find(r=>r.role==="bass"),d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 if(!p||!e||!e.attackGain||!b||!d||!v||b.renderMode!=="fused-bass-v1"||d.renderMode!=="drum-source-attack-gain-v1"||
  p.version!=="structured-fused-bass-v1"||p.sourceId!==b.sourceId||p.sourceChecksumSha256!==b.sourceChecksumSha256||
  p.bassChecksumSha256!==b.stemChecksumSha256||p.drumChecksumSha256!==d.stemChecksumSha256||p.nativeBassChecksumSha256!==e.nativeBassChecksum||
  p.sourceFrames!==b.preparedSourceFrames||p.preparedFrames!==b.preparedOutputFrames||p.timelineFrames!==plan.durationFrames||p.entryFrame!==b.entryFrame||p.ratio!==b.durationRatio||p.pitch!==b.pitchSemitones||
  !fusedBassTransformEligible(b.durationRatio,b.pitchSemitones)||plan.durationFrames>44100*300||!sha(p.preparedPcmSha256)||
  !validRow(p.baseline)||!validRow(p.final)||!p.intro||!validNativeRhythmIntroSupport(plan,p.intro))return false;
 const a=p.baseline,c=p.final;
 const oldBass=e.intro.lanes.find(l=>l.role==="bass")??null;
 if(JSON.stringify(a.intro)!==JSON.stringify(oldBass)||JSON.stringify(a.voiceQuarters)!==JSON.stringify(e.voiceQuarters)||
  a.phase.some((x,i)=>Math.abs(x-e.pairedErrorMs[i]!)>1e-6)||oldBass===null||!c.intro||!sameIntroGeometry(oldBass,c.intro)||
  JSON.stringify(p.intro.lanes)!==JSON.stringify(e.intro.lanes.map(l=>l.role==="bass"?c.intro:l)))return false;
 if(c.levels.filter((q,i)=>a.levels[i]!.activeP90AbsDb!-q.activeP90AbsDb!>=.35).length<3||
  c.levels.some((q,i)=>q.active!==a.levels[i]!.active||q.quiet!==a.levels[i]!.quiet||q.quietSourceP90Db!==a.levels[i]!.quietSourceP90Db||q.activeP90AbsDb!>a.levels[i]!.activeP90AbsDb!+.15)||
  c.pitch.some((q,i)=>q.expectedMs!==a.pitch[i]!.expectedMs||q.coverage<a.pitch[i]!.coverage-.01||q.exact<a.pitch[i]!.exact-.01)||
  c.pair.some((q,i)=>q.active!==a.pair[i]!.active||q.matched<a.pair[i]!.matched||q.p90RelativeMs!>a.pair[i]!.p90RelativeMs!||q.p90BassMs!>a.pair[i]!.p90BassMs!||q.p90DrumsMs!>a.pair[i]!.p90DrumsMs!)||
  c.phase.some((x,i)=>Math.abs(x)>Math.abs(a.phase[i]!)+5)||c.sourcePhaseStrength.some((x,i)=>x!==a.sourcePhaseStrength[i])||
  c.peak>a.peak+.01||c.truePeakDb>a.truePeakDb+.01)return false;
 let supported=0;
 for(const [i,q] of c.voiceQuarters.entries()){
  const old=a.voiceQuarters[i]!;
  if(q.confidentVoiceFrames!==old.confidentVoiceFrames||q.nativeOverlap!==old.nativeOverlap||q.nativeDissonance!==old.nativeDissonance||q.actualOverlap<old.actualOverlap*.99)return false;
  if(q.actualOverlap<50){if(c.intro.cutoffMs<(i+1)*v.preparedSourceFrames/44.1/4)return false;}
  else {supported++;if(q.actualDissonance>q.nativeDissonance+.07||q.actualDissonance>q.unshiftedDissonance-.12||q.actualDissonance>old.actualDissonance+.02)return false;}
 }
 if(supported<3||a.chord.length!==c.chord.length||c.chord[0]!.noteOverlapMs<8000||a.chord[0]!.noteOverlapMs<8000||
  c.chord.some((q,i)=>q.namedChordMs!==a.chord[i]!.namedChordMs||q.noteOverlapMs<a.chord[i]!.noteOverlapMs*.99||q.member<a.chord[i]!.member-.02||
    (i>0&&Math.min(q.noteOverlapMs,a.chord[i]!.noteOverlapMs)<8000&&JSON.stringify(q)!==JSON.stringify(a.chord[i]))))return false;
 return true;
}
