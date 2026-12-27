import test from "node:test";
import assert from "node:assert/strict";
import {retimeMeasuredPickup} from "./phrase-pickup";
import type {MashupSegment} from "./mashup";
const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
const s:MashupSegment={mashupStartMs:10000,mashupEndMs:15000,vocalsFromMs:20000,vocalsToMs:25000,crossfadeMs:12,rationale:"test",localTempoMap:{points:[{sourceMs:0,outputMs:0},{sourceMs:1000,outputMs:1000},{sourceMs:5000,outputMs:5000}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:4,rateMode:"measured-full-track",entryShiftMs:0}};
const input={segment:s,pickupSourceMs:20100,accentSourceMs:21100,resumeSourceMs:21500,pickupTargetMs:10130,accentTargetMs:11095,quietLeadInMs:50};
test("pickup accelerates only between two measured accents and rejoins unchanged clock",()=>{
 const edit=retimeMeasuredPickup(input);assert.ok(edit);
 const pts=edit.localTempoMap!.points;
 assert.equal(pts.find(x=>x.sourceMs===100)!.outputMs,130);
 assert.equal(pts.find(x=>x.sourceMs===1100)!.outputMs,1095);
 assert.equal(pts.find(x=>x.sourceMs===1500)!.outputMs,1500);
 assert.deepEqual(pts.at(-1),s.localTempoMap!.points.at(-1));
 assert.equal(edit.vocalsToMs,s.vocalsToMs);assert.equal(edit.mashupEndMs,s.mashupEndMs);
});
test("unclear quiet entrance, excessive shift or acceleration abstains",()=>{
 assert.equal(retimeMeasuredPickup({...input,quietLeadInMs:10}),null);
 assert.equal(retimeMeasuredPickup({...input,pickupTargetMs:10160}),null);
 assert.equal(retimeMeasuredPickup({...input,pickupTargetMs:10140,accentTargetMs:11080}),null);
});
