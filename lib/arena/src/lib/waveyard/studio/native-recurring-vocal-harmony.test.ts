import test from "node:test";
import assert from "node:assert/strict";
import {recurringNativeBackingPasses,recurringBackingTimeMs,scorePlacedRecurringVocal} from "./native-recurring-vocal-harmony";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass,NativeRolePlacement} from "./native-lead-role-clock";
const S=44100,frames=60*S,total=90*S;
const lead:NativeRoleClock={sourceId:"lead",sourceChecksumSha256:"a".repeat(64),stemChecksums:{bass:"b".repeat(64),other:"c".repeat(64),drums:"d".repeat(64)},frames,sampleRate:44100,bpm:120,confidence:1,beatGridMs:[]};
const passes:NativeRolePass[]=[{timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap:null},{timelineStartFrame:frames,durationFrames:total-frames,sourceOffsetFrame:0,sourceDurationFrames:total-frames,tempoMap:null}];
const lanes:NativeRolePlacement[]=(["bass","other","drums"] as const).map(role=>({role,sourceId:lead.sourceId,sourceChecksumSha256:lead.sourceChecksumSha256,stemChecksumSha256:lead.stemChecksums[role]!,preparedSourceFrames:frames,preparedOutputFrames:frames,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:passes.map(p=>({...p}))}));
const plan={leadSourceId:lead.sourceId,durationFrames:total,masterBpm:120,roles:lanes} satisfies NativeRoleClockPlan;
test("independent backing chord evidence follows actual repeat geometry and excludes join edge",()=>{
 const geometry=recurringNativeBackingPasses(plan,lead);
 assert.deepEqual(geometry,passes);
 assert.equal(recurringBackingTimeMs(geometry!,15*S),15000);
 assert.equal(recurringBackingTimeMs(geometry!,75*S),15000);
 assert.equal(recurringBackingTimeMs(geometry!,frames),null);
 assert.equal(recurringBackingTimeMs(geometry!,frames-.1*S),null);
 assert.equal(recurringBackingTimeMs(geometry!,total-.1*S),null);
 assert.equal(recurringBackingTimeMs(geometry!,total),null);
 assert.equal(recurringBackingTimeMs(geometry!,NaN),null);
});
test("do not borrow chord evidence from a different bank, independently shifted lane, or cut backing",()=>{
 for(const changed of [
  {...lanes[1]!,stemChecksumSha256:"x".repeat(64)},
  {...lanes[1]!,passes:[passes[0]!,{...passes[1]!,timelineStartFrame:frames+1}]},
  {...lanes[1]!,nativeBackingRestartGapFrames:1},
  {...lanes[1]!,passes:[{...passes[0]!,durationFrames:frames-1},passes[1]!]},
  {...lanes[1]!,passes:[passes[0]!,{...passes[1]!,sourceOffsetFrame:S}]},
 ])assert.equal(recurringNativeBackingPasses({...plan,roles:[lanes[0]!,changed,lanes[2]!] },lead),null);
 assert.equal(recurringNativeBackingPasses({...plan,durationFrames:total+1},lead),null);
 assert.equal(recurringNativeBackingPasses({...plan,roles:lanes.map(r=>({...r,passes:[{...passes[0]!,durationFrames:total,sourceDurationFrames:total}]}))},lead),null);
});

import {donorClipTempoMap} from "./local-tempo-map";
import type {VocalPitchFrame} from "../types/vocal-analysis";
const pc=(n:number)=>(n+120)%12;
const pitchClass=(ms:number)=>[0,2,4,7,9][Math.floor(ms/1000)%5]!;
const chroma=(p:number)=>Array.from({length:12},(_,k)=>p===k ? .89 : .01);
const durationMs=frames/44.1;
const pitchBank={durationMs,hopMs:100,windows:Array.from({length:durationMs/100},(_,i)=>({atMs:i*100+50,chroma:chroma(pitchClass(i*100+50))}))};
const core={summary:{periodBeats:10,heldOutNamed:60,heldOutAgreed:60,directCoverage:.75,recurrenceCoverage:.25,chordCount:60},
 bassBank:pitchBank,melodyBank:pitchBank,chords:Array.from({length:60},(_,i)=>({start:i*1000,end:(i+1)*1000,pcs:[[0,4,7],[-4,0,3],[-7,-3,0]][i%3]!.map(offset=>pc(pitchClass(i*1000)+offset))}))};
const voice:NativeRolePlacement={role:"vocals",sourceId:"donor",sourceChecksumSha256:"v".repeat(64),stemChecksumSha256:"s".repeat(64),native:false,durationRatio:1,pitchSemitones:0,entryFrame:0,preparedSourceFrames:total,preparedOutputFrames:total,
 passes:[{timelineStartFrame:0,durationFrames:total,sourceOffsetFrame:0,sourceDurationFrames:total,tempoMap:donorClipTempoMap(total/44.1,total/44.1,1)}]};
