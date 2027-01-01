import {createHash} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {and,desc,eq} from "drizzle-orm";
import {db} from "@workspace/db";
import {processingJobs,processingJobIsActive,sourceAnalyses,sourceAssets} from "@workspace/db/waveyardSchema";
import {getStorage} from "../storage";
import {getLocalJobBroker,localWorkerActive} from "./broker";
import {semanticRuntime,runSemanticTimingSource,SEMANTIC_DECODER_VERSION} from "./semantic-timing-runtime";
import {BEAT_THIS_SMALL0,supportedSemanticWrapperSha,type SemanticTimingCandidateReceipt} from "./semantic-timing-sidecar";
import {SEMANTIC_TIMING_TYPE} from "../types/semantic-timing";
export {SEMANTIC_TIMING_TYPE};
export const SEMANTIC_TIMING_QUEUE="waveyard-source-semantic-timing-local";
const MODEL="beat-this-small0";
const sha=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
type Target={sourceChecksumSha256:string;sourceAnalysisId:string;runtimeManifestSha256:string};
function targetOf(raw:string):Target|null{
 try{const x=JSON.parse(raw);if(!x||typeof x.sourceAnalysisId!=="string"||!x.sourceAnalysisId||
   typeof x.sourceChecksumSha256!=="string"||!/^[a-f0-9]{64}$/.test(x.sourceChecksumSha256)||
   typeof x.runtimeManifestSha256!=="string"||!/^[a-f0-9]{64}$/.test(x.runtimeManifestSha256))return null;
 return {sourceChecksumSha256:x.sourceChecksumSha256,sourceAnalysisId:x.sourceAnalysisId,runtimeManifestSha256:x.runtimeManifestSha256};}catch{return null;}
}
const jobWhere=(id:string)=>and(eq(processingJobs.id,id),eq(processingJobs.type,SEMANTIC_TIMING_TYPE),eq(processingJobs.model,MODEL));
async function fail(id:string,message:string){await db.update(processingJobs).set({status:"failed",stage:"failed",errorCode:"semantic_timing_unavailable",errorMessage:message,completedAt:new Date(),updatedAt:new Date()})
 .where(and(jobWhere(id),processingJobIsActive(processingJobs.status)));}
export async function handleSemanticTimingJob(payload:Record<string,unknown>,{signal}:{signal:AbortSignal}){
 if(typeof payload.jobId!=="string")throw Error("Invalid semantic timing target.");
 const [job]=await db.update(processingJobs).set({status:"processing",stage:"local-semantic-candidates",startedAt:new Date(),attempts:1,updatedAt:new Date()})
 .where(and(jobWhere(payload.jobId),eq(processingJobs.status,"queued"))).returning();
 if(!job)return;
 let dir:string|undefined;
 try{
  const target=targetOf(job.metadata);const runtime=await semanticRuntime();
  if(!target||!runtime||runtime.manifestSha256!==target.runtimeManifestSha256)throw Error("Local timing runtime unavailable or changed.");
  const [source]=await db.select().from(sourceAssets).where(and(eq(sourceAssets.id,job.sourceAssetId),eq(sourceAssets.projectId,job.projectId))).limit(1);
  const [analysis]=await db.select().from(sourceAnalyses).where(and(eq(sourceAnalyses.id,target.sourceAnalysisId),eq(sourceAnalyses.sourceAssetId,job.sourceAssetId),eq(sourceAnalyses.projectId,job.projectId))).limit(1);
  if(!source||source.checksumSha256!==target.sourceChecksumSha256||!analysis||analysis.status!=="complete"||analysis.sourceChecksumSha256!==target.sourceChecksumSha256)throw Error("Source or initial analysis changed.");
  signal.throwIfAborted();dir=await mkdtemp(join(tmpdir(),"waveyard-semantic-timing-"));const inputPath=join(dir,"source-input");
  await getStorage().getToFile(source.storageKey,inputPath);
  const receipt=await runSemanticTimingSource({projectId:job.projectId,sourceAssetId:job.sourceAssetId,sourceAnalysisId:analysis.id,
   sourceChecksumSha256:target.sourceChecksumSha256,inputPath,workdir:dir,runtime,signal});
  const complete=await db.transaction(async tx=>{
   const [current]=await tx.select().from(sourceAssets).where(and(eq(sourceAssets.id,job.sourceAssetId),eq(sourceAssets.projectId,job.projectId))).for("update").limit(1);
   const [a]=await tx.select().from(sourceAnalyses).where(and(eq(sourceAnalyses.id,analysis.id),eq(sourceAnalyses.sourceAssetId,job.sourceAssetId),eq(sourceAnalyses.projectId,job.projectId))).for("update").limit(1);
   if(!current||current.checksumSha256!==target.sourceChecksumSha256||!a||a.status!=="complete"||a.sourceChecksumSha256!==target.sourceChecksumSha256||signal.aborted)return false;
   const rows=await tx.update(processingJobs).set({status:"complete",stage:"complete",resolvedDevice:"cpu",
    metadata:JSON.stringify({...target,receipt,receiptSha256:sha(receipt)}),completedAt:new Date(),updatedAt:new Date()})
    .where(and(jobWhere(job.id),eq(processingJobs.status,"processing"))).returning({id:processingJobs.id});
   return rows.length===1;
  });
  if(!complete)throw Error("Source changed before timing publication.");
 }catch(e){await fail(job.id,"Source timing candidates unavailable or changed. Original musical analysis is unchanged.");throw e;}
 finally{if(dir)await rm(dir,{recursive:true,force:true});}
}
/** Called only at local API startup, before accepting requests. Never silently
 * rerun an interrupted optional expensive model job. */
