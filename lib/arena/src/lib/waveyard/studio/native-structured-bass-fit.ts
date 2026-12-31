import {createHash} from "node:crypto";
import {detectBassPitchSegments,detectVocalPitchFrames,detectHarmonyTimeline} from "../worker-local/analysis-engine";
import {harmonyPitchClasses,HARMONY_TEMPLATE_MIN_MARGIN} from "../types/harmony-analysis";
import {truePeakDb} from "../mixer/meters";
import {downsampleToAnalysisPcm} from "./mashup";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {measureNativeRhythmIntroLane} from "./native-rhythm-intro-support";
import {weightedPulseEnvelope,pulseQuarterRange,pulseWrap} from "./native-coherent-pulse";
import {broadBandAttackEnvelope,measureFusedBassLevels,measuredFusedBassPitch,pairedAttackQuarters} from "./native-fused-bass-evidence";
import {fusedBassTransformEligible} from "./local-tempo-map";
import {validateNativeStructuredRhythm} from "./native-structured-rhythm-geometry";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {StructuredBassPreparationRow,NativeStructuredBassPreparation} from "./native-structured-bass-geometry";

const pc=(x:number)=>(x%12+12)%12,dis=(x:number)=>[1,6,11].includes(pc(x))?1:0;
const matches=(r:NativeRolePlacement,s:NativeRolePcm|undefined):s is NativeRolePcm=>!!s&&s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===r.preparedSourceFrames*2;
const digest=(a:Float32Array)=>createHash("sha256").update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength)).digest("hex");

/** Independently re-prepare the exact already-admitted Bass role. Neither its
 * timebase, pitch, entry, arrangement, other roles nor user faders change. */
