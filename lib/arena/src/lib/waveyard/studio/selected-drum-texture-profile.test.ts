import test from "node:test";import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {setImmediate as yieldImmediate} from "node:timers/promises";
import {encodeWav16,decodeWav16} from "../mixer/synth";
import {measureDrumRoleProfile} from "./native-drum-role-contrast";
import {boundSelectedDrumTextureProfile,measureSelectedDrumTextureProfileWav,measureSelectedDrumTextureProfileWavCooperative,type SelectedDrumTextureBinding} from "./selected-drum-texture-profile";
const frames=45*44100,sr=44100;
const sha=(v:Uint8Array)=>createHash("sha256").update(v).digest("hex");
/** Deterministic generated acoustic diagnostics, not music or drum names. */
function generated(interval=.5,body=.1,high=.03){
 const s=new Float32Array(frames*2);
 for(let i=0;i<frames;i++){const at=i/sr%interval;if(at>=.12)continue;const envelope=Math.exp(-40*at),v=envelope*(.2*Math.sin(2*Math.PI*80*at)+body*Math.sin(2*Math.PI*260*at)+high*Math.sin(2*Math.PI*4500*at));
 s[2*i]=v;s[2*i+1]=-v;}
 return encodeWav16(s,sr);
}
const bind=(wav:Uint8Array):SelectedDrumTextureBinding=>({role:"drums",sourceId:"source-1",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:sha(wav),separationJobId:"job-1",engine:"mdx",bankModel:"stems_4",model:"kuielab_b_drums",modelVersion:"test-version",sampleRate:44100,channels:2,frames});
test("source texture uses exact same stereo detector in elapsed seconds, including anti-phase",()=>{
 const wav=generated(),e=measureSelectedDrumTextureProfileWav(bind(wav),wav);assert(e);
 const existing=measureDrumRoleProfile(decodeWav16(wav)!.samples,120)!;
 assert.equal(e.full.low.eventsPerSecond,existing.full.low.eventsPerBeat*2);assert.equal(e.full.low.gapP90Seconds,existing.full.low.gapP90Beats!/2);
 assert.equal(e.full.body.rmsDb,existing.full.body.rmsDb);assert.equal(e.full.high.activeFraction,existing.full.high.activeFraction);
 assert.equal(e.quarters.length,4);assert(e.full.low.eventsPerSecond>1);assert(!("bpm" in e));
 const contrastWav=generated(2,.01,.004),contrast=measureSelectedDrumTextureProfileWav(bind(contrastWav),contrastWav);assert(contrast);
 assert(contrast.full.low.eventsPerSecond<e.full.low.eventsPerSecond*.4);
 assert(contrast.full.body.rmsDb-contrast.full.low.rmsDb<e.full.body.rmsDb-e.full.low.rmsDb-10);
});
test("selected bank provenance and compact geometry are exact, malformed or stale evidence is unknown",()=>{
 const wav=generated(),b=bind(wav),p=measureSelectedDrumTextureProfileWav(b,wav)!;assert(p);
 for(const [k,value] of Object.entries({role:"bass",sourceId:"other",sourceChecksumSha256:"b".repeat(64),stemChecksumSha256:"c".repeat(64),separationJobId:"later",engine:"demucs",bankModel:"deep_4s",model:"different",modelVersion:"different",sampleRate:22050,channels:1,frames:frames+1,version:"other"}))assert.equal(boundSelectedDrumTextureProfile({...p,[k]:value},b),null,k);
 assert.deepEqual(boundSelectedDrumTextureProfile({...p,privateLeak:"no"},b),p);
 assert.equal(boundSelectedDrumTextureProfile({...p,quarters:[p.quarters[0]]},b),null);
 for(const value of [-.1,Infinity,NaN,10.2])assert.equal(boundSelectedDrumTextureProfile({...p,full:{...p.full,low:{...p.full.low,eventsPerSecond:value}}},b),null);
 for(const value of [-.1,Infinity,NaN,361,undefined])assert.equal(boundSelectedDrumTextureProfile({...p,full:{...p.full,low:{...p.full.low,gapP90Seconds:value}}},b),null);
 const legacy=JSON.parse(JSON.stringify(p)) as typeof p;for(const q of [legacy.full,...legacy.quarters])for(const band of [q.low,q.body,q.high])delete band.gapP90Seconds;
 assert.deepEqual(boundSelectedDrumTextureProfile(legacy,b),legacy);
 assert.equal(measureSelectedDrumTextureProfileWav({...b,frames:frames-1},wav),null);
 const bad=wav.slice();bad[36]=0;assert.equal(measureSelectedDrumTextureProfileWav(bind(bad),bad),null);
 const deep:SelectedDrumTextureBinding={...b,engine:"demucs",bankModel:"deep_4s",model:"deep_4s"};
 assert(measureSelectedDrumTextureProfileWav(deep,wav));assert.equal(boundSelectedDrumTextureProfile(p,deep),null);
});
test("silent/brief/long and insufficiently measured whole sources stay unknown",()=>{
 const silent=encodeWav16(new Float32Array(frames*2),44100);assert.equal(measureSelectedDrumTextureProfileWav(bind(silent),silent),null);
 const wav=generated(),b=bind(wav),p=measureSelectedDrumTextureProfileWav(b,wav)!;assert(p);
 const quiet={rmsDb:-180,peakDb:-180,eventsPerSecond:0,activeFraction:0};
 assert.equal(boundSelectedDrumTextureProfile({...p,quarters:[p.quarters[0],{low:quiet,body:quiet,high:quiet},{low:quiet,body:quiet,high:quiet},p.quarters[3]]},b),null);
 assert.equal(boundSelectedDrumTextureProfile({...p,frames:44*44100},{...b,frames:44*44100}),null);
 assert.equal(boundSelectedDrumTextureProfile({...p,frames:361*44100},{...b,frames:361*44100}),null);
});


