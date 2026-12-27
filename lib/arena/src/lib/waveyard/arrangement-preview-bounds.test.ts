import test from "node:test";import assert from "node:assert/strict";
import {arrangementPreviewClipBounds} from "./arrangement-preview-segments";
test("prepared range seek uses exact sample origin and duration, not rounded UI milliseconds",()=>{
 const p={timelineStartFrame:4962,clipFrames:176400};
 const c={timelineStartMs:113,durationMs:4000,tempoSyncEnabled:true,localTempoMap:{preparedRole:p}};
 const a=arrangementPreviewClipBounds(c);
 assert.equal(Math.round((15000-a.startMs)*44.1),Math.round(15000*44.1)-4962);
 assert.equal(a.endMs,(4962+176400)/44.1);
 const b=arrangementPreviewClipBounds({...c,timelineStartMs:63,localTempoMap:{preparedRole:{...p,timelineStartFrame:2757}}});
 assert.equal(Math.round((15000-b.startMs)*44.1)-Math.round((15000-a.startMs)*44.1),2205);
 assert.deepEqual(arrangementPreviewClipBounds({...c,tempoSyncEnabled:false}),{startMs:113,endMs:4113});
 assert.deepEqual(arrangementPreviewClipBounds({...c,timelineStartMs:114}),{startMs:114,endMs:4114});
});