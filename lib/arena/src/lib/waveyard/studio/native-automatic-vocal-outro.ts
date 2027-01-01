import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {chooseNativeVocalPlayOnce,nativeVocalOutroGeometry} from "./native-vocal-ending-geometry";
import {measureNativeVocalEndingRisk} from "./native-vocal-ending-risk";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {automaticVocalOutroProofMatches,completeVocalOutroCandidate,validVocalCompletePassesPlacement,validOutroLevel as valid,quietOutroLevel as quiet,activeOutroLevel as active,type Level,type AutomaticVocalOutroProof,type AutomaticVocalOutroProofV2,shortVocalPrefixGeometry,shortVocalOutroProofMatches,type AutomaticVocalOutroProofV3,type ShortVocalPhraseCut,type ShortVocalClosureRole} from "./native-automatic-vocal-outro-geometry";
export type {AutomaticVocalOutroProof} from "./native-automatic-vocal-outro-geometry";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {segmentVocalPhrases} from "../types/vocal-analysis";
const SR=44100;
/** This is an arrangement decision, not a melody or beat-fit claim. A truncated
 * second performance is unnecessary when the complete first singer reaches a
 * natural, independently measured quiet ending and the original accompaniment
 * can carry a bounded active outro. Existing safe quiet-repeat edits take
 * precedence. Never remove any part of the first vocalist or native bed. */
function measure(pcm:Float32Array,a:number,b:number,gain=1):Level|null{
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<=a||b>pcm.length/2||!Number.isFinite(gain)||gain<=0||gain>1)return null;
 let sum=0,peak=0;for(let i=a*2;i<b*2;i++){const x=pcm[i]!*gain;if(!Number.isFinite(x))return null;sum+=x*x;peak=Math.max(peak,Math.abs(x));}
 return {rmsDb:10*Math.log10(Math.max(1e-20,sum/((b-a)*2))),peakDb:20*Math.log10(Math.max(1e-10,peak))};
}
function quietEnd(pcm:Float32Array):Level|null{
 const n=pcm.length/2,span=Math.round(.3*SR),hop=Math.round(.02*SR);
 if(n<span)return null;
 let worst:Level={rmsDb:-200,peakDb:-200};
 for(let i=n-span;i<n;i+=hop){const m=measure(pcm,i,Math.min(n,i+hop));if(!quiet(m))return null;worst={rmsDb:Math.max(worst.rmsDb,m!.rmsDb),peakDb:Math.max(worst.peakDb,m!.peakDb)};}
 return worst;
}
const bound=(r:NativeRolePlacement,selected:readonly NativeRolePcm[])=>{
 const x=selected.filter(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===SR&&s.pcm.length===r.preparedSourceFrames*2);
 return x.length===1?x[0]:null;
};
export function chooseAutomaticVocalOutro(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):{plan:NativeRoleClockPlan;proof:AutomaticVocalOutroProof}|null{
 if(plan.nativeDeepBacking||plan.nativeVocalEnding||plan.nativeManualVocalCue||plan.nativeBackingRepeatCue||plan.nativeVocalGrooveOpening||plan.nativeExtendedVocalEntry||plan.nativeVocalBackingTiming||plan.nativeVocalPlayOnce||plan.nativeCompleteVocalOutro)return null;
 const once=nativeVocalOutroGeometry(plan),complete=once?null:completeVocalOutroCandidate(plan);
 const geometry=once??complete,voice=plan.roles.find(r=>r.role==="vocals"),last=voice?.passes.at(-1);
 if(!geometry||!voice||!last||geometry.outroFrames<8*SR||geometry.outroFrames>Math.min(60*SR,plan.durationFrames*.30))return null;
 const source=bound(voice,selected);if(!source||!measureNativeVocalEndingRisk(plan,source))return null;
 const sourceEnd=quietEnd(source.pcm);if(!sourceEnd)return null;
 const backing=["drums","bass","other"].map(role=>{const r=plan.roles.find(x=>x.role===role);return r&&{r,s:bound(r,selected),gain:plan.groupBalance?.volume[r.role]??1};});
 if(backing.some(x=>!x?.s))return null;
 const start=voice.entryFrame+(complete?.completePasses??1)*voice.preparedOutputFrames,span=geometry.outroFrames;
 let activeBackingFrames=0;
 for(let from=start;from<plan.durationFrames;from+=SR){const to=Math.min(plan.durationFrames,from+SR),rows=backing.map(x=>measure(x!.s!.pcm,from,to,x!.gain));if(rows.some(x=>!valid(x)))return null;
  // At least drums and one genuinely audible melodic role must carry most
  // of the full tail. Count quiet/outro fade windows in the denominator.
  if(rows[0]!.rmsDb>=-40&&Math.max(rows[1]!.rmsDb,rows[2]!.rmsDb)>=-38)activeBackingFrames+=to-from;
 }
 if(activeBackingFrames<span*.70)return null;
 const prepared=prepareWholeRoleSource(source.pcm,voice.durationRatio,voice.pitchSemitones,voice.renderMode,voice.warpPoints);
 if(prepared.length!==voice.preparedOutputFrames*2)return null;
 const preparedEnd=quietEnd(prepared),cut=last.durationFrames,window=Math.round(.1*SR);
 const preparedCutBefore=measure(prepared,cut-window,cut),preparedCutAfter=measure(prepared,cut,cut+window);
 if(!preparedEnd||!preparedCutBefore||!preparedCutAfter||!active(preparedCutBefore)||!active(preparedCutAfter))return null;
 const evidence={vocalEndFrame:start,outroFrames:span,sourceCutFrame:geometry.sourceCutFrame,preparedCutFrame:cut,sourceEnd,preparedEnd,preparedCutBefore,preparedCutAfter,inspectedFrames:span,activeBackingFrames};
 if(complete){
  const proof:AutomaticVocalOutroProofV2={version:"automatic-vocal-complete-passes-v2",completePasses:complete.completePasses,...evidence};
  const next={...complete.plan,nativeCompleteVocalOutro:proof};
  return automaticVocalOutroProofMatches(next,proof)?{plan:next,proof}:null;
 }
 const next=chooseNativeVocalPlayOnce(plan);if(!next)return null;
 const proof:AutomaticVocalOutroProof={version:"automatic-vocal-outro-v1",...evidence};
 return automaticVocalOutroProofMatches(next,proof)?{plan:next,proof}:null;
}

