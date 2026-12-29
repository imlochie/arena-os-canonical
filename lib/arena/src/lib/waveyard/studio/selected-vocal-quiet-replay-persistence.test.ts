import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {encodeWav16} from "../mixer/synth";
import {truePeakDb} from "../mixer/meters";
import {createSelectedVocalQuietClipTempoMap,parsePersistedClipTempoMap,parseSavedClipTimingMaps,clipTempoMapMatches,makeLocalTempoMapWindow,renderLocalTempoMapRange,renderLocalTempoMapWhole,createPersistedClipTempoMap,type PersistedClipTempoMap,type LocalTempoMap} from "./local-tempo-map";
import {preparedRangeBindingMatches,preparedRangeSourceBinding} from "./prepared-range-binding";
import {createSelectedVocalFrequencyPlan,type SelectedVocalFrequencyWitness} from "./native-selected-vocal-rate";
import {proposeQuietCompaction,renderQuietArrangement,type QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
import {measureSelectedVocalOutro,appendSelectedVocalOutro} from "./native-selected-vocal-outro";
import {createSelectedVocalQuietReplayReceipt,selectedVocalQuietReplayGeometry,
 prepareSelectedVocalQuietReplayRole,cropSelectedVocalQuietReplayRole,
 type SelectedVocalQuietReplayInput,type SelectedVocalQuietReplaySource} from "./native-selected-vocal-quiet-replay";
import type {NativeRole,NativeRoleClock} from "./native-lead-role-clock";
const R=44100,h=(x:string)=>x.repeat(64);
const hash=(x:Uint8Array)=>createHash("sha256").update(x).digest("hex");
const bytes=(x:Float32Array)=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const equal=(a:Float32Array,b:Float32Array)=>assert.equal(Buffer.compare(bytes(a),bytes(b)),0);
const bpm=123,frames=80*R,vocalFrames=52*R;
const clock=(sourceId:string,sourceChecksumSha256:string,bpm:number,frames:number,stemChecksums:NativeRoleClock["stemChecksums"]):NativeRoleClock=>({sourceId,sourceChecksumSha256,bpm,frames,stemChecksums,sampleRate:44100,confidence:1,beatGridMs:Array.from({length:120},(_,i)=>i*60000/bpm),bpmCandidates:[bpm,bpm/2,bpm*2]});
const lead=clock("lead",h("a"),bpm,frames,{drums:h("b"),bass:h("c"),other:h("d")});
const donor=clock("donor",h("e"),83.35,vocalFrames,{vocals:h("f")});
const pulse=(bpm:number,train:number)=>({bpm,train,maxPhaseDegrees:20,quarterStrengths:[.2,.2,.2,.12]});
const band={alternate:pulse(bpm,.35),nominal:pulse(83.35,.07),double:pulse(166.7,.09),runnerStrength:.21};
const evidence:SelectedVocalFrequencyWitness={phase:"unverified",durationRatio:1,originalRatio:2*83.35/bpm,leadBpm:bpm,selectedVocalBpm:bpm,
 sourceEvidence:{vocalStartMs:1000,vocalEndMs:47000,retainedEnergyShare:.999,activeSeconds:45,thresholdDb:-32},
 leadPulse:{drums:pulse(bpm,.4),bass:pulse(bpm+.04,.3)},voiceBands:{all:band,middle:band,upper:band},
 sources:{leadSourceId:lead.sourceId,leadSourceChecksumSha256:lead.sourceChecksumSha256,leadDrumChecksumSha256:h("b"),leadBassChecksumSha256:h("c"),leadOtherChecksumSha256:h("d"),donorSourceId:donor.sourceId,donorSourceChecksumSha256:donor.sourceChecksumSha256,donorVocalChecksumSha256:h("f")}};
const plan=createSelectedVocalFrequencyPlan(lead,donor,evidence);assert(plan);
const stemAssetIds:Record<NativeRole,string>={vocals:"v",drums:"d",bass:"b",other:"o"};
// Non-musical deterministic calibration waveform. Loud delivery before
// the verified quiet suffix, independently quiet preroll, independent
// nonflat backing sample values and a true-peak headroom correction.
const sourcePcm=new Float32Array(vocalFrames*2);
for(let i=0;i<vocalFrames;i++){
 const level=i>=R&&i<47*R?.18:.0001;
 sourcePcm[2*i]=level*Math.sin(i*.077);sourcePcm[2*i+1]=level*Math.sin(i*.0811+.15);
}
const cycleFrames=Math.round(26*4*R*60/bpm),compaction=proposeQuietCompaction(sourcePcm,47*R,cycleFrames);assert(compaction);
const trimFrames=8820;
let leadSq=0,totalSq=0;for(let i=0;i<sourcePcm.length;i++){const q=sourcePcm[i]!**2;totalSq+=q;if(i<trimFrames*2)leadSq+=q;}
const quiet:QuietArrangementWitness={phase:"drum-anchor-hypothesis-not-musical-verification",trimFrames,durationFrames:frames,cycleFrames,compactSpans:compaction.spans,
 drumTrainingMs:[210,220,215,210,220,215],heldout:["all","middle","upper"].map(band=>({quarter:3,band,beforeMs:220,afterMs:25,bassAfterMs:200})),
 quiet:{inputCapacityFrames:compaction.capacity,ratio:compaction.ratio,leadingEnergyShare:leadSq/totalSq}};
const outro=measureSelectedVocalOutro({source:sourcePcm,prepared:sourcePcm,quiet,ratio:1,leadBpm:bpm});assert(outro);
const originalVocal=renderQuietArrangement(sourcePcm,47000,quiet);assert(originalVocal);
const extended=appendSelectedVocalOutro(originalVocal,sourcePcm,outro);assert(extended);
const backing=(n:number)=>{
 const pcm=new Float32Array(frames*2);
 for(let i=0;i<frames;i++){pcm[2*i]=.31+n*.02+.012*Math.sin(i*.003+n);pcm[2*i+1]=.30+n*.02+.021*Math.sin(i*.004+n);}
 return pcm;
};
const d=backing(0),b=backing(1),o=backing(2);
const mkSource=(role:NativeRole,pcm:Float32Array):SelectedVocalQuietReplaySource=>{
 const r=plan.roles.find(x=>x.role===role)!;
 return {sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemAssetId:stemAssetIds[role],stemChecksumSha256:r.stemChecksumSha256,pcm};
};
const sources=[mkSource("vocals",sourcePcm),mkSource("drums",d),mkSource("bass",b),mkSource("other",o)];
function fixture(withOutro:boolean){
 // Independently duplicate the existing preview route's exact Float32
 // accumulation and then compare reconstructed audio byte-for-byte.
 const base=originalVocal.slice();
 for(let i=0;i<base.length;i++)base[i]=base[i]!+d[i]!+b[i]!+o[i]!;
 const masterGain=Math.floor(Math.min(1,.95/10**(truePeakDb(base,R)/20))*1e6)/1e6;
 assert(masterGain>0&&masterGain<1);
 let preview:Float32Array;
 if(withOutro){
  preview=extended.slice();
  for(let i=0;i<preview.length;i++){
   const backing=i<base.length?d[i]!+b[i]!+o[i]!:0;
   preview[i]=(preview[i]!+backing)*masterGain;
  }
  assert(truePeakDb(preview,R)<=20*Math.log10(.951));
 }else{
  preview=base;for(let i=0;i<preview.length;i++)preview[i]*=masterGain;
 }
 const geometry=selectedVocalQuietReplayGeometry(plan,quiet,withOutro?outro:undefined);assert(geometry);
 const input:SelectedVocalQuietReplayInput={frequencyPlan:plan,quiet,...(withOutro?{outro}:{}),bankFingerprint:h("1"),
  planFingerprint:hash(Buffer.from(JSON.stringify({frequencyPlan:plan,quietArrangement:quiet,...(withOutro?{outro}:{})}))),
  previewWavSha256:hash(encodeWav16(preview,R)),masterGain,stemAssetIds,clipIds:geometry.map((_,i)=>"clip-"+i)};
 const receipt=createSelectedVocalQuietReplayReceipt(input);assert(receipt);
 return {input,receipt,preview};
}

const jsonRoundtrip=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const {receipt}=fixture(true);
const receiptSha256=hash(Buffer.from(JSON.stringify(receipt)));
const maps=receipt.clips.map(c=>{
 const map=createSelectedVocalQuietClipTempoMap({receipt,receiptSha256,clipId:c.clipId,remixTrackId:"track-"+c.role,sessionTempoBpm:bpm});
 assert(map);return map;
});
const ids=maps.map(m=>m.clipId),live=new Set(ids);
const identity=(m:PersistedClipTempoMap)=>({...m,stemDurationMs:m.preparedRole!.sourceFrames/44.1});
const voice=maps.find(m=>m.preparedRole!.selectedVocalQuietReplay!.receipt.clips.find(c=>c.clipId===m.clipId)?.part==="vocal-cycle")!;
const legacyMap:LocalTempoMap={
 points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}],
 baselineFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:12},correctedFit:{matchedBeats:8,comparedBeats:8,meanErrorMs:4},
 maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,
 preparedRole:{sourceFrames:176400,preparedFrames:176400,timelineStartFrame:22050,clipFrames:176400,pitchSemitones:0,taper:true}
};
const legacy=createPersistedClipTempoMap({clipId:"legacy",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:h("a"),
 stemChecksumSha256:h("b"),sourceOffsetMs:0,timelineStartMs:500,durationMs:4000,sessionTempoBpm:bpm,baseStretchRatio:1,map:legacyMap});
