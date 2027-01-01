import test from "node:test";import assert from "node:assert/strict";
import {createPersistedClipTempoMap,type LocalTempoMap} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import {translateVerifiedClipTempoMap} from "@workspace/arena/lib/waveyard/studio/draft-tempo-map-translation";
import {checkedOffsetAudition,type CheckedOffsetProposal} from "./checked-offset-audition";
import type {Remix} from "./types";
const identity={clipId:"clip",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:500,durationMs:4000,sessionTempoBpm:120,stemDurationMs:4000,stemDurationIsRounded:false};
const preparedRole={sourceFrames:176400,preparedFrames:176400,timelineStartFrame:22050,clipFrames:176400,pitchSemitones:0,taper:false};
const map:LocalTempoMap={points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}],baselineFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:12},correctedFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:4},maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,preparedRole};
function fixture(){
 const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map});assert(saved);
 const changed=translateVerifiedClipTempoMap({map:saved,before:identity,after:{...identity,timelineStartMs:544},approvedTimelineDeltaMs:44});assert(changed);
 const state={id:"remix",version:2,tempoBpm:120,automation:[],tracks:[{id:"track",clips:[{id:"clip",stemAssetId:"stem",timelineStartMs:500,durationMs:4000,sourceOffsetMs:0,tempoSyncEnabled:true,sourceRate:null,pitchShiftSemitones:0,localTempoMap:saved}]},{id:"backing",clips:[{id:"back"}]}]} as Remix;
 const proposal:CheckedOffsetProposal={fingerprint:"c".repeat(64),expectedVersion:2,clipId:"clip",oldStartMs:500,newStartMs:544,durationMs:4000,timelineDeltaMs:44,previewLocalTempoMap:changed};
 return {state,proposal};
}
test("checked offset builds an ephemeral preview and leaves the saved arrangement untouched",()=>{
 const {state,proposal}=fixture(),before=JSON.stringify(state);
 assert.equal(checkedOffsetAudition(state,proposal,"original"),state);
 const result=checkedOffsetAudition(state,proposal,"offset");assert(result);
 assert.equal(result.tracks[0]!.clips[0]!.timelineStartMs,544);
 assert.equal(result.tracks[0]!.clips[0]!.localTempoMap!.preparedRole!.timelineStartFrame,23990);
 assert.equal(result.tracks[1],state.tracks[1]);assert.equal(result.version,state.version);assert.equal(JSON.stringify(state),before);
});
test("stale, tampered source and changed prepared geometry cannot preview",()=>{
 const {state,proposal}=fixture(),map=proposal.previewLocalTempoMap!;
 assert.equal(checkedOffsetAudition({...state,version:3},proposal,"offset"),null);
 assert.equal(checkedOffsetAudition(state,{...proposal,previewLocalTempoMap:{...map,stemChecksumSha256:"d".repeat(64)}},"offset"),null);
 assert.equal(checkedOffsetAudition(state,{...proposal,previewLocalTempoMap:{...map,preparedRole:{...map.preparedRole!,timelineStartFrame:23991}}},"offset"),null);
 assert.equal(checkedOffsetAudition(state,{...proposal,previewLocalTempoMap:undefined},"original"),null);
});

test("comparison cue must reach both non-muted vocal placements inside the saved loop",()=>{
 const {state,proposal}=fixture();const audible={...state,masterVolume:1,loopStartMs:0,loopEndMs:null,tracks:state.tracks.map(t=>({...t,muted:false,volume:1,solo:false,clips:t.clips.map(c=>({...c,gain:1}))}))};
 assert(checkedOffsetAudition(audible,proposal,"original",0));
 assert(checkedOffsetAudition(audible,proposal,"offset",0));
 assert.equal(checkedOffsetAudition(audible,proposal,"offset",4520),null);
 assert.equal(checkedOffsetAudition({...audible,loopEndMs:520},proposal,"original",100),null);
 assert.equal(checkedOffsetAudition({...audible,loopEndMs:520},proposal,"offset",100),null);
 assert(checkedOffsetAudition({...audible,loopEndMs:600},proposal,"offset",100));
});
