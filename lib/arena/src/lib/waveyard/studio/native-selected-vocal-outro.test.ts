import test from "node:test";import assert from "node:assert/strict";
import {measureSelectedVocalOutro,appendSelectedVocalOutro} from "./native-selected-vocal-outro";
import type {QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
const q:QuietArrangementWitness={phase:"drum-anchor-hypothesis-not-musical-verification",trimFrames:10000,durationFrames:44100*120,cycleFrames:44100*100,compactSpans:[{from:44100*90,to:44100*101,outputFrames:44100*10}],drumTrainingMs:[1,2,3,4,5,6],heldout:[],quiet:{inputCapacityFrames:44100*11,ratio:10/11,leadingEnergyShare:0}};
test("explicit outro extends only the actual supplied vocal, keeps every earlier sample, finite bounded echo",()=>{
 const a=new Float32Array(44100*101*2);a.fill(.15);
 const input={source:a,prepared:a,quiet:q,ratio:1,leadBpm:120,manualExtensionMs:1400};
 const w=measureSelectedVocalOutro(input);assert(w);const existing=new Float32Array(q.durationFrames*2);existing.fill(.05);
 const out=appendSelectedVocalOutro(existing,a,w);assert(out);assert.equal(out.length,w.previewFrames*2);
 assert.deepEqual(out.subarray(0,existing.length),existing);assert.equal(out[existing.length],a[w.cutFrame*2]);assert.notEqual(out.at(-44100),0);
 assert.equal(appendSelectedVocalOutro(existing,a,{...w,extensionFrames:44100*10}),null);
});
test("no active cut means no inferred ending problem",()=>{
 const a=new Float32Array(44100*101*2);assert.equal(measureSelectedVocalOutro({source:a,prepared:a,quiet:q,ratio:1,leadBpm:120}),null);
});
