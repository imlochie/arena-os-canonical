import {test} from "node:test";import assert from "node:assert/strict";
import {pairedAttackQuarters,pairedAttackQuartersAccepted,measureFusedBassLevels,fusedBassLevelsAccepted,measuredFusedBassPitch,fusedBassPitchAccepted} from "./native-fused-bass-evidence";
test("paired source attack evidence recognizes aligned time and rejects a late drift or missing role",()=>{
 // Deterministic nonmusical novelty vector, not an audio fixture.
 const v=Float32Array.from({length:6400},(_,i)=>((i*73+i*i*31)%101===0?2:(i*37)%101===19?1:0));
 const e={values:v,frameMs:10,originMs:0};
 const q=pairedAttackQuarters({sourceBass:e,sourceDrums:e,preparedBass:e,preparedDrums:e,durationMs:60000,ratio:1});
 assert(pairedAttackQuartersAccepted(q));assert(q!.every(r=>r.p90RelativeMs===0));
 const lag=v.slice();for(let i=3000;i<lag.length;i++)lag[i]=v[i-7]!;
 const shifted=pairedAttackQuarters({sourceBass:e,sourceDrums:e,preparedBass:{...e,values:lag},preparedDrums:e,durationMs:60000,ratio:1});
 assert(!pairedAttackQuartersAccepted(shifted));
 const missing=pairedAttackQuarters({sourceBass:e,sourceDrums:e,preparedBass:{...e,values:new Float32Array(v.length)},preparedDrums:e,durationMs:60000,ratio:1});
 assert(!pairedAttackQuartersAccepted(missing));
});
test("pitch proof rejects a missed or wrongly shifted sustained source quarter",()=>{
 const notes=Array.from({length:64},(_,i)=>({startMs:i*1000,endMs:i*1000+800,midiNote:40+i%3}));
 const prepared=notes.map(n=>({...n,startMs:n.startMs*.95,endMs:n.endMs*.95,midiNote:n.midiNote+1}));
 assert(fusedBassPitchAccepted(measuredFusedBassPitch(notes,prepared,64000,.95,1)));
 assert(!fusedBassPitchAccepted(measuredFusedBassPitch(notes,prepared.filter((_,i)=>i<48),64000,.95,1)));
 assert(!fusedBassPitchAccepted(measuredFusedBassPitch(notes,prepared.map((n,i)=>i>=48?{...n,midiNote:n.midiNote+1}:n),64000,.95,1)));
});
test("level proof rejects attenuation of an active section or added quiet-rest energy",()=>{
 const n=44100*40,source=new Float32Array(n*2);
 for(let i=0;i<n;i++)if(i%88200<44100){source[2*i]=i%2?.16:-.16;source[2*i+1]=i%2?.12:-.12;}
 const q=measureFusedBassLevels(source,source,1);assert(fusedBassLevelsAccepted(q));
 const quieter=source.slice();for(let i=quieter.length*.75;i<quieter.length;i++)quieter[i]!*=.5;
 assert(!fusedBassLevelsAccepted(measureFusedBassLevels(source,quieter,1)));
 const leak=source.map((v,i)=>v===0?(i%2?.03:-.03):v);
 assert(!fusedBassLevelsAccepted(measureFusedBassLevels(source,leak,1)));
});
