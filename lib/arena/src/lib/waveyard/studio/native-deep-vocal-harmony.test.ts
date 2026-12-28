import test from "node:test";
import assert from "node:assert/strict";
import {chooseNativeDeepHarmony,chooseNativeDeepNamedHarmonyFallback,describeNativeDeepBackingCoverage,verifyPreparedVocalPitch,agreeNativeDeepPlacedPasses,verifyNativeDeepRepeatPitch,type NativeDeepPassCheck} from "./native-deep-vocal-harmony";
type Row=Parameters<typeof chooseNativeDeepHarmony>[0][number];
const pc=(n:number)=>(n%12+12)%12;
function observed(shift=3):Row[]{
 return Array.from({length:200},(_,i)=>{
  const note=[60,62,64,67,69][i%5]!,chroma=Array<number>(12).fill(.01);chroma[pc(note+shift)]=.89;
  return {note,timeMs:i*250,quarter:Math.floor(i/50),chroma:{bass:chroma,other:chroma,melody:chroma,guitar:null,piano:null},chord:[pc(note+shift),pc(note+shift+(i%2?3:4)),pc(note+shift+(i%3?7:10))]};
 });
}
test("a unique measured pitch move must agree on every quarter, independent parts and named notes",()=>{
 const rows=observed();
 const result=chooseNativeDeepHarmony(rows,200);
 assert.equal(result.status,"measured");assert.equal(result.pitchSemitones,3);
 const keep=chooseNativeDeepHarmony(observed(0),200);
 assert.equal(keep.status,"measured");assert.equal(keep.pitchSemitones,0);
});
test("sparse syllables, late musical conflict, sparse extra lane defeat or chord disagreement abstain",()=>{
 const rows=observed();
 assert.equal(chooseNativeDeepHarmony(rows.slice(0,30),30).status,"unavailable");
 const reverse=observed(0);
 assert.equal(chooseNativeDeepHarmony(rows.map((r,i)=>i>=150?reverse[i]!:r),200).pitchSemitones,0);
 assert.equal(chooseNativeDeepHarmony(rows.map((r,i)=>i>=150?{...r,chroma:{...r.chroma,guitar:reverse[i]!.chroma.bass}}:r),200).status,"unavailable");
 assert.equal(chooseNativeDeepHarmony(rows.map(r=>({...r,chord:null})),200).status,"unavailable");
 assert.equal(chooseNativeDeepHarmony(rows.map((r,i)=>({...r,chord:reverse[i]!.chord})),200).status,"unavailable");
});
test("prepared pitch is checked against independent observed frames in all four quarters",()=>{
 const input=Array.from({length:200},(_,i)=>({timestampMs:i*250,nearestMidiNote:[60,62,65,67][i%4]!}));
 const after=input.map(f=>({timestampMs:f.timestampMs*1.1,nearestMidiNote:f.nearestMidiNote+3}));
 assert.equal(verifyPreparedVocalPitch(input,after,50000,1.1,3).verified,true);
 assert.equal(verifyPreparedVocalPitch(input,after.map((f,i)=>i>=150?{...f,nearestMidiNote:f.nearestMidiNote-1}:f),50000,1.1,3).verified,false);
});

test("repeat pitch requires the same measured choice for every placed passage, without pooling",()=>{
 const pass=(at:number,pitch=3,status:"measured"|"unavailable"="measured"):NativeDeepPassCheck=>({timelineStartFrame:at,durationFrames:441000,sourceDurationFrames:441000,status,reason:"control",pitchSemitones:pitch,stableFrames:200,matchedFrames:180});
 assert.equal(agreeNativeDeepPlacedPasses([pass(0),pass(441000)]),3);
 assert.equal(agreeNativeDeepPlacedPasses([pass(0),pass(441000,2)]),null);
 assert.equal(agreeNativeDeepPlacedPasses([pass(0),pass(441000,0,"unavailable")]),null);
 assert.equal(agreeNativeDeepPlacedPasses([pass(0),{...pass(441000),stableFrames:25,matchedFrames:25}]),null);
});
test("repeated pitch proof binds the actual repeat crop and measures rendered pitch in each quarter",()=>{
 const q={n:50,stable:55,median:3,exact:.91},check=(at:number,duration:number):NativeDeepPassCheck=>({timelineStartFrame:at,durationFrames:duration,sourceDurationFrames:duration,status:"measured",reason:"control",pitchSemitones:3,stableFrames:200,matchedFrames:180,renderQuarters:Array.from({length:4},()=>({...q}))});
 const checks=[check(0,441000),check(441000,220500)];
 const voice={pitchSemitones:3,passes:checks.map(c=>({timelineStartFrame:c.timelineStartFrame,durationFrames:c.durationFrames,sourceDurationFrames:c.sourceDurationFrames,sourceOffsetFrame:0}))} as Parameters<typeof verifyNativeDeepRepeatPitch>[1];
 const plan={nativeDeepHarmony:{passChecks:checks}} as Parameters<typeof verifyNativeDeepRepeatPitch>[0];
 assert(verifyNativeDeepRepeatPitch(plan,voice));
 assert(!verifyNativeDeepRepeatPitch(plan,{...voice,passes:voice.passes.map((p,i)=>i?{...p,timelineStartFrame:p.timelineStartFrame+1}:p)}));
 assert(!verifyNativeDeepRepeatPitch({...plan,nativeDeepHarmony:{...plan.nativeDeepHarmony!,passChecks:[checks[0]!,{...checks[1]!,renderQuarters:[q,q,q,{...q,exact:.4}]}]}},voice));
});
test("distinguish sparse backing observations from sparse vocal delivery without a pitch override",()=>{
 const all=observed().map(r=>({...r,chroma:{...r.chroma,other:null,guitar:r.chroma.other}}));
 const evidence=describeNativeDeepBackingCoverage(all,200);
 assert.match(evidence.reason,/Sustained vocalist evidence exists.*Other residual.*Guitar/);
 assert(evidence.coverage.every(q=>q.placed===50&&q.matched===0&&q.guitar===50));
 assert.equal(chooseNativeDeepHarmony(all.filter(r=>r.chroma.bass&&r.chroma.other&&r.chroma.melody),200).status,"unavailable");
 assert.equal(describeNativeDeepBackingCoverage(all.slice(0,30),30).reason,"");
 assert.equal(describeNativeDeepBackingCoverage(observed(),200).reason,"");
});
test("missing Bass cannot be hidden by a strong complete melody",()=>{
 const all=observed().map(r=>({...r,chroma:{...r.chroma,bass:r.quarter===0?null:r.chroma.bass}}));
 const evidence=describeNativeDeepBackingCoverage(all,200);
 assert.match(evidence.reason,/Bass/);assert.equal(evidence.coverage[0]?.matched,0);
 assert.equal(chooseNativeDeepHarmony(all.filter(r=>r.chroma.bass),200).status,"unavailable");
});

