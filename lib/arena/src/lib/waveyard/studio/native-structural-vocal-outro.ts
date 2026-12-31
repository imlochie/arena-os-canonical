import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {structuralVocalOutroGeometry,validateStructuralVocalOutro,type StructuralVocalOutroProof,type StructuralVocalBoundary} from "./native-structural-vocal-outro-geometry";
import {prepareWholeRoleSource,donorClipTempoMap} from "./local-tempo-map";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectSpectralAttacks,detectVocalPitchFrames} from "../worker-local/analysis-engine";
const SR=44100;
function levels(p:Float32Array,a:number,b:number,gain=1){
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b>p.length/2||b<=a||!Number.isFinite(gain)||gain<=0||gain>1)return null;
 let power=0,peak=0;for(let i=a*2;i<b*2;i++){const x=p[i]!*gain;if(!Number.isFinite(x))return null;power+=x*x;peak=Math.max(peak,Math.abs(x));}
 return {rmsDb:10*Math.log10(Math.max(1e-20,power/((b-a)*2))),peakDb:20*Math.log10(Math.max(1e-10,peak))};
}
const active=(p:Float32Array,cut:number)=>[levels(p,cut-4410,cut),levels(p,cut,cut+4410)].every(x=>x&&x.rmsDb>=-28&&x.peakDb>=-18);
function boundary(p:Float32Array,c:number):StructuralVocalBoundary|null{
 const l=levels(p,c-4410,c+4410);if(!l||l.rmsDb>-38||l.peakDb>-25||c<22050||c+22050>p.length/2)return null;
 const mono=downsampleToAnalysisPcm(p.slice((c-22050)*2,(c+22050)*2)),voiced=detectVocalPitchFrames(mono).filter(f=>f.voiced&&f.confidence>=.75&&Math.abs(f.timestampMs-500)<=120).length,attacks=detectSpectralAttacks(mono).filter(f=>f.confidence>=.5&&f.strength>=.15&&Math.abs(f.timestampMs-500)<=120).length;
 return voiced||attacks?null:{...l,voiced,attacks};
}
const bound=(r:NativeRolePlacement,selected:readonly NativeRolePcm[])=>{const a=selected.filter(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===SR&&s.pcm.length===r.preparedSourceFrames*2);return a.length===1?a[0]:null;};
function backingActive(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],start:number){
 const g=structuralVocalOutroGeometry(plan);if(!g)return null;
 const roles=["drums","bass","other"].map(role=>g.backing.find(x=>x.role===role)!);
 const sources=roles.map(r=>bound(r,selected));if(sources.some(x=>!x))return null;
 let activeFrames=0;
 for(let f=start;f<plan.durationFrames;f+=SR){const to=Math.min(plan.durationFrames,f+SR),x=sources.map(s=>levels(s!.pcm,f,to,g.backingGain));if(x.some(a=>!a))return null;
  if(x[0]!.rmsDb>=-40&&Math.max(x[1]!.rmsDb,x[2]!.rmsDb)>=-38)activeFrames+=to-f;}
 return activeFrames;
}
/** Same source and prepared active old cutoff plus independently quiet
 * retained ending; no word identification, no forced phase fit. */
export function verifyStructuralVocalOutroAudio(v:NativeRolePlacement,frames:number,source:Float32Array,prepared:Float32Array,p?:StructuralVocalOutroProof){
 const last=v.passes.at(-1),gap=v.vocalStructuralOutroGapFrames;
 if(v.native||v.role!=="vocals"||v.passes.length!==2||!last||typeof gap!=="number"||!Number.isSafeInteger(gap)||gap<8*SR||gap>Math.min(60*SR,frames*.30)||last.timelineStartFrame+last.durationFrames+gap!==frames||
 source.length!==v.preparedSourceFrames*2||prepared.length!==v.preparedOutputFrames*2)return false;
 const old=last.durationFrames+gap!,oldSource=Math.ceil(old/v.durationRatio),a=boundary(source,last.sourceDurationFrames),b=boundary(prepared,last.durationFrames);
 return !!a&&!!b&&active(source,oldSource)&&active(prepared,old)&&(!p||JSON.stringify(a)===JSON.stringify(p.sourceBoundary)&&JSON.stringify(b)===JSON.stringify(p.preparedBoundary));
}
export function verifyStructuralVocalOutroBacking(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const p=plan.nativeStructuralVocalOutro;if(!p)return !plan.roles.some(r=>r.vocalStructuralOutroGapFrames!==undefined);
 return validateStructuralVocalOutro(plan)&&backingActive(plan,selected,plan.durationFrames-p.tailFrames)===p.activeBackingFrames;
}
/** Separate explicit structural choice following ordinary quiet and complete
 * endings. Fixed 5ms search, bounded 8–60s and 30% of the complete native
 * timeline. Earliest qualifying trim only; the source RMS gate precedes the
 * actual prepared and spectral gates. */
