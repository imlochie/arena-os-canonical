import test from "node:test";
import assert from "node:assert/strict";
import {validateNativeMelodicRestartPlan,nativeMelodicRestartGrid} from "./native-melodic-restart";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
// Metadata-only clock and proof controls. No audio is generated.
function fixture(bpm=100):NativeRoleClockPlan{
 const sr=44100,lead=sr*100-2000,n=sr*145,period=60000/bpm,restartFrame=Math.round(Math.ceil(lead/44.1/period)*period*44.1),gapFrames=restartFrame-lead;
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