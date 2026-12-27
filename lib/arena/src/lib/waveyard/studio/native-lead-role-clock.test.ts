import {test} from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
const mk=(id:string,bpm:number,frames:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:50},(_,i)=>i*60000/bpm)});
test("retain A singer, drums and bass and fit only other to native A",()=>{
 const a=mk("A",120,44100*100),b=mk("B",100,44100*40);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});
 assert(r.ok);assert.equal(r.plan.masterBpm,120);assert.equal(r.plan.durationFrames,a.frames);
 for(const p of r.plan.roles.filter(x=>x.native)){
  assert.equal(p.durationRatio,1);assert.equal(p.pitchSemitones,0);assert.deepEqual(p.passes,[{timelineStartFrame:0,durationFrames:a.frames,sourceOffsetFrame:0,sourceDurationFrames:a.frames,tempoMap:null}]);
 }
 const o=r.plan.roles.find(x=>x.role==="other")!;assert.equal(o.sourceId,"B");assert.equal(o.durationRatio,100/120);
 assert.equal(o.passes[0]!.sourceDurationFrames,b.frames);assert(o.passes.length>1);
 assert.equal(o.passes.at(-1)!.timelineStartFrame+o.passes.at(-1)!.durationFrames,a.frames);
 for(const p of o.passes)assert.equal(p.sourceOffsetFrame,0);
});
test("explicit reverse lead retains its singer and drum; replacements share a source clock",()=>{
 const a=mk("A",125,44100*40),b=mk("B",110,44100*100);
 const r=planNativeRoleClock({leadSourceId:"B",roleSourceIds:{vocals:"B",drums:"B",bass:"A",other:"A"},clocks:[a,b]});
 assert(r.ok);assert.equal(r.plan.masterBpm,110);assert.equal(r.plan.durationFrames,b.frames);
 const bass=r.plan.roles.find(x=>x.role==="bass")!,other=r.plan.roles.find(x=>x.role==="other")!;
 assert.equal(bass.sourceId,"A");assert.equal(other.sourceId,"A");assert.deepEqual(bass.passes,other.passes);
 assert.notEqual(bass.passes[0]!.tempoMap,other.passes[0]!.tempoMap);
});
test("abstain on low confidence or a first pass that would crop musical material",()=>{
 const a=mk("A",120,44100*20),b=mk("B",100,44100*40);
 const roleSourceIds={vocals:"A",drums:"A",bass:"B",other:"A"} as const;
 assert.equal(planNativeRoleClock({leadSourceId:"A",roleSourceIds,clocks:[a,b]}).ok,false);
 assert.equal(planNativeRoleClock({leadSourceId:"A",roleSourceIds,clocks:[{...a,confidence:.2},b]}).ok,false);
 assert.equal(planNativeRoleClock({leadSourceId:"B",roleSourceIds,clocks:[a,b]}).ok,false);
});
test("only verified cross-pulse evidence can select a new ratio and keep shared donor lanes",()=>{
 const a=mk("A",90,44100*90),b=mk("B",135,44100*120);
 const roleSourceIds={vocals:"A",drums:"A",bass:"B",other:"B"} as const;
 const pulse={periodMs:2*60000/90,windows:6,first:.5,second:.5,firstSupport:1,secondSupport:1};
 const crossPulse={leadBeats:2 as const,donorBeats:3 as const,durationRatio:1,lead:pulse,donor:{...pulse,periodMs:3*60000/135}};
 const x=planNativeRoleClock({leadSourceId:"A",roleSourceIds,clocks:[a,b],crossPulse,extendForCompleteDonor:true});
 assert(x.ok);assert.equal(x.plan.durationFrames,b.frames);
 assert.deepEqual(x.plan.roles.find(r=>r.role==="bass")!.passes,x.plan.roles.find(r=>r.role==="other")!.passes);
 assert.equal(x.plan.roles.find(r=>r.role==="bass")!.durationRatio,1);
 assert.equal(planNativeRoleClock({leadSourceId:"A",roleSourceIds,clocks:[a,b],crossPulse:{...crossPulse,donor:{...crossPulse.donor,secondSupport:.2}},extendForCompleteDonor:true}).ok,false);
 assert.equal(planNativeRoleClock({leadSourceId:"A",roleSourceIds,clocks:[a,b],crossPulse,extendForCompleteDonor:false}).ok,false);
});
test("native backing leads with complete donor singer and drum group; never double-warp the original tonal backing",()=>{
 const a=mk("A",100,44100*40),b=mk("B",102,44100*70);
 const roles={vocals:"B",drums:"B",bass:"A",other:"A"} as const;
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:roles,clocks:[a,b],extendForCompleteDonor:true});
 assert(r.ok);assert.equal(r.plan.masterBpm,100);
 const singer=r.plan.roles.find(x=>x.role==="vocals")!,drums=r.plan.roles.find(x=>x.role==="drums")!;
 assert.deepEqual(singer.passes,drums.passes);assert.equal(singer.passes[0]!.sourceOffsetFrame,0);
 assert.equal(singer.passes[0]!.sourceDurationFrames,b.frames);assert.equal(singer.durationRatio,1.02);
 for(const role of ["bass","other"]){const p=r.plan.roles.find(x=>x.role===role)!;assert(p.native);assert.equal(p.durationRatio,1);assert.equal(p.passes[1]!.timelineStartFrame,a.frames);}
 assert.equal(planNativeRoleClock({leadSourceId:"A",roleSourceIds:{...roles,bass:"B"},clocks:[a,b],extendForCompleteDonor:true}).ok,false);
});
test("incoming vocal uses a verified fractional clock rather than the one-percent dead zone",()=>{
 const precise=(id:string,bpm:number,sec:number):NativeRoleClock=>{
  const frames=44100*sec,g=Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>Math.round(15+i*60000/bpm+8*Math.sin(i)));
  return {...mk(id,123.047,frames),beatGridMs:g,bpmCandidates:[123.047,61.5235,246.094]};
 };
 const lead=precise("A",122.98,160),donor=precise("B",124.025,110);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"B",drums:"A",bass:"A",other:"A"},clocks:[lead,donor],extendForCompleteDonor:true});
 assert(r.ok);assert(r.plan.clockRefinement);assert(Math.abs(r.plan.roles.find(p=>p.role==="vocals")!.durationRatio-124.025/122.98)<.0001);
 assert.equal(r.plan.roles.find(p=>p.role==="vocals")!.passes[0]!.sourceDurationFrames,donor.frames);
 for(const p of r.plan.roles.filter(x=>x.native))assert.equal(p.durationRatio,1);
 const nativeSinger=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"B",other:"A"},clocks:[lead,donor],extendForCompleteDonor:true});
 assert(nativeSinger.ok);assert.equal(nativeSinger.plan.clockRefinement,undefined);
});
test("two donor rhythm roles cannot displace a native melody clock without complete melodic pulse evidence",()=>{
 const a=mk("A",100,44100*80),b=mk("B",110,44100*60);
 const roleSourceIds={vocals:"A",drums:"B",bass:"B",other:"A"} as const;
 const base={leadSourceId:"A",roleSourceIds,clocks:[a,b],extendForCompleteDonor:true};
 assert.equal(planNativeRoleClock(base).ok,false);
 const pulse={periodMs:600,windows:5,first:.3,second:.25,firstSupport:.8,secondSupport:.8};
 const x=planNativeRoleClock({...base,nativeMelodyPulse:pulse});assert(x.ok);assert.deepEqual(x.plan.nativeMelodyPulse,pulse);
 assert.deepEqual(x.plan.roles.find(p=>p.role==="drums")!.passes,x.plan.roles.find(p=>p.role==="bass")!.passes);
 assert.equal(planNativeRoleClock({...base,nativeMelodyPulse:{...pulse,secondSupport:.5}}).ok,false);
 assert.equal(planNativeRoleClock({...base,nativeMelodyPulse:{...pulse,periodMs:333}}).ok,false);
});

