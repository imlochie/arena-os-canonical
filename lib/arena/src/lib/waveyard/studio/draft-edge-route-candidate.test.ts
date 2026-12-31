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

test("generated draft exposed-edge full route refuses signed automatic, warns manual and binds deliberate apply",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"waveyard-draft-bank-test-")),file=join(dir,"silence.wav"),frames=44100*12;
 const wav=encodeWav16(new Float32Array(frames*2),44100);
 await writeFile(file,wav);
 const vocalPcm=new Float32Array(frames*2);
 for(const [left,right] of [[-102,-35],[35,102]]){
  for(let f=44100+Math.round(44.1*left!);f<44100+Math.round(44.1*right!);f++){
   const x=.2*Math.sin(2*Math.PI*181*f/44100);vocalPcm[f*2]=vocalPcm[f*2+1]=x;
  }
 }
 const vocalWav=encodeWav16(vocalPcm,44100),vocalFile=join(dir,"two-sided-diagnostic.wav");await writeFile(vocalFile,vocalWav);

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
    const marked=model==="deep_4s"&&stemType==="vocals",actualWav=marked?vocalWav:wav;await getStorage().putFile(storageKey,marked?vocalFile:file,"audio/wav");
    rows.push({projectId,sourceAssetId:sourceId,separationJobId:jobId,stemType,engine:"demucs",model,modelVersion:"fixture",storageKey,checksumSha256:createHash("sha256").update(actualWav).digest("hex"),durationSeconds:12,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:actualWav.length});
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
  const noEvidence=await invoke({operation:"refine-suggest"});assert.equal(noEvidence.status,422);assert.match((await noEvidence.json()).error,/verified quiet, untransposed fitted slice/i);
  // Test-only signed scope on real current persisted bytes; automatic must
  // reject the unsafe exposed boundary even when receipt is otherwise valid.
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
  const signedPreview=await invoke({operation:"refine-preview",timelineDeltaMs:50,suggestionReceipt:receipt});assert.equal(signedPreview.status,422);assert.match((await signedPreview.json()).error,/unverified required context/i);
  const signedApply=await invoke({operation:"refine-apply",timelineDeltaMs:50,suggestionReceipt:receipt,fingerprint:"0".repeat(64),approved:true});assert.equal(signedApply.status,422);
  const preview=await invoke({operation:"refine-preview",timelineDeltaMs:50});assert.equal(preview.status,200,await preview.clone().text());
  const proposal=await preview.json();assert.equal(proposal.edgeContextWarning,"nearby-vocal-activity");
  // Exact pre-change fingerprint omits only the newly required warning.
  const preWarningFingerprint=createHash("sha256").update(JSON.stringify({remix,latest:{id:latest.id,snapshot:latest.snapshot},tracks:byId(actualTracks),clips:byId(actualClips),stems:byId(selectedStems),sources:byId(sources),delta:50,clipId:clips[0]!.id})).digest("hex");
  assert.notEqual(proposal.fingerprint,preWarningFingerprint);
  assert.equal(proposal.fingerprint,createHash("sha256").update(JSON.stringify({remix,latest:{id:latest.id,snapshot:latest.snapshot},tracks:byId(actualTracks),clips:byId(actualClips),stems:byId(selectedStems),sources:byId(sources),delta:50,clipId:clips[0]!.id,edgeContextWarning:"nearby-vocal-activity"})).digest("hex"));
  const stale=await invoke({operation:"refine-apply",timelineDeltaMs:50,fingerprint:preWarningFingerprint,approved:true});
  assert.equal(stale.status,409);assert.equal((await stale.json()).code,"REFINEMENT_PREVIEW_STALE");
  const notApproved=await invoke({operation:"refine-apply",timelineDeltaMs:50,fingerprint:proposal.fingerprint,approved:false});assert.equal(notApproved.status,409);
  const [still]=await db.select().from(remixSessions).where(eq(remixSessions.id,remix.id));assert.equal(still.version,remix.version);
  const applied=await invoke({operation:"refine-apply",timelineDeltaMs:50,fingerprint:proposal.fingerprint,approved:true});assert.equal(applied.status,200,await applied.clone().text());
  const result=await applied.json(),[version]=await db.select().from(remixVersions).where(eq(remixVersions.id,result.refinedVersionId));
  const savedRefinement=JSON.parse(version.snapshot);
  assert.equal(savedRefinement.mashupPlan.draftRefinement.edgeContextWarning,"nearby-vocal-activity");
  assert.equal(savedRefinement.mashupPlan.draftRefinement.acceptedSuggestion,undefined);
  const exportSnapshot=parseExportSnapshot(version.snapshot);
  assert.equal(exportSnapshot.tracks.length,6);
  assert.equal(exportSnapshot.tracks[0]!.clips[0]!.timelineStartMs,1050);
  assert.equal(exportSnapshot.tracks[0]!.clips[0]!.localTempoMap?.preparedRole?.draftSlice?.startFrame,44100);
  assert.equal(exportSnapshot.tracks[0]!.clips[0]!.localTempoMap?.preparedRole?.clipFrames,44100*8);
  for(const t of exportSnapshot.tracks.slice(1)){assert.equal(t.clips[0]!.timelineStartMs,0);assert.equal(t.clips[0]!.durationMs,12000);}
 }finally{await f.close();await rm(dir,{recursive:true,force:true});}
});
