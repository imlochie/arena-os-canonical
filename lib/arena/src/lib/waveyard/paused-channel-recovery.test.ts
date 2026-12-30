import assert from "node:assert/strict";
import test from "node:test";
import {AmbiguousBankClockGuard,PausedChannelRecovery,needsRunningChannelResync,selectRunningChannelAnchor,selectPrematureEndRecoveryAnchor,selectRetainedPeerClock,RecoveredPeerClockGuard,RunningChannelDriftGuard} from "./paused-channel-recovery.ts";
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

// Exact hosted WebKit split after the isolated PCM lane was scheduled. The
// recovered lane must not cast a phantom fourth vote, nor may the stale
// first peer rewind both retained lanes.
test("retained strict majority excludes only the recovered lane",()=>{
 const first={...running,currentTime:1.300317461},bass={...running,currentTime:2.229115647},other={...running,currentTime:2.321995465};
 assert.equal(selectRetainedPeerClock([first,bass,other]),undefined);
 const settled={...other,currentTime:2.26};
 assert.equal(selectRetainedPeerClock([first,bass,settled]),bass);
 assert.equal(selectRetainedPeerClock([first,bass,settled,undefined]),undefined);
});
test("transient split clears, retained peer disagreement never remains silently playing",()=>{
 const g=new RecoveredPeerClockGuard();
 assert.equal(g.observe(0,1.25968,[1.3003,2.2291,2.32199]),"pending");
 assert.equal(g.observe(75,1.33468,[1.37,1.38,1.39]),"aligned");
 assert.equal(g.observe(100,1.35968,[1.40,1.42,2.6]),"pending");
 assert.equal(g.observe(299,1.55968,[1.59,1.62,2.8]),"pending");
 assert.equal(g.observe(300,1.55968,[1.59,1.62,2.8]),"fail");
});

test("one decoder clock quantum cannot trigger a seek cascade; confirmed single-lane split is recovered",()=>{
 const g=new RunningChannelDriftGuard();
 assert.equal(g.observe("other",0,.09288),"none");assert.equal(g.observe("other",35,0),"none");
 assert.equal(g.observe("other",100,-.09288),"none");assert.equal(g.observe("other",130,.09288),"none");
 // Measured baseline WebKit 7.3375 vs retained 6.3158 sec.
 assert.equal(g.observe("other",200,1.021678),"none");assert.equal(g.observe("other",250,1.021678),"none");
 // First positive observation was 130, sustained since then.
 assert.equal(g.observe("other",310,1.021678),"recover");
 assert.equal(g.observe("other",315,null),"none");
});
test("small persistent drift gets a bounded correction, not one seek per RAF",()=>{
 const g=new RunningChannelDriftGuard();
 assert.equal(g.observe("bass",0,.10),"none");assert.equal(g.observe("bass",90,.10),"none");assert.equal(g.observe("bass",155,.10),"seek");
 for(let t=160;t<500;t+=16)assert.equal(g.observe("bass",t,.10),"none");
 assert.equal(g.observe("bass",510,.18),"recover");
});

test("missing quorum briefly preserves measured drift, agreement and stale observations reset it",()=>{
 const g=new RunningChannelDriftGuard();
 assert.equal(g.observe("other",0,1),"none");
 assert.equal(g.observe("other",40,1),"none");
 assert.equal(g.observe("other",100,null),"none");
 assert.equal(g.observe("other",160,1),"recover");
 assert.equal(g.observe("other",170,0),"none");
 assert.equal(g.observe("other",180,1),"none");
 assert.equal(g.observe("other",400,1),"none");
});

test("two incompatible running clock clusters stop at the last corroborated cue without choosing either",()=>{
 const g=new AmbiguousBankClockGuard(1);
 const lanes=(...t:number[])=>t.map(currentTime=>({paused:false,seeking:false,ended:false,currentTime}));
 assert.equal(g.observe(0,lanes(1.2,1.2,1.21,1.2)),"clear");
 assert.equal(g.cue,1.2);
 assert.equal(g.observe(50,lanes(1.25,1.25,2.3,2.3)),"pending");
 for(const at of [100,150,200,250,300])assert.equal(g.observe(at,lanes(1.25,1.25,2.3,2.3)),"pending");
 assert.equal(g.observe(350,lanes(1.5,1.5,2.55,2.55)),"fail");assert.equal(g.cue,1.2);
});
test("a single outlier, decoder-sized reporting variation, incomplete seeking, and sparse observations never authorize an ambiguous-bank stop",()=>{
 const g=new AmbiguousBankClockGuard(1);
 const lanes=(...t:number[])=>t.map(currentTime=>({paused:false,seeking:false,ended:false,currentTime}));
 assert.equal(g.observe(0,lanes(1,1,1,2)),"clear");
 assert.equal(g.observe(50,lanes(1.1,1.19,1.19,1.28)),"clear");
 assert.equal(g.observe(100,lanes(1,1,2,2)),"pending");
 assert.equal(g.observe(700,lanes(1,1,2,2)),"pending");
 assert.equal(g.observe(750,[...lanes(1,1,2),{...lanes(2)[0]!,seeking:true}]),"clear");
 assert.equal(g.observe(800,lanes(1,1,2,2)),"pending");
 assert.equal(g.observe(900,lanes(1,1,1,2)),"clear");
});

