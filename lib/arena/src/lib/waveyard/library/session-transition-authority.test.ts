import assert from 'node:assert/strict';
import test from 'node:test';
import {resolveSessionTransitionClock,authoritativeTransitionStart,authoritativeAutomaticTransitionCue,remainingTransitionWallSeconds,defaultTransitionConfig} from './session-logic';
const beats=Array.from({length:40},(_,i)=>120+i*500),incoming=Array.from({length:40},(_,i)=>80+i*500);
const out=resolveSessionTransitionClock({beatGridMs:beats,beatConfidence:.9,downbeatGridMs:beats.filter((_,i)=>i%4===2),downbeatConfidence:.9});
const ins=resolveSessionTransitionClock({beatGridMs:incoming,beatConfidence:.9,downbeatGridMs:incoming.filter((_,i)=>i%4===1),downbeatConfidence:.9});
test('measured first downbeat is not beat zero; no rewind after the last verified boundary',()=>{
 assert.equal(authoritativeTransitionStart(out,ins,1200,'bar').startInCurrentMs,3120);
 assert.equal(authoritativeTransitionStart(out,ins,1200,'bar').incomingOffsetMs,580);
 assert.equal(authoritativeTransitionStart(out,ins,99999,'bar').ok,false);
 assert.equal(authoritativeTransitionStart(out,ins,1200,'beat').startInCurrentMs,1620);
 assert.equal(authoritativeTransitionStart(out,ins,1200,'beat').incomingOffsetMs,80);
});
test('low-confidence or mismatched beat evidence and independently placed drums cannot invent phase',()=>{
 for(const bad of [
  resolveSessionTransitionClock({beatGridMs:beats,beatConfidence:.49,downbeatGridMs:[120,2120],downbeatConfidence:.9}),
  resolveSessionTransitionClock({beatGridMs:beats,beatConfidence:.9,downbeatGridMs:[120,2120],downbeatConfidence:.9,independentRhythm:true}),
  resolveSessionTransitionClock({beatGridMs:beats,beatConfidence:.9,downbeatGridMs:[120,2120],downbeatConfidence:.9,keptClock:true}),
 ])assert.equal(authoritativeTransitionStart(bad,ins,0,'beat').ok,false);
 for(const grid of [null,[200,2200],[120,2120,2120]]){
  const noBar=resolveSessionTransitionClock({beatGridMs:beats,beatConfidence:.95,downbeatGridMs:grid,downbeatConfidence:.8});
  assert.equal(authoritativeTransitionStart(noBar,ins,0,'bar').ok,false);
  assert.equal(authoritativeTransitionStart(noBar,ins,0,'beat').ok,true);
 }
});
test('wall-time fades reserve the full source span under a changed native playback rate',()=>{
 const base={...defaultTransitionConfig(),crossfadeSeconds:4};
 for(const rate of [.8,1,1.25]){
  const cue=authoritativeAutomaticTransitionCue({...base,mode:'manual'},20,rate,out,ins);assert.equal(cue.startInCurrentMs,20000-4000*rate);
  for(const mode of ['beat','bar'] as const){const c=authoritativeAutomaticTransitionCue({...base,mode},20,rate,out,ins);assert(c.ok&&c.startInCurrentMs!+4000*rate<=20000);}
 }
 assert.equal(remainingTransitionWallSeconds(20,15,1.25),4);
 assert.equal(remainingTransitionWallSeconds(20,15,.8),6.25);
 assert.equal(authoritativeAutomaticTransitionCue({...base,mode:'manual'},20,null,out,ins).ok,false);
 assert.equal(authoritativeAutomaticTransitionCue({...base,mode:'beat'},3,1.25,out,ins).ok,false);
});
