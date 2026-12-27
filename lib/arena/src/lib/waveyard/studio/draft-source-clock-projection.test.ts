import test from "node:test";import assert from "node:assert/strict";
import {createPersistedClipTempoMap,type LocalTempoMap} from "./local-tempo-map";
import {projectDraftSourceClock} from "./draft-source-clock-projection";
const id={clipId:"c",remixTrackId:"r",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),timelineStartMs:1000,sourceOffsetMs:500,durationMs:4000,sessionTempoBpm:120,stemDurationMs:6000};
const clock={sourceAssetId:id.sourceAssetId,stemAssetId:id.stemAssetId,sourceChecksumSha256:id.sourceChecksumSha256,stemChecksumSha256:id.stemChecksumSha256,evidenceChecksumSha256:"c".repeat(64),decodedStemFrames:264600,sourceBeatMs:[0,500,1000,2000,2500,3500,4500,5000]};
const fit={matchedBeats:4,comparedBeats:4,meanErrorMs:8};
const map:LocalTempoMap={points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2020},{sourceMs:4000,outputMs:4000}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:1,entryShiftMs:0};
test("project exact source offset and piecewise warp, omit outside anchors",()=>{
 const saved=createPersistedClipTempoMap({...id,baseStretchRatio:1,map});assert(saved);
 const r=projectDraftSourceClock({identity:id,map:saved,clock});assert(r);
 assert.deepEqual(r.timelineBeatMs,[1000,1505,2515,3020,4010]);assert.equal(r.kind,"projected-source-clock");
});
test("reject rounded catalog lengths, stale clip, wrong stem and unordered evidence",()=>{
 const saved=createPersistedClipTempoMap({...id,baseStretchRatio:1,map});assert(saved);
 for(const identity of [{...id,stemDurationIsRounded:true},{...id,timelineStartMs:1001},{...id,stemDurationMs:6001}]){
  assert.equal(projectDraftSourceClock({identity,map:saved,clock}),null);
 }
 for(const c of [{...clock,stemChecksumSha256:"d".repeat(64)},{...clock,sourceBeatMs:[500,500,1000]},{...clock,decodedStemFrames:264599}]){
  assert.equal(projectDraftSourceClock({identity:id,map:saved,clock:c}),null);
 }
});
test("prepared source crop uses exact fractional frame origin and excludes cropped beats",()=>{
 const identity={...id,sourceOffsetMs:0,durationMs:3000};
 const preparedRole={sourceFrames:264600,preparedFrames:264600,timelineStartFrame:44110,clipFrames:132300,pitchSemitones:0,taper:true};
 const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map:{...map,points:[{sourceMs:0,outputMs:0},{sourceMs:1500,outputMs:1500},{sourceMs:3000,outputMs:3000}],maximumRateDeviationPercent:0,uniformStretchRatio:1,preparedRole}});assert(saved);
 const r=projectDraftSourceClock({identity,map:saved,clock});assert(r);
 assert.deepEqual(r.timelineBeatMs,[0,500,1000,2000,2500].map(t=>t+44110/44.1));
});
