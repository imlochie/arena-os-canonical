import test from "node:test";
import assert from "node:assert/strict";
import {validateNativeMelodicRestartPlan,nativeMelodicRestartGrid,type LegacyNativeMelodicRestart} from "./native-melodic-restart";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
// Metadata-only clock and proof controls. No audio is generated.
type LegacyPlan=NativeRoleClockPlan&{nativeMelodicRestart:LegacyNativeMelodicRestart};
function fixture(bpm=100,leadSeconds=100):LegacyPlan{
 const sr=44100,lead=sr*leadSeconds-2000,n=sr*(leadSeconds+45),period=60000/bpm,restartFrame=Math.round(Math.ceil(lead/44.1/period)*period*44.1),gapFrames=restartFrame-lead;
 // Near 100 sec must end just before a full pulse. Choose a bounded frame geometry.
 const source="a".repeat(64),drumHash="b".repeat(64),donor="c".repeat(64);
 const first={timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null};
 const base={sourceId:"lead",sourceChecksumSha256:source,stemChecksumSha256:drumHash,preparedSourceFrames:lead,preparedOutputFrames:lead,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0};
 const ratio=1.25,donorFrames=Math.round(n/ratio);
 const fitted={sourceId:"donor",sourceChecksumSha256:donor,stemChecksumSha256:donor,preparedSourceFrames:donorFrames,preparedOutputFrames:n,native:false,durationRatio:ratio,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:donorFrames,tempoMap:donorClipTempoMap(donorFrames/44.1,n/44.1,ratio)}]};
 const pulse=(bpm:number)=>({bpm,train:.25,runner:{bpm:bpm+1,strength:.1,phaseDegrees:0},quarters:Array.from({length:4},()=>({strength:.2,phaseDegrees:0})),maxPhaseDegrees:0,stable:true});
 const row={strength:.2,errorMs:10},quiet={training:{strength:.2,phaseDegrees:0},quarters:Array.from({length:4},()=>({...row})),before:row,head:{strength:.04,errorMs:50},quietHead:true,firstActive:{start:10000,...row}};
 const edge={rmsDb:-65,peakDb:-50};
 const roles:NativeRolePlacement[]=[{...base,role:"vocals",passes:[first]},{...base,role:"drums",nativeBackingRestartGapFrames:gapFrames,passes:[first,{timelineStartFrame:restartFrame,durationFrames:n-restartFrame,sourceOffsetFrame:0,sourceDurationFrames:n-restartFrame,tempoMap:null}]},{...fitted,role:"bass"},{...fitted,role:"other"}];
 return {leadSourceId:"lead",masterBpm:bpm,durationFrames:n,roles,nativeMelodicRestart:{sourceId:"lead",sourceChecksumSha256:source,drumChecksumSha256:drumHash,sourceFrames:lead,bpm,interceptMs:0,nativeFull:pulse(bpm),nativeDouble:pulse(bpm*2),originalDouble:pulse(bpm*2),restartFrame,gapFrames,edge:{tail:edge,end20:edge,end5:edge,head:edge,mode:"quiet-tail"},headLevels:[-50,-49,-47,-45],fullPulse:quiet,doublePulse:quiet}};
}
test("verified native drum restart keeps complete donor and one native vocal pass",()=>{
 const plan=fixture();assert.equal(validateNativeMelodicRestartPlan(plan),true);assert.ok(nativeMelodicRestartGrid(plan)!.length>200);
});
test("reject changed restart gap, skipped original and fabricated second vocal",()=>{
 const p=fixture(),e=p.nativeMelodicRestart!;
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,gapFrames:e.gapFrames+1}}),false);
 const altered=structuredClone(p);altered.roles[1]!.passes[0]!.durationFrames--;assert.equal(validateNativeMelodicRestartPlan(altered),false);
 const repeated=structuredClone(p);repeated.roles[0]!.passes.push({...repeated.roles[1]!.passes[1]!});assert.equal(validateNativeMelodicRestartPlan(repeated),false);
});
test("quiet intro is only accepted with independently active returning pulse",()=>{
 const p=fixture(),e=p.nativeMelodicRestart!;
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,fullPulse:{...e.fullPulse,firstActive:undefined}}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,headLevels:[-30,-30,-30,-30]}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,originalDouble:{...e.originalDouble,bpm:202}}}),false);
});


