/** Optional local timing-only veto for automatic partial vocal cuts.
 * This is user supplied protection, NOT a word/phrase, silence, phase or
 * authenticity witness. It cannot qualify a cut, alter tempo, or override
 * the server's existing source + prepared audio checks. */
export const PROTECTED_VOCAL_TIMING_VERSION="protected-vocal-timing-v1" as const;
const SR=44100,MAX_FRAMES=SR*900,MAX_INTERVALS=1024;
const PAD_FRAMES=5292; // 120 ms, conservative context not lexical precision.
export type ProtectedVocalIdentity={
 sourceId:string;stemAssetId:string;separationJobId:string;
 sourceChecksumSha256:string;stemChecksumSha256:string;
 sampleRate:44100;sourceFrames:number;
};
export type ProtectedVocalFrameRange={startFrame:number;endFrame:number};
export type ProtectedVocalTiming=ProtectedVocalIdentity&{
 version:typeof PROTECTED_VOCAL_TIMING_VERSION;
 origin:"local-asr-context"|"user-subtitle-context"|"acoustic-continuity-context";
 protectedRanges:ProtectedVocalFrameRange[];
};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==="string"&&x.length>0&&x.length<=256;
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const nframes=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0&&x<=MAX_FRAMES;
const identityKeys=["sourceId","stemAssetId","separationJobId","sourceChecksumSha256","stemChecksumSha256","sampleRate","sourceFrames"] as const;
const keys=(o:Record<string,unknown>,want:readonly string[])=>Object.keys(o).length===want.length&&want.every(k=>Object.prototype.hasOwnProperty.call(o,k));
export function validProtectedVocalIdentity(x:ProtectedVocalIdentity){
 return id(x.sourceId)&&id(x.stemAssetId)&&id(x.separationJobId)&&sha(x.sourceChecksumSha256)&&sha(x.stemChecksumSha256)&&
 x.sourceChecksumSha256!==x.stemChecksumSha256&&x.sampleRate===SR&&nframes(x.sourceFrames);
}
const copyIdentity=(x:ProtectedVocalIdentity):ProtectedVocalIdentity=>({
 sourceId:x.sourceId,stemAssetId:x.stemAssetId,separationJobId:x.separationJobId,
 sourceChecksumSha256:x.sourceChecksumSha256,stemChecksumSha256:x.stemChecksumSha256,
 sampleRate:SR,sourceFrames:x.sourceFrames
});
const origin=(x:unknown):x is ProtectedVocalTiming["origin"]=>x==="local-asr-context"||x==="user-subtitle-context"||x==="acoustic-continuity-context";
/** Strict content-free, canonical, exact selected-bank binding at the API
 * boundary. The selected bank identity comes from the current owned source
 * and stem verified by the caller, not from the submitted context. */
export function bindProtectedVocalTiming(raw:unknown,expected:ProtectedVocalIdentity):ProtectedVocalTiming|null{
 if(!validProtectedVocalIdentity(expected)||!record(raw)||!keys(raw,["version",...identityKeys,"origin","protectedRanges"])||
 raw.version!==PROTECTED_VOCAL_TIMING_VERSION||!origin(raw.origin)||!identityKeys.every(k=>raw[k]===expected[k])||
 !Array.isArray(raw.protectedRanges)||!raw.protectedRanges.length||raw.protectedRanges.length>MAX_INTERVALS)return null;
 const ranges:ProtectedVocalFrameRange[]=[];
 for(const val of raw.protectedRanges){
  if(!record(val)||!keys(val,["startFrame","endFrame"])||typeof val.startFrame!=="number"||typeof val.endFrame!=="number"||
   !Number.isSafeInteger(val.startFrame)||!Number.isSafeInteger(val.endFrame)||val.startFrame<0||
   val.endFrame<=val.startFrame||val.endFrame>expected.sourceFrames||ranges.length&&val.startFrame<=ranges.at(-1)!.endFrame)return null;
  ranges.push({startFrame:val.startFrame,endFrame:val.endFrame});
 }
 // Explicit property order for canonical JSON + SHA256 outside this pure module.
 return {version:PROTECTED_VOCAL_TIMING_VERSION,...copyIdentity(expected),origin:raw.origin,protectedRanges:ranges};
}
/** Parse a saved binding strictly; no protected ranges or text are accepted. */
export function parseProtectedVocalIdentity(raw:unknown):ProtectedVocalIdentity|null{
 if(!record(raw)||!keys(raw,identityKeys)||!validProtectedVocalIdentity(raw as ProtectedVocalIdentity))return null;
 return copyIdentity(raw as ProtectedVocalIdentity);
}
type LocalTimingContext={
 status:"measured"|"unverified";
 transcriptStatus:"verified-local"|"user-supplied-unverified"|"unavailable";
 phrases:readonly {
  startMs:number;endMs:number;
  timingResolution:"acoustic"|"word-corroborated"|"segment-context";
  transcriptSpan:{startMs:number;endMs:number}|null;
 }[];
};
/** UI-only envelope builder: call only with exact currently bound local
 * buildVocalFormContext input and explicit user opt-in. Drops every text or
 * recurrence identifier. Uses qualified local phrase envelopes only; local
 * subtitles stay coarse and can only add protection. No word inference. */