assert(legacy);

test("cold saved metadata roundtrips every backing, compacted cycle, release and echo with exact range replay",()=>{
 const loaded=parseSavedClipTimingMaps(jsonRoundtrip(maps),live,undefined,ids);assert(loaded);assert.equal(loaded.size,receipt.clips.length);
 const prepared=new Map(sources.map(s=>{const r=prepareSelectedVocalQuietReplayRole(receipt,s);assert(r);return [s.stemAssetId,r];}));
 for(const c of receipt.clips){
  const m=loaded.get(c.clipId)!;
  assert.deepEqual(m,maps.find(x=>x.clipId===c.clipId));
  assert(clipTempoMapMatches(m,identity(m)));
  const binding=preparedRangeSourceBinding(m);assert(binding);
  assert(preparedRangeBindingMatches(m,binding,"7",7));
  assert(!preparedRangeBindingMatches(m,binding,"6",7));
  const source=sources.find(s=>s.stemAssetId===c.stemAssetId)!;
  const expected=cropSelectedVocalQuietReplayRole(receipt,c.clipId,prepared.get(c.stemAssetId)!);assert(expected);
  const whole=renderLocalTempoMapWhole(source.pcm,R,m);assert(whole);equal(whole,expected);
  const from=Math.floor(c.clipFrames/3),to=Math.min(from+1027,c.clipFrames);
  const w=makeLocalTempoMapWindow(m,R,from/44.1,(to-from)/44.1);assert(w);
  assert.equal(w.inputStartFrame,0);assert.equal(w.inputEndFrame,c.sourceFrames);
  assert.equal(w.cropStartFrame,from);assert.equal(w.cropEndFrame,to);
  const range=renderLocalTempoMapRange(source.pcm,R,w);assert(range);equal(range,expected.subarray(from*2,to*2));
  assert.equal(renderLocalTempoMapRange(source.pcm,R,w,1),null);
  assert.equal(renderLocalTempoMapRange(source.pcm.subarray(2),R,w),null);
 }
});

