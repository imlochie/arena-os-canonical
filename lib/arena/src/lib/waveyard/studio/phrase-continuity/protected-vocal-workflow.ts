import {createHash} from "node:crypto";
import {fitPhraseClockMap,type VerifiedClock,type SourceSpan,type FitResult} from "./phrase-clock-fit";
import {renderProtectedPhrasePlan} from "./render-protected-phrase-plan";
import {screenQuietPockets,refineQuietPocket} from "./quiet-pocket-refine";
const SHA=/^[a-f0-9]{64}$/;
const VERSION="protected-vocal-fit-v1";
type Evidence={sessionId:string;sessionRevision:number;arrangementSha256:string;sourceAssetSha256:string;sourceTrackSha256:string;targetTrackSha256:string;sourcePcmSha256:string;sourceFrames:number;sampleRate:number;source:VerifiedClock;target:VerifiedClock;ordinalOffset:number;ordinalOffsetEvidence:string;spans:SourceSpan[];coverage:{startMs:number;endMs:number}};
type Move={leftGapStartFrame:number;rightGapStartFrame:number;shiftFrames:number;placementEvidence:string;approvedProposalSha256:string};
export type RenderManifest={version:typeof VERSION;evidence:Evidence;playbackIdentity:LiveIdentity;fit:FitResult;startFrame:number;frameCount:number;basePcmSha256:string;pcmSha256:string;move:Move|null;manifestSha256:string};
type Prepared={manifest:RenderManifest;pcm:Float32Array};
type LiveIdentity=Pick<Evidence,"sessionId"|"sessionRevision"|"arrangementSha256"|"sourceAssetSha256"|"sourceTrackSha256"|"targetTrackSha256"|"sourcePcmSha256"|"sourceFrames"|"sampleRate">;
type Proposal={manifestSha256:string;sessionId:string;sessionRevision:number;arrangementSha256:string;basePcmSha256:string;leftGapStartFrame:number;rightGapStartFrame:number;shiftFrames:number;placementEvidence:string;resultPcmSha256:string;proposalSha256:string};
const hash=(b:Uint8Array|string)=>createHash("sha256").update(b).digest("hex");
export const pcmSha256=(pcm:Float32Array)=>hash(Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength));
function canonical(v:unknown):string{
 if(v===null||typeof v==="string"||typeof v==="boolean"||(typeof v==="number"&&Number.isFinite(v)))return JSON.stringify(v);
 if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
 if(v&&typeof v==="object"&&Object.getPrototypeOf(v)===Object.prototype)return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical((v as Record<string,unknown>)[k])).join(",")+"}";
 throw Error("noncanonical value");
}
const jsonSha=(v:unknown)=>hash(canonical(v));
const omitManifest=(m:RenderManifest)=>{const {manifestSha256,...body}=m;return body;};
const omitProposal=(p:Proposal)=>{const {proposalSha256,...body}=p;return body;};
function sameIdentity(live:LiveIdentity,e:LiveIdentity){return Object.keys(live).length===9&&(["sessionId","sessionRevision","arrangementSha256","sourceAssetSha256","sourceTrackSha256","targetTrackSha256","sourcePcmSha256","sourceFrames","sampleRate"] as const).every(k=>live[k]===e[k]);}
function selectIdentity(e:LiveIdentity):LiveIdentity{
 const {sessionId,sessionRevision,arrangementSha256,sourceAssetSha256,sourceTrackSha256,targetTrackSha256,sourcePcmSha256,sourceFrames,sampleRate}=e;
 return {sessionId,sessionRevision,arrangementSha256,sourceAssetSha256,sourceTrackSha256,targetTrackSha256,sourcePcmSha256,sourceFrames,sampleRate};
}
function validCommittedIdentity(before:LiveIdentity,after:LiveIdentity){
 return Number.isSafeInteger(after.sessionRevision)&&after.sessionRevision===before.sessionRevision+1&&SHA.test(after.arrangementSha256)&&after.arrangementSha256!==before.arrangementSha256&&sameIdentity(after,{...before,sessionRevision:after.sessionRevision,arrangementSha256:after.arrangementSha256});
}
function identityValid(pcm:Float32Array,e:Evidence){
 return typeof e.sessionId==="string"&&!!e.sessionId&&Number.isSafeInteger(e.sessionRevision)&&e.sessionRevision>=1&&["arrangementSha256","sourceAssetSha256","sourceTrackSha256","targetTrackSha256","sourcePcmSha256"].every(k=>SHA.test(e[k as keyof Evidence] as string))&&e.source.sourceSha256===e.sourceTrackSha256&&e.target.sourceSha256===e.targetTrackSha256&&e.sourceFrames*2===pcm.length&&Number.isSafeInteger(e.sourceFrames)&&pcmSha256(pcm)===e.sourcePcmSha256;
}
/** The planner's string "verified-quiet" is not sufficient. Check the actual
 * stereo samples in every claimed rest on the exact selected source. We use
 * the same conservative screen thresholds, inspect all frames including the
 * partial final window, and refuse any short/peak/sustained active range.
 * Acoustic quiet does not establish words or semantic phrase boundaries.
 */
