import test from "node:test";
import assert from "node:assert/strict";
import {corroborateSpectralDrumAttacks} from "./spectral-drum-pulse";
const durationMs=72000,bpm=90,period=60000/bpm,phase=120;
const attacks=(rival=false,drift=false)=>{
 const a:{timestampMs:number;strength:number;confidence:number}[]=[];
 for(let i=0;phase+i*period<durationMs-250;i++){
  const t=phase+i*period+(i%3)*3+(drift&&i*period>durationMs/2?100:0);
  if(i%5!==0)a.push({timestampMs:Math.round(t),strength:.92,confidence:.9});
  if(rival||i%4===0)a.push({timestampMs:Math.round(t+period/2),strength:rival?.92:.45,confidence:.9});
 }
 return a.sort((x,y)=>x.timestampMs-y.timestampMs);
};
test("independent spectral phase recovers actual repeated drum attacks despite sparse offbeats",()=>{
 const r=corroborateSpectralDrumAttacks({bpm,phaseMs:phase-14,durationMs,events:attacks()});
 assert.ok(r);assert.ok(Math.abs(r.phaseMs-phase)<10);assert.ok(r.bpmConfidence>=.6);assert.ok(r.beatConfidence>=.5);
 assert.ok(r.rows.every(q=>q.coverage>=.45));assert.ok(r.beatGridMs.at(-1)!<durationMs);
});
test("a competing half-beat grid or a late phase drift cannot be approved",()=>{
 for(const events of [attacks(true),attacks(false,true)])assert.equal(corroborateSpectralDrumAttacks({bpm,phaseMs:phase,durationMs,events}),null);
});
