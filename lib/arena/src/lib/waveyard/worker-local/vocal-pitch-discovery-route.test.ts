import assert from "node:assert/strict";
import test from "node:test";
import {registerHooks} from "node:module";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {and,eq} from "drizzle-orm";
import {projects,sourceAssets,processingJobs,stemAssets,tracks,vocalAnalyses,vocalPitchFrames} from "@workspace/db/waveyardSchema";
import {LOCAL_OWNER_ID} from "@workspace/db/schema";
import {applyDesktopMigrationsToPGlite} from "./pglite-migrations.test-helper";
import {detectVocalPitchFrames} from "./analysis-engine";
import {normaliseVocalPitchFrames,LOCAL_VOCAL_ANALYSIS_ENGINE,LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION} from "../types/vocal-analysis";
import {expectedDiscoveryVocalPitchFrames} from "../library/discovery-vocal-pitch";

test("actual owner pitched Vocal discovery reads complete exact selected bank frames only",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"vocal-pitch-discovery-")),client=new PGlite(),database=drizzle(client);
 process.env.NODE_ENV="test";process.env.WAVEYARD_STORAGE_DIR=join(dir,"storage");
 const key="__waveyardVocalPitchDiscoveryTestDB";(globalThis as any)[key]=database;
 // Only substitute disposable database transport; real route+service+owner checks run.
 const hooks=registerHooks({resolve(specifier,context,next){return specifier==="@workspace/db"?{url:"data:text/javascript,export const db=globalThis."+key+",pool=undefined",shortCircuit:true}:next(specifier,context);}});
 try{
  await applyDesktopMigrationsToPGlite(client);
  const route=await import(new URL("../../../../../../artifacts/api-server/src/imported/library/vocal-pitch-discovery/route.ts",import.meta.url).href);
  const sourceFrames=44100*45,expected=expectedDiscoveryVocalPitchFrames(sourceFrames)!;
  // Deterministic local DSP diagnostic, not songs nor semantic vocal ground truth.
  const pcm=new Float32Array(22050*45);for(let i=0;i<pcm.length;i++)if(i<22050*30)pcm[i]=.15*Math.sin(2*Math.PI*440*i/22050);
  const frames=normaliseVocalPitchFrames(detectVocalPitchFrames(pcm),45000)!;
  assert.equal(frames.length,expected);const voiced=frames.filter(f=>f.voiced&&f.confidence>=.75).length;assert.ok(voiced>0&&voiced<frames.length);
  const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
  const [project]=await database.insert(projects).values({ownerId:LOCAL_OWNER_ID,title:"Generated exact analysis metadata",kind:"library"}).returning();
  const [source]=await database.insert(sourceAssets).values({projectId:project.id,originalFilename:"generated.wav",storageKey:"generated/source.wav",mimeType:"audio/wav",checksumSha256:sha("source"),durationSeconds:45,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:44+sourceFrames*4}).returning();
  const [track]=await database.insert(tracks).values({ownerId:LOCAL_OWNER_ID,projectId:project.id,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,title:"Generated source",durationSeconds:45}).returning();
  // Profile reads metadata and normalized DSP rows; stored audio is not requested.
  async function bank(createdAt:Date){
   const [job]=await database.insert(processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:"complete",stage:"complete",model:"deep_4s",idempotencyKey:randomUUID(),requestedDevice:"cpu",completedAt:createdAt}).returning();
   const lanes=await database.insert(stemAssets).values(["vocals","drums","bass","other"].map(role=>({projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType:role,engine:"demucs",model:"deep_4s",modelVersion:"generated-fixture",storageKey:"generated/"+job.id+"/"+role+".wav",checksumSha256:sha(role),durationSeconds:45,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:44+sourceFrames*4,createdAt}))).returning();
   return {job,vocal:lanes.find(r=>r.stemType==="vocals")!,other:lanes.find(r=>r.stemType==="other")!};
  }
  const current=await bank(new Date("2025-01-02")),historical=await bank(new Date("2025-01-01"));
  const [analysis]=await database.insert(vocalAnalyses).values({projectId:project.id,sourceAssetId:source.id,stemAssetId:current.vocal.id,sourceChecksumSha256:source.checksumSha256!,stemChecksumSha256:current.vocal.checksumSha256,status:"complete",stage:"complete",analysisEngine:LOCAL_VOCAL_ANALYSIS_ENGINE,analysisEngineVersion:LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION,idempotencyKey:randomUUID(),analyzedAt:new Date(),completedAt:new Date()}).returning();
  for(let i=0;i<frames.length;i+=500)await database.insert(vocalPitchFrames).values(frames.slice(i,i+500).map((f,j)=>({vocalAnalysisId:analysis.id,frameIndex:i+j,...f})));
  const target={trackId:track.id,sourceId:source.id,sourceChecksumSha256:source.checksumSha256!,stemAssetId:current.vocal.id,stemChecksumSha256:current.vocal.checksumSha256,separationJobId:current.job.id,frames:sourceFrames};
  const request=async(body:unknown,raw=false)=>{const response=await route.POST(new Request("http://localhost/api/library/vocal-pitch-discovery",{method:"POST",headers:{"content-type":"application/json"},body:raw?String(body):JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
  const actual=await request([target]);assert.equal(actual.status,200);assert.equal(actual.body.profiles.length,1);
  const profile=actual.body.profiles[0];assert.deepEqual(profile,{target,evidence:{role:"vocals",sourceId:source.id,sourceChecksumSha256:source.checksumSha256,stemAssetId:current.vocal.id,stemChecksumSha256:current.vocal.checksumSha256,separationJobId:current.job.id,analysisId:analysis.id,frames:sourceFrames,frameCount:expected,voicedFrames:voiced,analysisEngine:LOCAL_VOCAL_ANALYSIS_ENGINE,analysisEngineVersion:LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION}});
  const absent=async(t=target)=>assert.deepEqual(await request([t]),{status:200,body:{profiles:[]}});
  await absent({...target,stemAssetId:current.other.id});await absent({...target,stemAssetId:historical.vocal.id});
  await database.update(tracks).set({ownerId:randomUUID()}).where(eq(tracks.id,track.id));await absent();await database.update(tracks).set({ownerId:LOCAL_OWNER_ID}).where(eq(tracks.id,track.id));
  await database.update(sourceAssets).set({checksumSha256:sha("stale")}).where(eq(sourceAssets.id,source.id));await absent();await absent({...target,sourceChecksumSha256:sha("stale")});await database.update(sourceAssets).set({checksumSha256:source.checksumSha256}).where(eq(sourceAssets.id,source.id));
  await database.update(stemAssets).set({checksumSha256:sha("stale stem")}).where(eq(stemAssets.id,current.vocal.id));await absent();await database.update(stemAssets).set({checksumSha256:current.vocal.checksumSha256}).where(eq(stemAssets.id,current.vocal.id));
  await database.update(processingJobs).set({status:"failed"}).where(eq(processingJobs.id,current.job.id));await absent();await database.update(processingJobs).set({status:"complete"}).where(eq(processingJobs.id,current.job.id));
  await database.update(vocalAnalyses).set({analysisEngineVersion:"old"}).where(eq(vocalAnalyses.id,analysis.id));await absent();await database.update(vocalAnalyses).set({analysisEngineVersion:LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION}).where(eq(vocalAnalyses.id,analysis.id));
  const last=frames.length-1;await database.delete(vocalPitchFrames).where(and(eq(vocalPitchFrames.vocalAnalysisId,analysis.id),eq(vocalPitchFrames.frameIndex,last)));await absent();await database.insert(vocalPitchFrames).values({vocalAnalysisId:analysis.id,frameIndex:last,...frames[last]!});
  const query=client.query.bind(client);let changed=false;
  (client as any).query=async (statement:string,...args:any[])=>{const r=await (query as any)(statement,...args);if(!changed&&typeof statement==="string"&&statement.includes("bool_and(")&&statement.includes("vocal_pitch_frames")){changed=true;await (query as any)("update stem_assets set created_at='2025-01-03T00:00:00Z' where separation_job_id=$1",[historical.job.id]);}return r;};
  try{await absent();assert.ok(changed);}finally{(client as any).query=query;}
  assert.equal((await request({})).status,400);assert.equal((await request([{trackId:"no",stemAssetId:"no"}])).status,400);assert.equal((await request(Array.from({length:65},()=>target))).status,400);assert.equal((await request("x".repeat(65537),true)).status,413);
 }finally{hooks.deregister();delete (globalThis as any)[key];await client.close();await rm(dir,{recursive:true,force:true});}
});
