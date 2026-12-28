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

test("same-bank bass and instruments retain exact relative timing even when their independent proposals differ by only six milliseconds",()=>{
 const input={...common,lead:[p("bass",0),p("other",0)],donor:[p("bass",20),p("other",26)],selectedRoles:{bass:12000,other:12000}};
 const independent=fitFullLengthRoleEntries(input);
 assert.equal(independent.bass!.shiftMs,-20);
 assert.equal(independent.other!.shiftMs,-26);
 const grouped=fitFullLengthRoleEntries({...input,coherentDonorBacking:["bass","other"]});
 assert.equal(grouped.bass!.shiftMs,-23);
 assert.equal(grouped.other!.shiftMs,-23);
 assert.equal(grouped.bass!.afterErrorMs,3);
 assert.equal(grouped.other!.afterErrorMs,3);
 const profile={bpm:120,bpmConfidence:1,musicalKey:"C major",keyConfidence:1,durationMs:12000,sections:[]};
 const planned=planMashup({...profile,role:"vocals"},{...profile,role:"instrumental"},{strategy:"full-length",jointTempo:false});
 assert.ok(planned.ok);
 const base={...planned.plan,segments:[{...planned.plan.segments[0]!,mashupStartMs:500,mashupEndMs:12500}],durationMs:16000};
 const rate=8000, marker=(channel:number)=>{const pcm=new Float32Array(rate*12*2);for(let i=0;i<rate*12;i++)if(i%4000<300)pcm[i*2+channel]=.12;return pcm;};
 const render=(entries:typeof grouped)=>renderMashupWithBus({...base,donorRoleEntries:entries},{sampleRate:rate,vocals:new Float32Array(rate*12*2),bed:new Float32Array(rate*16*2),stems:new Map([["donor_bass",marker(0)],["donor_other",marker(1)]]),layerStemTypes:["bass","other"],mix:{limit:false,matchVocalLoudness:false}}).pcm;
 const onset=(pcm:Float32Array,c:number,from:number,to:number)=>{for(let f=from;f<to;f++)if(Math.abs(pcm[f*2+c]!)>.001)return f;return -1;};
 const old=render(independent),actual=render(grouped);
 for(const start of [0,12000]){
  const a=Math.round((start+450)*rate/1000),b=Math.round((start+550)*rate/1000);
  assert.equal(Math.abs(onset(old,0,a,b)-onset(old,1,a,b)),48);
  const left=onset(actual,0,a,b),right=onset(actual,1,a,b);
  assert.ok(left>=a&&right>=a);assert.equal(left,right);
 }
 assert.equal(actual.length,rate*16*2);
 assert.equal(base.segments[0]!.mashupStartMs,500);
 const passes=planDonorLayerPasses({...base,donorRoleEntries:grouped},12000,"bass");
 assert.deepEqual(passes,planDonorLayerPasses({...base,donorRoleEntries:grouped},12000,"other"));
 assert.deepEqual(passes.map(x=>[x.timelineStartMs,x.sourceOffsetMs]),[[477,0],[12477,0]]);
});

test("a coherent multi-role donor abstains together on conflicting, unknown, or incomplete evidence",()=>{
 const input={...common,lead:[p("drums",0),p("bass",0),p("other",0)],donor:[p("drums",20),p("bass",23),p("other",10)],selectedRoles:{drums:12000,bass:12000,other:12000},coherentDonorBacking:["drums","bass","other"]};
 const eligible={...input,donor:[p("drums",20),p("bass",23),p("other",22)]};
 assert.deepEqual(Object.values(fitFullLengthRoleEntries(eligible)).map(x=>x.shiftMs),[-22,-22,-22]);
 for(const changed of [input,{...eligible,donor:eligible.donor.slice(0,2)},{...eligible,selectedRoles:{...eligible.selectedRoles,other:12001}}]){
  const fit=fitFullLengthRoleEntries(changed);assert.deepEqual(Object.values(fit).map(x=>x.shiftMs),[0,0,0]);
 }
 // Unmeasured Deep lanes also prevent partial shifts of the same backing.
 const deep=fitFullLengthRoleEntries({...input,donor:[p("drums",20),p("bass",23),p("other",22)],selectedRoles:{...input.selectedRoles,guitar:12000,piano:12000},coherentDonorBacking:[...input.coherentDonorBacking,"guitar","piano"]});
 assert.deepEqual(Object.values(deep).map(x=>x.shiftMs),[0,0,0,0,0]);
});

test("a long coherent donor rejects a global correction that hurts its final quarter",()=>{
 const g=Array.from({length:129},(_,i)=>i*500);
 const make=(role:string,delay:(n:number)=>number)=>({...measureStemGroove(role,g.slice(0,-1).map((t,i)=>({timestampMs:t+delay(i),strength:1,confidence:1})),g,1),provenance:{analysisEngine:"test",analysisEngineVersion:"1",sourceChecksumSha256:"test",persistence:"request" as const}});
 // Only the last 12 of 128 beats change pocket: a global 90% gate could
 // hide that local failure, but a quarter-specific gate must not.
 const input={baseEntryMs:500,durationMs:65500,donorRatio:1,donorSourceOffsetMs:0,lead:[make("bass",()=>0),make("other",()=>0)],donor:[make("bass",()=>20),make("other",i=>i>=116?0:20)],selectedRoles:{bass:64000,other:64000}};
 const individual=fitFullLengthRoleEntries(input);assert.equal(individual.bass!.shiftMs,-20);assert.equal(individual.other!.shiftMs,-20);
 const fit=fitFullLengthRoleEntries({...input,coherentDonorBacking:["bass","other"]});assert.deepEqual(Object.values(fit).map(x=>x.shiftMs),[0,0]);
});
