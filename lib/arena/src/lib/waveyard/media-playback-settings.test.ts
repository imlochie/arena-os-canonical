import assert from "node:assert/strict";
import test from "node:test";
import {applyMediaPlaybackRate,setMediaPitchPreserving} from "./media-playback-settings.ts";
test("repeated mixer/ref updates never write unchanged native rate or pitch properties",()=>{
 let rate=1,pitch=false,rateWrites=0,pitchWrites=0;
 const element={
  get playbackRate(){return rate;},set playbackRate(v:number){rateWrites++;rate=v;},
  get preservesPitch(){return pitch;},set preservesPitch(v:boolean){pitchWrites++;pitch=v;}
 } as HTMLAudioElement;
 for(let i=0;i<100;i++)applyMediaPlaybackRate(element,1,false);
 assert.equal(rateWrites,0);assert.equal(pitchWrites,0);
 applyMediaPlaybackRate(element,.92,true);
 for(let i=0;i<100;i++)applyMediaPlaybackRate(element,.92,true);
 assert.equal(rateWrites,1);assert.equal(pitchWrites,1);
 applyMediaPlaybackRate(element,1,false);
 assert.equal(rateWrites,2);assert.equal(pitchWrites,2);
});
test("native prefixed pitch fallback still works and unsupported lock fails visibly",()=>{
 const prefixed={playbackRate:1,webkitPreservesPitch:false} as unknown as HTMLAudioElement;
 assert.equal(setMediaPitchPreserving(prefixed,true),true);
 assert.equal((prefixed as unknown as {webkitPreservesPitch:boolean}).webkitPreservesPitch,true);
 assert.throws(()=>applyMediaPlaybackRate({playbackRate:1} as HTMLAudioElement,1,true),/Pitch lock/);
});
