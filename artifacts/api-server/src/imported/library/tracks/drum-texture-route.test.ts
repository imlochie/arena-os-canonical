import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import path from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";

const root = fileURLToPath(new URL("../../../../../../", import.meta.url));
const pgPackage = `@embedded-postgres/${process.platform === "win32" ? "windows" : process.platform === "darwin" ? "darwin" : "linux"}-x64`;
const nativeDirs = [
  path.join(root, "node_modules", pgPackage, "native"),
  path.join(root, "desktop", "node_modules", pgPackage, "native"),
];

function findPostgresBinary(name: string): string | undefined {
  const extension = process.platform === "win32" ? ".exe" : "";
  const bundledCandidates = nativeDirs.map((nativeDir) => path.join(nativeDir, "bin", `${name}${extension}`));
  const bundled = bundledCandidates.find(existsSync);
  if (bundled) return bundled;
  const located = spawnSync(process.platform === "win32" ? "where.exe" : "which", [`${name}${extension}`], { encoding: "utf8" })
    .stdout?.trim().split(/\r?\n/)[0];
  return located && existsSync(located) ? located : undefined;
}

const postgresBinaries = {
  initdb: findPostgresBinary("initdb"),
  postgres: findPostgresBinary("postgres"),
  pgCtl: findPostgresBinary("pg_ctl"),
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

test("authenticated selected drum texture backfill is exact, bounded and never replaces banks", async (t) => {
  if (!postgresBinaries.initdb || !postgresBinaries.postgres || !postgresBinaries.pgCtl) {
    t.skip("PostgreSQL binaries are unavailable");
    return;
  }

  const fixtureRoot = await mkdtemp(join(tmpdir(), "waveyard-drum-texture-route-"));
  const dataDir = join(fixtureRoot, "data", "postgres");
  const databaseName = "arena_drum_texture_route_test";
  const databasePassword = "route-test-password";
  const port = await freePort();
  let postgresProcess: ReturnType<typeof spawn> | undefined;
  let dbModule: typeof import("@workspace/db") | undefined;
  try {
    await mkdir(dataDir, { recursive: true });
    const passwordFile = join(fixtureRoot, ".postgres-password");
    await writeFile(passwordFile, databasePassword, { mode: 0o600 });
    const init = spawnSync(postgresBinaries.initdb, [
      "-D", dataDir, "-U", "arena", "--pwfile", passwordFile, "-E", "UTF8", "--locale", "C", "-A", "scram-sha-256",
    ], { encoding: "utf8", timeout: 120_000 });
    await rm(passwordFile, { force: true });
    if (init.status !== 0) throw new Error(`initdb failed (${init.status}): ${(init.stdout ?? "") + (init.stderr ?? "")}`.slice(0, 2000));
    postgresProcess = spawn(postgresBinaries.postgres, [
      "-D", dataDir, "-p", String(port), "-h", "127.0.0.1", "-F", "-c", "unix_socket_directories=",
    ], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let postgresOutput = "";
    postgresProcess.stderr?.on("data", (chunk: Buffer) => { postgresOutput = (postgresOutput + chunk.toString()).slice(-4000); });

    const { Client } = createRequire(join(root, "lib/db/package.json"))("pg");
    const adminUrl = `postgres://arena:${databasePassword}@127.0.0.1:${port}/postgres`;
    const deadline = Date.now() + 30_000;
    let lastConnectionError: unknown;
    let databaseCreated = false;
    while (Date.now() < deadline && !databaseCreated) {
      const client = new Client({ connectionString: adminUrl });
      try {
        await client.connect();
        await client.query(`CREATE DATABASE ${databaseName}`);
        databaseCreated = true;
      } catch (error) {
        lastConnectionError = error;
        await client.end().catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 150));
      } finally {
        if (databaseCreated) await client.end();
      }
    }
    if (!databaseCreated) throw new Error(`PostgreSQL did not become ready: ${String(lastConnectionError)} ${postgresOutput}`);

    const client = new Client({ connectionString: `postgres://arena:${databasePassword}@127.0.0.1:${port}/${databaseName}` });
    await client.connect();
    const { migrate } = await import("../../../../../../desktop/database.mjs");
    await migrate(client, join(root, "lib/arena/desktop-migrations"));
    await client.end();

    process.env.DATABASE_URL = `postgres://arena:${databasePassword}@127.0.0.1:${port}/${databaseName}`;
    process.env.WAVEYARD_STORAGE_DIR = join(fixtureRoot, "waveyard", "storage");
    process.env.NODE_ENV = "test";

    const {POST}=await import("./[id]/drum-texture/route");
    dbModule=await import("@workspace/db");
    const schema=await import("@workspace/db/waveyardSchema");
    const {LOCAL_OWNER_ID}=await import("@workspace/db/schema");
    const {getStorage,privateObjectKey}=await import("@workspace/arena/lib/waveyard/storage");
    const {checksumFile}=await import("@workspace/arena/lib/waveyard/audio");
    const {encodeWav16}=await import("@workspace/arena/lib/waveyard/mixer/synth");
    const {randomUUID}=await import("node:crypto");
    const db=dbModule.db,storage=getStorage(),frames=45*44100;
    const raw=new Float32Array(frames*2),dense=new Float32Array(frames*2),sparse=new Float32Array(frames*2);
    for(let i=0;i<frames;i++){const t=i/44100,x=t%.5,y=t%2,signal=(a:number)=>a<.12?.25*Math.exp(-40*a)*(Math.sin(2*Math.PI*80*a)+.1*Math.sin(2*Math.PI*4500*a)):0;
     dense[2*i]=signal(x);dense[2*i+1]=-signal(x);sparse[2*i]=signal(y);sparse[2*i+1]=-signal(y);
     raw[2*i]=dense[2*i]!+.03*Math.sin(2*Math.PI*1000*t);raw[2*i+1]=dense[2*i+1]!+.03*Math.sin(2*Math.PI*1000*t);}
    const [project]=await db.insert(schema.projects).values({ownerId:LOCAL_OWNER_ID,title:"Generated diagnostics",kind:"library"}).returning();
    async function saveAudio(samples:Float32Array,category:"source"|"stem"){
     const wav=encodeWav16(samples,44100),file=join(fixtureRoot,randomUUID()+".wav"),storageKey=privateObjectKey(project.id,category,"wav");
     await writeFile(file,wav);await storage.putFile(storageKey,file,"audio/wav");
     return {storageKey,checksumSha256:await checksumFile(file),fileSizeBytes:wav.byteLength,localPath:file};
    }
    const {localPath:sourcePath,...sourceMedia}=await saveAudio(raw,"source");
    const [source]=await db.insert(schema.sourceAssets).values({...sourceMedia,projectId:project.id,originalFilename:"generated.wav",mimeType:"audio/wav",sampleRate:44100,channels:2,codec:"pcm_s16le",durationSeconds:45}).returning();
    const [track]=await db.insert(schema.tracks).values({ownerId:LOCAL_OWNER_ID,projectId:project.id,sourceAssetId:source.id,sourceChecksumSha256:source.checksumSha256,title:"Generated track",durationSeconds:45}).returning();
    async function bank(samples:Float32Array,bankModel:"stems_4"|"deep_4s",complete=true){
     const engine=bankModel==="stems_4"?"mdx":"demucs",models={vocals:"kim_vocal_2",drums:"kuielab_b_drums",bass:"kuielab_b_bass",other:"kuielab_b_other"};
     const [job]=await db.insert(schema.processingJobs).values({projectId:project.id,sourceAssetId:source.id,type:"separation",status:complete?"complete":"failed",stage:complete?"complete":"failed",idempotencyKey:randomUUID(),model:bankModel,requestedDevice:"cpu",metadata:JSON.stringify({engine,model:bankModel,sourceChecksumSha256:source.checksumSha256,outputCount:4,stems:["vocals","drums","bass","other"],otherRetained:{marker:17}})}).returning();
     const rows=[];
     for(const stemType of ["vocals","drums","bass","other"] as const){const {localPath,...media}=await saveAudio(stemType==="drums"?samples:new Float32Array(frames*2),"stem");
      const [stem]=await db.insert(schema.stemAssets).values({...media,projectId:project.id,sourceAssetId:source.id,separationJobId:job.id,stemType,engine,model:engine==="mdx"?models[stemType]:bankModel,modelVersion:"generated",durationSeconds:45,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav"}).returning();rows.push(stem);}
     return {job,rows,drum:rows.find(s=>s.stemType==="drums")!};
    }
    const historical=await bank(dense,"stems_4"),current=await bank(sparse,"deep_4s"),failed=await bank(dense,"deep_4s",false);
    const request=(stemAssetId:string,trackId=track.id)=>POST(new Request("http://localhost/api/library/tracks/"+trackId+"/drum-texture",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({stemAssetId})}),{params:Promise.resolve({id:trackId})});
    // Real route authentication boundary; no trusted local mode here.
    const prevDesktop=process.env.ARENA_DESKTOP_MODE;delete process.env.ARENA_DESKTOP_MODE;process.env.NODE_ENV="production";
    try{assert.equal((await request(historical.drum.id)).status,401);}finally{process.env.NODE_ENV="test";if(prevDesktop!==undefined)process.env.ARENA_DESKTOP_MODE=prevDesktop;}
    assert.equal((await request("not-a-valid-id")).status,400);
    assert.equal((await request(historical.drum.id,randomUUID())).status,404);
    assert.equal((await request(historical.rows[0].id)).status,404);
    assert.equal((await request(failed.drum.id)).status,404);
    const [foreignProject]=await db.insert(schema.projects).values({ownerId:randomUUID(),title:"Other owner"}).returning();
    const [foreignSource]=await db.insert(schema.sourceAssets).values({...sourceMedia,storageKey:sourceMedia.storageKey+"-foreign",projectId:foreignProject.id,originalFilename:"foreign.wav",mimeType:"audio/wav",sampleRate:44100,channels:2,codec:"pcm_s16le",durationSeconds:45}).returning();
    const [foreignTrack]=await db.insert(schema.tracks).values({ownerId:foreignProject.ownerId,projectId:foreignProject.id,sourceAssetId:foreignSource.id,title:"Foreign track",durationSeconds:45}).returning();
    assert.equal((await request(historical.drum.id,foreignTrack.id)).status,404);
    const before=await db.select().from(schema.stemAssets);
    const r1=await request(historical.drum.id);assert.equal(r1.status,200);const a=await r1.json();assert.equal(a.status,"measured");assert.equal(a.stemAssetId,historical.drum.id);assert.equal(a.profile.separationJobId,historical.job.id);
    const [historicalJob]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,historical.job.id));const meta=JSON.parse(historicalJob.metadata);
    assert.deepEqual(meta.drumTextureProfile,a.profile);assert.deepEqual(meta.otherRetained,{marker:17});assert.equal(historicalJob.updatedAt.getTime(),historical.job.updatedAt.getTime());
    const [untouchedCurrent]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));assert.equal(JSON.parse(untouchedCurrent.metadata).drumTextureProfile,undefined);
    const r2=await request(current.drum.id);assert.equal(r2.status,200);const b=await r2.json();assert.equal(b.status,"measured");assert.equal(b.stemAssetId,current.drum.id);assert(b.profile.full.low.eventsPerSecond<a.profile.full.low.eventsPerSecond*.4);
    const repeated=await request(current.drum.id);assert.deepEqual((await repeated.json()).profile,b.profile);
    // A concurrent unrelated metadata update between verification and
    // publication must survive. A different source identity at that boundary
    // must instead refuse without writing a texture profile.
    const {backfillSelectedDrumTexture}=await import("@workspace/arena/lib/waveyard/library/selected-drum-texture-backfill");
    const strip=async()=>{
     const [job]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));const md=JSON.parse(job.metadata);delete md.drumTextureProfile;return md;
    };
    const pending=await strip();await db.update(schema.processingJobs).set({metadata:JSON.stringify(pending)}).where(eq(schema.processingJobs.id,current.job.id));
    const onVerify=(fn:()=>Promise<unknown>)=>new Proxy(storage,{get(target,key){
     if(key==="verifyObject")return async(...args:Parameters<typeof storage.verifyObject>)=>{await target.verifyObject(...args);await fn();};
     const v=Reflect.get(target,key,target);return typeof v==="function"?v.bind(target):v;
    }});
    const merged=await backfillSelectedDrumTexture(LOCAL_OWNER_ID,track.id,current.drum.id,{storage:onVerify(()=>db.update(schema.processingJobs).set({metadata:JSON.stringify({...pending,concurrentMarker:"preserve"})}).where(eq(schema.processingJobs.id,current.job.id)))});
    assert.equal(merged.status,"measured");
    const [mergedJob]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));
    assert.equal(JSON.parse(mergedJob.metadata).concurrentMarker,"preserve");
    assert.deepEqual(JSON.parse(mergedJob.metadata).drumTextureProfile,b.profile);
    const pendingAgain=await strip();await db.update(schema.processingJobs).set({metadata:JSON.stringify(pendingAgain)}).where(eq(schema.processingJobs.id,current.job.id));
    const changed=await backfillSelectedDrumTexture(LOCAL_OWNER_ID,track.id,current.drum.id,{storage:onVerify(()=>db.update(schema.sourceAssets).set({checksumSha256:"c".repeat(64)}).where(eq(schema.sourceAssets.id,source.id)))});
    assert.equal(changed.status,"stale");
    const [stale]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));assert.equal(JSON.parse(stale.metadata).drumTextureProfile,undefined);
    await db.update(schema.sourceAssets).set({checksumSha256:source.checksumSha256}).where(eq(schema.sourceAssets.id,source.id));
    // Mutation during the actual cooperative measurement (not just storage
    // verification) must fail the same exact-bank publication transaction.
    let cooperativeYields=0;
    const staleDuringProfile=await backfillSelectedDrumTexture(LOCAL_OWNER_ID,track.id,current.drum.id,{storage,yieldControl:async()=>{
     if(++cooperativeYields===1)await db.update(schema.sourceAssets).set({checksumSha256:"d".repeat(64)}).where(eq(schema.sourceAssets.id,source.id));
     await new Promise<void>(resolve=>setImmediate(resolve));
    }});
    assert(cooperativeYields>1,"actual full selected-role profile yielded before stale check");
    assert.equal(staleDuringProfile.status,"stale");
    const [afterYieldStale]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));
    assert.equal(JSON.parse(afterYieldStale.metadata).drumTextureProfile,undefined);
    await db.update(schema.sourceAssets).set({checksumSha256:source.checksumSha256}).where(eq(schema.sourceAssets.id,source.id));
    // Stale source-bank provenance cannot be repaired by borrowing another bank.
    const wrong="b".repeat(64);await db.update(schema.sourceAssets).set({checksumSha256:wrong}).where(eq(schema.sourceAssets.id,source.id));
    assert.equal((await (await request(current.drum.id)).json()).status,"unknown");
    await db.update(schema.sourceAssets).set({checksumSha256:source.checksumSha256}).where(eq(schema.sourceAssets.id,source.id));
    // Strip only one existing metadata profile to represent an old bank, then
    // damage selected bytes without changing geometry. No metadata write.
    const [old]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));const stripped=JSON.parse(old.metadata);delete stripped.drumTextureProfile;
    await db.update(schema.processingJobs).set({metadata:JSON.stringify(stripped)}).where(eq(schema.processingJobs.id,current.job.id));
    const path=storage.getLocalPath(current.drum.storageKey)!;const original=await import("node:fs/promises").then(fs=>fs.readFile(path));const damaged=Buffer.from(original);damaged[44]^=1;await writeFile(path,damaged);
    assert.equal((await (await request(current.drum.id)).json()).status,"unknown");
    const [afterDamage]=await db.select().from(schema.processingJobs).where(eq(schema.processingJobs.id,current.job.id));assert.equal(JSON.parse(afterDamage.metadata).drumTextureProfile,undefined);
    await writeFile(path,original);
    const after=await db.select().from(schema.stemAssets);assert.deepEqual(after,before,"backfill never alters stored stem identity, geometry or selected banks");
  } catch(error) {
    console.error("Selected drum backfill route fixture:",error);
    throw error;
  } finally {
    try {
      await dbModule?.pool.end();
    } finally {
      if (postgresProcess && postgresProcess.exitCode === null) {
        spawnSync(postgresBinaries.pgCtl, ["-D", dataDir, "-m", "fast", "-w", "-t", "20", "stop"], { timeout: 30_000 });
        postgresProcess.kill();
      }
      await rm(fixtureRoot, { recursive: true, force: true });
    }
  }
});
