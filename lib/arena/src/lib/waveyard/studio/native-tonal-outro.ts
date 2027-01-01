import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {nativeTonalOutroFadeGeometry,fittedTonalOutroFadeGeometry,validateNativeTonalOutroFade,quietOutroLevel,quietShortOutroLevel,activeOutroLevel,validOutroLevel,type OutroLevel,type RetainedTonalOutroFadeProof,type FittedTonalOutroFadeProof,type QuietShortTonalRepriseProof} from "./native-tonal-outro-geometry";
const SR=44100;
function bound(r:NativeRolePlacement,stems:readonly NativeRolePcm[]){
 const s=stems.filter(x=>x.role===r.role&&x.sourceId===r.sourceId&&x.sourceChecksumSha256===r.sourceChecksumSha256&&x.stemChecksumSha256===r.stemChecksumSha256&&x.sampleRate===SR&&x.pcm.length===r.preparedSourceFrames*2);
 return s.length===1?s[0]:undefined;
}
function measure(p:Float32Array,a:number,b:number):OutroLevel|null{
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a||b>p.length/2)return null;
 let sum=0,peak=0;for(let i=a*2;i<b*2;i++){const x=p[i]!;if(!Number.isFinite(x))return null;sum+=x*x;peak=Math.max(peak,Math.abs(x));}
 return {rmsDb:10*Math.log10(Math.max(1e-20,sum/((b-a)*2))),peakDb:20*Math.log10(Math.max(1e-10,peak))};
}
/** Require every 100ms of the complete proposed fade interval to be quiet,
 * not merely a low average hiding an isolated drum fill. */
