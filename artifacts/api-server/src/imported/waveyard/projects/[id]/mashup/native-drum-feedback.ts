import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import {and,eq} from "drizzle-orm";
import {db} from "@workspace/db";
import {projects,sourceAssets,processingJobs,stemAssets} from "@workspace/db/waveyardSchema";
import {isUuid} from "@workspace/arena/lib/api/ids";
import {LOCAL_OWNER_ID} from "@workspace/arena/lib/waveyard/local-context";
import {assertSameOrigin,authenticatedRequestIdentity} from "@workspace/arena/lib/requestIdentity";
import {authenticateSessionToken} from "@workspace/arena/lib/authorization";
import {arenaDevices,authenticatedSessions,webauthnCredentials} from "@workspace/db/identitySchema";
import {requireLocalPrivacyAccess} from "../../../../privacy/local-access";
import type {NativeRoleClockPlan} from "@workspace/arena/lib/waveyard/studio/native-lead-role-clock";
import {describeNativeAuditionBanks,nativePhysicalBankRows} from "./native-bank-identity";

export const FEEDBACK_HEADER="x-waveyard-native-feedback-receipt";
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==="string"&&isUuid(x);
const hash=(x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const preferenceError=(message:string,status=400)=>Response.json({error:message},{status,headers:{"Cache-Control":"private, no-store"}});
export async function feedbackOwner(request:Request){
 try{assertSameOrigin(request);}catch{throw preferenceError("Cross-origin feedback request denied.",403);}
 if(requireLocalPrivacyAccess(request)===null)return LOCAL_OWNER_ID;
 try{return (await authenticatedRequestIdentity(request)).ownerId;}catch{throw preferenceError("Authentication required.",401);}
}
export type FeedbackSelection={nativeSourceId:string;donorSourceId:string;nativeJobId:string;donorJobId:string;bankFingerprint:string;planFingerprint:string};
export function feedbackSelection(x:Record<string,unknown>):FeedbackSelection|null{
 const {nativeSourceId,donorSourceId,nativeJobId,donorJobId,bankFingerprint,planFingerprint}=x;
 if(!uuid(nativeSourceId)||!uuid(donorSourceId)||nativeSourceId===donorSourceId||!uuid(nativeJobId)||!uuid(donorJobId)||nativeJobId===donorJobId||!sha(bankFingerprint)||!sha(planFingerprint))return null;
 return {nativeSourceId,donorSourceId,nativeJobId,donorJobId,bankFingerprint,planFingerprint};
}
type Tx=Parameters<Parameters<typeof db.transaction>[0]>[0];
/** Re-authenticate after asynchronous source/project checks, immediately before
 * disclosure or mutation. Lock the current credential/device/session inside
 * the same transaction so revocation is serialized with the operation. */
export async function recheckFeedbackOwner(request:Request,tx:Tx,ownerId:string){
 try{assertSameOrigin(request);}catch{throw preferenceError("Cross-origin feedback request denied.",403);}
 if(requireLocalPrivacyAccess(request)===null){if(ownerId!==LOCAL_OWNER_ID)throw preferenceError("Authentication changed.",401);return;}
 try{
  const token=request.headers.get("cookie")?.split(";").map(v=>v.trim()).find(v=>v.startsWith("arena_session="))?.slice(14);
  if(!token)throw Error("Missing session");const value=decodeURIComponent(token),database=tx as unknown as typeof db;
  const identity=await authenticateSessionToken(value,database);
  // Reuse the exact existing session validator after acquiring locks. A device
  // revocation takes the device lock first; match that ordering.
  await tx.select({id:arenaDevices.id}).from(arenaDevices).where(eq(arenaDevices.id,identity.deviceId)).for("share").limit(1);
  await tx.select({id:webauthnCredentials.id}).from(webauthnCredentials).where(eq(webauthnCredentials.id,identity.credentialId)).for("share").limit(1);
  await tx.select({id:authenticatedSessions.id}).from(authenticatedSessions).where(eq(authenticatedSessions.id,identity.sessionId)).for("share").limit(1);
  const current=await authenticateSessionToken(value,database);
  if(current.ownerId!==ownerId||current.sessionId!==identity.sessionId||current.deviceId!==identity.deviceId||current.credentialId!==identity.credentialId)throw Error("Identity changed");
 }catch{throw preferenceError("Authentication changed or expired.",401);}
}
export async function lockFeedbackOwner(tx:Tx,ownerId:string,projectId:string){
 const [row]=await tx.select({ownerId:projects.ownerId}).from(projects).where(eq(projects.id,projectId)).for("share").limit(1);
 if(row?.ownerId!==ownerId)throw preferenceError("Project not found.",404);
}
/** No waveform access. The completed ordinary render independently validates
 * actual audio; this current-row witness detects changed source/bank identities. */
async function loadBank(tx:Tx,projectId:string,sourceId:string,jobId:string){
 const [source]=await tx.select().from(sourceAssets).where(and(eq(sourceAssets.id,sourceId),eq(sourceAssets.projectId,projectId))).for("share").limit(1);
 const [job]=await tx.select().from(processingJobs).where(and(eq(processingJobs.id,jobId),eq(processingJobs.sourceAssetId,sourceId),eq(processingJobs.projectId,projectId))).for("share").limit(1);
 if(!source||!sha(source.checksumSha256)||!job||job.status!=="complete"||!["separation","separation-repair"].includes(job.type))return null;
 try{if(JSON.parse(job.metadata??"{}").sourceChecksumSha256!==source.checksumSha256)return null;}catch{return null;}
 const rows=await tx.select().from(stemAssets).where(and(eq(stemAssets.projectId,projectId),eq(stemAssets.sourceAssetId,sourceId),eq(stemAssets.separationJobId,jobId))).for("share");
 const physical=nativePhysicalBankRows(sourceId,job,rows).sort((a,b)=>a.stemType.localeCompare(b.stemType));
 const n=(physical[0]?.fileSizeBytes??0)-44,frames=n/4;
 if(physical.length!==4||physical.map(x=>x.stemType).join(",")!=="bass,drums,other,vocals"||!Number.isSafeInteger(frames)||frames<=0||
 physical.some(x=>x.format!=="wav"||x.codec!=="pcm_s16le"||x.sampleRate!==44100||x.channels!==2||x.fileSizeBytes!==n+44||!sha(x.checksumSha256)))return null;
 const rowDigest=hash([source.id,source.checksumSha256,source.storageKey,source.fileSizeBytes,source.sampleRate,source.channels,source.codec,source.durationSeconds,
 job.id,job.type,job.model,job.status,physical.map(x=>[x.id,x.stemType,x.checksumSha256,x.storageKey,x.fileSizeBytes,x.durationSeconds,x.format,x.codec,x.sampleRate,x.channels,x.engine,x.model,x.modelVersion])]);
 return {source,frames,physical,rowDigest,bank:{info:{source:"separated",separationJobId:jobId},allStems:physical}};
}
export async function currentFeedbackContext(tx:Tx,projectId:string,s:FeedbackSelection){
 // Stable lock ordering avoids opposite-direction feedback deadlocks.
 const keys=[{sourceId:s.nativeSourceId,jobId:s.nativeJobId},{sourceId:s.donorSourceId,jobId:s.donorJobId}].sort((a,b)=>a.sourceId.localeCompare(b.sourceId));
 const banks=[];
 for(const k of keys){const b=await loadBank(tx,projectId,k.sourceId,k.jobId);if(!b)return null;banks.push(b);}
 const native=banks.find(b=>b.source.id===s.nativeSourceId)!,donor=banks.find(b=>b.source.id===s.donorSourceId)!;
 const descriptor=describeNativeAuditionBanks(s.nativeSourceId,native.bank,s.donorSourceId,donor.bank);
 if(descriptor.vocal.kind!=="four"||descriptor.bed.kind!=="four"||descriptor.nativeBankFingerprint!==s.bankFingerprint)return null;
 const contextDigest=hash(["native-drum-feedback-v1","ABAA",s.nativeSourceId,s.donorSourceId,s.nativeJobId,s.donorJobId,s.bankFingerprint,native.rowDigest,donor.rowDigest]);
 return {contextDigest,native,donor};
}
type Receipt={v:1;ownerId:string;projectId:string;selection:FeedbackSelection;contextDigest:string;durationFrames:number;issuedAt:number};
const key=randomBytes(32),lifetime=30*60*1000,limit=4096;
const mac=(payload:string)=>createHmac("sha256",key).update("native-drum-feedback-v1:"+payload).digest();
export function issueFeedbackReceipt(r:Omit<Receipt,"v"|"issuedAt">,now=Date.now()){
 const payload=Buffer.from(JSON.stringify({v:1,...r,issuedAt:now}),"utf8").toString("base64url");
 const token=payload+"."+mac(payload).toString("base64url");return token.length<=limit?token:null;
}
export function verifyFeedbackReceipt(token:unknown,ownerId:string,projectId:string,selection:FeedbackSelection,now=Date.now()):Receipt|null{
 if(typeof token!=="string"||token.length>limit)return null;
 const parts=token.split(".");if(parts.length!==2||!parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x)))return null;
 const [payload,sig]=parts as [string,string],provided=Buffer.from(sig,"base64url"),expected=mac(payload);
 // Reject noncanonical token encodings as well as invalid authenticators.
 if(provided.toString("base64url")!==sig||provided.length!==expected.length||!timingSafeEqual(provided,expected))return null;
 try{const bytes=Buffer.from(payload,"base64url");if(bytes.toString("base64url")!==payload)return null;
  const r=JSON.parse(bytes.toString("utf8")) as Receipt;
  return r?.v===1&&r.ownerId===ownerId&&r.projectId===projectId&&JSON.stringify(r.selection)===JSON.stringify(selection)&&sha(r.contextDigest)&&
   Number.isSafeInteger(r.durationFrames)&&r.durationFrames>0&&r.durationFrames<=(0xffffffff-36)/4&&Number.isSafeInteger(r.issuedAt)&&r.issuedAt<=now&&now-r.issuedAt<=lifetime?r:null;
 }catch{return null;}
}
/** Optional receipt only for a successfully rendered ordinary D-only plan.
 * Failure must never disrupt the existing audio response. */
