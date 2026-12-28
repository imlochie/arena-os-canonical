import assert from "node:assert/strict";
import test from "node:test";
import {prepareVocalFit,proposeMicroPlacement,acceptMicroPlacement,reopenPreparedVocal,cropPreparedVocal,pcmSha256} from "./protected-vocal-workflow";
import {screenQuietPockets} from "./quiet-pocket-refine";
import type {SourceSpan,VerifiedClock} from "./phrase-clock-fit";
const sha=(s:string)=>s.repeat(64),sr=44100;
function clock(s:string,id:string,start:number,interval:(i:number)=>number):VerifiedClock{
 let t=start;const beats=[];for(let i=0;i<12;i++){beats.push({ordinal:i,timeMs:t,observed:true});t+=interval(i);}
 return {sourceSha256:sha(s),evidenceId:id,meterId:"synthetic verified clock",ordinalAuthority:"observed-continuity",beats};
}
function control(){
 const pcm=new Float32Array(sr*4*2);
 const spans:SourceSpan[]=[
  {kind:"phrase",startMs:0,endMs:500,attacksMs:[40,200,400]},
  {kind:"rest",startMs:500,endMs:1000,attacksMs:[],restEvidence:"verified-quiet"},
  {kind:"phrase",startMs:1000,endMs:1800,attacksMs:[1040,1300,1700]},
  {kind:"rest",startMs:1800,endMs:2300,attacksMs:[],restEvidence:"verified-quiet"},
  {kind:"phrase",startMs:2300,endMs:3200,attacksMs:[2350,2600,3100]},
  {kind:"rest",startMs:3200,endMs:3500,attacksMs:[],restEvidence:"verified-quiet"},
  {kind:"phrase",startMs:3500,endMs:4000,attacksMs:[3550,3800,3950]},
 ];
 for(const s of spans){
  if(s.kind!=="phrase")continue;
  const lo=Math.round(s.startMs*sr/1000),hi=Math.round(s.endMs*sr/1000);
  for(let f=lo;f<hi;f++){const env=Math.min(1,(f-lo)/(.006*sr),(hi-f)/(.006*sr)),x=.3*env*Math.sin(2*Math.PI*431*(f-lo)/sr);pcm[2*f]=x;pcm[2*f+1]=x*.8;}
 }
 const live={sessionId:"test-session",sessionRevision:8,arrangementSha256:sha("c"),sourceAssetSha256:sha("d"),sourceTrackSha256:sha("a"),targetTrackSha256:sha("b"),sourcePcmSha256:pcmSha256(pcm),sourceFrames:pcm.length/2,sampleRate:sr};
 const e={...live,source:clock("a","donor proof",0,()=>500),target:clock("b","lead proof",250,i=>490+i*2.5),ordinalOffset:0,ordinalOffsetEvidence:"technical paired anchor",spans,coverage:{startMs:0,endMs:4000}};
 return {pcm,live,e};
}
const equal=(a:Float32Array,b:Float32Array)=>assert.deepEqual(Buffer.from(a.buffer,a.byteOffset,a.byteLength),Buffer.from(b.buffer,b.byteOffset,b.byteLength));
function prepared(){const {pcm,live,e}=control();const p=prepareVocalFit(pcm,e);assert(p);return {pcm,live,e,p};}
function proposalFixture(){const {pcm,live,e,p}=prepared(),gaps=screenQuietPockets(p.pcm,sr)!.gaps;assert(gaps.length>=2);const request={leftGapStartFrame:gaps[0].startFrame,rightGapStartFrame:gaps[1].startFrame,shiftFrames:Math.round(.048*sr),placementEvidence:"explicit technical test cue"};const proposal=proposeMicroPlacement(p,live,request);assert(proposal);const committed={...live,sessionRevision:live.sessionRevision+1,arrangementSha256:sha("9")};return {pcm,live,e,p,proposal,committed};}
test("real retained DSP, verified source, nonzero absolute start and immutable manifest round trip",()=>{
 const {p,pcm,e,live}=prepared();
 assert.equal(p.manifest.startFrame,11025);assert.equal(p.manifest.frameCount,Math.round((e.target.beats[8].timeMs-e.target.beats[0].timeMs)*sr/1000));assert.notEqual(p.manifest.frameCount,e.sourceFrames);
 assert.equal(p.manifest.basePcmSha256,pcmSha256(p.pcm));
 const reopened=reopenPreparedVocal(pcm,JSON.parse(JSON.stringify(p.manifest)),live);assert(reopened);equal(reopened.pcm,p.pcm);
});
test("a falsely labelled rest containing antiphase energy or a short peak is rejected",()=>{
 for(const type of ["antiphase","peak"]){
  const {pcm,e}=control();const start=sr*.7|0;
  for(let i=start;i<start+(type==="peak"?4:sr*.1);i++){pcm[i*2]=.35;pcm[i*2+1]=-.35;}
  assert.equal(prepareVocalFit(pcm,{...e,sourcePcmSha256:pcmSha256(pcm)}),null);
 }
});
test("proposal and approved micro-refinement, exact rendered phrase and outside samples",()=>{
 const {pcm,live,p,proposal,committed}=proposalFixture(),originalHash=pcmSha256(p.pcm);
 assert.equal(p.manifest.move,null);
 const accepted=acceptMicroPlacement(p,live,proposal,proposal.proposalSha256,committed);assert(accepted);
 const gaps=screenQuietPockets(p.pcm,sr)!.gaps,l=gaps[0],r=gaps[1],d=proposal.shiftFrames;
 equal(p.pcm.subarray(l.endFrame*2,r.startFrame*2),accepted.pcm.subarray((l.endFrame+d)*2,(r.startFrame+d)*2));
 equal(p.pcm.subarray(0,l.startFrame*2),accepted.pcm.subarray(0,l.startFrame*2));equal(p.pcm.subarray(r.endFrame*2),accepted.pcm.subarray(r.endFrame*2));
 assert.equal(pcmSha256(p.pcm),originalHash);assert.equal(accepted.pcm.length,p.pcm.length);
 const cold=reopenPreparedVocal(pcm,JSON.parse(JSON.stringify(accepted.manifest)),committed);assert(cold);equal(cold.pcm,accepted.pcm);
 // Correct crop after cold reopen matches the full prepared playback slice,
 // not a time-stretch of an isolated source subspan.
 assert.equal(reopenPreparedVocal(pcm,accepted.manifest,live),null);
 const full=cropPreparedVocal(cold,committed,0,cold.manifest.startFrame+cold.manifest.frameCount+1000);assert(full);
 for(const [a,b] of [[cold.manifest.startFrame-500,cold.manifest.startFrame+10000],[cold.manifest.startFrame+l.endFrame-200,cold.manifest.startFrame+r.startFrame+400],[cold.manifest.startFrame+cold.manifest.frameCount-500,cold.manifest.startFrame+cold.manifest.frameCount+500]]){
  const part=cropPreparedVocal(cold,committed,a,b);assert(part);equal(part,full.subarray(a*2,b*2));
 }
 assert(full.subarray(0,cold.manifest.startFrame*2).every(v=>v===0));
});
test("stale slide, fader, backing or source changes reject before applying",()=>{
 const {p,live,proposal,pcm,committed}=proposalFixture();
 for(const stale of [{...live,sessionRevision:9},{...live,arrangementSha256:sha("e")},{...live,targetTrackSha256:sha("f")},{...live,sourceAssetSha256:sha("1")}]){
  assert.equal(acceptMicroPlacement(p,stale,proposal,proposal.proposalSha256,committed),null);
  assert.equal(reopenPreparedVocal(pcm,p.manifest,stale),null);
 }
 assert.equal(acceptMicroPlacement(p,live,proposal,sha("0"),committed),null);
 assert.equal(acceptMicroPlacement(p,live,{...proposal,shiftFrames:proposal.shiftFrames+1},proposal.proposalSha256,committed),null);
 const accepted=acceptMicroPlacement(p,live,proposal,proposal.proposalSha256,committed);assert(accepted);
 assert.equal(acceptMicroPlacement(accepted,live,proposal,proposal.proposalSha256,committed),null);
});
test("changed source bytes, unverified phase and malformed persisted map fail explicitly",()=>{
 const {pcm,e,p,live}=prepared(),x=new Float32Array(pcm);x[19]+=.001;
 assert.equal(reopenPreparedVocal(x,p.manifest,live),null);
 const invalid=structuredClone(e);invalid.source.beats[3].observed=false;
 assert.equal(prepareVocalFit(pcm,invalid),null);
 const changed=structuredClone(p.manifest);changed.fit.segments[1].targetEndMs+=1;
 assert.equal(reopenPreparedVocal(pcm,changed,live),null);
 const wrong={...e,target:{...e.target,sourceSha256:sha("e")}};
 assert.equal(prepareVocalFit(pcm,wrong),null);
});
