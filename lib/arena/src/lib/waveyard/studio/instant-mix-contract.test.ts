import test from "node:test";
import assert from "node:assert/strict";
import {instantMixGainAt,makeInstantMixContract,parseInstantMixContract} from "./instant-mix-contract";
import {buildMashupDuckCurve,duckDepthAt} from "./mashup-duck";
import {renderMashupWithBus,planMashup} from "./mashup";

test("saved generated duck uses the preview hop clock and quantization has a bounded gain error",()=>{
 const rate=44100,frames=rate*3;
 const pcm=new Float32Array(frames*2);
 for(let n=rate;n<rate*2;n++) pcm[n*2]=pcm[n*2+1]=.2*Math.sin(n*.1);
 const curve=buildMashupDuckCurve([{startFrame:0,pcm,gainAt:()=>1}],frames,rate);
 const saved=makeInstantMixContract(curve,rate,frames,.28,["bass","other"]);
 const parsed=parseInstantMixContract(JSON.parse(JSON.stringify(saved)));
 assert.ok(parsed);
 assert.equal(instantMixGainAt(parsed,0,rate),1);
 assert.ok(instantMixGainAt(parsed,rate*1.5,rate)<.75);
 assert.equal(instantMixGainAt(parsed,rate*3,rate),1);
 let max=0;
 for(let n=0;n<frames;n+=7)max=Math.max(max,Math.abs(instantMixGainAt(parsed,n,rate)-(1-.28*duckDepthAt(curve,n))));
 assert.ok(max<=.28/510+1e-7,String(max));
 assert.equal(instantMixGainAt(parsed,72000,48000),instantMixGainAt(parsed,66150,44100));
 assert.deepEqual(parsed.contract.backingTrackIds,["bass","other"]);
 for(const invalid of [{...saved,depthBase64:"AAAA"},{...saved,hopFrames:1},{...saved,duckDepth:1},{...saved,backingTrackIds:["bass","bass"]}])
   assert.equal(parseInstantMixContract(invalid),null);
});

test("render exposes independent role gain and keeps the original vocal unducked",()=>{
 const rate=8000;
 const profile={bpm:120,bpmConfidence:1,musicalKey:"C major",keyConfidence:1,durationMs:4000,sections:[]};
 const planned=planMashup({...profile,role:"vocals"},{...profile,role:"instrumental"},{strategy:"full-length",jointTempo:false});
 assert.ok(planned.ok);
 const offset=(at:number)=>({timelineStartMs:at,shiftMs:at-500,comparedOnsets:16,beforeErrorMs:20,afterErrorMs:0,reason:"test"});
 const plan={...planned.plan,segments:[{...planned.plan.segments[0]!,mashupStartMs:500,mashupEndMs:3500,crossfadeMs:0}],durationMs:4000,
   donorRoleEntries:{drums:offset(480),other:offset(520)}};
 const make=(ch:number,amp:number)=>{const p=new Float32Array(rate*4*2);for(let n=0;n<rate*4;n++)p[n*2+ch]=amp;return p};
 const vocals=make(1,.1),bed=make(0,.12);
 const rendered=renderMashupWithBus(plan,{sampleRate:rate,vocals,bed,stems:new Map([["donor_drums",make(0,.15)],["donor_other",make(1,.08)]]),
   layerStemTypes:["drums","other"],mix:{limit:false,matchVocalLoudness:false}});
 const recipe=rendered.gainRecipe;assert.equal(recipe.vocalGain,1);assert.equal(recipe.donorLayerGain,.6);assert.ok(recipe.duckCurve);
 const parsed=parseInstantMixContract(makeInstantMixContract(recipe.duckCurve,rate,rate*4,recipe.duckDepth,["bed","drums","other"]));
 assert.ok(parsed);
 const f=Math.round(1.5*rate),gain=instantMixGainAt(parsed,f,rate);
 assert.ok(Math.abs(rendered.pcm[2*f]!-(.12+.15*.6)*gain)<.0003);
 assert.ok(Math.abs(rendered.pcm[2*f+1]!-(.1+.08*.6*gain))<.0003);
 assert.ok(rendered.pcm[Math.round(.49*rate)*2]>.2);
 assert.equal(rendered.pcm[Math.round(.49*rate)*2+1],0);
});