/** Recheck the actual source and prepared end at every render, not merely
 * the previously reported proof. The discarded prefix is not rendered. */
export function verifyCompleteVocalOutroAudio(v:NativeRolePlacement,frames:number,source:Float32Array,prepared:Float32Array){
 if(!validVocalCompletePassesPlacement(v,frames))return false;
 const cut=frames-v.entryFrame-v.passes.length*v.preparedOutputFrames,sourceCut=Math.ceil(cut/v.durationRatio),window=Math.round(.1*SR);
 return !!quietEnd(source)&&!!quietEnd(prepared)&&active(measure(source,sourceCut-window,sourceCut))&&active(measure(source,sourceCut,sourceCut+window))&&
  active(measure(prepared,cut-window,cut))&&active(measure(prepared,cut,cut+window));
}
export function verifyCompleteVocalOutroBacking(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const proof=plan.nativeCompleteVocalOutro;if(!proof)return !plan.roles.some(r=>r.vocalCompletePassesOutro!==undefined);
 if(!automaticVocalOutroProofMatches(plan,proof))return false;
 const backing=["drums","bass","other"].map(role=>{const r=plan.roles.find(x=>x.role===role);return r&&{s:bound(r,selected),gain:plan.groupBalance?.volume[r.role]??1};});
 if(backing.some(x=>!x?.s))return false;
 let count=0;for(let from=proof.vocalEndFrame;from<plan.durationFrames;from+=SR){const to=Math.min(plan.durationFrames,from+SR),rows=backing.map(x=>measure(x!.s!.pcm,from,to,x!.gain));if(rows.some(x=>!valid(x)))return false;
  if(rows[0]!.rmsDb>=-40&&Math.max(rows[1]!.rmsDb,rows[2]!.rmsDb)>=-38)count+=to-from;
 }
 return count===proof.activeBackingFrames;
}

/** Fixed source-local pitch continuity, never linguistic word segmentation.
 * Independently require qualified voiced frames immediately before AND after
 * the proposed cutoff in the exact original and prepared vocalist. */
