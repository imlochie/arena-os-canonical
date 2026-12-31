import test from "node:test";import assert from "node:assert/strict";
import {createPersistedClipTempoMap,cropPreparedRole,parsePersistedClipTempoMap,preparedRoleSourceRange,taperPreparedRoleRange,makeLocalTempoMapWindow} from "./local-tempo-map";
import {translateVerifiedClipTempoMap} from "./draft-tempo-map-translation";
import {projectDraftSourceClock} from "./draft-source-clock-projection";
import {splitVerifiedPreparedVocalMap,findQuietPreparedVocalCut,measurePreparedCutQuietness,DRAFT_EXPOSED_EDGE_CONTEXT_FRAMES,measureDraftExposedEdgeActivity,measureExposedPreparedVocalBoundary,draftSupportsAutomaticAffineSourceContext} from "./draft-prepared-vocal-split";
const ratio=1.13,sourceFrames=176440,preparedFrames=Math.round(sourceFrames*ratio),timelineStartFrame=4990,clipFrames=preparedFrames;
const timelineStartMs=Math.round(timelineStartFrame/44.1),durationMs=Math.round((timelineStartFrame+clipFrames)/44.1)-timelineStartMs;
const before={clipId:"left",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs,durationMs,sessionTempoBpm:121.9283996571683,stemDurationMs:sourceFrames/44.1};
const endMs=clipFrames/44.1,sourceMs=endMs/ratio;
const map=createPersistedClipTempoMap({...before,baseStretchRatio:ratio,map:{
 points:[{sourceMs:0,outputMs:0},{sourceMs:sourceMs/2,outputMs:endMs/2},{sourceMs,outputMs:endMs}],baselineFit:{matchedBeats:0,comparedBeats:1,meanErrorMs:0},correctedFit:{matchedBeats:0,comparedBeats:1,meanErrorMs:0},maximumRateDeviationPercent:0,entryShiftMs:0,uniformStretchRatio:ratio,preparedRole:{sourceFrames,preparedFrames,timelineStartFrame,clipFrames,pitchSemitones:2,taper:true}}});
assert(map?.preparedRole);
const prepared=Float32Array.from({length:preparedFrames*2},(_,i)=>(i%101-50)/64);
const original=cropPreparedRole(prepared,map.preparedRole,0,clipFrames)!;
test("split/rejoin is byte-identical including original edge taper, no new internal taper",()=>{
 const r=splitVerifiedPreparedVocalMap({map,before,rightClipId:"right",splitOffsetMs:1207});assert(r);
 const a=r.left.preparedRole!,b=r.right.preparedRole!;
 assert.equal(a.timelineStartFrame+a.clipFrames,b.timelineStartFrame);
 assert.equal(b.draftSlice?.startFrame,a.clipFrames);assert.equal(a.clipFrames+b.clipFrames,clipFrames);
 assert.equal(b.pitchSemitones,2);
 const joined=new Float32Array(original.length);
 joined.set(cropPreparedRole(prepared,a,0,a.clipFrames)!);joined.set(cropPreparedRole(prepared,b,0,b.clipFrames)!,a.clipFrames*2);
 assert.deepEqual(joined,original);
 const win=makeLocalTempoMapWindow(r.right,44100,0,r.right.durationMs)!;
 assert.equal(win.cropStartFrame,0);assert.equal(win.cropEndFrame,b.clipFrames);
 const range=preparedRoleSourceRange(b,40,90)!;assert.equal(range.from,b.draftSlice!.startFrame+40);
 assert.deepEqual(taperPreparedRoleRange(prepared.slice(range.from*2,range.to*2),b,40,90),original.slice(range.from*2,range.to*2));
});
test("a second split stays on the same original prepared and taper clock",()=>{
 const r=splitVerifiedPreparedVocalMap({map,before,rightClipId:"right",splitOffsetMs:1207});assert(r);
 const q=splitVerifiedPreparedVocalMap({map:r.right,before:{...before,clipId:"right",timelineStartMs:r.right.timelineStartMs,durationMs:r.right.durationMs},rightClipId:"tail",splitOffsetMs:1000});assert(q);
 const parts=[r.left,q.left,q.right],joined=new Float32Array(original.length);let at=0;
 for(const m of parts){const p=m.preparedRole!;joined.set(cropPreparedRole(prepared,p,0,p.clipFrames)!,at);at+=p.clipFrames*2}
 assert.equal(at,original.length);assert.deepEqual(joined,original);
});
test("invalid bounds, duplicate identity and altered byte bindings refuse",()=>{
 assert.equal(splitVerifiedPreparedVocalMap({map,before,rightClipId:"right",splitOffsetMs:10}),null);
 assert.equal(splitVerifiedPreparedVocalMap({map,before,rightClipId:"left",splitOffsetMs:1207}),null);
 assert.equal(splitVerifiedPreparedVocalMap({map,before:{...before,stemChecksumSha256:"c".repeat(64)},rightClipId:"right",splitOffsetMs:1207}),null);
 const r=splitVerifiedPreparedVocalMap({map,before,rightClipId:"right",splitOffsetMs:1207});assert(r);
 assert.equal(parsePersistedClipTempoMap({...r.right,preparedRole:{...r.right.preparedRole,draftSlice:{startFrame:preparedFrames,parentClipFrames:preparedFrames}}}),null);
 assert.equal(parsePersistedClipTempoMap({...r.right,preparedRole:{...r.right.preparedRole,draftSlice:{startFrame:-1,parentClipFrames:preparedFrames}}}),null);
 assert.equal(preparedRoleSourceRange(r.right.preparedRole!,0,r.right.preparedRole!.clipFrames+1),null);
});

