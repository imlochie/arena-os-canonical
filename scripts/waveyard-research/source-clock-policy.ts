/** Candidate planner boundary: native playback, physical tempo and phrase
 * placement are independent. Section evidence cannot invent beat ordinals.
 * Caller verifies provenance and hashes before constructing these inputs.
 * No renderer, waveform, source-clock or user-choice mutation occurs here. */
import {auditBeatClockContinuity,type ObservedClock,type ProposedClock} from "./beat-clock-continuity";
export type NativeTempoProof = {
  sourceSha256:string; durationMs:number; bpm:number; evidenceId:string;
  verifiedBySourceMeasurement:true;
};
export type SectionEvidence = {
  sourceSha256:string; durationMs:number; bpm:number; metricalLevel:1|2;
  evidenceId:string; sections:readonly {
    startMs:number;endMs:number;
    state:"stable"|"joint-shift"|"disagreement"|"insufficient";
  }[];
};
export type PlannerClockInput = {
  sourceSha256:string;durationMs:number;
  nativeTempo?:NativeTempoProof;
  sectionEvidence?:SectionEvidence;
  grid?:{beatTimesMs:readonly number[];confidence:number;beatPeriodMs:number};
  phrase:{startMs:number;endMs:number};
  ordinalProof?:{primary:ObservedClock;corroborating:ObservedClock;candidate:ProposedClock};
};
export type PlannerClockPolicy = {
  nativePlayback:"preserve"; physicalBpm:number|null;
  tempoStatus:"verified"|"unverified";
  sectionStatus:"corroborated-subdivision"|"corroborated-pulse"|"not-corroborated";
  gridStatus:"unverified"|"inconsistent"|"not-refuted";
  gridIntervalCount:number; gridIntervalOutliers:number;
  placement:"native-only"|"verified-ordinal-window";
  reasons:string[];
};
const sha=/^[0-9a-f]{64}$/;
const finite=(n:number)=>Number.isFinite(n);
function sameSource(a:{sourceSha256:string;durationMs:number},b:{sourceSha256:string;durationMs:number}){
 return sha.test(a.sourceSha256)&&a.sourceSha256===b.sourceSha256&&finite(a.durationMs)&&a.durationMs>0&&finite(b.durationMs)&&Math.abs(a.durationMs-b.durationMs)<=.01;
}
export function assessPlannerClock(i:PlannerClockInput):PlannerClockPolicy {
 const result:PlannerClockPolicy={nativePlayback:"preserve",physicalBpm:null,tempoStatus:"unverified",sectionStatus:"not-corroborated",gridStatus:"unverified",gridIntervalCount:0,gridIntervalOutliers:0,placement:"native-only",reasons:[]};
 const r=result.reasons;
 const duration=i.durationMs, {startMs,endMs}=i.phrase;
 if(!sha.test(i.sourceSha256)||!finite(duration)||duration<=0||!finite(startMs)||!finite(endMs)||startMs<0||endMs>duration||endMs<=startMs){
   r.push("invalid source or phrase bounds");return result;
 }
 const tempo=i.nativeTempo;
 if(tempo&&sameSource(i,tempo)&&tempo.verifiedBySourceMeasurement===true&&!!tempo.evidenceId&&finite(tempo.bpm)&&tempo.bpm>=30&&tempo.bpm<=300){
   result.physicalBpm=tempo.bpm;result.tempoStatus="verified";
 }else r.push("no source-bound physical tempo proof");
 const section=i.sectionEvidence;
 if(section&&tempo&&result.physicalBpm!==null&&sameSource(i,section)&&section.evidenceId&&section.evidenceId!==tempo.evidenceId&&
    (section.metricalLevel===1||section.metricalLevel===2)&&finite(section.bpm)&&Math.abs(section.bpm-result.physicalBpm)<=.001&&
    section.sections.every((s,j)=>finite(s.startMs)&&finite(s.endMs)&&s.startMs>=0&&s.endMs<=duration&&s.endMs>s.startMs&&(!j||s.startMs>=section.sections[j-1]!.endMs)&&["stable","joint-shift","disagreement","insufficient"].includes(s.state))){
   let cursor=startMs;
   for(const s of section.sections){
      if(s.endMs<=cursor)continue;
      if(s.startMs>cursor+.001||s.state!=="stable")break;
      cursor=Math.min(endMs,s.endMs);
      if(cursor>=endMs){result.sectionStatus=section.metricalLevel===2?"corroborated-subdivision":"corroborated-pulse";break;}
   }
 }
 if(result.sectionStatus==="not-corroborated")r.push("section lacks continuous corroborated native phase");
 const g=i.grid;
 if(g&&result.physicalBpm!==null&&finite(g.beatPeriodMs)&&g.beatPeriodMs>0&&g.beatTimesMs.length>=2&&
    g.beatTimesMs.every((t,j)=>finite(t)&&t>=0&&t<=duration&&(!j||t>g.beatTimesMs[j-1]!))){
    const period=60000/result.physicalBpm;
    for(let j=1;j<g.beatTimesMs.length;j++){
       const a=g.beatTimesMs[j-1]!,b=g.beatTimesMs[j]!;
       if(b<=startMs||a>=endMs)continue;
       result.gridIntervalCount++;
       if(b-a<.75*period||b-a>1.25*period)result.gridIntervalOutliers++;
    }
    // A competing detected meter is not proof of tempo change. No support
    // for a fixed physical beat period from missing/short coverage.
    const periodConflict=Math.abs(g.beatPeriodMs/period-1)>.03;
    if(periodConflict||result.gridIntervalOutliers){result.gridStatus="inconsistent";r.push("candidate grid conflicts with verified physical period");}
    else if(result.gridIntervalCount>=3&&g.beatTimesMs[0]!<=startMs&&g.beatTimesMs.at(-1)!>=endMs)
      result.gridStatus="not-refuted";
 }
 // Even a stable subdivision or not-refuted grid cannot supply bar identity.
 // Only exact same-source, independently observed ordinal clocks can admit
 // a phrase window; this never authorizes a correction outside the window.
 const proof=i.ordinalProof;
 if(proof && result.physicalBpm!==null&&result.gridStatus==="not-refuted"&&result.sectionStatus!=="not-corroborated"&&
    g&&[proof.primary,proof.corroborating,proof.candidate].every(x=>x.sourceId===i.sourceSha256)&&
    proof.candidate.beatTimesMs.length===g.beatTimesMs.length&&proof.candidate.beatTimesMs.every((v,j)=>v===g.beatTimesMs[j])){
    const audit=auditBeatClockContinuity(proof.primary,proof.corroborating,proof.candidate);
    if((audit.status==="consistent"||audit.status==="partial")&&audit.runs.some(run=>run.startMs<=startMs&&run.endMs>=endMs)){
       result.placement="verified-ordinal-window";
    }else r.push("ordinal proof does not cover the complete phrase");
 }
 if(result.placement==="native-only")r.push("retain native timing; no grid-driven phrase move");
 return result;
}
