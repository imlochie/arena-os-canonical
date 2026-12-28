import test from "node:test";
import assert from "node:assert/strict";
import {measureDeliveryPauseTone} from "./delivery-pause-tone";
const SR=44100,S=SR*48,ks=[{sourceFrame:0,outputFrame:0},{sourceFrame:S,outputFrame:S}];
function signal(){const p=new Float32Array(S*2);for(let i=0;i<S;i++){const t=i/SR;p[i*2]=.1*Math.sin(2*Math.PI*227*t);p[i*2+1]=.035*Math.sin(2*Math.PI*331*t);}return p;}
test("stereo tone check witnesses stable source peaks and dynamics in every quarter",()=>{
 const p=signal(),q=measureDeliveryPauseTone(p,p,p,ks,ks);assert.ok(q);
 for(const channel of q.flat()){assert.ok(channel.stable>20);assert.ok(channel.candidateCosineP10!>.9999);assert.ok(channel.candidatePeakShareP10!>.9999);}
});
test("changed or missing quieter channel in only the last quarter cannot hide under a loud channel",()=>{
 const p=signal(),out=p.slice();for(let i=SR*36;i<S;i++)out[i*2+1]=.035*Math.sin(2*Math.PI*372*i/SR);
 assert.equal(measureDeliveryPauseTone(p,p,out,ks,ks),null);
 for(let i=SR*36;i<S;i++)out[i*2+1]=0;
 assert.equal(measureDeliveryPauseTone(p,p,out,ks,ks),null);
});
