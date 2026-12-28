import type {NativeRoleClockPlan} from "./native-lead-role-clock";
/** Pure binding check shared by backend rendering and frontend audition. */
export const normalizedDeepPhysicalRatio=(donor:number,lead:number)=>{const r=donor/lead;return r*2**Math.round(-Math.log2(r));};
export function verifyNativeDeepPhysicalRatePlan(plan:NativeRoleClockPlan){
 const e=plan.nativeDeepPhysicalRate;if(!e)return true;
 if(!e.lead||!e.donor||!Number.isFinite(e.durationRatio)||!Number.isFinite(e.previousRatio)||e.previousRatio<=0)return false;
 const validPhysical=(w:typeof e.lead)=>Number.isFinite(w.originalBpm)&&w.originalBpm>=40&&w.originalBpm<=240&&
  Number.isFinite(w.physicalBpm)&&w.physicalBpm>=40&&w.physicalBpm<=480&&Number.isFinite(w.seedBpm)&&w.seedBpm>=40&&w.seedBpm<=480&&
  [.25,.5,1,2,4].some(f=>Math.abs(w.seedBpm/w.originalBpm/f-1)<=.025)&&Math.abs(w.physicalBpm/w.seedBpm-1)<=.0201;
 if(!validPhysical(e.lead)||!validPhysical(e.donor))return false;
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums");
 return !!v&&!!d&&plan.nativeDeepBacking===true&&e.version==="deep-physical-rate-v1"&&e.phase==="unverified"&&!v.native&&d.native&&
  e.lead.sourceId===plan.leadSourceId&&d.sourceId===e.lead.sourceId&&d.sourceChecksumSha256===e.lead.sourceChecksumSha256&&d.stemChecksumSha256===e.lead.drumChecksumSha256&&d.preparedSourceFrames===e.lead.sourceFrames&&
  v.sourceId===e.donor.sourceId&&v.sourceChecksumSha256===e.donor.sourceChecksumSha256&&v.preparedSourceFrames===e.donor.sourceFrames&&
  e.durationRatio>=.75&&e.durationRatio<=1.33&&Math.abs(e.durationRatio-normalizedDeepPhysicalRatio(e.donor.physicalBpm,e.lead.physicalBpm))<1e-9&&
  v.durationRatio===e.durationRatio&&v.entryFrame===0&&v.preparedOutputFrames===Math.round(v.preparedSourceFrames*e.durationRatio);
}
