import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {encodeWav16} from "../mixer/synth";
import {truePeakDb} from "../mixer/meters";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {createSelectedVocalFrequencyPlan,type SelectedVocalFrequencyWitness} from "./native-selected-vocal-rate";
import {proposeQuietCompaction,renderQuietArrangement,type QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
import {measureSelectedVocalOutro,appendSelectedVocalOutro} from "./native-selected-vocal-outro";
import {createSelectedVocalQuietReplayReceipt,parseSelectedVocalQuietReplayReceipt,selectedVocalQuietReplayGeometry,
 prepareSelectedVocalQuietReplayRole,cropSelectedVocalQuietReplayRole,replaySelectedVocalQuietClip,renderSelectedVocalQuietReplayMaster,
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
test("quiet cycle and exact release/echo keep their own original source view and clip geometry",()=>{
 const {receipt}=fixture(true);
 const clips=receipt.clips.filter(c=>c.role==="vocals");
 assert.equal(receipt.previewFrames,outro.previewFrames);
 assert.deepEqual(clips.map(c=>c.part),["vocal-cycle","vocal-cycle","vocal-release","vocal-echo"]);
 assert.equal(clips[0]!.preparedStartFrame,quiet.trimFrames);assert.equal(clips[0]!.sourceViewStartFrame,quiet.trimFrames);
 assert.equal(clips[0]!.sourceViewEndFrame,vocalFrames);
 assert.equal(clips[1]!.timelineStartFrame,cycleFrames-trimFrames);
 assert.equal(clips[1]!.preparedStartFrame,0);
 assert.equal(clips[2]!.timelineStartFrame,frames);assert.equal(clips[2]!.sourceViewStartFrame,outro.cutFrame);
 assert.equal(clips[3]!.timelineStartFrame,frames+outro.extensionFrames);assert.equal(clips[3]!.clipFrames,outro.echoFrames);
 assert.equal(receipt.clips.filter(c=>c.role!=="vocals").length,3);
 assert.deepEqual(parseSelectedVocalQuietReplayReceipt(JSON.parse(JSON.stringify(receipt))),receipt);
});
test("quiet replay separately reconstructs every role and clip, exactly preserving both original preview variants",()=>{
 const sourceHashes=sources.map(s=>hash(bytes(s.pcm)));
 for(const withOutro of [false,true]){
  const {receipt,preview}=fixture(withOutro);
  const actual=renderSelectedVocalQuietReplayMaster(receipt,sources);assert(actual);
  equal(actual.pcm,preview);assert.equal(hash(encodeWav16(actual.pcm,R)),receipt.previewWavSha256);
  for(const source of sources){
   const role=prepareSelectedVocalQuietReplayRole(receipt,source);assert(role);
   const rebuilt=new Float32Array(role.pcm.length);
   for(const c of receipt.clips.filter(c=>c.role===role.role)){
    const fragment=cropSelectedVocalQuietReplayRole(receipt,c.clipId,role);assert(fragment);
    equal(fragment,role.pcm.subarray(c.timelineStartFrame*2,(c.timelineStartFrame+c.clipFrames)*2));
    rebuilt.set(fragment,c.timelineStartFrame*2);
    const from=Math.floor(c.clipFrames/3),to=Math.min(from+1027,c.clipFrames);
    const range=cropSelectedVocalQuietReplayRole(receipt,c.clipId,role,from,to);assert(range);
    equal(range,fragment.subarray(from*2,to*2));
    assert.equal(cropSelectedVocalQuietReplayRole(receipt,c.clipId,role,0,c.clipFrames+1),null);
   }
   equal(rebuilt,role.pcm);
   if(role.role!=="vocals")equal(rebuilt,source.pcm);
   else equal(rebuilt,withOutro?extended:originalVocal);
  }
 }
 assert.deepEqual(sources.map(s=>hash(bytes(s.pcm))),sourceHashes);
});
test("tampered receipt, mismatched source/clip, stale preview identity and waveform-dependent proofs refuse",()=>{
 const {input,receipt}=fixture(true);
 for(const mutate of [
  (r:typeof receipt)=>{r.previewFrames++},
  (r:typeof receipt)=>{r.clips[0]!.timelineStartFrame++},
  (r:typeof receipt)=>{r.clips[3]!.preparedStartFrame++},
  (r:typeof receipt)=>{r.clips[4]!.sourceViewStartFrame++},
  (r:typeof receipt)=>{r.clips[4]!.clipId=r.clips[3]!.clipId},
  (r:typeof receipt)=>{r.clips[4]!.stemAssetId="unrelated"},
  (r:typeof receipt)=>{r.clips[4]!.stemChecksumSha256=h("5")},
  (r:typeof receipt)=>{r.previewWavSha256="invalid"},
  (r:typeof receipt)=>{r.quiet.compactSpans[0]!.outputFrames--},
  (r:typeof receipt)=>{r.outro!.echoFrames++},
 ]){const changed=structuredClone(receipt);mutate(changed);assert.equal(parseSelectedVocalQuietReplayReceipt(changed),null);}
 assert.equal(createSelectedVocalQuietReplayReceipt({...input,masterGain:1.5}),null);
 assert.equal(createSelectedVocalQuietReplayReceipt({...input,clipIds:input.clipIds.slice(1)}),null);
 assert.equal(createSelectedVocalQuietReplayReceipt({...input,quiet:undefined as any}),null);
 const clip=receipt.clips.find(c=>c.part==="vocal-echo")!;
 const voice=sources[0]!,p=prepareSelectedVocalQuietReplayRole(receipt,voice);assert(p);
 assert.equal(replaySelectedVocalQuietClip(receipt,clip.clipId,sources[1]!),null);
 assert.equal(replaySelectedVocalQuietClip(receipt,clip.clipId,{...voice,stemChecksumSha256:h("0")}),null);
 assert.equal(cropSelectedVocalQuietReplayRole(receipt,clip.clipId,{...p,previewWavSha256:h("0")}),null);
 const wrong=sourcePcm.slice();wrong[quiet.compactSpans[0]!.from*2]=.5;
 assert.equal(prepareSelectedVocalQuietReplayRole(receipt,{...voice,pcm:wrong}),null);
 const falseOutro=structuredClone(receipt);falseOutro.outro!.preparedRmsDb+=.001;
 assert.equal(prepareSelectedVocalQuietReplayRole(falseOutro,voice),null);
});

test("noninteger near-unity fitted rate replays exact compacted source and optional release, not a new stretch per clip",()=>{
 const ratio=124/123,nextBand={...band,alternate:pulse(124,.35)};
 const nextPlan=createSelectedVocalFrequencyPlan(lead,donor,{...evidence,durationRatio:ratio,selectedVocalBpm:124,
  voiceBands:{all:nextBand,middle:nextBand,upper:nextBand}});assert(nextPlan);
 const prepared=prepareWholeRoleSource(sourcePcm,ratio,0),activeEnd=47000*ratio;
 const compact=proposeQuietCompaction(prepared,Math.ceil(activeEnd*44.1),cycleFrames);assert(compact);
 let cutSq=0,fullSq=0;for(let i=0;i<prepared.length;i++){const p=prepared[i]!**2;fullSq+=p;if(i<trimFrames*2)cutSq+=p;}
 const q:QuietArrangementWitness={...quiet,compactSpans:compact.spans,
  quiet:{inputCapacityFrames:compact.capacity,ratio:compact.ratio,leadingEnergyShare:cutSq/fullSq}};
 const w=measureSelectedVocalOutro({source:sourcePcm,prepared,quiet:q,ratio,leadBpm:bpm});assert(w);
 const v=renderQuietArrangement(prepared,activeEnd,q);assert(v);
 const ext=appendSelectedVocalOutro(v,prepared,w);assert(ext);
 const base=v.slice();for(let i=0;i<base.length;i++)base[i]=base[i]!+d[i]!+b[i]!+o[i]!;
 const masterGain=Math.floor(Math.min(1,.95/10**(truePeakDb(base,R)/20))*1e6)/1e6;
 const expected=ext.slice();
 for(let i=0;i<expected.length;i++)expected[i]=(expected[i]!+(i<base.length?d[i]!+b[i]!+o[i]!:0))*masterGain;
 const geometry=selectedVocalQuietReplayGeometry(nextPlan,q,w);assert(geometry);
 const receipt=createSelectedVocalQuietReplayReceipt({frequencyPlan:nextPlan,quiet:q,outro:w,bankFingerprint:h("1"),
  planFingerprint:hash(Buffer.from(JSON.stringify({frequencyPlan:nextPlan,quietArrangement:q,outro:w}))),
  previewWavSha256:hash(encodeWav16(expected,R)),masterGain,stemAssetIds,clipIds:geometry.map((_,i)=>"next-"+i)});assert(receipt);
 const first=receipt.clips.find(c=>c.part==="vocal-cycle")!;
 assert.equal(first.sourceViewStartFrame,Math.floor(trimFrames/ratio));
 assert.equal(first.sourceViewEndFrame,vocalFrames);
 const fit=prepareSelectedVocalQuietReplayRole(receipt,sources[0]!);assert(fit);
 equal(fit.pcm,ext);
 const tail=receipt.clips.find(c=>c.part==="vocal-echo")!;const clip=cropSelectedVocalQuietReplayRole(receipt,tail.clipId,fit);assert(clip);
 equal(clip,ext.subarray(tail.timelineStartFrame*2));
 const actual=renderSelectedVocalQuietReplayMaster(receipt,sources);assert(actual);
 equal(actual.pcm,expected);assert.equal(hash(encodeWav16(actual.pcm,R)),receipt.previewWavSha256);
});
