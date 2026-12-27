import test from 'node:test';import assert from 'node:assert/strict';import {corroborateNativeGroupVocal,measureNativeGroupVocalRelationship} from './native-group-vocal-harmony.ts';
function fixture(lateWrong=false){
 const duration=80000,nativeBass=[],donorBass=[],nativeVocal=[];for(let i=0;i<80;i++){const t=i*1000,note=36+([0,2,7,5][i%4]!);
  nativeBass.push({startMs:t,endMs:t+900,midiNote:note,confidence:1});
  donorBass.push({startMs:t,endMs:t+900,midiNote:note+(lateWrong&&i>=40?3:1),confidence:1});
  for(let j=0;j<20;j++)nativeVocal.push({timestampMs:t+20+j*40,nearestMidiNote:note+12+[0,4,7][j%3]!,confidence:1,voiced:true});}
 return {candidate:-1,namedWinner:-1,spectralWinner:-1,nativeDurationMs:duration,durationRatio:1,entryMs:0,nativeBass,donorBass,nativeVocal};
}
test('independent retained-vocal and original-bass evidence across quarters',()=>{assert.equal(corroborateNativeGroupVocal(fixture())?.accepted,true)});
test('late harmony contradiction fails despite agreeing first half',()=>{assert.equal(corroborateNativeGroupVocal(fixture(true))?.accepted,false)});
test('no named/spectral agreement cannot authorize a pitch',()=>{assert.equal(corroborateNativeGroupVocal({...fixture(),spectralWinner:1}),null)});
test('insufficient voicing in held-out quarter abstains',()=>{const f=fixture();assert.equal(corroborateNativeGroupVocal({...f,nativeVocal:f.nativeVocal.filter(v=>v.timestampMs<60000)})?.accepted,false)});
test('no valid independent original bass refuses',()=>{assert.equal(corroborateNativeGroupVocal({...fixture(),nativeBass:[]}),null)});

test('retained singer evidence can explain a disagreement without authorizing its pitch',()=>{const f=fixture();assert.equal(measureNativeGroupVocalRelationship(f)?.accepted,true);assert.equal(corroborateNativeGroupVocal({...f,namedWinner:-3}),null);});
