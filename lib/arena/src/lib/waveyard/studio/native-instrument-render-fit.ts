import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
// measureRenderedInstrumentSupport is defined alongside the instrument scorer.
import {measureRenderedInstrumentSupport as scoreRendered} from "./full-length-instrument-fit";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
type Support=NonNullable<ReturnType<typeof scoreRendered>>;
export type NativeInstrumentRenderReview={status:"accepted"|"rejected"|"unavailable";candidatePitch:number;baseline:Support|null;candidate:Support|null;reason:string};
const salience=(pcm:Float32Array)=>{
 const bank=measureVocalBackingPitchBank(pcm,44100,"melody");
 return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:Math.min(bank.durationMs,w.atMs+bank.hopMs/2),relativeChroma:w.chroma.map(x=>x/Math.max(...w.chroma,1e-9))}));
};
/** Preserve the same thresholds already used by the source-space chooser.
 * A candidate must also retain overlap coverage on BOTH actually rendered halves. */
export function renderedInstrumentSupportAccepted(a:Support,b:Support){
 const good=(s:Support)=>Number.isFinite(s.activeMs)&&s.activeMs>0&&[s.bass,s.vocal].every(x=>
 [x.first,x.second,x.mean].every(v=>Number.isFinite(v)&&v>=0&&v<=1+1e-8)&&[x.firstMs,x.secondMs].every(v=>Number.isFinite(v)&&v>=0))&&
  s.bass.firstMs>=8000&&s.bass.secondMs>=8000&&s.bass.firstMs+s.bass.secondMs>=.4*s.activeMs&&s.vocal.firstMs>=4000&&s.vocal.secondMs>=4000;
 return good(a)&&good(b)&&b.activeMs>=a.activeMs*.95&&
  b.bass.firstMs>=a.bass.firstMs*.95&&b.bass.secondMs>=a.bass.secondMs*.95&&
  b.vocal.firstMs>=a.vocal.firstMs*.95&&b.vocal.secondMs>=a.vocal.secondMs*.95&&
  b.bass.first-a.bass.first>=.12&&b.bass.second-a.bass.second>=.12&&
  b.vocal.first>=a.vocal.first-.03&&b.vocal.second>=a.vocal.second-.03;
}
export function reviewNativeInstrumentPitch(base:NativeRoleClockPlan,candidate:NativeRoleClockPlan,selected:readonly NativeRolePcm[],pitch:number):NativeInstrumentRenderReview{
 const unverified=(reason:string):NativeInstrumentRenderReview=>({status:"unavailable",candidatePitch:pitch,baseline:null,candidate:null,reason});
 if(!Number.isInteger(pitch)||pitch===0||Math.abs(pitch)>4||base.durationFrames!==candidate.durationFrames||base.durationFrames<20*44100||base.durationFrames>300*44100||
  base.nativeDeepBacking||candidate.nativeDeepBacking||base.roles.length!==4||candidate.roles.length!==4)return unverified("Complete bounded Standard arrangement is required for rendered pitch verification.");
 const r=base.roles.find(x=>x.role==="other"),c=candidate.roles.find(x=>x.role==="other"),bass=base.roles.find(x=>x.role==="bass"),vocal=base.roles.find(x=>x.role==="vocals");
 if(!r||!c||!bass||!vocal||r.native||c.native||r.sourceId!==c.sourceId||r.stemChecksumSha256!==c.stemChecksumSha256||r.pitchSemitones!==0||c.pitchSemitones!==0||
  !bass.native||!vocal.native||base.roles.some(x=>x!==r&&JSON.stringify(x)!==JSON.stringify(candidate.roles.find(y=>y.role===x.role))))return unverified("The proposed fit does not retain the exact original rhythm and singer geometry.");
 const durationMs=base.durationFrames/44.1;
 const render=(p:NativeRolePlacement,shift=p.pitchSemitones)=>{
  const s=selected.filter(x=>x.role===p.role&&x.sourceId===p.sourceId&&x.sourceChecksumSha256===p.sourceChecksumSha256&&x.stemChecksumSha256===p.stemChecksumSha256);
  if(s.length!==1)throw Error("Selected role changed.");
  return renderNativeRoleTrack({...p,pitchSemitones:shift},s[0]!,base.durationFrames);
 };
 try{
  const retainedBass=detectBassPitchSegments(downsampleToAnalysisPcm(render(bass))),singer=salience(render(vocal));
  const baseline=scoreRendered({source:salience(render(r,0)),retainedBass,vocal:singer,durationMs});
  const actual=scoreRendered({source:salience(render(c,pitch)),retainedBass,vocal:singer,durationMs});
  if(!baseline||!actual)return unverified("The actual prepared Instruments or retained witnesses have insufficient audible evidence.");
  const accepted=renderedInstrumentSupportAccepted(baseline,actual);
  // A phase change must not make an otherwise bad pitch appear acceptable.
  if(accepted&&JSON.stringify(r.passes)!==JSON.stringify(c.passes)){
   const samePlacement=scoreRendered({source:salience(render(c,0)),retainedBass,vocal:singer,durationMs});
   if(!samePlacement||!renderedInstrumentSupportAccepted(samePlacement,actual))return {status:"rejected",candidatePitch:pitch,baseline,candidate:actual,reason:"The pitch move did not independently improve the same actual placement."};
  }
  return {status:accepted?"accepted":"rejected",candidatePitch:pitch,baseline,candidate:actual,reason:accepted?
   "The rendered Instruments improved bass fit in both halves without losing retained singer support.":
   "The actual rendered Instruments did not retain the required bass improvement and vocal compatibility in both halves."};
 }catch{return unverified("The proposed Instruments preparation could not be verified on the actual arrangement clock.");}
}
