import test from "node:test";import assert from "node:assert/strict";
import {proposeDraftVocalRefinement,draftRefinementStillCurrent} from "./draft-vocal-refinement";
const clip={clipId:"a",stemAssetId:"stem",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),revision:5,timelineStartMs:1000,durationMs:8000,sourceOffsetMs:500,transformFingerprint:"current-map"};
const grid=Array.from({length:24},(_,i)=>i*500);
const clock=(offset:number,id:string)=>({donorTimelineBeatMs:grid.map(t=>t+offset),backingTimelineBeatMs:grid,donorSourceId:"donor-"+id,backingSourceId:"bed-"+id,confidence:.95,donorSourceChecksumSha256:clip.sourceChecksumSha256,backingSourceChecksumSha256:"c".repeat(64),donorEvidenceChecksumSha256:(id==="drums"?"d":"e").repeat(64),backingEvidenceChecksumSha256:(id==="drums"?"f":"1").repeat(64)});
const input={clip,arrangementFingerprint:"arrangement-current",backingSourceChecksumSha256:"c".repeat(64),targetDurationMs:12000,maximumMoveMs:100,primary:clock(42,"drums"),secondary:clock(46,"mix"),otherVocalIntervals:[]};
test("two independent clocks agree on a bounded translation; source window stays unchanged",()=>{
 const r=proposeDraftVocalRefinement(input);assert(r);assert.equal(r.timelineDeltaMs,-44);assert.equal(r.proposedStartMs,956);
 assert.deepEqual(r.basis,clip);assert(r.evidence.primaryAfterP90Ms<=2&&r.evidence.secondaryAfterP90Ms<=2);
 assert(draftRefinementStillCurrent(r,clip,input.arrangementFingerprint,input.backingSourceChecksumSha256));
 assert(!draftRefinementStillCurrent(r,{...clip,revision:6},input.arrangementFingerprint,input.backingSourceChecksumSha256));
 assert(!draftRefinementStillCurrent(r,{...clip,sourceOffsetMs:510},input.arrangementFingerprint,input.backingSourceChecksumSha256));
 assert(!draftRefinementStillCurrent(r,clip,"changed backing geometry",input.backingSourceChecksumSha256));
});
test("independent agreement, not a duplicate clock, is required",()=>{
 assert.equal(proposeDraftVocalRefinement({...input,secondary:clock(42,"drums")}),null);
 assert.equal(proposeDraftVocalRefinement({...input,secondary:clock(85,"mix")}),null);
 assert.equal(proposeDraftVocalRefinement({...input,secondary:{...input.secondary,backingSourceChecksumSha256:"2".repeat(64)}}),null);
 assert.equal(proposeDraftVocalRefinement({...input,secondary:{...input.secondary,donorEvidenceChecksumSha256:input.primary.donorEvidenceChecksumSha256}}),null);
});
test("drift, beat family conflicts, or insufficient evidence abstain",()=>{
 const drift={...input.primary,donorTimelineBeatMs:grid.map((t,i)=>t+20+i*4)};
 assert.equal(proposeDraftVocalRefinement({...input,primary:drift}),null);
 assert.equal(proposeDraftVocalRefinement({...input,primary:{...input.primary,donorTimelineBeatMs:grid.filter((_,i)=>i%2===0)}}),null);
 assert.equal(proposeDraftVocalRefinement({...input,clip:{...clip,durationMs:1200}}),null);
});
test("a refinement cannot overlap an adjacent draft or move beyond user bound",()=>{
 assert.equal(proposeDraftVocalRefinement({...input,otherVocalIntervals:[{startMs:500,endMs:1000}]}),null);
 assert.equal(proposeDraftVocalRefinement({...input,maximumMoveMs:30}),null);
});

test("a verified recurring contour vetoes whole-clip grid agreement",()=>{
 const windows=[[-45,17,60,40,34],[-35,20,62,52,44]].flatMap((a,pass)=>a.map((deltaMs,i)=>({pass,localStartMs:2000+i*12000,durationMs:12000,activeVocalAttacks:20,leadStrength:.2,donorStrength:.25,deltaMs})));
 assert(proposeDraftVocalRefinement(input));
 const repeatedBackingPocket={periodMs:492,windows,arrangementFingerprint:input.arrangementFingerprint,transformFingerprint:clip.transformFingerprint,backingSourceChecksumSha256:input.backingSourceChecksumSha256,revision:clip.revision};
 assert.equal(proposeDraftVocalRefinement({...input,repeatedBackingPocket}),null);
 assert.equal(proposeDraftVocalRefinement({...input,repeatedBackingPocket:{...repeatedBackingPocket,revision:4,windows:[]}}),null);
});