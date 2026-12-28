import test from "node:test";
import assert from "node:assert/strict";
import {chooseDeliveryPausePhase} from "./delivery-pause-phase";
import {measureDeliveryPauseRender} from "./delivery-pause-render";
import {extendMeasuredPhrasePause} from "./phrase-pause";
import type {MashupSegment} from "./mashup";
const SR=44100,sourceEndMs=96000,cutMs=48000;
const donorGrid=Array.from({length:162},(_,i)=>i*600),leadGrid=Array.from({length:176},(_,i)=>i*564+500);
const events=(g:number[])=>g.map(timestampMs=>({timestampMs,strength:.9,confidence:.9}));
const clocks={donorGrid,leadGrid,donorDrums:events(donorGrid),leadDrums:events(leadGrid)};
const points=[{sourceMs:0,outputMs:0},{sourceMs:46400,outputMs:46400*.94},{sourceMs:48000,outputMs:48000*.94-45},{sourceMs:96000,outputMs:96000*.94-45}];
const sourceTime=(t:number)=>500+t*.94-Math.max(0,Math.min(1,(t-46400)/1600))*45;
const baseline:MashupSegment={mashupStartMs:500,mashupEndMs:500+sourceEndMs*.94-45,
 vocalsFromMs:0,vocalsToMs:sourceEndMs,crossfadeMs:240,rationale:"generated probe",localTempoMap:{points,baselineFit:{matchedBeats:100,comparedBeats:160,meanErrorMs:45},correctedFit:{matchedBeats:148,comparedBeats:160,meanErrorMs:28},maximumRateDeviationPercent:4,rateMode:"measured-full-track",entryShiftMs:0}};
function fixture(){
 const pcm=new Float32Array(SR*sourceEndMs/1000*2),attacks:number[]=[];
 // Nonmusical changing amplitude and frequency measurement bursts. No
 // external audio or tune. Unique envelope lengths and asymmetric stereo.
 for(let i=0;i<160;i++){
  const start=600*i+150+(i%5)*7,len=280+(i%7)*5;
  if(start>=47700&&start<48150)continue;
  attacks.push(start);
  const a=Math.round(start*44.1),b=Math.round((start+len)*44.1);
  for(let f=a;f<b;f++){
   const x=(f-a)/SR,env=Math.min(1,x/.022,(b-f)/(SR*.027));
   const y=.15*env*(.75+.2*Math.sin(x*41+i*.3))*(Math.sin(2*Math.PI*(233+(i%9)*4)*x)+.24*Math.sin(2*Math.PI*687*x));
   pcm[2*f]=y;pcm[2*f+1]=.8*y;
  }
 }
 return {pcm,attacks};
}
test("full synthetic source actually preserves the held-out pickup and measured rest after production preparation",()=>{
 const {pcm,attacks}=fixture();
 const phaseProof=chooseDeliveryPausePhase({clocks,sourceEndMs,cutMs,mapSourceMs:sourceTime,voiceAttacksMs:attacks,maximumExtraMs:60});
 assert.ok(phaseProof);assert.equal(phaseProof.extraMs,45);
 const edit=extendMeasuredPhrasePause({segment:baseline,pause:{startMs:47700,endMs:48150,relativeLevelDb:-60},extraMs:phaseProof.extraMs,preferredSourceCutMs:cutMs,leadDurationMs:99000,independentVocal:true});
 assert.ok(edit);assert.equal(edit.segments[0].fadeInMs,240);assert.equal(edit.segments[1].fadeOutMs,240);
 const proof=measureDeliveryPauseRender({source:pcm,baseline,edit,ratio:.94,clocks,phaseProof});
 console.log("delivery render proof",JSON.stringify(proof));assert.ok(proof);
 assert.equal(proof.sourceFrames,SR*96);assert.equal(proof.afterPreservedGaps>=proof.beforePreservedGaps,true);
});