function validateRestWaveform(pcm:Float32Array,e:Evidence){
 const screen=screenQuietPockets(pcm,e.sampleRate);if(!screen||screen.activeRms<10**(-40/20))return false;
 const w=screen.windowFrames;
 for(const s of e.spans){
  if(s.kind!=="rest")continue;
  const a=Math.round(s.startMs*e.sampleRate/1000),b=Math.round(s.endMs*e.sampleRate/1000);
  if(s.restEvidence!=="verified-quiet"||a<0||b>e.sourceFrames||b-a<e.sampleRate*.12)return false;
  for(let start=a;start<b;start+=w){
   const end=Math.min(b,start+w);let l=0,r=0,p=0;
   for(let i=start;i<end;i++){const x=pcm[2*i]!,y=pcm[2*i+1]!;l+=x*x;r+=y*y;p=Math.max(p,Math.abs(x),Math.abs(y));}
   if(Math.sqrt(Math.max(l,r)/(end-start))>screen.rmsLimit||p>screen.peakLimit)return false;
  }
 }
 return true;
}
export function prepareVocalFit(pcm:Float32Array,evidence:Evidence):Prepared|null{
 try{
  if(!identityValid(pcm,evidence)||!validateRestWaveform(pcm,evidence))return null;
  const fit=fitPhraseClockMap(evidence);
  const rendered=renderProtectedPhrasePlan(pcm,evidence.sampleRate,fit);if(!rendered)return null;
  const digest=pcmSha256(rendered.pcm);
  const body:Omit<RenderManifest,"manifestSha256">={version:VERSION,evidence:structuredClone(evidence),playbackIdentity:selectIdentity(evidence),fit,startFrame:rendered.map.targetStartFrame,frameCount:rendered.pcm.length/2,basePcmSha256:digest,pcmSha256:digest,move:null};
  return {manifest:{...body,manifestSha256:jsonSha(body)},pcm:rendered.pcm};
 }catch{return null;}
}
function validPrepared(p:Prepared,live:LiveIdentity){
 const m=p.manifest;
 return m.version===VERSION&&m.manifestSha256===jsonSha(omitManifest(m))&&sameIdentity(live,m.playbackIdentity)&&p.pcm.length===m.frameCount*2&&pcmSha256(p.pcm)===m.pcmSha256;
}
/** Draft proposal only, no mutation. It is tied to the exact prepared waveform,
 * backing/arrangement revision and manifest. The caller owns real approval and
 * authorization; the digest is NOT a bearer authorization credential.
 */
export function proposeMicroPlacement(p:Prepared,live:LiveIdentity,request:Pick<Move,"leftGapStartFrame"|"rightGapStartFrame"|"shiftFrames"|"placementEvidence">):Proposal|null{
 try{
  if(!validPrepared(p,live)||p.manifest.move||p.manifest.pcmSha256!==p.manifest.basePcmSha256)return null;
  const r=refineQuietPocket({pcm:p.pcm,sampleRate:live.sampleRate,...request});if(r.status!=="accepted")return null;
  const body={manifestSha256:p.manifest.manifestSha256,sessionId:live.sessionId,sessionRevision:live.sessionRevision,arrangementSha256:live.arrangementSha256,basePcmSha256:p.manifest.basePcmSha256,...request,resultPcmSha256:pcmSha256(r.pcm)};
  return {...body,proposalSha256:jsonSha(body)};
 }catch{return null;}
}
/** Real editor route must check permission and explicit approved SHA in the same
 * transaction as session revision before committing immutable new provenance.
 * committedIdentity comes from the new authoritative arrangement rows, after
 * the single revision increment. It is not supplied by an untrusted client.
 * A changed backing, fader or source must reject. This helper performs no DB IO.
 */
