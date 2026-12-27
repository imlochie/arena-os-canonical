import {test} from "node:test";
import assert from "node:assert/strict";
import {measureAliasTimelinePulse,fitNativeMeterAlias} from "./native-meter-alias";
import type {NativeRoleClock} from "./native-lead-role-clock";
test("actual repeated source pulse maintains phase only at measured offsets",()=>{
 // Numeric onset envelope, no music generation or reconstructed source.
 const e={frameMs:10,envelope:Float32Array.from({length:997},(_,i)=>i%50===0?1:0)};
 const x=measureAliasTimelinePulse(e,[0],120,0,10000);
 const good=measureAliasTimelinePulse(e,[0,10000],120,10000,20000);
 const bad=measureAliasTimelinePulse(e,[0,10250],120,10250,20250);
 assert(x.strength>.45&&good.strength>.45&&bad.strength>.45);
 assert(Math.abs(x.phaseDegrees-good.phaseDegrees)<.01);
 assert(Math.abs(Math.abs(x.phaseDegrees-bad.phaseDegrees)-180)<.01);
});
test("meter alias is not a shortcut for an ordinary ratio or a missing verified source",()=>{
 const make=(id:string,bpm:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:"a".repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:44100*120,sampleRate:44100,bpm,confidence:.95,beatGridMs:Array.from({length:100},(_,i)=>i*60000/bpm)});
 const i={clocks:[make("A",120),make("B",123)],leadSourceId:"A",roleSourceIds:{vocals:"B",drums:"B",bass:"A",other:"A"},sources:[],selected:[]} as const;
 assert.equal(fitNativeMeterAlias(i),null);
 assert.equal(fitNativeMeterAlias({...i,clocks:[make("A",84.7),make("B",123)]}),null);
});
