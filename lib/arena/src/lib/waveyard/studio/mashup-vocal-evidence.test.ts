import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {eq,and} from "drizzle-orm";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {projects,sourceAssets,processingJobs,stemAssets,vocalAnalyses,vocalPitchFrames,vocalPhrases} from "@workspace/db/waveyardSchema";
import {applyDesktopMigrationsToPGlite} from "../worker-local/pglite-migrations.test-helper";
import {loadSourceProfile} from "./mashup-sources";
import {DESKTOP_STEM_ANALYSIS_ENGINE,DESKTOP_VOCAL_ANALYSIS_ENGINE_VERSION} from "../types/analysis-provenance";

test("checksum-current vocal pitch survives rounded catalogue duration, but not invalid timestamps or stale stem",async()=>{
  const client=new PGlite();
  try {
    await applyDesktopMigrationsToPGlite(client,join(fileURLToPath(new URL("../../../../",import.meta.url)),"desktop-migrations"));
    const db=drizzle(client);
    const [project]=await db.insert(projects).values({ownerId:randomUUID(),title:"Rounded duration test"}).returning();
    const [source]=await db.insert(sourceAssets).values({projectId:project!.id,originalFilename:"rounded.wav",mimeType:"audio/wav",storageKey:"rounded.wav",checksumSha256:"a".repeat(64),durationSeconds:120,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:120*44100*4}).returning();
    const [job]=await db.insert(processingJobs).values({projectId:project!.id,sourceAssetId:source!.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:randomUUID(),model:"demucs",requestedDevice:"cpu",completedAt:new Date()}).returning();
    const [stem]=await db.insert(stemAssets).values({projectId:project!.id,sourceAssetId:source!.id,separationJobId:job!.id,stemType:"vocals",engine:"demucs",model:"htdemucs",modelVersion:"v4",storageKey:"vocals.wav",checksumSha256:"b".repeat(64),durationSeconds:120,sampleRate:44100,channels:2,codec:"wav",format:"wav",fileSizeBytes:120*44100*4}).returning();
    const [analysis]=await db.insert(vocalAnalyses).values({projectId:project!.id,sourceAssetId:source!.id,stemAssetId:stem!.id,status:"complete",stage:"complete",idempotencyKey:randomUUID(),analysisEngine:DESKTOP_STEM_ANALYSIS_ENGINE,analysisEngineVersion:DESKTOP_VOCAL_ANALYSIS_ENGINE_VERSION,sourceChecksumSha256:source!.checksumSha256,stemChecksumSha256:stem!.checksumSha256,completedAt:new Date()}).returning();
    await db.insert(vocalPitchFrames).values([0,30,120_200].map((timestampMs,frameIndex)=>({vocalAnalysisId:analysis!.id,frameIndex,timestampMs,frequencyHz:261.625565,midiFloat:60,nearestMidiNote:60,confidence:.95,voiced:true})));
    const load=()=>loadSourceProfile(project!.id,source!.id,"vocals",db);
    const profile=await load();
    assert.deepEqual(profile?.vocalPitchFrames?.map(f=>f.timestampMs),[0,30,120_200]);
    const ev=profile?.evidence?.features.vocalPitchFrames;
    assert.equal(ev?.status,"measured");
    if(ev?.status==="measured"){assert.equal(ev.provenance.subject,"separated-stem");assert.equal(ev.provenance.stemChecksumSha256,stem!.checksumSha256);}
    const final=and(eq(vocalPitchFrames.vocalAnalysisId,analysis!.id),eq(vocalPitchFrames.frameIndex,2));
    await db.update(vocalPitchFrames).set({timestampMs:120_501}).where(final);
    assert.equal((await load())?.evidence?.features.vocalPitchFrames.status,"unavailable");
    await db.update(vocalPitchFrames).set({timestampMs:120_200}).where(final);
    await db.update(vocalAnalyses).set({stemChecksumSha256:"c".repeat(64)}).where(eq(vocalAnalyses.id,analysis!.id));
    assert.equal((await load())?.evidence?.features.vocalPitchFrames.status,"unavailable");
  } finally {await client.close();}
});

