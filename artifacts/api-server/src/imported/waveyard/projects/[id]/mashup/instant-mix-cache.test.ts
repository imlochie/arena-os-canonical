import test from "node:test";
import assert from "node:assert/strict";
import {instantMixRecipeKey,ordinaryPreviewFingerprint,InstantMixRecipeCache,type InstantMixRecipe} from "./instant-mix-cache";
import type {MashupPlan} from "@workspace/arena/lib/waveyard/studio/mashup";

const plan={alignmentStrategy:"full-length",durationMs:3000,vocalsPitchSemitones:0,segments:[],vocalsStretchRatio:1} as unknown as MashupPlan;
const pcm=()=>Float32Array.from([.1,.2,.3,.4]);
const args={ownerId:"one",projectId:"p",vocalsSourceId:"v",bedSourceId:"b",plan,sampleRate:44100,
  layeredRoles:["drums","bass"],vocals:pcm(),bed:pcm(),
  retainedParts:[{stemType:"other",stemAssetId:"retained",stemChecksumSha256:"checksum",pcm:pcm()}],
  donors:new Map([["donor_drums",pcm()],["donor_bass",pcm()]])};

test("exact plan, authorization scope, input sample and ordered role identity bind a reusable recipe",()=>{
 const key=instantMixRecipeKey(args);
 assert.equal(key,instantMixRecipeKey({...args,vocals:pcm(),bed:pcm()}));
 for(const change of [
   {ownerId:"two"}, {projectId:"different"}, {vocalsSourceId:"other"},
   {plan:{...plan,vocalsPitchSemitones:1}}, {plan:{...plan,vocalsStretchRatio:1.001}},
   {vocals:Float32Array.from([.1,.2,.3,.5])}, {bed:Float32Array.from([.1,.2,.3,.5])},
   {retainedParts:[{...args.retainedParts[0]!,stemChecksumSha256:"different"}]},
   {retainedParts:[{...args.retainedParts[0]!,pcm:Float32Array.from([.1,.2,.3,.5])}]},
   {donors:new Map([...args.donors].reverse())},
   {donors:new Map([["donor_drums",pcm()],["donor_bass",Float32Array.from([.1,.2,.3,.5])]])},
   {layeredRoles:["bass","drums"]},
   {sampleRate:48000},
 ]) assert.notEqual(key,instantMixRecipeKey({...args,...change}));
});

test("recipe cache is bounded, time-limited and copies the depth without retaining audio",()=>{
 let now=10;
 const cache=new InstantMixRecipeCache(2,100,()=>now);
 const value:InstantMixRecipe={bedGain:.5,masterGain:1,limiterApplied:false,recipe:{
   vocalGain:.8,donorLayerGain:.6,duckDepth:.28,duckCurve:{hop:44,depth:Float32Array.from([.25,.5])},
 }};
 cache.set("a",value);
 value.recipe.duckCurve!.depth[0]=1;
 assert.equal(cache.get("a")!.recipe.duckCurve!.depth[0],.25);
 cache.set("b",value);cache.get("a");cache.set("c",value);
 assert.equal(cache.get("b"),undefined);assert.ok(cache.get("a"));assert.ok(cache.get("c"));
 now=110;assert.equal(cache.get("a"),undefined);assert.equal(cache.get("c"),undefined);
});

test("ordinary audition receipt binds exact editable assets independently of identical PCM",()=>{
 const key=instantMixRecipeKey(args);
 const assets=[{id:"vocal",stemType:"vocals",checksumSha256:"v"},{id:"bass",stemType:"bass",checksumSha256:"b"}];
 const receipt=ordinaryPreviewFingerprint(key,assets);
 assert.match(receipt!,/^[a-f0-9]{64}$/);
 assert.equal(receipt,ordinaryPreviewFingerprint(key,[...assets].reverse()));
 assert.notEqual(receipt,ordinaryPreviewFingerprint(key,[{...assets[0]!,id:"new-bank"},assets[1]!]));
 assert.notEqual(receipt,ordinaryPreviewFingerprint(key,[{...assets[0]!,checksumSha256:"new"},assets[1]!]));
 assert.notEqual(receipt,ordinaryPreviewFingerprint(instantMixRecipeKey({...args,ownerId:"other"}),assets));
 assert.equal(ordinaryPreviewFingerprint(null,assets),null);
 assert.equal(ordinaryPreviewFingerprint(key,[{...assets[0]!,checksumSha256:null}]),null);
});
