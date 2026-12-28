import test from "node:test";
import assert from "node:assert/strict";
import {fitPhraseClockMap,type VerifiedClock,type SourceSpan} from "./phrase-clock-fit";
function clock(sha:string,id:string,interval:(i:number)=>number,n=40):VerifiedClock{
 let t=0;const beats=[];for(let i=0;i<n;i++){beats.push({ordinal:i,timeMs:t,observed:true});t+=interval(i);}
 return {sourceSha256:sha.repeat(64),meterId:"same verified beat level",evidenceId:id,ordinalAuthority:"observed-continuity",beats};
}
const source=clock("a","source",()=>500);
const target=clock("b","target",i=>480+i*.7);
const spans:SourceSpan[]=[
 {kind:"phrase",startMs:125,endMs:1875,attacksMs:[125,390,800,1450,1760]},
 {kind:"rest",restEvidence:"verified-quiet",startMs:1875,endMs:2375,attacksMs:[]},
 {kind:"phrase",startMs:2375,endMs:3875,attacksMs:[2375,2700,3250,3750]},
 {kind:"rest",restEvidence:"verified-quiet",startMs:3875,endMs:4500,attacksMs:[]},
 {kind:"phrase",startMs:4500,endMs:6000,attacksMs:[4500,4800,5200,5900]},
];
const input={source,target,ordinalOffset:4,ordinalOffsetEvidence:"verified chosen cue",spans,coverage:{startMs:125,endMs:6000}};
test("phrase fit preserves pickup fraction, every source sample range and genuine pauses",()=>{
 const r=fitPhraseClockMap(input);assert.equal(r.status,"accepted",r.reason);
 assert.equal(r.segments.length,spans.length);assert.equal(r.segments[0]!.sourceStartMs,125);
 assert(Math.abs(r.segments[0]!.targetStartMs-(target.beats[4]!.timeMs+.25*(target.beats[5]!.timeMs-target.beats[4]!.timeMs)))<1e-8);
 assert.equal(r.segments.at(-1)!.sourceEndMs,6000);
 assert(r.segments.every((s,i)=>i===0||s.sourceStartMs===r.segments[i-1]!.sourceEndMs&&Math.abs(s.targetStartMs-r.segments[i-1]!.targetEndMs)<1e-8));
 assert(r.segments.filter(s=>s.kind==="rest").every(s=>s.targetEndMs-s.targetStartMs>450));
 assert(r.maxAttackErrorMs!<5);
});
test("long acceleration changes rate between phrases, not within words; affine global timing is worse late",()=>{
 const t=clock("b","vary",i=>470+i*1.25,80),s=clock("a","src",()=>500,80);
 const segments:SourceSpan[]=[];
 for(let i=0;i<54;i+=6){const start=i*500;segments.push({kind:"phrase",startMs:start,endMs:start+2000,attacksMs:[start+125,start+600,start+1100,start+1800]},{kind:"rest",restEvidence:"verified-quiet",startMs:start+2000,endMs:start+3000,attacksMs:[]});}
 const r=fitPhraseClockMap({source:s,target:t,ordinalOffset:0,ordinalOffsetEvidence:"verified chosen cue",spans:segments,coverage:{startMs:0,endMs:27000}});
 assert.equal(r.status,"accepted",r.reason);
 assert(r.maxAttackErrorMs!<10);
 const last=r.segments.at(-1)!;const globalPrediction=27000*(t.beats[1]!.timeMs-t.beats[0]!.timeMs)/500;
 assert(Math.abs(globalPrediction-last.targetEndMs)>1000);
 assert(r.segments[0]!.sourceRate!==r.segments.at(-1)!.sourceRate);
 const attacks=segments.flatMap(x=>x.attacksMs);
 const targetAt=(ms:number)=>{const beat=Math.floor(ms/500),f=ms/500-beat;return t.beats[beat]!.timeMs+f*(t.beats[beat+1]!.timeMs-t.beats[beat]!.timeMs);};
 const anchoredRate=last.targetEndMs/27000;
 const bestConstantSlope=attacks.reduce((sum,x)=>sum+x*targetAt(x),0)/attacks.reduce((sum,x)=>sum+x*x,0);
 const anchoredWorst=Math.max(...attacks.map(x=>Math.abs(x*anchoredRate-targetAt(x))));
 const leastSquaresWorst=Math.max(...attacks.map(x=>Math.abs(x*bestConstantSlope-targetAt(x))));
 assert(anchoredWorst>400&&leastSquaresWorst>300);
 console.log(JSON.stringify({startingRateEndErrorMs:Math.abs(globalPrediction-last.targetEndMs),endpointMatchedConstantRateMaxAttackErrorMs:anchoredWorst,leastSquaresConstantRateMaxAttackErrorMs:leastSquaresWorst,protectedPhraseMaxAttackErrorMs:r.maxAttackErrorMs,segments:r.segments.length}));
});
test("unverified source or lead boundary and metrical mismatch abstain",()=>{
 const unverified={...target,beats:target.beats.map(x=>x.ordinal===5?{...x,observed:false}:x)};
 assert.equal(fitPhraseClockMap({...input,target:unverified}).status,"abstain");
 assert.equal(fitPhraseClockMap({...input,target:{...target,meterId:"different"}}).status,"abstain");
});
test("large internal tempo step cannot be hidden by aligning phrase endpoints",()=>{
 const sharp=clock("b","sharp",i=>i<7?460:540);
 const r=fitPhraseClockMap({...input,target:sharp,spans:[{kind:"phrase",startMs:125,endMs:6000,attacksMs:[125,1000,2000,3000,4000,5000]}]});
 assert.equal(r.status,"abstain");
});
test("no source gaps, overlaps, invented rest or hidden trimming",()=>{
 assert.equal(fitPhraseClockMap({...input,spans:spans.filter((_,i)=>i!==1)}).status,"abstain");
 assert.equal(fitPhraseClockMap({...input,coverage:{startMs:0,endMs:6000}}).status,"abstain");
 const bad=spans.map((s,i)=>i===1?{...s,attacksMs:[2000]}:s);
 assert.equal(fitPhraseClockMap({...input,spans:bad}).status,"abstain");
});

test("unmarked rest cannot be edited; an inferred beat within a sustained phrase is not authority",()=>{
 const unsupported=spans.map((x,i)=>i===1?{...x,restEvidence:undefined}:x);
 assert.equal(fitPhraseClockMap({...input,spans:unsupported}).status,"abstain");
 const unobserved={...target,beats:target.beats.map(x=>x.ordinal===7?{...x,observed:false}:x)};
 assert.equal(fitPhraseClockMap({...input,target:unobserved}).status,"abstain");
});