test("physical 133 BPM and corroborated 266 BPM subdivision retain the same restart gates",()=>{
 const p=fixture(133),e=p.nativeMelodicRestart!;
 assert.equal(validateNativeMelodicRestartPlan(p),true);
 assert.ok(nativeMelodicRestartGrid(p)!.length>300);
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,originalDouble:{...e.originalDouble,bpm:265.5}}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,nativeDouble:{...e.nativeDouble,stable:false}}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...p,nativeMelodicRestart:{...e,doublePulse:{...e.doublePulse,quarters:e.doublePulse.quarters.map(q=>({...q,errorMs:36}))}}}),false);
 const out=fixture(241);assert.equal(validateNativeMelodicRestartPlan(out),false);
});
import {melodicSubdivisionClock} from "./native-melodic-restart";
test("a verified physical subdivision preserves two-pulse restart cycles without claiming a semantic accent",()=>{
 const p=fixture(),e=p.nativeMelodicRestart!;
 const raw={...e.doublePulse,head:{strength:.2,errorMs:10},quietHead:false,firstActive:undefined};
 const extended:LegacyPlan={...p,nativeMelodicRestart:{...e,nativeFull:{...e.nativeFull,stable:false,train:.03},physicalSubdivisionOnly:{acceptedSemanticBpm:100,originalTimeline:raw}}};
 assert.equal(validateNativeMelodicRestartPlan(extended),true);
 assert.deepEqual(nativeMelodicRestartGrid(extended),nativeMelodicRestartGrid(p));
 assert.equal(validateNativeMelodicRestartPlan({...extended,nativeMelodicRestart:{...extended.nativeMelodicRestart!,physicalSubdivisionOnly:undefined}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...extended,nativeMelodicRestart:{...extended.nativeMelodicRestart!,nativeFull:e.nativeFull}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...extended,nativeMelodicRestart:{...extended.nativeMelodicRestart!,physicalSubdivisionOnly:{acceptedSemanticBpm:101,originalTimeline:raw}}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...extended,nativeMelodicRestart:{...extended.nativeMelodicRestart!,physicalSubdivisionOnly:{acceptedSemanticBpm:100,originalTimeline:{...raw,quietHead:true}}}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...extended,nativeMelodicRestart:{...extended.nativeMelodicRestart!,physicalSubdivisionOnly:{acceptedSemanticBpm:100,originalTimeline:{...raw,training:{...raw.training,phaseDegrees:70}}}}}),false);
 assert.equal(validateNativeMelodicRestartPlan({...extended,nativeMelodicRestart:{...extended.nativeMelodicRestart!,doublePulse:{...e.doublePulse,quarters:e.doublePulse.quarters.map(q=>({...q,errorMs:40}))}}}),false);
});
test("actual measured post-punk source pulse evidence supports the physical subdivision but not a conflicting source phase",()=>{
 // Aggregate acoustic observations from full CC0 production evidence 7a33.
 // No recording or musical material is encoded here.
 const bpm=199.99264;
 const pulse=(train:number,phases:number[],strengths:number[],maxPhaseDegrees:number)=>({bpm,train,runner:{bpm:198,strength:.06,phaseDegrees:0},quarters:phases.map((phaseDegrees,i)=>({phaseDegrees,strength:strengths[i]!})),maxPhaseDegrees,stable:true});
 const drums=pulse(.4149,[7.23,8.53,10.48,13.69],[.388,.444,.465,.397],5.79);
 const original=pulse(.3012,[6.63,7.97,12.9,22.66],[.254,.358,.328,.316],15.31);
 assert.equal(melodicSubdivisionClock({acceptedSemanticBpm:99.974,nativeDouble:drums,originalDouble:original}),bpm/2);
 assert.equal(melodicSubdivisionClock({acceptedSemanticBpm:99.974,nativeDouble:drums,originalDouble:{...original,quarters:original.quarters.map(q=>({...q,phaseDegrees:q.phaseDegrees+90}))}}),null);
 assert.equal(melodicSubdivisionClock({acceptedSemanticBpm:99.974,nativeDouble:drums,originalDouble:{...original,stable:false}}),null);
});

