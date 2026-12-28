import assert from "node:assert/strict";
import test from "node:test";
import {isConfirmedLoopbackBindFailure,LoopbackBindFailure,startDatabaseOnAvailablePort} from "./postgres-loopback-start.mjs";

const bind='LOG: could not bind IPv4 address "127.0.0.1": Permission denied\nFATAL: could not create any TCP/IP sockets\n';
test("retry classification requires the fresh loopback bind fatal and no pid file",()=>{
 assert.equal(isConfirmedLoopbackBindFailure(bind,true),true);
 assert.equal(isConfirmedLoopbackBindFailure(bind.replace("Permission denied","Address already in use"),true),true);
 assert.equal(isConfirmedLoopbackBindFailure(bind,false),false);
 assert.equal(isConfirmedLoopbackBindFailure(bind.replace("127.0.0.1","0.0.0.0"),true),false);
 assert.equal(isConfirmedLoopbackBindFailure("FATAL: database files are incompatible with server",true),false);
 assert.equal(isConfirmedLoopbackBindFailure(bind.split("\n")[0],true),false);
});
test("a confirmed port race retries a fresh port and returns the actual successful port",async()=>{
 const attempts=[],candidates=[],retries=[];
 const result=await startDatabaseOnAvailablePort({
  pickPort:async()=>51001+attempts.length,
  create:port=>({port,start:async()=>{attempts.push(port);if(attempts.length===1)throw new LoopbackBindFailure(bind)}}),
  onCandidate:db=>candidates.push(db.port),onRetry:port=>retries.push(port)
 });
 assert.deepEqual(attempts,[51001,51002]);assert.deepEqual(candidates,attempts);
 assert.deepEqual(retries,[51001]);assert.equal(result.port,51002);assert.equal(result.database.port,51002);
});
test("unknown startup errors never retry, and repeated bind failures stay bounded",async()=>{
 for(const failure of [new Error("data migration failed"),new LoopbackBindFailure(bind)]){
  let attempts=0;
  await assert.rejects(startDatabaseOnAvailablePort({
   pickPort:async()=>51001+attempts,create:()=>({start:async()=>{attempts++;throw failure}}),
   onCandidate:()=>{},onRetry:()=>{}
  }),e=>e===failure);
  assert.equal(attempts,failure instanceof LoopbackBindFailure?3:1);
 }
});
