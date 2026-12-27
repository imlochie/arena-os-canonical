import {NATIVE_ROLES,type NativeRole,type NativeRoleClock,type NativeRoleClockPlan,type NativeRolePlacement} from "./native-lead-role-clock";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {weightedPulseEnvelope,measureCoherentPulse,pulseQuarterRange,pulseWrap} from "./native-coherent-pulse";
import {donorClipTempoMap} from "./local-tempo-map";
import {fitNativeRoleHarmony} from "./native-role-harmony";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
const ms=(n:number)=>n/44.1;
const sha=(s:string)=>/^[a-f0-9]{64}$/i.test(s);
const verified=(s:NativeRolePcm|undefined,c:NativeRoleClock,role:NativeRole)=>!!s&&s.role===role&&s.sourceId===c.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&sha(s.stemChecksumSha256)&&s.sampleRate===44100&&s.pcm.length===c.frames*2;
const phaseMean=(a:number,b:number)=>a+pulseWrap(b-a)/2;
export type NativeCoherentRhythmEvidence={leadBpm:number;donorBpm:number;originalLeadBpm:number;originalDonorBpm:number;entryFrames:number;drumErrorMs:number[];relativeGroupErrorMs:number[];pitchQuarters:Array<{coverage:number;exact:number;expectedMs:number}>};
/** Narrow alternative when native melody has little percussive evidence.
 * This never accepts a tempo on metadata alone: exact native original/drum
 * and donor drum clocks corroborate one another, the unchanged singer and
 * original bass independently confirm harmony, and the ACTUAL complete
 * paired role renders must preserve shared groove and measured pitch.
 * No claim about human listening quality. */