test("a non-unity two-role donor retains the verified fractional clock and exact native source",()=>{
 const precise=(id:string,bpm:number,coarse:number,sec:number):NativeRoleClock=>({
   ...mk(id,coarse,44100*sec),bpmCandidates:[coarse,coarse/2,coarse*2],
   beatGridMs:Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>Math.round(15+i*60000/bpm+8*Math.sin(i)))
 });
 const lead=precise("A",99.85,100,200),donor=precise("B",90.92,91,180);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"B",bass:"B",other:"A"},clocks:[lead,donor],extendForCompleteDonor:true,
 nativeMelodyPulse:{periodMs:600,windows:8,first:.5,second:.5,firstSupport:1,secondSupport:1}});
 assert(r.ok);assert(r.plan.clockRefinement);
 const d=r.plan.roles.find(p=>p.role==="drums")!, b=r.plan.roles.find(p=>p.role==="bass")!;
 assert(Math.abs(d.durationRatio-90.92/99.85)<.0001);assert.deepEqual(d.passes,b.passes);
 assert.equal(d.passes[0]!.sourceDurationFrames,donor.frames);
 for(const p of r.plan.roles.filter(p=>p.native))assert.equal(p.durationRatio,1);
});
test("a half/double-time candidate cannot erase a real two-percent native source tempo difference",()=>{
 const a={...mk("A",101.333,44100*100),bpmCandidates:[101.333,50.6665,202.666]};
 const b={...mk("B",103.359,44100*80),bpmCandidates:[103.359,51.6795,206.718]};
 const x=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",bass:"A",drums:"B",other:"B"},clocks:[a,b],extendForCompleteDonor:true});
 assert(x.ok);assert(Math.abs(x.plan.roles.find(r=>r.role==="drums")!.durationRatio-103.359/101.333)<1e-9);
 assert.equal(x.plan.octaveSnapCorrection,103.359/101.333);
 assert.equal(x.plan.roles.find(r=>r.role==="other")!.durationRatio,x.plan.roles.find(r=>r.role==="drums")!.durationRatio);
 assert.equal(x.plan.roles.find(r=>r.role==="vocals")!.durationRatio,1);
});

