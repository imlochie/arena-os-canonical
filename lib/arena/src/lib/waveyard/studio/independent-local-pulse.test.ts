import assert from "node:assert/strict";
import test from "node:test";
import {inspectIndependentLocalPulse} from "./independent-local-pulse";
import type {SelectedAttack} from "./native-grid-phase";
const startMs=20000,endMs=44000,durationMs=96000;
const actual=Array.from({length:192},(_,i)=>i*498.25+45);
const grid=Array.from({length:192},(_,i)=>i*500+2);
const attacks=(shift=0):SelectedAttack[]=>actual.map((t,i)=>({timestampMs:t+shift+(i%3-1)*2,strength:.9,confidence:.95}));
const input={grid,rawAttacks:attacks(),drumAttacks:attacks(2),startMs,endMs,durationMs};
test("recovers the actual local period and phase despite an inaccurate source grid",()=>{
 const r=inspectIndependentLocalPulse(input);
 assert.equal(r.status,"verified",JSON.stringify(r));
 assert.ok(r.raw&&Math.abs(r.raw.periodMs-498.25)<.5);
 assert.ok(r.drums&&Math.abs(r.drums.periodMs-498.25)<.5);
 assert.ok(r.grid&&r.grid.every(t=>actual.some(v=>Math.abs(t-v)<8)));
});
test("held-out drift cannot be rescued by impressive training evidence",()=>{
 const modified=attacks(2).map(e=>e.timestampMs>=26000&&e.timestampMs<32000?{...e,timestampMs:e.timestampMs+100}:e);
 const r=inspectIndependentLocalPulse({...input,drumAttacks:modified});
 assert.equal(r.status,"unverified");assert.ok(r.drums);
 assert.ok(r.drumSupport&&!r.drumSupport.verified);
});
test("independent wrong phase or sparse evidence abstains",()=>{
 assert.equal(inspectIndependentLocalPulse({...input,drumAttacks:attacks(70)}).status,"unverified");
 assert.equal(inspectIndependentLocalPulse({...input,rawAttacks:[]}).status,"unverified");
});
