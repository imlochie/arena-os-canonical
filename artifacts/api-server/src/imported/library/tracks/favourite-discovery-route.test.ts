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
import { eq } from "drizzle-orm";
import {randomUUID} from "node:crypto";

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

test("authenticated favourite discovery retrieves older rated tracks across the owner library only", async (t) => {
  if (!postgresBinaries.initdb || !postgresBinaries.postgres || !postgresBinaries.pgCtl) {
    t.skip("PostgreSQL binaries are unavailable");
    return;
  }

  const fixtureRoot = await mkdtemp(join(tmpdir(), "waveyard-favourite-discovery-"));
  const dataDir = join(fixtureRoot, "data", "postgres");
  const databaseName = "arena_favourite_discovery_test";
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

    const {GET}=await import("./route");
    dbModule=await import("@workspace/db");
    const schema=await import("@workspace/db/waveyardSchema");
    const {LOCAL_OWNER_ID}=await import("@workspace/db/schema");
    const db=dbModule.db, foreignOwner=randomUUID();
    const [project,foreignProject]=await db.insert(schema.projects).values([
      {ownerId:LOCAL_OWNER_ID,title:"Owner library",kind:"library"},
      {ownerId:foreignOwner,title:"Foreign library",kind:"library"},
    ]).returning();
    // Only metadata is needed. No PCM, file reads, external services or worker jobs.
    const old=new Date("2020-01-01T00:00:00Z"),recent=new Date("2021-01-01T00:00:00Z");
    const specs=[{name:"Older favourite",rating:5,when:old,foreign:false},
      {name:"Older four star",rating:4,when:old,foreign:false},
      {name:"Older three star",rating:3,when:old,foreign:false},
      {name:"Foreign secret favourite",rating:5,when:old,foreign:true},
      ...Array.from({length:205},(_,i)=>({name:`Later import ${i}`,rating:0,when:recent,foreign:false}))];
    const seeds=specs.map((a,i)=>({...a,id:randomUUID(),sourceId:randomUUID(),checksum:i.toString(16).padStart(64,"0"),projectId:(a.foreign?foreignProject:project)!.id,ownerId:a.foreign?foreignOwner:LOCAL_OWNER_ID}));
    await db.insert(schema.sourceAssets).values(seeds.map(a=>({id:a.sourceId,projectId:a.projectId,originalFilename:`${a.name}.wav`,mimeType:"audio/wav",storageKey:`fixture/${a.sourceId}`,checksumSha256:a.checksum,durationSeconds:60,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:44+60*44100*4})));
    await db.insert(schema.tracks).values(seeds.map(a=>({id:a.id,ownerId:a.ownerId,sourceAssetId:a.sourceId,sourceChecksumSha256:a.checksum,projectId:a.projectId,title:a.name,artist:"Fixture artist",album:"Fixture album",durationSeconds:60,rating:a.rating,labels:a.rating>=4?JSON.stringify(["Night"]):null,createdAt:a.when})));
    const request=(query="")=>GET(new Request(`http://localhost/api/library/tracks${query}`));
    const names=async(query="")=>{const response=await request(query);assert.equal(response.status,200);return (await response.json() as {tracks:Array<{id:string;title:string;rating:number;labels:string[]}>}).tracks;};
    const regular=await names();assert.equal(regular.length,200);assert.ok(regular.every(a=>a.title.startsWith("Later import")));
    const curated=await names("?favourites=true");assert.deepEqual(curated.map(a=>[a.title,a.rating]),[["Older favourite",5],["Older four star",4]]);assert.deepEqual(curated[0]!.labels,["Night"]);
    assert.deepEqual((await names("?favourites=true&limit=1")).map(a=>a.title),["Older favourite"]);
    assert.deepEqual((await names("?q=Older")).map(a=>a.title).sort(),["Older favourite","Older four star","Older three star"]);
    assert.deepEqual((await names("?favourites=true&q=three")).map(a=>a.title),[]);
    assert.equal((await request("?favourites=anything")).status,400);
    await db.update(schema.tracks).set({rating:0}).where(eq(schema.tracks.id,seeds[0]!.id));
    assert.deepEqual((await names("?favourites=true")).map(a=>a.title),["Older four star"]);
    await db.update(schema.tracks).set({rating:0}).where(eq(schema.tracks.id,seeds[1]!.id));
    assert.deepEqual(await names("?favourites=true"),[]);
    // Real route auth boundary: without local-trusted mode no owner is implicit.
    const prevDesktop=process.env.ARENA_DESKTOP_MODE;delete process.env.ARENA_DESKTOP_MODE;process.env.NODE_ENV="production";
    try{assert.equal((await request("?favourites=true")).status,401);}finally{process.env.NODE_ENV="test";if(prevDesktop!==undefined)process.env.ARENA_DESKTOP_MODE=prevDesktop;}
    assert.equal((await db.select().from(schema.listenSessions)).length,0);
    assert.equal((await db.select().from(schema.queueItems)).length,0);
    assert.equal((await db.select().from(schema.processingJobs)).length,0);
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
