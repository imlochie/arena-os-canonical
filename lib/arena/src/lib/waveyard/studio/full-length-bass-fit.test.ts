import assert from "node:assert/strict";
import test from "node:test";
import {fitFullLengthBass} from "./full-length-bass-fit";
import {donorClipTempoMap} from "./local-tempo-map";
import {planMashup, renderMashupWithBus} from "./mashup";

const roots=[0,4,5,7,2,9,10,3];
const chords=roots.map((root,i)=>({startMs:2000*i,endMs:2000*(i+1),root,pitchClasses:[root,(root+(i%2?3:4))%12,(root+7)%12]}));
const notes=roots.map((root,i)=>({startMs:2000*i+100,endMs:2000*(i+1)-100,midiNote:36+root+1,confidence:1}));
const pass={timelineStartMs:0,sourceOffsetMs:0,durationMs:16000,map:donorClipTempoMap(16000,16000,1)!};
test("independent bass fit uses the actual placed chord timeline and finds a distinct correction",()=>{
 const result=fitFullLengthBass({notes,chords,passes:[pass],durationMs:16000});
 assert.equal(result.status,"measured");
 assert.equal(result.pitchSemitones,-1);
 assert.equal(result.scores[0]!.contradictionShare,0);
 const neutral=fitFullLengthBass({notes:notes.map(n=>({...n,midiNote:n.midiNote-1})),chords,passes:[pass],durationMs:16000});
 assert.equal(neutral.pitchSemitones,0);
});
test("bass evidence follows delayed source zero and the backing repeat; unknown chords abstain",()=>{
 const delayed={...pass,timelineStartMs:2000};
 const result=fitFullLengthBass({notes,chords:chords.map(c=>({...c,startMs:c.startMs+2000,endMs:c.endMs+2000})),passes:[delayed],durationMs:18000});
 assert.equal(result.pitchSemitones,-1);
 const repeated=fitFullLengthBass({notes,chords,passes:[pass,{...pass,timelineStartMs:16000}],durationMs:32000,backingLoopMs:16000});
 assert.equal(repeated.pitchSemitones,-1);
 assert.equal(repeated.scores[0]!.judgedMs,28800);
 const unknown=fitFullLengthBass({notes,chords:chords.map(c=>({...c,pitchClasses:[]})),passes:[pass],durationMs:16000});
 assert.equal(unknown.status,"unavailable");
 assert.equal(unknown.pitchSemitones,0);
});
test("bass correction is audible in the rendered bass only, while drums remain at their own pitch",()=>{
 const profile={bpm:120,bpmConfidence:1,musicalKey:"C major",keyConfidence:1,durationMs:4000,sections:[]};
 const planned=planMashup({...profile,role:"vocals"},{...profile,role:"instrumental"},{strategy:"full-length",jointTempo:false});
 assert.ok(planned.ok);
 const plan={...planned.plan,segments:[{...planned.plan.segments[0]!,mashupStartMs:0,mashupEndMs:4000}],durationMs:4000};
 const rate=8000;
 const stem=(hz:number,ch:number)=>{const v=new Float32Array(rate*4*2);for(let n=0;n<rate*4;n++)v[n*2+ch]=.15*Math.sin(2*Math.PI*hz*n/rate);return v;};
 const input={sampleRate:rate,vocals:new Float32Array(rate*4*2),bed:new Float32Array(rate*4*2),stems:new Map([["donor_bass",stem(110,0)],["donor_drums",stem(220,1)]]),layerStemTypes:["bass","drums"],mix:{limit:false,matchVocalLoudness:false}};
 const before=renderMashupWithBus(plan,input).pcm;
 const after=renderMashupWithBus({...plan,donorBassFit:{status:"measured",pitchSemitones:2,reason:"test",scores:[]}},input).pcm;
 const hz=(samples:Float32Array,ch:number)=>{let count=0;for(let i=rate;i<rate*3;i++)if(samples[2*i+ch]>0&&samples[2*(i-1)+ch]<=0)count++;return count/2;};
 assert.ok(Math.abs(hz(before,0)-110)<3);
 assert.ok(Math.abs(hz(after,0)-123.47)<4);
 assert.ok(Math.abs(hz(after,1)-220)<3);
 for(let i=1;i<after.length;i+=2)assert.equal(after[i],before[i]);
});

test("strong measured spectral corroboration covers ambiguous chord windows without guessing names",()=>{
 const sparse=chords.map((c,i)=>[0,1,4].includes(i)?c:{...c,pitchClasses:[]});
 const salience=chords.map(c=>({startMs:c.startMs,endMs:c.endMs,relativeChroma:Array.from({length:12},(_,p)=>p===c.root?1:.05)}));
 const common={notes,chords:sparse,passes:[pass,{...pass,timelineStartMs:16000}],durationMs:32000,backingLoopMs:16000};
 const without=fitFullLengthBass(common);
 assert.equal(without.status,"unavailable");
 const withSalience=fitFullLengthBass({...common,salience});
 assert.equal(withSalience.pitchSemitones,-1);
 assert.ok(withSalience.salienceScores!.length>0);
 const ambiguous=salience.map(w=>({...w,relativeChroma:w.relativeChroma.map(()=>1)}));
 assert.equal(fitFullLengthBass({...common,salience:ambiguous}).pitchSemitones,0);
});