test("cooperative exact stereo source profile equals sync for anti-phase and partial final hop",async()=>{
 const wav=generated(),binding=bind(wav),sync=measureSelectedDrumTextureProfileWav(binding,wav);assert(sync);
 let yields=0;
 const control={yieldControl:async()=>{yields++;await yieldImmediate();}};
 assert.deepEqual(await measureSelectedDrumTextureProfileWavCooperative(binding,wav,control),sync);
 assert.ok(yields>3*20,"full-length filter must yield within each band");
 // Preserve the original complete-hop policy even when canonical source has a
 // nonzero final fragment shorter than a 10ms analysis hop.
 const original=decodeWav16(wav)!.samples,partial=new Float32Array(original.length+123*2);partial.set(original);
 for(let i=original.length;i<partial.length;i+=2){partial[i]=.25;partial[i+1]=-.15;}
 const ext=encodeWav16(partial,sr),eb={...bind(ext),frames:frames+123};
 assert.deepEqual(await measureSelectedDrumTextureProfileWavCooperative(eb,ext,control),measureSelectedDrumTextureProfileWav(eb,ext));
});
test("cooperative malformed geometry never starts measurement and cancellation interrupts active filter",async()=>{
 const wav=generated(),binding=bind(wav);let yields=0;
 assert.equal(await measureSelectedDrumTextureProfileWavCooperative({...binding,frames:frames-1},wav,{yieldControl:async()=>{yields++;}}),null);
 assert.equal(yields,0);
 const pre=new AbortController();pre.abort();
 await assert.rejects(measureSelectedDrumTextureProfileWavCooperative(binding,wav,{signal:pre.signal,yieldControl:async()=>{yields++;}}),{name:"AbortError"});
 assert.equal(yields,0);
 const active=new AbortController();
 await assert.rejects(measureSelectedDrumTextureProfileWavCooperative(binding,wav,{signal:active.signal,yieldControl:async()=>{
  if(++yields===2)active.abort();await yieldImmediate();
 }}),{name:"AbortError"});
 assert.equal(yields,2,"cancel before additional filter chunks or publication");
});