test("required replay maps fail closed on missing, duplicate, corrupt or competing ordinary bindings",()=>{
 assert.equal(parseSavedClipTimingMaps(undefined,live,undefined,ids),null);
 assert.equal(parseSavedClipTimingMaps([],live,undefined,ids),null);
 for(const m of maps){
  const others=maps.filter(x=>x.clipId!==m.clipId);
  assert.equal(parseSavedClipTimingMaps(others,live,undefined,ids),null);
  assert.equal(parseSavedClipTimingMaps(others,live),null);
  assert.equal(parseSavedClipTimingMaps([...maps,m],live,undefined,ids),null);
  const substitute={...legacy,clipId:m.clipId};
  assert.equal(parseSavedClipTimingMaps([...others,substitute],live,undefined,ids),null);
  assert.equal(parseSavedClipTimingMaps([...maps,substitute],live,undefined,ids),null);
  const changed=jsonRoundtrip(m);changed.preparedRole!.selectedVocalQuietReplay!.receiptSha256=h("9");
  assert.equal(parseSavedClipTimingMaps([...others,changed],live,undefined,ids),null);
  // Deletion is explicit in the live clip set; a removed clip is not resurrected.
  const remainingIds=new Set(ids.filter(id=>id!==m.clipId));
  const remaining=parseSavedClipTimingMaps(maps,remainingIds,undefined,ids);assert(remaining);assert(!remaining.has(m.clipId));
 }
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,[ids[0],ids[0]]),null);
});

