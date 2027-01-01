import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks,createRequire} from "node:module";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,rm,mkdir,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {eq} from "drizzle-orm";
import {projects,sourceAssets,processingJobs,stemAssets,remixSessions,remixVersions,remixTracks,remixClips} from "@workspace/db/waveyardSchema";
import {arenaOwners,arenaDevices,webauthnCredentials,authenticatedSessions} from "@workspace/db/identitySchema";
import {encodeWav16} from "@workspace/arena/lib/waveyard/mixer/synth";
import {validNativeRawBankReconstruction} from "@workspace/arena/lib/waveyard/studio/native-rhythm-bank-comparison";

const root=fileURLToPath(new URL("../../../../../../../../",import.meta.url));
const requireArena=createRequire(join(root,"lib/arena/package.json"));
const {PGlite}=requireArena("@electric-sql/pglite") as typeof import("@electric-sql/pglite");
const {drizzle}=requireArena("drizzle-orm/pglite") as typeof import("drizzle-orm/pglite");
const sha=(b:Uint8Array|string)=>createHash("sha256").update(b).digest("hex");

test("authenticated owner raw snapshot route measures exact four and six stock roles, refuses stale identities and owner changes, and never saves",async()=>{
 const env={...process.env},dir=await mkdtemp(join(tmpdir(),"waveyard-raw-bank-auth-")),client=new PGlite(),database=drizzle(client);
 process.env.NODE_ENV="production";delete process.env.ARENA_DESKTOP_MODE;process.env.WAVEYARD_STORAGE_DIR=join(dir,"storage");
 delete process.env.REDIS_URL;
 const key="__waveyardRawSnapshotFixtureDB";(globalThis as any)[key]=database;
 const hooks=registerHooks({resolve(specifier,context,next){
  return specifier==="@workspace/db"?{url:"data:text/javascript,export const db=globalThis."+key,shortCircuit:true}:next(specifier,context);
 }});
 try{
  const {applyDesktopMigrationsToPGlite}=await import(join(root,"lib/arena/src/lib/waveyard/worker-local/pglite-migrations.test-helper.ts"));
  await applyDesktopMigrationsToPGlite(client);
  async function principal(){
   const [owner]=await database.insert(arenaOwners).values({displayName:"Generated test owner"}).returning();
   const [device]=await database.insert(arenaDevices).values({ownerId:owner!.id,displayName:"Test device",deviceType:"test",enrollmentProvenance:"generated fixture"}).returning();
   const credentialId=randomUUID(),token=randomUUID();
   await database.insert(webauthnCredentials).values({id:credentialId,ownerId:owner!.id,deviceId:device!.id,publicKey:"generated fixture"});
   const [session]=await database.insert(authenticatedSessions).values({ownerId:owner!.id,deviceId:device!.id,credentialId,tokenHash:sha(token),expiresAt:new Date(Date.now()+600000)}).returning();
   return {id:owner!.id,sessionId:session!.id,token};
  }
  const owner=await principal(),other=await principal();
  const [project]=await database.insert(projects).values({ownerId:owner.id,title:"Generated raw reconstruction test"}).returning();
  const {getStorage}=await import("@workspace/arena/lib/waveyard/storage");
  const {withWaveyardRequestContext}=await import("@workspace/arena/lib/waveyard/local-context");
  const route=await import("./route");const storage=getStorage();
  const frames=3113;
  const sourcePcm=new Float32Array(frames*2).fill(.125),original=encodeWav16(sourcePcm,44100),sourceKey="fixture/source.wav";
  await writeFile(join(dir,"source.wav"),original);await storage.putFile(sourceKey,join(dir,"source.wav"),"audio/wav");
  const [source]=await database.insert(sourceAssets).values({projectId:project!.id,originalFilename:"generated.wav",mimeType:"audio/wav",storageKey:sourceKey,checksumSha256:sha(original),durationSeconds:1,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:original.byteLength}).returning();
  async function bank(model:"deep_4s"|"deep_6s"){
   const names=model==="deep_4s"?["vocals","drums","bass","other"]:["vocals","drums","bass","other","guitar","piano"];
   const [job]=await database.insert(processingJobs).values({projectId:project!.id,sourceAssetId:source!.id,type:"separation",status:"complete",stage:"complete",model,requestedDevice:"cpu",resolvedDevice:"cpu",idempotencyKey:randomUUID(),metadata:JSON.stringify({sourceChecksumSha256:source!.checksumSha256})}).returning();
   const rows=[];
   for(let i=0;i<names.length;i++){
    const role=names[i]!,data=new Float32Array(frames*2).fill((i+1)/128),bytes=encodeWav16(data,44100);
    const storageKey="fixture/"+model+"/"+role+".wav",file=join(dir,"role.wav");await writeFile(file,bytes);await storage.putFile(storageKey,file,"audio/wav");
    const [row]=await database.insert(stemAssets).values({projectId:project!.id,sourceAssetId:source!.id,separationJobId:job!.id,stemType:role,engine:"demucs",model,modelVersion:"generated fixture",storageKey,checksumSha256:sha(bytes),durationSeconds:1,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:bytes.byteLength}).returning();
    rows.push(row!);
   }
   const fingerprint=sha(JSON.stringify([source!.id,job!.id,[...rows].sort((a,b)=>a.stemType.localeCompare(b.stemType)).map(s=>[s.stemType,s.id,s.checksumSha256,s.sampleRate,s.channels])]));
   return {job:job!,rows,fingerprint,names};
  }
  const four=await bank("deep_4s"),six=await bank("deep_6s");
  const payload=(b:typeof four)=>({action:"native-raw-bank-audit",sourceAssetId:source!.id,rawBankJobId:b.job.id,rawBankFingerprint:b.fingerprint,rawBankSourceChecksumSha256:source!.checksumSha256});
  const call=(body:Record<string,unknown>,token:string|null=owner.token,signal?:AbortSignal)=>{
   const request=new Request("http://localhost/api/waveyard/projects/"+project!.id+"/mashup",{method:"POST",headers:{"content-type":"application/json",...(token?{cookie:"arena_session="+token}:{})},body:JSON.stringify(body),signal});
   return withWaveyardRequestContext(request,()=>route.POST(request,{params:Promise.resolve({id:project!.id})}));
  };
  const snapshot=async()=>JSON.stringify((await Promise.all([database.select().from(sourceAssets),database.select().from(stemAssets),database.select().from(processingJobs),database.select().from(remixSessions),database.select().from(remixVersions),database.select().from(remixTracks),database.select().from(remixClips)])).map(rows=>rows.sort((a,b)=>a.id.localeCompare(b.id))));
  const before=await snapshot();
  assert.equal((await call(payload(four),null)).status,401);
  assert.equal((await call(payload(four),other.token)).status,404);
  assert.equal((await call({...payload(four),rawBankJobId:randomUUID()})).status,409);
  assert.equal((await call({...payload(four),rawBankFingerprint:"0".repeat(64)})).status,409);
  assert.equal((await call({...payload(four),rawBankSourceChecksumSha256:"0".repeat(64)})).status,409);
  for(const b of [four,six]){
   const response=await call(payload(b));assert.equal(response.status,200,await response.clone().text());const value=await response.json();
   assert.equal(value.captureScope,"verified-stored-audio-snapshot-v1");
   assert.equal(value.reconstruction.frames,frames);
   assert.equal(value.reconstruction.roles.length,b.names.length);
   assert(validNativeRawBankReconstruction(value.reconstruction,source!.id,source!.checksumSha256,{fingerprint:b.fingerprint,model:b.job.model,roles:b.names},44100*900));
   assert.equal(value.overRangeSamples,0);
  }
  assert.equal(await snapshot(),before);
  // Deterministic mutation at a genuine storage read boundary. The initial
  // bytes have the approved SHA, but the binding must still be current.
  const originalOpen=storage.openReadStream.bind(storage);
  async function duringRead(mutation:()=>Promise<unknown>,expected:number,signal?:AbortSignal){
   let changed=false;
   storage.openReadStream=async (...args:Parameters<typeof originalOpen>)=>{
    const read=await originalOpen(...args);
    if(!changed&&args[0]===four.rows[0]!.storageKey){changed=true;await mutation();}
    return read;
   };
   try{assert.equal((await call(payload(four),owner.token,signal)).status,expected);assert(changed);}
   finally{storage.openReadStream=originalOpen;}
  }
  const oldRoleKey=four.rows[0]!.storageKey;
  await duringRead(()=>database.update(stemAssets).set({storageKey:"fixture/stale-role.wav"}).where(eq(stemAssets.id,four.rows[0]!.id)),409);
  await database.update(stemAssets).set({storageKey:oldRoleKey}).where(eq(stemAssets.id,four.rows[0]!.id));
  await duringRead(()=>database.update(sourceAssets).set({storageKey:"fixture/stale-source.wav"}).where(eq(sourceAssets.id,source!.id)),409);
  await database.update(sourceAssets).set({storageKey:sourceKey}).where(eq(sourceAssets.id,source!.id));
  await duringRead(()=>database.update(sourceAssets).set({checksumSha256:"0".repeat(64)}).where(eq(sourceAssets.id,source!.id)),409);
  await database.update(sourceAssets).set({checksumSha256:source!.checksumSha256}).where(eq(sourceAssets.id,source!.id));
  await duringRead(()=>database.update(processingJobs).set({metadata:JSON.stringify({sourceChecksumSha256:"0".repeat(64)})}).where(eq(processingJobs.id,four.job.id)),409);
  await database.update(processingJobs).set({metadata:four.job.metadata}).where(eq(processingJobs.id,four.job.id));
  await duringRead(()=>database.update(projects).set({ownerId:other.id}).where(eq(projects.id,project!.id)),404);
  await database.update(projects).set({ownerId:owner.id}).where(eq(projects.id,project!.id));
  await duringRead(()=>database.update(authenticatedSessions).set({revokedAt:new Date()}).where(eq(authenticatedSessions.id,owner.sessionId)),401);
  await database.update(authenticatedSessions).set({revokedAt:null}).where(eq(authenticatedSessions.id,owner.sessionId));
  const controller=new AbortController();
  await duringRead(async()=>{controller.abort();},422,controller.signal);
  assert.equal(await snapshot(),before);
  // Confirm cancellation releases the process-local single-audit latch.
  assert.equal((await call(payload(four))).status,200);
  assert.equal(await snapshot(),before);
 }finally{
  hooks.deregister();delete (globalThis as any)[key];await client.close();await rm(dir,{recursive:true,force:true});
  for(const name of Object.keys(process.env))if(!(name in env))delete process.env[name];Object.assign(process.env,env);
 }
});
