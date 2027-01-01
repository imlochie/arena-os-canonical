import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {mkdtemp,rm,stat,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {eq} from "drizzle-orm";
import {applyDesktopMigrationsToPGlite} from "./pglite-migrations.test-helper";
import {projects,sourceAssets,sourceAnalyses,processingJobs} from "@workspace/db/waveyardSchema";
import {LOCAL_OWNER_ID} from "@workspace/db/schema";
const actualSource=process.env.WAVEYARD_SEMANTIC_TEST_SOURCE;
const actualSha=process.env.WAVEYARD_SEMANTIC_TEST_SOURCE_SHA;
const runtime=process.env.WAVEYARD_SEMANTIC_TIMING_RUNTIME_MANIFEST;
test("actual owner semantic timing route leaves legacy analysis untouched and fails closed",async()=>{
 if(actualSource||actualSha)assert(actualSource&&actualSha&&runtime,"An actual replay requires explicit source, checksum and verified runtime.");
 const dir=await mkdtemp(join(tmpdir(),"semantic-route-test-")),client=new PGlite(),database=drizzle(client);
 const oldMode=process.env.NODE_ENV;process.env.NODE_ENV="test";process.env.WAVEYARD_LOCAL_WORKER="1";delete process.env.REDIS_URL;
 process.env.WAVEYARD_STORAGE_DIR=join(dir,"storage");
 // Only substitute PostgreSQL transport with a disposable actual PGlite
 // database; the production route, authorization query, job and runner remain.
 const key="__waveyardSemanticTestDb";
 (globalThis as any)[key]=database;
 const hooks=registerHooks({resolve(specifier,context,next){return specifier==="@workspace/db"?
  {url:"data:text/javascript,export const db=globalThis."+key,shortCircuit:true}:next(specifier,context);}});
 try{
  await applyDesktopMigrationsToPGlite(client,new URL("../../../../desktop-migrations",import.meta.url).pathname);
  const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/sources/[id]/semantic-timing/route.ts",import.meta.url).href);
  const {getLocalJobBroker}=await import("./broker");
  const {handleSemanticTimingJob,SEMANTIC_TIMING_QUEUE,SEMANTIC_TIMING_TYPE,recoverInterruptedSemanticTimingJobs}=await import("./semantic-timing-job");
  const {getStorage}=await import("../storage");
  const broker=getLocalJobBroker();broker.registerCancellable(SEMANTIC_TIMING_QUEUE,handleSemanticTimingJob);
  const [p]=await database.insert(projects).values({ownerId:LOCAL_OWNER_ID,title:"Semantic route local fixture"}).returning();
  const [foreign]=await database.insert(projects).values({ownerId:randomUUID(),title:"Other owner"}).returning();
  const raw=actualSource?await readFile(actualSource):Buffer.from("generated fixture only; model not run");
  const sha=createHash("sha256").update(raw).digest("hex");if(actualSource)assert.equal(sha,actualSha);
  const seed=async(projectId:string)=>{
   const storageKey="semantic-test/"+projectId+"/"+randomUUID()+".flac";
   if(actualSource)await getStorage().putFile(storageKey,actualSource,"audio/flac");
   const [s]=await database.insert(sourceAssets).values({projectId,originalFilename:"source.flac",mimeType:"audio/flac",storageKey,checksumSha256:sha,
    durationSeconds:241,sampleRate:44100,channels:2,codec:"flac",fileSizeBytes:actualSource?(await stat(actualSource)).size:raw.length}).returning();
   const [a]=await database.insert(sourceAnalyses).values({projectId,sourceAssetId:s!.id,status:"complete",stage:"complete",idempotencyKey:"analysis:"+s!.id,
    analysisEngine:"arena-js-dsp",analysisEngineVersion:"1.4.0",sourceChecksumSha256:sha,bpm:84.68,bpmConfidence:.7,beatConfidence:.9,
    beatGrid:JSON.stringify([0,710,1420,2130]),downbeatGrid:null,downbeatConfidence:0}).returning();return {s:s!,a:a!};
  };
  const own=await seed(p!.id),other=await seed(foreign!.id);
  const call=(method:"GET"|"POST",id:string,body?:string)=>route[method](new Request("http://localhost/api/sources/"+id+"/semantic-timing",{method,...(body?{body}:{})}),{params:Promise.resolve({id})});
  assert.equal((await call("GET",other.s.id)).status,404);assert.equal((await call("POST",other.s.id)).status,404);
  assert.equal((await call("POST",own.s.id,"{}")).status,422);
  delete process.env.WAVEYARD_SEMANTIC_TIMING_RUNTIME_MANIFEST;
  assert.equal((await call("POST",own.s.id)).status,503);
  const emptyStream=new ReadableStream({start(c){c.close();}});
  assert.equal((await route.POST(new Request("http://localhost/semantic-timing",{method:"POST",body:emptyStream,duplex:"half"} as RequestInit),{params:Promise.resolve({id:own.s.id})})).status,503);
  assert.equal((await database.select().from(processingJobs)).length,0);
  assert.equal((await call("GET",own.s.id)).status,200);
  const [interrupted]=await database.insert(processingJobs).values({projectId:p!.id,sourceAssetId:own.s.id,type:SEMANTIC_TIMING_TYPE,model:"beat-this-small0",
   requestedDevice:"cpu",idempotencyKey:"interrupted-test",status:"processing"}).returning();
  await recoverInterruptedSemanticTimingJobs();
  assert.equal((await database.select().from(processingJobs).where(eq(processingJobs.id,interrupted!.id)))[0]!.status,"failed");
  const [ordinary]=await database.insert(processingJobs).values({projectId:p!.id,sourceAssetId:own.s.id,type:"separation",model:"stems_4",
   requestedDevice:"cpu",idempotencyKey:"ordinary-test",status:"complete"}).returning();
  const jobGet=await import(new URL("../../../../../../artifacts/api-server/src/imported/jobs/[id]/route.ts",import.meta.url).href);
  const jobCancel=await import(new URL("../../../../../../artifacts/api-server/src/imported/jobs/[id]/cancel/route.ts",import.meta.url).href);
  const jobRetry=await import(new URL("../../../../../../artifacts/api-server/src/imported/jobs/[id]/retry/route.ts",import.meta.url).href);
  const projectGet=await import(new URL("../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/route.ts",import.meta.url).href);
  const generic=(handler:any,id:string,method="GET")=>handler(new Request("http://localhost/api/jobs/"+id,{method}),{params:Promise.resolve({id})});
  assert.equal((await generic(jobGet.GET,interrupted!.id)).status,404);
  assert.equal((await generic(jobCancel.POST,interrupted!.id,"POST")).status,404);
  assert.equal((await generic(jobRetry.POST,interrupted!.id,"POST")).status,404);
  assert.equal((await generic(jobGet.GET,ordinary!.id)).status,200);
  const project=await generic(projectGet.GET,p!.id);assert.equal(project.status,200,await project.clone().text());
  const projectBody=await project.json();assert(projectBody.jobs.some((j:any)=>j.id===ordinary!.id));assert(!projectBody.jobs.some((j:any)=>j.type===SEMANTIC_TIMING_TYPE));

  if(actualSource&&runtime){
   process.env.WAVEYARD_SEMANTIC_TIMING_RUNTIME_MANIFEST=runtime;
   const reply=await call("POST",own.s.id);assert.equal(reply.status,202,await reply.clone().text());const {jobId}=await reply.json();
   assert(await broker.drain(240_000),"actual local worker did not finish");
   const [job]=await database.select().from(processingJobs).where(eq(processingJobs.id,jobId));assert.equal(job!.status,"complete",job!.errorMessage??"");
   const meta=JSON.parse(job!.metadata),receipt=meta.receipt;assert.equal(receipt.source.sourceChecksumSha256,sha);
   assert.equal((await generic(jobGet.GET,jobId)).status,404);
   assert.equal((await generic(jobCancel.POST,jobId,"POST")).status,404);
   assert.equal((await generic(jobRetry.POST,jobId,"POST")).status,404);
   const afterProject=await (await generic(projectGet.GET,p!.id)).json();assert(!afterProject.jobs.some((j:any)=>j.type===SEMANTIC_TIMING_TYPE));assert(!JSON.stringify(afterProject).includes("beatLogitsSha256"));

   const result=await (await call("GET",own.s.id)).json();assert.equal(result.status,"unverified-model-candidates");
   assert.equal(result.summary.beatCandidates,receipt.beatPeaks.length);assert.equal(result.summary.downbeatCandidates,receipt.downbeatPeaks.length);
   assert(!JSON.stringify(result).includes("beatPeaks"));assert(!JSON.stringify(result).includes("sourceChecksumSha256"));
   const [a]=await database.select().from(sourceAnalyses).where(eq(sourceAnalyses.id,own.a.id));assert.deepEqual(a,own.a);
   console.log(JSON.stringify({scope:"Actual local model through authenticated owner route, disposable PGlite transport",result,source:receipt.source,
    beatLogitsSha256:receipt.beatLogitsSha256,downbeatLogitsSha256:receipt.downbeatLogitsSha256,jobType:job!.type,legacyUnchanged:true}));
   await database.update(sourceAssets).set({checksumSha256:"a".repeat(64)}).where(eq(sourceAssets.id,own.s.id));
   assert.equal((await (await call("GET",own.s.id)).json()).status,"stale");assert.equal((await call("POST",own.s.id)).status,409);
  }else console.log("Generated route boundaries only; no configured actual model/source.");
 }finally{hooks.deregister();delete (globalThis as any)[key];await client.close();await rm(dir,{recursive:true,force:true});
 if(runtime)process.env.WAVEYARD_SEMANTIC_TIMING_RUNTIME_MANIFEST=runtime;else delete process.env.WAVEYARD_SEMANTIC_TIMING_RUNTIME_MANIFEST;
 if(oldMode!==undefined)process.env.NODE_ENV=oldMode;else delete process.env.NODE_ENV;}
});
