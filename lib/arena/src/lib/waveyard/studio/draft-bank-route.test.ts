import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {eq,inArray} from "drizzle-orm";
import {fixture} from "../worker-local/separation-fixtures";
import {encodeWav16} from "../mixer/synth";
import {getStorage,privateObjectKey} from "../storage";
import {createPersistedClipTempoMap} from "./local-tempo-map";
import {buildVersionSnapshot} from "../remix-versioning";
import {parseExportSnapshot} from "../worker-local/export";
import {sourceAssets,stemAssets,processingJobs,remixSessions,remixTracks,remixClips,remixVersions} from "@workspace/db/waveyardSchema";

test("actual fitted-vocal transaction accepts complete Deep six backing for analysis, rejects missing role and stale witness",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"waveyard-draft-bank-test-")),file=join(dir,"silence.wav"),frames=44100*12;
 const wav=encodeWav16(new Float32Array(frames*2),44100);
 await writeFile(file,wav);
 const f=await fixture({model:"deep_6s",sourceWavPath:file});
 try{
  const basePath="../../../../../../artifacts/api-server/src/imported/remixes/[id]/clips/batch-edit/";
  const {refineFittedVocal}=await import(new URL(basePath+"refine-fitted-vocal.ts",import.meta.url).href);
  const {issueDraftSuggestionReceipt}=await import(new URL(basePath+"draft-suggestion-receipt.ts",import.meta.url).href);
  const {draftBankReceiptScope}=await import(new URL(basePath+"draft-bank-evidence.ts",import.meta.url).href);
  const db=f.database,projectId=f.project.id;
  const {id:_,createdAt:__,updatedAt:___,...src}=f.source as typeof f.source & {updatedAt?:Date};
  const [donor]=await db.insert(sourceAssets).values({...src,storageKey:privateObjectKey(projectId,"source","wav"),originalFilename:"donor-fixture.wav"}).returning();
  const [donorJob]=await db.insert(processingJobs).values({projectId,sourceAssetId:donor.id,type:"separation",status:"complete",stage:"complete",model:"deep_4s",requestedDevice:"cpu",idempotencyKey:randomUUID()}).returning();
  await db.update(processingJobs).set({status:"complete",stage:"complete"}).where(eq(processingJobs.id,f.job.id));
  const roles=["vocals","drums","bass","other","guitar","piano"];
  const makeBank=async(sourceId:string,jobId:string,model:string,names:string[])=>{
   const rows=[];
   for(const stemType of names){
    const storageKey=privateObjectKey(projectId,"stem","wav");
    await getStorage().putFile(storageKey,file,"audio/wav");
    rows.push({projectId,sourceAssetId:sourceId,separationJobId:jobId,stemType,engine:"demucs",model,modelVersion:"fixture",storageKey,checksumSha256:createHash("sha256").update(wav).digest("hex"),durationSeconds:12,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:wav.length});
   }
   return db.insert(stemAssets).values(rows).returning();
  };
  const lead=await makeBank(f.source.id,f.job.id,"deep_6s",roles),incoming=await makeBank(donor.id,donorJob.id,"deep_4s",roles.slice(0,4));
  const vocal=incoming.find(s=>s.stemType==="vocals")!,donorDrum=incoming.find(s=>s.stemType==="drums")!;
  const [remix]=await db.insert(remixSessions).values({projectId,ownerId:f.project.ownerId,name:"Deep Draft",tempoBpm:120}).returning();
  const selected=[vocal,...lead.filter(s=>s.stemType!=="vocals")];
  const tracks=await db.insert(remixTracks).values(selected.map((s,i)=>({remixSessionId:remix.id,stemAssetId:s.id,name:s.stemType,sortOrder:i}))).returning();
  const clips=await db.insert(remixClips).values(tracks.map((t,i)=>({remixTrackId:t.id,stemAssetId:t.stemAssetId!,timelineStartMs:i===0?1000:0,durationMs:i===0?8000:12000,tempoSyncEnabled:true,pitchShiftSemitones:0}))).returning();
  const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
  const maps=clips.map((c,i)=>{
   const stem=selected[i]!,source=i===0?donor:f.source;
   const map=createPersistedClipTempoMap({clipId:c.id,remixTrackId:c.remixTrackId,stemAssetId:stem.id,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256,sourceOffsetMs:0,timelineStartMs:c.timelineStartMs,durationMs:c.durationMs,sessionTempoBpm:120,baseStretchRatio:1,map:{points:[{sourceMs:0,outputMs:0},{sourceMs:c.durationMs/2,outputMs:c.durationMs/2},{sourceMs:c.durationMs,outputMs:c.durationMs}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,preparedRole:{sourceFrames:frames,preparedFrames:frames,timelineStartFrame:Math.round(c.timelineStartMs*44.1),clipFrames:Math.round(c.durationMs*44.1),pitchSemitones:0,taper:i===0,...(i===0?{draftSlice:{startFrame:44100,parentClipFrames:frames}}:{})}}});
   assert(map);return map;
  });
  const saved={...buildVersionSnapshot({remix,tracks,clips,automation:[]}),mashupPlan:{clipTimingMaps:maps}};
  const [latest]=await db.insert(remixVersions).values({remixSessionId:remix.id,createdById:f.project.ownerId,name:"Deep draft",snapshot:JSON.stringify(saved)}).returning();
  const invoke=(body:Record<string,unknown>)=>db.transaction<Response>(tx=>refineFittedVocal(tx,remix,f.project.ownerId,[clips[0]!.id],{timelineDeltaMs:80,...body}));
  const noEvidence=await invoke({operation:"refine-suggest"});assert.equal(noEvidence.status,422);assert.match((await noEvidence.json()).error,/independent rhythmic evidence/i);
  // Preflight accepted the full five-role backing but a silent, short source
  // must not generate a fake musical correction or a receipt.
  const piano=lead.find(s=>s.stemType==="piano")!;
  await db.update(stemAssets).set({modelVersion:"wrong-bank"}).where(eq(stemAssets.id,piano.id));
  const wrong=await invoke({operation:"refine-suggest"});assert.equal(wrong.status,422);assert.match((await wrong.json()).error,/complete source separation banks/i);
  await db.update(stemAssets).set({modelVersion:"fixture",stemType:"unknown-role"}).where(eq(stemAssets.id,piano.id));
  const missing=await invoke({operation:"refine-suggest"});assert.equal(missing.status,422);assert.match((await missing.json()).error,/complete source separation banks/i);
  await db.update(stemAssets).set({stemType:"piano"}).where(eq(stemAssets.id,piano.id));

  // Issue a test-only receipt for a controlled proposed delta. Exercise
  // production preview/apply, not the acoustic claim (silence abstained).
  const byId=<T extends {id:string}>(a:T[])=>[...a].sort((x,y)=>x.id.localeCompare(y.id));
  const actualTracks=await db.select().from(remixTracks).where(eq(remixTracks.remixSessionId,remix.id));
  const actualClips=await db.select().from(remixClips).where(inArray(remixClips.remixTrackId,actualTracks.map(t=>t.id)));
  const selectedStems=await db.select().from(stemAssets).where(inArray(stemAssets.id,selected.map(s=>s.id)));
  const sources=await db.select().from(sourceAssets).where(inArray(sourceAssets.id,[f.source.id,donor.id]));
  const jobs=await db.select().from(processingJobs).where(inArray(processingJobs.id,[f.job.id,donorJob.id]));
  const allStems=await db.select().from(stemAssets).where(inArray(stemAssets.separationJobId,[f.job.id,donorJob.id]));
  const base=createHash("sha256").update(JSON.stringify({userId:f.project.ownerId,remix,latest:{id:latest.id,snapshot:latest.snapshot},tracks:byId(actualTracks),clips:byId(actualClips),stems:byId(selectedStems),sources:byId(sources),clipId:clips[0]!.id})).digest("hex");
  const rows=Array.from({length:2},()=>({n:10,eligible:10,beforeMeanMs:35,afterMeanMs:5,beforeP90Ms:40,afterP90Ms:8}));
  const evidence={leadWitness:"raw-spectral" as const,donorWitness:"raw-spectral" as const,proof:{beats:rows,sourceAttacks:rows,preparedAttacks:rows}};
  const scope=draftBankReceiptScope(base,jobs,allStems);
  const receipt=issueDraftSuggestionReceipt(scope,80,-30,evidence);
  assert(receipt);
  const preview=await invoke({operation:"refine-preview",timelineDeltaMs:50,suggestionReceipt:receipt});assert.equal(preview.status,200,await preview.clone().text());
  const proposal=await preview.json();
  await db.update(stemAssets).set({checksumSha256:"f".repeat(64)}).where(eq(stemAssets.id,donorDrum.id));
  const stale=await invoke({operation:"refine-apply",timelineDeltaMs:50,suggestionReceipt:receipt,fingerprint:proposal.fingerprint,approved:true});
  assert.equal(stale.status,409);assert.equal((await stale.json()).code,"REFINEMENT_SUGGESTION_STALE");
  const [still]=await db.select().from(remixSessions).where(eq(remixSessions.id,remix.id));assert.equal(still.version,remix.version);
  await db.update(stemAssets).set({checksumSha256:donorDrum.checksumSha256}).where(eq(stemAssets.id,donorDrum.id));
  const applied=await invoke({operation:"refine-apply",timelineDeltaMs:50,suggestionReceipt:receipt,fingerprint:proposal.fingerprint,approved:true,evidence:{leadWitness:"forged-client-claim"}});assert.equal(applied.status,200,await applied.clone().text());
  const result=await applied.json(),[version]=await db.select().from(remixVersions).where(eq(remixVersions.id,result.refinedVersionId));
  const savedRefinement=JSON.parse(version.snapshot);
  assert.deepEqual(savedRefinement.mashupPlan.draftRefinement.acceptedSuggestion,{kind:"explicitly-approved-rhythmic-cleanup-v2",roughDeltaMs:80,correctionMs:-30,suggestedDeltaMs:50,evidenceScope:scope,evidence});
  const exportSnapshot=parseExportSnapshot(version.snapshot);
  assert.equal(exportSnapshot.tracks.length,6);
  assert.equal(exportSnapshot.tracks[0]!.clips[0]!.timelineStartMs,1050);
  assert.equal(exportSnapshot.tracks[0]!.clips[0]!.localTempoMap?.preparedRole?.draftSlice?.startFrame,44100);
  assert.equal(exportSnapshot.tracks[0]!.clips[0]!.localTempoMap?.preparedRole?.clipFrames,44100*8);
  for(const t of exportSnapshot.tracks.slice(1)){assert.equal(t.clips[0]!.timelineStartMs,0);assert.equal(t.clips[0]!.durationMs,12000);}
 }finally{await f.close();await rm(dir,{recursive:true,force:true});}
});
