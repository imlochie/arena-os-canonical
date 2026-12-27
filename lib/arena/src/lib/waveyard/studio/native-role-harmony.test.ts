import assert from "node:assert/strict";
import test from "node:test";
import {nativeBassCorroboration} from "./native-role-harmony";
import type {FullLengthBassFit} from "./full-length-bass-fit";
const notes=(shift:number)=>Array.from({length:32},(_,i)=>({
 startMs:i*1500,endMs:i*1500+1000,midiNote:[36,39,43,46][i%4]!+shift,frequencyHz:80,confidence:.95
}));
const fit:FullLengthBassFit={status:"unavailable",pitchSemitones:0,reason:"Named coverage incomplete",scores:[
 {pitchSemitones:0,contradictionShare:.82,supportShare:.1,judgedMs:18000,examinedMs:30000,distinctPitches:4,bedChordChanges:5},
 {pitchSemitones:-1,contradictionShare:.23,supportShare:.7,judgedMs:18000,examinedMs:30000,distinctPitches:4,bedChordChanges:5},
 ],salienceScores:[
 {pitchSemitones:-1,first:.55,second:.60,mean:.575,coveredMs:29000,firstMs:14500,secondMs:14500},
 {pitchSemitones:0,first:.20,second:.18,mean:.19,coveredMs:29000,firstMs:14500,secondMs:14500},
 ]};
test("native bass pitch needs independent collection evidence across both halves",()=>{
 const n=notes(0),d=notes(1);
 assert.equal(nativeBassCorroboration(fit,n,d,48000,48000)?.pitchSemitones,-1);
 assert.equal(nativeBassCorroboration(fit,n,n,48000,48000),null);
 assert.equal(nativeBassCorroboration({...fit,salienceScores:[{...fit.salienceScores![0]!,second:.25},fit.salienceScores![1]!]},n,d,48000,48000),null);
 assert.equal(nativeBassCorroboration({...fit,scores:[fit.scores[0]!,{...fit.scores[1]!,contradictionShare:.48}]},n,d,48000,48000),null);
 assert.equal(nativeBassCorroboration(fit,n.slice(0,8),d,48000,48000),null);
});

import {placeNativeEvidence} from "./native-role-harmony";
import type {NativeRolePlacement} from "./native-lead-role-clock";
test("native note evidence repeats only the saved backing prefix and never invents a vocal repeat",()=>{
 const pass=(t:number,n:number)=>({timelineStartFrame:t,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});
 const placement:NativeRolePlacement={role:"other",sourceId:"A",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),preparedSourceFrames:44100*10,preparedOutputFrames:44100*10,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,44100*10),pass(44100*10,44100*4)]};
 const notes=[{startMs:1000,endMs:1500,midiNote:50},{startMs:3000,endMs:5000,midiNote:53},{startMs:6000,endMs:9000,midiNote:55}];
 assert.deepEqual(placeNativeEvidence(notes,placement),[...notes,{startMs:11000,endMs:11500,midiNote:50},{startMs:13000,endMs:14000,midiNote:53}]);
 assert.deepEqual(placeNativeEvidence(notes,{...placement,role:"vocals",passes:[placement.passes[0]!]}),notes);
});
