import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {createKeptLeadReplayReceipt,replayKeptLeadClip,validateKeptLeadReplayReceipt,type KeptReplayClip,type KeptReplaySource} from "./kept-lead-replay";
import {parseKeptLeadGeometry,type KeptLeadGeometry} from "./kept-lead-geometry";
const sr=44100;
const clock:KeptLeadGeometry={startMs:1200,endMs:10200,points:Array.from({length:19},(_,i)=>({hostMs:1200+i*500,outputMs:i*550+(i%2?8:0)}))};
const digest=(p:Float32Array)=>createHash("sha256").update(Buffer.from(p.buffer,p.byteOffset,p.byteLength)).digest("hex");
function signal(index:number):KeptReplaySource{
 const pcm=new Float32Array(sr*14*2);
 for(let i=0;i<pcm.length/2;i++){
  // Nonmusical varying test signal, with regularly recurring transient
  // envelopes and stereo content, not an original song or music fixture.
  const envelope=i%(sr/2)<sr*.01?.7:.12;
  const x=envelope*Math.sin(i*(.017+index*.013)+i*i*1e-8);
  pcm[2*i]=x;pcm[2*i+1]=x*.7;
 }
 return {sourceAssetId:"source-"+index,stemAssetId:"stem-"+index,sourceChecksum:String(index).repeat(64),stemChecksum:digest(pcm),pcm};
}
const sources=[signal(1),signal(2),signal(3)];
function clip(index:number,role:KeptReplayClip["role"],hostStartMs:number,hostDurationMs:number,sourceOffsetMs:number,sourceRate=1):KeptReplayClip{
 const s=sources[index]!;
 return {clipId:"clip-"+index,role,sourceAssetId:s.sourceAssetId,stemAssetId:s.stemAssetId,sourceChecksum:s.sourceChecksum,stemChecksum:s.stemChecksum,
  sourceFrames:s.pcm.length/2,hostStartMs,hostDurationMs,sourceOffsetMs,sourceRate,pitchSemitones:0,fittedGain:1};
}
const clips=[clip(0,"drums",0,12000,0),clip(1,"vocals",0,5150,0),clip(2,"vocals",5150,6400,725,1.05)];
test("common non-affine replay retains staggered original and donor takes and cold renders exact clip ranges",()=>{
 const receipt=createKeptLeadReplayReceipt({clock,clips,sources});
 assert.ok(receipt);
 const saved=JSON.parse(JSON.stringify(receipt));
 const reopened=validateKeptLeadReplayReceipt(saved,{clock,clips});assert.ok(reopened);
 assert.equal(reopened.schedule.outputFrames,Math.round(9900*44.1));
 const drum=reopened.clips[0]!,prefix=reopened.clips[1]!,donor=reopened.clips[2]!;
 assert.equal(drum.geometry.timelineStartFrame,0);
 assert.equal(drum.geometry.clipFrames,reopened.schedule.outputFrames);
 assert.equal(prefix.geometry.timelineStartFrame+prefix.geometry.clipFrames,donor.geometry.timelineStartFrame);
 assert.equal(donor.geometry.timelineStartFrame+donor.geometry.clipFrames,reopened.schedule.outputFrames);
 assert.equal(donor.geometry.points[0]!.sourceFrame,Math.round(725*44.1));
 assert.equal(donor.preparedStartFrame,Math.round(725/1.05*44.1));
 for(const [i,c] of reopened.clips.entries()){
  const full=replayKeptLeadClip(reopened,c.clipId,sources[i]!);assert.ok(full);
  assert.equal(full.length,c.geometry.clipFrames*2);
  const from=500,to=Math.min(3200,c.geometry.clipFrames);
  const sliced=replayKeptLeadClip(reopened,c.clipId,sources[i]!,from,to);assert.ok(sliced);
  assert.equal(digest(sliced),digest(full.subarray(from*2,to*2)));
 }
 assert.equal(replayKeptLeadClip(reopened,donor.clipId,sources[0]!),null);
 assert.equal(validateKeptLeadReplayReceipt({...saved,clips:saved.clips.map((c:any,i:number)=>i?c:{...c,sourceOffsetMs:9})},{clock,clips}),null);
 assert.equal(validateKeptLeadReplayReceipt({...saved,schedule:{...saved.schedule,points:saved.schedule.points.slice(0,-1)}},{clock,clips}),null);
 assert.equal(validateKeptLeadReplayReceipt(saved,{clock,clips:clips.map((c,i)=>i?c:{...c,stemChecksum:"a".repeat(64)})}),null);
});
test("invalid serialized clocks, same-role overlap and wrong source bytes are refused",()=>{
 assert.equal(parseKeptLeadGeometry({...clock,points:[]}),null);
 assert.equal(parseKeptLeadGeometry({...clock,points:[...clock.points].reverse()}),null);
 assert.equal(createKeptLeadReplayReceipt({clock,clips:clips.map((c,i)=>i===2?{...c,hostStartMs:4000}:c),sources}),null);
 assert.equal(createKeptLeadReplayReceipt({clock,clips,sources:sources.slice(0,2)}),null);
});