function crossingPhrase(pcm:Float32Array,cut:number):ShortVocalPhraseCut|null{
 const lo=Math.max(0,cut-3*SR),hi=Math.min(pcm.length/2,cut+3*SR);if(hi-lo<SR)return null;
 const pitches=detectVocalPitchFrames(downsampleToAnalysisPcm(pcm.slice(lo*2,hi*2))).filter(p=>p.voiced&&p.confidence>=.75);
 const frame=(ms:number)=>lo+Math.round(ms*44.1);
 const phrase=segmentVocalPhrases(pitches).find(p=>frame(p.startMs)<=cut-4410&&frame(p.endMs)>=cut+4410);
 if(!phrase)return null;
 const beforeVoiced=pitches.filter(p=>frame(p.timestampMs)>=cut-8820&&frame(p.timestampMs)<cut).length,afterVoiced=pitches.filter(p=>frame(p.timestampMs)>=cut&&frame(p.timestampMs)<=cut+8820).length;
 return beforeVoiced>=3&&afterVoiced>=3?{startFrame:frame(phrase.startMs),endFrame:frame(phrase.endMs),beforeVoiced,afterVoiced}:null;
}
function shortVocalAudio(v:NativeRolePlacement,source:Float32Array,prepared:Float32Array,sourceCut:number,cut:number){
 if(source.length!==v.preparedSourceFrames*2||prepared.length!==v.preparedOutputFrames*2)return null;
 const sourceEnd=quietEnd(source),preparedEnd=quietEnd(prepared),sourceCutBefore=measure(source,sourceCut-4410,sourceCut),sourceCutAfter=measure(source,sourceCut,sourceCut+4410),preparedCutBefore=measure(prepared,cut-4410,cut),preparedCutAfter=measure(prepared,cut,cut+4410);
 if(!sourceEnd||!preparedEnd||!sourceCutBefore||!sourceCutAfter||!preparedCutBefore||!preparedCutAfter||![sourceCutBefore,sourceCutAfter,preparedCutBefore,preparedCutAfter].every(active))return null;
 const sourcePhrase=crossingPhrase(source,sourceCut),preparedPhrase=crossingPhrase(prepared,cut);if(!sourcePhrase||!preparedPhrase)return null;
 return {sourceEnd,preparedEnd,sourceCutBefore,sourceCutAfter,preparedCutBefore,preparedCutAfter,sourcePhrase,preparedPhrase};
}
/** A naturally sparse but audible native tonal outro is distinct from the
 * existing active Drums+tonal V1/V2 cases. It starts with rhythm and tonal
 * support, a single exact native tonal role carries ≥70% of the whole tail,
 * and all three untouched native stems reach independently quiet final 2s.
 * The final quiet interval is measured on fixed 100ms windows, not inferred
 * from an average or invented silence. */
