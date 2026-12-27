import test from "node:test";
import assert from "node:assert/strict";
import {draftPlacementDelta,draftPlacementMatches} from "./draft-placement";
test("rough drag is bounded, unsnapped and never moves before zero",()=>{
 assert.equal(draftPlacementDelta(943,82,80),1025);
 assert.equal(draftPlacementDelta(943,-82,80),-943);
 assert.equal(draftPlacementDelta(8000,-999,80),-5000);
 assert.equal(draftPlacementDelta(8000,999,80),5000);
 assert.equal(draftPlacementDelta(8000,.25,80),null);
 assert.equal(draftPlacementDelta(8000,82,0),null);
});
test("placement belongs to the exact saved clip and revision",()=>{
 const p={remixId:"r",version:3,clipId:"a",startMs:943,durationMs:1000,deltaMs:1025};
 const clip={id:"a",timelineStartMs:943,durationMs:1000};
 assert(draftPlacementMatches(p,"r",3,clip));
 assert(!draftPlacementMatches(p,"r",4,clip));
 assert(!draftPlacementMatches(p,"r",3,{...clip,timelineStartMs:944}));
 assert(!draftPlacementMatches(p,"r",3,{...clip,id:"b"}));
});
