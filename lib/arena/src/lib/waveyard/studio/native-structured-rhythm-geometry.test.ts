import test from "node:test";
import assert from "node:assert/strict";
import {validateNativeStructuredRhythm} from "./native-structured-rhythm-geometry";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";

const rate=44100,h=(x:string)=>x.repeat(64);
function fixture():NativeRoleClockPlan{
 const lead=100*rate,donor=110*rate,ratio=1.1,entry=2*rate,prepared=Math.round(donor*ratio),duration=entry+prepared;
 const placement=(role:NativeRolePlacement["role"],native:boolean,stem:string,pitch=0):NativeRolePlacement=>{
  const frames=native?lead:donor,output=native?lead:prepared;
  return {role,native,sourceId:native?"A":"B",sourceChecksumSha256:h(native?"a":"b"),stemChecksumSha256:h(stem),preparedSourceFrames:frames,preparedOutputFrames:output,
   pitchSemitones:pitch,durationRatio:native?1:ratio,entryFrame:native?0:entry,
   passes:native?Array.from({length:role==="vocals"?1:Math.ceil(duration/lead)},(_,i)=>({timelineStartFrame:i*lead,durationFrames:Math.min(lead,duration-i*lead),sourceOffsetFrame:0,sourceDurationFrames:Math.min(lead,duration-i*lead),tempoMap:null})):
   [{timelineStartFrame:entry,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:donor,tempoMap:donorClipTempoMap(donor/44.1,prepared/44.1,ratio)!}]};
 };
 const band=(band:"low"|"low-mid"|"mid"|"high")=>({band,train:.8,heldout:.75,trainWindows:8,heldoutWindows:8,firstHalfWindows:8,secondHalfWindows:8});
 return {leadSourceId:"A",masterBpm:90,durationFrames:duration,roles:[placement("vocals",true,"c"),placement("drums",false,"d"),placement("bass",false,"e",-1),placement("other",true,"f")],
  nativeStructuredRhythm:{version:"structured-rhythm-v1",leadSourceChecksum:h("a"),leadVocalChecksum:h("c"),leadOtherChecksum:h("f"),donorSourceChecksum:h("b"),nativeDrumChecksum:h("1"),nativeBassChecksum:h("2"),donorDrumChecksum:h("d"),donorBassChecksum:h("e"),leadBpm:90,donorBpm:99,leadRawBpm:90.01,donorRawDoubleBpm:198.01,previousRatio:1.099,durationRatio:ratio,entryFrame:entry,bassPitchSemitones:-1,
   sourcePhase:{entryMs:2000,train:.4,heldout:.37,windows:18},texture:{version:"rhythm-texture-pocket-v1",periodMs:60000/90,spanMs:100000,bands:["low","low-mid","mid","high"].map(x=>band(x as Parameters<typeof band>[0]))},
   pairedErrorMs:[5,9,-10,3],pitchQuarters:Array.from({length:4},()=>({expectedMs:5000,coverage:.98,exact:.95})),
   voiceQuarters:Array.from({length:4},(_,i)=>({confidentVoiceFrames:200,nativeOverlap:100,actualOverlap:i===0?3:100,nativeDissonance:.1,actualDissonance:i===0?0:.07,unshiftedDissonance:i===0?0:.4})),
   intro:{version:"native-rhythm-intro-v1",lanes:[{role:"bass",nativeSourceId:"A",nativeSourceChecksumSha256:h("a"),nativeStemChecksumSha256:h("2"),sourceFrames:lead,donorSourceId:"B",donorSourceChecksumSha256:h("b"),donorStemChecksumSha256:h("e"),donorEntryFrame:entry,donorRatio:ratio,donorPitch:-1,cutoffMs:30000,cutoffFrames:30*rate,fadeMs:333,maxQuietRmsDb:-50,maxShortPeakDb:-30,nativeActiveShare:.6,firstSustainedMs:30000,firstConfidentNoteMs:30100,firstProtectedTransientMs:null}]}}};
}
test("structured proof binds all source roles, independently observed double pulse and exact complete geometry",()=>{
 const p=fixture();assert(validateNativeStructuredRhythm(p));
 const mutations:Array<(q:NativeRoleClockPlan)=>void>=[
  q=>q.roles[0]!.stemChecksumSha256=h("3"),q=>q.roles[3]!.stemChecksumSha256=h("3"),
  q=>q.nativeStructuredRhythm!.donorRawDoubleBpm=197,
  q=>q.roles[2]!.pitchSemitones=-2,q=>q.roles[1]!.entryFrame++,
  q=>q.roles[3]!.passes[1]!.timelineStartFrame++,q=>q.roles[2]!.passes[0]!.sourceDurationFrames--,
  q=>q.nativeStructuredRhythm!.texture.bands[1]!.heldout=.2,
  q=>q.nativeStructuredRhythm!.pairedErrorMs[2]=75,
  q=>q.nativeStructuredRhythm!.voiceQuarters[1]!.actualDissonance=.4,
  q=>q.nativeStructuredRhythm!.intro.lanes[0]!.nativeStemChecksumSha256=h("3"),
  q=>q.nativeStructuredRhythm!.intro.lanes[0]!.maxQuietRmsDb=-30,
  q=>q.nativeStructuredRhythm!.intro.lanes[0]!.firstSustainedMs=29000,
  q=>q.nativeStructuredRhythm!.intro.lanes=[],
  q=>{delete (q.nativeStructuredRhythm as Partial<NonNullable<NativeRoleClockPlan["nativeStructuredRhythm"]>>).intro;}
 ];
 for(const mutate of mutations){const q=structuredClone(p);mutate(q);assert.equal(validateNativeStructuredRhythm(q),false);}
});
test("an unmodified ordinary plan retains its existing guard path",()=>{
 const p=fixture();delete p.nativeStructuredRhythm;assert(validateNativeStructuredRhythm(p));
});

