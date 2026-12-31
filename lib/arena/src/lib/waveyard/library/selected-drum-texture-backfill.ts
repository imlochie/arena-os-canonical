import {createHash} from "node:crypto";
import {setImmediate as yieldImmediate} from "node:timers/promises";
import {and,eq} from "drizzle-orm";
import {processingJobs,projects,sourceAssets,stemAssets,tracks} from "@workspace/db/waveyardSchema";
import {getStorage,type StorageProvider} from "../storage";
import type {SeparationHandlerDeps} from "../worker-local/separation";
import {readExactStemGeometryFromStorage} from "./pcm-stem-geometry";
import {boundSelectedDrumTextureProfile,measureSelectedDrumTextureProfileWavCooperative,type SelectedDrumTextureBinding,type SelectedDrumTextureProfile} from "../studio/selected-drum-texture-profile";

type Database=NonNullable<SeparationHandlerDeps["db"]>;
type Reader=Pick<Database,"select">;
type Result={status:"measured";stemAssetId:string;profile:SelectedDrumTextureProfile}|{status:"unknown"|"not-found"|"busy"|"stale";reason:string};
const REQUIRED=["vocals","drums","bass","other"] as const;
const STANDARD={vocals:"kim_vocal_2",drums:"kuielab_b_drums",bass:"kuielab_b_bass",other:"kuielab_b_other"} as const;
const SHA=/^[a-f0-9]{64}$/;
const MAX_SOURCE_BYTES=256*1024*1024;
let measuring=false;
function parseMetadata(v:string):Record<string,unknown>|null{
 try{const o=JSON.parse(v);return o&&typeof o==="object"&&!Array.isArray(o)?o:null;}catch{return null;}
}
const unknown=(reason:string):Result=>({status:"unknown",reason});
const missing=():Result=>({status:"not-found",reason:"Track or selected drum bank is unavailable."});
/** Exact explicit bank request only, no election or older-bank guessing. Root
 * four-role Standard/Deep4 jobs with current source provenance only. A
 * historical alternate explicitly chosen by the owner is a distinct bank. */
