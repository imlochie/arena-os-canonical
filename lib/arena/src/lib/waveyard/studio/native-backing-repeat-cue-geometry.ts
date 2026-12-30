import type {NativeRoleClockPlan,NativeRolePlacement,NativeRolePass} from "./native-lead-role-clock";
const SR=44100,ROLES=["drums","bass","other"] as const;
const same=(a:NativeRolePass,b:NativeRolePass)=>a.timelineStartFrame===b.timelineStartFrame&&a.durationFrames===b.durationFrames&&a.sourceOffsetFrame===b.sourceOffsetFrame&&a.sourceDurationFrames===b.sourceDurationFrames&&a.tempoMap===null&&b.tempoMap===null;
const pass=(at:number,n:number,offset=0):NativeRolePass=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:offset,sourceDurationFrames:n,tempoMap:null});
export const MANUAL_BACKING_REPEAT_MAX_MS=900000;
export type NativeBackingRepeatCue={version:"native-backing-repeat-cue-v1";sourceStartMs:number;sourceStartFrame:number;repeatStartFrame:number;repeatFrames:number;leadSourceId:string;leadSourceChecksumSha256:string;leadStemChecksums:string[]};
export function manualBackingRepeatCueFrames(ms:unknown):number|null{return typeof ms==="number"&&Number.isSafeInteger(ms)&&ms>0&&ms<=MANUAL_BACKING_REPEAT_MAX_MS?Math.round(ms*44.1):null;}
/** Only the complete Standard accompaniment, one intact first backing pass,
 * one partial second pass, and a complete untransposed uniformly fitted singer.
 * No silently replaced lane, pitch change, count change or clock change.
 * The accepted clock can be coarse or refined: this explicit audition only
 * changes the repeat source offset and never claims a verified musical grid. */
