import test from "node:test";import assert from "node:assert/strict";
import {stableVocalPitchFrames,prepareNativeVocalPitchProof,validateNativeVocalPitchProof} from "./native-vocal-pitch-proof";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const source="a".repeat(64),stem="b".repeat(64),voice:NativeRolePlacement={role:"vocals",native:false,sourceId:"donor",sourceChecksumSha256:source,stemChecksumSha256:stem,preparedSourceFrames:44100*60,preparedOutputFrames:44100*66,entryFrame:0,durationRatio:1.1,pitchSemitones:3,passes:[]};
function fixture():NativeRoleClockPlan{return {leadSourceId:"lead",durationFrames:voice.preparedOutputFrames,masterBpm:100,roles:[{...voice}],nativeVocalPitchProof:{sourceId:"donor",sourceChecksumSha256:source,stemChecksumSha256:stem,sourceFrames:voice.preparedSourceFrames,preparedFrames:voice.preparedOutputFrames,durationRatio:1.1,pitchSemitones:3,quarters:Array.from({length:4},()=>({n:48,stable:50,median:3,exact:.95}))}};}
test("proof binds full prepared vocal, identity, pitch, ratio, and all quarters",()=>{assert(validateNativeVocalPitchProof(fixture()));for(const mutate of [
 (p:NativeRoleClockPlan)=>p.roles[0]!.pitchSemitones=2,
 (p:NativeRoleClockPlan)=>p.roles[0]!.sourceChecksumSha256="c".repeat(64),
 (p:NativeRoleClockPlan)=>p.roles[0]!.preparedOutputFrames--,
 (p:NativeRoleClockPlan)=>p.nativeVocalPitchProof!.quarters[3]!.exact=.4,
 (p:NativeRoleClockPlan)=>p.nativeVocalPitchProof!.quarters[3]!.n=29,
 (p:NativeRoleClockPlan)=>p.nativeVocalPitchProof!.quarters.pop(),
]){const p=fixture();mutate(p);assert.equal(validateNativeVocalPitchProof(p),false);}});
test("sparse, unvoiced or uncertain observations cannot supply stable pitch",()=>{const frames=Array.from({length:40},(_,i)=>({timestampMs:i*20,nearestMidiNote:60,frequencyHz:261.6,midiFloat:60,voiced:true,confidence:.95}));assert.equal(stableVocalPitchFrames(frames).length,36);assert.equal(stableVocalPitchFrames(frames.map(x=>({...x,voiced:false}))).length,0);assert.equal(stableVocalPitchFrames(frames.map(x=>({...x,confidence:.2}))).length,0);});
test("a mismatched selected stem refuses without preparing audio",()=>assert.equal(prepareNativeVocalPitchProof(voice,{sourceId:"wrong",sourceChecksumSha256:source,stemChecksumSha256:stem,sampleRate:44100,role:"vocals",pcm:new Float32Array(2)},[],3),null));
