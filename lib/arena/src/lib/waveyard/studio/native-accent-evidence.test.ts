import assert from "node:assert/strict";
import test from "node:test";
import type { DrumTextureBand } from "./drum-texture-context";
import { compareTwoBeatAccents, measureTwoBeatAccentProfile, compareMeasuredGridTwoBeatAccents } from "./native-accent-evidence";
const ranges={train:{startMs:0,endMs:20000},heldOut:[{startMs:20000,endMs:40000},{startMs:40000,endMs:60000}]};
const periodMs=500;
type Event={timestampMs:number;strength:number;bands:DrumTextureBand[]};
// Event metadata only, not generated sound or musical transcription.
const events=(flip:(i:number)=>boolean=()=>false,uniform=false):Event[]=>Array.from({length:60},(_,i)=>{
 const start=i*1000,a=flip(i)?500:0,b=500-a;
 return uniform?[{timestampMs:start,strength:.7,bands:["low","high"] as DrumTextureBand[]},{timestampMs:start+500,strength:.7,bands:["low","high"] as DrumTextureBand[]}]:
 [{timestampMs:start+a,strength:.8,bands:["low","low-mid"] as DrumTextureBand[]},{timestampMs:start+b,strength:.8,bands:["mid","high"] as DrumTextureBand[]}];
}).flat();
const measure=(donor:Event[])=>compareTwoBeatAccents({lead:events(),donor,periodMs,...ranges});
test("shared accent supported in each held-out range",()=>assert.equal(measure(events())?.status,"aligned"));
test("beat flip is detected even when broadband attacks are identical",()=>assert.equal(measure(events(()=>true))?.status,"one-beat-alternative"));
test("a restart that reverses accents cannot pass the complete span",()=>assert.equal(measure(events(i=>i>=40))?.status,"unverified"));
test("uniform subdivision has no alternating accent evidence",()=>assert.equal(measure(events(()=>false,true))?.status,"unverified"));
test("sparse and overlapping evidence abstain",()=>{
 assert.equal(measureTwoBeatAccentProfile(events(),periodMs,{startMs:0,endMs:1000}),null);
 assert.equal(compareTwoBeatAccents({lead:events(),donor:events(),periodMs,train:ranges.train,heldOut:[{startMs:19000,endMs:40000},{startMs:40000,endMs:60000}]}),null);
});
test("invalid input and single-band activity cannot determine meter",()=>{
 assert.equal(measureTwoBeatAccentProfile([{timestampMs:NaN,strength:1,bands:["low"]}],periodMs,ranges.train),null);
 const only=events().filter(e=>e.bands.includes("low")).map(e=>({...e,bands:["low"] as DrumTextureBand[]}));
 assert.equal(measure(only)?.status,"unverified");
});
test("two neighboring low bands do not establish independent upper accent",()=>{
 const only=events().filter(e=>e.bands.includes("low"));
 assert.equal(compareTwoBeatAccents({lead:only,donor:only,periodMs,...ranges})?.status,"unverified");
});


test("shared measured clock retains alternation on a gradually accelerating performance",()=>{
 const grid=[0];for(let i=0;i<126;i++)grid.push(grid.at(-1)!+550-i*1.2);
 const make=(flip:boolean,drift=false):Event[]=>Array.from({length:60},(_,i)=>[
  {timestampMs:grid[i*2+(flip?1:0)]!+(drift?i*8:0),strength:.8,bands:["low","low-mid"] as DrumTextureBand[]},
  {timestampMs:grid[i*2+(flip?0:1)]!+(drift?i*8:0),strength:.8,bands:["mid","high"] as DrumTextureBand[]}
 ]).flat();
 const r={leadGridMs:grid,train:{startMs:grid[0]!,endMs:grid[40]!},heldOut:[{startMs:grid[40]!,endMs:grid[80]!},{startMs:grid[80]!,endMs:grid[120]!}]};
 assert.equal(compareMeasuredGridTwoBeatAccents({lead:make(false),donor:make(false),...r})?.status,"aligned");
 assert.equal(compareMeasuredGridTwoBeatAccents({lead:make(false),donor:make(true),...r})?.status,"one-beat-alternative");
 assert.equal(compareMeasuredGridTwoBeatAccents({lead:make(false),donor:make(false,true),...r})?.status,"unverified");
 const outside=grid.filter((_,i)=>i!==124);
 assert.equal(compareMeasuredGridTwoBeatAccents({lead:make(false),donor:make(false),...r,leadGridMs:outside})?.status,"aligned");
 const missing=grid.filter((_,i)=>i!==60);
 assert.equal(compareMeasuredGridTwoBeatAccents({lead:make(false),donor:make(false),...r,leadGridMs:missing}),null);
 assert.equal(compareMeasuredGridTwoBeatAccents({lead:make(false),donor:make(false),...r,heldOut:[{startMs:grid[40]!,endMs:grid[80]!},{startMs:grid[80]!,endMs:grid.at(-1)!+1}]}),null);
});
