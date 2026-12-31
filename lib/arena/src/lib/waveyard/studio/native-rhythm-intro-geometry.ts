import type {NativeRoleClockPlan} from "./native-lead-role-clock";
const finite=(x:number)=>Number.isFinite(x);
const sha=(x:string)=>/^[a-f0-9]{64}$/.test(x);
export type RhythmRole="drums"|"bass";
export type NativeRhythmIntroLane={
 role:RhythmRole;nativeSourceId:string;nativeSourceChecksumSha256:string;nativeStemChecksumSha256:string;
 sourceFrames:number;donorSourceId:string;donorSourceChecksumSha256:string;donorStemChecksumSha256:string;
 donorEntryFrame:number;donorRatio:number;donorPitch:number;cutoffMs:number;cutoffFrames:number;fadeMs:number;
 maxQuietRmsDb:number;maxShortPeakDb:number;nativeActiveShare:number;firstSustainedMs:number|null;firstConfidentNoteMs:number|null;firstProtectedTransientMs:number|null;
};
export type NativeRhythmIntroSupport={version:"native-rhythm-intro-v1";lanes:NativeRhythmIntroLane[]};
export function nativeRhythmIntroAutomation(lane:NativeRhythmIntroLane,sourceGroupGain=1){
 if(!finite(sourceGroupGain)||sourceGroupGain<.5||sourceGroupGain>1)throw Error("Invalid native rhythm intro source-group gain.");
 return [{timelineMs:0,value:sourceGroupGain},{timelineMs:lane.cutoffMs-lane.fadeMs,value:sourceGroupGain},{timelineMs:lane.cutoffMs,value:0}];
}
export function validNativeRhythmIntroSupport(plan:NativeRoleClockPlan,proof:NativeRhythmIntroSupport|undefined){
 if(!proof)return true;
 if(proof.version!=="native-rhythm-intro-v1"||!Array.isArray(proof.lanes)||!proof.lanes.length||proof.lanes.length>2||new Set(proof.lanes.map(l=>l.role)).size!==proof.lanes.length)return false;
 const lead=plan.roles.find(r=>r.native&&r.role==="vocals");
 if(!lead||lead.sourceId!==plan.leadSourceId)return false;
 return proof.lanes.every(l=>{
  const d=plan.roles.find(r=>r.role===l.role&&!r.native);
  return d&&["drums","bass"].includes(l.role)&&l.nativeSourceId===plan.leadSourceId&&l.nativeSourceChecksumSha256===lead.sourceChecksumSha256&&sha(l.nativeStemChecksumSha256)&&
   l.sourceFrames===lead.preparedSourceFrames&&l.donorSourceId===d.sourceId&&l.donorSourceChecksumSha256===d.sourceChecksumSha256&&l.donorStemChecksumSha256===d.stemChecksumSha256&&l.donorEntryFrame===d.entryFrame&&l.donorRatio===d.durationRatio&&l.donorPitch===d.pitchSemitones&&
   Number.isSafeInteger(l.cutoffMs)&&l.cutoffMs>=2000&&l.cutoffMs<=60000&&l.cutoffMs%100===0&&l.cutoffFrames===Math.round(l.cutoffMs*44.1)&&l.cutoffFrames<=Math.min(l.sourceFrames,plan.durationFrames)&&
   Number.isInteger(l.fadeMs)&&l.fadeMs===Math.round(Math.min(400,Math.max(150,30000/plan.masterBpm)))&&finite(l.maxQuietRmsDb)&&l.maxQuietRmsDb<= -42&&finite(l.maxShortPeakDb)&&l.maxShortPeakDb<= -18&&finite(l.nativeActiveShare)&&l.nativeActiveShare>=.5&&l.nativeActiveShare<=1&&
   [l.firstSustainedMs,l.firstConfidentNoteMs,l.firstProtectedTransientMs].every(t=>t===null||Number.isSafeInteger(t)&&t>=l.cutoffMs&&t%100===0)&&
   Math.min(l.firstSustainedMs??Infinity,l.firstConfidentNoteMs??Infinity,l.firstProtectedTransientMs??Infinity)===l.cutoffMs;
 });
}

/** A separate, explicitly requested native drummer lead-in for one incoming
 * drum role. The existing native performance and incoming role placements
 * are untouched. Never use this receipt as proof of the later groove. */
export function nativeDrumLeadInEligible(plan:NativeRoleClockPlan){
 const d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals");
 return !!d&&!!v&&!d.native&&d.sourceId!==plan.leadSourceId&&sha(d.sourceChecksumSha256)&&sha(d.stemChecksumSha256)&&d.pitchSemitones===0&&v.native&&v.sourceId===plan.leadSourceId&&plan.roles.length===4&&new Set(plan.roles.map(r=>r.role)).size===4&&
  !plan.nativeStructuredRhythm&&!plan.nativeDeepBacking&&!plan.crossPulse&&!d.renderMode&&!d.warpPoints&&!d.quietPhraseRotation&&
  [v.preparedSourceFrames,d.preparedSourceFrames].every(n=>Number.isSafeInteger(n)&&n>=44100*45&&n<=44100*300)&&
  plan.roles.filter(r=>r!==d).every(r=>r.native&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===v.sourceChecksumSha256&&r.entryFrame===0&&r.pitchSemitones===0&&r.durationRatio===1&&
   r.preparedSourceFrames===v.preparedSourceFrames&&r.preparedOutputFrames===v.preparedSourceFrames&&r.passes[0]?.timelineStartFrame===0&&r.passes[0]?.sourceOffsetFrame===0&&r.passes[0]?.sourceDurationFrames===r.preparedSourceFrames&&r.passes[0]?.durationFrames===r.preparedSourceFrames&&r.passes[0]?.tempoMap===null);
}
export function validNativeDrumLeadIn(plan:NativeRoleClockPlan,proof=plan.nativeDrumLeadIn){
 if(proof===undefined)return true;
 if(!proof||!Array.isArray(proof.lanes)||proof.lanes.length!==1||!proof.lanes[0]||!nativeDrumLeadInEligible(plan)||!validNativeRhythmIntroSupport(plan,proof))return false;
 const l=proof.lanes[0]!;
 // Only a genuinely sustained donor entrance after an appreciably long
 // quiet span is worth offering, not an isolated click or a short fill.
 return l.role==="drums"&&l.cutoffMs>=10000&&l.nativeActiveShare*l.cutoffMs>=8000&&
  l.firstProtectedTransientMs===l.cutoffMs&&l.firstSustainedMs!==null&&l.firstSustainedMs<=l.cutoffMs+1000&&l.firstConfidentNoteMs===null;
}
export function nativeRhythmIntroLanes(plan:NativeRoleClockPlan):NativeRhythmIntroLane[]{
 return plan.nativeStructuredBassPreparation?.intro.lanes??plan.nativeStructuredRhythm?.intro.lanes??plan.nativeDrumLeadIn?.lanes??[];
}
