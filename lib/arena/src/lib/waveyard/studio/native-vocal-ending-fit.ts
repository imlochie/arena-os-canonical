import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {donorClipTempoMap,prepareWholeRoleSource} from "./local-tempo-map";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectSpectralAttacks,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {measureNativeVocalEndingRisk} from "./native-vocal-ending-risk";
import {validVocalEndingPlacement,validateNativeVocalEndingGeometry,compatibleVocalEndingBalance,SHORT_VOCAL_ENDING_MAX_FRAMES,PHRASE_VOCAL_ENDING_MAX_FRAMES} from "./native-vocal-ending-geometry";
const rmsPeak=(x:Float32Array,center:number,half:number)=>{
 if(!Number.isSafeInteger(center)||center<half||center+half>x.length/2)return null;
 let sum=0,peak=0;for(let i=(center-half)*2;i<(center+half)*2;i++){const s=x[i]!;if(!Number.isFinite(s))return null;sum+=s*s;peak=Math.max(peak,Math.abs(s));}
 return {rms:20*Math.log10(Math.max(1e-10,Math.sqrt(sum/(half*4)))),peak:20*Math.log10(Math.max(1e-10,peak))};
};
function safeBoundary(pcm:Float32Array,center:number,phraseRest=false){
 const l=rmsPeak(pcm,center,phraseRest?4410:1764);if(!l||l.rms>-38||l.peak>-25||center<22050||center+22050>pcm.length/2)return null;
 const mono=downsampleToAnalysisPcm(pcm.slice((center-22050)*2,(center+22050)*2));
 if(detectVocalPitchFrames(mono).some(f=>f.voiced&&f.confidence>=.75&&Math.abs(f.timestampMs-500)<=(phraseRest?120:80))||
  detectSpectralAttacks(mono).some(f=>f.confidence>=.5&&f.strength>=.15&&Math.abs(f.timestampMs-500)<=(phraseRest?120:60)))return null;
 return l;
}
const activeBoundary=(pcm:Float32Array,cut:number)=>{
 const before=rmsPeak(pcm,cut-2205,2205),after=rmsPeak(pcm,cut+2205,2205);
 return !!before&&!!after&&[before,after].every(x=>x.rms>=-28&&x.peak>=-18);
};
export function verifyVocalEndingAudio(placement:NativeRolePlacement,frames:number,source:Float32Array,prepared:Float32Array){
 if(!validVocalEndingPlacement(placement,frames))return false;
 const last=placement.passes.at(-1)!,oldSource=Math.ceil((last.durationFrames+placement.vocalEndingGapFrames!)/placement.durationRatio);
 const phraseRest=placement.vocalEndingGapFrames!>SHORT_VOCAL_ENDING_MAX_FRAMES;
 return activeBoundary(source,oldSource)&&!!safeBoundary(source,last.sourceDurationFrames,phraseRest)&&!!safeBoundary(prepared,last.durationFrames,phraseRest);
}
/** End a final partial repeat before a measured quiet boundary, only when
 * both exact source and actual prepared vocal independently verify that
 * cut (longer gaps require a sustained phrase rest). The complete first performance, backing and timeline stay put. */
export function fitNativeVocalEnding(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],allowsCut?:(sourceCutFrame:number)=>boolean):NativeRoleClockPlan{
 const v=plan.roles.find(r=>r.role==="vocals"&&!r.native),last=v?.passes.at(-1),source=selected.find(s=>s.role==="vocals"&&s.sourceId===v?.sourceId);
 if(!v||!last||!source||plan.roles.length!==4||plan.nativeVocalEnding||plan.nativeDeepBacking||plan.nativeVocalPitchProof||plan.nativeFusedVocal||plan.vocalRestartTiming||plan.nativeExtendedVocalEntry||!compatibleVocalEndingBalance(plan)||
  v.pitchSemitones!==0||v.renderMode||v.warpPoints||v.restartGapFrames||v.passes.length!==2||
  plan.roles.some(r=>r!==v&&(!r.native||r.sourceId!==plan.leadSourceId))||!measureNativeVocalEndingRisk(plan,source))return plan;
 const choices:{duration:number;sourceCut:number;gap:number;level:{rms:number;peak:number}}[]=[];
 for(let ms=40;Math.round(ms*44.1)<=PHRASE_VOCAL_ENDING_MAX_FRAMES;ms+=5){
  const gap=Math.round(ms*44.1),duration=last.durationFrames-gap,sourceCut=Math.ceil(duration/v.durationRatio);
  if(allowsCut&&!allowsCut(sourceCut))continue;
  const level=safeBoundary(source.pcm,sourceCut,gap>SHORT_VOCAL_ENDING_MAX_FRAMES);if(level)choices.push({duration,sourceCut,gap,level});
 }
 if(!choices.length)return plan;
 const prepared=prepareWholeRoleSource(source.pcm,v.durationRatio,v.pitchSemitones);
 if(prepared.length!==v.preparedOutputFrames*2)return plan;
 for(const c of choices){
  const rendered=safeBoundary(prepared,c.duration,c.gap>SHORT_VOCAL_ENDING_MAX_FRAMES);if(!rendered)continue;
  const role={...v,vocalEndingGapFrames:c.gap,passes:[v.passes[0]!,{...last,durationFrames:c.duration,sourceDurationFrames:c.sourceCut,tempoMap:donorClipTempoMap(c.sourceCut/44.1,c.duration/44.1,v.durationRatio)}]};
  const next={...plan,roles:plan.roles.map(r=>r===v?role:r),nativeVocalEnding:{gapFrames:c.gap,oldOutputCutFrame:last.durationFrames,sourceCutFrame:c.sourceCut,preparedCutFrame:c.duration,sourceRmsDb:c.level.rms,sourcePeakDb:c.level.peak,preparedRmsDb:rendered.rms,preparedPeakDb:rendered.peak}};
  if(validateNativeVocalEndingGeometry(next)&&verifyVocalEndingAudio(role,plan.durationFrames,source.pcm,prepared))return next;
 }
 return plan;
}
