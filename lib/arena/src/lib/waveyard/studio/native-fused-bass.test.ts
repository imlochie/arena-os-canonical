import {test} from "node:test";
import assert from "node:assert/strict";
import {fusedNativeBassPlan,type NativeRoleClockPlan,type NativeRolePlacement} from "./native-lead-role-clock";
import {fusedBassTransformEligible,prepareWholeRoleSource,donorClipTempoMap,createPersistedClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange} from "./local-tempo-map";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";

const ratio=.95,pitch=1,sourceFrames=44100+17,preparedFrames=Math.round(sourceFrames*ratio),entry=155;
const frames=preparedFrames+entry;
const pass={timelineStartFrame:entry,durationFrames:preparedFrames,sourceOffsetFrame:0,sourceDurationFrames:sourceFrames,tempoMap:donorClipTempoMap(sourceFrames/44.1,preparedFrames/44.1,ratio)};
const place=(role:NativeRolePlacement["role"],native:boolean):NativeRolePlacement=>({
 role,native,sourceId:native?"A":"B",sourceChecksumSha256:(native?"a":"b").repeat(64),stemChecksumSha256:role==="bass"?"3".repeat(64):"4".repeat(64),
 preparedSourceFrames:native?frames:sourceFrames,preparedOutputFrames:native?frames:preparedFrames,durationRatio:native?1:ratio,pitchSemitones:role==="bass"?pitch:0,
 entryFrame:native?0:entry,passes:native?[{timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap:null}]:[pass],
});
const plan:NativeRoleClockPlan={leadSourceId:"A",durationFrames:frames,masterBpm:120,roles:[place("vocals",true),place("drums",false),place("bass",false),place("other",true)]};

test("only measured paired-role transform domain is selectable; old untouched plan stays legacy",()=>{
 const fit=fusedNativeBassPlan(plan);assert.ok(fit);
 assert.deepEqual(fit.roles.filter(r=>r.role!=="bass"),plan.roles.filter(r=>r.role!=="bass"));
 const bass=fit.roles.find(r=>r.role==="bass")!;assert.equal(bass.renderMode,"fused-bass-v1");
 assert.deepEqual({...bass,renderMode:undefined},{...plan.roles.find(r=>r.role==="bass"),renderMode:undefined});
 assert.equal(plan.roles.find(r=>r.role==="bass")!.renderMode,undefined);
 assert.equal(fusedNativeBassPlan({...plan,roles:plan.roles.map(r=>r.role==="drums"?{...r,entryFrame:r.entryFrame+10}:r)}),null);
 assert.equal(fusedNativeBassPlan({...plan,roles:plan.roles.map(r=>r.role==="bass"?{...r,pitchSemitones:0}:r)}),null);
 assert.equal(fusedNativeBassPlan({...plan,roles:plan.roles.map(r=>r.role==="other"?{...r,native:false}:r)}),null);
 assert.equal(fusedBassTransformEligible(.75,-4),false);assert.equal(fusedBassTransformEligible(1,0),false);
});

test("fused mode persists exact whole source samples and cropped stream, legacy stays unchanged",()=>{
 const raw=new Float32Array(sourceFrames*2);
 for(let i=0;i<sourceFrames;i++){const env=(i%7000)<2500?Math.exp(-(i%7000)/600):0;raw[2*i]=Math.sin(i*.018)*.25*env;raw[2*i+1]=Math.sin(i*.018+.2)*.24*env;}
 const bass=fusedNativeBassPlan(plan)!.roles.find(r=>r.role==="bass")!;
 const source:NativeRolePcm={sourceId:bass.sourceId,sourceChecksumSha256:bass.sourceChecksumSha256,stemChecksumSha256:bass.stemChecksumSha256,role:"bass",sampleRate:44100,pcm:raw};
 const actual=renderNativeRoleTrack(bass,source,frames);
 const legacy=renderNativeRoleTrack({...bass,renderMode:undefined},source,frames);
 assert.equal(actual.length,frames*2);assert.notDeepEqual(actual,legacy);
 assert.deepEqual(prepareWholeRoleSource(raw,ratio,pitch),prepareWholeRoleSource(raw,ratio,pitch,undefined));
 const timelineStartMs=Math.round(entry/44.1),durationMs=Math.round(frames/44.1)-timelineStartMs;
 const map=createPersistedClipTempoMap({clipId:"clip",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs,durationMs,sessionTempoBpm:120,baseStretchRatio:ratio,map:{...pass.tempoMap!,uniformStretchRatio:ratio,
  preparedRole:{sourceFrames,preparedFrames,timelineStartFrame:entry,clipFrames:preparedFrames,pitchSemitones:pitch,taper:true,renderMode:"fused-bass-v1"}}});
 assert.ok(map);
 const restored=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(map)))!;
 assert.deepEqual(restored,map);assert.equal(restored.preparedRole?.renderMode,"fused-bass-v1");
 const window=makeLocalTempoMapWindow(restored,44100,0,preparedFrames/44.1,0)!;
 assert.deepEqual(renderLocalTempoMapRange(raw,44100,window,pitch),actual.slice(entry*2));
 const chunk=makeLocalTempoMapWindow(restored,44100,100,400,0)!;
 assert.deepEqual(renderLocalTempoMapRange(raw,44100,chunk,pitch),actual.slice((entry+chunk.cropStartFrame)*2,(entry+chunk.cropEndFrame)*2));
 assert.equal(parsePersistedClipTempoMap({...restored,preparedRole:{...restored.preparedRole,renderMode:"future-unknown"}}),null);
 assert.throws(()=>renderNativeRoleTrack({...bass,role:"drums"},{...source,role:"drums"},frames),/fitted bass/);
});
