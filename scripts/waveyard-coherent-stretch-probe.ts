/** Diagnostic only: nonmusical two-channel carrier/marker controls.
 * Replay one shared overlap schedule to test relative attack preservation.
 * Not a production renderer, real-song benchmark, or listening verdict. */
import {inspectTimeStretchChoices,type TimeStretchChoice} from '../lib/arena/src/lib/waveyard/elastic.ts';
const sr=44100,seconds=8,r=1.13,N=sr*seconds;
const at=[.4,.87,1.4,1.98,2.45,3.03,3.47,3.99,4.41,4.89,5.5,6.03,6.42,6.99,7.46].map(t=>Math.round(t*sr));
function control(hz:number){const a=new Float32Array(N*2);for(let i=0;i<N;i++){a[i*2+1]=.19*Math.sin(2*Math.PI*hz*i/sr);for(const j of at){if(i>=j&&i<j+441)a[i*2]=.04*Math.sin(Math.PI*(i-j)/441);}}return a;}
const src=[control(97),control(327)],old=src.map(p=>inspectTimeStretchChoices(p,r,sr));
const guide=Float32Array.from(src[0]!, (v,i)=>v+src[1]![i]!);
const choice=inspectTimeStretchChoices(guide,r,sr);
function replay(p:Float32Array,c:TimeStretchChoice[]){const n=Math.round(N*r),frame=Math.min(8192,Math.max(64,Math.floor(sr*.04)&~1)),o=new Float32Array(n*2),w=new Float32Array(n);for(const x of c){for(let i=0;i<Math.min(frame,n-x.outputFrame);i++){const taper=.5-.5*Math.cos(2*Math.PI*i/frame),s=x.inputFrame+i,d=x.outputFrame+i;if(s<N){o[2*d]!+=p[2*s]!*taper;o[2*d+1]!+=p[2*s+1]!*taper;}w[d]!+=taper;}}for(let i=0;i<n;i++)for(let ch=0;ch<2;ch++)o[2*i+ch]!*=w[i]!>1e-3?1/w[i]!:0;return o;}
const shared=src.map(p=>replay(p,choice.choices));
function peak(p:Float32Array,j:number){const nominal=Math.round((j+220)*r);let best=-1,m=0;for(let f=Math.max(0,nominal-2500);f<Math.min(p.length/2,nominal+2500);f++){const v=Math.abs(p[f*2]!);if(v>m){m=v;best=f;}}return {frame:best,level:m};}
function measure(p:Float32Array[]){let missing=0,errors:number[]=[];for(const j of at){const a=peak(p[0]!,j),b=peak(p[1]!,j);if(a.level<.02||b.level<.02)missing++;else errors.push(Math.abs(a.frame-b.frame)/44.1);}return {bothPresent:errors.length,missing,maxRelativeErrorMs:Math.max(...errors),meanRelativeErrorMs:errors.reduce((a,b)=>a+b,0)/errors.length};}
console.log(JSON.stringify({ratio:r,markers:at.length,old:measure(old.map(x=>x.pcm)),shared:measure(shared),sumGuide:measure([choice.pcm,choice.pcm])},null,2));
