import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {validateStructuralVocalOutro} from "./native-structural-vocal-outro-geometry";
import {validateNativeVocalEndingGeometry} from "./native-vocal-ending-geometry";
import {bindProtectedVocalTiming,protectedVocalCutAllows,validProtectedVocalIdentity,type ProtectedVocalIdentity,type ProtectedVocalTiming} from "./protected-vocal-timing";
/** Content-free initial-arrangement provenance only. No saved user timing
 * ranges or claim about later edited clips, word correctness, or silence. */
export const INITIAL_PROTECTED_VOCAL_VERSION="initial-protected-vocal-timing-v1" as const;
type Pass={timelineStartFrame:number;durationFrames:number;sourceOffsetFrame:number;sourceDurationFrames:number;tempoMap:{points:readonly {sourceMs:number;outputMs:number}[]}|null};
type Placement={role:string;sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;native:boolean;preparedSourceFrames:number;preparedOutputFrames:number;durationRatio:number;pitchSemitones:number;entryFrame:number;passes:readonly Pass[];
 renderMode?:unknown;warpPoints?:unknown;quietPhraseRotation?:unknown;restartGapFrames?:unknown;nativeRepeatStartFrame?:unknown;nativeBackingRestartGapFrames?:unknown;drumQuietTailGapFrames?:unknown};
type Plan={leadSourceId:string;durationFrames:number;roles:readonly Placement[]};
type Geometry={completePasses:number;partialSourceCutFrames:number[]};
export type InitialProtectedVocalTimingReceipt={
 version:typeof INITIAL_PROTECTED_VOCAL_VERSION;scope:"initial-arrangement";
 identity:ProtectedVocalIdentity;contextSha256:string;plainPlanSha256:string;
 origin:ProtectedVocalTiming["origin"];completePasses:number;partialSourceCutFrames:number[];
};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const safe=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x);
const positive=(x:unknown):x is number=>safe(x)&&x>0;
const keys=(x:Record<string,unknown>,expected:readonly string[])=>Object.keys(x).length===expected.length&&expected.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const protectedIdentityKeys=["sourceId","stemAssetId","separationJobId","sourceChecksumSha256","stemChecksumSha256","sampleRate","sourceFrames"] as const;
const sameIdentity=(x:unknown,expected:ProtectedVocalIdentity):boolean=>record(x)&&keys(x,protectedIdentityKeys)&&protectedIdentityKeys.every(k=>x[k]===expected[k]);
const untouched=(r:Placement)=>r.renderMode===undefined&&r.warpPoints===undefined&&r.quietPhraseRotation===undefined&&r.restartGapFrames===undefined&&r.nativeRepeatStartFrame===undefined&&r.nativeBackingRestartGapFrames===undefined&&r.drumQuietTailGapFrames===undefined;
const affine=(pass:Pass,ratio:number)=>{
 const points=pass.tempoMap?.points;
 return Array.isArray(points)&&points.length>=2&&points.length<=65536&&points.every((p,i)=>p&&Number.isFinite(p.sourceMs)&&Number.isFinite(p.outputMs)&&
  Math.abs(p.outputMs-p.sourceMs*ratio)<=.05&&(i===0||p.sourceMs>points[i-1]!.sourceMs&&p.outputMs>points[i-1]!.outputMs))&&
 Math.abs(points[0]!.sourceMs)<=.03&&Math.abs(points[0]!.outputMs)<=.03&&Math.abs(points.at(-1)!.sourceMs-pass.sourceDurationFrames/44.1)<=.05&&Math.abs(points.at(-1)!.outputMs-pass.durationFrames/44.1)<=.05;
};
/** Narrow opt-in domain only: source-zero complete first singer and any
 * whole repetitions, then at most a final partial prefix. The original
 * untransformed three backing roles are complete once. This is a final
 * defensive scope gate, not a replacement for existing musical/audio
 * validations. It cannot certify a non-affine source coordinate. */
