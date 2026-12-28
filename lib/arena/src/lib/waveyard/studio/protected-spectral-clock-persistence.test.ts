import test from "node:test";
import assert from "node:assert/strict";
import {PROTECTED_SPECTRAL_CLOCK_MODE,validateNativeProtectedSpectralPlan,spectralLaneProofAccepted} from "./protected-spectral-clock-geometry";
import {prepareWholeRoleSource,donorClipTempoMap,createPersistedClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange,preparedRoleModeMatchesStem} from "./local-tempo-map";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {protectedSpectralClockStretch} from "../elastic-spectral-clock";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import {preparedRangeSourceBinding} from "./prepared-range-binding";
const mode=PROTECTED_SPECTRAL_CLOCK_MODE,sr=44100;
function source(frames:number,hz:number){return Float32Array.from({length:frames*2},(_,i)=>.12*Math.sin(2*Math.PI*hz*Math.floor(i/2)/sr));}
function role(role:NativeRolePlacement["role"],n:number,r:number,entry:number,native=false):NativeRolePlacement{
 const out=Math.round(n*r), checksum=({vocals:"1",drums:"2",bass:"3",other:"4",guitar:"5",piano:"6"})[role].repeat(64);
 return {role,native,sourceId:native?"A":"B",sourceChecksumSha256:(native?"a":"b").repeat(64),stemChecksumSha256:checksum,preparedSourceFrames:n,preparedOutputFrames:out,entryFrame:entry,durationRatio:r,pitchSemitones:0,...(native?{}:{renderMode:mode}),passes:[{timelineStartFrame:entry,durationFrames:out,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:native?null:donorClipTempoMap(n/44.1,out/44.1,r)}]};
}
function rawProof(){
 const p={spectra:Array.from({length:4},()=>({checked:14,beforeCosineP10:.92,afterCosineP10:.99,beforePeakShareP10:.90,afterPeakShareP10:.98,channels:[{checked:14,beforeCosineP10:.92,afterCosineP10:.99,beforePeakShareP10:.90,afterPeakShareP10:.98},{checked:0,beforeCosineP10:null,afterCosineP10:null,beforePeakShareP10:null,afterPeakShareP10:null}] as [import("./protected-spectral-clock-geometry").SpectralChannelQuarter,import("./protected-spectral-clock-geometry").SpectralChannelQuarter]})),attacks:Array.from({length:4},()=>({checked:20,lostBefore:2,lostAfter:0,beforeTimingP90Ms:18,afterTimingP90Ms:0,peakErrorP90Db:0}))};
 return p;
}
/** Geometry controls only: these constructed proof rows test rejection and
 * identity binding; they are not measured evidence for the source fixture. */