test("exact selected older vocal analysis wins over a later unrelated bank and never recycles it",async()=>{
  const client=new PGlite();
  try {
    await applyDesktopMigrationsToPGlite(client,join(fileURLToPath(new URL("../../../../",import.meta.url)),"desktop-migrations"));
    const db=drizzle(client);
    const [project]=await db.insert(projects).values({ownerId:randomUUID(),title:"Selected vocal provenance test"}).returning();
    const sourceHash="a".repeat(64);
    const [source]=await db.insert(sourceAssets).values({projectId:project!.id,originalFilename:"selected.wav",mimeType:"audio/wav",storageKey:"selected.wav",checksumSha256:sourceHash,durationSeconds:32,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:32*44100*4}).returning();
    const seed=async(stemHash:string,at:Date,good:boolean,startMs:number)=>{
      const [job]=await db.insert(processingJobs).values({projectId:project!.id,sourceAssetId:source!.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:randomUUID(),model:"demucs",requestedDevice:"cpu",metadata:JSON.stringify({sourceChecksumSha256:good?sourceHash:"f".repeat(64)}),createdAt:at,completedAt:at}).returning();
      const [stem]=await db.insert(stemAssets).values({projectId:project!.id,sourceAssetId:source!.id,separationJobId:job!.id,stemType:"vocals",engine:"demucs",model:"htdemucs",modelVersion:"v4",storageKey:randomUUID(),checksumSha256:stemHash,durationSeconds:32,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:32*44100*4,createdAt:at}).returning();
      const [analysis]=await db.insert(vocalAnalyses).values({projectId:project!.id,sourceAssetId:source!.id,stemAssetId:stem!.id,status:"complete",stage:"complete",idempotencyKey:randomUUID(),analysisEngine:DESKTOP_STEM_ANALYSIS_ENGINE,analysisEngineVersion:DESKTOP_VOCAL_ANALYSIS_ENGINE_VERSION,sourceChecksumSha256:sourceHash,stemChecksumSha256:stemHash,completedAt:at}).returning();
      await db.insert(vocalPhrases).values({vocalAnalysisId:analysis!.id,phraseIndex:0,startMs,endMs:startMs+500,confidence:.95});
      return {job:job!,stem:stem!,analysis:analysis!,selected:{id:stem!.id,checksumSha256:stemHash,separationJobId:job!.id}};
    };
    const old=await seed("b".repeat(64),new Date(1000),true,250);
    const latest=await seed("c".repeat(64),new Date(2000),true,1750);
    const stale=await seed("d".repeat(64),new Date(3000),false,4000);
    const load=(pick:typeof old|null,jobId=pick?.job.id)=>loadSourceProfile(project!.id,source!.id,"vocals",db,{selectedVocalStem:pick?.selected??null,separationJobId:jobId});
    const chosen=await load(old);assert.deepEqual(chosen?.vocalPhrases?.map(p=>p.startMs),[250]);
    const selectedFeature=chosen?.evidence?.features.vocalPhrases;
    assert.ok(selectedFeature?.status==="measured");
    assert.equal(selectedFeature.provenance.stemAssetId,old.stem.id);
    assert.equal(selectedFeature.provenance.analysisId,old.analysis.id);
    assert.equal((await load(latest))?.vocalPhrases?.[0]?.startMs,1750);
    for(const invalid of [await load(stale),await load(old,latest.job.id),await load(null)]){
      assert.equal(invalid?.evidence?.features.vocalPhrases.status,"unavailable");
      assert.deepEqual(invalid?.vocalPhrases,[]);
      assert.equal(invalid?.vocalPitchFrames,undefined);
    }
    // Replaced source identity invalidates the selected voice even if an old
    // analysis could otherwise look current by its stem ID.
    await db.update(sourceAssets).set({checksumSha256:"e".repeat(64)}).where(eq(sourceAssets.id,source!.id));
    assert.equal((await load(old))?.evidence?.features.vocalPhrases.status,"unavailable");
  } finally {await client.close();}
});