function shortNativeClosure(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],start:number){
 const end=plan.durationFrames,span=end-start;if(span<8*SR)return null;
 const roles=(["drums","bass","other"] as const).map(role=>{const r=plan.roles.find(x=>x.role===role),s=r&&bound(r,selected),gain=plan.groupBalance?.volume[role]??1;return r&&s&&Number.isFinite(gain)&&gain>=.5&&gain<=1?{role,r,s,gain}:null;});
 if(roles.some(x=>!x))return null;
 const backing:ShortVocalClosureRole[]=[];
 for(const x of roles){const q=x!;let worst:Level={rmsDb:-200,peakDb:-200};for(let f=end-2*SR;f<end;f+=4410){const m=measure(q.s.pcm,f,Math.min(end,f+4410),q.gain);if(!quiet(m))return null;worst={rmsDb:Math.max(worst.rmsDb,m!.rmsDb),peakDb:Math.max(worst.peakDb,m!.peakDb)};}backing.push({role:q.role,sourceId:q.r.sourceId,sourceChecksumSha256:q.r.sourceChecksumSha256,stemChecksumSha256:q.r.stemChecksumSha256,gain:q.gain,terminalQuiet:worst});}
 const support={bass:0,other:0};for(let f=start;f<end;f+=SR){const to=Math.min(end,f+SR);for(const i of [1,2]){const q=roles[i]!,l=measure(q.s.pcm,f,to,q.gain);if(!valid(l))return null;if(l!.rmsDb>=-38)support[q.role as "bass"|"other"]+=to-f;}}
 const tonalRole=support.bass>=support.other?"bass":"other",tonal=roles[tonalRole==="bass"?1:2]!,drums=roles[0]!,initialDrums=measure(drums.s.pcm,start,start+SR,drums.gain),initialTonal=measure(tonal.s.pcm,start,start+SR,tonal.gain),preTerminalTonal=measure(tonal.s.pcm,end-4*SR,end-2*SR,tonal.gain);
 if(support[tonalRole]<.70*span||!initialDrums||!initialTonal||!preTerminalTonal||initialDrums.rmsDb< -40||initialTonal.rmsDb< -38||preTerminalTonal.rmsDb< -38)return null;
 return {tonalRole:tonalRole as "bass"|"other",tonalActiveFrames:support[tonalRole],terminalQuietFrames:2*SR,initialDrums,initialTonal,preTerminalTonal,backing};
}
export function chooseShortNativeVocalOutro(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):{plan:NativeRoleClockPlan;proof:AutomaticVocalOutroProofV3}|null{
 if(plan.nativeDeepBacking||plan.nativeShortVocalOutro||plan.nativeVocalEnding||plan.nativeStructuralVocalOutro||plan.nativeManualVocalCue||plan.nativeBackingRepeatCue||plan.nativeVocalGrooveOpening||plan.nativeVocalBreakdownOpening||plan.nativeVocalPlayOnce||plan.nativeCompleteVocalOutro)return null;
 const v=plan.roles.find(r=>r.role==="vocals"),geometry=nativeVocalOutroGeometry(plan);if(!v||!geometry||v.pitchSemitones!==0||!shortVocalPrefixGeometry(v,plan.durationFrames,geometry.outroFrames,geometry.sourceCutFrame))return null;
 const source=bound(v,selected);if(!source||!measureNativeVocalEndingRisk(plan,source))return null;
 const start=v.entryFrame+v.preparedOutputFrames,closure=shortNativeClosure(plan,selected,start);if(!closure||!quietEnd(source.pcm))return null;
 const prepared=prepareWholeRoleSource(source.pcm,v.durationRatio,v.pitchSemitones,v.renderMode,v.warpPoints),audio=shortVocalAudio(v,source.pcm,prepared,geometry.sourceCutFrame,geometry.outroFrames);if(!audio)return null;
 const once=chooseNativeVocalPlayOnce(plan);if(!once)return null;
 const proof:AutomaticVocalOutroProofV3={version:"automatic-vocal-short-prefix-closure-v3",sourceId:v.sourceId,sourceChecksumSha256:v.sourceChecksumSha256,stemChecksumSha256:v.stemChecksumSha256,sourceFrames:v.preparedSourceFrames,preparedFrames:v.preparedOutputFrames,vocalEndFrame:start,outroFrames:geometry.outroFrames,sourceCutFrame:geometry.sourceCutFrame,preparedCutFrame:geometry.outroFrames,inspectedFrames:geometry.outroFrames,...audio,...closure};
 const next={...once,nativeShortVocalOutro:proof};return shortVocalOutroProofMatches(next,proof)?{plan:next,proof}:null;
}
export function verifyShortVocalOutroBacking(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const p=plan.nativeShortVocalOutro;if(!p)return true;if(!shortVocalOutroProofMatches(plan,p))return false;
 const c=shortNativeClosure(plan,selected,p.vocalEndFrame);return !!c&&JSON.stringify(c)===JSON.stringify({tonalRole:p.tonalRole,tonalActiveFrames:p.tonalActiveFrames,terminalQuietFrames:p.terminalQuietFrames,initialDrums:p.initialDrums,initialTonal:p.initialTonal,preTerminalTonal:p.preTerminalTonal,backing:p.backing});
}
export function verifyShortVocalOutroAudio(plan:NativeRoleClockPlan,source:NativeRolePcm,prepared:Float32Array){
 const p=plan.nativeShortVocalOutro,v=plan.roles.find(r=>r.role==="vocals");if(!p||!v||!shortVocalOutroProofMatches(plan,p)||bound(v,[source])!==source)return false;
 const a=shortVocalAudio(v,source.pcm,prepared,p.sourceCutFrame,p.preparedCutFrame);return !!a&&JSON.stringify(a)===JSON.stringify({sourceEnd:p.sourceEnd,preparedEnd:p.preparedEnd,sourceCutBefore:p.sourceCutBefore,sourceCutAfter:p.sourceCutAfter,preparedCutBefore:p.preparedCutBefore,preparedCutAfter:p.preparedCutAfter,sourcePhrase:p.sourcePhrase,preparedPhrase:p.preparedPhrase});
}
