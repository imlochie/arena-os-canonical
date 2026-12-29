import assert from "node:assert/strict";
import test from "node:test";
import {PausedChannelRecovery,needsRunningChannelResync,selectRunningChannelAnchor,selectPrematureEndRecoveryAnchor} from "./paused-channel-recovery.ts";
const paused={paused:true,ended:false,seeking:false};
const running={...paused,paused:false};
test("one unexpected paused channel recovers without restarting healthy or ended channels",()=>{
 const g=new PausedChannelRecovery();
 assert.equal(g.observe("drums",0,paused),"none");
 assert.equal(g.observe("bass",100,running),"none");
 assert.equal(g.observe("other",100,{...paused,ended:true}),"none");
 assert.equal(g.observe("drums",74,paused),"none");
 assert.equal(g.observe("drums",75,paused),"resume");
 assert.equal(g.observe("drums",600,paused),"none");
 g.settled("drums");
 assert.equal(g.observe("drums",610,running),"none");
 assert.equal(g.observe("drums",900,paused),"none");
 assert.equal(g.observe("drums",975,paused),"fail");
});
test("a transient pause or pending seek does not trigger a phantom recovery",()=>{
 const g=new PausedChannelRecovery();
 assert.equal(g.observe("a",0,paused),"none");
 assert.equal(g.observe("a",30,running),"none");
 assert.equal(g.observe("a",100,paused),"none");
 assert.equal(g.observe("a",150,{...paused,seeking:true}),"none");
 assert.equal(g.observe("a",175,{...paused,seeking:true}),"none");
 assert.equal(g.observe("a",190,paused),"resume");
});

test("paused seeking cannot reset recovery indefinitely or get repeated drift seeks",()=>{
 const g=new PausedChannelRecovery();
 assert.equal(g.observe("drums",10,paused),"none");
 assert.equal(g.observe("drums",50,{...paused,seeking:true}),"none");
 assert.equal(g.observe("drums",109,{...paused,seeking:true}),"none");
 assert.equal(g.observe("drums",110,{...paused,seeking:true}),"resume");
 assert.equal(g.observe("drums",250,{...paused,seeking:true}),"none");
 assert.equal(needsRunningChannelResync({...paused,currentTime:1},2),false);
 assert.equal(needsRunningChannelResync({...running,seeking:true,currentTime:1},2),false);
 assert.equal(needsRunningChannelResync({...running,currentTime:1},2),true);
 assert.equal(needsRunningChannelResync({...running,currentTime:1.98},2),false);
});

test("a stale first lane cannot pull three retained running lanes backwards (actual WebKit failure geometry)",()=>{
 const vocal={...running,currentTime:2.414875284},drums={...running,currentTime:3.529433107};
 const bass={...drums},other={...drums};
 const a=selectRunningChannelAnchor([vocal,drums,bass,other]);assert.equal(a,drums);
 assert.deepEqual([vocal,drums,bass,other].filter(e=>needsRunningChannelResync(e,a!.currentTime)),[vocal]);
});
test("synchronized order is unchanged; no strict majority means no fabricated clock",()=>{
 const voice={...running,currentTime:11},drums={...running,currentTime:11.02};
 const bass={...running,currentTime:11.03},other={...running,currentTime:11.01};
 assert.equal(selectRunningChannelAnchor([voice,drums,bass,other]),voice);
 assert.equal(selectRunningChannelAnchor([voice,drums,{...bass,currentTime:12},{...other,currentTime:12}]),voice);
 assert.equal(selectRunningChannelAnchor([{...voice,seeking:true},drums,{...bass,paused:true},undefined]),drums);
 assert.equal(selectRunningChannelAnchor([undefined,{...voice,ended:true}]),undefined);
});

test("false WebKit EOF at 60s with two corroborating peers at 12s receives one bounded recovery",()=>{
 const dead={paused:true,ended:true,seeking:false,currentTime:60,duration:60};
 const voice={...running,currentTime:11.981496599,duration:60};
 const bass={...voice},other={...voice,currentTime:13.096054422};
 const anchor=selectPrematureEndRecoveryAnchor(dead,[voice,dead,bass,other]);assert.equal(anchor,voice);
 const g=new PausedChannelRecovery();
 assert.equal(g.observe("drums",0,dead,!!anchor),"none");
 assert.equal(g.observe("drums",75,dead,!!anchor),"resume");
 assert.equal(g.observe("drums",80,dead,!!anchor),"none");
 g.settled("drums");
 assert.equal(g.observe("drums",100,{...running,ended:false}),"none");
 assert.equal(g.observe("drums",200,dead,!!anchor),"none");
 assert.equal(g.observe("drums",275,dead,!!anchor),"fail");
});
test("no restart of true ending, short lane, one peer, or conflicting clocks",()=>{
 const dead={paused:true,ended:true,seeking:false,currentTime:60,duration:60};
 const lane=(currentTime:number)=>({...running,currentTime,duration:60});
 for(const peers of [[lane(59.7),lane(59.71),lane(59.72)],[lane(12),lane(13),lane(14)],[lane(12),undefined,undefined],[lane(12),lane(12.01),undefined,undefined]]){
  assert.equal(selectPrematureEndRecoveryAnchor(dead,[dead,...peers]),undefined);
 }
 const short={...dead,duration:10,currentTime:10};assert.equal(selectPrematureEndRecoveryAnchor(short,[short,lane(12),lane(12.01),lane(12.02)]),undefined);
 assert.equal(selectPrematureEndRecoveryAnchor({...dead,seeking:true},[dead,lane(12),lane(12.01),lane(12.02)]),undefined);
});

test("corroborated ended event can start one immediate recovery without a second RAF",()=>{
 const g=new PausedChannelRecovery();
 assert.equal(g.beginPrematureEnd("drums"),"resume");
 assert(g.isPending("drums"));
 assert.equal(g.beginPrematureEnd("drums"),"none");
 g.settled("drums");
 assert(!g.isPending("drums"));
 assert.equal(g.beginPrematureEnd("drums"),"fail");
 const next=new PausedChannelRecovery();
 assert.equal(next.beginPrematureEnd("drums"),"resume");
});
