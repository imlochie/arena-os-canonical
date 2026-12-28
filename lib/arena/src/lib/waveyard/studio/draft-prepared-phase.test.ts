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

import {qualifyLocalVocalPhraseClock} from "./native-local-vocal-phrase";
const variableGrid=[100];for(let i=1;i<200;i++)variableGrid.push(variableGrid.at(-1)!+[490,500,510][i%3]!);
const localAttacks=variableGrid.map((timestampMs,i)=>({timestampMs:timestampMs+(i%3-1)*3,strength:.9,confidence:.95}));
const vocalOffbeats=variableGrid.map((t,i)=>t+150+(i%3)*10).filter(t=>t<100000);
function local(id:string,drum:string,raw=localAttacks,startMs=19000,endMs=45000){
 return qualifyLocalVocalPhraseClock({sourceChecksumSha256:sha(id),drumChecksumSha256:sha(drum),frames:4410000,grid:variableGrid,confidence:.9,rawAttacks:raw,drumAttacks:localAttacks,startMs,endMs});
}
test("a locally verified variable groove supports a draft translation without changing the vocal's internal delivery",()=>{
 const lead=local("a","b"),donor=local("c","d");assert(lead&&donor);
 const p=proposeDraftPreparedPhase({...input,lead,donor,voicedAttacksMs:vocalOffbeats,preparedAttacksMs:vocalOffbeats.map(t=>t+3)});
 assert(p);assert.equal(p.deltaMs,-70);assert.equal(p.proposedStartFrame,44100*20);
 assert.equal(p.leadWitness,"local-original-and-drums-heldout");
 assert(p.proof.beats.every(q=>q.n>=3&&q.afterMeanMs<1));
 assert(p.proof.preparedAttacks.every(q=>q.afterMeanMs<4));
});
test("local draft fallback still rejects contradicted clocks, missing prepared attacks, mixed authority, or unsupported boundaries",()=>{
 const lead=local("a","b"),donor=local("c","d");assert(lead&&donor);
 const x={...input,lead,donor,voicedAttacksMs:vocalOffbeats,preparedAttacksMs:vocalOffbeats.map(t=>t+3)};
 // Manipulate one of the otherwise held-out quarters, not the training data.
 const shifted=localAttacks.map(a=>({...a,timestampMs:a.timestampMs+(a.timestampMs>=25500&&a.timestampMs<32000?100:0)}));
 assert.equal(local("a","b",shifted),null);
 assert.equal(proposeDraftPreparedPhase({...x,preparedAttacksMs:vocalOffbeats.filter(t=>t<27000)}),null);
 const ambiguous=vocalOffbeats.flatMap(t=>[t-4,t+4]);
 assert.equal(proposeDraftPreparedPhase({...x,preparedAttacksMs:ambiguous}),null);
 assert.equal(proposeDraftPreparedPhase({...x,donor:input.donor}),null);
 const truncated=local("a","b",localAttacks,20000,44000);assert(truncated);
 assert.equal(proposeDraftPreparedPhase({...x,lead:truncated}),null);
 assert.equal(proposeDraftPreparedPhase({...x,clipStartFrame:44100*20}),null);
 assert.equal(proposeDraftPreparedPhase({...x,otherVocalIntervals:[{startFrame:44100*19,endFrame:x.clipStartFrame}]}),null);
});

import {detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
test("signal control: actual isolated and original stereo attacks verify a local variable clock",()=>{
 // Non-musical broadband diagnostic packets on the known variable test
 // clock; the brighter original mix includes a distinct extra component.
 const frames=4410000,raw=new Float32Array(frames*2),drum=new Float32Array(frames*2);
 let seed=123456;
 for(const ms of variableGrid){
  const a=Math.round(ms*44.1);
  for(let i=0;i<1323&&a+i<frames;i++){
   seed=(Math.imul(seed,1664525)+1013904223)|0;
   const v=(seed/2147483648)*.35*Math.exp(-i/330);
   const extra=.08*Math.sin(i*.13)*Math.exp(-i/440);
   drum[2*(a+i)]=v;drum[2*(a+i)+1]=v*.84;
   raw[2*(a+i)]=v+extra;raw[2*(a+i)+1]=v*.84+extra*.6;
  }
 }
 const rawFound=detectSpectralAttacks(downsampleToAnalysisPcm(raw)),drumFound=detectSpectralAttacks(downsampleToAnalysisPcm(drum));
 const c=qualifyLocalVocalPhraseClock({sourceChecksumSha256:sha("a"),drumChecksumSha256:sha("b"),frames,grid:variableGrid,confidence:.9,rawAttacks:rawFound,drumAttacks:drumFound,startMs:19000,endMs:45000});
 assert(c,`actual detector yielded ${rawFound.length}/${drumFound.length} attacks but no local evidence`);
 assert(c.raw.quarters.every(q=>q.covered>=8));
 assert(c.drum.quarters.every(q=>q.covered>=8));
 assert.equal(qualifyLocalVocalPhraseClock({sourceChecksumSha256:sha("a"),drumChecksumSha256:sha("b"),frames,grid:variableGrid,confidence:.9,rawAttacks:rawFound,drumAttacks:[],startMs:19000,endMs:45000}),null);
});
