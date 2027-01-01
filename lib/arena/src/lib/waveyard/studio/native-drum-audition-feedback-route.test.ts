import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {registerHooks} from "node:module";
import {eq} from "drizzle-orm";
import {LOCAL_OWNER_ID} from "@workspace/db/schema";
import {arenaOwners,arenaDevices,authenticatedSessions,webauthnCredentials} from "@workspace/db/identitySchema";
import {projects,sourceAssets,stemAssets,processingJobs,nativeDrumAuditionPreferences,remixSessions} from "@workspace/db/waveyardSchema";
import {fixture} from "../worker-local/separation-fixtures";

test("private exact drum audition feedback validates current source-bank identity, expiry, owner and reversible history without creating a remix",async()=>{
 const f=await fixture({model:"deep_4s"}),database=f.database,projectId=f.project.id;
 const old={NODE_ENV:process.env.NODE_ENV,ARENA_DESKTOP_MODE:process.env.ARENA_DESKTOP_MODE,PORT:process.env.PORT};
 const key="__waveyardNativeDrumFeedbackDb",globals=globalThis as unknown as Record<string,unknown>;
 globals[key]=database;process.env.NODE_ENV="test";process.env.ARENA_DESKTOP_MODE="1";process.env.PORT="4719";
 const hooks=registerHooks({resolve(specifier,context,next){return specifier==="@workspace/db"?{url:"data:text/javascript,export const db=globalThis."+key,shortCircuit:true}:next(specifier,context);}});
 try{
  await database.update(projects).set({ownerId:LOCAL_OWNER_ID}).where(eq(projects.id,projectId));
  const {id:_id,createdAt:_created,...src}=f.source;
  const [incoming]=await database.insert(sourceAssets).values({...src,storageKey:"test-donor-"+randomUUID(),originalFilename:"diagnostic donor.wav"}).returning();
  const [job]=await database.insert(processingJobs).values({projectId,sourceAssetId:incoming.id,type:"separation",status:"complete",stage:"complete",priority:0,model:"deep_4s",requestedDevice:"cpu",idempotencyKey:randomUUID(),metadata:JSON.stringify({sourceChecksumSha256:incoming.checksumSha256})}).returning();
  await database.update(processingJobs).set({status:"complete",stage:"complete",metadata:JSON.stringify({sourceChecksumSha256:f.source.checksumSha256})}).where(eq(processingJobs.id,f.job.id));
  async function bank(source:typeof incoming,jobId:string){
   return database.insert(stemAssets).values(["bass","drums","other","vocals"].map(stemType=>({projectId,sourceAssetId:source.id,separationJobId:jobId,stemType,engine:"demucs",model:"deep_4s",modelVersion:"generated-diagnostic",storageKey:"diagnostic-"+randomUUID(),checksumSha256:source.checksumSha256,durationSeconds:source.durationSeconds,sampleRate:44100,channels:2,codec:"pcm_s16le",format:"wav",fileSizeBytes:source.fileSizeBytes}))).returning();
  }
  const nativeRows=await bank(f.source,f.job.id),donorRows=await bank(incoming,job.id);
  const api="../../../../../../artifacts/api-server/src/imported/waveyard/projects/[id]/";
  const route=await import(new URL(api+"native-audition-preferences/route.ts",import.meta.url).href);
  const helper=await import(new URL(api+"mashup/native-drum-feedback.ts",import.meta.url).href);
  const {describeNativeAuditionBanks}=await import(new URL(api+"mashup/native-bank-identity.ts",import.meta.url).href);
  const descriptor=describeNativeAuditionBanks(f.source.id,{info:{source:"separated",separationJobId:f.job.id},allStems:nativeRows},incoming.id,{info:{source:"separated",separationJobId:job.id},allStems:donorRows});
  assert(descriptor.nativeBankFingerprint);
  const selection={nativeSourceId:f.source.id,donorSourceId:incoming.id,nativeJobId:f.job.id,donorJobId:job.id,bankFingerprint:descriptor.nativeBankFingerprint,planFingerprint:"a".repeat(64)};
  const url="http://127.0.0.1:4719/api/waveyard/projects/"+projectId+"/native-audition-preferences",context={params:Promise.resolve({id:projectId})},query=new URLSearchParams(selection).toString();
  const request=(method:string,body?:unknown,suffix="",headers:Record<string,string>={})=>new Request(url+suffix,{method,headers:{host:"127.0.0.1:4719","content-type":"application/json",...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const txContext=await database.transaction(tx=>helper.currentFeedbackContext(tx,projectId,selection));assert(txContext);
  // This focused generated fixture tests the signed route and storage, not an
  // actual musical render. Actual ordinary render issuance is tested separately.
  const receiptInput={ownerId:LOCAL_OWNER_ID,projectId,selection,contextDigest:txContext.contextDigest,durationFrames:(f.source.fileSizeBytes-44)/4};
  const signed=helper.issueFeedbackReceipt(receiptInput);assert(signed);
  assert.equal(helper.verifyFeedbackReceipt(signed,randomUUID(),projectId,selection),null);
  const post=(patch:Record<string,unknown>={})=>route.POST(request("POST",{...selection,receipt:signed,preference:"does-not-fit",reason:"timing-pocket",...patch}),context);
  assert.equal((await route.GET(request("GET",undefined,"?"+query,{origin:"https://example.invalid"}),context)).status,403);
  assert.equal((await route.GET(request("GET",undefined,"?"+query,{host:"wrong-host"}),context)).status,401);
  assert.deepEqual((await (await route.GET(request("GET",undefined,"?"+query),context)).json()).preferences,[]);
  assert.equal((await post({receipt:undefined})).status,409);
  assert.equal((await route.POST(request("POST",{padding:"x".repeat(9000)}),context)).status,413);
  const tampered=signed.slice(0,-2)+(signed.at(-2)==="A"?"B":"A")+"A";
  assert.equal((await post({receipt:tampered})).status,409);
  assert.equal((await post({receipt:helper.issueFeedbackReceipt(receiptInput,Date.now()-31*60*1000)})).status,409);
  assert.equal((await post({planFingerprint:"b".repeat(64)})).status,409);
  assert.equal((await post({nativeJobId:job.id})).status,400); // same job for both
  assert.equal((await post({unrecognized:"no"})).status,400);
  await database.update(projects).set({ownerId:randomUUID()}).where(eq(projects.id,projectId));
  assert.equal((await post()).status,404);
  await database.update(projects).set({ownerId:LOCAL_OWNER_ID}).where(eq(projects.id,projectId));
  const first=await post();assert.equal(first.status,200,await first.clone().text());const id=(await first.json()).id;
  const current=await route.GET(request("GET",undefined,"?"+query),context);assert.equal(current.status,200);assert.equal((await current.json()).preferences[0].preference,"does-not-fit");
  const otherQuery=new URLSearchParams({...selection,planFingerprint:"b".repeat(64)}).toString();
  assert.equal((await (await route.GET(request("GET",undefined,"?"+otherQuery),context)).json()).preferences[0].planFingerprint,selection.planFingerprint);
  const changed=await post({preference:"fits",reason:null});assert.equal(changed.status,200);assert.equal((await changed.json()).id,id);
  // Hosted path uses real authenticated-session rows and production validator.
  await database.insert(arenaOwners).values({id:LOCAL_OWNER_ID,displayName:"Generated local owner"}).onConflictDoNothing();
  const [foreignOwner]=await database.insert(arenaOwners).values({displayName:"Generated other owner"}).returning();
  const tokenFor=async(ownerId:string)=>{
   const [device]=await database.insert(arenaDevices).values({ownerId,displayName:"Fixture",deviceType:"test",enrollmentProvenance:"generated"}).returning();
   const credentialId=randomUUID(),token=randomUUID();
   await database.insert(webauthnCredentials).values({id:credentialId,ownerId,deviceId:device.id,publicKey:"generated-public-key"});
   const [session]=await database.insert(authenticatedSessions).values({ownerId,deviceId:device.id,credentialId,tokenHash:createHash("sha256").update(token).digest("hex"),freshVerifiedAt:new Date(),expiresAt:new Date(Date.now()+60000),lastActivityAt:new Date()}).returning();
   return {token,session};
  };
  const hostedOwner=await tokenFor(LOCAL_OWNER_ID),foreign=await tokenFor(foreignOwner.id);
  const hosted=(method:string,token?:string,data?:unknown,suffix="",headers:Record<string,string>={})=>new Request("https://arena.example/api/waveyard/projects/"+projectId+"/native-audition-preferences"+suffix,{method,headers:{...(token?{cookie:"arena_session="+token}:{}),...(data===undefined?{}:{"Content-Type":"application/json"}),...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});
  delete process.env.ARENA_DESKTOP_MODE;process.env.NODE_ENV="production";
  assert.equal((await route.GET(hosted("GET",undefined,undefined,"?"+query),context)).status,401);
  assert.equal((await route.GET(hosted("GET",foreign.token,undefined,"?"+query),context)).status,404);
  const hostedBody={...selection,receipt:signed,preference:"fits",reason:null};
  assert.equal((await route.POST(hosted("POST",hostedOwner.token,hostedBody,"",{origin:"https://foreign.example"}),context)).status,403);
  assert.equal((await route.GET(hosted("GET",hostedOwner.token,undefined,"?"+query),context)).status,200);
  assert.equal((await route.POST(hosted("POST",hostedOwner.token,hostedBody),context)).status,200);
  assert.equal((await route.DELETE(hosted("DELETE",foreign.token,undefined,"?id="+id),context)).status,404);
  // Suspend only body reading, not authorization, after the initial owner
  // check. Revoke the real stored session before the transaction recheck.
  let entered!:()=>void,resume!:()=>void;const bodyEntered=new Promise<void>(r=>entered=r),releaseBody=new Promise<void>(r=>resume=r);
  const pendingRequest=hosted("POST",hostedOwner.token,{...hostedBody,preference:"does-not-fit"}),readBody=pendingRequest.text.bind(pendingRequest);
  pendingRequest.text=async()=>{entered();await releaseBody;return readBody();};
  const pending=route.POST(pendingRequest,context);await bodyEntered;
  await database.update(authenticatedSessions).set({revokedAt:new Date()}).where(eq(authenticatedSessions.id,hostedOwner.session.id));resume();
  assert.equal((await pending).status,401);assert.equal((await database.select().from(nativeDrumAuditionPreferences))[0]!.preference,"fits");
  assert.equal((await route.GET(hosted("GET",hostedOwner.token,undefined,"?"+query),context)).status,401);
  process.env.NODE_ENV="test";process.env.ARENA_DESKTOP_MODE="1";
  // Replacing current bytes metadata, even with identical bank IDs, invalidates
  // the exact render receipt. Private history still permits erasure.
  await database.update(stemAssets).set({storageKey:"replaced-"+randomUUID()}).where(eq(stemAssets.id,donorRows[0]!.id));
  assert.equal((await post()).status,409);
  const historical=await route.GET(request("GET",undefined,"?history=1"),context);assert.equal(historical.status,200);assert.equal((await historical.json()).preferences[0].id,id);
  assert.equal((await route.DELETE(request("DELETE",undefined,"?id="+id),context)).status,200);
  assert.equal((await route.DELETE(request("DELETE",undefined,"?id="+id),context)).status,404);
  const newContext=await database.transaction(tx=>helper.currentFeedbackContext(tx,projectId,selection));assert(newContext);
  const newToken=helper.issueFeedbackReceipt({...receiptInput,contextDigest:newContext.contextDigest});assert(newToken);
  assert.equal((await post({receipt:newToken})).status,200);
  assert.equal((await database.select().from(nativeDrumAuditionPreferences)).length,1);
  // Seed older generated owner rows only to exercise pagination/erasure,
  // not as fabricated listening verdicts or a render proof. More than 100
  // must remain reachable even if the exact current context is obsolete.
  const [anchor]=await database.select().from(nativeDrumAuditionPreferences);assert(anchor);
  const {id:_anchorId,createdAt:_anchorCreated,updatedAt:_anchorUpdated,...row}=anchor;
  await database.insert(nativeDrumAuditionPreferences).values(Array.from({length:105},(_,i)=>({...row,planFingerprint:createHash("sha256").update("pagination-control:"+i).digest("hex")})));
  let cursor:string|null=null;const seen=new Set<string>();do{
   const res=await route.GET(request("GET",undefined,"?history=1"+(cursor?"&after="+cursor:"")),context);assert.equal(res.status,200);const page=await res.json();assert(page.preferences.length<=30);for(const a of page.preferences){assert(!seen.has(a.id));seen.add(a.id);}cursor=page.nextCursor;
  }while(cursor!==null);
  assert.equal(seen.size,106);
  const lateId=[...seen].slice(100).find(id=>id!==anchor.id);assert(lateId);
  assert.equal((await route.DELETE(request("DELETE",undefined,"?id="+lateId),context)).status,200);
  assert.equal((await database.select().from(nativeDrumAuditionPreferences)).length,105);
  // Fixture-only erase the remaining pagination controls before cascade tests.
  for(const r of await database.select({id:nativeDrumAuditionPreferences.id}).from(nativeDrumAuditionPreferences))if(r.id!==anchor.id)await database.delete(nativeDrumAuditionPreferences).where(eq(nativeDrumAuditionPreferences.id,r.id));
  assert.equal((await database.select().from(nativeDrumAuditionPreferences)).length,1);
  assert.equal((await database.select().from(remixSessions)).length,0);
  // Exercise both cascades without losing the other control: roll back the
  // enclosing delete transaction only after confirming the private row is gone.
  await assert.rejects(database.transaction(async tx=>{
   await tx.delete(sourceAssets).where(eq(sourceAssets.id,incoming.id));
   assert.equal((await tx.select().from(nativeDrumAuditionPreferences)).length,0);
   throw Error("source-cascade-probe-rollback");
  }),/source-cascade-probe-rollback/);
  assert.equal((await database.select().from(nativeDrumAuditionPreferences)).length,1);
  await assert.rejects(database.transaction(async tx=>{
   await tx.delete(projects).where(eq(projects.id,projectId));
   assert.equal((await tx.select().from(nativeDrumAuditionPreferences)).length,0);
   throw Error("project-cascade-probe-rollback");
  }),/project-cascade-probe-rollback/);
  assert.equal((await database.select().from(nativeDrumAuditionPreferences)).length,1);
  await database.delete(processingJobs).where(eq(processingJobs.id,job.id));
  assert.equal((await database.select().from(nativeDrumAuditionPreferences)).length,0);
 }finally{
  hooks.deregister();delete globals[key];for(const [k,v] of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;
  await f.close();
 }
});
