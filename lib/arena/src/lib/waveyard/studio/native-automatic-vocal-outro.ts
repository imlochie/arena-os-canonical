import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {chooseNativeVocalPlayOnce,nativeVocalOutroGeometry} from "./native-vocal-ending-geometry";
import {measureNativeVocalEndingRisk} from "./native-vocal-ending-risk";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {automaticVocalOutroProofMatches,validOutroLevel as valid,quietOutroLevel as quiet,activeOutroLevel as active,type Level,type AutomaticVocalOutroProof} from "./native-automatic-vocal-outro-geometry";
export type {AutomaticVocalOutroProof} from "./native-automatic-vocal-outro-geometry";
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
 if(plan.nativeDeepBacking||plan.nativeVocalEnding||plan.nativeManualVocalCue||plan.nativeBackingRepeatCue||plan.nativeVocalGrooveOpening||plan.nativeExtendedVocalEntry||plan.nativeVocalBackingTiming||plan.nativeVocalPlayOnce)return null;
 const geometry=nativeVocalOutroGeometry(plan),voice=plan.roles.find(r=>r.role==="vocals"),last=voice?.passes[1];
 if(!geometry||!voice||!last||geometry.outroFrames<8*SR||geometry.outroFrames>Math.min(60*SR,plan.durationFrames*.30))return null;
 const source=bound(voice,selected);if(!source||!measureNativeVocalEndingRisk(plan,source))return null;
 const sourceEnd=quietEnd(source.pcm);if(!sourceEnd)return null;
 const backing=["drums","bass","other"].map(role=>{const r=plan.roles.find(x=>x.role===role);return r&&{r,s:bound(r,selected),gain:plan.groupBalance?.volume[r.role]??1};});
 if(backing.some(x=>!x?.s))return null;
 const start=voice.entryFrame+voice.preparedOutputFrames,span=geometry.outroFrames;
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
 const next=chooseNativeVocalPlayOnce(plan);if(!next)return null;
 const proof:AutomaticVocalOutroProof={version:"automatic-vocal-outro-v1",vocalEndFrame:start,outroFrames:span,sourceCutFrame:geometry.sourceCutFrame,preparedCutFrame:cut,sourceEnd,preparedEnd,preparedCutBefore,preparedCutAfter,inspectedFrames:span,activeBackingFrames};
 return automaticVocalOutroProofMatches(next,proof)?{plan:next,proof}:null;
}
