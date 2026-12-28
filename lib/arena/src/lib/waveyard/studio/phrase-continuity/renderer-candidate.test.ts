import test from "node:test";
import assert from "node:assert/strict";
import {fitPhraseClockMap,type VerifiedClock,type SourceSpan} from "./phrase-clock-fit";
import {compilePhraseRenderMap} from "./phrase-render-map";
import {timeStretch} from "../../elastic";
import {timeStretchProtectedPhrases,timeStretch as candidateDefault} from "../../elastic";
import {renderProtectedPhrasePlan} from "./render-protected-phrase-plan";
function clock(sha:string,id:string,interval:(i:number)=>number,n=80):VerifiedClock{let t=0;const beats=[];for(let i=0;i<n;i++){beats.push({ordinal:i,timeMs:t,observed:true});t+=interval(i);}return {sourceSha256:sha.repeat(64),evidenceId:id,meterId:"verified test pulse",ordinalAuthority:"observed-continuity",beats};}
const sr=Number(process.env.WY_TEST_SR??16000); // acoustic test tones, not music. Actual algorithm runs unchanged.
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
 const protectedResult=renderProtectedPhrasePlan(pcm,sr,result);assert(protectedResult);assert.deepEqual(protectedResult.map,map);const protectedPcm=protectedResult.pcm;
 const a=measure(uniform,expected),b=measure(mapped,expected),c=measure(segmented,expected),d=measure(protectedPcm,expected);
 console.log(JSON.stringify({expectedPackets:attacks.length,uniform:{...a,hits:undefined},mapped:{...b,hits:undefined},segmented:{...c,hits:undefined},protected:{...d,hits:undefined},targetFrames:mapped.length/2}));
 // A renderer isn't accepted merely because it used the planned map.
 assert.equal(b.count,attacks.length);
 assert(b.maxErrorMs<45&&b.p90ErrorMs<25);
 assert(Math.abs(b.pitchMedianHz!-431)<12);
 assert(b.maxErrorMs<a.maxErrorMs*.2);
 assert.equal(d.count,attacks.length);
 assert(d.p90ErrorMs<=b.p90ErrorMs+4);
 assert(d.rawFragments<=attacks.length+1,"no more than one brief sub-threshold split");
 assert(d.rawFragments<b.rawFragments,"quiet-correspondence improvement must reduce fragmentation");
 assert(d.maxErrorMs<12);
 assert(Math.abs(d.pitchMedianHz!-431)<12);
 assert.deepEqual(candidateDefault(pcm,map.ratio,sr,map.points,"quality"),mapped,"default mapped output is untouched");
 assert.deepEqual(candidateDefault(pcm,map.ratio,sr,undefined,"quality"),uniform,"default uniform output is untouched");
});

test("fully sustained or anti-phase test tone does not trigger the stereo quiet gate",()=>{
 const frames=sr*2,ratio=1.04,out=Math.round(frames*ratio),points=[{inputFrame:0,outputFrame:0},{inputFrame:frames,outputFrame:out}];
 for(const side of [1,-1]){
   const x=new Float32Array(frames*2);for(let i=0;i<frames;i++){const v=.25*Math.sin(i*2*Math.PI*431/sr);x[2*i]=v;x[2*i+1]=side*v;}
   const prev=timeStretch(x,ratio,sr,points,"quality"),next=timeStretchProtectedPhrases(x,ratio,sr,points);
   // Entire active interior is unchanged. Edge windows can extend beyond
   // the source; guard is only permitted where there is no true continuation.
   assert.deepEqual(next.subarray(0,Math.floor((out-sr*.06)*2)),prev.subarray(0,Math.floor((out-sr*.06)*2)));
 }
});
test("malformed or extreme maps fail explicitly; silence remains silent",()=>{
 const x=new Float32Array(sr*2);
 assert.throws(()=>timeStretchProtectedPhrases(x,1,sr,[{inputFrame:0,outputFrame:0},{inputFrame:sr-1,outputFrame:sr}]),/complete/);
 assert.throws(()=>timeStretchProtectedPhrases(x,1,sr,[{inputFrame:0,outputFrame:0},{inputFrame:sr/2,outputFrame:sr/4},{inputFrame:sr,outputFrame:sr}]),/guarded/);
 const y=timeStretchProtectedPhrases(x,1,sr,[{inputFrame:0,outputFrame:0},{inputFrame:sr,outputFrame:sr}]);assert(y.every(x=>x===0));
});

test("renderer binds exact selected source slice to target frame, preserves source, and refuses absent fit",()=>{
 const fit={status:"accepted" as const,reason:"test",maxAttackErrorMs:0,segments:[{kind:"phrase" as const,sourceStartMs:125,sourceEndMs:1125,targetStartMs:2500,targetEndMs:3500,sourceRate:1,maxInternalAttackErrorMs:0}]};
 const pcm=new Float32Array(Math.round(sr*1.5)*2);for(let i=0;i<pcm.length/2;i++){const x=.1*Math.sin(2*Math.PI*431*i/sr);pcm[2*i]=x;pcm[2*i+1]=x;}
 const before=pcm.slice();const result=renderProtectedPhrasePlan(pcm,sr,fit);assert(result);
 assert.equal(result.map.sourceStartFrame,Math.round(sr*.125));assert.equal(result.map.targetStartFrame,Math.round(sr*2.5));
 assert.equal(result.pcm.length/2,Math.round(sr*3.5)-Math.round(sr*2.5));assert.deepEqual(pcm,before);assert.deepEqual(result.pcm,pcm.slice(result.map.sourceStartFrame*2,result.map.sourceEndFrame*2),"identity map is bit-exact and bypasses stretch");
 assert.equal(renderProtectedPhrasePlan(pcm,sr,{status:"abstain",reason:"test",segments:[],maxAttackErrorMs:null}),null);
});