test("right slice projects only the source clock inside its exact prepared crop",()=>{
 const r=splitVerifiedPreparedVocalMap({map,before,rightClipId:"right",splitOffsetMs:1207});assert(r);
 const m=r.right,p=m.preparedRole!,origin=p.draftSlice!.startFrame/(44.1*ratio);
 const clock={sourceAssetId:before.sourceAssetId,stemAssetId:before.stemAssetId,sourceChecksumSha256:before.sourceChecksumSha256,stemChecksumSha256:before.stemChecksumSha256,evidenceChecksumSha256:"d".repeat(64),sourceBeatMs:[100,origin+100,origin+500],decodedStemFrames:sourceFrames};
 const result=projectDraftSourceClock({identity:{...before,clipId:m.clipId,timelineStartMs:m.timelineStartMs,durationMs:m.durationMs},map:m,clock});assert(result);
 assert.equal(result.timelineBeatMs.length,2);
 assert(Math.abs(result.timelineBeatMs[0]!-(p.timelineStartFrame/44.1+100*ratio))<1e-7);
});
test("explicit rough placement can translate a draft slice, never a whole fitted source",()=>{
 const r=splitVerifiedPreparedVocalMap({map,before,rightClipId:"right",splitOffsetMs:1207});assert(r);
 const id={...before,clipId:r.right.clipId,timelineStartMs:r.right.timelineStartMs,durationMs:r.right.durationMs};
 const delta=1200,after={...id,timelineStartMs:id.timelineStartMs+delta};
 assert.equal(translateVerifiedClipTempoMap({map:r.right,before:id,after,approvedTimelineDeltaMs:delta}),null);
 const shifted=translateVerifiedClipTempoMap({map:r.right,before:id,after,approvedTimelineDeltaMs:delta,maximumApprovedMoveMs:5000});assert(shifted);
 assert.deepEqual(shifted.preparedRole?.draftSlice,r.right.preparedRole?.draftSlice);
 assert.equal(shifted.preparedRole!.timelineStartFrame-r.right.preparedRole!.timelineStartFrame,52920);
 assert.equal(translateVerifiedClipTempoMap({map,before,after:{...before,timelineStartMs:before.timelineStartMs+delta},approvedTimelineDeltaMs:delta,maximumApprovedMoveMs:5000}),null);
});
test("rough cursor finds the nearest two-sided quiet cut and refuses audible boundaries",()=>{
 const center=Math.round((before.timelineStartMs+1200)*44.1)-timelineStartFrame,from=center-3000;
 const window=new Float32Array(6000*2).fill(.1);
 // A narrow quiet window begins 800 frames AFTER the requested rough point.
 window.fill(0,(3000+800)*2,(3000+2200)*2);
 const result=findQuietPreparedVocalCut({map,requestedOffsetMs:1200,radiusMs:100,rawWindowStartFrame:from,preparedWindow:window});
 assert(result);assert(result.offsetMs>1200&&result.offsetMs<1250);assert(result.measurement.quiet);
 assert.equal(findQuietPreparedVocalCut({map,requestedOffsetMs:1200,radiusMs:5,rawWindowStartFrame:from,preparedWindow:window}),null);
 assert.equal(measurePreparedCutQuietness(window,3800)?.quiet,false);
 assert.equal(findQuietPreparedVocalCut({map,requestedOffsetMs:1200,radiusMs:251,rawWindowStartFrame:from,preparedWindow:window}),null);
});
test("fused prepared vocal split retains exact mode and parent output range",()=>{
 const fused=parsePersistedClipTempoMap({...map,preparedRole:{...map.preparedRole!,renderMode:"fused-vocal-v1"}});assert(fused?.preparedRole);
 const r=splitVerifiedPreparedVocalMap({map:fused,before,rightClipId:"right",splitOffsetMs:1207});assert(r);
 const a=r.left.preparedRole!,b=r.right.preparedRole!;assert.equal(a.renderMode,"fused-vocal-v1");assert.equal(b.renderMode,"fused-vocal-v1");
 const joined=new Float32Array(original.length);joined.set(cropPreparedRole(prepared,a,0,a.clipFrames)!);joined.set(cropPreparedRole(prepared,b,0,b.clipFrames)!,a.clipFrames*2);
 assert.deepEqual(joined,original);
});

