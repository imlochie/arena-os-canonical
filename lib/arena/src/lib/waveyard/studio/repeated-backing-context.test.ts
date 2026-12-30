import assert from 'node:assert/strict';
import test from 'node:test';
import {measureRepeatedBackingContext,repeatedBackingContextWarning} from './repeated-backing-context';
const sr=44100,bed=40*sr,repeat=10*sr;
const lane=(frames:number)=>new Float32Array(frames*2);
const fill=(p:Float32Array,from:number,to:number,v:number)=>{for(let i=from*2;i<to*2;i+=2){p[i]=v;p[i+1]=-v;}};
const fixture=()=>{const bass=lane(bed),drums=lane(bed),vocal=lane(bed+repeat);fill(bass,15*sr,bed,.1);fill(drums,0,bed,.1);fill(vocal,0,bed+repeat,.03);return {bass,drums,vocal,repeatStartFrame:bed,repeatFrames:repeat,vocalEntryFrame:0,vocalDurationRatio:1};};
test('reports real sparse prefix against active original bass and mapped late vocal, without changing any samples',()=>{
 const f=fixture(),r=measureRepeatedBackingContext(f);assert.deepEqual(r,{repeatAtSeconds:40,repeatSeconds:10,quietBassSeconds:10,quietBassWithVocalAndDrumsSeconds:10,originalBassActiveSeconds:25});assert.match(repeatedBackingContextWarning(r!),/complete source repeat is preserved/);assert.equal(f.bass[0],0);assert.equal(f.bass[40*sr-2],Math.fround(.1));
});
test('abstains on genuinely sparse original bass, singer rest, missing drums, or active intro',()=>{
 const a=fixture();a.bass.fill(0);assert.equal(measureRepeatedBackingContext(a),null);
 const b=fixture();b.vocal.fill(0);assert.equal(measureRepeatedBackingContext(b),null);
 const c=fixture();c.drums.fill(0);assert.equal(measureRepeatedBackingContext(c),null);
 const d=fixture();fill(d.bass,0,repeat,.1);assert.equal(measureRepeatedBackingContext(d),null);
});
test('uses actual affine source coordinate, not timeline seconds; rejects wrong geometry',()=>{
 const f=fixture();f.vocal.fill(0);fill(f.vocal,32*sr,40*sr,.1);
 assert.equal(measureRepeatedBackingContext(f),null);
 const r=measureRepeatedBackingContext({...f,vocalDurationRatio:1.25});assert.equal(r?.quietBassWithVocalAndDrumsSeconds,10);
 assert.equal(measureRepeatedBackingContext({...f,repeatStartFrame:bed+1}),null);
 assert.equal(measureRepeatedBackingContext({...f,drums:lane(bed-1)}),null);
});
test('recognizes simultaneous bass and drum silence under returning vocal, without treating an entirely absent drum bank as a rhythm entrance',()=>{
 const f=fixture();f.drums.fill(0);fill(f.drums,15*sr,bed,.1);
 const r=measureRepeatedBackingContext(f);assert(r);assert.equal(r.quietRhythmWithVocalSeconds,10);assert.equal(r.originalDrumsActiveSeconds,25);assert.match(repeatedBackingContextWarning(r),/rhythm/i);
 f.drums.fill(0);assert.equal(measureRepeatedBackingContext(f),null);
});
