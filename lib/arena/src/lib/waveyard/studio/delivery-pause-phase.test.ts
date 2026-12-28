import test from "node:test";
import assert from "node:assert/strict";
import {chooseDeliveryPausePhase,verifiedStereoVocalCut} from "./delivery-pause-phase";
const sourceEndMs=104000,cutMs=48000;
const donorGrid=Array.from({length:176},(_,i)=>i*600),leadGrid=Array.from({length:188},(_,i)=>i*564+500);
const events=(g:number[])=>g.map(timestampMs=>({timestampMs,strength:.9,confidence:.9}));
const clocks={donorGrid,leadGrid,donorDrums:events(donorGrid),leadDrums:events(leadGrid)};
const voiceAttacksMs=donorGrid.flatMap(t=>[t+115,t+395]).filter(t=>t<sourceEndMs);
const delay=(t:number)=>Math.max(0,Math.min(1,(t-47000)/1000))*45;
const base={clocks,sourceEndMs,cutMs,voiceAttacksMs,maximumExtraMs:60,mapSourceMs:(t:number)=>500+.94*t-delay(t)};
test("a naturally syncopated source pickup learns the missing 45ms from training beats and independently improves the withheld later performance",()=>{
 const result=chooseDeliveryPausePhase(base);assert.ok(result);assert.equal(result.extraMs,45);assert.equal(result.ordinalOffset,0);
 for(const row of [...result.beats,...result.attacks]){assert.ok(row.events>=6);assert.ok(row.beforeMeanMs>=44.99);assert.ok(row.afterMeanMs<1e-8);assert.ok(row.afterP90Ms<1e-8);}
});
test("already aligned, a late recovery, contrary pulse, inadequate verified drums and half-time aliases all abstain",()=>{
 assert.equal(chooseDeliveryPausePhase({...base,mapSourceMs:t=>500+t*.94}),null);
 assert.equal(chooseDeliveryPausePhase({...base,mapSourceMs:t=>base.mapSourceMs(t)+Math.max(0,Math.min(1,(t-70000)/3000))*45}),null);
 assert.equal(chooseDeliveryPausePhase({...base,mapSourceMs:t=>500+t*.94+delay(t)}),null);
 assert.equal(chooseDeliveryPausePhase({...base,clocks:{...clocks,leadDrums:clocks.leadDrums.slice(0,50)}}),null);
 const half=leadGrid.filter((_,i)=>i%2===0);
 assert.equal(chooseDeliveryPausePhase({...base,clocks:{...clocks,leadGrid:half,leadDrums:events(half)}}),null);
 assert.equal(chooseDeliveryPausePhase({...base,voiceAttacksMs:voiceAttacksMs.filter(t=>t<78000)}),null);
});
test("no new beat ordinal when entire phrase is misplaced by a beat; inconsistent late ordinals are rejected",()=>{
 assert.equal(chooseDeliveryPausePhase({...base,mapSourceMs:t=>base.mapSourceMs(t)+(t>=cutMs?564:0)}),null);
});
test("a stereo-only phrase and isolated consonant cannot masquerade as silence",()=>{
 const pcm=new Float32Array(44100*4),cut=1000;
 assert.equal(verifiedStereoVocalCut(pcm,cut),true);
 for(let i=44000;i<44200;i++){pcm[2*i]=.1;pcm[2*i+1]=-.1;}
 assert.equal(verifiedStereoVocalCut(pcm,cut),false);
 pcm.fill(0);pcm[88200]=.03;assert.equal(verifiedStereoVocalCut(pcm,cut),false);
 pcm.fill(0);pcm[88200]=NaN;assert.equal(verifiedStereoVocalCut(pcm,cut),false);
});