async function loadBank(database:Reader,ownerId:string,trackId:string,stemAssetId:string,lock=false){
 const trackQ=database.select({track:tracks,source:sourceAssets}).from(tracks)
  .innerJoin(projects,and(eq(projects.id,tracks.projectId),eq(projects.ownerId,ownerId)))
  .innerJoin(sourceAssets,and(eq(sourceAssets.id,tracks.sourceAssetId),eq(sourceAssets.projectId,tracks.projectId)))
  .where(and(eq(tracks.id,trackId),eq(tracks.ownerId,ownerId))).limit(1);
 const [row]=await(lock?trackQ.for("update"):trackQ);if(!row)return null;
 const {track,source}=row;
 const [drum]=await database.select().from(stemAssets).where(and(eq(stemAssets.id,stemAssetId),eq(stemAssets.sourceAssetId,source.id),eq(stemAssets.projectId,track.projectId),eq(stemAssets.stemType,"drums"))).limit(1);
 if(!drum)return null;
 const jobQ=database.select().from(processingJobs).where(and(eq(processingJobs.id,drum.separationJobId),eq(processingJobs.sourceAssetId,source.id),eq(processingJobs.projectId,track.projectId),eq(processingJobs.type,"separation"),eq(processingJobs.status,"complete"))).limit(1);
 const [job]=await(lock?jobQ.for("update"):jobQ);if(!job)return null;
 const siblingQ=database.select().from(stemAssets).where(eq(stemAssets.separationJobId,job.id));const siblings=await(lock?siblingQ.for("update"):siblingQ);
 const metadata=parseMetadata(job.metadata);
 if(!metadata||job.stage!=="complete"||metadata.sourceChecksumSha256!==source.checksumSha256||metadata.model!==job.model||
  metadata.engine!==drum.engine||metadata.outputCount!==4||!Array.isArray(metadata.stems)||metadata.stems.length!==4||!REQUIRED.every(role=>(metadata.stems as unknown[]).filter(r=>r===role).length===1)||
  !SHA.test(source.checksumSha256)||!SHA.test(drum.checksumSha256)||source.checksumSha256===drum.checksumSha256||
  track.sourceChecksumSha256!==null&&track.sourceChecksumSha256!==source.checksumSha256)return {reason:"The selected bank has no current complete root-source provenance."};
 const bankModel=job.model==="stems_4"&&drum.engine==="mdx"?"stems_4":job.model==="deep_4s"&&drum.engine==="demucs"?"deep_4s":null;
 if(!bankModel)return {reason:"Drum texture is not measured for this bank model yet."};
 const lanes=siblings.filter(s=>s.stemType!=="mix-correction");
 const currentDrum=lanes.find(s=>s.id===stemAssetId);
 const drumFields=["checksumSha256","storageKey","engine","model","modelVersion","fileSizeBytes","durationSeconds","sampleRate","channels","format","codec"] as const;
 if(!currentDrum||drumFields.some(k=>currentDrum[k]!==drum[k]))return {reason:"The selected drum changed."};
 if(lanes.length!==4||!REQUIRED.every(role=>lanes.filter(s=>s.stemType===role).length===1)||siblings.length>5||
  siblings.some(s=>s.sourceAssetId!==source.id||s.projectId!==track.projectId||s.separationJobId!==job.id)||
  lanes.some(s=>s.engine!==drum.engine||s.model!==(bankModel==="deep_4s"?"deep_4s":STANDARD[s.stemType as keyof typeof STANDARD])||!s.modelVersion||!SHA.test(s.checksumSha256)))return {reason:"The selected bank is incomplete or incompatible."};
 const frames=(drum.fileSizeBytes-44)/4;
 if(!Number.isSafeInteger(frames)||frames<45*44100||frames>360*44100||source.durationSeconds!==Math.round(frames/44100)||
 !Number.isSafeInteger(source.fileSizeBytes)||source.fileSizeBytes<1||source.fileSizeBytes>MAX_SOURCE_BYTES||
 lanes.some(s=>s.fileSizeBytes!==drum.fileSizeBytes||s.durationSeconds!==source.durationSeconds||s.sampleRate!==44100||s.channels!==2||s.format!=="wav"||s.codec!=="pcm_s16le"))return {reason:"The complete source duration or canonical role geometry is outside the bounded measurement."};
 const binding:SelectedDrumTextureBinding={role:"drums",sourceId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:drum.checksumSha256,separationJobId:job.id,engine:drum.engine as SelectedDrumTextureBinding["engine"],bankModel,model:drum.model,modelVersion:drum.modelVersion,sampleRate:44100,channels:2,frames};
 const signature=JSON.stringify([track.id,track.ownerId,source.id,source.storageKey,source.checksumSha256,source.fileSizeBytes,job.id,job.model,
  lanes.map(s=>[s.id,s.stemType,s.checksumSha256,s.storageKey,s.engine,s.model,s.modelVersion,s.fileSizeBytes,s.durationSeconds,s.sampleRate,s.channels,s.format,s.codec]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
 return {source,drum,job,lanes,metadata,binding,signature};
}
async function readExactDrum(storage:StorageProvider,key:string,size:number,sha:string):Promise<Buffer|null>{
 const obj=await storage.openReadStream(key);
 try{if(obj.size!==size||obj.start!==0||obj.end!==size-1)return null;const out=Buffer.allocUnsafe(size),hash=createHash("sha256");let offset=0;
  for await(const chunk of obj.stream){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);if(offset+bytes.length>size)return null;bytes.copy(out,offset);hash.update(bytes);offset+=bytes.length;}
  return offset===size&&hash.digest("hex")===sha?out:null;
 }finally{obj.stream.destroy();}
}
/** Explicit, one-bank, owner-scoped backfill. No reseparation, enqueue,
 * stem replacement, default election, or library-wide scan. Reading the
 * original is streaming SHA only; selected Drum PCM is bounded and verified.
 * Update only advisory metadata, preserving all other committed fields. */
export async function backfillSelectedDrumTexture(ownerId:string,trackId:string,stemAssetId:string,deps:{db?:Database;storage?:StorageProvider;yieldControl?:()=>Promise<void>}={}):Promise<Result>{
 if(measuring)return {status:"busy",reason:"Another drum texture analysis is in progress."};
 measuring=true;
 try{
  const database=deps.db??((await import("@workspace/db")) as unknown as {db:Database}).db,storage=deps.storage??getStorage();
  const bank=await loadBank(database,ownerId,trackId,stemAssetId);if(!bank)return missing();if("reason" in bank)return unknown(bank.reason??"The exact selected bank is unavailable.");
  let profile:SelectedDrumTextureProfile|null;
  try{
   for(const lane of bank.lanes){const g=await readExactStemGeometryFromStorage(lane,storage);if(!g||g.frames!==bank.binding.frames)return unknown("Complete canonical role geometry is no longer available.");}
   await storage.verifyObject(bank.source.storageKey,{sha256:bank.source.checksumSha256,byteLength:bank.source.fileSizeBytes});
   const wav=await readExactDrum(storage,bank.drum.storageKey,bank.drum.fileSizeBytes,bank.drum.checksumSha256);
   if(!wav)return unknown("The selected drum bytes no longer match their source-bound checksum.");
   profile=boundSelectedDrumTextureProfile(bank.metadata.drumTextureProfile,bank.binding)??await measureSelectedDrumTextureProfileWavCooperative(bank.binding,wav,{yieldControl:deps.yieldControl??(()=>yieldImmediate())});
  }catch{return unknown("The exact original or selected drum bytes could not be verified.");}
  if(!profile)return unknown("The selected drum source has insufficient measured acoustic activity.");
  return await database.transaction(async tx=>{
   const current=await loadBank(tx,ownerId,trackId,stemAssetId,true);
   if(!current||"reason" in current||current.signature!==bank.signature)return {status:"stale",reason:"The exact bank changed during measurement; refresh and try again."} as const;
   const existing=boundSelectedDrumTextureProfile(current.metadata.drumTextureProfile,current.binding);
   if(existing)return {status:"measured",stemAssetId,profile:existing} as const;
   const updated=await tx.update(processingJobs).set({metadata:JSON.stringify({...current.metadata,drumTextureProfile:profile})})
    .where(and(eq(processingJobs.id,current.job.id),eq(processingJobs.status,"complete"),eq(processingJobs.metadata,current.job.metadata))).returning({id:processingJobs.id});
   return updated.length?{status:"measured",stemAssetId,profile} as const:{status:"stale",reason:"Bank metadata changed; retry."} as const;
  });
 }finally{measuring=false;}
}
