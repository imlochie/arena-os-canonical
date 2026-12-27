import assert from "node:assert/strict";
import test from "node:test";
import {fitFullLengthInstrument} from "./full-length-instrument-fit";
import {donorClipTempoMap} from "./local-tempo-map";
import {planMashup,renderMashupWithBus} from "./mashup";
const chroma=(pcs:number[])=>Array.from({length:12},(_,p)=>pcs.includes(p)?1:0);
const windows=(pcs:number[],seconds=16)=>Array.from({length:seconds},(_,i)=>({startMs:1000*i,endMs:1000*(i+1),relativeChroma:chroma(pcs)}));
const pass={timelineStartMs:0,sourceOffsetMs:0,durationMs:16000,map:donorClipTempoMap(16000,16000,1)!};
const passes=[pass,{...pass,timelineStartMs:16000}];
const bass=Array.from({length:16},(_,i)=>({startMs:1000*i,endMs:1000*(i+1),midiNote:45,confidence:1}));
const common={source:windows([0,4,7]),retainedHarmony:windows([9,1,4]),retainedBass:bass,vocal:windows([4]),
 instrumentPasses:passes,vocalPasses:passes,vocalPitchSemitones:0,durationMs:32000,backingLoopMs:16000};
test("independent instrument pitch meets bass and protects singer across both full-track passes",()=>{
 const result=fitFullLengthInstrument(common);
 assert.equal(result.status,"measured");assert.equal(result.pitchSemitones,-3);
 const picked=result.scores.find(s=>s.pitchSemitones===-3)!;
 assert.equal(picked.bass.first,1);assert.equal(picked.bass.second,1);
 assert.ok(picked.vocal.mean>=result.scores.find(s=>s.pitchSemitones===0)!.vocal.mean);
});
test("instrument tuning must not sacrifice singer or guess missing bass",()=>{
 assert.equal(fitFullLengthInstrument({...common,vocal:windows([0]),retainedHarmony:windows([0,1,4])}).pitchSemitones,0);
 assert.equal(fitFullLengthInstrument({...common,retainedBass:[]}).status,"unavailable");
 assert.equal(fitFullLengthInstrument({...common,retainedBass:bass.slice(0,1)}).status,"unavailable");
});
test("renderer applies instrument-specific pitch while preserving rhythm and arrangement length",()=>{
 const profile={bpm:120,bpmConfidence:1,musicalKey:"C major",keyConfidence:1,durationMs:4000,sections:[]};
 const p=planMashup({...profile,role:"vocals"},{...profile,role:"instrumental"},{strategy:"full-length",jointTempo:false});assert.ok(p.ok);
 const plan={...p.plan,segments:[{...p.plan.segments[0]!,mashupStartMs:0,mashupEndMs:4000}],durationMs:4000};
 const rate=8000;const stem=(hz:number,ch:number)=>{const v=new Float32Array(rate*4*2);for(let n=0;n<rate*4;n++)v[n*2+ch]=.12*Math.sin(2*Math.PI*hz*n/rate);return v;};
 const input={sampleRate:rate,vocals:new Float32Array(rate*4*2),bed:new Float32Array(rate*4*2),stems:new Map([["donor_other",stem(200,0)],["donor_drums",stem(220,1)]]),layerStemTypes:["other","drums"],mix:{limit:false,matchVocalLoudness:false}};
 const before=renderMashupWithBus(plan,input).pcm;
 const after=renderMashupWithBus({...plan,donorInstrumentFits:{other:{status:"measured",pitchSemitones:-3,reason:"test",scores:[]}}},input).pcm;
 const hz=(s:Float32Array,ch:number)=>{let count=0;for(let i=rate;i<rate*3;i++)if(s[i*2+ch]>0&&s[(i-1)*2+ch]<=0)count++;return count/2;};
 assert.ok(Math.abs(hz(after,0)-168.18)<4);
 assert.equal(before.length,after.length);for(let i=1;i<after.length;i+=2)assert.equal(after[i],before[i]);
});

test("coordinate two donor parts only when singer independently gains retained harmony",()=>{
 const result=fitFullLengthInstrument({...common,vocal:windows([0])});
 assert.equal(result.pitchSemitones,-3);assert.equal(result.jointVocalPitchSemitones,-3);
 const rejected=fitFullLengthInstrument({...common,vocal:windows([0]),retainedHarmony:[]});
 assert.equal(rejected.jointVocalPitchSemitones,undefined);assert.equal(rejected.pitchSemitones,0);
});
