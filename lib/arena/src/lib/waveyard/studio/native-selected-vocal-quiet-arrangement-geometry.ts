import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
import {validateSelectedVocalFrequencyPlan} from "./native-selected-vocal-rate-geometry";
/** Browser-safe validation for the separate preview witness. The backend
 * additionally recomputes the exact wave-bound measurement and receipt. */
export function validateSelectedVocalQuietArrangement(plan:NativeRoleClockPlan,w:QuietArrangementWitness):boolean{
 if(!w||!validateSelectedVocalFrequencyPlan(plan)||w.phase!=="drum-anchor-hypothesis-not-musical-verification"||
 !Number.isSafeInteger(w.trimFrames)||w.trimFrames<441||w.durationFrames!==plan.durationFrames||
 !Number.isSafeInteger(w.cycleFrames)||w.cycleFrames<=w.trimFrames||w.cycleFrames>plan.durationFrames||
 !Array.isArray(w.compactSpans)||!w.compactSpans.length||w.compactSpans.length>9000||
 !Array.isArray(w.drumTrainingMs)||w.drumTrainingMs.length!==6||!Array.isArray(w.heldout)||w.heldout.length<3||w.heldout.length>6)return false;
 const e=plan.nativeSelectedVocalFrequency!,v=plan.roles.find(r=>r.role==="vocals")!,period=60000/e.leadBpm;
 if(w.trimFrames>Math.round(period*44.1)||w.trimFrames>e.sourceEvidence.vocalStartMs*e.durationRatio*44.1||w.cycleFrames>=v.preparedOutputFrames||
 !w.drumTrainingMs.every(x=>Number.isFinite(x)&&Math.abs(x)<=period/2+1e-5)||new Set(w.heldout.map(h=>h.band)).size!==3||
 w.heldout.some(h=>![3,4].includes(h.quarter)||!["all","middle","upper"].includes(h.band)||![h.beforeMs,h.afterMs,h.bassAfterMs].every(x=>Number.isFinite(x)&&x>=0&&x<=period/2+1e-5)||h.afterMs>60||h.afterMs>=h.beforeMs))return false;
 const minimum=Math.ceil(e.sourceEvidence.vocalEndMs*e.durationRatio*44.1);
 let previous=minimum,total=0,removed=0;
 for(const s of w.compactSpans){
  if(!Number.isSafeInteger(s.from)||!Number.isSafeInteger(s.to)||!Number.isSafeInteger(s.outputFrames)||s.from<previous||s.to>v.preparedOutputFrames||
   s.to-s.from<=0||s.outputFrames<=0||s.outputFrames>s.to-s.from)return false;
  previous=s.to;total+=s.to-s.from;removed+=s.to-s.from-s.outputFrames;
 }
 const q=w.quiet;
 return !!q&&q.inputCapacityFrames===total&&removed===v.preparedOutputFrames-w.cycleFrames&&Number.isFinite(q.ratio)&&q.ratio>=.4&&q.ratio<1&&Math.abs(q.ratio-(total-removed)/total)<1e-9&&Number.isFinite(q.leadingEnergyShare)&&q.leadingEnergyShare>=0&&q.leadingEnergyShare<1e-5;
}
