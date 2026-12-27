import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {verifyPreparedVocalPitch} from "./native-deep-vocal-harmony";
import type {VocalPitchFrame} from "../types/vocal-analysis";

export type NativeVocalPitchProof={
 sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;
 sourceFrames:number;preparedFrames:number;durationRatio:number;pitchSemitones:number;
 quarters:{n:number;stable:number;median:number;exact:number}[];
};
export function stableVocalPitchFrames(frames:readonly VocalPitchFrame[]){
 const voiced=frames.filter(x=>x.voiced&&x.confidence>=.75&&x.confidence<=1&&x.nearestMidiNote!==null&&Number.isInteger(x.nearestMidiNote)&&Number.isFinite(x.timestampMs));
 return voiced.filter((x,i)=>i>=2&&i+2<voiced.length&&voiced[i-2]!.nearestMidiNote===x.nearestMidiNote&&voiced[i+2]!.nearestMidiNote===x.nearestMidiNote&&voiced[i+2]!.timestampMs-voiced[i-2]!.timestampMs<=160);
}
/** A successful harmonic score does not prove that time-stretch and pitch
 * processing reproduced the chosen pitch. Only the exact selected source
 * and actual complete prepared vocal may authorize a nonzero auto move. */
export function prepareNativeVocalPitchProof(voice:NativeRolePlacement,source:NativeRolePcm,frames:readonly VocalPitchFrame[],shift:number):NativeVocalPitchProof|null{
 if(voice.native||voice.role!=="vocals"||source.role!=="vocals"||source.sourceId!==voice.sourceId||source.sourceChecksumSha256!==voice.sourceChecksumSha256||
  source.stemChecksumSha256!==voice.stemChecksumSha256||source.sampleRate!==44100||source.pcm.length!==voice.preparedSourceFrames*2||
  !Number.isInteger(shift)||shift===0||Math.abs(shift)>4||!Number.isFinite(voice.durationRatio)||voice.durationRatio<.75||voice.durationRatio>1.33||
  voice.preparedOutputFrames!==Math.round(voice.preparedSourceFrames*voice.durationRatio))return null;
 const stable=stableVocalPitchFrames(frames);
 if(stable.length<120)return null;
 try{
  const prepared=prepareWholeRoleSource(source.pcm,voice.durationRatio,shift);
  if(prepared.length!==voice.preparedOutputFrames*2)return null;
  const observed=detectVocalPitchFrames(downsampleToAnalysisPcm(prepared)).filter(f=>f.voiced&&f.confidence>=.75&&f.confidence<=1&&f.nearestMidiNote!==null&&Number.isInteger(f.nearestMidiNote));
  const check=verifyPreparedVocalPitch(stable,observed,voice.preparedSourceFrames/44.1,voice.durationRatio,shift);
  return check.verified?{sourceId:source.sourceId,sourceChecksumSha256:source.sourceChecksumSha256,stemChecksumSha256:source.stemChecksumSha256,
   sourceFrames:voice.preparedSourceFrames,preparedFrames:voice.preparedOutputFrames,durationRatio:voice.durationRatio,pitchSemitones:shift,quarters:check.quarters}:null;
 }catch{return null;}
}
export function validateNativeVocalPitchProof(plan:NativeRoleClockPlan):boolean{
 const e=plan.nativeVocalPitchProof,v=plan.roles.find(r=>r.role==="vocals");
 if(!e||!v||plan.nativeDeepBacking||v.native||v.sourceId===plan.leadSourceId||
  v.sourceId!==e.sourceId||v.sourceChecksumSha256!==e.sourceChecksumSha256||v.stemChecksumSha256!==e.stemChecksumSha256||
  !/^[a-f0-9]{64}$/i.test(e.sourceChecksumSha256)||!/^[a-f0-9]{64}$/i.test(e.stemChecksumSha256)||
  !Number.isInteger(e.pitchSemitones)||e.pitchSemitones===0||Math.abs(e.pitchSemitones)>4||v.pitchSemitones!==e.pitchSemitones||
  !Number.isFinite(e.durationRatio)||e.durationRatio<.75||e.durationRatio>1.33||v.durationRatio!==e.durationRatio||
  !Number.isSafeInteger(e.sourceFrames)||e.sourceFrames<=0||e.sourceFrames!==v.preparedSourceFrames||
  e.preparedFrames!==Math.round(e.sourceFrames*e.durationRatio)||v.preparedOutputFrames!==e.preparedFrames)return false;
 return Array.isArray(e.quarters)&&e.quarters.length===4&&e.quarters.every(q=>q&&Number.isSafeInteger(q.n)&&Number.isSafeInteger(q.stable)&&
  q.stable>=30&&q.n>=30&&q.n<=q.stable&&q.n>=.7*q.stable&&q.median===e.pitchSemitones&&Number.isFinite(q.exact)&&q.exact>=.8&&q.exact<=1);
}