import {DRUM_SOURCE_ATTACK_GAIN_MODE,drumSourceAttackGainAccepted} from "./native-drum-source-attack-gain";
import {preparedRoleModeMatchesStem} from "./local-tempo-map";
import type {StructuredDrumGainProof} from "./native-structured-drum-gain-geometry";
function gainFixture(){
 const plan=fixture(),dr=plan.roles[1]!,base=plan.nativeStructuredRhythm!;
 const quarter={source:18,beforeMatched:18,afterMatched:18,lostPreviouslyMatched:0,beforeTimingP90Ms:8,afterTimingP90Ms:8,beforeTextureP10:.9,afterTextureP10:.9,beforeBandLevelErrorP90Db:1.5,afterBandLevelErrorP90Db:1};
 const proof:StructuredDrumGainProof={version:DRUM_SOURCE_ATTACK_GAIN_MODE,sourceId:dr.sourceId,sourceChecksum:dr.sourceChecksumSha256,stemChecksum:dr.stemChecksumSha256,levels:{version:DRUM_SOURCE_ATTACK_GAIN_MODE,sourceFrames:dr.preparedSourceFrames,preparedFrames:dr.preparedOutputFrames,ratio:dr.durationRatio,changes:35,quarters:Array.from({length:4},()=>({n:20,beforePeakP10:-2.1,afterPeakP10:-1.1,beforeTimingP90:4,afterTimingP90:4}))},bands:Array.from({length:2},()=>({bandRows:(["low","low-mid","mid","high"] as const).map(band=>({band,quarters:Array.from({length:4},()=>({...quarter}))})),rapidRows:[]})),baselineTexture:structuredClone(base.texture),baselinePairedErrorMs:base.pairedErrorMs.slice()};
 dr.renderMode=DRUM_SOURCE_ATTACK_GAIN_MODE;base.attackGain=proof;return plan;
}
test("source attack gain is accepted only for an already verified selected rhythm group with its independent proof",()=>{
 const p=gainFixture();assert(validateNativeStructuredRhythm(p));assert(drumSourceAttackGainAccepted(p.nativeStructuredRhythm!.attackGain!.levels));
 assert(preparedRoleModeMatchesStem(DRUM_SOURCE_ATTACK_GAIN_MODE,"drums"));assert(!preparedRoleModeMatchesStem(DRUM_SOURCE_ATTACK_GAIN_MODE,"bass"));
 const mutations:Array<(q:NativeRoleClockPlan)=>void>=[
  q=>{delete q.nativeStructuredRhythm;},q=>{delete q.nativeStructuredRhythm!.attackGain;},q=>{delete q.roles[1]!.renderMode;},
  q=>q.roles[2]!.renderMode=DRUM_SOURCE_ATTACK_GAIN_MODE,
  q=>q.nativeStructuredRhythm!.attackGain!.stemChecksum=h("7"),
  q=>q.nativeStructuredRhythm!.attackGain!.levels.ratio=1.09,
  q=>q.nativeStructuredRhythm!.attackGain!.levels.quarters[0]!.n=8,
  q=>q.nativeStructuredRhythm!.attackGain!.levels.quarters[0]!.afterTimingP90=5,
  q=>q.nativeStructuredRhythm!.attackGain!.levels.changes=3,
  q=>q.nativeStructuredRhythm!.attackGain!.bands[0]!.bandRows[0]!.quarters[0]!.lostPreviouslyMatched=1,
  q=>q.nativeStructuredRhythm!.attackGain!.bands[0]!.bandRows.pop(),
  q=>q.nativeStructuredRhythm!.texture.bands[3]!.heldout=.7,
  q=>q.nativeStructuredRhythm!.pairedErrorMs[0]=7,
 ];
 for(const mutate of mutations){const q=structuredClone(p);mutate(q);assert.equal(validateNativeStructuredRhythm(q),false);}
});
