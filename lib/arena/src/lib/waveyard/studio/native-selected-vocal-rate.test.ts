import test from "node:test";import assert from "node:assert/strict";
import {createSelectedVocalFrequencyPlan,validateSelectedVocalFrequencyPlan,selectedVocalActivity,type SelectedVocalFrequencyWitness} from "./native-selected-vocal-rate";
import type {NativeRoleClock} from "./native-lead-role-clock";
import {renderNativeRoleStaticMaster} from "./native-lead-role-render";
const h=(n:string)=>n.repeat(64);
const clock=(id:string,sha:string,bpm:number,frames:number,stems:NativeRoleClock["stemChecksums"]):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:sha,frames,sampleRate:44100,bpm,confidence:1,beatGridMs:Array.from({length:120},(_,i)=>i*60000/bpm),bpmCandidates:[bpm,bpm/2,bpm*2],stemChecksums:stems});
const lead=clock("A",h("a"),123,44100*240,{drums:h("b"),bass:h("c"),other:h("d")});
const donor=clock("B",h("e"),83.35,44100*100,{vocals:h("f")});
const pulse=(bpm:number,train:number)=>({bpm,train,maxPhaseDegrees:20,quarterStrengths:[.2,.2,.2,.12]});
const band={alternate:pulse(124,.35),nominal:pulse(83.35,.07),double:pulse(166.7,.09),runnerStrength:.21};
const evidence:SelectedVocalFrequencyWitness={phase:"unverified",durationRatio:124/123,originalRatio:2*83.35/123,leadBpm:123,selectedVocalBpm:124,sourceEvidence:{vocalStartMs:1000,vocalEndMs:90000,retainedEnergyShare:.999,activeSeconds:80,thresholdDb:-32},leadPulse:{drums:pulse(123,.4),bass:pulse(123.04,.3)},voiceBands:{all:band,middle:band,upper:band},sources:{leadSourceId:"A",leadSourceChecksumSha256:h("a"),leadDrumChecksumSha256:h("b"),leadBassChecksumSha256:h("c"),leadOtherChecksumSha256:h("d"),donorSourceId:"B",donorSourceChecksumSha256:h("e"),donorVocalChecksumSha256:h("f")}};
test("frequency-only explicit plan preserves complete vocal, native backing and exact final prefix",()=>{
 const p=createSelectedVocalFrequencyPlan(lead,donor,evidence);assert(p);assert(validateSelectedVocalFrequencyPlan(p));
 const v=p.roles.find(r=>r.role==="vocals")!;assert.equal(v.preparedSourceFrames,donor.frames);assert.equal(v.passes[0]?.sourceDurationFrames,donor.frames);assert.equal(v.pitchSemitones,0);assert.equal(v.entryFrame,0);
 assert(v.passes.length===3);assert.equal(v.passes.at(-1)!.timelineStartFrame+v.passes.at(-1)!.durationFrames,lead.frames);
 for(const r of p.roles.filter(r=>r.native)){assert.deepEqual(r.passes,[{timelineStartFrame:0,durationFrames:lead.frames,sourceOffsetFrame:0,sourceDurationFrames:lead.frames,tempoMap:null}]);assert.equal(r.durationRatio,1)}
});
test("tampered phase, source identity, pitch and repeat geometry all fail",()=>{
 const p=createSelectedVocalFrequencyPlan(lead,donor,evidence);assert(p);
 for(const mutate of [
  (m:typeof p)=>{m.roles[0]!.entryFrame=1},
  (m:typeof p)=>{m.roles[0]!.pitchSemitones=1},
  (m:typeof p)=>{m.roles[0]!.passes[1]!.sourceOffsetFrame=1},
  (m:typeof p)=>{m.roles[2]!.stemChecksumSha256=h("a")},
  (m:typeof p)=>{m.nativeSelectedVocalFrequency!.voiceBands.upper.alternate.quarterStrengths[3]=0},
  (m:typeof p)=>{m.nativeManualVocalCue={entryMs:100,entryFrame:4410}},
 ]){
  const m=structuredClone(p);mutate(m);assert(!validateSelectedVocalFrequencyPlan(m));
  assert.throws(()=>renderNativeRoleStaticMaster(m,[]),/frequency audition geometry/);
 }
 assert.equal(createSelectedVocalFrequencyPlan({...lead,stemChecksums:{...lead.stemChecksums,other:h("a")}},donor,evidence),null);
 assert.equal(createSelectedVocalFrequencyPlan(lead,donor,{...evidence,originalRatio:1.2}),null);
});
test("source activity rejects a quiet or nonfinite performance and never trims audio",()=>{
 const pcm=new Float32Array(88200*50);for(let i=88200;i<pcm.length-88200;i++)pcm[i]=.1;
 const a=selectedVocalActivity(pcm);assert(a);assert.equal(a.vocalStartMs,1000);assert.equal(a.vocalEndMs,49000);assert(a.retainedEnergyShare>=.999);
 assert.equal(selectedVocalActivity(new Float32Array(pcm.length)),null);
 pcm[1]=NaN;assert.equal(selectedVocalActivity(pcm),null);
});

test("quiet alternative has a separately validated bounded geometry; cannot change ordinary plan",async()=>{
 const {validateSelectedVocalQuietArrangement}=await import("./native-selected-vocal-quiet-arrangement-geometry");
 const p=createSelectedVocalFrequencyPlan(lead,donor,evidence);assert(p);const v=p.roles.find(x=>x.role==="vocals")!;
 const end=v.preparedOutputFrames,from=end-100000,to=end-1000,removed=50000,outputFrames=to-from-removed;
 const w={phase:"drum-anchor-hypothesis-not-musical-verification" as const,trimFrames:11000,durationFrames:p.durationFrames,cycleFrames:end-removed,
 compactSpans:[{from,to,outputFrames}],drumTrainingMs:[210,220,215,210,220,215],heldout:["all","middle","upper"].map(band=>({quarter:3,band,beforeMs:220,afterMs:25,bassAfterMs:200})),quiet:{inputCapacityFrames:to-from,ratio:outputFrames/(to-from),leadingEnergyShare:1e-7}};
 assert(validateSelectedVocalQuietArrangement(p,w));assert(validateSelectedVocalFrequencyPlan(p));
 assert(!validateSelectedVocalQuietArrangement(p,{...w,cycleFrames:w.cycleFrames-1}));
 assert(!validateSelectedVocalQuietArrangement(p,{...w,compactSpans:[{...w.compactSpans[0]!,from:0}]}));
 assert(!validateSelectedVocalQuietArrangement(p,{...w,trimFrames:50000}));
 assert(!validateSelectedVocalQuietArrangement(p,{...w,heldout:w.heldout.map(x=>({...x,afterMs:100}))}));
});