test("Deep backing is explicit, retains independent guitar and piano and rejects mixed backing",()=>{
 const a=mk("A",120,44100*10), b=mk("B",120,44100*20);
 const lead={...a,stemChecksums:{...a.stemChecksums,guitar:"5".repeat(64),piano:"6".repeat(64)}};
 const pick={vocals:"B",drums:"A",bass:"A",other:"A"};
 const input={leadSourceId:"A",clocks:[lead,b],roleSourceIds:pick,extendForCompleteDonor:true,nativeDeepBacking:true};
 const result=planNativeRoleClock(input);assert(result.ok);
 assert.equal(result.plan.roles.length,6);
 for(const role of ["guitar","piano"]){const extra=result.plan.roles.find(r=>r.role===role)!;assert(extra.native);assert.equal(extra.sourceId,"A");assert.equal(extra.durationRatio,1);assert.equal(extra.pitchSemitones,0);assert.deepEqual(extra.passes,result.plan.roles.find(r=>r.role==="bass")!.passes);}
 assert.equal(planNativeRoleClock({...input,clocks:[a,b]}).ok,false);
 assert.equal(planNativeRoleClock({...input,roleSourceIds:{...pick,drums:"B"}}).ok,false);
 const ordinary=planNativeRoleClock({...input,nativeDeepBacking:false});assert(ordinary.ok);assert.equal(ordinary.plan.roles.length,4);
});

test("out-of-range native fit reports the measured clock and refuses without inventing a ratio",()=>{
 const a=mk("A",123.047,44100*272),b=mk("B",82.031,44100*110);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"B",drums:"A",bass:"A",other:"A"},clocks:[a,b],extendForCompleteDonor:true});
 assert(!r.ok);
 assert.match(r.reason,/123\.05 BPM lead, 82\.03 BPM incoming/);
 assert.match(r.reason,/0\.667x duration ratio/);
 assert.match(r.reason,/No supported alternate pulse relationship/);
 assert.match(r.reason,/no audio was changed/);
});