import test from "node:test";
import assert from "node:assert/strict";
import {protectedSpectralClockStretch,spectralClockStretch} from "./elastic-spectral-clock";
import {makeSharedStretchSchedule,replaySharedStretch,timeStretch} from "./elastic";
const sr=44100,N=sr*8,at=[.4,.87,1.4,1.98,2.45,3.03,3.47,3.99,4.41,4.89,5.5,6.03,6.42,6.99,7.46].map(t=>Math.round(t*sr));
function control(hz:number){const a=new Float32Array(N*2);for(let i=0;i<N;i++){a[i*2+1]=.19*Math.sin(2*Math.PI*hz*i/sr);for(const j of at)if(i>=j&&i<j+441)a[i*2]=.04*Math.sin(Math.PI*(i-j)/441);}return a;}
function measure(p:Float32Array[],r:number){let missing=0,relative:number[]=[],absolute:number[]=[];for(const j of at){const target=Math.round((j+220)*r);const peaks=p.map(a=>{let k=-1,z=0;for(let i=Math.max(0,target-2500);i<Math.min(a.length/2,target+2500);i++)if(Math.abs(a[i*2]!)>z){z=Math.abs(a[i*2]!);k=i;}return {k,z};});if(peaks.some(a=>a.z<.02))missing++;else {relative.push(Math.abs(peaks[0]!.k-peaks[1]!.k)/44.1);absolute.push(...peaks.map(p=>Math.abs(p.k-target)/44.1));}}return {missing,maxRelativeMs:Math.max(...relative),maxAbsoluteMs:Math.max(...absolute)};}
function concentration(p:Float32Array,hz:number,ch=1){let ss=0,cc=0,e=0,n=0;for(let i=sr/4;i<p.length/2-sr/4;i++){const t=2*Math.PI*hz*i/sr,z=p[i*2+ch]!;ss+=z*Math.sin(t);cc+=z*Math.cos(t);e+=z*z;n++;}return Math.min(1,(ss*ss+cc*cc)*2/(n*e));}
test("protected spectral clock keeps all source attacks and sustained pitches on held-out carriers and tempo ratios",()=>{
 let lostBefore=0,worstBefore=0,worstAfter=0,checked=0;const results=[];
 for(const pair of [[97,327],[39,128],[70,233]])for(const ratio of [.85,1.13,1.2]){
  const source=pair.map(control),old=source.map(p=>timeStretch(p,ratio,sr)),candidate=source.map(p=>protectedSpectralClockStretch(p,ratio,sr));
  const a=measure(old,ratio),b=measure(candidate.map(x=>x.pcm),ratio);lostBefore+=a.missing;worstBefore=Math.max(worstBefore,a.maxRelativeMs);worstAfter=Math.max(worstAfter,b.maxRelativeMs);checked+=at.length;
  for(const [i,x] of candidate.entries()){
   assert.equal(x.transferred.length,15);assert(x.transferred.every(t=>t.channels.length===1&&t.channels[0]===0));
   assert.equal(x.pcm.length,Math.round(N*ratio)*2);assert(concentration(x.pcm,pair[i]!)>.995);
   assert(x.pcm.every(Number.isFinite));
  }
  assert.equal(b.missing,0);assert.equal(b.maxRelativeMs,0);assert(b.maxAbsoluteMs<1.5);
  results.push({pair,ratio,before:a,after:b,carrier:candidate.map((c,i)=>concentration(c.pcm,pair[i]!))});
 }
 assert.equal(checked,135);assert.equal(lostBefore,19);assert(worstBefore>38);assert.equal(worstAfter,0);
 console.log(JSON.stringify({checked,lostBefore,worstBefore,worstAfter,results}));
});
test("a common overlap schedule can retain attacks but corrupt independent sustained pitches; never infer pitch from the shared clock",()=>{
 const pair=[39,128],ratio=.85,n=sr*3,source=pair.map(hz=>Float32Array.from({length:n*2},(_,i)=>.15*Math.sin(2*Math.PI*hz*Math.floor(i/2)/sr)));
 const shared=makeSharedStretchSchedule(source,ratio,sr);assert(shared);
 const plain=replaySharedStretch(source[0]!,shared),candidate=protectedSpectralClockStretch(source[0]!,ratio,sr);
 const middle=(p:Float32Array)=>p.slice(Math.round(sr*.6)*2,Math.round(sr*1.8)*2);
 const power=(p:Float32Array)=>{let a=0,b=0,e=0;for(let i=0;i<p.length/2;i++){const v=p[i*2]!,t=2*Math.PI*pair[0]!*i/sr;a+=v*Math.sin(t);b+=v*Math.cos(t);e+=v*v;}return (a*a+b*b)*2/(e*p.length/2);};
 assert(power(middle(plain))<.75);assert(power(middle(candidate.pcm))>.98);assert.equal(candidate.transferred.length,0);
});
test("source guards preserve stereo-linked attacks, anti-phase sustained signals and reject dense/long material",()=>{
 const n=sr*2,stereo=new Float32Array(n*2);for(const t of [.4,.9,1.4])for(let i=0;i<441;i++){const j=Math.round(t*sr)+i,amp=.12*Math.sin(Math.PI*i/441);stereo[j*2]=amp;stereo[j*2+1]=-amp;}
 const out=protectedSpectralClockStretch(stereo,1.13,sr);assert.equal(out.transferred.length,3);assert(out.transferred.every(x=>x.channels.length===2));
 for(let i=0;i<out.pcm.length;i+=2)assert(Math.abs(out.pcm[i]!+out.pcm[i+1]!)<1e-6);
 const continuous=Float32Array.from({length:n*2},(_,i)=>(i%2?-1:1)*.12*Math.sin(2*Math.PI*55*Math.floor(i/2)/sr));
 const c=protectedSpectralClockStretch(continuous,1.13,sr);assert.equal(c.transferred.length,0);assert.deepEqual(c.pcm,spectralClockStretch(continuous,1.13,sr));
 assert.deepEqual(protectedSpectralClockStretch(continuous,1,sr).pcm,continuous);
 const dense=new Float32Array(n*2);for(let i=0;i<n;i++)if(i%Math.round(sr*.035)<441)dense[2*i]=dense[2*i+1]=.12*Math.sin(Math.PI*(i%Math.round(sr*.035))/441);
 assert.equal(protectedSpectralClockStretch(dense,1.13,sr).transferred.length,0);
 assert.throws(()=>protectedSpectralClockStretch(new Float32Array(3),1.13,sr));
});
