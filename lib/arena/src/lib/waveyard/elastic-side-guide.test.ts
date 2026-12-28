import test from 'node:test';
import assert from 'node:assert/strict';
import {timeStretch as old,timeStretchSideAware as candidate,timeStretchPlanar as oldPlanar} from './elastic';
const sr=48000,frames=sr*2;
function sig(right:number,f=440){const x=new Float32Array(frames*2);for(let i=0;i<frames;i++){const a=.3*Math.sin(2*Math.PI*f*i/sr);x[i*2]=a;x[i*2+1]=a*right;}return x}
function measure(x:Float32Array,ratio:number,expected:number){const lo=Math.floor(.15*sr),hi=Math.min(x.length/2-lo,Math.round(1.5*sr*ratio));let p=0,zm=0,prev=x[lo*2]!,max=0,cancel=0;for(let i=lo;i<hi;i++){const l=x[i*2]!,r=x[i*2+1]!;p+=l*l;if(prev<0&&l>=0)zm++;prev=l;max=Math.max(max,Math.abs(l));cancel=Math.max(cancel,Math.abs(l+r));}return {rms:Math.sqrt(p/(hi-lo)),hz:zm/(hi-lo)*sr,peak:max,cancel};}
test('exact current anti-phase failure; opt-in guide recovers frequency and level without remixing',()=>{
 const rows=[];for(const r of [.8,.93,1.07,1.2]){const x=sig(-1),a=old(x,r,sr),b=candidate(x,r,sr);const ma=measure(a,r,440),mb=measure(b,r,440);
 assert.equal(b.length,Math.round(frames*r)*2);assert(Math.abs(ma.hz-440)>8);assert(Math.abs(mb.hz-440)<2);assert(Math.abs(mb.rms-.3/Math.sqrt(2))<.001);assert.equal(mb.cancel,0);assert(mb.peak<=.301);
 rows.push({r,old:ma,candidate:mb});}console.log(JSON.stringify(rows));});
test('normal in-phase/unbalanced and non-cancelled side dominant remain sample-identical',()=>{
 for(const mix of [1,.65,-.92])for(const r of [.8,1.07,1.2]){const x=sig(mix);assert.deepEqual(candidate(x,r,sr),old(x,r,sr));}
});
test('near cancellation with tiny residual does not change channel ratio; exact duration and no clipping',()=>{
 const x=sig(-.999),r=1.07,a=candidate(x,r,sr),m=measure(a,r,440);let e=0;for(let i=0;i<a.length;i+=2)e=Math.max(e,Math.abs(a[i+1]+.999*a[i]));assert.equal(a.length,Math.round(frames*r)*2);assert(Math.abs(m.hz-440)<2);assert(e<2e-7);assert(m.peak<=.301);
});
test('unity ratio, silence, planar legacy unchanged by default',()=>{
 for(const mix of [0,-1,1]){let x=sig(mix);assert.deepEqual(candidate(x,1,sr),x);}
 const x=new Float32Array(48000*2);assert.deepEqual(candidate(x,1.07,sr),old(x,1.07,sr));
 const opposite=sig(-1),l=Float32Array.from({length:frames},(_,i)=>opposite[2*i]),r=l.map(x=>-x);assert.equal(oldPlanar(l,r,1.07,sr)[0].length,Math.round(frames*1.07));
});

function powerAt440(x:Float32Array){let c=0,s=0,p=0;const start=9600;for(let i=0;i<sr;i++){const v=x[(start+i)*2];const a=2*Math.PI*440*i/sr;c+=v*Math.cos(a);s+=v*Math.sin(a);p+=v*v;}return 2*(c*c+s*s)/(sr*p)}
test("independent one-second 440 Hz projection reports exact-frequency concentration",()=>{const results=[];for(const ratio of [.8,.93,1.07,1.2]){const x=sig(-1),a=old(x,ratio,sr),b=candidate(x,ratio,sr);const pa=powerAt440(a),pb=powerAt440(b);const ref=powerAt440(old(sig(1),ratio,sr));assert.equal(pb,ref);assert(pa < 0.0001);assert(pb > .95);results.push({ratio,old:pa,candidate:pb,normalReference:ref});}console.log(JSON.stringify(results))});
