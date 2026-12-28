import assert from "node:assert/strict";
import test from "node:test";
import {PausedChannelRecovery,needsRunningChannelResync} from "./paused-channel-recovery.ts";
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