const vocal=(conflict=false):VocalPitchFrame[]=>Array.from({length:Math.floor(total/44.1/25)},(_,i)=>{
 const timestampMs=i*25,nearestMidiNote=60+pitchClass(timestampMs%durationMs)+(conflict&&timestampMs>durationMs?3:1);
 return {timestampMs,nearestMidiNote,midiFloat:nearestMidiNote,frequencyHz:440*2**((nearestMidiNote-69)/12),confidence:.99,voiced:true};
});
test("long source uses the actual repeated backing in all quarters; late conflicting vocal abstains",()=>{
 const scored=scorePlacedRecurringVocal(voice,passes,core,vocal());
 assert.equal(scored.status,"measured",JSON.stringify(scored.passFits));assert.equal(scored.semitones,-1);
 assert.ok(scored.passFits[0]!.matchedFrames<scored.passFits[0]!.stableFrames);
 const conflict=scorePlacedRecurringVocal(voice,passes,core,vocal(true));
 assert.equal(conflict.status,"unavailable");assert.equal(conflict.semitones,0);
});

test("direct-window fallback needs independent distinct-event partitions, never a long repeated F0",()=>{
 const noteAt=(ms:number)=>[0,2,4,7,9][Math.floor(ms/250)%5]!;
 const directBank={durationMs,hopMs:50,windows:Array.from({length:durationMs/50},(_,i)=>({atMs:i*50+25,chroma:chroma(noteAt(i*50+25))}))};
 const direct={summary:{...core.summary,method:"direct-source-windows" as const,periodBeats:0,heldOutNamed:0,heldOutAgreed:0,recurrenceCoverage:0},bassBank:directBank,melodyBank:directBank,
  chords:Array.from({length:durationMs/250},(_,i)=>({start:i*250,end:(i+1)*250,pcs:[[0,4,7],[-4,0,3],[-7,-3,0]][i%3]!.map(offset=>pc(noteAt(i*250)+offset))}))};
 const frames=vocal().map(f=>{const nearestMidiNote=60+noteAt(f.timestampMs%durationMs)+1;return {...f,nearestMidiNote,midiFloat:nearestMidiNote};});
 const scored=scorePlacedRecurringVocal(voice,passes,direct,frames);
 assert.equal(scored.status,"measured",JSON.stringify(scored.passFits));assert.equal(scored.semitones,-1);
 assert.equal(scorePlacedRecurringVocal(voice,passes,{...core,summary:{...core.summary,method:"direct-source-windows"}},vocal()).status,"unavailable");
 const changed=frames.map(f=>f.timestampMs>=68000&&f.timestampMs<74000?{...f,nearestMidiNote:f.nearestMidiNote!+2}:f);
 assert.equal(scorePlacedRecurringVocal(voice,passes,direct,changed).status,"unavailable");
});

import {measureNativeDirectChordCores} from "./native-recurring-harmony-source";
import type {NativeRolePcm} from "./native-lead-role-render";
test("a blank tempo grid does not suppress corroborated stationary tonal test windows; silent or mismatched bass abstains",()=>{
 const c={...lead,frames:48*S,beatGridMs:[],confidence:0,bpm:0};
 const bassPcm=new Float32Array(c.frames*2),otherPcm=new Float32Array(c.frames*2);
 // Stationary isolated calibration tones; test harmonic measurement, not music.
 for(let i=0;i<c.frames;i++){
  const t=i/S;
  const b=.3*Math.sin(2*Math.PI*65.406*t);
  const o=.2*(Math.sin(2*Math.PI*261.626*t)+Math.sin(2*Math.PI*329.628*t)+Math.sin(2*Math.PI*391.995*t));
  bassPcm[2*i]=bassPcm[2*i+1]=b;otherPcm[2*i]=otherPcm[2*i+1]=o;
 }
 const role=(r:"bass"|"other",pcm:Float32Array):NativeRolePcm=>({role:r,sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:c.stemChecksums[r]!,sampleRate:44100,pcm});
 const result=measureNativeDirectChordCores(c,role("bass",bassPcm),role("other",otherPcm));
 assert.ok(result);assert.equal(result.summary.method,"direct-source-windows");assert.equal(result.summary.periodBeats,0);
 assert.ok(result.chords.every(ch=>ch.pcs.includes(0)&&ch.pcs.includes(4)&&ch.pcs.includes(7)));
 assert.equal(measureNativeDirectChordCores(c,{...role("bass",bassPcm),sourceChecksumSha256:"x".repeat(64)},role("other",otherPcm)),null);
 bassPcm.fill(0);assert.equal(measureNativeDirectChordCores(c,role("bass",bassPcm),role("other",otherPcm)),null);
});