test("tampered source, timeline, preparation and receipt body refuse rather than falling through to ordinary tempo maps",()=>{
 for(const mutate of [
  (m:any)=>m.clipId="other",(m:any)=>m.stemAssetId="other",(m:any)=>m.sourceAssetId="other",
  (m:any)=>m.sourceChecksumSha256=h("0"),(m:any)=>m.stemChecksumSha256=h("0"),
  (m:any)=>m.sourceOffsetMs++,(m:any)=>m.timelineStartMs++,(m:any)=>m.durationMs++,
  (m:any)=>m.baseStretchRatio+=.001,(m:any)=>m.uniformStretchRatio=m.baseStretchRatio,
  (m:any)=>m.rateMode="measured-full-track",(m:any)=>delete m.rateMode,
  (m:any)=>m.points[1].sourceMs++,(m:any)=>m.entryShiftMs++,
  (m:any)=>m.preparedRole.timelineStartFrame++,(m:any)=>m.preparedRole.sourceFrames++,
  (m:any)=>m.preparedRole.preparedFrames++,(m:any)=>m.preparedRole.clipFrames++,
  (m:any)=>m.preparedRole.pitchSemitones=1,(m:any)=>m.preparedRole.taper=true,
  (m:any)=>m.preparedRole.draftSlice={startFrame:0,parentClipFrames:m.preparedRole.clipFrames},
  (m:any)=>m.preparedRole.renderMode="fused-bass-v1",(m:any)=>m.preparedRole.nativeRepeatStartFrame=1,
  (m:any)=>m.preparedRole.warpPoints=[],(m:any)=>m.preparedRole.quietPhraseRotation={},
  (m:any)=>m.preparedRole.keptReplay={},(m:any)=>delete m.preparedRole.selectedVocalQuietReplay,
  (m:any)=>m.preparedRole.selectedVocalQuietReplay.receipt.previewFrames++,
  (m:any)=>m.preparedRole.selectedVocalQuietReplay.receipt.clips[0].timelineStartFrame++,
  (m:any)=>m.preparedRole.selectedVocalQuietReplay.receiptSha256="bad"
 ]){
  const changed=jsonRoundtrip(voice);mutate(changed);
  assert.equal(parsePersistedClipTempoMap(changed),null,mutate.toString());
  assert.equal(preparedRangeSourceBinding(changed),null,mutate.toString());
 }
 for(const field of ["clipId","remixTrackId","stemAssetId","sourceAssetId","sourceChecksumSha256","stemChecksumSha256"] as const)
  assert(!clipTempoMapMatches(voice,{...identity(voice),[field]:"other"}));
 for(const field of ["sourceOffsetMs","timelineStartMs","durationMs","sessionTempoBpm"] as const)
  assert(!clipTempoMapMatches(voice,{...identity(voice),[field]:voice[field]+1}));
 assert(!clipTempoMapMatches(voice,{...identity(voice),stemDurationMs:1}));
 const changed=jsonRoundtrip(voice);changed.preparedRole!.selectedVocalQuietReplay!.receiptSha256=h("9");
 assert(parsePersistedClipTempoMap(changed)); // digest authenticity is checked by the server, not browser.
 assert(!preparedRangeBindingMatches(changed,preparedRangeSourceBinding(voice),"7",7));
 assert(!preparedRangeBindingMatches({...voice,remixTrackId:"other"},preparedRangeSourceBinding(voice),"7",7));
});

test("ordinary prepared maps keep their historic translation binding and permissive unrelated-map handling",()=>{
 const binding=preparedRangeSourceBinding(legacy);assert(binding);
 assert(preparedRangeBindingMatches({...legacy,timelineStartMs:544,preparedRole:{...legacy.preparedRole!,timelineStartFrame:23990}},binding,"7",7));
 assert(preparedRangeBindingMatches(legacy,null,null,7));
 const saved=parseSavedClipTimingMaps([legacy,{clipId:"irrelevant",garbage:true}],new Set(["legacy"]));assert(saved);assert.deepEqual(saved.get("legacy"),legacy);
 assert.equal(parseSavedClipTimingMaps([legacy],new Set(["legacy"]),undefined,["legacy"]),null);
});


test("snapshot receipt independently binds the complete required selected clip set",()=>{
 const snapshot={receipt,receiptSha256};
 assert(parseSavedClipTimingMaps(jsonRoundtrip(maps),live,undefined,ids,snapshot));
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,undefined,snapshot),null);
 assert.equal(parseSavedClipTimingMaps(undefined,live,undefined,undefined,snapshot),null);
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,ids,{receipt:undefined,receiptSha256:undefined}),null);
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,ids,{receipt,receiptSha256:h("9")}),null);
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,ids.slice(1),snapshot),null);
 const reducedLive=new Set([...live].slice(1));
 assert(parseSavedClipTimingMaps(maps,reducedLive,undefined,ids,snapshot));
 assert(parseSavedClipTimingMaps(undefined,new Set(),undefined,ids,snapshot));
});
