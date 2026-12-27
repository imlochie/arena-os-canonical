import test from "node:test";import assert from "node:assert/strict";
import {qualifyDraftPhaseClock,proposeDraftPreparedPhase,assembleDraftPreparedWindow} from "./draft-prepared-phase";
const grid=Array.from({length:200},(_,i)=>100+i*500),fit={bpm:120,periodMs:500,interceptMs:100,rawBpm:120,coverage:.995,residualRmsMs:0,quarterBpms:[120,120,120,120]};
const sha=(s:string)=>s.repeat(64),pulse={bpm:180,train:.25,runner:{bpm:179,strength:.1,phaseDegrees:0},quarters:Array.from({length:4},()=>({strength:.22,phaseDegrees:0})),maxPhaseDegrees:4,stable:true};
const make=(id:string,drum:string,alternate=false)=>qualifyDraftPhaseClock({sourceChecksumSha256:sha(id),drumChecksumSha256:sha(drum),frames:4410000,grid,fit,confidence:.9,rawPulse:alternate?{status:"unverified",reason:"no common physical subdivision estimate"}:{status:"broadband-clock-supported",bpm:120,supportiveBands:["low"]},rawGridFit:fit,isolatedGridFit:fit,rawConfidence:.95,isolatedConfidence:.9,threeTwoDrum:pulse})!;
test("independent grids plus physical three-two pulse can corroborate a non-broadband source",()=>{assert.equal(make("a","b",true).witness,"independent-grid-and-three-two-drum");assert.equal(make("a","a",true),null);const input={sourceChecksumSha256:sha("a"),drumChecksumSha256:sha("b"),frames:4410000,grid,fit,confidence:.9,rawPulse:{status:"unverified" as const,reason:"no common physical subdivision estimate"},rawGridFit:{...fit,interceptMs:40},isolatedGridFit:fit,rawConfidence:.95,isolatedConfidence:.9,threeTwoDrum:pulse};assert.equal(qualifyDraftPhaseClock(input),null);assert.equal(qualifyDraftPhaseClock({...input,rawGridFit:fit,threeTwoDrum:{...pulse,stable:false}}),null);});
const voiced=Array.from({length:160},(_,i)=>300+i*500);
const input={lead:make("a","b"),donor:make("c","d",true),vocalChecksumSha256:sha("e"),ratio:1,preparedFrames:4410000,clipStartFrame:Math.round(20070*44.1),clipFrames:44100*24,parentStartFrame:44100*20,backingStartFrame:0,backingSourceOffsetFrame:0,backingFrames:4410000,targetFrames:4410000,voicedAttacksMs:voiced,preparedAttacksMs:voiced.map(t=>t+3),otherVocalIntervals:[]};
test("suggest small source-relative phase correction; preserve the native offbeat attack",()=>{const p=proposeDraftPreparedPhase(input);assert(p);assert.equal(p.deltaMs,-70);assert.equal(p.proposedStartFrame,44100*20);assert(p.proof.preparedAttacks.every(x=>x.afterMeanMs<4));});
test("abstain on missing actual prepared attacks, overlapping vocals or backing seam",()=>{assert.equal(proposeDraftPreparedPhase({...input,preparedAttacksMs:voiced.slice(0,5)}),null);assert.equal(proposeDraftPreparedPhase({...input,otherVocalIntervals:[{startFrame:44100*19,endFrame:input.clipStartFrame}]}),null);assert.equal(proposeDraftPreparedPhase({...input,backingFrames:44100*35}),null);assert.equal(proposeDraftPreparedPhase({...input,clipStartFrame:44100*20}),null);});

test("contradictory independent spectral evidence cannot be overridden",()=>{
 const x={sourceChecksumSha256:sha("a"),drumChecksumSha256:sha("b"),frames:4410000,grid,fit,confidence:.9,rawPulse:{status:"unverified" as const,reason:"conflicting stable spectral clock"},rawGridFit:fit,isolatedGridFit:fit,rawConfidence:.95,isolatedConfidence:.9,threeTwoDrum:pulse};
 assert.equal(qualifyDraftPhaseClock(x),null);
});

test("prepared draft analysis reads consecutive bounded cache ranges without padding",async()=>{
 const calls:[number,number][]=[],from=103,to=from+44100*25+3;
 const read=async(a:number,b:number)=>{calls.push([a,b]);const x=new Float32Array((b-a)*2);for(let i=0;i<x.length;i++)x[i]=(a*2+i)%997;return x;};
 const out=await assembleDraftPreparedWindow({from,to,preparedFrames:to+1,read});assert(out);assert.equal(out.length,(to-from)*2);assert.equal(calls.length,3);assert(calls.every(([a,b],i)=>b-a<=44100*15&&(!i||a===calls[i-1]![1])));assert.equal(out[44100*20*2+1],(from*2+44100*20*2+1)%997);
 assert.equal(await assembleDraftPreparedWindow({from,to,preparedFrames:to+1,read:async(a,b)=>a===from?new Float32Array((b-a)*2):null}),null);
});


test("short quiet-slice candidates require two densely evidenced, stricter halves",()=>{
 const short={...input,clipFrames:44100*10},p=proposeDraftPreparedPhase(short);assert(p);assert.equal(p.deltaMs,-70);assert.equal(p.proof.beats.length,2);assert.equal(p.proof.preparedAttacks.length,2);
 assert(p.proof.preparedAttacks.every(x=>x.n>=5&&x.afterMeanMs<=25&&x.afterP90Ms<=50));
 assert.equal(proposeDraftPreparedPhase({...short,clipFrames:44100*7.99}),null);
 assert.equal(proposeDraftPreparedPhase({...short,preparedAttacksMs:voiced.filter(t=>t<25000)}),null);
 const partial=voiced.filter(t=>t<25000||t>=30000);assert.equal(proposeDraftPreparedPhase({...short,voicedAttacksMs:partial}),null);
});
