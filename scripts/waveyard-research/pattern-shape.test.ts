import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPatternShape} from './pattern-shape';
import type {Observation,Attack} from './recurring-pattern';
const beat=500,duration=192000;
function obs(offset=0,switchAfter=false):Observation {
  const channels:Record<string,Attack[]>={low:[],mid:[],high:[]};
  for(let k=0;k<duration/1000;k++){
    const t=k*1000+100,delta=offset+(switchAfter&&Math.floor(t/16000)%2===1?180:0);
    for(const [b,x] of [['low',0],['mid',270],['high',125]] as const)
      channels[b]!.push({timeMs:t+x+delta,strength:1});
  }
  return {durationMs:duration,sourceSha256:'a'.repeat(64),channels};
}
test('common recurring shape corroborates across fixed phase and held-out sections',()=>{
 const out=auditPatternShape(obs(),obs(4),beat,true);
 assert(out.some(x=>x.commonShape),JSON.stringify(out));
});
test('same cycle length does not prove same pocket: shifted accents reject',()=>{
 const r=auditPatternShape(obs(),obs(180),beat,true);
 assert(r.length>0);assert(r.every(x=>!x.commonShape),JSON.stringify(r));
});
test('matching training windows cannot rescue shifted holdout accents',()=>{
 const r=auditPatternShape(obs(),obs(0,true),beat,true);
 assert(r.length>0);assert(r.every(x=>!x.commonShape),JSON.stringify(r));
});
test('unverified source origin or differing source identity abstain',()=>{
 assert.deepEqual(auditPatternShape(obs(),obs(),beat,false),[]);
 assert.deepEqual(auditPatternShape(obs(),{...obs(),sourceSha256:'b'.repeat(64)},beat,true),[]);
});
import {auditDrumLaneShape} from './pattern-shape';
test('same separated-lane shape is descriptive only, not automatic placement',()=>{
 assert(auditDrumLaneShape(obs(180),obs(),beat,true).some(x=>x.descriptiveStable));
 assert(auditPatternShape(obs(180),obs(),beat,true).every(x=>!x.commonShape));
 assert(auditDrumLaneShape(obs(),obs(0,true),beat,true).every(x=>!x.descriptiveStable));
});
