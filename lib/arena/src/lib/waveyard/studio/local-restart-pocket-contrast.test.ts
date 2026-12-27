import test from "node:test";import assert from "node:assert/strict";import {compareLocalRestartPocket} from "./local-restart-pocket-contrast";
const p=(phaseDegrees:number,strength=.3)=>({strength,phaseDegrees});
const win=(dr:number,b:number,o:number,orig=dr)=>({nativeOriginal:p(orig),nativeDrums:p(dr),projectedDonor:{bass:p(b),other:p(o)}});
test("unchanged native phase is not itself a donor contrast",()=>{
 const r=compareLocalRestartPocket({bpm:120,first:win(60,70,80,80),returned:win(60,70,80,80)});assert(r);assert.equal(r.nativeRepeat,"preserved");assert.equal(r.donorPocket,"similar");
});
test("two donor roles may change together while native clock stays preserved",()=>{
 const r=compareLocalRestartPocket({bpm:120,first:win(60,70,80),returned:win(60,110,125)});assert(r);assert.equal(r.nativeRepeat,"preserved");assert.equal(r.donorPocket,"coherent-change");
});
test("one changed role does not authorize moving the whole melodic group",()=>{
 const r=compareLocalRestartPocket({bpm:120,first:win(60,70,80),returned:win(60,110,80)});assert(r);assert.equal(r.donorPocket,"different-role-change");
});
test("insufficient independent native evidence and weak donor phase abstain",()=>{
 const first=win(60,70,80),returned=win(60,110,80);returned.nativeOriginal=p(60,.08);
 assert.equal(compareLocalRestartPocket({bpm:120,first,returned})?.donorPocket,"unverified");
 returned.nativeOriginal=p(60);returned.projectedDonor.bass=p(110,.08);
 assert.equal(compareLocalRestartPocket({bpm:120,first,returned})?.donorPocket,"unverified");
});
test("circular phase wrapping does not invent a beat-sized change",()=>{
 const r=compareLocalRestartPocket({bpm:120,first:win(0,179,-179),returned:win(0,-179,179)});assert(r);assert.equal(r.donorPocket,"similar");
});
