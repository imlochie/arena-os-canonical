import test from "node:test";
import assert from "node:assert/strict";
import {createPersistedClipTempoMap,cropPreparedRole,parsePersistedClipTempoMap,preparedRoleSourceRange,taperPreparedRoleRange,makeLocalTempoMapWindow,renderLocalTempoMapRange,donorClipTempoMap,type PreparedRoleExtent} from "./local-tempo-map";
import {preparedRangeSourceBinding,preparedRangeBindingMatches} from "./prepared-range-binding";
import {projectDraftSourceClock} from "./draft-source-clock-projection";
import {splitVerifiedPreparedVocalMap} from "./draft-prepared-vocal-split";
const frames=44100*7+5, start=88207, length=44100*2+11,timeline=frames;
const extent:PreparedRoleExtent={sourceFrames:frames,preparedFrames:frames,timelineStartFrame:timeline,clipFrames:length,pitchSemitones:0,taper:true,nativeRepeatStartFrame:start};
const pcm=Float32Array.from({length:frames*2},(_,i)=>(((i%67)-33)/64));
const identity={clipId:"repeat",remixTrackId:"bass",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:Math.round(timeline/44.1),durationMs:Math.round((timeline+length)/44.1)-Math.round(timeline/44.1),sessionTempoBpm:130,stemDurationMs:frames/44.1};
const timeMap=donorClipTempoMap(length/44.1,length/44.1,1)!;
const proof=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map:{...timeMap,uniformStretchRatio:1,preparedRole:extent}});assert(proof?.preparedRole);
test("native repeat uses its exact nonzero source offset and its OWN clip-edge fades",()=>{
 const mixed=cropPreparedRole(pcm,extent,0,length);assert(mixed);
 assert.equal(mixed.length,length*2);assert.equal(Math.abs(mixed[0]!),0);assert.equal(Math.abs(mixed.at(-1)!),0);
 const at=500;assert.equal(mixed[at*2],pcm[(start+at)*2]);
 const expected=Float32Array.from(pcm.slice(start*2,(start+length)*2),(x,i)=>x*Math.max(0,Math.min(1,Math.floor(i/2)/(.008*44100),(length-1-Math.floor(i/2))/(.008*44100))));
 assert.deepEqual(mixed,expected);
 for(const [a,b] of [[0,400],[400,1200],[1200,length-200],[length-200,length]]){
  const range=preparedRoleSourceRange(extent,a!,b!);assert.deepEqual(range,{from:start+a!,to:start+b!});
  assert.deepEqual(taperPreparedRoleRange(pcm.slice(range!.from*2,range!.to*2),extent,a!,b!),mixed.slice(a!*2,b!*2));
 }
 const win=makeLocalTempoMapWindow(proof,44100,0,identity.durationMs)!;assert.equal(win.cropEndFrame,length);
 assert.deepEqual(renderLocalTempoMapRange(pcm,44100,win),mixed);
});
test("native repeat origin persists, binds preview identity and projects actual original beats",()=>{
 assert.equal(parsePersistedClipTempoMap(JSON.parse(JSON.stringify(proof)))?.preparedRole?.nativeRepeatStartFrame,start);
 const binding=preparedRangeSourceBinding(proof);assert(binding);
 assert(!preparedRangeBindingMatches({...proof,preparedRole:{...extent,nativeRepeatStartFrame:start+1}},binding,"1",1));
 assert(preparedRangeBindingMatches(proof,binding,"1",1));
 const origin=start/44.1, beats=[100,origin+100,origin+500,origin+2500];
 const result=projectDraftSourceClock({identity,map:proof,clock:{sourceAssetId:identity.sourceAssetId,stemAssetId:identity.stemAssetId,sourceChecksumSha256:identity.sourceChecksumSha256,stemChecksumSha256:identity.stemChecksumSha256,evidenceChecksumSha256:"c".repeat(64),sourceBeatMs:beats,decodedStemFrames:frames}});assert(result);
 assert.equal(result.timelineBeatMs.length,2);assert(Math.abs(result.timelineBeatMs[0]!-(timeline/44.1+100))<1e-7);
 assert.equal(splitVerifiedPreparedVocalMap({map:proof,before:identity,rightClipId:"x",splitOffsetMs:1000}),null);
});
test("rejects invalid offsets and mixing a newly tapered backing repeat with prepared vocal crops or transforms",()=>{
 for(const p of [{...extent,nativeRepeatStartFrame:0},{...extent,nativeRepeatStartFrame:-4},{...extent,nativeRepeatStartFrame:frames-length+1},{...extent,taper:false},{...extent,pitchSemitones:1},{...extent,draftSlice:{startFrame:1,parentClipFrames:length+1}},{...extent,renderMode:"fused-vocal-v1"}]){
  assert.equal(parsePersistedClipTempoMap({...proof,preparedRole:p}),null);
  assert.equal(preparedRoleSourceRange(p as PreparedRoleExtent,0,length),null);
 }
});
