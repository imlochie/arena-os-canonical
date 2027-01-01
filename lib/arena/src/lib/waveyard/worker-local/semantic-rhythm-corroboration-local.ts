import {copyFile,mkdtemp,mkdir,open,readFile,rm,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {and,eq} from "drizzle-orm";
import {db} from "@workspace/db";
import {processingJobs,sourceAssets,stemAssets} from "@workspace/db/waveyardSchema";
import {getStorage} from "../storage";
import {canonicalStemPcmGeometry} from "../library/pcm-stem-geometry";
import {readCurrentSemanticTimingReceipt} from "./semantic-timing-job";
import {decodeSemanticTimingPcm,semanticFileSha} from "./semantic-timing-runtime";
import {measureRhythmCorroborationCooperative,type RhythmCorroborationBinding} from "./semantic-rhythm-corroboration";

type Selection={sourceChecksumSha256:string;sourceAnalysisId:string;semanticJobId:string;semanticReceiptSha256:string;stemAssetId:string;stemChecksumSha256:string};
const hex=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function parseRhythmCorroborationSelection(value:unknown):Selection|null{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const x=value as Record<string,unknown>;
 if(Object.keys(x).sort().join(",")!=="semanticJobId,semanticReceiptSha256,sourceAnalysisId,sourceChecksumSha256,stemAssetId,stemChecksumSha256"
  ||![x.sourceAnalysisId,x.semanticJobId,x.stemAssetId].every(uuid)||![x.sourceChecksumSha256,x.semanticReceiptSha256,x.stemChecksumSha256].every(hex))return null;
 return x as Selection;
}
type Source=typeof sourceAssets.$inferSelect;
async function selected(source:Source,input:Selection){
 const [current]=await db.select().from(sourceAssets).where(and(eq(sourceAssets.id,source.id),eq(sourceAssets.projectId,source.projectId))).limit(1);
 if(!current||current.checksumSha256!==input.sourceChecksumSha256||current.checksumSha256!==source.checksumSha256
  ||current.storageKey!==source.storageKey||current.fileSizeBytes!==source.fileSizeBytes)return null;
 const model=await readCurrentSemanticTimingReceipt(current);
 if(!model||model.jobId!==input.semanticJobId||model.receiptSha256!==input.semanticReceiptSha256||model.receipt.source.sourceAnalysisId!==input.sourceAnalysisId)return null;
 const [stem]=await db.select().from(stemAssets).where(and(eq(stemAssets.id,input.stemAssetId),eq(stemAssets.sourceAssetId,current.id),eq(stemAssets.projectId,current.projectId))).limit(1);
 if(!stem||stem.checksumSha256!==input.stemChecksumSha256||stem.stemType!=="drums"||stem.engine==="passthrough-unseparated"||stem.format!=="wav"||stem.codec!=="pcm_s16le"||stem.channels!==2||stem.sampleRate!==44100)return null;
 const [job]=await db.select().from(processingJobs).where(and(eq(processingJobs.id,stem.separationJobId),eq(processingJobs.sourceAssetId,current.id),eq(processingJobs.projectId,current.projectId),eq(processingJobs.type,"separation"),eq(processingJobs.status,"complete"))).limit(1);
 if(!job)return null;
 const meta=JSON.parse(job.metadata);
 if(meta.sourceChecksumSha256!==current.checksumSha256)return null;
 const cohort=await db.select().from(stemAssets).where(and(eq(stemAssets.separationJobId,job.id),eq(stemAssets.sourceAssetId,current.id),eq(stemAssets.projectId,current.projectId)));
 const roles=cohort.filter(s=>s.stemType!=="mix-correction").map(s=>s.stemType).sort().join(",");
 if(!["bass,drums,other,vocals","bass,drums,guitar,other,piano,vocals"].includes(roles)||!cohort.every(s=>s.fileSizeBytes===stem.fileSizeBytes&&s.sampleRate===44100&&s.channels===2&&s.codec==="pcm_s16le"&&s.format==="wav"))return null;
 const sourcePath=getStorage().getLocalPath(current.storageKey),stemPath=getStorage().getLocalPath(stem.storageKey);
 if(!sourcePath||!stemPath)return null;
 return {current,model,stem,sourcePath,stemPath};
}
const readMono=async(path:string,samples:number)=>{
 const bytes=await readFile(path);if(bytes.length!==samples*4)throw Error("Unexpected decoded geometry.");
 const pcm=new Float32Array(samples);for(let i=0;i<samples;i++)pcm[i]=bytes.readFloatLE(i*4);return pcm;
};
async function exactCopy(from:string,to:string,size:number,sha:string,signal:AbortSignal){
 signal.throwIfAborted();if(!Number.isSafeInteger(size)||size<=0||size>512*1024*1024||(await stat(from)).size!==size)throw Error("Local source extent unavailable.");
 await copyFile(from,to);signal.throwIfAborted();
 if((await stat(to)).size!==size||await semanticFileSha(to)!==sha)throw Error("Local source bytes changed.");
}
let active=false;
/** Owner is checked by the route before entry and again before response.
 * One global active read, independently bounded native decode, cooperative
 * analysis; no persisted result, model invocation, arrangement or clock edits. */
export async function corroborateLocalRhythm(source:Source,input:Selection,requestSignal:AbortSignal){
 if(active)return {status:409 as const,error:"Another local rhythm comparison is running."};
 active=true;
 const signal=AbortSignal.any([requestSignal,AbortSignal.timeout(180_000)]);
 let directory:string|undefined;
 try{
  const item=await selected(source,input);
  if(!item)return {status:409 as const,error:"Current exact source, timing receipt and selected Drums bank are required."};
  const {model,stem}=item,b=model.receipt.source;
  directory=await mkdtemp(join(tmpdir(),"waveyard-rhythm-corroboration-"));
  const srcDir=join(directory,"original"),drumDir=join(directory,"drums");
  await mkdir(srcDir);await mkdir(drumDir);
  const src=join(srcDir,"source"),drum=join(drumDir,"role.wav");
  await exactCopy(item.sourcePath,src,item.current.fileSizeBytes,item.current.checksumSha256,signal);
  await exactCopy(item.stemPath,drum,stem.fileSizeBytes,stem.checksumSha256,signal);
  const f=await open(drum,"r");try{const header=Buffer.alloc(44);const {bytesRead}=await f.read(header,0,44,0);
   const geo=bytesRead===44?canonicalStemPcmGeometry(header,stem.fileSizeBytes):null;
   if(!geo||geo.frames!==b.canonicalFrames||Math.round(geo.frames/44100)!==stem.durationSeconds)throw Error("Drums are not a complete exact source bank.");
  }finally{await f.close();}
  const s=await decodeSemanticTimingPcm(src,srcDir,signal);
  if(s.frames!==b.canonicalFrames||s.monoSamples!==b.monoSamples||await semanticFileSha(s.stereo)!==b.canonicalPcmSha256||await semanticFileSha(s.mono)!==b.monoPcmSha256)throw Error("Original decoded identity changed.");
  const d=await decodeSemanticTimingPcm(drum,drumDir,signal);
  if(d.frames!==s.frames||d.monoSamples!==s.monoSamples)throw Error("Selected role geometry changed.");
  const binding:RhythmCorroborationBinding={projectId:source.projectId,sourceAssetId:source.id,sourceAnalysisId:input.sourceAnalysisId,
   sourceChecksumSha256:input.sourceChecksumSha256,semanticJobId:input.semanticJobId,semanticReceiptSha256:input.semanticReceiptSha256,
   separationJobId:stem.separationJobId,stemAssetId:stem.id,stemType:"drums",stemChecksumSha256:stem.checksumSha256,
   canonicalFrames:s.frames,canonicalSampleRate:44100,canonicalChannels:2,drumCanonicalFrames:d.frames,drumCanonicalSampleRate:44100,drumCanonicalChannels:2,
   drumMonoPcmSha256:await semanticFileSha(d.mono)};
  const receipt=await measureRhythmCorroborationCooperative(binding,model.receipt,await readMono(s.mono,s.monoSamples),await readMono(d.mono,d.monoSamples),signal);
  const after=await selected(source,input);
  signal.throwIfAborted();
  if(!receipt||!after||after.stem.separationJobId!==stem.separationJobId||after.stem.storageKey!==stem.storageKey||after.stem.fileSizeBytes!==stem.fileSizeBytes||after.sourcePath!==item.sourcePath||after.stemPath!==item.stemPath
   ||await semanticFileSha(after.sourcePath)!==source.checksumSha256||await semanticFileSha(after.stemPath)!==stem.checksumSha256)
   return {status:409 as const,error:"Source, selected Drums or timing receipt changed."};
  // The file hashes are asynchronous; re-read the current database identities
  // once more after them, not just before that last storage await.
  const final=await selected(source,input);
  signal.throwIfAborted();
  if(!final||final.stem.separationJobId!==stem.separationJobId||final.stem.storageKey!==stem.storageKey||final.stem.fileSizeBytes!==stem.fileSizeBytes
   ||final.sourcePath!==item.sourcePath||final.stemPath!==item.stemPath)
   return {status:409 as const,error:"Source, selected Drums or timing receipt changed."};
  return {status:200 as const,receipt};
 }catch{return {status:422 as const,error:"Exact local rhythm comparison unavailable. Existing analysis is unchanged."};}
 finally{try{if(directory)await rm(directory,{recursive:true,force:true});}finally{active=false;}}
}