// Original non-musical diagnostic: an isolated upcoming onset and a
// completed release are not a two-sided activity observation.
test("exposed draft cut keeps one-sided quick pauses, reports two-sided activity",()=>{
 const n=DRAFT_EXPOSED_EDGE_CONTEXT_FRAMES,context=new Float32Array(n*4);
 const pulse=(fromMs:number,toMs:number)=>{
  for(let f=n+Math.round(44.1*fromMs);f<n+Math.round(44.1*toMs);f++){
   const x=.2*Math.sin(2*Math.PI*181*f/44100);context[f*2]=context[f*2+1]=x;
  }
 };
 pulse(35,102);
 assert(measurePreparedCutQuietness(context,n)?.quiet);
 assert(measureExposedPreparedVocalBoundary(context)?.quiet);
 context.fill(0);pulse(-102,-35);
 assert(measureExposedPreparedVocalBoundary(context)?.quiet);
 pulse(35,102);
 assert(measurePreparedCutQuietness(context,n)?.quiet);
 assert.equal(measureExposedPreparedVocalBoundary(context)?.quiet,false);
 assert.equal(measureDraftExposedEdgeActivity(context)?.clear,false);
 const quiet=new Float32Array(n*4);
 assert(measureExposedPreparedVocalBoundary(quiet)?.quiet);
 assert.equal(measureExposedPreparedVocalBoundary(quiet.subarray(2)),null);
 quiet[n*2+5]=Number.NaN;
 assert.equal(measureExposedPreparedVocalBoundary(quiet),null);
});

test("automatic source context cannot infer affine coordinates from a transformed prepared map",()=>{
 assert(draftSupportsAutomaticAffineSourceContext({pitchSemitones:0}));
 assert.equal(draftSupportsAutomaticAffineSourceContext({pitchSemitones:1}),false);
 assert.equal(draftSupportsAutomaticAffineSourceContext({pitchSemitones:0,renderMode:"fused-vocal-v1"}),false);
 assert.equal(draftSupportsAutomaticAffineSourceContext({pitchSemitones:0,warpPoints:[{inputFrame:0,outputFrame:0},{inputFrame:100,outputFrame:102}]}),false);
 assert.equal(draftSupportsAutomaticAffineSourceContext({pitchSemitones:0,quietPhraseRotation:{startFrame:22050,endFrame:88200,deltaFrames:441,changedStartFrame:22050,changedEndFrame:88641}}),false);
});