export function nativeBackingRepeatCueGeometry(plan:NativeRoleClockPlan,expectedOffset=0){
 if(plan.nativeDeepBacking||plan.nativeManualVocalCue||plan.nativeVocalPlayOnce||!Number.isFinite(plan.masterBpm)||plan.masterBpm<=0||plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||
 Object.keys(plan).some(k=>!["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles","groupBalance","nativeRhythmSourceBudget","nativeBackingRepeatCue"].includes(k)&&(plan as unknown as Record<string,unknown>)[k]!==undefined))return null;
 const v=plan.roles.find(r=>r.role==="vocals"),bed=ROLES.map(role=>plan.roles.find(r=>r.role===role));if(!v||bed.some(r=>!r))return null;
 const [d,b,o]=bed as [NativeRolePlacement,NativeRolePlacement,NativeRolePlacement];
 if(v.native||v.sourceId===plan.leadSourceId||v.pitchSemitones!==0||v.renderMode!==undefined||v.warpPoints||v.quietPhraseRotation||v.restartGapFrames!==undefined||v.vocalEndingGapFrames!==undefined||v.nativeBackingRestartGapFrames!==undefined||v.nativeRepeatStartFrame!==undefined||v.vocalPlayOnce!==undefined||v.passes.length!==1||
  !Number.isSafeInteger(v.entryFrame)||v.entryFrame<0||!Number.isSafeInteger(v.preparedSourceFrames)||!Number.isFinite(v.durationRatio)||v.durationRatio<.75||v.durationRatio>1.33||v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio))return null;
 const vp=v.passes[0]!,m=vp.tempoMap;if(vp.timelineStartFrame!==v.entryFrame||vp.sourceOffsetFrame!==0||vp.durationFrames!==v.preparedOutputFrames||vp.sourceDurationFrames!==v.preparedSourceFrames||!m||m.points.length<2||Math.abs(m.points[0]!.sourceMs)>.03||Math.abs(m.points[0]!.outputMs)>.03||
  Math.abs(m.points.at(-1)!.sourceMs-vp.sourceDurationFrames/44.1)>.05||Math.abs(m.points.at(-1)!.outputMs-vp.durationFrames/44.1)>.05||
  m.points.some((x,i)=>!Number.isFinite(x.sourceMs)||!Number.isFinite(x.outputMs)||Math.abs(x.outputMs-x.sourceMs*v.durationRatio)>.05||i>0&&(x.sourceMs<=m.points[i-1]!.sourceMs||x.outputMs<=m.points[i-1]!.outputMs))||vp.timelineStartFrame+vp.durationFrames!==plan.durationFrames)return null;
 const n=d.preparedSourceFrames,repeat=plan.durationFrames-n;
 if(!Number.isSafeInteger(n)||n<SR*30||!Number.isSafeInteger(repeat)||repeat<SR*8||repeat>=n||!Number.isSafeInteger(expectedOffset)||expectedOffset<0||expectedOffset+repeat>n)return null;
 for(const r of [d,b,o]){if(!r.native||r.sourceId!==plan.leadSourceId||r.sourceChecksumSha256!==d.sourceChecksumSha256||r.pitchSemitones!==0||r.durationRatio!==1||r.entryFrame!==0||r.preparedSourceFrames!==n||r.preparedOutputFrames!==n||r.passes.length!==2||r.renderMode!==undefined||r.warpPoints||r.quietPhraseRotation||r.restartGapFrames!==undefined||r.nativeBackingRestartGapFrames!==undefined||r.vocalEndingGapFrames!==undefined||r.drumQuietTailGapFrames!==undefined||r.vocalPlayOnce!==undefined||r.nativeRepeatStartFrame!==(expectedOffset||undefined)||!same(r.passes[0]!,pass(0,n))||!same(r.passes[1]!,pass(n,repeat,expectedOffset)))return null;}
 return {voice:v,drums:d,bass:b,other:o,repeatStartFrame:n,repeatFrames:repeat};
}
export function validateNativeBackingRepeatCue(plan:NativeRoleClockPlan){
 const e=plan.nativeBackingRepeatCue;if(!e||e.version!=="native-backing-repeat-cue-v1"||manualBackingRepeatCueFrames(e.sourceStartMs)===null||manualBackingRepeatCueFrames(e.sourceStartMs)!==e.sourceStartFrame)return false;
 const g=nativeBackingRepeatCueGeometry(plan,e.sourceStartFrame);if(!g)return false;
 return e.leadSourceId===plan.leadSourceId&&e.leadSourceChecksumSha256===g.drums.sourceChecksumSha256&&JSON.stringify(e.leadStemChecksums)===JSON.stringify([g.drums,g.bass,g.other].map(r=>r.stemChecksumSha256))&&e.repeatStartFrame===g.repeatStartFrame&&e.repeatFrames===g.repeatFrames;
}
export function chooseNativeBackingRepeatCue(plan:NativeRoleClockPlan,sourceStartMs:unknown):NativeRoleClockPlan|null{
 const g=nativeBackingRepeatCueGeometry(plan),sourceStartFrame=manualBackingRepeatCueFrames(sourceStartMs);if(!g||plan.nativeBackingRepeatCue||typeof sourceStartMs!=="number"||sourceStartFrame===null)return null;
 const e:NativeBackingRepeatCue={version:"native-backing-repeat-cue-v1",sourceStartMs,sourceStartFrame,repeatStartFrame:g.repeatStartFrame,repeatFrames:g.repeatFrames,leadSourceId:plan.leadSourceId,leadSourceChecksumSha256:g.drums.sourceChecksumSha256,leadStemChecksums:[g.drums,g.bass,g.other].map(r=>r.stemChecksumSha256)};
 const next={...plan,nativeBackingRepeatCue:e,roles:plan.roles.map(r=>r.native?{...r,nativeRepeatStartFrame:e.sourceStartFrame,passes:[r.passes[0]!,pass(g.repeatStartFrame,g.repeatFrames,e.sourceStartFrame)]}:r)};
 return validateNativeBackingRepeatCue(next)?next:null;
}