import {fitNativeMelodicRestart,type NativeMelodicRestartRefusal} from "./native-melodic-restart";
import {weightedPulseEnvelope} from "./native-coherent-pulse";
import {renderNativeRoleTrack} from "./native-lead-role-render";
test("production restart planner accepts a physically corroborated pulse train and keeps the native drum samples",()=>{
 const p=fixture(100,190),e=p.nativeMelodicRestart!,base={...p,nativeMelodicRestart:undefined};
 const lead=base.roles.find(r=>r.role==="drums")!,sr=44100;
 const frames=e.sourceFrames,pcm=new Float32Array(frames*2),original=new Float32Array(frames*2);
 // Stationary non-musical diagnostic transients at 200 pulses/minute,
 // without an alternating accent. Independent original view has an
 // additional frequency component but the same physical onset sequence.
 for(let t=.15;t<frames/sr-.15;t+=.3){
  const start=Math.round(t*sr);
  for(let i=0;i<2205;i++){
   const x=i/sr,env=Math.exp(-x*100),v=.4*env*Math.sin(2*Math.PI*140*x),
    w=v+.13*env*Math.sin(2*Math.PI*700*x);
   pcm[(start+i)*2]=pcm[(start+i)*2+1]=v;
   original[(start+i)*2]=original[(start+i)*2+1]=w;
  }
 }
 const first=lead.passes[0]!,d={...lead,nativeBackingRestartGapFrames:undefined,passes:[first,{timelineStartFrame:frames,durationFrames:p.durationFrames-frames,sourceOffsetFrame:0,sourceDurationFrames:p.durationFrames-frames,tempoMap:null}]};
 const plan={...base,roles:base.roles.map(r=>r.role==="drums"?d:r)};
 const clock={sourceId:"lead",sourceChecksumSha256:lead.sourceChecksumSha256,stemChecksums:{drums:lead.stemChecksumSha256},frames,sampleRate:44100 as const,bpm:100,confidence:1,beatGridMs:Array.from({length:Math.floor(frames/44.1/600)},(_,i)=>600*i)};
 const reasons:NativeMelodicRestartRefusal[]=[];
 const nativeDrums={role:"drums" as const,sourceId:"lead",sourceChecksumSha256:lead.sourceChecksumSha256,stemChecksumSha256:lead.stemChecksumSha256,sampleRate:sr as 44100,pcm};
 const result=fitNativeMelodicRestart({plan,clocks:[clock],nativeDrums,nativeOriginal:weightedPulseEnvelope(original)},r=>reasons.push(r));
 assert.ok(result,JSON.stringify(reasons));assert.ok(result.nativeMelodicRestart&&result.nativeMelodicRestart.kind===undefined&&result.nativeMelodicRestart.physicalSubdivisionOnly);
 assert.deepEqual(result.roles.find(r=>r.role==="vocals"),plan.roles.find(r=>r.role==="vocals"));
 assert.deepEqual(result.roles.filter(r=>!r.native),plan.roles.filter(r=>!r.native));
 const role=result.roles.find(r=>r.role==="drums")!,proof=result.nativeMelodicRestart!;
 assert.equal(role.passes[0]!.sourceDurationFrames,frames);
 const rendered=renderNativeRoleTrack(role,nativeDrums,result.durationFrames);
 assert.equal(rendered.length,result.durationFrames*2);
 assert.ok(rendered.subarray(frames*2,proof.restartFrame*2).every(v=>v===0));
 assert.ok(pcm.every((v,i)=>v===rendered[i]),"quiet-edged native first pass is sample-identical");
 const second=role.passes[1]!,trim=4410;
 assert.ok(rendered.subarray(second.timelineStartFrame*2,(second.timelineStartFrame+second.durationFrames-trim)*2).every((v,i)=>v===pcm[i]),"the returning drum performance is not warped or shifted independently");
 // Strong non-quiet material at the actual beginning remains a refusal.
 pcm.fill(.2,0,4410*2);
 const unsafe=fitNativeMelodicRestart({plan,clocks:[clock],nativeDrums,nativeOriginal:weightedPulseEnvelope(original)},r=>reasons.push(r));
 assert.equal(unsafe,null);assert.equal(reasons.at(-1)?.stage,"quiet-edges");

});
