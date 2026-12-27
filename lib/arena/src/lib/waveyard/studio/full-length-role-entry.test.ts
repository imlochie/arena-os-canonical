import test from "node:test";
import assert from "node:assert/strict";
import {measureStemGroove} from "../types/stem-groove";
import {planDonorLayerPasses, planMashup, renderMashupWithBus} from "./mashup";
import {fitFullLengthRoleEntries} from "./full-length-role-entry";
const grid=Array.from({length:25},(_,i)=>i*500);
const p=(role:string,delay:number)=>({...measureStemGroove(role,grid.slice(0,-1).map(at=>({timestampMs:at+delay,strength:1,confidence:1})),grid,1),
 provenance:{analysisEngine:"test",analysisEngineVersion:"1",sourceChecksumSha256:"test",persistence:"request" as const}});
const common={baseEntryMs:500,durationMs:16000,donorRatio:1,donorSourceOffsetMs:0};
test("independent selected drum and instrument roles use their own measured phase without changing the vocal cue",()=>{
 const result=fitFullLengthRoleEntries({...common,lead:[p("drums",0),p("other",10)],donor:[p("drums",20),p("other",0)],selectedRoles:{drums:12000,other:12000}});
 assert.equal(result.drums!.timelineStartMs,480);
 assert.equal(result.other!.timelineStartMs,510);
 assert.equal(common.baseEntryMs,500);
});
test("mapped local timing is used for role placement only when the complete source and all quarters support it",()=>{
 const longGrid=Array.from({length:97},(_,i)=>i*500);
 const groove=(role:string,onsets:number[],grid:number[])=>({...measureStemGroove(role,onsets.map(timestampMs=>({timestampMs,strength:1,confidence:1})),grid,1),
  provenance:{analysisEngine:"test",analysisEngineVersion:"1",sourceChecksumSha256:"test",persistence:"request" as const}});
 const local={points:[{sourceMs:0,outputMs:0},{sourceMs:24000,outputMs:24000},{sourceMs:48000,outputMs:48000}],
  entryShiftMs:0,maximumRateDeviationPercent:0,baselineFit:{matchedBeats:90,comparedBeats:96,meanErrorMs:20},correctedFit:{matchedBeats:96,comparedBeats:96,meanErrorMs:3}};
 const anchor=groove("drums",longGrid.slice(0,-1),longGrid);
 const donor=groove("drums",longGrid.slice(0,-1).map(t=>t+20),longGrid);
 const input={...common,baseEntryMs:500,durationMs:49000,lead:[anchor],donor:[donor],selectedRoles:{drums:48000},donorTempoMap:local};
 const fitted=fitFullLengthRoleEntries(input);
 assert.equal(fitted.drums!.shiftMs,-20);
 assert.equal(fitted.drums!.timelineStartMs,480);
 assert.equal(fitFullLengthRoleEntries({...input,selectedRoles:{drums:48001}}).drums!.shiftMs,0);
 const mixed=groove("drums",longGrid.slice(0,-1).map(t=>t+(t<36000?20:0)),longGrid);
 assert.equal(fitFullLengthRoleEntries({...input,donor:[mixed]}).drums!.shiftMs,0);
});

test("conflicting drum and bass corrections protect donor groove; missing evidence and crop abstain",()=>{
 const result=fitFullLengthRoleEntries({...common,lead:[p("drums",0),p("bass",0),p("other",10)],donor:[p("drums",20),p("bass",0),p("other",0)],selectedRoles:{drums:12000,bass:12000,other:15500,guitar:12000}});
 assert.equal(result.drums!.shiftMs,0);
 assert.equal(result.bass!.shiftMs,0);
 assert.equal(result.other!.shiftMs,0);
 assert.equal(result.guitar!.shiftMs,0);
});

test("render and saved pass helper share independent role offsets without moving the vocal or skipping a source opening",()=>{
 const profile={bpm:120,bpmConfidence:1,musicalKey:"C major",keyConfidence:1,durationMs:4000,sections:[]};
 const planned=planMashup({...profile,role:"vocals"},{...profile,role:"instrumental"},{strategy:"full-length",jointTempo:false});
 assert.ok(planned.ok);
 const offsets=(at:number)=>({timelineStartMs:at,shiftMs:at-500,comparedOnsets:16,beforeErrorMs:20,afterErrorMs:0,reason:"test"});
 const plan={...planned.plan,segments:[{...planned.plan.segments[0]!,mashupStartMs:500,mashupEndMs:3500}],durationMs:4000,donorRoleEntries:{drums:offsets(480),other:offsets(520)}};
 const passes=planDonorLayerPasses(plan,3000,"drums");
 assert.equal(passes[0]!.timelineStartMs,480);
 assert.equal(passes[0]!.sourceOffsetMs,0);
 assert.equal(passes[1]!.timelineStartMs,3480);
 assert.equal(planDonorLayerPasses(plan,3000,"other")[0]!.timelineStartMs,520);
 const rate=8000;
 const pcm=(ch:number)=>{const result=new Float32Array(rate*3*2);for(let n=0;n<rate*3;n++)result[n*2+ch]=.15;return result;};
 const rendered=renderMashupWithBus(plan,{sampleRate:rate,vocals:new Float32Array(rate*4*2),bed:new Float32Array(rate*4*2),stems:new Map([["donor_drums",pcm(0)],["donor_other",pcm(1)]]),layerStemTypes:["drums","other"],mix:{limit:false,matchVocalLoudness:false}});
 assert.ok(rendered.pcm[Math.round(.49*rate)*2]>.05);
 assert.equal(rendered.pcm[Math.round(.49*rate)*2+1],0);
 assert.ok(rendered.pcm[Math.round(.53*rate)*2+1]>.05);
 assert.equal(plan.segments[0]!.mashupStartMs,500);
});
