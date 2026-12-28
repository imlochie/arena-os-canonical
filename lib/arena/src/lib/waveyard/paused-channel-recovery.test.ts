import assert from "node:assert/strict";
import test from "node:test";
import {PausedChannelRecovery} from "./paused-channel-recovery.ts";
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
 assert.equal(g.observe("a",999,{...paused,seeking:true}),"none");
 assert.equal(g.observe("a",1000,paused),"none");
 assert.equal(g.observe("a",1075,paused),"resume");
});
