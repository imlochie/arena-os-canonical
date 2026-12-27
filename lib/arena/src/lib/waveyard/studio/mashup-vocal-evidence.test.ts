import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {eq,and} from "drizzle-orm";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {projects,sourceAssets,processingJobs,stemAssets,vocalAnalyses,vocalPitchFrames} from "@workspace/db/waveyardSchema";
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