import {measureFullLengthDeliveryFit} from "./delivery-fit";
import {renderMashupWithBus,type MashupPlan} from "./mashup";
import {completeInstantVocalTempoMap,createPersistedClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange} from "./local-tempo-map";
import {encodeWav16,decodeWav16} from "../mixer/synth";
function pulseTrack(durationMs:number,period:number,phase=0){
 const pcm=new Float32Array(Math.round(durationMs*44.1)*2);
 for(let t=phase;t<durationMs;t+=period){
  const a=Math.round(t*44.1),b=Math.min(pcm.length/2,a+Math.round(.045*SR));
  for(let i=a;i<b;i++){const x=(i-a)/SR,y=.11*Math.sin(x*2*Math.PI*973)*Math.min(1,x/.004)*Math.max(0,1-x/.045);pcm[i*2]=pcm[i*2+1]=y;}
 }
 return pcm;
}
test("actual full-length automatic delivery planner checks the stereo pause and does not move a later song when the clock is missing",()=>{
 const {pcm}=fixture(),native=pulseTrack(sourceEndMs,600),lead=pulseTrack(99000,160,500);
 const plan={alignmentStrategy:"full-length",segments:[baseline],durationMs:99000,vocalsStretchRatio:.94,vocalsPitchSemitones:0,
 phrasePocket:{index:0}} as unknown as MashupPlan;
 const input={plan,vocalPcm:pcm,nativeOtherPcm:native,leadOtherPcm:lead,leadBeatGridMs:leadGrid};
 const missing=measureFullLengthDeliveryFit(input);assert.ok(missing);assert.equal(missing.pause,null);
 const fitted=measureFullLengthDeliveryFit({...input,pauseClocks:clocks});
 console.log("automation probe",JSON.stringify({candidateCount:fitted?.candidates.length,picked:fitted?.pause?.sourceCutMs,proof:fitted?.renderProof?.actualPhase}));
 assert.ok(fitted?.envelope);
 // The candidate must be chosen from original measured delivery, not an
 // inserted fixture timestamp. Any unverified correction must abstain.
 assert.ok(fitted?.pause);
 assert.ok(fitted.renderProof);
 assert.ok(fitted.pause.sourceCutMs>=46400&&fitted.pause.sourceCutMs<=48000);
 assert.equal(fitted.pause.addedPauseMs,45);
 assert.ok(fitted.renderProof.actualPhase.every(q=>q.beforeMeanMs-q.afterMeanMs>30&&q.afterP90Ms<6));
 assert.deepEqual(fitted.renderProof.savedClipRmsErrorSampleLevels,[0,0]);
 // Real production mixer compared to an independently reopened persisted
 // map render, with the outer fade and the added gap on the same clock.
 const durationFrames=Math.round(plan.durationMs*44.1),segments=fitted.pause.segments;
 const preview=renderMashupWithBus({...plan,segments},{vocals:pcm,bed:new Float32Array(durationFrames*2),sampleRate:SR,mix:{matchVocalLoudness:false,limit:false}}).pcm;
 const restored=new Float32Array(durationFrames*2);
 for(const [i,s] of segments.entries()){
  const durationMs=s.mashupEndMs-s.mashupStartMs;
  const map=completeInstantVocalTempoMap(sourceEndMs-s.vocalsFromMs,s.vocalsToMs-s.vocalsFromMs,durationMs,.94,s.localTempoMap);
  assert.ok(map);
  const persisted=createPersistedClipTempoMap({clipId:"clip-"+i,remixTrackId:"voice",stemAssetId:"source-vocal-stem",
   sourceAssetId:"source-track",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:s.vocalsFromMs,
   timelineStartMs:s.mashupStartMs,durationMs,sessionTempoBpm:60000/564,baseStretchRatio:.94,map});
  assert.ok(persisted);const reopened=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(persisted)));assert.deepEqual(reopened,persisted);
  const w=makeLocalTempoMapWindow(reopened!,SR,0,reopened!.points.at(-1)!.outputMs,0);assert.ok(w);
  const offset=Math.round(s.vocalsFromMs*44.1);
  const rendered=renderLocalTempoMapRange(pcm.subarray((offset+w.inputStartFrame)*2,(offset+w.inputEndFrame)*2),SR,w,0);assert.ok(rendered);
  const start=Math.round(s.mashupStartMs*44.1),end=Math.round(s.mashupEndMs*44.1);
  for(let f=start;f<end&&f-start<rendered.length/2;f++){
   const at=f/SR*1000,into=at-s.mashupStartMs,remaining=s.mashupEndMs-at;
   const gain=at<s.mashupStartMs||at>s.mashupEndMs?0:into<(s.fadeInMs??s.crossfadeMs)?into/(s.fadeInMs??s.crossfadeMs):remaining<(s.fadeOutMs??s.crossfadeMs)?remaining/(s.fadeOutMs??s.crossfadeMs):1;
   for(const ch of [0,1])restored[f*2+ch]=rendered[(f-start)*2+ch]!*gain;
  }
 }
 const wav=decodeWav16(encodeWav16(restored,SR));assert.ok(wav);assert.equal(wav.frames,durationFrames);
 const gapAt=segments[0].mashupEndMs;
 for(const [lo,hi] of [[gapAt-1000,gapAt+1000],[gapAt+30000,gapAt+32000]]){
  let error=0,n=0;for(let f=Math.round(lo!*44.1);f<Math.round(hi!*44.1);f++)for(const c of [0,1]){
   error+=(preview[f*2+c]!-wav.samples[f*2+c]!)**2;n++;
  }
  assert.ok(Math.sqrt(error/n)*32768<1);
 }
});