export function makeProtectedVocalTiming(identity:ProtectedVocalIdentity,local:LocalTimingContext):ProtectedVocalTiming|null{
 if(!validProtectedVocalIdentity(identity)||local.status!=="measured"||!["verified-local","user-supplied-unverified"].includes(local.transcriptStatus)||
  !Array.isArray(local.phrases)||local.phrases.length>MAX_INTERVALS)return null;
 const provenance=local.transcriptStatus==="verified-local"?"local-asr-context":"user-subtitle-context";
 const limit=identity.sourceFrames/44.1;
 const validSpan=(x:{startMs:number;endMs:number})=>Number.isFinite(x.startMs)&&Number.isFinite(x.endMs)&&x.startMs>=0&&x.endMs>x.startMs&&x.endMs<=limit+.012;
 const spans:ProtectedVocalFrameRange[]=[];
 for(const p of local.phrases){
  if(p.timingResolution==="acoustic"||!p.transcriptSpan)continue;
  const t=p.transcriptSpan;
  if(!validSpan(p)||!validSpan(t))return null;
  const overlap=Math.max(0,Math.min(p.endMs,t.endMs)-Math.max(p.startMs,t.startMs));
  if(p.timingResolution==="word-corroborated"){
   if(provenance!=="local-asr-context"||Math.abs(p.startMs-t.startMs)>120||Math.abs(p.endMs-t.endMs)>120)return null;
  }else if(p.timingResolution!=="segment-context"||overlap<.6*(p.endMs-p.startMs))return null;
  const start=Math.max(0,Math.floor(Math.min(p.startMs,t.startMs)*44.1)-PAD_FRAMES);
  const end=Math.min(identity.sourceFrames,Math.ceil(Math.max(p.endMs,t.endMs)*44.1)+PAD_FRAMES);
  if(end<=start)return null;
  spans.push({startFrame:start,endFrame:end});
 }
 spans.sort((a,b)=>a.startFrame-b.startFrame||a.endFrame-b.endFrame);
 const merged:ProtectedVocalFrameRange[]=[];
 for(const s of spans){
  const prev=merged.at(-1);
  if(prev&&s.startFrame<=prev.endFrame)prev.endFrame=Math.max(prev.endFrame,s.endFrame);
  else merged.push({...s});
 }
 return bindProtectedVocalTiming({version:PROTECTED_VOCAL_TIMING_VERSION,...copyIdentity(identity),origin:provenance,protectedRanges:merged},identity);
}
/** Optional separate acoustic-only veto from checksum-current completed
 * selected-stem vocalAnalysis and existing segmentVocalPhrases (or its
 * correctly bound persisted phrases). Caller must verify actual analysis
 * provenance before passing these; never infer quiet from missing pitches. */
export function makeAcousticContinuityProtection(identity:ProtectedVocalIdentity,phrases:readonly {startMs:number;endMs:number;confidence:number}[]):ProtectedVocalTiming|null{
 if(!validProtectedVocalIdentity(identity)||!Array.isArray(phrases)||!phrases.length||phrases.length>MAX_INTERVALS)return null;
 const spans:ProtectedVocalFrameRange[]=[];
 const limit=identity.sourceFrames/44.1;
 for(const p of phrases){
  if(!p||!Number.isFinite(p.confidence)||p.confidence<0||p.confidence>1||
   !Number.isFinite(p.startMs)||!Number.isFinite(p.endMs)||p.startMs<0||p.endMs<=p.startMs||p.endMs>limit+.012)return null;
  if(p.confidence<.6)continue; // same existing vocal-form confidence gate
  const startFrame=Math.max(0,Math.floor(p.startMs*44.1)-PAD_FRAMES),endFrame=Math.min(identity.sourceFrames,Math.ceil(p.endMs*44.1)+PAD_FRAMES);
  if(endFrame<=startFrame)return null;
  spans.push({startFrame,endFrame});
 }
 spans.sort((a,b)=>a.startFrame-b.startFrame||a.endFrame-b.endFrame);
 const merged:ProtectedVocalFrameRange[]=[];
 for(const s of spans){const prev=merged.at(-1);if(prev&&s.startFrame<=prev.endFrame)prev.endFrame=Math.max(prev.endFrame,s.endFrame);else merged.push({...s});}
 return bindProtectedVocalTiming({version:PROTECTED_VOCAL_TIMING_VERSION,...copyIdentity(identity),origin:"acoustic-continuity-context",protectedRanges:merged},identity);
}
/** The existing source/prepared candidate may only receive *additional*
 * protection. Calling this does not certify the cut. Full source extent
 * never discards any source material. No context preserves legacy policy;
 * null/unbound context is invalid, not an absent protection preference. */
export function bindProtectedVocalCutPredicate(input:unknown,identity:ProtectedVocalIdentity):((sourceCutFrame:number)=>boolean)|null{
 if(!validProtectedVocalIdentity(identity))return null;
 const context=input===undefined?undefined:bindProtectedVocalTiming(input,identity);
 if(context===null)return null;
 // Bind once, then binary-search the sorted canonical context. Do not
 // rebuild a potentially long interval array on every 5ms candidate.
 const frames=identity.sourceFrames,ranges=context?.protectedRanges??[];
 return (sourceCutFrame:number)=>{
  if(!Number.isSafeInteger(sourceCutFrame)||sourceCutFrame<=0||sourceCutFrame>frames)return false;
  if(sourceCutFrame===frames)return true;
  let lo=0,hi=ranges.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(ranges[mid]!.endFrame<sourceCutFrame)lo=mid+1;else hi=mid;}
  return lo===ranges.length||sourceCutFrame<ranges[lo]!.startFrame;
 };
}
export function protectedVocalCutAllows(input:unknown,identity:ProtectedVocalIdentity,sourceCutFrame:number):boolean{
 return bindProtectedVocalCutPredicate(input,identity)?.(sourceCutFrame)??false;
}