function quietSpan(p:Float32Array,start:number,strict=false):OutroLevel|null{
 if(!Number.isSafeInteger(start)||start<0||p.length/2-start<SR)return null;
 const q={rmsDb:-200,peakDb:-200};for(let a=start;a<p.length/2;a+=4410){
  const m=measure(p,a,Math.min(p.length/2,a+4410));if(!m||!(strict?quietShortOutroLevel(m):quietOutroLevel(m)))return null;
  q.rmsDb=Math.max(q.rmsDb,m.rmsDb);q.peakDb=Math.max(q.peakDb,m.peakDb);
 }
 return q;
}
function sourceEvidence(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]){
 const g=nativeTonalOutroFadeGeometry(plan);if(!g)return null;
 const d=bound(g.drums,stems);if(!d)return null;
 const sourceStart=Math.floor(g.startMs*44.1/g.drums.durationRatio)-4410;
 const donorSourceQuiet=quietSpan(d.pcm,sourceStart);if(!donorSourceQuiet)return null;
 const tonalRoles:RetainedTonalOutroFadeProof["tonalRoles"]=[];
 for(const r of g.tonal){const s=bound(r,stems);if(!s)return null;
  const before=measure(s.pcm,g.sourceCutFrame-4410,g.sourceCutFrame),after=measure(s.pcm,g.sourceCutFrame,g.sourceCutFrame+4410);
  if(!before||!after||!validOutroLevel(before)||!validOutroLevel(after))return null;
  tonalRoles.push({role:r.role as "bass"|"other",sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,before,after});
 }
 // A single clearly active tonal lane is enough to prove the cut. Fade
 // both linked native lanes together; requiring both to be active would
 // wrongly leave an audible bass-only or melody-only abrupt ending.
 if(!tonalRoles.some(r=>activeOutroLevel(r.before)&&activeOutroLevel(r.after)))return null;
 return {g,d,donorSourceQuiet,tonalRoles};
}
function fittedSourceEvidence(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]){
 const g=fittedTonalOutroFadeGeometry(plan);if(!g)return null;
 const nativeQuiet:FittedTonalOutroFadeProof["nativeQuiet"]=[];
 for(const r of g.native){const s=bound(r,stems);if(!s)return null;
  const quiet=quietSpan(s.pcm,Math.floor(g.startMs*44.1)-4410);if(!quiet)return null;
  nativeQuiet.push({role:r.role as "vocals"|"drums",sourceId:s.sourceId,sourceChecksumSha256:s.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256,quiet});
 }
 const tonalRoles:Omit<FittedTonalOutroFadeProof["tonalRoles"][number],"preparedBefore"|"preparedAfter">[]=[];
 for(const r of g.tonal){const s=bound(r,stems);if(!s)return null;
  const before=measure(s.pcm,g.sourceCutFrame-4410,g.sourceCutFrame),after=measure(s.pcm,g.sourceCutFrame,g.sourceCutFrame+4410);
  if(!before||!after||!validOutroLevel(before)||!validOutroLevel(after))return null;
  tonalRoles.push({role:r.role as "bass"|"other",sourceId:s.sourceId,sourceChecksumSha256:s.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256,before,after});
 }
 if(!tonalRoles.some(r=>activeOutroLevel(r.before)&&activeOutroLevel(r.after)))return null;
 return {g,nativeQuiet,tonalRoles};
}
function fittedTonalOutroFade(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]){
 const e=fittedSourceEvidence(plan,stems);if(!e)return plan;
 const {g,nativeQuiet,tonalRoles}=e;
 const prepared:FittedTonalOutroFadeProof["tonalRoles"]=[];
 for(const [i,r] of g.tonal.entries()){
  const s=bound(r,stems)!;
  const pcm=prepareWholeRoleSource(s.pcm,r.durationRatio,r.pitchSemitones);
  if(pcm.length!==r.preparedOutputFrames*2)return plan;
  const preparedBefore=measure(pcm,g.preparedCutFrame-4410,g.preparedCutFrame),preparedAfter=measure(pcm,g.preparedCutFrame,g.preparedCutFrame+4410);
  if(!preparedBefore||!preparedAfter)return plan;
  prepared.push({...tonalRoles[i]!,preparedBefore,preparedAfter});
 }
 const next:NativeRoleClockPlan={...plan,nativeTonalOutroFade:{version:"fitted-tonal-outro-fade-v1",startMs:g.startMs,endMs:g.endMs,sourceCutFrame:g.sourceCutFrame,preparedCutFrame:g.preparedCutFrame,nativeQuiet,tonalRoles:prepared}};
 return validateNativeTonalOutroFade(next)?next:plan;
}
function shortRepriseSourceEvidence(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[],quietGap=false){
 const g=nativeTonalOutroFadeGeometry(plan,true,quietGap),voice=plan.roles.find(r=>r.role==="vocals");
 if(!g||!voice)return null;
 const d=bound(g.drums,stems);if(!d)return null;
 const sourceStart=Math.floor(g.startMs*44.1/g.drums.durationRatio)-4410;
 const donorSourceQuiet=quietSpan(d.pcm,sourceStart,true);if(!donorSourceQuiet)return null;
 const nativeQuiet:QuietShortTonalRepriseProof["nativeQuiet"]=[];
 for(const r of [voice,...g.tonal]){
  const s=bound(r,stems);if(!s)return null;
  const quiet=quietSpan(s.pcm,Math.floor(g.startMs*44.1),true);if(!quiet)return null;
  nativeQuiet.push({role:r.role as "vocals"|"bass"|"other",sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,quiet});
 }
 const tonalRoles:QuietShortTonalRepriseProof["tonalRoles"]=[];
 for(const r of g.tonal){
  const s=bound(r,stems);if(!s)return null;
  const repeat=measure(s.pcm,0,g.sourceCutFrame);if(!repeat||!validOutroLevel(repeat))return null;
  tonalRoles.push({role:r.role as "bass"|"other",sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,repeat});
 }
 if(!tonalRoles.some(x=>activeOutroLevel(x.repeat)))return null;
 return {g,d,donorSourceQuiet,nativeQuiet,tonalRoles};
}
function shortRepriseFade(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[],quietGap=false){
 const e=shortRepriseSourceEvidence(plan,stems,quietGap);if(!e)return plan;
 const {g,d,donorSourceQuiet,nativeQuiet,tonalRoles}=e;
 const prepared=prepareWholeRoleSource(d.pcm,g.drums.durationRatio,g.drums.pitchSemitones,g.drums.renderMode,g.drums.warpPoints);
 const donorPreparedQuiet=prepared.length===g.drums.preparedOutputFrames*2?quietSpan(prepared,Math.floor(g.startMs*44.1),true):null;
 if(!donorPreparedQuiet)return plan;
 const proof={startMs:g.startMs,endMs:g.endMs,sourceCutFrame:g.sourceCutFrame,donorSourceId:d.sourceId,donorSourceChecksumSha256:d.sourceChecksumSha256,donorDrumChecksumSha256:d.stemChecksumSha256,donorSourceQuiet,donorPreparedQuiet,nativeQuiet,tonalRoles};
 const next:NativeRoleClockPlan={...plan,nativeTonalOutroFade:quietGap?{version:"quiet-completed-tonal-reprise-v2",...proof}:{version:"quiet-short-tonal-reprise-v1",...proof}};
 return validateNativeTonalOutroFade(next)?next:plan;
}
export function fitNativeTonalOutroFade(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]):NativeRoleClockPlan{
 if(plan.nativeTonalOutroFade)return plan;
 const evidence=sourceEvidence(plan,stems);if(!evidence){const short=shortRepriseFade(plan,stems);if(short!==plan)return short;const gap=shortRepriseFade(plan,stems,true);return gap===plan?fittedTonalOutroFade(plan,stems):gap;}
 const {g,d,donorSourceQuiet,tonalRoles}=evidence;
 const prepared=prepareWholeRoleSource(d.pcm,g.drums.durationRatio,g.drums.pitchSemitones,g.drums.renderMode,g.drums.warpPoints);
 const donorPreparedQuiet=prepared.length===g.drums.preparedOutputFrames*2?quietSpan(prepared,Math.floor(g.startMs*44.1)-4410):null;if(!donorPreparedQuiet)return plan;
 const next:NativeRoleClockPlan={...plan,nativeTonalOutroFade:{version:"native-tonal-outro-fade-v1",startMs:g.startMs,endMs:g.endMs,sourceCutFrame:g.sourceCutFrame,donorSourceId:d.sourceId,donorSourceChecksumSha256:d.sourceChecksumSha256,donorDrumChecksumSha256:d.stemChecksumSha256,donorSourceQuiet,donorPreparedQuiet,tonalRoles}};
 return validateNativeTonalOutroFade(next)?next:plan;
}
export function verifyTonalOutroSources(plan:NativeRoleClockPlan,stems:readonly NativeRolePcm[]){
 const p=plan.nativeTonalOutroFade;if(!p)return true;
 if(p.version==="fitted-tonal-outro-fade-v1"){
  const e=fittedSourceEvidence(plan,stems);return !!e&&JSON.stringify(e.nativeQuiet)===JSON.stringify(p.nativeQuiet)&&JSON.stringify(e.tonalRoles)===JSON.stringify(p.tonalRoles.map(({preparedBefore,preparedAfter,...r})=>r));
 }
 if(p.version==="quiet-short-tonal-reprise-v1"||p.version==="quiet-completed-tonal-reprise-v2"){
  const e=shortRepriseSourceEvidence(plan,stems,p.version==="quiet-completed-tonal-reprise-v2");return !!e&&JSON.stringify(e.donorSourceQuiet)===JSON.stringify(p.donorSourceQuiet)&&JSON.stringify(e.nativeQuiet)===JSON.stringify(p.nativeQuiet)&&JSON.stringify(e.tonalRoles)===JSON.stringify(p.tonalRoles);
 }
 const e=sourceEvidence(plan,stems);return !!e&&JSON.stringify(e.donorSourceQuiet)===JSON.stringify(p.donorSourceQuiet)&&JSON.stringify(e.tonalRoles)===JSON.stringify(p.tonalRoles);
}
export function verifyTonalOutroPreparedDrum(plan:NativeRoleClockPlan,prepared:Float32Array){
 const p=plan.nativeTonalOutroFade;if(!p)return true;
 if(p.version==="quiet-short-tonal-reprise-v1"||p.version==="quiet-completed-tonal-reprise-v2"){
  const g=nativeTonalOutroFadeGeometry(plan,true,p.version==="quiet-completed-tonal-reprise-v2");
  return !!g&&prepared.length===g.drums.preparedOutputFrames*2&&JSON.stringify(quietSpan(prepared,Math.floor(p.startMs*44.1),true))===JSON.stringify(p.donorPreparedQuiet);
 }
 if(p.version!=="native-tonal-outro-fade-v1")return true;
 const g=nativeTonalOutroFadeGeometry(plan);return !!g&&prepared.length===g.drums.preparedOutputFrames*2&&JSON.stringify(quietSpan(prepared,Math.floor(p.startMs*44.1)-4410))===JSON.stringify(p.donorPreparedQuiet);
}

export function verifyFittedTonalOutroPreparedRole(plan:NativeRoleClockPlan,role:NativeRolePlacement,pcm:Float32Array){
 const p=plan.nativeTonalOutroFade;if(!p||p.version!=="fitted-tonal-outro-fade-v1"||role.role!=="bass"&&role.role!=="other")return true;
 const g=fittedTonalOutroFadeGeometry(plan),proof=p.tonalRoles.find(x=>x.role===role.role);
 return !!g&&!!proof&&pcm.length===role.preparedOutputFrames*2&&JSON.stringify(measure(pcm,g.preparedCutFrame-4410,g.preparedCutFrame))===JSON.stringify(proof.preparedBefore)&&JSON.stringify(measure(pcm,g.preparedCutFrame,g.preparedCutFrame+4410))===JSON.stringify(proof.preparedAfter);
}