export function chooseStructuralVocalOutro(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],allowsCut?:(sourceCutFrame:number)=>boolean){
 const g=structuralVocalOutroGeometry(plan);if(!g||plan.nativeStructuralVocalOutro||g.v.vocalStructuralOutroGapFrames!==undefined||g.last.durationFrames!==g.oldCut)return null;
 const {v,last,oldCut,oldSourceCut}=g,source=bound(v,selected);if(!source||!active(source.pcm,oldSourceCut)||g.backing.some(r=>!bound(r,selected)))return null;
 const limit=Math.min(60*SR,Math.floor(plan.durationFrames*.30),oldCut-8*SR);
 if(limit<8*SR)return null;
 // Bounded RMS scan: sum cumulative power only in the candidate source
 // region, without allocating a song-length prefix or a per-candidate copy.
 const lo=Math.max(0,Math.ceil((oldCut-limit)/v.durationRatio)-4410),hi=Math.min(v.preparedSourceFrames,Math.ceil((oldCut-8*SR)/v.durationRatio)+4410);
 if(hi<=lo)return null;
 const prefix=new Float64Array(hi-lo+1);
 for(let i=lo;i<hi;i++){const a=source.pcm[i*2]!,b=source.pcm[i*2+1]!;if(!Number.isFinite(a)||!Number.isFinite(b))return null;prefix[i-lo+1]=prefix[i-lo]!+a*a+b*b;}
 let prepared:Float32Array|null=null, expensiveCandidates=0;
 for(let ms=8000;Math.round(ms*44.1)<=limit;ms+=5){
  const gap=Math.round(ms*44.1),end=oldCut-gap,sc=Math.ceil(end/v.durationRatio),a=sc-4410-lo,b=sc+4410-lo;
  if(allowsCut&&!allowsCut(sc))continue;
  if(a<0||b>=prefix.length||10*Math.log10(Math.max(1e-20,(prefix[b]!-prefix[a]!)/17640))>-38)continue;
  const gate=levels(source.pcm,sc-4410,sc+4410);if(!gate||gate.peakDb>-25)continue;
  // Bound spectral/voicing and backing scans even on pathological long silence.
  if(++expensiveCandidates>512)return null;
  const sb=boundary(source.pcm,sc);if(!sb)continue;
  if(!prepared){prepared=prepareWholeRoleSource(source.pcm,v.durationRatio,0);if(prepared.length!==v.preparedOutputFrames*2||!active(prepared,oldCut))return null;}
  const pb=boundary(prepared,end);if(!pb)continue;
  const activity=backingActive(plan,selected,plan.durationFrames-gap);if(activity===null||activity<gap*.7)continue;
  const map=donorClipTempoMap(sc/44.1,end/44.1,v.durationRatio);if(!map)continue;
  const proof:StructuralVocalOutroProof={...(g.backingGain===1?{version:"structural-vocal-outro-v1" as const}:{version:"structural-vocal-outro-v2" as const,backingGain:g.backingGain}),sourceId:v.sourceId,sourceChecksumSha256:v.sourceChecksumSha256,stemChecksumSha256:v.stemChecksumSha256,sourceFrames:v.preparedSourceFrames,preparedFrames:v.preparedOutputFrames,durationRatio:v.durationRatio,entryFrame:v.entryFrame,oldPreparedCutFrame:oldCut,oldSourceCutFrame:oldSourceCut,preparedCutFrame:end,sourceCutFrame:sc,tailFrames:gap,activeBackingFrames:activity,sourceBoundary:sb,preparedBoundary:pb};
  const r={...v,vocalStructuralOutroGapFrames:gap,passes:[g.first,{...last,durationFrames:end,sourceDurationFrames:sc,tempoMap:map}]};
  const next={...plan,nativeStructuralVocalOutro:proof,roles:plan.roles.map(x=>x===v?r:x)};
  if(validateStructuralVocalOutro(next))return {plan:next,proof};
 }
 return null;
}