export function fitNativeCoherentRhythmGroup(input:{
 clocks:readonly NativeRoleClock[];roleSourceIds:Record<NativeRole,string>;leadSourceId:string;
 verifiedLeadOriginal:Float32Array;originalLeadDrums:NativeRolePcm;originalLeadBass:NativeRolePcm;selected:NativeRolePcm[];
},onRefusal?:(reason:string)=>void){
 const refuse=(reason:string)=>{onRefusal?.(reason);return null;};
 const {clocks,roleSourceIds:roles,leadSourceId,selected}=input;
 const lead=clocks.find(c=>c.sourceId===leadSourceId),donor=clocks.find(c=>c.sourceId!==leadSourceId);
 if(!lead||!donor||clocks.length!==2||roles.vocals!==lead.sourceId||roles.other!==lead.sourceId||roles.bass!==donor.sourceId||roles.drums!==donor.sourceId||
  lead.confidence<.7||donor.confidence<.7||!sha(lead.sourceChecksumSha256)||!sha(donor.sourceChecksumSha256)||input.verifiedLeadOriginal.length!==lead.frames*2||
  !verified(input.originalLeadDrums,lead,"drums")||!verified(input.originalLeadBass,lead,"bass")||selected.length!==4)return refuse("The complete selected rhythm sources and their native comparison roles could not be verified.");
 for(const role of NATIVE_ROLES){const c=roles[role]===lead.sourceId?lead:donor,s=selected.find(x=>x.role===role);if(!verified(s,c,role)||s!.stemChecksumSha256!==c.stemChecksums[role])return refuse("The selected stem identity does not match the verified source bank.");}
 const leadFull=weightedPulseEnvelope(input.verifiedLeadOriginal),leadDrum=weightedPulseEnvelope(input.originalLeadDrums.pcm),donorDrum=weightedPulseEnvelope(selected.find(x=>x.role==="drums")!.pcm);
 const leadFullPulse=measureCoherentPulse({...leadFull,coarseBpm:lead.bpm}),leadPulse=measureCoherentPulse({...leadDrum,coarseBpm:lead.bpm}),donorPulse=measureCoherentPulse({...donorDrum,coarseBpm:donor.bpm});
 const donorGrid=refineVerifiedNativeClock({...donor,durationMs:ms(donor.frames)});
 if(!leadFullPulse?.stable||!leadPulse?.stable||!donorPulse?.stable||!donorGrid||Math.abs(leadFullPulse.bpm-leadPulse.bpm)>.12||Math.abs(donorGrid.bpm-donorPulse.bpm)>.12)return refuse("The original and isolated drum pulses do not independently verify a common rhythm clock.");
 const ratio=donorPulse.bpm/leadPulse.bpm,coarse=donor.bpm/lead.bpm;
 if(ratio<.75||ratio>1.33||Math.abs(ratio/coarse-1)>.02||Math.abs(ratio-coarse)*ms(donor.frames)<50)return refuse("The alternate rhythm clock is not supported within the measured rate bounds.");
 const period=60000/leadPulse.bpm,span=ms(lead.frames);const donorSpan=Math.min(ms(donor.frames),span/ratio);
 const np=pulseQuarterRange(leadDrum,leadPulse.bpm,span),dp=pulseQuarterRange(donorDrum,donorPulse.bpm,donorSpan);
 const leadPhase=phaseMean(np[0]!.phaseDegrees,np[1]!.phaseDegrees),donorPhase=phaseMean(dp[0]!.phaseDegrees,dp[1]!.phaseDegrees);
 const entryFrames=Math.round((((donorPhase-leadPhase)%360+360)%360)/360*period*44.1),prepared=Math.round(donor.frames*ratio),durationFrames=Math.max(lead.frames,entryFrames+prepared);
 if(entryFrames>=lead.frames||durationFrames>44100*900||durationFrames>lead.frames*3)return refuse("The complete rhythm arrangement would exceed its verified source extent.");
 const placements:NativeRolePlacement[]=NATIVE_ROLES.map(role=>{
  const native=roles[role]===lead.sourceId,c=native?lead:donor,s=selected.find(x=>x.role===role)!;
  const passes:NativeRolePlacement["passes"]=[];
  if(native){for(let t=0;t<durationFrames;t+=lead.frames){const n=Math.min(lead.frames,durationFrames-t);passes.push({timelineStartFrame:t,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});if(role==="vocals")break;}}
  else for(let t=entryFrames;t<durationFrames;t+=prepared){const n=Math.min(prepared,durationFrames-t),sourceDurationFrames=n===prepared?donor.frames:Math.min(donor.frames,Math.ceil(n/ratio)),tempoMap=donorClipTempoMap(ms(sourceDurationFrames),ms(n),ratio);if(!tempoMap)throw Error("Cannot build complete rhythm source tempo map.");passes.push({timelineStartFrame:t,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames,tempoMap});}
  return {role,sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256,preparedSourceFrames:c.frames,preparedOutputFrames:native?c.frames:prepared,native,durationRatio:native?1:ratio,pitchSemitones:0,entryFrame:native?0:entryFrames,passes};
 });
 const candidate:NativeRoleClockPlan={leadSourceId,durationFrames,masterBpm:leadPulse.bpm,roles:placements};
 const fit=fitNativeRoleHarmony({plan:candidate,clocks:[...clocks],roleSourceIds:roles,selected,originalNativeBass:input.originalLeadBass.pcm,fixedPlacement:true});
 // This narrow alternate gate requires the new retained-singer corroboration,
 // not merely a key estimate, including the independently held comparison.
 if(fit.harmony.status!=="measured"||!fit.harmony.pitchSemitones||!("groupVocalCorroboration" in fit.harmony)||!fit.harmony.groupVocalCorroboration?.accepted){
  const conflict="rhythmPitchConflict" in fit.harmony?fit.harmony.rhythmPitchConflict:null;
  if(conflict)return refuse("The incoming rhythm pair has conflicting harmonic evidence. Named chords suggest "+conflict.namedCandidate+" semitones, spectral pitch suggests "+conflict.spectralCandidate+"; the retained singer and original bass "+(conflict.retainedWitnessSupportsSpectral?"support":"do not independently support")+" the spectral candidate. No automatic bass transposition was authorized.");
  return refuse("The incoming rhythm pair has no independently corroborated bass pitch against the retained singer. "+fit.harmony.reason);
 }
 const drums=fit.plan.roles.find(x=>x.role==="drums")!,bass=fit.plan.roles.find(x=>x.role==="bass")!,sourceDrum=selected.find(x=>x.role==="drums")!,sourceBass=selected.find(x=>x.role==="bass")!;
 if(drums.entryFrame!==bass.entryFrame||drums.durationRatio!==bass.durationRatio||drums.passes[0]?.sourceDurationFrames!==donor.frames||bass.passes[0]?.sourceDurationFrames!==donor.frames||drums.pitchSemitones!==0)return refuse("The fitted drums and bass do not retain a complete shared placement.");
 const actualDrums=renderNativeRoleTrack(drums,sourceDrum,durationFrames),actualBass=renderNativeRoleTrack(bass,sourceBass,durationFrames);
 const rd=pulseQuarterRange(weightedPulseEnvelope(actualDrums),leadPulse.bpm,span),rb=pulseQuarterRange(weightedPulseEnvelope(actualBass),leadPulse.bpm,span);
 const sd=pulseQuarterRange(donorDrum,donorPulse.bpm,(span-ms(entryFrames))/ratio),sb=pulseQuarterRange(weightedPulseEnvelope(sourceBass.pcm),donorPulse.bpm,(span-ms(entryFrames))/ratio);
 const errorMs=rd.map((v,i)=>pulseWrap(v.phaseDegrees-np[i]!.phaseDegrees)/360*period);
 const relative=rb.map((v,i)=>pulseWrap((v.phaseDegrees-rd[i]!.phaseDegrees)-(sb[i]!.phaseDegrees-sd[i]!.phaseDegrees))/360*period);
 if(rd.some((v,i)=>v.strength<.07||v.strength<.65*sd[i]!.strength||Math.abs(errorMs[i]!)>50)||
    rb.some((v,i)=>v.strength<.03||sb[i]!.strength<.03||Math.abs(relative[i]!)>35))return refuse("The actual rendered rhythm layers do not preserve the measured native and paired groove throughout.");
 const src=detectBassPitchSegments(downsampleToAnalysisPcm(sourceBass.pcm)),dst=detectBassPitchSegments(downsampleToAnalysisPcm(actualBass));
 const pitchQuarters=Array.from({length:4},(_,i)=>{let expected=0,observed=0,correct=0;const lo=i*ms(donor.frames)/4,hi=(i+1)*ms(donor.frames)/4;
  for(const s of src){const a=Math.max(lo,s.startMs),b=Math.min(hi,s.endMs);if(b<=a)continue;expected+=(b-a)*ratio;for(const d of dst){const w=Math.max(0,Math.min(ms(entryFrames)+b*ratio,d.endMs)-Math.max(ms(entryFrames)+a*ratio,d.startMs));if(w>0){observed+=w;correct+=w*Number(d.midiNote===s.midiNote+bass.pitchSemitones);}}}
  return {expectedMs:expected,coverage:observed/(expected||1),exact:correct/(observed||1)};
 });
 if(pitchQuarters.some(q=>q.expectedMs<3000||q.coverage<.80||q.exact<.90))return refuse("The actual prepared bass does not independently verify the proposed pitch in every quarter.");
 const evidence:NativeCoherentRhythmEvidence={leadBpm:leadPulse.bpm,donorBpm:donorPulse.bpm,originalLeadBpm:lead.bpm,originalDonorBpm:donor.bpm,entryFrames,drumErrorMs:errorMs,relativeGroupErrorMs:relative,pitchQuarters};
 return {plan:{...fit.plan,nativeCoherentRhythm:evidence},harmony:fit.harmony,evidence};
}