export async function issueNativeDrumFeedback(request:Request,ownerId:string,projectId:string,s:FeedbackSelection,plan:NativeRoleClockPlan){
 try{
  if(await feedbackOwner(request)!==ownerId)return null;
  return await db.transaction(async tx=>{
   await lockFeedbackOwner(tx,ownerId,projectId);const c=await currentFeedbackContext(tx,projectId,s);if(!c||plan.nativeDeepBacking||plan.nativeDrumLeadIn||plan.leadSourceId!==s.nativeSourceId||plan.roles.length!==4||new Set(plan.roles.map(x=>x.role)).size!==4)return null;
   for(const role of ["vocals","drums","bass","other"]){const b=role==="drums"?c.donor:c.native,r=plan.roles.find(x=>x.role===role),stem=b.physical.find(x=>x.stemType===role);
    if(!r||!stem||r.native!==(role!=="drums")||r.sourceId!==b.source.id||r.sourceChecksumSha256!==b.source.checksumSha256||r.stemChecksumSha256!==stem.checksumSha256||r.preparedSourceFrames!==b.frames)return null;}
   await recheckFeedbackOwner(request,tx,ownerId);
   return issueFeedbackReceipt({ownerId,projectId,selection:s,contextDigest:c.contextDigest,durationFrames:plan.durationFrames});
  });
 }catch{return null;}
}
