import assert from "node:assert/strict";
import test from "node:test";
import {transientBassLevelAccepted,type TransientBassLevelEvidence} from "./native-transient-bass-level";
const standard=Array.from({length:4},()=>({active:200,activeMedianDb:.1,activeP90AbsDb:2.2,quiet:12,quietSourceP90Db:-60,quietPreparedP90Db:-60}));
const proof:TransientBassLevelEvidence={version:"source-note-energy-v1",quarters:Array.from({length:4},()=>({energyWindows:100,localEnergyMedianDb:.12,localEnergyP90AbsDb:1.1,activeNotes:120,noteEnergyShare:.52,noteCoverage:.86,noteExact:.98,noteP90AbsDb:1.5,noteLosses:0,loudNoteGains:0,quietNoteGainEnergyShare:.001,farOutlierEnergyShare:.003,farLossEnergyShare:.001}))};
const bad=(x:Partial<TransientBassLevelEvidence["quarters"][number]>)=>({...proof,quarters:proof.quarters.map((q,i)=>i===3?{...q,...x}:q)});
test("a source-note and local energy proof can explain transient-only 100 ms errors",()=>{
 assert(transientBassLevelAccepted(standard,proof));
 assert.equal(transientBassLevelAccepted(standard.map(q=>({...q,activeP90AbsDb:1})),proof),false);
});
test("no bypass for missing sustained notes, louder response, ambiguous pitch, or rest leakage",()=>{
 for(const b of [bad({noteLosses:1}),bad({loudNoteGains:1}),bad({noteCoverage:.6}),bad({noteExact:.7}),bad({noteEnergyShare:.2}),bad({quietNoteGainEnergyShare:.03}),bad({farLossEnergyShare:.04}),bad({localEnergyP90AbsDb:2.5}),bad({noteP90AbsDb:3}),bad({activeNotes:12})])assert.equal(transientBassLevelAccepted(standard,b),false);
 assert.equal(transientBassLevelAccepted(standard.map(q=>({...q,quietPreparedP90Db:-44})),proof),false);
 assert.equal(transientBassLevelAccepted(standard.map(q=>({...q,activeMedianDb:2})),proof),false);
 assert.equal(transientBassLevelAccepted(standard.map(q=>({...q,activeP90AbsDb:4})),proof), false);
});
