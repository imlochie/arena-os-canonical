import {prepareWholeRoleSource} from "./local-tempo-map";
import {measurePreparedVocalTiming} from "./native-vocal-source-timing";
import {measureVocalQuietGaps,comparePreparedVocalGaps} from "./native-vocal-pause-proof";
import {measureDeliveryPauseTone} from "./delivery-pause-tone";
import {measureNativeMappedVocalPitch} from "./native-vocal-mapped-pitch";
import {VOCAL_INTENSITY_CLOCK_MODE,vocalIntensityPlacement,vocalIntensityProofAccepted,validateNativeVocalIntensityPlan,type NativeVocalIntensityProof} from "./native-vocal-intensity-geometry";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
/** Only the exact selected untransposed vocalist can authorize a different
 * whole-source preparation. The existing arrangement clock/entry stays fixed. */
export function fitNativeVocalIntensity(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 const v=vocalIntensityPlacement(plan);if(!v||v.renderMode||plan.nativeVocalIntensity)return plan;
 const s=selected.find(r=>r.role==="vocals"&&r.sourceId===v.sourceId&&r.sourceChecksumSha256===v.sourceChecksumSha256&&r.stemChecksumSha256===v.stemChecksumSha256);
 if(!s||s.sampleRate!==44100||s.pcm.length!==v.preparedSourceFrames*2||v.preparedSourceFrames<44100*45||v.preparedSourceFrames>44100*300)return plan;
 const S=v.preparedSourceFrames,F=v.preparedOutputFrames,r=v.durationRatio,k=[{sourceFrame:0,outputFrame:0},{sourceFrame:S,outputFrame:F}];
 const base=prepareWholeRoleSource(s.pcm,r,0),before=measurePreparedVocalTiming(s.pcm,base,44100,k);
 if(!before||before.quarters.filter(q=>(q.absoluteLagP90Ms??0)>=15).length<2)return plan;
 const prepared=prepareWholeRoleSource(s.pcm,r,0,VOCAL_INTENSITY_CLOCK_MODE),after=measurePreparedVocalTiming(s.pcm,prepared,44100,k);
 if(!after||after.quarters.filter((q,i)=>(before.quarters[i]!.absoluteLagP90Ms??0)-(q.absoluteLagP90Ms??0)>=10).length<2)return plan;
 const src=measureVocalQuietGaps(s.pcm,44100);if(!src)return plan;
 const gaps=(pcm:Float32Array)=>{const t=measureVocalQuietGaps(pcm,44100,src.thresholdDb);return t&&comparePreparedVocalGaps(src,t,k.map(p=>({sourceMs:p.sourceFrame/44.1,outputMs:p.outputFrame/44.1})));};
 const a=gaps(base),b=gaps(prepared);if(!a||!b||a.measured!==b.measured)return plan;
 const lost=a.rows.filter(x=>x.status==="preserved"&&!b.rows.some(y=>y.sourceStartMs===x.sourceStartMs&&y.sourceEndMs===x.sourceEndMs&&y.status==="preserved")).length;
 if(lost)return plan;
 const rowMap=new Map(after.rows.map(r=>[r.sourceFrame,r]));
 if(before.rows.some(x=>x.status==="matched"&&(!rowMap.get(x.sourceFrame)||rowMap.get(x.sourceFrame)!.status!=="matched"||Math.abs(rowMap.get(x.sourceFrame)!.lagMs!)>Math.max(25,Math.abs(x.lagMs!)+5))))return plan;
 const tone=measureDeliveryPauseTone(s.pcm,base,prepared,k,k,Math.round(44100*.095));if(!tone)return plan;
 const pitch=measureNativeMappedVocalPitch(s.pcm,base,prepared,r);if(!pitch)return plan;
 const proof:NativeVocalIntensityProof={version:VOCAL_INTENSITY_CLOCK_MODE,sourceId:v.sourceId,sourceChecksumSha256:v.sourceChecksumSha256,stemChecksumSha256:v.stemChecksumSha256,sourceFrames:S,preparedFrames:F,ratio:r,baselineTiming:before.quarters,candidateTiming:after.quarters,sourceGaps:a.measured,beforePreservedGaps:a.preserved,afterPreservedGaps:b.preserved,lostPreviouslyPreservedGaps:lost,tone,pitch};
 if(!vocalIntensityProofAccepted(proof))return plan;
 const next={...plan,nativeVocalIntensity:proof,roles:plan.roles.map(x=>x===v?{...x,renderMode:VOCAL_INTENSITY_CLOCK_MODE}:x)};
 return validateNativeVocalIntensityPlan(next)?next:plan;
}