export function acceptMicroPlacement(p:Prepared,live:LiveIdentity,proposal:Proposal,approvedProposalSha256:string,committedIdentity:LiveIdentity):Prepared|null{
 try{
  if(!validPrepared(p,live)||!validCommittedIdentity(live,committedIdentity)||p.manifest.move||proposal.manifestSha256!==p.manifest.manifestSha256||proposal.proposalSha256!==approvedProposalSha256||jsonSha(omitProposal(proposal))!==proposal.proposalSha256||proposal.sessionId!==live.sessionId||proposal.sessionRevision!==live.sessionRevision||proposal.arrangementSha256!==live.arrangementSha256||proposal.basePcmSha256!==p.manifest.basePcmSha256)return null;
  const {leftGapStartFrame,rightGapStartFrame,shiftFrames,placementEvidence}=proposal;
  const result=refineQuietPocket({pcm:p.pcm,sampleRate:live.sampleRate,leftGapStartFrame,rightGapStartFrame,shiftFrames,placementEvidence});
  if(result.status!=="accepted"||pcmSha256(result.pcm)!==proposal.resultPcmSha256||result.pcm.length!==p.pcm.length)return null;
  const body={...omitManifest(p.manifest),playbackIdentity:selectIdentity(committedIdentity),pcmSha256:proposal.resultPcmSha256,move:{leftGapStartFrame,rightGapStartFrame,shiftFrames,placementEvidence,approvedProposalSha256}};
  return {manifest:{...body,manifestSha256:jsonSha(body)},pcm:result.pcm};
 }catch{return null;}
}
/** Reopen from pinned source and exact manifest; refuse silent fallback.
 * Drive preview and every export range from this verified prepared PCM.
 * Persisted manifest trust and permission must come from authoritative DB.
 */
export function reopenPreparedVocal(pcm:Float32Array,manifest:RenderManifest,live:LiveIdentity):Prepared|null{
 try{
  if(manifest.version!==VERSION||manifest.manifestSha256!==jsonSha(omitManifest(manifest))||!sameIdentity(live,manifest.playbackIdentity))return null;
  const base=prepareVocalFit(pcm,manifest.evidence);
  if(!base||base.manifest.basePcmSha256!==manifest.basePcmSha256||base.manifest.frameCount!==manifest.frameCount||base.manifest.startFrame!==manifest.startFrame||jsonSha(base.manifest.fit)!==jsonSha(manifest.fit))return null;
  if(!manifest.move)return base.manifest.manifestSha256===manifest.manifestSha256?base:null;
  const {approvedProposalSha256,...request}=manifest.move;
  const before=selectIdentity(manifest.evidence);
  const proposal=proposeMicroPlacement(base,before,request);
  if(!proposal||proposal.proposalSha256!==approvedProposalSha256)return null;
  const accepted=acceptMicroPlacement(base,before,proposal,approvedProposalSha256,live);
  return accepted?.manifest.manifestSha256===manifest.manifestSha256?accepted:null;
 }catch{return null;}
}
/** Absolute arrangement-frame crop, with zero padding outside the selected
 * vocal. Never retime a cropped source again (WSOLA has context). */
export function cropPreparedVocal(p:Prepared,live:LiveIdentity,startFrame:number,endFrame:number):Float32Array|null{
 try{
  if(!validPrepared(p,live)||!Number.isSafeInteger(startFrame)||!Number.isSafeInteger(endFrame)||startFrame<0||endFrame<=startFrame||endFrame-startFrame>live.sampleRate*60*60)return null;
  const out=new Float32Array((endFrame-startFrame)*2);
  const a=Math.max(startFrame,p.manifest.startFrame),b=Math.min(endFrame,p.manifest.startFrame+p.manifest.frameCount);
  if(b>a)out.set(p.pcm.subarray((a-p.manifest.startFrame)*2,(b-p.manifest.startFrame)*2),(a-startFrame)*2);
  return out;
 }catch{return null;}
}
