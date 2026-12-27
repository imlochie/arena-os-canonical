import test from "node:test";import assert from "node:assert/strict";
import {createPersistedClipTempoMap,clipTempoMapMatches,type LocalTempoMap} from "./local-tempo-map";
import {translateVerifiedClipTempoMap} from "./draft-tempo-map-translation";
const identity={clipId:"clip",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:500,durationMs:4000,sessionTempoBpm:120,stemDurationMs:5000};
const points=[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}];
const map:LocalTempoMap={points,baselineFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:12},correctedFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:4},maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0};
test("approved shift rebinds ordinary warp identity without changing points",()=>{
 const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map});assert(saved);
 const after={...identity,timelineStartMs:544};
 assert(!clipTempoMapMatches(saved,after));
 const translated=translateVerifiedClipTempoMap({map:saved,before:identity,after,approvedTimelineDeltaMs:44});
 assert(translated);assert(clipTempoMapMatches(translated,after));assert.deepEqual(translated.points,saved.points);assert.equal(saved.timelineStartMs,500);
});
test("prepared exact crop keeps frames and only translates timeline position",()=>{
 const preparedRole={sourceFrames:176400,preparedFrames:176400,timelineStartFrame:22050,clipFrames:176400,pitchSemitones:0,taper:false};
 const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map:{...map,preparedRole}});assert(saved);
 const after={...identity,timelineStartMs:544};
 const translated=translateVerifiedClipTempoMap({map:saved,before:identity,after,approvedTimelineDeltaMs:44});
 assert(translated?.preparedRole);
 assert.deepEqual(translated.preparedRole,{...preparedRole,timelineStartFrame:23990});
 assert.deepEqual(translated.points,saved.points);
});
test("a trim, source change or unapproved translation cannot reuse a map",()=>{
 const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map});assert(saved);
 const after={...identity,timelineStartMs:544};
 assert.equal(translateVerifiedClipTempoMap({map:saved,before:identity,after:{...after,durationMs:3900},approvedTimelineDeltaMs:44}),null);
 assert.equal(translateVerifiedClipTempoMap({map:saved,before:identity,after:{...after,stemChecksumSha256:"c".repeat(64)},approvedTimelineDeltaMs:44}),null);
 assert.equal(translateVerifiedClipTempoMap({map:saved,before:identity,after,approvedTimelineDeltaMs:20}),null);
});
