import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {eq,inArray} from "drizzle-orm";
import {registerHooks} from "node:module";
import {LOCAL_OWNER_ID} from "@workspace/db/schema";
import {arenaOwners,arenaDevices,webauthnCredentials,authenticatedSessions} from "@workspace/db/identitySchema";
import {drizzle} from "drizzle-orm/pglite";
import {fixture} from "../worker-local/separation-fixtures";
import {encodeWav16} from "../mixer/synth";
import {getStorage,privateObjectKey} from "../storage";
import {createPersistedClipTempoMap} from "./local-tempo-map";
import {buildVersionSnapshot} from "../remix-versioning";
import {sourceAssets,stemAssets,processingJobs,remixSessions,remixTracks,remixClips,remixVersions,projects,vocalDraftPreferences} from "@workspace/db/waveyardSchema";

test("owner-only checked vocal comparison stores explicit preference without altering any arrangement or export geometry",async()=>{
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
  const queries:string[]=[],db=drizzle(f.client,{logger:{logQuery(query){queries.push(query);}}}) as unknown as typeof f.database,projectId=f.project.id;
  await db.update(projects).set({ownerId:LOCAL_OWNER_ID}).where(eq(projects.id,projectId));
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
  const [remix]=await db.insert(remixSessions).values({projectId,ownerId:LOCAL_OWNER_ID,name:"Deep Draft",tempoBpm:120}).returning();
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
  const [latest]=await db.insert(remixVersions).values({remixSessionId:remix.id,createdById:LOCAL_OWNER_ID,name:"Deep draft",snapshot:JSON.stringify(saved)}).returning();

  const key="__waveyardDraftPreferenceDb",globals=globalThis as unknown as Record<string,unknown>,oldEnv={NODE_ENV:process.env.NODE_ENV,ARENA_DESKTOP_MODE:process.env.ARENA_DESKTOP_MODE,PORT:process.env.PORT};
  globals[key]=db;process.env.NODE_ENV="test";process.env.ARENA_DESKTOP_MODE="1";process.env.PORT="4719";
  const hooks=registerHooks({resolve(specifier,context,next){return specifier==="@workspace/db"?{url:"data:text/javascript,export const db=globalThis."+key,shortCircuit:true}:next(specifier,context);}});
  try{
   const apiPath="../../../../../../artifacts/api-server/src/imported/remixes/[id]/";
   const route=await import(new URL(apiPath+"vocal-draft-preferences/route.ts",import.meta.url).href);
   const batch=await import(new URL(apiPath+"clips/batch-edit/route.ts",import.meta.url).href);
   const context={params:Promise.resolve({id:remix.id})},base="http://127.0.0.1:4719/api/remixes/"+remix.id+"/vocal-draft-preferences";
   const req=(method:string,body?:unknown,suffix="")=>new Request(base+suffix,{method,headers:{"host":"127.0.0.1:4719",...(body===undefined?{}:{"Content-Type":"application/json"})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   const preview=await batch.POST(req("POST",{operation:"refine-preview",clipIds:[clips[0]!.id],expectedVersion:remix.version,timelineDeltaMs:50}),context);
   assert.equal(preview.status,200,await preview.clone().text());const proposal=await preview.json();
   const originalSnapshot=async()=>JSON.stringify({
    remix:await db.select().from(remixSessions).where(eq(remixSessions.id,remix.id)),
    tracks:await db.select().from(remixTracks).where(eq(remixTracks.remixSessionId,remix.id)),
    clips:await db.select().from(remixClips).where(inArray(remixClips.remixTrackId,tracks.map(t=>t.id))),
    versions:await db.select().from(remixVersions).where(eq(remixVersions.remixSessionId,remix.id)),
   });
   const original=await originalSnapshot();
   assert.deepEqual((await (await route.GET(req("GET"),context)).json()).preferences,[]);
   const body={expectedVersion:remix.version,clipId:clips[0]!.id,timelineDeltaMs:50,fingerprint:proposal.fingerprint,auditionStartMs:750,originalAuditionStartMs:750,offsetAuditionStartMs:750,preference:"original",reason:"breathing-phrasing"};
   for(const invalid of [{...body,offsetAuditionStartMs:751},{...body,reason:"lyrics: free text"},{...body,preference:"apply"},{...body,sourceChecksumSha256:"forged"},{...body,originalAuditionStartMs:undefined}]){
    assert.equal((await route.POST(req("POST",invalid),context)).status,400);
   }
   assert.equal((await route.POST(req("POST",{...body,fingerprint:"0".repeat(64)}),context)).status,409);
   assert.equal((await route.POST(req("POST",{...body,expectedVersion:remix.version+1}),context)).status,409);
   assert.equal((await route.POST(req("POST",{...body,auditionStartMs:10000,originalAuditionStartMs:10000,offsetAuditionStartMs:10000}),context)).status,400);
   // The original ends at 9000ms; the offset extends to 9050ms.
   assert.equal((await route.POST(req("POST",{...body,auditionStartMs:9025,originalAuditionStartMs:9025,offsetAuditionStartMs:9025}),context)).status,400);
   await db.update(remixSessions).set({loopStartMs:0,loopEndMs:500}).where(eq(remixSessions.id,remix.id));
   const loopPreview=await batch.POST(req("POST",{operation:"refine-preview",clipIds:[clips[0]!.id],expectedVersion:remix.version,timelineDeltaMs:50}),context);
   assert.equal(loopPreview.status,200);
   assert.equal((await route.POST(req("POST",{...body,fingerprint:(await loopPreview.json()).fingerprint,auditionStartMs:100,originalAuditionStartMs:100,offsetAuditionStartMs:100}),context)).status,400);
   await db.update(remixSessions).set({loopEndMs:null}).where(eq(remixSessions.id,remix.id));

   await db.update(stemAssets).set({checksumSha256:"9".repeat(64)}).where(eq(stemAssets.id,vocal.id));
   assert.equal((await route.POST(req("POST",body),context)).status,422,"stale current vocal checksum refused");
   await db.update(stemAssets).set({checksumSha256:vocal.checksumSha256}).where(eq(stemAssets.id,vocal.id));
   await db.update(remixTracks).set({muted:true}).where(eq(remixTracks.id,tracks[0]!.id));
   const mutedPreview=await batch.POST(req("POST",{operation:"refine-preview",clipIds:[clips[0]!.id],expectedVersion:remix.version,timelineDeltaMs:50}),context);
   assert.equal(mutedPreview.status,200);
   const muted=await route.POST(req("POST",{...body,fingerprint:(await mutedPreview.json()).fingerprint}),context);
   assert.equal(muted.status,422);assert.equal((await muted.json()).code,"DRAFT_PREFERENCE_INAUDIBLE");
   await db.update(remixTracks).set({muted:false}).where(eq(remixTracks.id,tracks[0]!.id));


   const [foreign]=await db.insert(projects).values({ownerId:randomUUID(),title:"Foreign"}).returning();
   const [foreignRemix]=await db.insert(remixSessions).values({projectId:foreign.id,ownerId:foreign.ownerId,name:"Foreign"}).returning();
   const foreignContext={params:Promise.resolve({id:foreignRemix.id})};
   assert.equal((await route.GET(req("GET"),foreignContext)).status,404);
   assert.equal((await route.POST(req("POST",body),foreignContext)).status,404);
   assert.equal((await route.DELETE(req("DELETE",undefined,"?id="+randomUUID()),foreignContext)).status,404);
   // A real original-source identity mutation that begins before the
   // feedback transaction must not approve the old fingerprint. PGlite
   // serializes its connection; exact emitted row locks are also asserted.
   let sourceLocked!:()=>void,releaseSource!:()=>void;
   const enteredSource=new Promise<void>(resolve=>{sourceLocked=resolve;}),release=new Promise<void>(resolve=>{releaseSource=resolve;});
   const mutation=db.transaction(async tx=>{
    await tx.select().from(sourceAssets).where(eq(sourceAssets.id,donor.id)).for("update");
    await tx.update(sourceAssets).set({checksumSha256:"8".repeat(64)}).where(eq(sourceAssets.id,donor.id));
    sourceLocked();await release;
   });
   await enteredSource;const raced=route.POST(req("POST",body),context);releaseSource();await mutation;
   assert.equal((await raced).status,422,"old comparison refused after original-source mutation");
   await db.update(sourceAssets).set({checksumSha256:donor.checksumSha256}).where(eq(sourceAssets.id,donor.id));
   queries.length=0;
   const first=await route.POST(req("POST",body),context);assert.equal(first.status,200,await first.clone().text());
   const projectLock=queries.findIndex(x=>/from "wy_projects".*for share/i.test(x));
   const remixLock=queries.findIndex(x=>/from "remix_sessions".*for update/i.test(x));
   const sourceLock=queries.findIndex(x=>/from "source_assets".*order by.*for share/i.test(x));
   const stemLock=queries.findIndex(x=>/from "stem_assets".*order by.*for share/i.test(x));
   const insert=queries.findIndex(x=>/insert into "vocal_draft_preferences"/i.test(x));
   assert(projectLock>=0&&remixLock>projectLock&&sourceLock>remixLock&&stemLock>sourceLock&&insert>stemLock,queries.join("\n"));

   const saved=(await first.json()).preference;
   assert.equal(saved.clipId,clips[0]!.id);assert.equal(saved.remixVersionId,latest.id);
   assert.equal(saved.arrangementVersion,remix.version);assert.equal(saved.sourceAssetId,donor.id);assert.equal(saved.stemAssetId,vocal.id);
   assert.equal(saved.sourceChecksumSha256,donor.checksumSha256);assert.equal(saved.stemChecksumSha256,vocal.checksumSha256);
   assert.equal(saved.originalMapSha256,createHash("sha256").update(JSON.stringify(maps[0])).digest("hex"));
   assert.equal(saved.candidateMapSha256,createHash("sha256").update(JSON.stringify(proposal.previewLocalTempoMap)).digest("hex"));
   assert.equal(saved.oldStartMs,1000);assert.equal(saved.newStartMs,1050);assert.equal(saved.auditionStartMs,750);
   assert.equal(saved.preference,"original");assert.equal(saved.reason,"breathing-phrasing");
   const second=await route.POST(req("POST",{...body,preference:"neither",reason:"timing-pocket"}),context);assert.equal(second.status,200,await second.clone().text());
   const revised=(await second.json()).preference;assert.equal(revised.id,saved.id);assert.equal(revised.preference,"neither");assert.equal(revised.reason,"timing-pocket");
   const list=await route.GET(req("GET",undefined,"?fingerprint="+proposal.fingerprint),context);
   assert.equal(list.status,200);assert.equal((await list.json()).preferences.length,1);
   assert.equal(await originalSnapshot(),original,"preferences must not mutate any arrangement row or snapshot");
   // The same owner must authenticate on hosted or development requests,
   // regardless of an internal API bearer. Real session rows, not an auth stub.
   await db.insert(arenaOwners).values({id:LOCAL_OWNER_ID,displayName:"Generated local owner"}).onConflictDoNothing();
   const [otherIdentity]=await db.insert(arenaOwners).values({displayName:"Generated other owner"}).returning();
   const tokenFor=async(ownerId:string)=>{
    const [device]=await db.insert(arenaDevices).values({ownerId,displayName:"Fixture",deviceType:"test",enrollmentProvenance:"generated"}).returning();
    const cid=randomUUID(),token=randomUUID();
    await db.insert(webauthnCredentials).values({id:cid,ownerId,deviceId:device.id,publicKey:"generated-public-key"});
    await db.insert(authenticatedSessions).values({ownerId,deviceId:device.id,credentialId:cid,tokenHash:createHash("sha256").update(token).digest("hex"),freshVerifiedAt:new Date(),expiresAt:new Date(Date.now()+60000),lastActivityAt:new Date()});
    return token;
   };
   const ownToken=await tokenFor(LOCAL_OWNER_ID),otherToken=await tokenFor(otherIdentity.id);
   const hosted=(method:string,token?:string,data?:unknown,headers:Record<string,string>={})=>new Request("https://arena.example/api/remixes/"+remix.id+"/vocal-draft-preferences",{method,headers:{...(token?{cookie:"arena_session="+token}:{}),...(data===undefined?{}:{"Content-Type":"application/json"}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});
   delete process.env.ARENA_DESKTOP_MODE;process.env.NODE_ENV="production";
   assert.equal((await route.GET(hosted("GET"),context)).status,401);
   assert.equal((await route.POST(hosted("POST",undefined,body,{authorization:"Bearer internal-fixture"}),context)).status,401);
   assert.equal((await route.GET(hosted("GET",otherToken),context)).status,404);
   assert.equal((await route.POST(hosted("POST",otherToken,body),context)).status,404);
   assert.equal((await route.POST(hosted("POST",ownToken,body,{origin:"https://foreign.example"}),context)).status,403);
   assert.equal((await route.GET(hosted("GET",ownToken),context)).status,200);
   const hostedWrite=await route.POST(hosted("POST",ownToken,{...body,preference:"neither",reason:"timing-pocket"}),context);
   assert.equal(hostedWrite.status,200,await hostedWrite.clone().text());assert.equal((await hostedWrite.json()).preference.id,saved.id);
   process.env.NODE_ENV="development";assert.equal((await route.GET(hosted("GET"),context)).status,401);
   process.env.NODE_ENV="test";process.env.ARENA_DESKTOP_MODE="1";

   assert.equal((await route.DELETE(req("DELETE",undefined,"?id="+saved.id),foreignContext)).status,404);
   assert.equal((await route.DELETE(req("DELETE",undefined,"?id="+saved.id),context)).status,200);
   assert.equal((await db.select().from(vocalDraftPreferences)).length,0);
   assert.equal(await originalSnapshot(),original);
   const third=await route.POST(req("POST",{...body,preference:"offset",reason:null}),context);assert.equal(third.status,200,await third.clone().text());
   // Actual manual apply is unaffected; old receipt cannot be revised
   // against the new current snapshot, but may still be removed by owner.
   const applied=await batch.POST(req("POST",{operation:"refine-apply",clipIds:[clips[0]!.id],expectedVersion:remix.version,timelineDeltaMs:50,fingerprint:proposal.fingerprint,approved:true}),context);
   assert.equal(applied.status,200,await applied.clone().text());
   assert.equal((await route.POST(req("POST",body),context)).status,409);
   assert.equal((await db.select().from(vocalDraftPreferences)).length,1,"apply must not implicitly add feedback");
   await db.delete(remixSessions).where(eq(remixSessions.id,remix.id));
   assert.equal((await db.select().from(vocalDraftPreferences)).length,0,"remix deletion cascades private feedback");
  }finally{hooks.deregister();delete globals[key];for(const [k,v] of Object.entries(oldEnv))if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }finally{await f.close();await rm(dir,{recursive:true,force:true});}
});
