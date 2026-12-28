import test from "node:test";
import assert from "node:assert/strict";
import {fitPhraseClockMap,type VerifiedClock,type SourceSpan} from "./phrase-clock-fit";
import {compilePhraseRenderMap} from "./phrase-render-map";
import {timeStretch} from "../../elastic";
function clock(sha:string,id:string,interval:(i:number)=>number,n=80):VerifiedClock{let t=0;const beats=[];for(let i=0;i<n;i++){beats.push({ordinal:i,timeMs:t,observed:true});t+=interval(i);}return {sourceSha256:sha.repeat(64),evidenceId:id,meterId:"verified test pulse",ordinalAuthority:"observed-continuity",beats};}
const sr=16000; // acoustic test tones, not music. Actual algorithm runs unchanged.
function control(){
 const source=clock("a","source",()=>500),target=clock("b","target",i=>470+i*1.25);
 const spans:SourceSpan[]=[];for(let i=0;i<54;i+=6){const start=i*500;spans.push({kind:"phrase",startMs:start,endMs:start+2000,attacksMs:[start+125,start+600,start+1100,start+1800]},{kind:"rest",restEvidence:"verified-quiet",startMs:start+2000,endMs:start+3000,attacksMs:[]});}
 const result=fitPhraseClockMap({source,target,ordinalOffset:0,ordinalOffsetEvidence:"test anchor",spans,coverage:{startMs:0,endMs:27000}});
 assert.equal(result.status,"accepted");const map=compilePhraseRenderMap(result,sr,27*sr);assert(map);
 return {result,map,attacks:spans.flatMap(x=>x.attacksMs)};
}
test("absolute integer frame boundaries preserve exact geometry across 18 segments",()=>{
 const {result,map}=control();
 assert.equal(map.points.length,19);assert.equal(map.sourceEndFrame,27*sr);assert.equal(map.points.at(-1)!.inputFrame,27*sr);
 assert.equal(map.points.at(-1)!.outputFrame,map.targetEndFrame-map.targetStartFrame);
 assert(map.points.slice(1).every((x,i)=>x.inputFrame>map.points[i]!.inputFrame&&x.outputFrame>map.points[i]!.outputFrame));
 const broken={...result,segments:result.segments.map((x,i)=>i===2?{...x,sourceStartMs:x.sourceStartMs+1}:x)};
 assert.equal(compilePhraseRenderMap(broken,sr,27*sr),null);
});
function measure(pcm:Float32Array,expected:number[]){
 const frames=pcm.length/2;let rms=0,segment:number|null=null;const hits:{start:number;end:number}[]=[];
 // A 4ms envelope locates each separated narrow test packet's energy onset.
 const step=Math.round(sr*.004);
 for(let n=0;n+step<=frames;n+=step){let energy=0;for(let j=0;j<step;j++)energy+=pcm[(n+j)*2]!**2;const loud=Math.sqrt(energy/step)>.04;
   if(loud&&segment===null)segment=n;if(!loud&&segment!==null){if(n-segment>=step*3)hits.push({start:segment*1000/sr,end:n*1000/sr});segment=null;}}
 if(segment!==null)hits.push({start:segment*1000/sr,end:frames*1000/sr});
 const rawFragments=hits.length;const merged:{start:number;end:number}[]=[];const splitGaps:number[]=[];
 for(const h of hits){const last=merged.at(-1);if(last&&h.start-last.end<=40){splitGaps.push(h.start-last.end);last.end=h.end;}else merged.push({...h});}
 const errors=expected.map((t,i)=>Math.abs((merged[i]?.start??1e9)-t));
 const pitch:number[]=[];
 for(const hit of merged){const lo=Math.round((hit.start+25)*sr/1000),hi=Math.round((hit.end-20)*sr/1000);let n=0;for(let j=lo+1;j<hi;j++)if(pcm[(j-1)*2]!<0&&pcm[j*2]!>=0)n++;if(hi>lo)pitch.push(n*sr/(hi-lo));}
 for(const v of pcm)rms+=v*v;
 return {count:merged.length,rawFragments,splitGaps,maxErrorMs:Math.max(...errors),p90ErrorMs:errors.sort((a,b)=>a-b)[Math.floor(.9*errors.length)]!,pitchMedianHz:pitch.sort((a,b)=>a-b)[Math.floor(pitch.length/2)],rms:Math.sqrt(rms/pcm.length),hits:merged};
}
test("actual retained WSOLA maps complete control performance, verify every packet and pitch",()=>{
 const {map,attacks,result}=control();const pcm=new Float32Array(27*sr*2);
 for(const t of attacks){const start=Math.round(t*sr/1000),n=Math.round(.16*sr);for(let i=0;i<n;i++){
  const envelope=Math.min(1,i/(sr*.004),(n-i)/(sr*.004)),x=.3*envelope*Math.sin(2*Math.PI*431*i/sr);
  pcm[(start+i)*2]=x;pcm[(start+i)*2+1]=x*.8;
 }}
 const expected=attacks.map(t=>{const s=result.segments.find(x=>t>=x.sourceStartMs&&t<x.sourceEndMs)!;return s.targetStartMs+(t-s.sourceStartMs)/s.sourceRate;});
 const uniform=timeStretch(pcm,map.ratio,sr,undefined,"quality"),mapped=timeStretch(pcm,map.ratio,sr,map.points,"quality");
 assert.equal(mapped.length/2,map.targetEndFrame-map.targetStartFrame);assert.equal(uniform.length,mapped.length);
 const segmented=new Float32Array(mapped.length);
 for(let i=1;i<map.points.length;i++){const p=map.points[i-1]!,q=map.points[i]!,src=pcm.subarray(p.inputFrame*2,q.inputFrame*2),ratio=(q.outputFrame-p.outputFrame)/(q.inputFrame-p.inputFrame);
 const out=timeStretch(src,ratio,sr,undefined,"quality");assert.equal(out.length,(q.outputFrame-p.outputFrame)*2);segmented.set(out,p.outputFrame*2);}
 const a=measure(uniform,expected),b=measure(mapped,expected),c=measure(segmented,expected);
 console.log(JSON.stringify({expectedPackets:attacks.length,uniform:{...a,hits:undefined},mapped:{...b,hits:undefined},segmented:{...c,hits:undefined},targetFrames:mapped.length/2}));
 // A renderer isn't accepted merely because it used the planned map.
 assert.equal(b.count,attacks.length);
 assert(b.maxErrorMs<45&&b.p90ErrorMs<25);
 assert(Math.abs(b.pitchMedianHz!-431)<12);
 assert(b.maxErrorMs<a.maxErrorMs*.2);
});
