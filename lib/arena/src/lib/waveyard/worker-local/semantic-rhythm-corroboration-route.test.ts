import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {mkdtemp,rm,writeFile,mkdir,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {existsSync} from "node:fs";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createHash,randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {eq} from "drizzle-orm";
import {applyDesktopMigrationsToPGlite} from "./pglite-migrations.test-helper";
import {projects,sourceAssets,sourceAnalyses,processingJobs,stemAssets} from "@workspace/db/waveyardSchema";
import {LOCAL_OWNER_ID} from "@workspace/db/schema";
import {BEAT_THIS_SMALL0,SEMANTIC_WRAPPER_SHA} from "./semantic-timing-sidecar";
import {decodeSemanticTimingPcm,semanticFileSha,SEMANTIC_DECODER_VERSION} from "./semantic-timing-runtime";
const sha=(data:Uint8Array|string)=>createHash("sha256").update(data).digest("hex");
function silence(frames:number){
 const b=Buffer.alloc(44+frames*4);b.write("RIFF",0);b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(176400,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(frames*4,40);return b;
}
test("actual owner rhythm route verifies generated exact source and selected Drums, rejects stale or malformed and is explicit only",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"rhythm-route-")),client=new PGlite(),database=drizzle(client);
 const previous={NODE_ENV:process.env.NODE_ENV,WAVEYARD_STORAGE_DIR:process.env.WAVEYARD_STORAGE_DIR,WAVEYARD_LOCAL_WORKER:process.env.WAVEYARD_LOCAL_WORKER,REDIS_URL:process.env.REDIS_URL};
 process.env.NODE_ENV="test";process.env.WAVEYARD_STORAGE_DIR=join(dir,"storage");process.env.WAVEYARD_LOCAL_WORKER="1";delete process.env.REDIS_URL;
 const key="__waveyardRhythmTestDb";(globalThis as any)[key]=database;
 const root=fileURLToPath(new URL("../../../..",import.meta.url));
 const hooks=registerHooks({resolve(specifier,context,next){
  if(specifier==="@workspace/db")return {url:"data:text/javascript,export const db=globalThis."+key,shortCircuit:true};
  // Resolve the candidate source itself even in a shared dependency checkout.
  if(specifier.startsWith("@workspace/arena/lib/")){
   const path=join(root,"src",specifier.slice("@workspace/arena/".length)+".ts");
   if(existsSync(path))return {url:pathToFileURL(path).href,shortCircuit:true};
  }
  return next(specifier,context);
 }});
 try{
  await applyDesktopMigrationsToPGlite(client,new URL("../../../../desktop-migrations",import.meta.url).pathname);
  const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/sources/[id]/semantic-timing/corroboration/route.ts",import.meta.url).href);
  const {getStorage}=await import("../storage");
  const bytes=silence(88200),checksum=sha(bytes),input=join(dir,"src.wav");await writeFile(input,bytes);
  const decodedDir=join(dir,"decoded");await mkdir(decodedDir);
  const pcm=await decodeSemanticTimingPcm(input,decodedDir,new AbortController().signal);
  const [project]=await database.insert(projects).values({ownerId:LOCAL_OWNER_ID,title:"Generated silence"}).returning();
  const [foreign]=await database.insert(projects).values({ownerId:randomUUID(),title:"Foreign generated"}).returning();
  async function source(projectId:string){
   const storageKey="generated/"+randomUUID()+".wav";await getStorage().putFile(storageKey,input);
   return (await database.insert(sourceAssets).values({projectId,originalFilename:"generated.wav",mimeType:"audio/wav",storageKey,checksumSha256:checksum,durationSeconds:2,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:bytes.length}).returning())[0]!;
  }
  const s=await source(project!.id),other=await source(foreign!.id);
  const [analysis]=await database.insert(sourceAnalyses).values({projectId:s.projectId,sourceAssetId:s.id,status:"complete",stage:"complete",idempotencyKey:"analysis:"+s.id,analysisEngine:"arena-js-dsp",analysisEngineVersion:"1.4.0",sourceChecksumSha256:checksum}).returning();
  const digest="a".repeat(64);
  // A synthetic stored model-candidate receipt, not a claim of model execution.
  const receipt={version:"source-semantic-timing-candidates-v1",status:"unverified-model-candidates",
   source:{projectId:s.projectId,sourceAssetId:s.id,sourceAnalysisId:analysis!.id,sourceChecksumSha256:checksum,canonicalFrames:pcm.frames,canonicalSampleRate:44100,canonicalChannels:2,canonicalPcmSha256:await semanticFileSha(pcm.stereo),monoSamples:pcm.monoSamples,monoPcmSha256:await semanticFileSha(pcm.mono),runtimeManifestSha256:digest,decoderVersion:SEMANTIC_DECODER_VERSION,wrapperSha256:SEMANTIC_WRAPPER_SHA,dependencies:{}},
   model:BEAT_THIS_SMALL0,monoRate:22050,hop:441,timestampUncertaintySamples:220,beatLogitsSha256:digest,downbeatLogitsSha256:digest,logitFrames:101,beatPeaks:[{frame:25,source_sample:11025,logit:2}],downbeatPeaks:[],boundedUniqueRawLinks:[]};
  const receiptSha=sha(JSON.stringify(receipt));
  const [model]=await database.insert(processingJobs).values({projectId:s.projectId,sourceAssetId:s.id,type:"source-semantic-timing",model:"beat-this-small0",status:"complete",stage:"complete",requestedDevice:"cpu",idempotencyKey:"model:"+s.id,metadata:JSON.stringify({sourceChecksumSha256:checksum,sourceAnalysisId:analysis!.id,runtimeManifestSha256:digest,receipt,receiptSha256:receiptSha})}).returning();
  const [sep]=await database.insert(processingJobs).values({projectId:s.projectId,sourceAssetId:s.id,type:"separation",model:"deep_4s",status:"complete",stage:"complete",requestedDevice:"cpu",idempotencyKey:"separation:"+s.id,metadata:JSON.stringify({sourceChecksumSha256:checksum})}).returning();
  const stems=[];for(const role of ["vocals","drums","bass","other"]){
   const storageKey="generated/"+randomUUID()+".wav";await getStorage().putFile(storageKey,input);
   stems.push((await database.insert(stemAssets).values({projectId:s.projectId,sourceAssetId:s.id,separationJobId:sep!.id,stemType:role,engine:"test-local",model:"deep_4s",modelVersion:"generated",storageKey,checksumSha256:checksum,durationSeconds:2,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:bytes.length}).returning())[0]!);
  }
  const drum=stems[1]!,selection={sourceChecksumSha256:checksum,sourceAnalysisId:analysis!.id,semanticJobId:model!.id,semanticReceiptSha256:receiptSha,stemAssetId:drum.id,stemChecksumSha256:checksum};
  const timingRoute=await import(new URL("../../../../../../artifacts/api-server/src/imported/sources/[id]/semantic-timing/route.ts",import.meta.url).href);
  const jobsBefore=await database.select().from(processingJobs);
  const read=await timingRoute.GET(new Request("http://localhost/fixture"),{params:Promise.resolve({id:s.id})});
  assert.equal(read.status,200);
  const timing=await read.json();
  assert.equal(timing.summary.semanticJobId,model!.id);
  assert.equal(timing.summary.semanticReceiptSha256,receiptSha);
  assert(!JSON.stringify(timing).includes("beatPeaks"));
  assert.deepEqual(await database.select().from(processingJobs),jobsBefore,"status read never runs a comparison or new analysis");
  const call=(id=s.id,body:unknown=selection,signal?:AbortSignal)=>route.POST(new Request("http://localhost/fixture",{method:"POST",body:JSON.stringify(body),signal}),{params:Promise.resolve({id})});
  assert.equal((await call(other.id)).status,404);
  assert.equal((await call(s.id,{...selection,beats:[0]})).status,422);
  assert.equal((await call(s.id,{...selection,stemAssetId:stems[0]!.id})).status,409);
  assert.equal((await call(s.id,{...selection,semanticReceiptSha256:digest})).status,409);
  const actual=await call();assert.equal(actual.status,200,await actual.clone().text());
  const result=await actual.json();assert.equal(result.binding.stemAssetId,drum.id);assert.equal(result.binding.semanticReceiptSha256,receiptSha);
  assert.equal(result.windows.length,1);assert.equal(result.windows[0].status,"insufficient");
  assert.equal(result.binding.canonicalFrames,88200);
  const [current]=await database.select().from(sourceAnalyses).where(eq(sourceAnalyses.id,analysis!.id));assert.deepEqual(current,analysis);
  const before=new Set(await readdir(tmpdir()));
  const pending=call();
  // A newly-created work directory occurs strictly after selected source
  // and bank validation. Change its DB identity while real decode is in flight.
  let entered=false;
  for(let i=0;i<100&&!entered;i++){
   entered=(await readdir(tmpdir())).some(n=>n.startsWith("waveyard-rhythm-corroboration-")&&!before.has(n));
   if(!entered)await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert(entered,"actual selected bank read must enter its private work directory");
  assert.equal((await call()).status,409,"concurrent comparison refused");
  await database.update(stemAssets).set({checksumSha256:digest}).where(eq(stemAssets.id,drum.id));
  assert.equal((await pending).status,409,"in-flight selected-bank mutation must refuse");
  assert.equal((await call()).status,409);
  await database.update(stemAssets).set({checksumSha256:checksum}).where(eq(stemAssets.id,drum.id));
  await database.update(sourceAssets).set({checksumSha256:digest}).where(eq(sourceAssets.id,s.id));
  assert.equal((await call()).status,409,"same-ID source replacement must refuse");
  await database.update(sourceAssets).set({checksumSha256:checksum}).where(eq(sourceAssets.id,s.id));
  const baseline=new Set(await readdir(tmpdir()));const pendingSource=call();
  entered=false;
  for(let i=0;i<100&&!entered;i++){
   entered=(await readdir(tmpdir())).some(n=>n.startsWith("waveyard-rhythm-corroboration-")&&!baseline.has(n));
   if(!entered)await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert(entered,"source mutation must occur after initial identity validation");
  await database.update(sourceAssets).set({checksumSha256:digest}).where(eq(sourceAssets.id,s.id));
  assert.equal((await pendingSource).status,409,"in-flight original same-ID replacement must refuse");
  await database.update(sourceAssets).set({checksumSha256:checksum}).where(eq(sourceAssets.id,s.id));
  const aborted=new AbortController();aborted.abort();
  assert.notEqual((await call(s.id,selection,aborted.signal)).status,200);
 }finally{
  hooks.deregister();delete (globalThis as any)[key];await client.close();await rm(dir,{recursive:true,force:true});
  for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
});