import {AdvancingBankClockGuard} from "./paused-channel-recovery.ts";
test("equal stationary decoders cannot authorize a seek on an advancing peer or overwrite the trusted cue",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:1.74149})),g=new AdvancingBankClockGuard<typeof lanes[number]>(1.74149);
 assert.equal(g.observe(0,lanes).anchor,undefined);
 for(const x of lanes)x.currentTime+=.093;
 assert.equal(g.observe(100,lanes).anchor,lanes[0]);const accepted=g.cue;
 // Three peers now hold their old reported values; bass advances.
 lanes[2]!.currentTime+=.093;g.observe(150,lanes);
 lanes[2]!.currentTime+=.093;g.observe(200,lanes);
 lanes[2]!.currentTime+=.929;const pending=g.observe(250,lanes);
 assert.equal(pending.anchor,undefined);assert.equal(pending.cue,accepted);assert.equal(pending.status,"pending");
 for(let t=300;t<=550;t+=50){lanes[2]!.currentTime+=.05;const a=g.observe(t,lanes);assert.equal(a.anchor,undefined);if(t===550)assert.equal(a.status,"fail");}
 assert.equal(g.cue,accepted);
});
test("a real one-lane jump is not progress; three advancing peers independently retain authority",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:0})),g=new AdvancingBankClockGuard<typeof lanes[number]>(0);
 g.observe(0,lanes);
 for(const x of lanes)x.currentTime=.093;assert.equal(g.observe(100,lanes).anchor,lanes[0]);
 for(const x of lanes)x.currentTime+=.093;lanes[3]!.currentTime+=1.05;
 const a=g.observe(200,lanes);assert.equal(a.anchor,lanes[0]);assert.equal(a.cue,.186);
 g.invalidate(lanes[3]!);assert.equal(g.observe(210,lanes).anchor,lanes[0]);
});
test("blocked observations do not prove stale disagreement; decoder-quantum disagreement does not fail closed",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:0})),g=new AdvancingBankClockGuard<typeof lanes[number]>(0);
 g.observe(0,lanes);
 for(let t=50;t<1000;t+=50){lanes.forEach((x,i)=>x.currentTime=t/1000+(i%2)*.093);assert.notEqual(g.observe(t,lanes).status,"fail");}
 lanes[0]!.currentTime+=1;lanes[1]!.currentTime+=1;
 g.observe(1000,lanes);assert.equal(g.observe(1500,lanes).status,"pending");
});
test("a persistent discrepancy never matures into a correction while the corroborated cue is held",()=>{
 const g=new RunningChannelDriftGuard();
 assert.equal(g.observe("bass",0,.15,true),"none");
 assert.equal(g.observe("bass",75,.15,false),"none");
 assert.equal(g.observe("bass",150,.22,false),"none");
 assert.equal(g.observe("bass",225,.31,false),"none");
 assert.equal(g.observe("bass",250,.31,true),"recover");
});
test("a persistent advancing staircase without a quorum fails at the last accepted cue despite crossings of the severe split threshold",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:2})),g=new AdvancingBankClockGuard<typeof lanes[number]>(2);
 for(let n=0;n<=700;n+=20){
  const step=Math.floor(n/40),offset=step%2===0?[0,.08,.16,.24]:[0,.08,.20,.28];
  lanes.forEach((x,i)=>x.currentTime=2+step*.04+offset[i]!);const result=g.observe(n,lanes);
  assert.equal(result.anchor,undefined);assert.equal(result.cue,2);assert.equal(result.status,n<650?"pending":"fail");
 }
});
test("a transient no-quorum staircase cannot fail or authorize a correction, and an advancing majority clears the fault",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:2})),g=new AdvancingBankClockGuard<typeof lanes[number]>(2);
 for(let n=0;n<=360;n+=20){
  const step=Math.floor(n/40),offset=step%2===0?[0,.08,.16,.24]:[0,.08,.20,.28];
  lanes.forEach((x,i)=>x.currentTime=2+step*.04+offset[i]!);assert.equal(g.observe(n,lanes).status,"pending");
 }
 // The held equal report is not a healthy new majority. Wait for actual advancement.
 lanes.forEach(x=>x.currentTime=2.64);g.observe(400,lanes);
 lanes.forEach(x=>x.currentTime=2.68);const settled=g.observe(440,lanes);
 assert.equal(settled.status,"clear");assert.ok(settled.anchor);
 // A new staircase cannot inherit the previous episode's spent budget.
 for(let n=460;n<=1000;n+=20){
  const step=Math.floor((n-460)/40),offset=step%2===0?[0,.08,.16,.24]:[0,.08,.20,.28];
  lanes.forEach((x,i)=>x.currentTime=2.70+step*.04+offset[i]!);assert.notEqual(g.observe(n,lanes).status,"fail");
 }
});
test("sub-150ms reports, incomplete banks and observation gaps cannot mature the prolonged no-authority fault",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:2})),g=new AdvancingBankClockGuard<typeof lanes[number]>(2);
 for(let n=0;n<=1200;n+=20){lanes.forEach((x,i)=>x.currentTime=2+n/1000+(i%2)*.14);assert.notEqual(g.observe(n,lanes).status,"fail");}
 const stair=(n:number)=>lanes.forEach((x,i)=>x.currentTime=3+n/1000+[0,.08,.16,.24][i]!);
 for(let n=1220;n<=1700;n+=20){stair(n);assert.notEqual(g.observe(n,lanes).status,"fail");}
 stair(2050);assert.equal(g.observe(2050,lanes).status,"pending");
 for(let n=2070;n<=2500;n+=20){stair(n);assert.notEqual(g.observe(n,lanes).status,"fail");}
 lanes[3]!.seeking=true;stair(2520);assert.notEqual(g.observe(2520,lanes).status,"fail");lanes[3]!.seeking=false;
 for(let n=2540;n<=3000;n+=20){stair(n);assert.notEqual(g.observe(n,lanes).status,"fail");}
});
test("an unresolved large bank split survives intermittent valid peer majorities without weakening the isolated correction threshold",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:2})),g=new AdvancingBankClockGuard<typeof lanes[number]>(2),drift=new RunningChannelDriftGuard();
 let lastAuthority:number|null=null,firstFail:number|null=null;const actions:string[]=[];
 for(let n=0;n<=2400;n+=10){
  const step=Math.floor(n/40),narrow=step%9<3,offset=n<200?[0,0,0,0]:[1.05,0,.04,narrow?.06:.08];
  lanes.forEach((x,i)=>x.currentTime=2+step*.04+offset[i]!);const a=g.observe(n,lanes);
  if(a.status==="fail"&&firstFail===null)firstFail=n;
  if(n%50===0){const canAct=!!a.anchor&&lastAuthority!==null&&a.cue-lastAuthority>=.015;if(a.anchor)lastAuthority=a.cue;
   const action=drift.observe("vocal",n,a.anchor?lanes[0]!.currentTime-a.anchor.currentTime:null,canAct);
   if(action!=="none")actions.push(action);
  }
 }
 assert.equal(firstFail,1100,"900ms unresolved complete-bank spread after fault, not a guessed peer correction");
 assert.deepEqual(actions,[],"the independent intermittent-majority case did not establish enough single-lane correction authority");
});
test("whole-bank large-spread evidence survives excluded-target queries but never stops a short corroborated single-lane repair",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:2})),g=new AdvancingBankClockGuard<typeof lanes[number]>(2);
 for(let n=0;n<=100;n+=20){lanes.forEach(x=>x.currentTime=2+n/1000);g.observe(n,lanes);}
 for(let n=120;n<=1020;n+=20){lanes.forEach((x,i)=>x.currentTime=2+n/1000+(i===0?1.05:0));const a=g.observe(n,lanes);assert.equal(a.status,n<1020?"clear":"fail");
   // A target-only retry authority read can be valid without verifying the excluded lane.
   if(n<1020)assert.ok(g.observe(n,lanes.slice(1),1,false).anchor||n===120);
 }
 const short=new AdvancingBankClockGuard<typeof lanes[number]>(4);
 lanes.forEach(x=>x.currentTime=4);short.observe(0,lanes);
 for(let n=20;n<=360;n+=20){lanes.forEach((x,i)=>x.currentTime=4+n/1000+(i===0?.8:0));assert.notEqual(short.observe(n,lanes).status,"fail");}
 // Recovered/native peer observer doesn't present a whole native bank.
 for(let n=380;n<=1600;n+=20){lanes.slice(1).forEach(x=>x.currentTime=4+n/1000);assert.notEqual(short.observe(n,lanes.slice(1),1,false).status,"fail");}
});
test("genuine full-bank agreement or interrupted observations erase the unresolved spread proof",()=>{
 const lanes=[0,1,2,3].map(()=>({...running,currentTime:2})),g=new AdvancingBankClockGuard<typeof lanes[number]>(2);
 const run=(from:number,to:number,shift:number)=>{for(let n=from;n<=to;n+=20){lanes.forEach((x,i)=>x.currentTime=2+n/1000+(i===0?shift:0));assert.notEqual(g.observe(n,lanes).status,"fail");}};
 run(0,100,0);run(120,760,.6);run(780,860,0);run(880,1500,.6);
 // 300ms gap means continuous evidence is absent.
 run(1800,2400,.6);lanes[0]!.seeking=true;assert.notEqual(g.observe(2420,lanes).status,"fail");lanes[0]!.seeking=false;
 run(2440,3000,.6);
});
