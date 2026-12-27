import test from "node:test";import assert from "node:assert/strict";
import {matchHarmonyCoreChroma} from "./native-harmony-core";
import {corroborateRecurringHarmony,type RecurringHarmonyBeat,type RecurringChordLabel} from "./native-recurring-harmony";
const vec=(notes:number[])=>Array.from({length:12},(_,i)=>notes.includes(i)?1:.01);
test("a stable core can be identified without choosing a seventh; no single-note chord",()=>{const c=vec([0,4,7]);c[11]=.45;const m=matchHarmonyCoreChroma(c);assert.equal(m.root,0);assert.equal(m.quality,"major");assert.equal(matchHarmonyCoreChroma(vec([0])).root,null);assert.equal(matchHarmonyCoreChroma(Array(12).fill(1)).root,null);});
function data():RecurringHarmonyBeat[]{const chords=[[0,4,7],[2,5,9],[5,9,0],[7,11,2]],roots=[0,2,5,7],qualities=["major","minor","major","major"] as const;
 return Array.from({length:320},(_,i)=>{const z=Math.floor(i%16/4),v=vec(chords[z]!),bass=vec([roots[z]!]),label:RecurringChordLabel={root:roots[z]!,quality:qualities[z]!,confidence:.1},direct=Math.floor(i/16)%2===0?label:null;return {ordinal:i,startMs:i*500,endMs:(i+1)*500,chroma:v,peak:v,bass,direct,chromaLabel:direct,peakLabel:direct};});}
test("repeated bass and two tonal observations corroborate held-out phase-specific cores",()=>{const r=corroborateRecurringHarmony(data(),160000);assert(r&&r.status==="measured");assert.equal(r.period,16);assert.equal(r.held,r.heldMatch);assert(r.predictions.length>40);assert(r.predictions.every(x=>x.supportingOrdinals.length>=2));});
test("never fills silence, contradictory current chord, or an unverified changed recurrence",()=>{
 const b=data();const q=b[17]!;q.chroma=q.peak=q.bass=Array(12).fill(0);b[18]!.peakLabel={root:6,quality:"minor",confidence:.15};const r=corroborateRecurringHarmony(b,160000);assert(r&&r.status==="measured");assert(!r.predictions.some(x=>x.ordinal===17||x.ordinal===18));
 const bad=data();bad[210]!.direct={root:6,quality:"major",confidence:.15};const rejected=corroborateRecurringHarmony(bad,160000);assert(rejected&&rejected.status==="unverified");});
