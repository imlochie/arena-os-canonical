import {test} from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
import {renderNativeRoleTrack,renderNativeRoleMix,renderNativeRoleStaticMaster,type NativeRolePcm} from "./native-lead-role-render";
const mk=(id:string,bpm:number,frames:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:50},(_,i)=>i*60000/bpm)});
test("native timing immutable, repeat same prepared donor prefix and render exact lead length",()=>{
 const a=mk("A",120,44100*3),b=mk("B",100,44100*1);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});
 assert(r.ok);
 const sources:NativeRolePcm[]=r.plan.roles.map(p=>({sourceId:p.sourceId,sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,role:p.role,sampleRate:44100,pcm:Float32Array.from({length:p.preparedSourceFrames*2},(_,i)=>Math.sin(i*.017)*.12)}));
 const x=renderNativeRoleMix(r.plan,sources);assert.equal(x.mix.pcm.length,a.frames*2);
 for(const s of sources.filter(s=>s.sourceId==="A"))assert.deepEqual(x.tracks[s.role],s.pcm);
 const o=r.plan.roles.find(x=>x.role==="other")!, first=o.passes[0]!,second=o.passes[1]!;
 const t=x.tracks.other;const q=2000*2,len=8000;
 assert.deepEqual(t.slice((first.timelineStartFrame*2)+q,(first.timelineStartFrame*2)+q+len),t.slice((second.timelineStartFrame*2)+q,(second.timelineStartFrame*2)+q+len));
 const bad={...sources.find(s=>s.role==="vocals")!,stemChecksumSha256:"0".repeat(64)};
 assert.throws(()=>renderNativeRoleTrack(r.plan.roles.find(p=>p.role==="vocals")!,bad,a.frames),/identity/);
});
test("longer replacement keeps the complete donor and native singer once, repeats native drums in place",()=>{
 const a=mk("A",120,44100*2),b=mk("B",120,44100*3);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"B",other:"B"},clocks:[a,b],extendForCompleteDonor:true});
 assert(r.ok);assert.equal(r.plan.durationFrames,b.frames);
 const sources:NativeRolePcm[]=r.plan.roles.map(p=>({sourceId:p.sourceId,sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,role:p.role,sampleRate:44100,pcm:Float32Array.from({length:p.preparedSourceFrames*2},(_,i)=>Math.sin(i*.017)*.12)}));
 const x=renderNativeRoleMix(r.plan,sources);assert.equal(x.mix.pcm.length,b.frames*2);
 const v=sources.find(s=>s.role==="vocals")!.pcm,drum=sources.find(s=>s.role==="drums")!.pcm;
 assert.deepEqual(x.tracks.vocals.slice(0,v.length),v);
 assert(x.tracks.vocals.slice(v.length).every(v=>v===0));
 assert.deepEqual(x.tracks.drums.slice(a.frames*2+5000,a.frames*2+9000),drum.slice(5000,9000));
 const donor=r.plan.roles.filter(p=>!p.native);
 assert(donor.every(p=>p.passes.length===1&&p.passes[0]!.sourceDurationFrames===b.frames));
});

test("group fader attenuates the audible sum, never source PCM or role timing",()=>{
 const a=mk("A",120,44100*2),b=mk("B",120,44100);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});
 assert(r.ok);
 const sources:NativeRolePcm[]=r.plan.roles.map(p=>({sourceId:p.sourceId,sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,role:p.role,sampleRate:44100,pcm:Float32Array.from({length:p.preparedSourceFrames*2},(_,i)=>Math.sin(i*.017)*(p.role==="other"?.12:.02))}));
 const baseline=renderNativeRoleStaticMaster(r.plan,sources);
 const fit={...r.plan,groupBalance:{status:"applied" as const,anchorSourceId:"A",fittedRoles:["other" as const],volume:{vocals:1,drums:1,bass:1,other:.501187},appliedDifferenceDb:-6,reason:"fixture"}};
 const mixed=renderNativeRoleStaticMaster(fit,sources);
 assert.equal(baseline.masterGain,1);assert.equal(mixed.masterGain,1);
 assert.equal(mixed.pcm.length,baseline.pcm.length);
 const other=renderNativeRoleTrack(r.plan.roles.find(p=>p.role==="other")!,sources.find(s=>s.role==="other")!,r.plan.durationFrames);
 for(let i=0;i<other.length;i++)assert(Math.abs((baseline.pcm[i]!-mixed.pcm[i]!)-other[i]!*(1-.501187))<1e-7);
 const raw=renderNativeRoleMix(fit,sources);
 assert.deepEqual(raw.tracks.other,other);
});

