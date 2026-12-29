import test from "node:test";
import assert from "node:assert/strict";
import {createPersistedClipTempoMap,parseSavedClipTimingMaps} from "./local-tempo-map";
import {parseExportSnapshot,assertRequiredExportClipMaps} from "../worker-local/export";

const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
const base={clipId:"vocal-clip",remixTrackId:"vocal-track",stemAssetId:"vocal-stem",sourceAssetId:"donor",
 sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:1050,
 durationMs:8000,sessionTempoBpm:120,baseStretchRatio:1};
function fixture(){
 const map=createPersistedClipTempoMap({...base,map:{points:[{sourceMs:0,outputMs:0},{sourceMs:4000,outputMs:4000},{sourceMs:8000,outputMs:8000}],
 baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,
 preparedRole:{sourceFrames:44100*12,preparedFrames:44100*12,timelineStartFrame:46305,clipFrames:44100*8,
 pitchSemitones:0,taper:true,draftSlice:{startFrame:44100,parentClipFrames:44100*12}}}});
 assert(map?.preparedRole);
 const clip={id:base.clipId,stemAssetId:base.stemAssetId,timelineStartMs:1050,durationMs:8000,sourceOffsetMs:0,gain:1,tempoSyncEnabled:true,pitchShiftSemitones:0};
 const snapshot={tempoBpm:120,masterVolume:1,tracks:[{id:base.remixTrackId,stemAssetId:base.stemAssetId,sortOrder:0,volume:1,pan:0,clips:[clip]}],
 mashupPlan:{clipTimingMaps:[map]}};
 return {map,clip,snapshot};
}
const parse=(value:unknown)=>parseExportSnapshot(JSON.stringify(value));
test("the saved draft's exact source slice survives parsing without a legacy stem-id list",()=>{
 const {map,snapshot}=fixture(),result=parse(snapshot);
 assert.deepEqual(result.requiredBedTempoStemIds,[]);
 assert.deepEqual(result.tracks[0]!.clips[0]!.localTempoMap,map);
});
test("invalid prepared shape cannot disappear into an unfitted ordinary vocal",()=>{
 const {map,snapshot}=fixture();
 for(const preparedRole of [null,{...map.preparedRole,clipFrames:1},{...map.preparedRole,renderMode:"unknown"}]){
  const wrong={...map,preparedRole};
  assert.equal(parseSavedClipTimingMaps([wrong],new Set([base.clipId])),null);
  assert.throws(()=>parse({...snapshot,mashupPlan:{clipTimingMaps:[wrong]}}),/prepared clip timing bindings/i);
 }
});
test("a duplicate binding fails even when a legacy entry precedes the prepared one",()=>{
 const {map,snapshot}=fixture();
 const {preparedRole,...legacy}=map;
 for(const maps of [[map,map],[legacy,map],[map,legacy],[{clipId:base.clipId},map]]){
  assert.equal(parseSavedClipTimingMaps(maps,new Set([base.clipId])),null);
  assert.throws(()=>parse({...snapshot,mashupPlan:{clipTimingMaps:maps}}),/duplicated/i);
 }
});
test("changed placement, tempo, source, pitch and explicit rate cannot silently export a different performance",()=>{
 const {snapshot,clip}=fixture();
 for(const changed of [{timelineStartMs:1051},{durationMs:7999},{stemAssetId:"changed"},{pitchShiftSemitones:1},{tempoSyncEnabled:false},{sourceRate:1}]){
  const track={...snapshot.tracks[0],clips:[{...clip,...changed}]};
  assert.throws(()=>parse({...snapshot,tracks:[track]}),/exact timeline or transform/i);
 }
 assert.throws(()=>parse({...snapshot,tempoBpm:121}),/exact timeline or transform/i);
});
test("legacy non-prepared maps and deliberate clip deletion keep existing behavior",()=>{
 const {map,snapshot}=fixture(),{preparedRole,...legacy}=map;
 assert.equal(parse({...snapshot,mashupPlan:{clipTimingMaps:[legacy]}}).tracks[0]!.clips[0]!.localTempoMap?.preparedRole,undefined);
 assert.equal(parse({...snapshot,mashupPlan:{clipTimingMaps:[{clipId:base.clipId}]}}).tracks[0]!.clips[0]!.localTempoMap,undefined);
 assert.equal(parseSavedClipTimingMaps([map],new Set())?.size,0);
 assert.equal(parseSavedClipTimingMaps(undefined,new Set([base.clipId]))?.size,0);
});

test("the worker refuses failed preparation for each exact slice even without required stem ids",()=>{
 const {snapshot}=fixture(),clip=parse(snapshot).tracks[0]!.clips[0]!;
 const plain={stemAssetId:"ordinary"};
 assert.doesNotThrow(()=>assertRequiredExportClipMaps([plain,clip],[],new Map([[1,true]])));
 assert.throws(()=>assertRequiredExportClipMaps([plain,clip],[],new Map([[0,true]])),/will not silently use a different tempo/);
 assert.throws(()=>assertRequiredExportClipMaps([clip,clip],[],new Map([[0,true]])),/will not silently use a different tempo/);
 assert.throws(()=>assertRequiredExportClipMaps([plain],["ordinary"],new Map()),/will not silently use a different tempo/);
 assert.doesNotThrow(()=>assertRequiredExportClipMaps([plain],[],new Map()));
});

test("native backing repeat offset remains exact through snapshot export parsing and cannot degrade to ordinary source-zero playback",()=>{
 const {map,snapshot}=fixture();const p=map.preparedRole!;
 const preparedRole={sourceFrames:p.sourceFrames,preparedFrames:p.preparedFrames,timelineStartFrame:p.timelineStartFrame,clipFrames:p.clipFrames,pitchSemitones:0,taper:true,nativeRepeatStartFrame:44101};
 const updated={...map,preparedRole};const state={...snapshot,mashupPlan:{clipTimingMaps:[updated]}};
 assert.deepEqual(parse(state).tracks[0]!.clips[0]!.localTempoMap?.preparedRole,preparedRole);
 for(const invalid of [{...preparedRole,nativeRepeatStartFrame:p.sourceFrames},{...preparedRole,taper:false},{...preparedRole,draftSlice:{startFrame:1,parentClipFrames:p.preparedFrames}}]){
  assert.throws(()=>parse({...state,mashupPlan:{clipTimingMaps:[{...updated,preparedRole:invalid}]}}),/prepared clip timing bindings/i);
 }
});
