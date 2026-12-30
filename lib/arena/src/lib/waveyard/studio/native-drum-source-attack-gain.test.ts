import test from "node:test";
import assert from "node:assert/strict";
import {DRUM_SOURCE_ATTACK_GAIN_MODE,restoreDrumSourceAttackGain,drumSourceAttackGainAccepted} from "./native-drum-source-attack-gain";
import {createPersistedClipTempoMap,parsePersistedClipTempoMap,donorClipTempoMap,prepareWholeRoleSource} from "./local-tempo-map";
const SR=44100,sourceFrames=48*SR,ratio=1.1,preparedFrames=Math.round(sourceFrames*ratio);
test("source-owned linked stereo attacks preserve positions, quiet gaps, and untouched input",()=>{
 const s=new Float32Array(sourceFrames*2),b=new Float32Array(preparedFrames*2);
 // Isolated source events with verified existing but weaker mapped output.
 // No music or recorded samples are needed for this deterministic unit test.
 for(let i=30;i<sourceFrames/88-30;i+=250){const a=i*88+44,c=Math.round(i*ratio)*88+44;s[a*2]=.2;s[a*2+1]=-.16;b[c*2]=.15;b[c*2+1]=-.12;}
 const r=restoreDrumSourceAttackGain(s,b,ratio)!;assert(r);assert(drumSourceAttackGainAccepted(r.evidence));
 assert.equal(r.pcm.length,b.length);
 let corrected=0;for(let j=0;j<b.length;j+=2){if(b[j]===0){assert.equal(r.pcm[j],0);assert.equal(r.pcm[j+1],0);}else{assert(r.pcm[j]!>b[j]!);assert(Math.abs(r.pcm[j+1]!/r.pcm[j]!+.8)<1e-6);assert.equal(b[j],Math.fround(.15));corrected++;}}
 assert.equal(corrected,r.evidence.changes);
 const silent=new Float32Array(preparedFrames*2),missing=restoreDrumSourceAttackGain(s,silent,ratio)!;
 assert.equal(missing.evidence.changes,0);assert(!drumSourceAttackGainAccepted(missing.evidence));assert(missing.pcm.every(x=>x===0));
 assert.equal(restoreDrumSourceAttackGain(s,b,1),null);
});
test("new mode is explicit and persisted with an exact eligible source span",()=>{
 const nativeMap=donorClipTempoMap(sourceFrames/44.1,preparedFrames/44.1,ratio)!;
 const map=createPersistedClipTempoMap({clipId:"clip",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:"source",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:0,durationMs:Math.round(preparedFrames/44.1),sessionTempoBpm:90,baseStretchRatio:ratio,map:{...nativeMap,uniformStretchRatio:ratio,preparedRole:{sourceFrames,preparedFrames,timelineStartFrame:0,clipFrames:preparedFrames,pitchSemitones:0,taper:true,renderMode:DRUM_SOURCE_ATTACK_GAIN_MODE}}});
 assert(map);assert.deepEqual(parsePersistedClipTempoMap(JSON.parse(JSON.stringify(map))),map);
 assert.equal(parsePersistedClipTempoMap({...map,preparedRole:{...map.preparedRole,pitchSemitones:1}}),null);
 assert.equal(parsePersistedClipTempoMap({...map,preparedRole:{...map.preparedRole,renderMode:"unverified-unknown"}}),null);
 assert.throws(()=>prepareWholeRoleSource(new Float32Array(20),ratio,0,DRUM_SOURCE_ATTACK_GAIN_MODE),/Source attack gain/);
});
