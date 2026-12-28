import {nativeVocalOutroGeometry} from "./native-vocal-ending-geometry";
import type { NativeRoleClockPlan } from "./native-lead-role-clock";
import type { NativeRolePcm } from "./native-lead-role-render";

/** An exact final repeat boundary can be technically valid yet cut audible
 * stem material. Report this independently of pitch/tempo, without deleting
 * a repeat or guessing that residual energy is a sung syllable. */
export function measureNativeVocalEndingRisk(plan:NativeRoleClockPlan, source:NativeRolePcm|undefined){
 const v=plan.roles.find(r=>r.role==="vocals"&&!r.native),last=v?.passes.at(-1);
 if(!v||!last||v.passes.length<2||!source||source.role!=="vocals"||source.sampleRate!==44100||
    source.sourceId!==v.sourceId||source.sourceChecksumSha256!==v.sourceChecksumSha256||
    source.stemChecksumSha256!==v.stemChecksumSha256||source.pcm.length!==v.preparedSourceFrames*2||
    v.passes[0]!.sourceOffsetFrame!==0||v.passes[0]!.sourceDurationFrames!==v.preparedSourceFrames||
    last.sourceOffsetFrame!==0||last.timelineStartFrame+last.durationFrames!==plan.durationFrames)return null;
 const cut=last.sourceDurationFrames,frames=source.pcm.length/2,window=4410;
 if(!Number.isSafeInteger(cut)||cut<window||cut+window>frames)return null;
 const measure=(a:number,b:number)=>{
  let power=0,peak=0;
  for(let i=a*2;i<b*2;i++){const x=source.pcm[i]!;if(!Number.isFinite(x))return null;power+=x*x;peak=Math.max(peak,Math.abs(x));}
  return {rmsDb:20*Math.log10(Math.max(1e-10,Math.sqrt(power/((b-a)*2)))),peakDb:20*Math.log10(Math.max(1e-10,peak))};
 };
 const before=measure(cut-window,cut),after=measure(cut,cut+window);
 // Require strong energy on BOTH sides. One transient or quiet separated
 // residue alone may not support an audible-cut warning.
 if(!before||!after||[before,after].some(x=>x.rmsDb< -28||x.peakDb< -18))return null;
 return {sourceCutMs:cut/44.1,timelineEndMs:plan.durationFrames/44.1,before,after};
}

/** The original plan stays untouched. Only a strong measured cut with
 * a valid complete-vocal/complete-backing alternative can recommend an outro. */
export function recommendNativeVocalOutro(plan:NativeRoleClockPlan,source:NativeRolePcm|undefined){
 const geometry=nativeVocalOutroGeometry(plan);
 if(!geometry)return null;
 const risk=measureNativeVocalEndingRisk(plan,source);
 return risk&&Math.abs(risk.sourceCutMs*44.1-geometry.sourceCutFrame)<.01?geometry:null;
}