export function protectedVocalPlanGeometry(plan:Plan,identity:ProtectedVocalIdentity):Geometry|null{
 if(!validProtectedVocalIdentity(identity)||!plan||!positive(plan.durationFrames)||!Array.isArray(plan.roles)||plan.roles.length!==4||
 !["vocals","drums","bass","other"].every(role=>plan.roles.filter(r=>r?.role===role).length===1))return null;
 const v=plan.roles.find(r=>r.role==="vocals")!,bed=plan.roles.filter(r=>r!==v);
 if(v.native!==false||v.sourceId!==identity.sourceId||v.sourceId===plan.leadSourceId||v.sourceChecksumSha256!==identity.sourceChecksumSha256||
 v.stemChecksumSha256!==identity.stemChecksumSha256||v.preparedSourceFrames!==identity.sourceFrames||!positive(v.preparedSourceFrames)||
 !Number.isFinite(v.durationRatio)||v.durationRatio<.75||v.durationRatio>1.33||v.pitchSemitones!==0||!untouched(v)||
 v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio)||!safe(v.entryFrame)||v.entryFrame<0||
 !Array.isArray(v.passes)||v.passes.length<1||v.passes.length>128)return null;
 for(const r of bed){
  if(r.native!==true||r.sourceId!==plan.leadSourceId||!sha(r.sourceChecksumSha256)||r.sourceChecksumSha256!==bed[0]!.sourceChecksumSha256||!sha(r.stemChecksumSha256)||
   r.preparedSourceFrames!==plan.durationFrames||r.preparedOutputFrames!==plan.durationFrames||r.durationRatio!==1||r.pitchSemitones!==0||r.entryFrame!==0||!untouched(r)||!Array.isArray(r.passes)||r.passes.length!==1)return null;
  const p=r.passes[0]!;
  if(!p||p.timelineStartFrame!==0||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==plan.durationFrames||p.durationFrames!==plan.durationFrames||p.tempoMap!==null)return null;
 }
 let expectedStart=v.entryFrame,completePasses=0;const partialSourceCutFrames:number[]=[];
 for(let i=0;i<v.passes.length;i++){
  const p=v.passes[i]!;
  if(!p||p.timelineStartFrame!==expectedStart||p.sourceOffsetFrame!==0||!positive(p.durationFrames)||!positive(p.sourceDurationFrames)||
   p.sourceDurationFrames>v.preparedSourceFrames||p.durationFrames>v.preparedOutputFrames||!affine(p,v.durationRatio)||
   p.timelineStartFrame+p.durationFrames>plan.durationFrames)return null;
  expectedStart+=p.durationFrames;
  if(p.sourceDurationFrames===v.preparedSourceFrames&&p.durationFrames===v.preparedOutputFrames)completePasses++;
  else{
   if(i===0||i!==v.passes.length-1||p.sourceDurationFrames>=v.preparedSourceFrames||p.durationFrames>=v.preparedOutputFrames||
    Math.abs(p.durationFrames-p.sourceDurationFrames*v.durationRatio)>2)return null;
   partialSourceCutFrames.push(p.sourceDurationFrames);
  }
 }
 return {completePasses,partialSourceCutFrames};
}
/** Server supplies SHA256 of canonical, validated timing context and plain
 * NativeRoleClockPlan. Never accept client-supplied hashes as authority. */
export function makeInitialProtectedVocalTimingReceipt(plan:Plan,identity:ProtectedVocalIdentity,unknownContext:unknown,contextSha256:string,plainPlanSha256:string):InitialProtectedVocalTimingReceipt|null{
 const context=bindProtectedVocalTiming(unknownContext,identity),g=protectedVocalPlanGeometry(plan,identity);
 if(!context||!g||!sha(contextSha256)||!sha(plainPlanSha256)||g.partialSourceCutFrames.some(frame=>!protectedVocalCutAllows(context,identity,frame)))return null;
 const {version,origin,protectedRanges,...boundIdentity}=context;
 return {version:INITIAL_PROTECTED_VOCAL_VERSION,scope:"initial-arrangement",identity:boundIdentity,contextSha256,plainPlanSha256,origin,...g};
}
/** Saved provenance validation. The original accepted plan and initial
 * selected stem identity come from the saved owned snapshot/map/asset;
 * context ranges are deliberately not retained. This validates the binding
 * and arrangement geometry, NOT protection after arbitrary user edits. */
export function bindInitialProtectedVocalTimingReceipt(raw:unknown,plan:Plan,identity:ProtectedVocalIdentity,plainPlanSha256:string):InitialProtectedVocalTimingReceipt|null{
 const g=protectedVocalPlanGeometry(plan,identity);
 if(!g||!record(raw)||!keys(raw,["version","scope","identity","contextSha256","plainPlanSha256","origin","completePasses","partialSourceCutFrames"])||
 raw.version!==INITIAL_PROTECTED_VOCAL_VERSION||raw.scope!=="initial-arrangement"||
 !sameIdentity(raw.identity,identity)||!sha(raw.contextSha256)||!sha(plainPlanSha256)||raw.plainPlanSha256!==plainPlanSha256||
 raw.origin!=="local-asr-context"&&raw.origin!=="user-subtitle-context"&&raw.origin!=="acoustic-continuity-context"||raw.completePasses!==g.completePasses||
 !Array.isArray(raw.partialSourceCutFrames)||raw.partialSourceCutFrames.length!==g.partialSourceCutFrames.length||
 !raw.partialSourceCutFrames.every((v,i)=>v===g.partialSourceCutFrames[i]))return null;
 const canonicalIdentity={sourceId:identity.sourceId,stemAssetId:identity.stemAssetId,separationJobId:identity.separationJobId,
 sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:identity.stemChecksumSha256,sampleRate:identity.sampleRate,sourceFrames:identity.sourceFrames};
 return {version:INITIAL_PROTECTED_VOCAL_VERSION,scope:"initial-arrangement",identity:canonicalIdentity,
 contextSha256:raw.contextSha256,plainPlanSha256,origin:raw.origin,...g};
}

/** Protection cannot turn an unverified ordinary partial cut into a safe
 * ending merely because it falls beyond the submitted context. Exact quiet
 * proof is still required for every retained partial prefix in this scope. */
export function protectedVocalInitialQuietProof(plan:NativeRoleClockPlan,receipt:InitialProtectedVocalTimingReceipt):boolean{
 return receipt.partialSourceCutFrames.length===0||Boolean(plan.nativeStructuralVocalOutro&&validateStructuralVocalOutro(plan))||
  Boolean(plan.nativeVocalEnding&&validateNativeVocalEndingGeometry(plan));
}
