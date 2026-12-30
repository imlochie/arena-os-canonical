import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {measureNativeRhythmIntroLane} from "./native-rhythm-intro-support";
import {nativeDrumLeadInEligible,validNativeDrumLeadIn,type NativeRhythmIntroSupport} from "./native-rhythm-intro-geometry";
/** Proposal only. The renderer re-measures the exact selected donor's
 * actual prepared silence before a separate native support clip can play. */
export function proposeNativeDrumLeadIn(plan:NativeRoleClockPlan,native:NativeRolePcm,donor:NativeRolePcm):NativeRhythmIntroSupport|null{
 if(plan.nativeDrumLeadIn||!nativeDrumLeadInEligible(plan))return null;
 const r=plan.roles.find(x=>x.role==="drums")!,v=plan.roles.find(x=>x.role==="vocals")!;
 if(donor.role!=="drums"||donor.sourceId!==r.sourceId||donor.sourceChecksumSha256!==r.sourceChecksumSha256||donor.stemChecksumSha256!==r.stemChecksumSha256||
  native.role!=="drums"||native.sourceId!==v.sourceId||native.sourceChecksumSha256!==v.sourceChecksumSha256||native.pcm.length!==2*v.preparedSourceFrames||native.sampleRate!==44100||
  donor.pcm.length!==2*r.preparedSourceFrames||donor.sampleRate!==44100)return null;
 // Fast reject obvious active donor openings before materializing its
 // full fitted audio. Only a conservative no-op shortcut: a delayed
 // entry is independently checked in the actual timeline below.
 if(r.entryFrame<44100*5&&r.durationRatio>=.75&&r.durationRatio<=1.33){
  const n=Math.min(donor.pcm.length,44100*2*4);let loud=0;
  for(let i=0;i<n;i+=8820){let power=0;for(let j=i;j<Math.min(n,i+8820);j++)power+=donor.pcm[j]!**2;
   if(power/8820>10**(-35/10))loud++;}
  if(loud>=10)return null;
 }
 const prepared=renderNativeRoleTrack(r,donor,plan.durationFrames);
 const lane=measureNativeRhythmIntroLane({role:"drums",native,donor:r,preparedTimeline:prepared,plan});
 const proof:NativeRhythmIntroSupport|null=lane?{version:"native-rhythm-intro-v1",lanes:[lane]}:null;
 return proof&&validNativeDrumLeadIn(plan,proof)?proof:null;
}
