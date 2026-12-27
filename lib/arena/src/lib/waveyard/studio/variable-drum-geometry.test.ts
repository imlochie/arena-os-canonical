import test from "node:test";
import assert from "node:assert/strict";
import {timeStretch,timeStretchMappedDrumAttacks} from "../elastic";
import {validVariableClockPoints,interpolateVariableClock,VARIABLE_DRUM_RENDER_MODE,variableClockRenderAccepted,type VariableClockRenderProof} from "./variable-drum-geometry";
import {createPersistedClipTempoMap,donorClipTempoMap,parsePersistedClipTempoMap} from "./local-tempo-map";
import {preparedRangeSourceBinding} from "./prepared-range-binding";
const SR=44100,sourceFrames=100*SR,preparedFrames=102*SR;
const points=Array.from({length:11},(_,i)=>({inputFrame:i*10*SR,outputFrame:i*102*SR/10|0}));
test("variable map has exact endpoints and strictly monotonic bounded local rates",()=>{
 assert(validVariableClockPoints(points,sourceFrames,preparedFrames));
 assert.equal(interpolateVariableClock(points,sourceFrames),preparedFrames);
 assert.equal(interpolateVariableClock(points,preparedFrames,true),sourceFrames);
 assert.equal(interpolateVariableClock(points,sourceFrames+1),null);
 assert(!validVariableClockPoints(points.slice(0,-1),sourceFrames,preparedFrames));
 assert(!validVariableClockPoints(points.map((p,i)=>i===2?{...p,outputFrame:points[1]!.outputFrame}:p),sourceFrames,preparedFrames));
});
test("the exact whole-source map is persisted, versioned, and range identity cannot silently reuse a different curve",()=>{
 const ratio=preparedFrames/sourceFrames,map=donorClipTempoMap(sourceFrames/44.1,preparedFrames/44.1,ratio)!;
 const persisted=createPersistedClipTempoMap({clipId:"c",remixTrackId:"r",stemAssetId:"s",sourceAssetId:"a",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),sourceOffsetMs:0,timelineStartMs:0,durationMs:preparedFrames/44.1,sessionTempoBpm:120,baseStretchRatio:ratio,map:{...map,uniformStretchRatio:ratio,preparedRole:{sourceFrames,preparedFrames,timelineStartFrame:0,clipFrames:preparedFrames,pitchSemitones:0,taper:true,renderMode:VARIABLE_DRUM_RENDER_MODE,warpPoints:points}}});
 assert(persisted);const restore=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(persisted)));assert.deepEqual(restore,persisted);
 const p=restore!.preparedRole!,changed=points.map((x,i)=>i===5?{...x,outputFrame:x.outputFrame+200}:x),alternate=parsePersistedClipTempoMap({...restore,preparedRole:{...p,warpPoints:changed}});assert(alternate);
 assert.notEqual(preparedRangeSourceBinding(restore!),preparedRangeSourceBinding(alternate));
 assert.equal(parsePersistedClipTempoMap({...restore,preparedRole:{...p,warpPoints:undefined}}),null);
 assert.equal(parsePersistedClipTempoMap({...restore,preparedRole:{...p,renderMode:undefined}}),null);
 assert.equal(parsePersistedClipTempoMap({...restore,preparedRole:{...p,pitchSemitones:2}}),null);
});
test("explicit mapped attack transform preserves actual mapped transient peaks without changing nominal map or length",()=>{
 const frames=3*SR,src=new Float32Array(frames*2),map=[{inputFrame:0,outputFrame:0},{inputFrame:SR,outputFrame:SR-600},{inputFrame:2*SR,outputFrame:2*SR+600},{inputFrame:frames,outputFrame:frames+1200}],ratio=(frames+1200)/frames;
 const onsets=[.35,.65,1.21,1.54,1.82,2.33,2.67].map(x=>Math.round(x*SR));
 for(const t of onsets)for(let i=0;i<700;i++){const v=.8*Math.exp(-i/85)*Math.cos(i*.17);src[(t+i)*2]=v;src[(t+i)*2+1]=v*.72;}
 const nominal=timeStretch(src,ratio,SR,map),candidate=timeStretchMappedDrumAttacks(src,ratio,SR,map);assert.equal(nominal.length,candidate.length);assert.equal(candidate.length,(frames+1200)*2);
 for(const t of onsets){const target=Math.round(interpolateVariableClock(map,t)!);let peak=0,at=0;for(let i=target-220;i<target+220;i++)if(Math.abs(candidate[i*2]!)>peak){peak=Math.abs(candidate[i*2]!);at=i;}assert(peak>.6);assert(Math.abs(at-target)<130);}
 assert.deepEqual(timeStretch(src,ratio,SR,map),nominal);
 assert.throws(()=>timeStretchMappedDrumAttacks(src,ratio,SR,[...map.slice(0,-1),{inputFrame:frames,outputFrame:frames+1}]),/Unbounded/);
});
test("heldout gate cannot promote poor coverage, weakened attacks or quiet/rest damage",()=>{
 const rows:VariableClockRenderProof["rows"]=[];
 for(const pass of [0,1])for(const band of ["all","middle","upper"])for(const div of [1,2])for(let i=0;i<(pass?4:10);i++)rows.push({sourceMidMs:30000+i*14000,pass,band,div,baselineMs:100,candidateMs:15,baselineStrength:.5,candidateStrength:.45,nativeStrength:.5,nativeOtherPhaseDegrees:180,candidateOtherPhaseDegrees:170,otherStrength:.4,rawDoubleErrorMs:div===2?10:null});
 const q={n:20,baselineP10:0,candidateP10:0,baselineP90Ms:2,candidateP90Ms:2,baselineLost:0,candidateLost:0,baselineOver:0,candidateOver:0};
 const p={rows,quietWindows:600,quietViolations:0,rejectedActiveWindows:0,sourceActiveWindows:14,activeLevelDeltaP90Db:.2,stereoDeltaP90:.02,attackQuarters:[q,q,q,q]};
 assert(variableClockRenderAccepted(p));assert(!variableClockRenderAccepted({...p,quietViolations:1}));assert(!variableClockRenderAccepted({...p,rejectedActiveWindows:1}));assert(!variableClockRenderAccepted({...p,attackQuarters:[q,q,q,{...q,candidateP10:-2}]}));assert(!variableClockRenderAccepted({...p,rows:p.rows.filter(x=>!x.pass)}));
});
