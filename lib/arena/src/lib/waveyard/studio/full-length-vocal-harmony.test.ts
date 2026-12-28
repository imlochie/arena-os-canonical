import test from "node:test";
import assert from "node:assert/strict";
import {fitFullLengthVocalHarmony,measureVocalBackingPitchBank,chooseJointLoopVocalPlacement,fitRepeatedNativeVocalHarmony} from "./full-length-vocal-harmony";
import type { VocalPitchFrame } from "../types/vocal-analysis";
import type { MashupSegment, MashupPlan } from "./mashup";

const scale=[0,2,4,5,7,9,11];
const durationMs=32000;
const segment:MashupSegment={mashupStartMs:0,mashupEndMs:durationMs,vocalsFromMs:0,vocalsToMs:durationMs,crossfadeMs:0,rationale:"synthetic fixture"};
function pitchAt(t:number){return scale[Math.floor(t/1000)%scale.length]!;}
function makeBank(root:number){
  return {durationMs,hopMs:250,windows:Array.from({length:128},(_,i)=>{
    const atMs=125+i*250;
    const chroma=Array<number>(12).fill(0);
    for(const p of scale)chroma[(p+root)%12]=.02;
    chroma[(pitchAt(atMs)+root)%12]!+=.86;
    return {atMs,chroma};
  })};
}
function voice(shift:number):VocalPitchFrame[]{
  return Array.from({length:Math.floor(durationMs/30)},(_,i)=>{
    const timestampMs=i*30;
    const nearestMidiNote=60+pitchAt(timestampMs)+shift;
    return {timestampMs,frequencyHz:440*2**((nearestMidiNote-69)/12),midiFloat:nearestMidiNote,nearestMidiNote,confidence:.95,voiced:true};
  });
}
const input=(shift:number)=>({frames:voice(shift),segments:[segment],ratio:1,sourceDurationMs:durationMs,durationMs,bass:makeBank(0),melody:makeBank(0)});
test("unknown global key fallback finds an independently corroborated vocal transpose",()=>{
  const fit=fitFullLengthVocalHarmony(input(1));
  assert.equal(fit.status,"measured");assert.equal(fit.semitones,-1);
  const base=fit.scores.find(s=>s.semitones===0)!;
  const corrected=fit.scores.find(s=>s.semitones===-1)!;
  assert.ok(corrected.scaleShare>base.scaleShare+.3);
  assert.ok(corrected.localSupport>base.localSupport+.3);
});
test("long vocals are evaluated against the actual retained backing source restarts",()=>{
 const long=durationMs*2;
 const frames=Array.from({length:Math.floor(long/30)},(_,i)=>{
  const timestampMs=i*30,nearestMidiNote=60+pitchAt(timestampMs%durationMs)+1;
  return {timestampMs,frequencyHz:440*2**((nearestMidiNote-69)/12),midiFloat:nearestMidiNote,nearestMidiNote,confidence:.95,voiced:true};
 });
 const longInput={...input(1),frames,durationMs:long,sourceDurationMs:long,
  segments:[{...segment,mashupEndMs:long,vocalsToMs:long}],backingLoopMs:durationMs};
 const fit=fitFullLengthVocalHarmony(longInput);
 assert.equal(fit.status,"measured");assert.equal(fit.semitones,-1);
 assert.ok(fit.matchedFrames&&fit.matchedFrames>1000);
 assert.equal(fitFullLengthVocalHarmony({...longInput,backingLoopMs:durationMs+20}).status,"unavailable");
 assert.equal(fitFullLengthVocalHarmony({...longInput,backingLoopMs:undefined}).status,"unavailable");
});

