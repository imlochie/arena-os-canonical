
import test from "node:test";import assert from "node:assert/strict";
import {proveQuietPhraseRotation,applyQuietPhraseRotation,proposeQuietLocalVocalPhase} from "./native-local-vocal-phrase";
const f=(s:number)=>Math.round(s*44100),n=f(16);
function signal(){const p=new Float32Array(n*2);for(let i=f(3);i<f(11);i++){p[i*2]=(i%251+1)/1000;p[i*2+1]=-((i%239+1)/1000);}return p;}
test("positive and negative quiet rotations preserve every exact stereo frame",()=>{for(const d of [f(.05),-f(.05)]){const p=signal(),proof=proveQuietPhraseRotation({source:p,prepared:p,ratio:1,startFrame:f(2),endFrame:f(12),deltaFrames:d});assert(proof);const out=applyQuietPhraseRotation(p,proof);assert(out);assert.equal(out.length,p.length);assert.deepEqual(out.subarray((f(2)+d)*2,(f(12)+d)*2),p.subarray(f(2)*2,f(12)*2));assert.deepEqual(out.subarray(0,proof.changedStartFrame*2),p.subarray(0,proof.changedStartFrame*2));assert.deepEqual(out.subarray(proof.changedEndFrame*2),p.subarray(proof.changedEndFrame*2));const before=p.reduce((s,v)=>s+v*v,0),after=out.reduce((s,v)=>s+v*v,0);assert.equal(before,after);}});
test("active original or prepared boundary, invalid rotation and wrong length abstain",()=>{const p=signal(),s=p.slice(),a=f(2),b=f(12),d=f(.05);s[(b+d-10)*2]=.5;assert.equal(proveQuietPhraseRotation({source:s,prepared:p,ratio:1,startFrame:a,endFrame:b,deltaFrames:d}),null);const q=p.slice();q[(b+d-10)*2]=.5;assert.equal(proveQuietPhraseRotation({source:p,prepared:q,ratio:1,startFrame:a,endFrame:b,deltaFrames:d}),null);assert.equal(proveQuietPhraseRotation({source:p,prepared:p,ratio:.9,startFrame:a,endFrame:b,deltaFrames:d}),null);const proof=proveQuietPhraseRotation({source:p,prepared:p,ratio:1,startFrame:a,endFrame:b,deltaFrames:d})!;assert.equal(applyQuietPhraseRotation(q,proof),null);});
const hash=(x:string)=>x.repeat(64);
test("local shift learns only from source beat anchors and corroborates withheld and vocalist attacks",()=>{
 const duration=60,frames=f(duration),grid=Array.from({length:119},(_,i)=>i*500+250),leadGrid=grid.map((t,i)=>i>=20&&i<=60?t+50:t);
 const fit={periodMs:500,interceptMs:250,bpm:120,coverage:1,residualRmsMs:0,quarterBpms:[120,120,120,120]} as any;
 const lead={frames,grid:leadGrid,fit,sourceChecksumSha256:hash("a"),drumChecksumSha256:hash("b"),witness:"raw-spectral"} as const;
 const donor={frames,grid,fit,sourceChecksumSha256:hash("c"),drumChecksumSha256:hash("d"),witness:"raw-spectral"} as const;
 const base={preparedSourceFrames:frames,preparedOutputFrames:frames,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap:null}]};
 const voice={...base,role:"vocals",native:false,sourceId:"d",sourceChecksumSha256:donor.sourceChecksumSha256,stemChecksumSha256:hash("e")} as const;
 const backing={...base,role:"drums",native:true,sourceId:"l",sourceChecksumSha256:lead.sourceChecksumSha256,stemChecksumSha256:lead.drumChecksumSha256} as const;
 const a=f(11),b=f(29),pcm=new Float32Array(frames*2),events=grid.filter(t=>t>11200&&t<28800).flatMap(t=>[t+80,t+200]);
 for(const t of events)pcm[f(t/1000)*2]=.4;
 const args={lead,donor,vocal:voice as any,backing:backing as any,backingPassIndex:0,timelineFrames:frames,startFrame:a,endFrame:b,source:pcm,prepared:pcm,sourceIdentity:{sourceChecksumSha256:donor.sourceChecksumSha256,stemChecksumSha256:hash("e"),sampleRate:44100 as const},voicedAttacksMs:events,preparedAttacksMs:events};
 const proof=proposeQuietLocalVocalPhase(args);assert(proof);assert.equal(proof.rotation.deltaFrames,f(.05));assert(proof.preparedAttacks.every(x=>x.afterMeanMs<1));
 assert.equal(proposeQuietLocalVocalPhase({...args,lead:{...lead,grid}}),null);
 assert.equal(proposeQuietLocalVocalPhase({...args,preparedAttacksMs:events.map(t=>t+50)}),null);
});

import {qualifyLocalVocalPhraseClock} from "./native-local-vocal-phrase";
test("local alternative requires both source-mix and drum attacks with consistent withheld phase",()=>{
 const grid=Array.from({length:119},(_,i)=>i*500+250),events=(d:number)=>grid.map(timestampMs=>({timestampMs:timestampMs+d,strength:.8,confidence:.9}));
 const base={sourceChecksumSha256:hash("a"),drumChecksumSha256:hash("b"),frames:f(60),grid,confidence:.95,rawAttacks:events(10),drumAttacks:events(5),startMs:10000,endMs:42000};
 const r=qualifyLocalVocalPhraseClock(base);assert(r);assert.equal(r.witness,"local-original-and-drums-heldout");assert(r.grid.every(t=>t>=10000&&t<=42000));assert.equal(qualifyLocalVocalPhraseClock({...base,drumAttacks:events(-30)}),null);assert.equal(qualifyLocalVocalPhraseClock({...base,rawAttacks:events(10).filter(x=>x.timestampMs<26000)}),null);
});
