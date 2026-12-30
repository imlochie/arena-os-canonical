import test from "node:test";
import assert from "node:assert/strict";
import {measureCoherentPulseBatch} from "./native-coherent-pulse-batch";
import {measureCoherentPulse,type PulseInput} from "./native-coherent-pulse";
test("four distinct diagnostic envelopes share only the basis; every result is exactly the independent algorithm",()=>{
 const inputs=Object.fromEntries(["all","low","middle","upper"].map((k,j)=>[k,{frameMs:10,coarseBpm:121.05,envelope:Float32Array.from({length:4800},(_,i)=>.5+(.15+.04*j)*Math.sin(i*.126+j*.7)+.07*Math.sin(i*.348+j*i*.0002))}]));
 const expected=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,measureCoherentPulse(v)]));
 assert.deepEqual(measureCoherentPulseBatch(inputs),expected);
});
test("incompatible or invalid input domains independently use the old algorithm",()=>{
 const a:PulseInput={frameMs:10,coarseBpm:100,envelope:new Float32Array(4500)},b={...a,coarseBpm:110},c={...a,envelope:new Float32Array(40)};
 assert.deepEqual(measureCoherentPulseBatch({a,b,c}),{a:measureCoherentPulse(a),b:measureCoherentPulse(b),c:measureCoherentPulse(c)});
});
