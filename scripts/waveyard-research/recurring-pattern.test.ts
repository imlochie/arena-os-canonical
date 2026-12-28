import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPatternTrack,inspectPatternWindow,type Attack,type Observation} from './recurring-pattern';
const bpm=120,beat=60000/bpm,dur=128000,sha='a'.repeat(64);
function obs(period:number,delay=0,quiet=false):Observation{
 const channels:Record<string,Attack[]>={low:[],mid:[],high:[]};
 for(let t=200;t<dur;t+=period*beat){
    if(quiet)continue;
    channels.low!.push({timeMs:t+delay,strength:1});
    channels.mid!.push({timeMs:t+.35*beat+delay,strength:.85});
    channels.high!.push({timeMs:t+.17*beat+delay,strength:.7});
 }
 return {durationMs:dur,sourceSha256:sha,channels};
}
test('recurring patterns at same tempo remain distinct without quantizing attack offset',()=>{
 for(const p of [1,2,4]){const r=inspectPatternTrack(obs(p),obs(p,8),beat,true);
 assert.deepEqual(r.stablePeriods,[p],JSON.stringify(r.training));}
});
test('no verified rhythm when source and separated band have different cycles',()=>{
 const r=inspectPatternWindow(obs(2),obs(3),beat,0,16000,true);
 assert.equal(r.periodBeats,null);assert.equal(r.reason,"no-common-pattern");
});
test('unknown clock, mismatching source, quiet bands and partial span abstain',()=>{
 const a=obs(1),b=obs(1);
 assert.equal(inspectPatternWindow(a,b,beat,0,16000,false).reason,'weak-clock');
 assert.equal(inspectPatternWindow(a,{...b,sourceSha256:'b'.repeat(64)},beat,0,16000,true).reason,'weak-clock');
 assert.equal(inspectPatternWindow(a,obs(1,0,true),beat,0,16000,true).reason,'insufficient-attacks');
 assert.equal(inspectPatternWindow(a,b,beat,0,500,true).reason,'insufficient-attacks');
});
test('a one-window repeat does not become full-song evidence',()=>{
 const s=obs(2),d=obs(2);
 for(const band of Object.keys(d.channels))d.channels[band]=d.channels[band]!.filter(e=>e.timeMs<16000);
 assert.deepEqual(inspectPatternTrack(s,d,beat,true).stablePeriods,[]);
});
test('drum-lane-only recurrence stays descriptive when full mix has another cycle',()=>{
 const r=inspectPatternTrack(obs(2),obs(3),beat,true);
 assert.deepEqual(r.stablePeriods,[]);
 assert.deepEqual(r.drumLaneStablePeriods,[3]);
 assert(r.windows.every(w=>w.periodBeats===null));
 const unknown=inspectPatternTrack(obs(2),obs(3),beat,false);
 assert.deepEqual(unknown.drumLaneStablePeriods,[]);
});
