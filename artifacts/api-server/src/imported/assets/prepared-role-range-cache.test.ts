import assert from "node:assert/strict";
import test from "node:test";
import { PreparedRoleRangeCache } from "./prepared-role-range-cache";
import { cropPreparedRole, taperPreparedRoleRange, type PreparedRoleExtent } from "@workspace/arena/lib/waveyard/studio/local-tempo-map";

const extent: PreparedRoleExtent = { sourceFrames: 1024, preparedFrames: 1024,
  timelineStartFrame: 20, clipFrames: 1000, pitchSemitones: 0, taper: true };
// Numerical fixture for byte identity only, not musical audio.
const values = Float32Array.from({length:2048},(_,i)=>(i%37-18)/20);
const request=(key:string,prepare=async()=>values,from=0,to=200)=>({
  key,sourceFrames:1024,preparedFrames:1024,pitchSemitones:0,from,to,prepare
});
const cache=(ramBytes=128,freeMemory=()=>4*1024**3)=>new PreparedRoleRangeCache({ramBytes,maxBytes:16384,freeMemory});

test("disk and RAM ranges retain the exact mixer taper at head, middle and tail",async()=>{
  for(const cap of [128,16384]){
    const c=cache(cap);
    try {
      let calls=0;
      for(const [from,to] of [[0,200],[402,633],[800,1000]] as const){
        const r=await c.read(request("a",async()=>{calls++;return values},from,to));
        assert.equal(r.status,200);
        if(r.status===200)assert.deepEqual(taperPreparedRoleRange(r.samples,extent,from,to),cropPreparedRole(values,extent,from,to));
      }
      assert.equal(calls,1);
    }finally{c.dispose()}
  }
});
test("two long roles alternate without rerendering and third evicts least recently read",async()=>{
  let now=0;
  const c=new PreparedRoleRangeCache({ramBytes:128,maxBytes:16384,freeMemory:()=>4*1024**3,clock:()=>++now});
  try{
    const calls:Record<string,number>={};
    const read=(key:string)=>c.read(request(key,async()=>{calls[key]=(calls[key]??0)+1;return values}));
    for(const key of ["a","b","a","b","a","c","a","b"])assert.equal((await read(key)).status,200);
    assert.deepEqual(calls,{a:1,b:2,c:1});
  }finally{c.dispose()}
});
test("concurrent requests share only the same whole preparation",async()=>{
  const c=cache();let resolve!:(v:Float32Array)=>void;let calls=0;
  try{
    const pending=new Promise<Float32Array>(r=>resolve=r);
    const a=c.read(request("a",async()=>{calls++;return pending}));
    const b=c.read(request("a",async()=>{calls++;return values},800,1000));
    assert.equal((await c.read(request("b"))).status,409);
    resolve(values);
    const [x,y]=await Promise.all([a,b]);assert.equal(x.status,200);assert.equal(y.status,200);assert.equal(calls,1);
  }finally{c.dispose()}
});
test("memory budget and invalid range are rejected before preparation; failed prep can retry",async()=>{
  const low=cache(128,()=>1);
  try{
    const never=async()=>{assert.fail("must not prepare")};
    assert.equal((await low.read(request("a",never))).status,409);
    assert.equal((await low.read(request("b",never,0,1025))).status,422);
    assert.equal((await low.read({...request("b",never),sourceFrames:100000})).status,422);
  }finally{low.dispose()}
  const c=cache();
  try{
    await assert.rejects(c.read(request("a",async()=>new Float32Array(1))),/output length/);
    assert.equal((await c.read(request("a"))).status,200);
  }finally{c.dispose()}
});
test("expired entries are re-prepared, not treated as current",async()=>{
  let now=0,calls=0;
  const c=new PreparedRoleRangeCache({ramBytes:128,maxBytes:16384,freeMemory:()=>4*1024**3,ttlMs:10,clock:()=>now});
  try{
    const req=request("a",async()=>{calls++;return values});
    assert.equal((await c.read(req)).status,200);
    now=9;assert.equal((await c.read(req)).status,200);
    now=20;assert.equal((await c.read(req)).status,200);
    assert.equal(calls,2);
  }finally{c.dispose()}
});
test("verified preview seeds both long roles without another transform, even under low memory",async()=>{
  const c=cache(128,()=>1);
  try{
    assert.equal(c.seedLong("a",1024,1024,values),true);
    const second=Float32Array.from(values,v=>-v);
    assert.equal(c.seedLong("b",1024,1024,second),true);
    const never=async()=>{assert.fail("preview transform must not be repeated")};
    for(const [key,expected] of [["a",values],["b",second],["a",values]] as const){
      const r=await c.read(request(key,never,800,1000));
      assert.equal(r.status,200);
      if(r.status===200)assert.deepEqual(r.samples,expected.slice(1600,2000));
    }
    assert.equal((await c.read(request("different",never))).status,409);
  }finally{c.dispose()}
});

test("same cached whole backing supports two source offsets with distinct clip-relative edge taper",async()=>{
 const c=cache(128);const short={...extent,clipFrames:500,nativeRepeatStartFrame:400};
 try{let calls=0;for(const offset of [200,400]){const p={...short,nativeRepeatStartFrame:offset};for(const [a,b] of [[0,100],[100,400],[400,500]]){const from=offset+a!,to=offset+b!;const r=await c.read(request("original",async()=>{calls++;return values},from,to));assert.equal(r.status,200);if(r.status===200)assert.deepEqual(taperPreparedRoleRange(r.samples,p,a!,b!),cropPreparedRole(values,p,a!,b!));}}assert.equal(calls,1);}finally{c.dispose();}
});
