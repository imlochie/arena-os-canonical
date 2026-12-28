import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {projectDraftSourceClock} from "./draft-source-clock-projection";
import {splitVerifiedPreparedVocalMap} from "./draft-prepared-vocal-split";
import {preparedRangeSourceBinding} from "./prepared-range-binding";
import {dominantLocalClockAttacks,fitNativeLocalVocal} from "./native-local-vocal-fit";
import {validateNativeLocalVocalPlan} from "./native-local-vocal-geometry";
import {donorClipTempoMap,createPersistedClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange} from "./local-tempo-map";
import {renderNativeRoleMix,type NativeRolePcm} from "./native-lead-role-render";
import {detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import type {NativeRoleClockPlan,NativeRolePlacement,NativeRoleClock} from "./native-lead-role-clock";
const SR=44100,N=SR*60,sha=(x:string)=>x.repeat(64);
import {makeLocalVocalDiagnostic} from "./native-local-vocal-fixture";

function fixture(shift=50,wrong=false){
 const {vocal,donorDrum,leadDrum,donorGrid,leadGrid}=makeLocalVocalDiagnostic(shift);
 const role=(r:NativeRolePlacement["role"],native:boolean):NativeRolePlacement=>({role:r,native,sourceId:native?"lead":"voice",sourceChecksumSha256:sha(native?"a":"b"),stemChecksumSha256:sha(r==="vocals"?"c":r==="drums"?"d":r==="bass"?"e":"f"),preparedSourceFrames:N,preparedOutputFrames:N,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:N,sourceOffsetFrame:0,sourceDurationFrames:N,tempoMap:native?null:donorClipTempoMap(N/44.1,N/44.1,1)}]});
 const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:N,masterBpm:120,roles:[role("vocals",false),role("drums",true),role("bass",true),role("other",true)]};
 const selected:NativeRolePcm[]=plan.roles.map(r=>({sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,role:r.role,sampleRate:44100,pcm:r.role==="vocals"?vocal:r.role==="drums"?leadDrum:new Float32Array(N*2)}));
 const clocks:NativeRoleClock[]=[{sourceId:"lead",sourceChecksumSha256:sha("a"),stemChecksums:{drums:sha("d"),bass:sha("e"),other:sha("f")},frames:N,sampleRate:44100,bpm:120,confidence:.95,beatGridMs:leadGrid},
 {sourceId:"voice",sourceChecksumSha256:sha("b"),stemChecksums:{vocals:sha("c")},frames:N,sampleRate:44100,bpm:120,confidence:.95,beatGridMs:donorGrid}];
 const detect=(p:Float32Array)=>detectSpectralAttacks(downsampleToAnalysisPcm(p));
 const raw=donorDrum.map((x,i)=>x+vocal[i]!*.25);
 const witnesses=[{sourceId:"lead",sourceChecksumSha256:sha("a"),drumChecksumSha256:sha("d"),rawAttacks:detect(wrong?donorDrum:leadDrum),drumAttacks:detect(leadDrum)},{sourceId:"voice",sourceChecksumSha256:sha("b"),drumChecksumSha256:sha("1"),rawAttacks:detect(raw),drumAttacks:detect(donorDrum)}];
 return {plan,selected,clocks,witnesses};
}
test("native local phrase fit moves only an acoustically bounded passage, validates actual output and reconstructs saved ranges",()=>{
 const f=fixture(),p=fitNativeLocalVocal(f.plan,f.clocks,f.selected,f.witnesses);
 console.log("native local result",p.nativeLocalVocal&&JSON.stringify({rotation:p.nativeLocalVocal.rotation,actual:p.nativeLocalVocal.actualOutput,outside:p.nativeLocalVocal.outsideEvents}));
 assert.ok(p.nativeLocalVocal);assert.ok(validateNativeLocalVocalPlan(p));
 const v=p.roles[0]!,r=v.quietPhraseRotation!;
 assert.ok(Math.abs(r.deltaFrames/44.1-50)<12);
 assert.deepEqual(p.roles.slice(1),f.plan.roles.slice(1));
 const out=renderNativeRoleMix(p,f.selected);
 for(const role of ["drums","bass","other"] as const)assert.deepEqual(out.tracks[role],f.selected.find(s=>s.role===role)!.pcm);
 const original=f.selected[0]!.pcm;
 assert.deepEqual(out.tracks.vocals.subarray((r.startFrame+r.deltaFrames)*2,(r.endFrame+r.deltaFrames)*2),original.subarray(r.startFrame*2,r.endFrame*2));
 const map=createPersistedClipTempoMap({clipId:"voice",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:v.sourceId,sourceChecksumSha256:v.sourceChecksumSha256,stemChecksumSha256:v.stemChecksumSha256,sourceOffsetMs:0,timelineStartMs:0,durationMs:60000,sessionTempoBpm:120,baseStretchRatio:1,
 map:{...v.passes[0]!.tempoMap!,uniformStretchRatio:1,preparedRole:{sourceFrames:N,preparedFrames:N,timelineStartFrame:0,clipFrames:N,pitchSemitones:0,taper:true,quietPhraseRotation:r}}});
 assert.ok(map);const restored=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(map)));assert.deepEqual(restored,map);
 for(const start of [7000,20000,44000]){const w=makeLocalTempoMapWindow(restored!,SR,start,1200,0);assert.ok(w);assert.deepEqual(renderLocalTempoMapRange(original,SR,w,0),out.tracks.vocals.slice(w.cropStartFrame*2,w.cropEndFrame*2));}
 const identity={clipId:map.clipId,remixTrackId:map.remixTrackId,stemAssetId:map.stemAssetId,sourceAssetId:map.sourceAssetId,sourceChecksumSha256:map.sourceChecksumSha256,stemChecksumSha256:map.stemChecksumSha256,sourceOffsetMs:0,timelineStartMs:0,durationMs:60000,sessionTempoBpm:120,stemDurationMs:60000};
 assert.equal(projectDraftSourceClock({identity,map,clock:{sourceAssetId:map.sourceAssetId,stemAssetId:map.stemAssetId,sourceChecksumSha256:map.sourceChecksumSha256,stemChecksumSha256:map.stemChecksumSha256,evidenceChecksumSha256:sha("9"),sourceBeatMs:f.clocks[1]!.beatGridMs,decodedStemFrames:N}}),null);
 const split=splitVerifiedPreparedVocalMap({map,before:identity,rightClipId:"right",splitOffsetMs:26000});assert.ok(split);
 assert.deepEqual(split.left.preparedRole?.quietPhraseRotation,r);assert.deepEqual(split.right.preparedRole?.quietPhraseRotation,r);
 const digest=(p:Float32Array)=>createHash("sha256").update(Buffer.from(p.buffer,p.byteOffset,p.byteLength)).digest("hex");
 for(const m of [split.left,split.right]){const window=makeLocalTempoMapWindow(m,SR,0,m.durationMs,0);assert.ok(window);
 const result=renderLocalTempoMapRange(original,SR,window,0);assert.ok(result);const a=m.preparedRole!.draftSlice!.startFrame;
 assert.equal(digest(result),digest(out.tracks.vocals.subarray(a*2,(a+result.length/2)*2)));
 }
 const mutation=structuredClone(map);mutation.preparedRole!.quietPhraseRotation={...r,deltaFrames:r.deltaFrames+1,changedEndFrame:r.changedEndFrame+1};
 assert.notEqual(preparedRangeSourceBinding(mutation),preparedRangeSourceBinding(map));
 assert.equal(parsePersistedClipTempoMap({...map,preparedRole:{...map.preparedRole,quietPhraseRotation:{...r,changedEndFrame:r.changedEndFrame+1}}}),null);
 assert.equal(validateNativeLocalVocalPlan({...p,nativeLocalVocal:{...p.nativeLocalVocal,outsideMatched:0}}),false);
});
test("no corroborated local error or disagreeing raw and isolated drums abstain",()=>{
 for(const f of [fixture(0),fixture(50,true)])assert.equal(fitNativeLocalVocal(f.plan,f.clocks,f.selected,f.witnesses),f.plan);
});

test("local timing witness suppresses a weaker decay event, not a competing strong syncopation",()=>{
 const a=(timestampMs:number,strength:number)=>({timestampMs,strength,confidence:1});
 assert.deepEqual(dominantLocalClockAttacks([a(500,1),a(560,.38),a(750,.8),a(800,.77),a(1000,1)]).map(x=>x.timestampMs),[500,750,800,1000]);
});