test("joint search changes entry and pitch only with independent support across the same four quarters",()=>{
 const long=durationMs*2;
 const frames=Array.from({length:Math.floor(long/30)},(_,i)=>{
  const timestampMs=i*30,nearestMidiNote=60+pitchAt(timestampMs%durationMs)+1;
  return {timestampMs,frequencyHz:440*2**((nearestMidiNote-69)/12),midiFloat:nearestMidiNote,nearestMidiNote,confidence:.95,voiced:true};
 });
 const timing={points:[{sourceMs:0,outputMs:0},{sourceMs:long/2,outputMs:long/2},{sourceMs:long,outputMs:long}],
  entryShiftMs:0,maximumRateDeviationPercent:0,correctedFit:{matchedBeats:100,comparedBeats:112,meanErrorMs:20},baselineFit:{matchedBeats:80,comparedBeats:112,meanErrorMs:50}};
 const make=(at:number)=>({alignmentStrategy:"full-length",backingLoopMs:durationMs,masterBpm:120,vocalsStretchRatio:1,vocalsPitchSemitones:0,
  durationMs:at+long,segments:[{...segment,mashupStartMs:at,mashupEndMs:at+long,vocalsToMs:long,localTempoMap:timing}]}) as MashupPlan;
 const baseline=make(2000),candidate=make(0);
 const trial={baseline,candidates:[candidate],frames,sourceDurationMs:long,bass:makeBank(0),melody:makeBank(0)};
 const selected=chooseJointLoopVocalPlacement(trial);
 assert.ok(selected);assert.equal(selected.plan,candidate);assert.equal(selected.fit.semitones,-1);
 assert.ok(selected.fit.jointPlacement&&selected.fit.jointPlacement.selectedSupport-selected.fit.jointPlacement.baselineSupport>.03);
 assert.equal(chooseJointLoopVocalPlacement({...trial,candidates:[{...candidate,segments:[{...candidate.segments[0]!,localTempoMap:{...timing,correctedFit:{...timing.correctedFit,meanErrorMs:60}}}]}]}),null);
 assert.equal(chooseJointLoopVocalPlacement({...trial,frames:frames.slice(0,200)}),null);
});

test("already compatible vocal is not shifted",()=>{
  const fit=fitFullLengthVocalHarmony(input(0));assert.equal(fit.semitones,0);
});
test("conflicting independent backing layers abstain",()=>{
  const fit=fitFullLengthVocalHarmony({...input(1),bass:makeBank(5)});
  assert.equal(fit.status,"unavailable");assert.equal(fit.semitones,0);
});
test("partial, unvoiced or insufficient evidence cannot authorize a move",()=>{
  for(const fit of [
    fitFullLengthVocalHarmony({...input(1),frames:voice(1).slice(0,100)}),
    fitFullLengthVocalHarmony({...input(1),frames:voice(1).map(f=>({...f,voiced:false}))}),
    fitFullLengthVocalHarmony({...input(1),segments:[{...segment,vocalsFromMs:1000}]}),
    fitFullLengthVocalHarmony({...input(1),durationMs:durationMs+1000}),
  ]){assert.equal(fit.status,"unavailable");assert.equal(fit.semitones,0);}
});
test("peak measurement identifies a known A pitch and rejects silence",()=>{
  const samples=new Float32Array(4*44100*2);
  for(let i=0;i<samples.length/2;i++)samples[i*2]=samples[i*2+1]=.2*Math.sin(2*Math.PI*220*i/44100);
  const bank=measureVocalBackingPitchBank(samples,44100,"melody");
  assert.ok(bank.windows.length>5);
  assert.ok(bank.windows.every(w=>w.chroma[9]!>.9));
  assert.equal(measureVocalBackingPitchBank(new Float32Array(samples.length),44100,"melody").windows.length,0);
});

