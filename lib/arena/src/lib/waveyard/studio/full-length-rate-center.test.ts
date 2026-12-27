import assert from "node:assert/strict";
import test from "node:test";
import { planMashup, type MashupSourceProfile } from "./mashup";
import { parseLocalTempoMap, FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT } from "./local-tempo-map";
import { measuredEvidence, unavailableEvidence } from "./musical-evidence";

function profile(role: "vocals" | "instrumental", grid: number[], durationMs: number): MashupSourceProfile {
  const sha=role==="vocals"?"a".repeat(64):"b".repeat(64), u=unavailableEvidence("fixture");
  const provenance={analysisEngine:"fixture",analysisEngineVersion:"1",sourceChecksumSha256:sha,
    subject:"separated-stem" as const,stemType:"drums",stemChecksumSha256:"c".repeat(64),persistence:"request" as const};
  return {role,durationMs,bpm:120,bpmConfidence:.99,bpmCandidates:[120],beatGridMs:grid,beatConfidence:.99,
    musicalKey:"C major",keyConfidence:.99,sections:[],sourceChecksumSha256:sha,sourceAssetId:role,
    vocalActivityIntervals:role==="vocals"?[{startMs:0,endMs:durationMs,confidence:.9}]:[],
    evidence:{format:"waveyard-musical-evidence-v1",source:{assetId:role,checksumSha256:sha,durationMs},
      features:{tempo:measuredEvidence({bpm:120,confidence:.99},provenance),
        beatGrid:measuredEvidence({beatsMs:grid,confidence:.99},provenance),
        key:u,sections:u,vocalPhrases:u,harmony:u,drumEvents:u,bassAttacks:u}}};
}

function fixture() {
  const donor=Array.from({length:241},(_,i)=>i*500);
  const lead=[0,500,1000,1500,2000];
  // Independent generated tempo drift, plus repeatable small beat variations.
  for(let i=1;i<=240;i++){
    const period=Math.round(485+(540-485)*Math.pow(i/240,1.6)+10*Math.sin(i*.91));
    lead.push(lead.at(-1)!+period);
  }
  while(lead.at(-1)!+500<=180_000)lead.push(lead.at(-1)!+500);
  return {voice:profile("vocals",donor,120_000),bed:profile("instrumental",lead,180_000)};
}

function plan(voice:MashupSourceProfile,bed:MashupSourceProfile,allow=false) {
  const result=planMashup(voice,bed,{strategy:"full-length",jointTempo:false,allowMeasuredVocalRateCenter:allow});
  assert.ok(result.ok);
  return result.plan;
}

test("independently measured full-track center improves sustained drift without widening local map limit",()=>{
  const {voice,bed}=fixture();
  const old=plan(voice,bed), next=plan(voice,bed,true);
  assert.equal(old.vocalsStretchRatio,1);
  assert.ok(next.vocalsStretchRatio>1 && next.vocalsStretchRatio<1.015);
  assert.equal(next.masterBpm,old.masterBpm);
  assert.equal(next.durationMs,bed.durationMs);
  assert.equal(next.segments.length,1);
  const a=old.segments[0]!,b=next.segments[0]!;
  assert.equal(b.vocalsFromMs,0); assert.equal(b.vocalsToMs,voice.durationMs);
  assert.ok(Math.abs(b.mashupStartMs-a.mashupStartMs)<=80);
  const x=a.localTempoMap!,y=b.localTempoMap!;
  assert.equal(y.maximumRateDeviationPercent,FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT);
  assert.equal(y.correctedFit.comparedBeats,x.correctedFit.comparedBeats);
  assert.ok(y.correctedFit.meanErrorMs<x.correctedFit.meanErrorMs*.85);
  assert.ok(y.correctedFit.matchedBeats>x.correctedFit.matchedBeats);
  assert.ok(parseLocalTempoMap(y,next.vocalsStretchRatio));
  assert.equal(parseLocalTempoMap(y,old.vocalsStretchRatio),null,
    "a persisted map must use the actual accepted center, never the nominal old ratio");
});

test("recenter abstains without current drum evidence, voiced activity, or a complete non-repeating backing",()=>{
  const {voice,bed}=fixture();
  for (const [v,b] of [
    [{...voice,evidence:undefined},bed],
    [{...voice,vocalActivityIntervals:[]},bed],
    [voice,{...bed,durationMs:60_000,beatGridMs:bed.beatGridMs!.filter(t=>t<=60_000),evidence:undefined}],
  ] as Array<[MashupSourceProfile,MashupSourceProfile]>) {
    const old=plan(v,b),next=plan(v,b,true);
    assert.equal(next.vocalsStretchRatio,old.vocalsStretchRatio);
    assert.deepEqual(next.segments,old.segments);
  }
});
