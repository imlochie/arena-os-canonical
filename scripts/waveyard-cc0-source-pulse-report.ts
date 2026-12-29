/** A bounded report from the actual rights-verified original and production
 * separated drums. Records acoustic evidence, never an automatic edit or a
 * claim that a subdivision is the musical beat. No PCM or lyric text output. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {analysePcm,decodeMonoPcm,ANALYSIS_PCM_RATE} from "../lib/arena/src/lib/waveyard/worker-local/analysis-engine";
import {weightedAnalysisPulseEnvelopeSet} from "../lib/arena/src/lib/waveyard/studio/native-coherent-pulse";
import {analyseDrumTexture} from "../lib/arena/src/lib/waveyard/studio/drum-texture-context";
import {inspectSharedPhysicalPulseFamilies} from "../lib/arena/src/lib/waveyard/studio/shared-physical-pulse-family";
import {normaliseIsolatedDrumTempoEvidence} from "../lib/arena/src/lib/waveyard/types/drum-analysis";
import {discoverySourceEvidence} from "../lib/arena/src/lib/waveyard/library/camelot-wheel";
import type {View} from "../lib/arena/src/lib/waveyard/studio/phrase-continuity/steady-source-clock";
const [path,drums,sourceSha256,drumSha256,output]=process.argv.slice(2);
assert(path&&drums&&sourceSha256&&drumSha256&&output);
const digest=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
assert.equal(digest(path),sourceSha256);
assert.equal(digest(drums),drumSha256);
assert.notEqual(sourceSha256,drumSha256);
const [mixPcm,drumPcm]=await Promise.all([decodeMonoPcm(path),decodeMonoPcm(drums)]);
const base={sourceSha256,drumSha256,mixSamples:mixPcm.length,drumSamples:drumPcm.length,sampleRate:ANALYSIS_PCM_RATE};
function report(value:unknown){writeFileSync(output!,JSON.stringify(value,null,2)+"\n");}
if(Math.abs(mixPcm.length-drumPcm.length)>2){
 report({...base,status:"unverified-geometry",reason:"Source and isolated drum decoded sample counts differ; do not invent a phase map."});
}else{
 const frames=Math.min(mixPcm.length,drumPcm.length),durationMs=frames/ANALYSIS_PCM_RATE*1000;
 function measure(pcm:Float32Array,assetSha256:string){
  const samples=pcm.subarray(0,frames),a=analysePcm(samples),texture=analyseDrumTexture(samples);
  const bands:View["bands"]={low:[],mid:[],high:[]};
  for(const band of ["low","mid","high"] as const){
   const spectralNames=band==="mid"?["low-mid","mid"]:[band];
   const filtered=texture.events.filter(e=>e.timestampMs<durationMs&&e.bands.some(b=>spectralNames.includes(b))&&e.strength>=.2);
   bands[band]=filtered.map(e=>{
    const share=band==="low"?e.energyShares[0]:band==="mid"?e.energyShares[1]+e.energyShares[2]:e.energyShares[3];
    return {timeMs:e.timestampMs,strength:e.strength*Math.sqrt(share)};
   });
  }
  const view:View={sourceSha256:sourceSha256!,assetSha256,evidenceId:"events:"+assetSha256,durationMs,bands};
  return {view,envelope:weightedAnalysisPulseEnvelopeSet(samples),seeds:a.bpmCandidates??[],
   bpm:a.bpm,bpmConfidence:a.bpmConfidence,beatConfidence:a.beatConfidence,beatGridMs:a.beatGridMs,
   musicalKey:a.musicalKey,keyConfidence:a.keyConfidence,
   eventCounts:Object.fromEntries(Object.entries(bands).map(([k,v])=>[k,v.length]))};
 }
 const m=measure(mixPcm,sourceSha256),d=measure(drumPcm,drumSha256);
 const families=inspectSharedPhysicalPulseFamilies({mix:m.envelope,drums:d.envelope,mixSeeds:m.seeds,drumSeeds:d.seeds,mixView:m.view,drumView:d.view,durationMs});
 const summary=({bpm,bpmConfidence,beatConfidence,seeds,eventCounts}:ReturnType<typeof measure>)=>({bpm,bpmConfidence,beatConfidence,seeds,eventCounts});
 // Use the actual independently decoded stem grid to exercise discovery's
 // source-evidence gate. This probe is not a persisted DB analysis or proof
 // of a physical pulse family, and never authorizes a phase/arrangement edit.
 const measured=normaliseIsolatedDrumTempoEvidence({bpm:d.bpm,bpmConfidence:d.bpmConfidence,
   beatGrid:d.beatGridMs?.filter(t=>t<durationMs),beatConfidence:d.beatConfidence,durationMs});
 const raw={bpm:m.bpm,bpmConfidence:m.bpmConfidence,beatConfidence:m.beatConfidence,beatGridMs:m.beatGridMs,
   musicalKey:m.musicalKey,keyConfidence:m.keyConfidence,isolatedDrumTempo:measured?{...measured,
     stemAssetId:drumSha256,sourceChecksumSha256:sourceSha256,stemChecksumSha256:drumSha256,
     analysisEngine:"cc0-isolated-drum-evidence-probe",analysisEngineVersion:"1"}:null};
 const mixOnly=discoverySourceEvidence(raw),selected=discoverySourceEvidence(raw,{selectedDrumStemId:drumSha256});
 const wrongBank=discoverySourceEvidence(raw,{selectedDrumStemId:sourceSha256});
 const independentlySwapped=discoverySourceEvidence(raw,{selectedDrumStemId:drumSha256,drumsChanged:true});
 assert.deepEqual(wrongBank,mixOnly,"a different bank cannot inherit isolated tempo evidence");
 assert.equal(independentlySwapped.bpm,null);
 report({...base,status:"measured",durationMs,mix:summary(m),drums:summary(d),families,eligibleForBarPlacement:false,
   discovery:{mixOnly,selected,wrongBank,independentlySwapped,actualDrumGridPassed:measured!==null,gridCount:measured?.beatGridMs.length??0,
     scope:"Actual original and production isolated drum analysis; candidate-level tempo evidence only, not a matched musical placement."}});
}