export function fitStructuredFusedBass(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],nativeBass:NativeRolePcm):NativeRoleClockPlan|null{
 const e=plan.nativeStructuredRhythm;
 if(!e?.attackGain||plan.nativeStructuredBassPreparation||!validateNativeStructuredRhythm(plan)||plan.durationFrames>44100*300)return null;
 const r=plan.roles.find(p=>p.role==="bass")!,d=plan.roles.find(p=>p.role==="drums")!,v=plan.roles.find(p=>p.role==="vocals")!,o=plan.roles.find(p=>p.role==="other")!;
 if(r.renderMode!==undefined||!fusedBassTransformEligible(r.durationRatio,r.pitchSemitones)||!e.intro.lanes.some(l=>l.role==="bass"))return null;
 const get=(p:NativeRolePlacement)=>selected.find(x=>x.role===p.role&&x.sourceId===p.sourceId);
 const bass=get(r),drums=get(d),voice=get(v),other=get(o);
 if(!matches(r,bass)||!matches(d,drums)||!matches(v,voice)||!matches(o,other)||
  !matches({...v,role:"bass",stemChecksumSha256:e.nativeBassChecksum},nativeBass))return null;
 const ratio=r.durationRatio,span=v.preparedSourceFrames/44.1;
 // All analysis is on actual production-prepared samples, not the target
 // rate or a source-reference approximation. Process alternate Bass one at
 // a time and keep only compact independent witness rows.
 const actualDrum=renderNativeRoleTrack(d,drums,plan.durationFrames);
 const drumFirst=actualDrum.subarray(d.entryFrame*2,(d.entryFrame+d.preparedOutputFrames)*2);
 const se=broadBandAttackEnvelope(bass.pcm),de=broadBandAttackEnvelope(drums.pcm),dp=broadBandAttackEnvelope(drumFirst);
 const rd=pulseQuarterRange(weightedPulseEnvelope(actualDrum),e.leadBpm,span),sd=pulseQuarterRange(weightedPulseEnvelope(drums.pcm),e.donorBpm,(span-r.entryFrame/44.1)/ratio),sb=pulseQuarterRange(weightedPulseEnvelope(bass.pcm),e.donorBpm,(span-r.entryFrame/44.1)/ratio);
 const sourceNotes=detectBassPitchSegments(downsampleToAnalysisPcm(bass.pcm)),nativeNotes=detectBassPitchSegments(downsampleToAnalysisPcm(nativeBass.pcm)),voiced=detectVocalPitchFrames(downsampleToAnalysisPcm(voice.pcm));
 const chords=detectHarmonyTimeline(downsampleToAnalysisPcm(other.pcm),2).flatMap(c=>{
  const pcs=harmonyPitchClasses(c);return pcs&&c.confidence>=HARMONY_TEMPLATE_MIN_MARGIN?[{startMs:c.startMs,endMs:c.endMs,pcs}]:[];
 });
 function voiceMeasure(actualNotes:typeof sourceNotes){
  return Array.from({length:4},(_,i)=>{
   const frames=voiced.filter(x=>x.timestampMs>=i*span/4&&x.timestampMs<(i+1)*span/4&&x.voiced&&x.confidence>=.75&&x.nearestMidiNote!==null);
   let actualOverlap=0,nativeOverlap=0,old=0,actual=0,unshifted=0;
   for(const f of frames){
    const t=f.timestampMs,m=nativeNotes.find(s=>s.startMs<=t&&t<s.endMs&&s.confidence>=.6),n=actualNotes.find(s=>s.startMs<=t&&t<s.endMs&&s.confidence>=.6),u=sourceNotes.find(s=>s.startMs<=(t-r.entryFrame/44.1)/ratio&&(t-r.entryFrame/44.1)/ratio<s.endMs&&s.confidence>=.6);
    if(m){nativeOverlap++;old+=dis(f.nearestMidiNote!-m.midiNote);}
    if(n&&u){actualOverlap++;actual+=dis(f.nearestMidiNote!-n.midiNote);unshifted+=dis(f.nearestMidiNote!-u.midiNote);}
   }
   return {confidentVoiceFrames:frames.length,actualOverlap,nativeOverlap,nativeDissonance:old/(nativeOverlap||1),actualDissonance:actual/(actualOverlap||1),unshiftedDissonance:unshifted/(actualOverlap||1)};
  });
 }
 function chordMeasure(notes:typeof sourceNotes){
  return o.passes.map(pass=>{
   let total=0,good=0,covered=0;
   for(const c of chords){
    const a=c.startMs+pass.timelineStartFrame/44.1,b=Math.min(c.endMs+pass.timelineStartFrame/44.1,(pass.timelineStartFrame+pass.durationFrames)/44.1);if(b<=a)continue;
    covered+=b-a;
    for(const n of notes){if(n.confidence<.6||n.endMs-n.startMs<75)continue;const w=Math.max(0,Math.min(b,n.endMs)-Math.max(a,n.startMs));total+=w;good+=w*Number(c.pcs.includes(pc(n.midiNote)));}
   }return {noteOverlapMs:total,namedChordMs:covered,member:good/(total||1)};
  });
 }
 function measure(role:NativeRolePlacement):{row:StructuredBassPreparationRow;sha:string}|null{
  const actual=renderNativeRoleTrack(role,bass!,plan.durationFrames),first=actual.subarray(role.entryFrame*2,(role.entryFrame+role.preparedOutputFrames)*2);
  const levels=measureFusedBassLevels(bass!.pcm,first,ratio);if(!levels)return null;
  const pitch=measuredFusedBassPitch(sourceNotes,detectBassPitchSegments(downsampleToAnalysisPcm(first)),r.preparedSourceFrames/44.1,ratio,r.pitchSemitones);
  const pair=pairedAttackQuarters({sourceBass:se,sourceDrums:de,preparedBass:broadBandAttackEnvelope(first),preparedDrums:dp,durationMs:r.preparedOutputFrames/44.1,ratio});if(!pair)return null;
  const rb=pulseQuarterRange(weightedPulseEnvelope(actual),e!.leadBpm,span);
  const phase=rb.map((x,i)=>pulseWrap((x.phaseDegrees-rd[i]!.phaseDegrees)-(sb[i]!.phaseDegrees-sd[i]!.phaseDegrees))/360*(60000/e!.leadBpm));
  const notes=detectBassPitchSegments(downsampleToAnalysisPcm(actual));
  const intro=measureNativeRhythmIntroLane({role:"bass",native:nativeBass,donor:role,preparedTimeline:actual,plan})??null;
  let peak=0;for(const x of actual)peak=Math.max(peak,Math.abs(x));
  return {row:{levels,pitch,pair,phase,phaseStrength:rb.map(x=>x.strength),sourcePhaseStrength:sb.map(x=>x.strength),voiceQuarters:voiceMeasure(notes),chord:chordMeasure(notes),truePeakDb:truePeakDb(actual,44100),peak,first:first[0]!,last:first.at(-1)!,intro},sha:digest(actual)};
 }
 const old=measure(r),nextRole:NativeRolePlacement={...r,renderMode:"fused-bass-v1"},next=measure(nextRole);
 if(!old||!next||!next.row.intro)return null;
 const proof:NativeStructuredBassPreparation={version:"structured-fused-bass-v1",sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,bassChecksumSha256:r.stemChecksumSha256,drumChecksumSha256:d.stemChecksumSha256,nativeBassChecksumSha256:e.nativeBassChecksum,sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineFrames:plan.durationFrames,entryFrame:r.entryFrame,ratio,pitch:r.pitchSemitones,baseline:old.row,final:next.row,intro:{version:"native-rhythm-intro-v1",lanes:e.intro.lanes.map(l=>l.role==="bass"?next.row.intro!:l)},preparedPcmSha256:next.sha};
 const candidate:NativeRoleClockPlan={...plan,nativeStructuredBassPreparation:proof,roles:plan.roles.map(p=>p.role==="bass"?nextRole:p)};
 return validateNativeStructuredRhythm(candidate)?candidate:null;
}
