import {resampleBuffer} from "../elastic";
import {measureStableSpectralQuarters} from "./protected-spectral-clock-evidence";
import {measureInstrumentTransfer} from "./native-instrument-rate";
import {measureFusedBassLevels} from "./native-fused-bass-evidence";
import {verifyPreparedMelodicGroupPitch} from "./native-melodic-group-harmony";
import {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";
import {prepareWholeRoleSource,cropPreparedRole} from "./local-tempo-map";
import {measureVocalBackingPitchBank,downsampleToAnalysisPcm} from "./mashup";
import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {instrumentPocketQuietEdges,validateNativeInstrumentPocketPlan} from "./native-instrument-pocket";
import {FUSED_INSTRUMENT_SPECTRAL_MODE,fusedInstrumentSpectralEligible,validateNativeInstrumentSpectralPlan,type NativeInstrumentSpectralProof} from "./native-instrument-spectral-geometry";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const sal=(pcm:Float32Array)=>{const bank=measureVocalBackingPitchBank(pcm,44100,"melody");return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:Math.min(bank.durationMs,w.atMs+bank.hopMs/2),relativeChroma:w.chroma.map(x=>x/Math.max(...w.chroma,1e-9))}));};
/** Only substitute preparation, never rate, pitch, entry/restart, source
 * bank, other lanes or a source's complete first pass. The ideal pitch-only
 * sinc-resampled source supplies spectral evidence, not audio for the mix. */
export function fitNativeInstrumentSpectral(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 const r=plan.roles.find(x=>x.role==="other"),pocket=plan.nativeInstrumentPocket;if(!r||!pocket||r.native||r.renderMode||plan.nativeInstrumentSpectral||!validateNativeInstrumentPocketPlan(plan)||!fusedInstrumentSpectralEligible(r.durationRatio,r.pitchSemitones)||r.preparedSourceFrames<44100*45||r.preparedSourceFrames>44100*300)return plan;
 const get=(role:string)=>{const a=plan.roles.find(x=>x.role===role),s=selected.find(x=>x.role===role);return a&&s&&s.sourceId===a.sourceId&&s.sourceChecksumSha256===a.sourceChecksumSha256&&s.stemChecksumSha256===a.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===a.preparedSourceFrames*2?s.pcm:null;};
 const source=get("other"),bass=get("bass"),vocal=get("vocals");if(!source||!bass||!vocal)return plan;
 const legacy=prepareWholeRoleSource(source,r.durationRatio,r.pitchSemitones),candidate=prepareWholeRoleSource(source,r.durationRatio,r.pitchSemitones,FUSED_INSTRUMENT_SPECTRAL_MODE);
 if(candidate.length!==legacy.length||candidate.length!==r.preparedOutputFrames*2||!instrumentPocketQuietEdges(candidate))return plan;
 const pitchOnly=resampleBuffer(source,r.preparedSourceFrames,Math.round(r.preparedSourceFrames/2**(r.pitchSemitones/12)));
 const spectra=measureStableSpectralQuarters(pitchOnly,legacy,candidate,candidate.length/pitchOnly.length),transfer=measureInstrumentTransfer(source,legacy,candidate,r.durationRatio),levels=measureFusedBassLevels(source,candidate,r.durationRatio),pitch=verifyPreparedMelodicGroupPitch(measureVocalBackingPitchBank(source,44100,"melody"),measureVocalBackingPitchBank(candidate,44100,"melody"),r.durationRatio,r.pitchSemitones);
 if(!spectra||!transfer||!levels)return plan;
 const track=new Float32Array(plan.durationFrames*2);
 for(const ps of r.passes){const part=cropPreparedRole(candidate,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:ps.timelineStartFrame,clipFrames:ps.durationFrames,pitchSemitones:r.pitchSemitones,taper:true,renderMode:FUSED_INSTRUMENT_SPECTRAL_MODE},0,ps.durationFrames);if(!part)return plan;track.set(part,ps.timelineStartFrame*2);}
 const after=measureRenderedInstrumentSupport({source:sal(track),retainedBass:detectBassPitchSegments(downsampleToAnalysisPcm(bass)),vocal:sal(vocal),durationMs:plan.durationFrames/44.1});if(!after)return plan;
 const proof:NativeInstrumentSpectralProof={version:FUSED_INSTRUMENT_SPECTRAL_MODE,sourceChecksum:r.sourceChecksumSha256,stemChecksum:r.stemChecksumSha256,sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,ratio:r.durationRatio,pitchSemitones:r.pitchSemitones,entryFrame:r.entryFrame,gapFrames:r.restartGapFrames??0,spectra,levels,pitch,transfer,before:pocket.after,after};
 const next={...plan,roles:plan.roles.map(x=>x===r?{...r,renderMode:FUSED_INSTRUMENT_SPECTRAL_MODE}:x),nativeInstrumentSpectral:proof};
 return validateNativeInstrumentSpectralPlan(next)?next:plan;
}