function planFixture(){
 const n=48*sr,r=1.13,out=Math.round(n*r),roles=[role("vocals",out,1,0,true),role("drums",out,1,0,true),role("bass",n,r,0),role("other",n,r,0)];
 const phase={first:{coverage:1,sourceCoverage:1,leadCoverage:1,trainingOffsetBeats:0,quarter:Array.from({length:4},()=>({events:21,meanAbsoluteBeats:0,p90AbsoluteBeats:0,medianSignedBeats:0})),stable:true},repeats:[]};
 const levels=Array.from({length:4},()=>({active:90,activeMedianDb:0,activeP90AbsDb:.2,quiet:0,quietSourceP90Db:null,quietPreparedP90Db:null}));
 const pitch={verified:true,quarters:Array.from({length:4},()=>({n:50,eligible:52,exact:.94,medianSimilarity:.99}))};
 return {leadSourceId:"A",durationFrames:out,masterBpm:106.19,roles,nativeMelodicGroupClock:{bass:phase,other:phase,actualPairedAttacks:Array.from({length:4},()=>({active:14,matched:13,coverage:13/14,medianRelativeMs:0,p90RelativeMs:10,p90BassMs:10,p90DrumsMs:10})),bassLevels:levels,otherLevels:levels,pitchChecks:{bass:pitch,other:pitch},spectralClockRender:{version:mode,sourceId:"B",sourceChecksumSha256:"b".repeat(64),bassChecksumSha256:"3".repeat(64),otherChecksumSha256:"4".repeat(64),sourceFrames:n,preparedFrames:out,ratio:r,bass:rawProof(),other:rawProof()}}} satisfies NativeRoleClockPlan;
}
test("both exact roles with independent pitch, dynamics and four-quarter attack proof are mandatory",()=>{
 const plan=planFixture();assert(validateNativeProtectedSpectralPlan(plan));assert(spectralLaneProofAccepted(rawProof()));
 const mutators:Array<(p:NativeRoleClockPlan)=>void>=[p=>{p.roles[2]!.renderMode=undefined},p=>{p.roles[3]!.pitchSemitones=1},p=>{p.roles[3]!.entryFrame=1},p=>{p.roles[3]!.stemChecksumSha256="f".repeat(64)},p=>{p.nativeMelodicGroupClock!.spectralClockRender!.other.spectra[3]!.afterPeakShareP10=.5},p=>{p.nativeMelodicGroupClock!.spectralClockRender!.bass.attacks[3]!.checked=5},p=>{p.nativeMelodicGroupClock!.spectralClockRender!.bass.attacks[2]!.lostAfter=1},p=>{p.nativeMelodicGroupClock!.actualPairedAttacks[2]!.p90RelativeMs=35},p=>{p.nativeMelodicGroupClock!.pitchChecks.bass.quarters[1]!.exact=.4},p=>{p.nativeMelodicGroupClock!.bassLevels[1]!.activeMedianDb=1},p=>{p.nativeMelodicGroupClock!.otherLevels[1]!.quiet=8;p.nativeMelodicGroupClock!.otherLevels[1]!.quietSourceP90Db=-70;p.nativeMelodicGroupClock!.otherLevels[1]!.quietPreparedP90Db=-30}];
 for(const mutate of mutators){const wrong=structuredClone(plan);mutate(wrong);assert(!validateNativeProtectedSpectralPlan(wrong));}
 assert(preparedRoleModeMatchesStem(mode,"bass"));assert(preparedRoleModeMatchesStem(mode,"other"));assert(!preparedRoleModeMatchesStem(mode,"vocals"));assert(!preparedRoleModeMatchesStem(mode,"drums"));
});
test("exact saved B/Other role preparation reconstructs identical whole and late-range PCM",()=>{
 const n=44100*2+17,r=1.13,entry=2205;
 for(const [name,hz] of [["bass",55],["other",329]] as const){
  const p=role(name,n,r,entry),raw=source(n,hz),frames=p.preparedOutputFrames+entry;
  const src:NativeRolePcm={role:name,sourceId:p.sourceId,sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,sampleRate:44100,pcm:raw};
  const rendered=renderNativeRoleTrack(p,src,frames),prepared=prepareWholeRoleSource(raw,r,0,mode);
  assert.deepEqual(prepared,protectedSpectralClockStretch(raw,r,sr).pcm);
  const timelineStartMs=Math.round(entry/44.1),durationMs=Math.round(frames/44.1)-timelineStartMs;
  const m=createPersistedClipTempoMap({clipId:name,remixTrackId:name,stemAssetId:name,sourceAssetId:"B",sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,sourceOffsetMs:0,timelineStartMs,durationMs,sessionTempoBpm:106.19,baseStretchRatio:r,map:{...p.passes[0]!.tempoMap!,uniformStretchRatio:r,preparedRole:{sourceFrames:n,preparedFrames:p.preparedOutputFrames,timelineStartFrame:entry,clipFrames:p.preparedOutputFrames,pitchSemitones:0,taper:true,renderMode:mode}}});assert(m);
  const reopened=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(m)));assert.deepEqual(reopened,m);assert.equal(reopened!.preparedRole!.renderMode,mode);
  assert.notEqual(preparedRangeSourceBinding(m),preparedRangeSourceBinding({...m,preparedRole:{...m.preparedRole!,renderMode:undefined}}));
  for(const [start,dur] of [[0,p.preparedOutputFrames/44.1],[955,700]]){const w=makeLocalTempoMapWindow(reopened!,44100,start!,dur!,0);assert(w);assert.deepEqual(renderLocalTempoMapRange(raw,44100,w,0),rendered.slice((entry+w.cropStartFrame)*2,(entry+w.cropEndFrame)*2));}
  assert.equal(parsePersistedClipTempoMap({...m,preparedRole:{...m.preparedRole!,pitchSemitones:1}}),null);
 }
});

test("a loud bass channel cannot hide a quieter sustained instrument's wrong spectrum",async()=>{
 const {measureStableSpectralQuarters}=await import("./protected-spectral-clock-evidence");
 const n=sr*24,r=1.13,o=Math.round(n*r),make=(length:number,weakHz:number)=>{const p=new Float32Array(length*2);for(let i=0;i<length;i++){p[i*2]=.2*Math.sin(2*Math.PI*55*i/sr);p[i*2+1]=.015*Math.sin(2*Math.PI*330*i/sr*(weakHz/330));}return p;};
 const source=make(n,330),prior=make(o,330),wrong=make(o,366);
 const good=measureStableSpectralQuarters(source,prior,prior,r),bad=measureStableSpectralQuarters(source,prior,wrong,r);assert(good&&bad);
 assert(bad.every(q=>q.afterCosineP10!>.97),"combined spectrum alone would miss the quieter channel change");
 assert(bad.every(q=>q.channels[1].checked>=6&&q.channels[1].afterCosineP10!<.3));
 const attacks=rawProof().attacks;assert(spectralLaneProofAccepted({spectra:good,attacks}));assert(!spectralLaneProofAccepted({spectra:bad,attacks}));
});


test("a new plan improves the old accepted pocket only with independent wins throughout the complete group",async()=>{
 const {legacyMelodicClockCanImprove,protectedSpectralImprovesLegacy}=await import("./native-melodic-group-clock");
 const next=planFixture().nativeMelodicGroupClock;
 const legacy={...next,spectralClockRender:undefined,actualPairedAttacks:next.actualPairedAttacks.map(q=>({...q,matched:12,coverage:12/14,medianRelativeMs:10,p90RelativeMs:25,p90BassMs:20,p90DrumsMs:20}))};
 assert(legacyMelodicClockCanImprove(legacy));assert(protectedSpectralImprovesLegacy(legacy,next));
 assert(!legacyMelodicClockCanImprove({...legacy,bassRenderMode:"bass-source-envelope-v1"}));
 assert(!protectedSpectralImprovesLegacy({...legacy,actualPairedAttacks:next.actualPairedAttacks},next));
 const regressed=structuredClone(next);regressed.actualPairedAttacks[3]!.p90RelativeMs=30;assert(!protectedSpectralImprovesLegacy(legacy,regressed));
 const weak=structuredClone(next);for(const q of weak.spectralClockRender!.other.attacks){q.lostBefore=0;q.beforeTimingP90Ms=1;}assert(!protectedSpectralImprovesLegacy(legacy,weak));
});
