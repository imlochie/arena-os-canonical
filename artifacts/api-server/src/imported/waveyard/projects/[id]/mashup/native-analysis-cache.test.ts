import test from "node:test";
import assert from "node:assert/strict";
import {NativeAnalysisCache,verifiedNativeAnalysisKey,verifiedNativeMasterGainKey,cachedNativeMasterGain,verifiedVocalConflictFamilyKey,verifiedVocalConflictVoiceKey,type NativeMasterGainMetadata} from "./native-analysis-cache";

test("scope, source, drum, lengths, role choices and full fit inputs bind valid cache keys",()=>{
 const scope={userId:"u",projectId:"p"};
 const base=["source","a".repeat(64),"drum","b".repeat(64),44100,1000];
 const key=verifiedNativeAnalysisKey(scope,"source-clock",base);
 assert.equal(key,verifiedNativeAnalysisKey({...scope},"source-clock",[...base]));
 for(const [i,v] of [[0,"source2"],[1,"c".repeat(64)],[2,"drum2"],[3,"d".repeat(64)],[4,48000],[5,1001]] as const){
  const changed=[...base];changed[i]=v;assert.notEqual(key,verifiedNativeAnalysisKey(scope,"source-clock",changed));
 }
 assert.notEqual(key,verifiedNativeAnalysisKey({...scope,userId:"another"},"source-clock",base));
 assert.notEqual(key,verifiedNativeAnalysisKey({...scope,projectId:"another"},"source-clock",base));
 assert.notEqual(key,verifiedNativeAnalysisKey(scope,"role-fit",base));
 const fit=[{roles:{drums:"src1"}},base,[["bass","stemhash",1000]],"vocal-space",["bass-reference"],[["other","reference-hash"]]];
 for(const [i,changed] of [
  [0,{roles:{drums:"src2"}}],
  [2,[["bass","newhash",1000]]],
  [3,"group"],
  [4,["new-bass-reference"]],
  [5,[["other","changed"]]],
 ] as const){
  const copy:unknown[]=[...fit];copy[i]=changed;
  assert.notEqual(verifiedNativeAnalysisKey(scope,"role-fit",fit),verifiedNativeAnalysisKey(scope,"role-fit",copy));
 }
});
test("reuse is immutable, LRU-bounded and expires",()=>{
 let now=0,calls=0;
 const cache=new NativeAnalysisCache<{grid:number[]}>(2,100,()=>now);
 const compute=()=>({grid:[++calls,2,3]});
 const first=cache.remember("one",compute,()=>true);first.grid[0]=90;
 const hit=cache.remember("one",compute,()=>true);assert.deepEqual(hit.grid,[1,2,3]);hit.grid[1]=100;
 assert.deepEqual(cache.get("one")!.grid,[1,2,3]);
 cache.remember("two",compute,()=>true);cache.get("one");cache.remember("three",compute,()=>true);
 assert.equal(cache.get("two"),undefined);assert.ok(cache.get("one"));assert.equal(calls,3);
 now=100;assert.equal(cache.get("one"),undefined);
});
test("invalid, failed and oversized computations never get reused",()=>{
 const cache=new NativeAnalysisCache<number[]|null>(2,100,()=>0,10);
 assert.equal(cache.remember("fail",()=>null,()=>false),null);assert.equal(cache.get("fail"),undefined);
 assert.throws(()=>cache.remember("throw",()=>{throw Error("failed");},()=>true));assert.equal(cache.get("throw"),undefined);
 cache.remember("big",()=>Array(10).fill(12),()=>true);assert.equal(cache.get("big"),undefined);
 const binaryCache=new NativeAnalysisCache<{pcm:Float32Array}>();
 binaryCache.remember("pcm",()=>({pcm:new Float32Array(2)}),()=>true);
 assert.equal(binaryCache.get("pcm"),undefined);
 assert.deepEqual(cache.remember("fail",()=>[1,2],()=>true),[1,2]);assert.deepEqual(cache.get("fail"),[1,2]);
});

test("verified native master gain is scoped to exact plan and source identities",()=>{
 const scope={userId:"user",projectId:"project"},plan="a".repeat(64),roles=[["bass","stem-a",1000],["drums","stem-b",1000]];
 const key=verifiedNativeMasterGainKey(scope,plan,roles),cache=new NativeAnalysisCache<NativeMasterGainMetadata>(3);
 assert.equal(cachedNativeMasterGain(cache,key,1000),null);
 cache.remember(key,()=>({frames:1000,masterGain:.51}),()=>true);
 assert.equal(cachedNativeMasterGain(cache,key,1000),.51);
 assert.equal(cachedNativeMasterGain(cache,key,1001),null);
 assert.equal(cachedNativeMasterGain(cache,verifiedNativeMasterGainKey(scope,"b".repeat(64),roles),1000),null);
 assert.equal(cachedNativeMasterGain(cache,verifiedNativeMasterGainKey(scope,plan,[["bass","different",1000],roles[1]]),1000),null);
 assert.equal(cachedNativeMasterGain(cache,verifiedNativeMasterGainKey({...scope,userId:"other"},plan,roles),1000),null);
});
test("invalid and missing verified scalar cannot skip a render",()=>{
 const cache=new NativeAnalysisCache<NativeMasterGainMetadata>(4);
 for(const [i,gain] of [0,-.1,1.1,NaN].entries()){
  cache.remember(String(i),()=>({frames:1000,masterGain:gain}),()=>true);
  assert.equal(cachedNativeMasterGain(cache,String(i),1000),null);
 }
});

test("vocal conflict cache cannot reuse changed source, drum, role, scope or physical-family evidence",()=>{
 const scope={userId:"u",projectId:"p"},clock={sourceId:"s",sourceChecksumSha256:"a".repeat(64),frames:1000,bpm:84.7},drums="b".repeat(64),c=new NativeAnalysisCache<object|null>(3);
 const key=verifiedVocalConflictFamilyKey(scope,"incoming-alias",clock,drums);c.remember(key,()=>({proof:true}),()=>true);assert.deepEqual(c.get(key),{proof:true});
 const different=[verifiedVocalConflictFamilyKey({...scope,userId:"x"},"incoming-alias",clock,drums),verifiedVocalConflictFamilyKey(scope,"native-ordinary",clock,drums),verifiedVocalConflictFamilyKey(scope,"incoming-alias",{...clock,sourceChecksumSha256:"c".repeat(64)},drums),verifiedVocalConflictFamilyKey(scope,"incoming-alias",{...clock,frames:1001},drums),verifiedVocalConflictFamilyKey(scope,"incoming-alias",{...clock,bpm:127},drums),verifiedVocalConflictFamilyKey(scope,"incoming-alias",clock,"c".repeat(64))];
 for(const k of different)assert.equal(c.get(k),undefined);
 const family={...clock,drums,physicalBpm:127},role={sourceId:"s",stemChecksumSha256:"d".repeat(64),role:"vocals",frames:1000};const voice=verifiedVocalConflictVoiceKey(scope,family,role);c.remember(voice,()=>null,()=>true);assert.equal(c.get(voice),null);
 assert.equal(c.get(verifiedVocalConflictVoiceKey(scope,family,{...role,stemChecksumSha256:"e".repeat(64)})),undefined);assert.equal(c.get(verifiedVocalConflictVoiceKey(scope,{...family,physicalBpm:126},role)),undefined);
});