test("explicit measured vocal gap is exactly silent; a drum gap requires its own verified plan",()=>{
 const a=mk("A",120,44100*2),b=mk("B",120,44100);
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"B",drums:"A",bass:"A",other:"A"},clocks:[a,b]});
 assert(r.ok);const vocal=r.plan.roles.find(p=>p.role==="vocals")!,gap=4410;
 const source:NativeRolePcm={sourceId:vocal.sourceId,sourceChecksumSha256:vocal.sourceChecksumSha256,stemChecksumSha256:vocal.stemChecksumSha256,role:"vocals",sampleRate:44100,pcm:new Float32Array(b.frames*2)};
 const old=vocal.passes[1]!,next={...old,timelineStartFrame:old.timelineStartFrame+gap,durationFrames:old.durationFrames-gap,sourceDurationFrames:old.sourceDurationFrames-gap,tempoMap:donorClipTempoMap((old.sourceDurationFrames-gap)/44.1,(old.durationFrames-gap)/44.1,1)};
 const placement={...vocal,restartGapFrames:gap,passes:[vocal.passes[0]!,next]};
 assert.equal(renderNativeRoleTrack(placement,source,a.frames).length,a.frames*2);
 assert.throws(()=>renderNativeRoleTrack({...placement,restartGapFrames:gap+1},source,a.frames),/repeat/);
 // The low-level drum renderer needs quiet edges for an independent
 // repeated-drum diagnostic. The final master must additionally refuse
 // a donor drum restart without its source-bound rhythm proof.
 const drumPcm=new Float32Array(b.frames*2).fill(.3);
 assert.throws(()=>renderNativeRoleTrack({...placement,role:"drums"},{...source,role:"drums",pcm:drumPcm},a.frames),/restart edges/);
 const drumPlan=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"B",bass:"A",other:"A"},clocks:[a,b]});
 assert(drumPlan.ok);
 const d=drumPlan.plan.roles.find(p=>p.role==="drums")!;
 const unsupported={...drumPlan.plan,roles:drumPlan.plan.roles.map(p=>p===d?{...d,restartGapFrames:gap,passes:placement.passes}:p)};
 assert.throws(()=>renderNativeRoleStaticMaster(unsupported,[]),/verified repeated drum pocket/);
});

test("meter alias permits only its measured full backing restart gap, not a cut or unrelated role",()=>{
 const a=mk("A",120,44100*2),b=mk("B",120,44100*3),r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"B",drums:"B",bass:"A",other:"A"},clocks:[a,b],extendForCompleteDonor:true});assert(r.ok);
 const gap=11025,restart=a.frames+gap,n=r.plan.durationFrames-restart;
 const proof={nominalLeadBpm:80,nominalDonorBpm:120,aliasFactor:1.5,leadBpm:120,donorBpm:120,donorOriginalBpm:120,donorDrumBpm:120,durationRatio:1,entryFrames:0,nativeBassHalfBpm:60,leadQuarterStrengths:[.2,.2,.2,.2],nativeBassQuarterStrengths:[.2,.2,.2,.2],donorQuarterStrengths:[.2,.2,.2,.2],renderedDrumErrorMs:[0,0,0,0],renderedDrumStrengths:[.2,.2,.2,.2],backingRestart:{gapFrames:gap,restartFrame:restart,tailDb:[{role:"bass",rmsDb:-55,peakDb:-45},{role:"other",rmsDb:-55,peakDb:-45}]}};
 const plan={...r.plan,nativeMeterAlias:proof,roles:r.plan.roles.map(p=>p.native?{...p,nativeBackingRestartGapFrames:gap,passes:[p.passes[0]!,{timelineStartFrame:restart,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null}]}:p)};
 const sources:NativeRolePcm[]=plan.roles.map(p=>({sourceId:p.sourceId,sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,role:p.role,sampleRate:44100,pcm:new Float32Array(p.preparedSourceFrames*2).fill(.02)}));
 const out=renderNativeRoleMix(plan,sources);assert.equal(out.mix.pcm.length,b.frames*2);assert(out.tracks.bass.slice(a.frames*2,restart*2).every(v=>v===0));assert(out.tracks.other.slice(a.frames*2,restart*2).every(v=>v===0));assert(out.tracks.vocals.slice(a.frames*2,restart*2).every(v=>v!==0));assert.equal(out.tracks.bass[44100],out.tracks.bass[(restart*2)+44100]);
 assert.throws(()=>renderNativeRoleMix({...plan,nativeMeterAlias:undefined},sources),/restart/);assert.throws(()=>renderNativeRoleMix({...plan,nativeMeterAlias:{...proof,renderedDrumErrorMs:[0,0,0,80]}},sources),/Meter alias/);
});