export async function recoverInterruptedSemanticTimingJobs(){
 await db.update(processingJobs).set({status:"failed",stage:"interrupted",errorCode:"interrupted",errorMessage:"Local timing analysis was interrupted. Retry explicitly.",
  completedAt:new Date(),updatedAt:new Date()}).where(and(eq(processingJobs.type,SEMANTIC_TIMING_TYPE),eq(processingJobs.model,MODEL),processingJobIsActive(processingJobs.status)));
}
type SourceRef={id:string;projectId:string;checksumSha256:string};
export async function requestSemanticTiming(source:SourceRef){
 const runtime=localWorkerActive()&&getLocalJobBroker().hasHandler(SEMANTIC_TIMING_QUEUE)?await semanticRuntime():null;
 if(!runtime)return {status:503 as const,error:"Optional local semantic timing runtime is unavailable."};
 const result=await db.transaction(async tx=>{
  const [s]=await tx.select().from(sourceAssets).where(and(eq(sourceAssets.id,source.id),eq(sourceAssets.projectId,source.projectId))).for("update").limit(1);
  const [a]=await tx.select().from(sourceAnalyses).where(and(eq(sourceAnalyses.sourceAssetId,source.id),eq(sourceAnalyses.projectId,source.projectId))).for("update").limit(1);
  if(!s||s.checksumSha256!==source.checksumSha256||!a||a.status!=="complete"||a.sourceChecksumSha256!==s.checksumSha256)return null;
  const target:Target={sourceChecksumSha256:s.checksumSha256,sourceAnalysisId:a.id,runtimeManifestSha256:runtime.manifestSha256};
  const idempotencyKey=SEMANTIC_TIMING_TYPE+":"+sha([source.id,target,SEMANTIC_DECODER_VERSION]);
  const [active]=await tx.select().from(processingJobs).where(and(eq(processingJobs.type,SEMANTIC_TIMING_TYPE),eq(processingJobs.model,MODEL),
   eq(processingJobs.sourceAssetId,s.id),eq(processingJobs.projectId,s.projectId),processingJobIsActive(processingJobs.status))).limit(1);
  if(active)return active.idempotencyKey===idempotencyKey?{job:active,created:false}:null;
  const [job]=await tx.insert(processingJobs).values({projectId:s.projectId,sourceAssetId:s.id,type:SEMANTIC_TIMING_TYPE,model:MODEL,requestedDevice:"cpu",idempotencyKey,metadata:JSON.stringify(target)}).returning();
  if(!job)throw Error("Could not create local semantic timing job.");return {job,created:true};
 });
 if(!result)return {status:409 as const,error:"Current complete source analysis is required."};
 if(result.created){try{await getLocalJobBroker().submit(SEMANTIC_TIMING_QUEUE,result.job.id,{jobId:result.job.id});}
 catch{await fail(result.job.id,"Local timing queue unavailable.");return {status:503 as const,error:"Local timing queue unavailable."};}}
 return {status:202 as const,jobId:result.job.id};
}
async function semanticTimingState(source:SourceRef){
 const currentRuntime=localWorkerActive()&&getLocalJobBroker().hasHandler(SEMANTIC_TIMING_QUEUE)?await semanticRuntime():null;
 const runtimeAvailable=!!currentRuntime;
 const [currentSource]=await db.select().from(sourceAssets).where(and(eq(sourceAssets.id,source.id),eq(sourceAssets.projectId,source.projectId))).limit(1);
 if(!currentSource||currentSource.checksumSha256!==source.checksumSha256)return {view:{status:"stale",runtimeAvailable}};
 const [job]=await db.select().from(processingJobs).where(and(eq(processingJobs.sourceAssetId,source.id),eq(processingJobs.projectId,source.projectId),
  eq(processingJobs.type,SEMANTIC_TIMING_TYPE),eq(processingJobs.model,MODEL))).orderBy(desc(processingJobs.createdAt)).limit(1);
 if(!job)return {view:{status:"not-measured",runtimeAvailable}};
 const t=targetOf(job.metadata);
 const [a]=await db.select().from(sourceAnalyses).where(and(eq(sourceAnalyses.sourceAssetId,source.id),eq(sourceAnalyses.projectId,source.projectId))).limit(1);
 if(!t||currentRuntime&&currentRuntime.manifestSha256!==t.runtimeManifestSha256||t.sourceChecksumSha256!==source.checksumSha256||!a||a.id!==t.sourceAnalysisId||a.status!=="complete"||a.sourceChecksumSha256!==source.checksumSha256)return {view:{status:"stale",runtimeAvailable}};
 if(job.status!=="complete")return {view:{status:job.status,runtimeAvailable,error:job.status==="failed"?"Local timing candidates unavailable. Retry explicitly.":undefined}};
 try{
  const meta=JSON.parse(job.metadata),r=meta.receipt as SemanticTimingCandidateReceipt;
  if(!r||r.version!=="source-semantic-timing-candidates-v1"||r.status!=="unverified-model-candidates"||sha(r)!==meta.receiptSha256||
   r.source.sourceAssetId!==source.id||r.source.projectId!==source.projectId||r.source.sourceChecksumSha256!==source.checksumSha256||
   r.source.sourceAnalysisId!==a.id||r.source.runtimeManifestSha256!==t.runtimeManifestSha256||r.source.decoderVersion!==SEMANTIC_DECODER_VERSION||
   !supportedSemanticWrapperSha(r.source.wrapperSha256)||sha(r.model)!==sha(BEAT_THIS_SMALL0))return {view:{status:"stale",runtimeAvailable}};
  return {view:{status:"unverified-model-candidates",runtimeAvailable,summary:{beatCandidates:r.beatPeaks.length,downbeatCandidates:r.downbeatPeaks.length,
   uniqueRawLinks:r.boundedUniqueRawLinks.length,model:"Beat This small0",resolutionMs:20,sourceFrames:r.source.canonicalFrames,
   semanticJobId:job.id,semanticReceiptSha256:meta.receiptSha256,sourceAnalysisId:a.id}},
   record:{jobId:job.id,receipt:r,receiptSha256:meta.receiptSha256 as string}};
 }catch{return {view:{status:"stale",runtimeAvailable}};}
}

export async function readSemanticTiming(source:SourceRef){return (await semanticTimingState(source)).view;}
export async function readCurrentSemanticTimingReceipt(source:SourceRef){
 const s=await semanticTimingState(source);return s.record??null;
}
