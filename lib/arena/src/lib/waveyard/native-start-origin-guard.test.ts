import assert from "node:assert/strict";
import {test} from "node:test";
import {NativeStartOriginGuard} from "./native-start-origin-guard";

const lane=(t:number,patch:Partial<HTMLMediaElement>={})=>({currentTime:t,readyState:4,paused:false,seeking:false,ended:false,error:null,...patch});
const obs=(nowMs:number,t:number,count=4,patch={})=>({current:true,visible:true,running:true,unity:true,nowMs,contextSeconds:20+(nowMs-1000)/1000,lanes:Array.from({length:count},()=>lane(t)),...patch});

test("native origin accepts normal delayed starts and a nonzero requested cue",()=>{
  for(const cue of [0,8.25])for(const count of [4,6]){
    const g=new NativeStartOriginGuard(cue,1000,20,count);
    for(const elapsed of [0,25,250,1000,3900])assert.equal(g.observe(obs(1000+elapsed,cue+elapsed/1000+.093,count)),"wait");
    assert.equal(g.observe(obs(5600,cue+4.6,count)),"done");
  }
});
test("an impossible unanimous origin is rejected at the original cue for 4 or 6 native lanes",()=>{
  for(const cue of [0,8.25])for(const count of [4,6]){
    const g=new NativeStartOriginGuard(cue,1000,20,count);
    assert.equal(g.observe(obs(1084,cue+1.09,count)),"wait");
    assert.equal(g.observe(obs(1090,cue+1.096,count)),"wait");
    assert.equal(g.observe(obs(1096,cue+1.102,count)),"stop");
  }
});
test("a single spike, partial or unknown native reports do not establish a startup origin fault",()=>{
  const g=new NativeStartOriginGuard(0,1000,20,4);
  assert.equal(g.observe(obs(1084,1.09)),"wait");
  assert.equal(g.observe(obs(1096,.096)),"wait");
  for(const broken of [lane(NaN),lane(.1),lane(1.1,{paused:true}),lane(1.1,{seeking:true}),lane(1.1,{ended:true}),lane(1.1,{readyState:1})]){
    assert.equal(g.observe(obs(1110,1.1,4,{lanes:[lane(1.1),lane(1.1),lane(1.1),broken]})),"wait");
  }
  assert.equal(g.observe(obs(1130,1.1,3)),"wait");
  assert.equal(g.observe(obs(1140,1.1)),"wait");
  assert.equal(g.observe(obs(1152,1.1)),"stop");
});
test("never use the origin bound after a seek, changed bank/request, hidden/suspended context or transform",()=>{
  for(const patch of [{current:false},{visible:false},{running:false},{unity:false},{contextSeconds:19.99}]){
    const g=new NativeStartOriginGuard(0,1000,20,4);
    assert.equal(g.observe(obs(1084,1.09)),"wait");
    assert.equal(g.observe(obs(1100,1.1,4,patch)),"done");
  }
});
test("elapsed upper bound is the larger independent monotonic clock, not a guessed offset",()=>{
  const g=new NativeStartOriginGuard(8,1000,20,4);
  assert.equal(g.observe(obs(1100,8.2,4,{contextSeconds:20.2})),"wait");
  assert.equal(g.observe(obs(1120,8.23,4,{contextSeconds:20.24})),"wait");
  assert.equal(g.observe(obs(1500,8.55,4,{contextSeconds:20.24})),"wait");
});

test("do not mature an impossible report across a long observation gap",()=>{
  const g=new NativeStartOriginGuard(0,1000,20,4);
  assert.equal(g.observe(obs(1084,1.09)),"wait");
  assert.equal(g.observe(obs(1300,1.3)),"wait");
  assert.equal(g.observe(obs(1312,1.312)),"stop");
  assert.equal(g.observe(obs(1325,1.325)),"done");
});
test("the native forward-report allowance protects ordinary quantized clocks",()=>{
  const g=new NativeStartOriginGuard(0,1000,20,4);
  assert.equal(g.observe(obs(1020,.113)),"wait");
  assert.equal(g.observe(obs(1032,.125)),"wait");
  assert.equal(g.observe(obs(1084,.234)),"wait");
});