test("repeat-aware vocal harmony requires the same decision on each actual complete pass and final prefix",()=>{
 const total=durationMs*2+24000;
 const make=(start:number,len:number)=>({...segment,mashupStartMs:start,mashupEndMs:start+len,vocalsToMs:len,localTempoMap:{
  points:[{sourceMs:0,outputMs:0},{sourceMs:len,outputMs:len}],entryShiftMs:0,maximumRateDeviationPercent:0,
  correctedFit:{matchedBeats:50,comparedBeats:50,meanErrorMs:0},baselineFit:{matchedBeats:50,comparedBeats:50,meanErrorMs:0}}});
 const segments=[make(0,durationMs),make(durationMs,durationMs),make(durationMs*2,24000)];
 const repeat=(bank:ReturnType<typeof makeBank>,laterRoot=0)=>{
  const later=makeBank(laterRoot);
  return {...bank,durationMs:total,windows:[...bank.windows,
   ...later.windows.map(w=>({...w,atMs:w.atMs+durationMs})),
   ...bank.windows.filter(w=>w.atMs<24000).map(w=>({...w,atMs:w.atMs+durationMs*2}))]};
 };
 const args={...input(1),segments,durationMs:total,bass:repeat(makeBank(0)),melody:repeat(makeBank(0))};
 const fitted=fitRepeatedNativeVocalHarmony(args);
 assert.equal(fitted.status,"measured");assert.equal(fitted.semitones,-1);
 assert.equal(fitted.passFits.length,3);assert.ok(fitted.passFits[2]!.stableFrames!<fitted.passFits[0]!.stableFrames!);
 const conflict=fitRepeatedNativeVocalHarmony({...args,bass:repeat(makeBank(0),1),melody:repeat(makeBank(0),1)});
 assert.equal(conflict.semitones,0);
 // Keep the same overall pitch collection, but change the harmony at
 // the second playback position. Do not let the first pass override it.
 const differentSecond={...args.bass,windows:args.bass.windows.map(w=>{
  if(w.atMs<durationMs||w.atMs>=durationMs*2)return w;
  const at=(w.atMs-durationMs+1000)%durationMs;
  const later=makeBank(0).windows[Math.floor(at/250)]!;
  return {...w,chroma:later.chroma};
 })};
 const disagreement=fitRepeatedNativeVocalHarmony({...args,bass:differentSecond,melody:differentSecond});
 assert.equal(disagreement.passFits[0]!.semitones,-1);
 assert.equal(disagreement.passFits[1]!.status,"measured");
 assert.equal(disagreement.passFits[1]!.semitones,0);
 assert.equal(disagreement.semitones,0);
 assert.match(disagreement.reason,/disagree/);
 const gap=350;
 const delayedSegments=segments.map((s,i)=>({...s,mashupStartMs:s.mashupStartMs+i*gap,mashupEndMs:s.mashupEndMs+i*gap}));
 const delayedBank={...args.bass,durationMs:total+2*gap,windows:args.bass.windows.map(w=>({...w,atMs:w.atMs+Math.floor(w.atMs/durationMs)*gap}))};
 const delayedArgs={...args,segments:delayedSegments,durationMs:total+2*gap,bass:delayedBank,melody:delayedBank};
 assert.equal(fitRepeatedNativeVocalHarmony(delayedArgs).status,"unavailable","unverified gap cannot be silently accepted");
 assert.equal(fitRepeatedNativeVocalHarmony({...delayedArgs,verifiedRestartGapMs:gap}).semitones,-1);
 assert.equal(fitRepeatedNativeVocalHarmony({...delayedArgs,verifiedRestartGapMs:gap+50}).status,"unavailable");
 assert.equal(fitRepeatedNativeVocalHarmony({...args,segments:[{...segments[0]!,vocalsToMs:durationMs-1000},...segments.slice(1)]}).status,"unavailable");
 assert.equal(fitRepeatedNativeVocalHarmony({...args,segments:[segments[0]!,{...segments[1]!,mashupStartMs:durationMs+100},segments[2]!]}).status,"unavailable");
});

test("a verified backing restart gap measures the actual prefix without inventing notes in silence",()=>{
 const gap=250,cycle=durationMs+gap,long=durationMs*2+gap;
 const frames=Array.from({length:Math.floor(long/30)},(_,i)=>{const timestampMs=i*30;const local=timestampMs%cycle,nearestMidiNote=local>=durationMs?61:60+pitchAt(local)+1;return {timestampMs,frequencyHz:440*2**((nearestMidiNote-69)/12),midiFloat:nearestMidiNote,nearestMidiNote,confidence:.95,voiced:true};});
 const trial={...input(1),frames,durationMs:long,sourceDurationMs:long,segments:[{...segment,mashupEndMs:long,vocalsToMs:long}],backingLoopMs:durationMs,backingRestartGapMs:gap};
 const fit=fitFullLengthVocalHarmony(trial);assert.equal(fit.status,"measured");assert.equal(fit.semitones,-1);
 assert.equal(fitFullLengthVocalHarmony({...trial,backingRestartGapMs:401}).status,"unavailable");assert.equal(fitFullLengthVocalHarmony({...trial,backingLoopMs:undefined}).status,"unavailable");
});

test("global key abstention exposes independent role coverage and ambiguity without changing pitch",()=>{
 const conflict=fitFullLengthVocalHarmony({...input(1),melody:makeBank(4)});
 assert.equal(conflict.status,"unavailable");
 assert.equal(conflict.semitones,0);
 const [bass,melody]=conflict.collectionEvidence!;
 assert.equal(bass!.role,"bass");assert.equal(melody!.role,"melody");
 assert.notEqual(bass!.leadingCollection,melody!.leadingCollection);
 const sparse=fitFullLengthVocalHarmony({...input(1),bass:{...makeBank(0),windows:[]}});
 assert.equal(sparse.status,"unavailable");
 assert.equal(sparse.collectionEvidence?.[0]?.activeWindows,0);
 assert.equal(sparse.collectionEvidence?.[0]?.leadingCollection,null);
 assert.equal(sparse.collectionEvidence?.[1]?.activeWindows,128);
 assert.equal(sparse.semitones,0);
});
