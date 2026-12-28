import assert from "node:assert/strict";
import test from "node:test";
import { ANALYSIS_PCM_RATE, detectBassAttacks, detectBassPitchSegments, detectDrumTransients } from "./analysis-engine";
import { normaliseBassEvents, normaliseBassPitchSegments } from "../types/bass-analysis";
import { normaliseDrumEvents } from "../types/drum-analysis";
import { decodedStemEventDurationMs, persistedStemEventDurationMs } from "../types/musical-events";
const rate=ANALYSIS_PCM_RATE;
function tailSignal(){
 const pcm=new Float32Array(Math.round(rate*4.4));
 for(const start of [0.4,1.3,2.2,3.0,4.12]){
  const first=Math.round(start*rate),length=Math.round(.23*rate);
  for(let i=0;i<length;i++)pcm[first+i]=.6*Math.sin(2*Math.PI*82.4*i/rate)*Math.min(1,i/100)*Math.min(1,(length-i)/200);
 }
 return pcm;
}
test("a real decoded tail attack and held bass region beyond rounded catalog duration stay valid",()=>{
 const pcm=tailSignal(),duration=decodedStemEventDurationMs(pcm.length,rate,4);
 assert.equal(duration,4400);assert.equal(persistedStemEventDurationMs(duration,4,4),4400);
 const attacks=detectBassAttacks(pcm),pitches=detectBassPitchSegments(pcm);
 assert.ok(attacks.some(e=>e.timestampMs>4000&&e.timestampMs<=4400),JSON.stringify(attacks));
 assert.equal(normaliseBassEvents(attacks,4000),null,"the old catalog bound rejected the whole valid analysis");
 const accepted=normaliseBassEvents(attacks,duration!);assert.ok(accepted?.some(e=>e.timestampMs>4000));
 assert.ok(pitches.some(e=>e.startMs>4000&&e.endMs<=4400),JSON.stringify(pitches));
 assert.equal(normaliseBassPitchSegments(pitches,4000),null);
 assert.ok(normaliseBassPitchSegments(pitches,duration!)?.some(e=>e.endMs>4000));
 const drums=detectDrumTransients(pcm);
 assert.ok(drums.some(e=>e.timestampMs>4000));assert.equal(normaliseDrumEvents(drums,4000),null);
 assert.ok(normaliseDrumEvents(drums,duration!)?.some(e=>e.timestampMs>4000));
});
test("actual PCM still bounds all events and absent or malformed persisted geometry cannot extend legacy evidence",()=>{
 const limit=decodedStemEventDurationMs(Math.round(rate*4.4),rate,4)!;
 assert.equal(normaliseBassEvents([{timestampMs:limit+1,strength:.8,confidence:.8}],limit),null);
 assert.equal(normaliseBassPitchSegments([{startMs:4200,endMs:limit+10,midiNote:40,frequencyHz:82.4,confidence:.9}],limit),null);
 assert.equal(decodedStemEventDurationMs(rate*900,rate,900),null);
 assert.equal(decodedStemEventDurationMs(rate*4,rate,30),null);
 assert.equal(decodedStemEventDurationMs(NaN,rate,4),null);
 assert.equal(persistedStemEventDurationMs(null,4,4),4000);
 assert.equal(persistedStemEventDurationMs(9000,4,4),4000);
});
