/** Real production-mode owner authentication, DB-backed source binding and exact local range bytes. Generated diagnostic PCM only. */
import test from "node:test";
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {createRequire} from "node:module";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {eq} from "drizzle-orm";
const root=fileURLToPath(new URL("../../../../../",import.meta.url));
const pgRequire=createRequire(path.join(root,"lib/db/package.json"));
const {Client}=pgRequire("pg") as typeof import("pg");
function binary(name:string){const ext=process.platform==="win32"?".exe":"",platform=process.platform==="win32"?"windows-x64":process.platform==="darwin"?"darwin-x64":"linux-x64";const bundled=[path.join(root,"node_modules","@embedded-postgres",platform,"native","bin",name+ext),path.join(root,"desktop","node_modules","@embedded-postgres",platform,"native","bin",name+ext)].find(existsSync);const installed=spawnSync(process.platform==="win32"?"where.exe":"which",[name+ext],{encoding:"utf8"}).stdout?.trim().split(/\r?\n/)[0];return bundled??installed;}
const initdb=binary("initdb"),postgres=binary("postgres"),pgCtl=binary("pg_ctl");
const port=()=>new Promise<number>((resolve,reject)=>{const s=createServer();s.once("error",reject);s.listen(0,"127.0.0.1",()=>{const a=s.address();if(typeof a!=="object"||!a){s.close();return reject(Error("No port"));}s.close(()=>resolve(a.port));});});
const sha=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
function fixtureWav(role:number){const n=44100*2,bytes=Buffer.alloc(44+n*4);bytes.write("RIFF");bytes.writeUInt32LE(bytes.length-8,4);bytes.write("WAVEfmt ",8);bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(2,22);bytes.writeUInt32LE(44100,24);bytes.writeUInt32LE(176400,28);bytes.writeUInt16LE(4,32);bytes.writeUInt16LE(16,34);bytes.write("data",36);bytes.writeUInt32LE(n*4,40);for(let i=0;i<n;i++){const v=Math.round(1200*Math.sin(2*Math.PI*((400+role*80)*i/44100+125*(i/44100)**2)));bytes.writeInt16LE(v,44+i*4);bytes.writeInt16LE(-v,46+i*4);}return bytes;}
test("authenticated exact local initial-bank capability and source range", {timeout:180000,skip:!initdb||!postgres||!pgCtl?"PostgreSQL binaries unavailable":false},async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),"waveyard-auth-exact-")),data=path.join(scratch,"data"),p=await port(),password=randomUUID(),dbName="exactbank";let processHandle:ReturnType<typeof spawn>|undefined,dbModule:typeof import("@workspace/db")|undefined;
 const oldEnv={DATABASE_URL:process.env.DATABASE_URL,WAVEYARD_STORAGE_DIR:process.env.WAVEYARD_STORAGE_DIR,NODE_ENV:process.env.NODE_ENV,ARENA_DESKTOP_MODE:process.env.ARENA_DESKTOP_MODE};
 try{
  await mkdir(data);const pw=path.join(scratch,"pw");await writeFile(pw,password,{mode:0o600});
  const init=spawnSync(initdb!,["-D",data,"-U","arena","--pwfile",pw,"-E","UTF8","--locale","C","-A","scram-sha-256"],{encoding:"utf8"});await rm(pw);assert.equal(init.status,0,init.stderr);
  processHandle=spawn(postgres!,["-D",data,"-p",String(p),"-h","127.0.0.1","-F","-c","unix_socket_directories="],{stdio:"ignore"});
  const uri=`postgres://arena:${password}@127.0.0.1:${p}`;let made=false;
  for(let n=0;n<200&&!made;n++){const c=new Client({connectionString:uri+"/postgres"});try{await c.connect();await c.query("CREATE DATABASE "+dbName);made=true;}catch{await new Promise(r=>setTimeout(r,150));}finally{await c.end().catch(()=>{});}}
  assert.ok(made);const migration=new Client({connectionString:uri+"/"+dbName});await migration.connect();const {migrate}=await import("../../../../../desktop/database.mjs");await migrate(migration,path.join(root,"lib/arena/desktop-migrations"));await migration.end();
  process.env.DATABASE_URL=uri+"/"+dbName;process.env.WAVEYARD_STORAGE_DIR=path.join(scratch,"storage");process.env.NODE_ENV="production";delete process.env.ARENA_DESKTOP_MODE;
  dbModule=await import("@workspace/db");const db=dbModule.db,wy=await import("@workspace/db/waveyardSchema"),id=await import("@workspace/db/identitySchema");
  const {getTrack}=await import("@workspace/arena/lib/waveyard/library/service");const {getStorage}=await import("@workspace/arena/lib/waveyard/storage");
  const {ordinaryRecoveryBankFor,recoveryBindingKey}=await import("@workspace/arena/lib/waveyard/native-poisoned-bank-recovery");const {GET}=await import("./[id]/route");const {withWaveyardRequestContext}=await import("@workspace/arena/lib/waveyard/local-context");
  const {issueSessionToken,hashSessionToken}=await import("@workspace/arena/lib/authorization");
  async function createIdentity(){const [o]=await db.insert(id.arenaOwners).values({displayName:"Generated test owner"}).returning();const [d]=await db.insert(id.arenaDevices).values({ownerId:o!.id,displayName:"Test",deviceType:"test",enrollmentProvenance:"generated-test"}).returning();const cid=randomUUID();await db.insert(id.webauthnCredentials).values({id:cid,ownerId:o!.id,deviceId:d!.id,publicKey:"test-fixture-public-key"});const token=issueSessionToken();await db.insert(id.authenticatedSessions).values({ownerId:o!.id,deviceId:d!.id,credentialId:cid,tokenHash:hashSessionToken(token),freshVerifiedAt:new Date(),expiresAt:new Date(Date.now()+60000),lastActivityAt:new Date()});return {owner:o!.id,token};}
  const own=await createIdentity(),other=await createIdentity(),storage=getStorage();
  for(const count of [4,6]){
   const roles=["vocals","drums","bass","other",...(count===6?["guitar","piano"]:[])];const [project]=await db.insert(wy.projects).values({ownerId:own.owner,title:"Diagnostic bank",kind:"library"}).returning();
   const master=fixtureWav(count+1),masterKey=`generated/${count}/master.wav`,masterFile=path.join(scratch,`master-${count}.wav`);await writeFile(masterFile,master);await storage.putFile(masterKey,masterFile);
   const [source]=await db.insert(wy.sourceAssets).values({projectId:project!.id,originalFilename:"diagnostic.wav",mimeType:"audio/wav",storageKey:masterKey,checksumSha256:sha(master),durationSeconds:2,sampleRate:44100,channels:2,codec:"pcm_s16le",fileSizeBytes:master.length}).returning();
   const [track]=await db.insert(wy.tracks).values({ownerId:own.owner,sourceChecksumSha256:sha(master),title:"Diagnostic",sourceAssetId:source!.id,projectId:project!.id,durationSeconds:2}).returning();
   const [job]=await db.insert(wy.processingJobs).values({projectId:project!.id,sourceAssetId:source!.id,type:"separation",status:"complete",stage:"complete",idempotencyKey:randomUUID(),model:"generated",requestedDevice:"cpu"}).returning();
   const fixtures=new Map<string,{bytes:Buffer,key:string}>();
   for(const [i,role] of roles.entries()){const wav=fixtureWav(i),key=`generated/${count}/${role}.wav`,file=path.join(scratch,`${count}-${role}.wav`);await writeFile(file,wav);await storage.putFile(key,file);
    const [stem]=await db.insert(wy.stemAssets).values({projectId:project!.id,sourceAssetId:source!.id,separationJobId:job!.id,stemType:role,engine:"demucs",model:"generated",modelVersion:"test",storageKey:key,checksumSha256:sha(wav),durationSeconds:2,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:wav.length}).returning();fixtures.set(stem!.id,{bytes:wav,key});}
   const detail=await getTrack(own.owner,track!.id);assert(detail);assert.equal(detail.stems.length,count);assert.ok(detail.stems.every(s=>s.localExactPcmRange===true&&s.pcmGeometry?.frames===88200));
   const bank=ordinaryRecoveryBankFor(detail)!;assert.equal(bank.localRangeAvailable,true);
   const request=async(binding:typeof bank.stems[number],token?:string,range="bytes=0-43")=>{const headers=new Headers({range});if(token)headers.set("cookie","arena_session="+encodeURIComponent(token));const req=new Request("http://localhost/api/assets/"+binding.id+"?nativeRecovery="+encodeURIComponent(recoveryBindingKey(binding)),{headers});return withWaveyardRequestContext(req,()=>GET(req,{params:Promise.resolve({id:binding.id})}));};
   assert.equal((await request(bank.stems[0]!)).status,401);assert.equal((await request(bank.stems[0]!,other.token)).status,404);
   for(const binding of bank.stems){const expected=fixtures.get(binding.id)!.bytes;const header=await request(binding,own.token);assert.equal(header.status,206);assert.equal(header.headers.get("X-Waveyard-Native-Recovery"),recoveryBindingKey(binding));assert.deepEqual(Buffer.from(await header.arrayBuffer()),expected.subarray(0,44));const range=await request(binding,own.token,"bytes=44-4139");assert.equal(range.status,206);assert.deepEqual(Buffer.from(await range.arrayBuffer()),expected.subarray(44,4140));}
   const first=bank.stems[0]!;assert.equal((await request({...first,checksumSha256:"f".repeat(64)},own.token)).status,409);assert.equal((await request(first,own.token,"bytes=0-10000000")).status,422);
   const f=fixtures.get(first.id)!,local=storage.getLocalPath(f.key)!;const altered=Buffer.from(f.bytes);altered.writeInt16LE(1234,44);await writeFile(local,altered);assert.equal((await request(first,own.token,"bytes=44-47")).status,422);await writeFile(local,f.bytes);assert.equal((await request(first,own.token,"bytes=44-47")).status,206);
   await db.update(wy.stemAssets).set({codec:"wav"}).where(eq(wy.stemAssets.id,first.id));const ineligible=await getTrack(own.owner,track!.id);assert(ineligible);assert.equal(ordinaryRecoveryBankFor(ineligible),null);assert.equal((await request(first,own.token)).status,409);
   console.log("EXACT_INITIAL_AUTH_BANK_PASS",count,"roles; verified token, wrong-owner and missing-token refusal, canonical local capability, byte identity, stale/corrupted source refusal, exact restored retry");
  }
 }finally{if(dbModule)await dbModule.pool.end();if(processHandle){spawnSync(pgCtl!,["-D",data,"-m","fast","-w","stop"],{stdio:"ignore"});processHandle.kill();}for(const [k,v] of Object.entries(oldEnv))if(v===undefined)delete process.env[k];else process.env[k]=v;await rm(scratch,{recursive:true,force:true});}
});
