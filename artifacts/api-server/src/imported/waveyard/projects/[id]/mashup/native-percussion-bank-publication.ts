import {and,eq,inArray} from "drizzle-orm";
import {createHash,randomUUID} from "node:crypto";
import {join} from "node:path";
import {writeFile,stat} from "node:fs/promises";
import {db} from "@workspace/db";
import {processingJobs,sourceAssets,stemAssets} from "@workspace/db/waveyardSchema";
import {getStorage,privateObjectKey} from "@workspace/arena/lib/waveyard/storage";
import {checksumFile} from "@workspace/arena/lib/waveyard/audio";
import {encodeExactPercussionBankWav,NATIVE_PERCUSSION_REPAIR_MODEL,type NativePercussionRepairReport} from "@workspace/arena/lib/waveyard/studio/native-percussion-bank-repair";
import {describeNativeAuditionBank,nativePhysicalBankRows} from "./native-bank-identity";

export const PERCUSSION_REPAIR_JOB_TYPE="separation-repair";
type Stem=typeof stemAssets.$inferSelect;
/** Explicit derived bank only: no original rows/objects are modified. Existing
 * saved projects retain their exact original assets. All four derived rows
 * publish together after rechecking the source and both parent bank identities. */
export async function publishNativePercussionBank(input:{
 projectId:string;sourceId:string;tempDir:string;report:NativePercussionRepairReport;
 base:readonly Stem[];drums:Float32Array;other:Float32Array;
}){
 const {projectId,sourceId,tempDir,report,base}=input;
 if(report.status!=="corroborated"||!report.integerBankSumExact||report.events.length===0||
 report.sourceId!==sourceId||base.length!==4)throw Error("No corroborated complete-bank derivation.");
 const storage=getStorage(),keys:string[]=[];
 const identity=JSON.stringify([report.version,report.sourceChecksumSha256,report.baseFingerprint,report.witnessFingerprint]);
 const idempotencyKey="percussion-repair:"+createHash("sha256").update(identity).digest("hex");
 const values:(typeof stemAssets.$inferInsert)[]=[];
 const jobId=randomUUID();
 let committed=false;
 try{
  for(const a of base){
   if(a.projectId!==projectId||a.sourceAssetId!==sourceId||a.separationJobId!==report.baseJobId||
    a.checksumSha256!==report.baseRoles[a.stemType])throw Error("Original bank changed.");
   const local=join(tempDir,`derived-${a.stemType}.wav`);
   const altered=a.stemType==="drums"?input.drums:a.stemType==="other"?input.other:null;
   if(altered)await writeFile(local,encodeExactPercussionBankWav(altered));
   else {await storage.getToFile(a.storageKey,local);if(await checksumFile(local)!==a.checksumSha256)throw Error("Original role bytes changed.");}
   const checksumSha256=await checksumFile(local),fileSizeBytes=(await stat(local)).size;
   const storageKey=privateObjectKey(projectId,"stem","wav");keys.push(storageKey);
   await storage.putFile(storageKey,local,"audio/wav");
   await storage.verifyObject(storageKey,{sha256:checksumSha256,byteLength:fileSizeBytes});
   values.push({projectId,sourceAssetId:sourceId,separationJobId:jobId,stemType:a.stemType,
    engine:altered?NATIVE_PERCUSSION_REPAIR_MODEL:a.engine,model:a.model,modelVersion:altered?a.modelVersion+"+"+NATIVE_PERCUSSION_REPAIR_MODEL:a.modelVersion,
    storageKey,checksumSha256,durationSeconds:a.durationSeconds,sampleRate:a.sampleRate,channels:a.channels,
    codec:a.codec,format:a.format,fileSizeBytes});
  }
  const result=await db.transaction(async tx=>{
   const [source]=await tx.select({checksum:sourceAssets.checksumSha256}).from(sourceAssets)
    .where(and(eq(sourceAssets.projectId,projectId),eq(sourceAssets.id,sourceId))).for("update").limit(1);
   if(source?.checksum!==report.sourceChecksumSha256)throw Error("Source changed during repair.");
   const ids=[report.baseJobId,report.witnessJobId];
   const jobs=await tx.select().from(processingJobs).where(and(eq(processingJobs.projectId,projectId),eq(processingJobs.sourceAssetId,sourceId),
    inArray(processingJobs.id,ids),eq(processingJobs.type,"separation"),eq(processingJobs.status,"complete"))).for("update");
   const rows=await tx.select().from(stemAssets).where(and(eq(stemAssets.projectId,projectId),eq(stemAssets.sourceAssetId,sourceId),inArray(stemAssets.separationJobId,ids))).for("update");
   if(jobs.length!==2||jobs[0]!.model===jobs[1]!.model||jobs.some(j=>JSON.parse(j.metadata??"{}").sourceChecksumSha256!==report.sourceChecksumSha256)||
    !ids.every((id,i)=>describeNativeAuditionBank(sourceId,{info:{source:"separated",separationJobId:id},allStems:nativePhysicalBankRows(sourceId,jobs.find(j=>j.id===id)!,rows.filter(r=>r.separationJobId===id))}).fingerprint===[report.baseFingerprint,report.witnessFingerprint][i]))
    throw Error("Parent separation bank changed during repair.");
   // Source row lock serializes equivalent concurrent derivations. Reuse the
   // previous complete result only if it remains an exact complete bank.
   const previous=await tx.select({id:processingJobs.id,metadata:processingJobs.metadata}).from(processingJobs)
    .where(and(eq(processingJobs.projectId,projectId),eq(processingJobs.sourceAssetId,sourceId),eq(processingJobs.type,PERCUSSION_REPAIR_JOB_TYPE),
      eq(processingJobs.status,"complete"),eq(processingJobs.idempotencyKey,idempotencyKey)));
   for(const p of previous){
    const existing=await tx.select().from(stemAssets).where(eq(stemAssets.separationJobId,p.id));
    const bank=describeNativeAuditionBank(sourceId,{info:{source:"separated",separationJobId:p.id},allStems:existing});
    if(bank.fingerprint&&values.every(v=>existing.some(e=>e.stemType===v.stemType&&e.checksumSha256===v.checksumSha256))){
     // Never return metadata for a missing or silently changed object.
     const intact=await Promise.all(existing.map(e=>storage.verifyObject(e.storageKey,{sha256:e.checksumSha256,byteLength:e.fileSizeBytes}).then(()=>true,()=>false)));
     if(intact.every(Boolean))return {bank,reused:true};
    }
   }
   await tx.insert(processingJobs).values({id:jobId,projectId,sourceAssetId:sourceId,type:PERCUSSION_REPAIR_JOB_TYPE,
    status:"complete",stage:"complete",model:NATIVE_PERCUSSION_REPAIR_MODEL,requestedDevice:"cpu",resolvedDevice:"cpu",idempotencyKey,completedAt:new Date(),
    metadata:JSON.stringify({sourceChecksumSha256:report.sourceChecksumSha256,explicitOnly:true,percussionRepair:report})});
   const stored=await tx.insert(stemAssets).values(values).returning();
   const bank=describeNativeAuditionBank(sourceId,{info:{source:"separated",separationJobId:jobId},allStems:stored});
   if(!bank.fingerprint)throw Error("Derived bank is not complete.");
   return {bank,reused:false};
  });
  committed=!result.reused;
  return result;
 }finally{
  if(!committed&&keys.length){
   // If transaction acknowledgement was lost, avoid deleting a published
   // object. A failed database read is also inconclusive; retain it for the
   // normal orphan cleanup rather than risk corrupting a completed bank.
   const durable=await db.select({id:processingJobs.id}).from(processingJobs).where(eq(processingJobs.id,jobId)).limit(1).then(rows=>rows.length>0,()=>true);
   if(!durable)await Promise.allSettled(keys.map(key=>storage.delete(key)));
  }
 }
}
