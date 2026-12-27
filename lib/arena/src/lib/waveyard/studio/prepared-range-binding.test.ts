import test from "node:test";import assert from "node:assert/strict";
import {createPersistedClipTempoMap,type LocalTempoMap} from "./local-tempo-map";
import {preparedRangeBindingMatches,preparedRangeSourceBinding} from "./prepared-range-binding";
const identity={clipId:"clip",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:500,durationMs:4000,sessionTempoBpm:120,stemDurationMs:5000};
const preparedRole={sourceFrames:176400,preparedFrames:176400,timelineStartFrame:22050,clipFrames:176400,pitchSemitones:0,taper:true};
const map:LocalTempoMap={points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}],baselineFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:12},correctedFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:4},maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,preparedRole};
test("a pure timeline translation requests the same transformed audio, not another stem",()=>{
 const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map});assert(saved);
 const binding=preparedRangeSourceBinding(saved);assert(binding);
 assert(preparedRangeBindingMatches({...saved,timelineStartMs:544,preparedRole:{...preparedRole,timelineStartFrame:23990}},binding,"7",7));
 assert(!preparedRangeBindingMatches(saved,binding,"6",7));
 assert(!preparedRangeBindingMatches({...saved,stemChecksumSha256:"d".repeat(64)},binding,"7",7));
 assert(!preparedRangeBindingMatches({...saved,preparedRole:{...preparedRole,pitchSemitones:1}},binding,"7",7));
 assert(!preparedRangeBindingMatches({...saved,preparedRole:{...preparedRole,taper:false}},binding,"7",7));
 assert(preparedRangeBindingMatches(saved,null,null,7));
});