test("a sparse residual can be replaced as an evidence requirement only by both independently corroborated named lanes",()=>{
 const all=observed().map(r=>({...r,chroma:{...r.chroma,other:null,guitar:r.chroma.other,piano:r.chroma.other}}));
 assert.equal(chooseNativeDeepHarmony(all.filter(r=>r.chroma.bass&&r.chroma.other&&r.chroma.melody),200).status,"unavailable");
 const fallback=chooseNativeDeepNamedHarmonyFallback(all,200);
 assert.equal(fallback?.pitchSemitones,3);assert.equal(fallback?.witness,"guitar-piano-and-complete-melody");
 assert(describeNativeDeepBackingCoverage(all,200).coverage.every(q=>q.namedMatched===50&&q.matched===0));
 // The normal evidence path is never replaced.
 assert.equal(chooseNativeDeepNamedHarmonyFallback(observed().map(r=>({...r,chroma:{...r.chroma,guitar:r.chroma.other,piano:r.chroma.other}})),200),null);
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all.map(r=>({...r,chroma:{...r.chroma,piano:null}})),200),null);
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all.map(r=>r.quarter===0?{...r,chroma:{...r.chroma,bass:null}}:r),200),null);
 const keep=observed(0);
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all.map((r,i)=>i>=150?{...r,chroma:{...r.chroma,piano:keep[i]!.chroma.other}}:r),200),null);
 // A short contradictory half-quarter would be averaged away by global chroma.
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all.map((r,i)=>i>=175?{...r,chroma:{...r.chroma,guitar:keep[i]!.chroma.other}}:r),200),null);
 // Contradictory residual can be sparse, but still must not be hidden.
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all.map((r,i)=>i>=150&&i<165?{...r,chroma:{...r.chroma,other:keep[i]!.chroma.other}}:r),200),null);
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all.map(r=>({...r,chord:null})),200),null);
});

test("repeated F0 frames cannot masquerade as distinct note events in named-lane fallback",()=>{
 const all=observed().map((r,i)=>({...r,note:60+Math.floor(i/50),timeMs:i*10,chroma:{...r.chroma,other:null,guitar:r.chroma.other,piano:r.chroma.other}}));
 assert.equal(chooseNativeDeepNamedHarmonyFallback(all,200),null);
});

import {nativeDeepPlacedVocalQuarter} from "./native-deep-vocal-harmony";
test("placed singer quarters exclude an instrumental outro and any earlier instrumental opening",()=>{
 const complete={timelineStartFrame:0,durationFrames:6458771}; // complete placed vocal in real 8,734,464-frame Deep backing
 assert.equal(nativeDeepPlacedVocalQuarter(6458770,complete),3);
 assert.equal(nativeDeepPlacedVocalQuarter(6458771,complete),null);
 assert.equal(nativeDeepPlacedVocalQuarter(8734463,complete),null);
 const late={timelineStartFrame:44100,durationFrames:complete.durationFrames};
 assert.equal(nativeDeepPlacedVocalQuarter(44099,late),null);
 assert.equal(nativeDeepPlacedVocalQuarter(44100,late),0);
 assert.equal(nativeDeepPlacedVocalQuarter(44100+Math.ceil(complete.durationFrames*.75),late),3);
});
