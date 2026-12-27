import test from "node:test";
import assert from "node:assert/strict";
import {bassSourceEnvelopeGainDb,restoreBassSourceEnvelope} from "./native-bass-source-envelope";
import {bassSourceEnvelopeEligible} from "./local-tempo-map";
test("source level correction is bounded, respects quiet and abstains on large discrepancies",()=>{
 assert.equal(bassSourceEnvelopeGainDb(-20,-21),.8);
 assert.equal(bassSourceEnvelopeGainDb(-21,-20),-.8);
 assert.equal(bassSourceEnvelopeGainDb(-20,-20),0);
 assert.equal(bassSourceEnvelopeGainDb(-56,-57),0);
 assert.equal(bassSourceEnvelopeGainDb(-20,-40),0);
 assert.equal(bassSourceEnvelopeGainDb(-20,NaN),0);
});
test("only unchanged-pitch bounded non-unity transformation is eligible",()=>{
 assert.ok(bassSourceEnvelopeEligible(.81557,0));
 assert.ok(bassSourceEnvelopeEligible(1.18408,0));
 assert.equal(bassSourceEnvelopeEligible(1,0),false);
 assert.equal(bassSourceEnvelopeEligible(1.18408,1),false);
 assert.equal(bassSourceEnvelopeEligible(.5,0),false);
});

test("shorter V2 preserves V1 default bytes, bounded gain, source and quiet interior",()=>{
 const n=44100,source=new Float32Array(n*2),prepared=new Float32Array(n*2);
 for(let i=0;i<n;i++){const x=i>13000&&i<29000?0:Math.sin(2*Math.PI*80*i/44100)*.12;source[2*i]=source[2*i+1]=x;prepared[2*i]=prepared[2*i+1]=x*(i<6000?.92:1.07);}
 const before=source.slice(),a=restoreBassSourceEnvelope(source,prepared.slice(),1),v1=restoreBassSourceEnvelope(source,prepared.slice(),1,"v1"),v2=restoreBassSourceEnvelope(source,prepared.slice(),1,"v2");
 assert.deepEqual(a,v1);assert.notDeepEqual(v2,v1);assert.deepEqual(source,before);assert.equal(v2.length,prepared.length);
 for(let i=0;i<n*2;i++){if(prepared[i]===0){assert.equal(v2[i],0);continue;}const db=20*Math.log10(Math.abs(v2[i]!/prepared[i]!));assert.ok(Math.abs(db)<=.80001);}
 assert.ok(v2.subarray(18000*2,24000*2).every(v=>v===0));
});