import {createKeptLeadClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange,parseSavedClipTimingMaps,clipTempoMapMatches} from "../studio/local-tempo-map";
import {preparedRangeSourceBinding} from "../studio/prepared-range-binding";
test("exact receipt survives Studio map serialization and clip-range render without a uniform-rate fallback",()=>{
 const receipt=createKeptLeadReplayReceipt({clock,clips,sources});assert.ok(receipt);
 const receiptSha256=createHash("sha256").update(JSON.stringify(receipt)).digest("hex");
 const map=createKeptLeadClipTempoMap({receipt,receiptSha256,clipId:"clip-2",remixTrackId:"remix-track-donor",sessionTempoBpm:120});
 assert.ok(map);
 assert.equal(map.uniformStretchRatio,undefined);
 assert.equal(map.rateMode,"kept-lead-replay");
 assert.equal(map.sourceOffsetMs,725);
 assert.equal(map.preparedRole!.clipFrames,receipt.clips[2]!.geometry.clipFrames);
 const persisted=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(map)));assert.deepEqual(persisted,map);
 assert.ok(clipTempoMapMatches(persisted!,{...persisted!,stemDurationMs:14000}));
 const win=makeLocalTempoMapWindow(persisted!,44100,40,80);assert.ok(win);
 assert.ok(win.preparedRole?.keptReplay);
 const out=renderLocalTempoMapRange(sources[2]!.pcm,44100,win,0);
 const exact=replayKeptLeadClip(receipt,"clip-2",sources[2]!,win.cropStartFrame,win.cropEndFrame);
 assert.ok(out&&exact);assert.equal(digest(out),digest(exact));
 const binding=preparedRangeSourceBinding(map);assert.ok(binding&&binding.length<1024);
 const invalid={...map,preparedRole:{...map.preparedRole,clipFrames:map.preparedRole!.clipFrames+1}};
 assert.equal(parseSavedClipTimingMaps([invalid],new Set([map.clipId])),null);
 assert.equal(parseSavedClipTimingMaps([] ,new Set([map.clipId]),[map.clipId]),null);
 assert.equal(parseSavedClipTimingMaps(undefined,new Set([map.clipId]),[map.clipId]),null);
 assert.ok(parseSavedClipTimingMaps([map],new Set([map.clipId]),[map.clipId]));
 assert.equal(parseSavedClipTimingMaps([map],new Set(receipt.clips.map(c=>c.clipId))),null);
 for(const mutation of [{sourceOffsetMs:726},{stemAssetId:"different"},{timelineStartMs:map.timelineStartMs+1},{uniformStretchRatio:1},{rateMode:"measured-full-track"}]){
  assert.equal(parsePersistedClipTempoMap({...map,...mutation}),null);
 }
});
