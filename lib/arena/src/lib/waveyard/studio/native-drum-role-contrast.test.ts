import test from "node:test";
import assert from "node:assert/strict";
import {describeDrumRoleContrast,drumRoleContrastNotice,measureDrumRoleProfile,inspectNativeDrumRoleContrast,type DrumRoleProfile,type DrumRoleQuarter} from "./native-drum-role-contrast";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
const SR=44100;
const band=(n:number,active:number,gap:number,rmsDb=-22)=>({rmsDb,peakDb:-10,eventsPerBeat:n,activeFraction:active,gapP90Beats:gap});
const rich:DrumRoleQuarter={low:band(1,.2,1.5),body:band(1,.2,1.5,-30),high:band(2,.2,1.5,-33)};
const sparse:DrumRoleQuarter={low:band(.25,.07,6),body:band(1,.2,1.5,-30),high:band(1,.2,1.5,-33)};
const hollow:DrumRoleQuarter={low:band(.7,.25,1,-18),body:band(1,.2,1.5,-36),high:band(1,.2,1.5,-40)};
const profile=(full:DrumRoleQuarter,quarters=Array.from({length:4},()=>full)):DrumRoleProfile=>({bpm:120,frames:SR*60,full,quarters});
test("sustained strong acoustic contrast is distinct from a timing or separation verdict",()=>{
 const a=describeDrumRoleContrast(profile(rich),profile(sparse,[rich,sparse,sparse,sparse]));assert.equal(a.status,"sparse-low-impact");assert.equal(a.supportingQuarters,3);assert.match(drumRoleContrastNotice(a)!,/25%/);
 const b=describeDrumRoleContrast(profile(sparse,[rich,sparse,sparse,sparse]),profile(rich));assert.equal(b.status,"dense-low-impact");assert.equal(b.supportingQuarters,3);
 const c=describeDrumRoleContrast(profile(rich),profile(hollow));assert.equal(c.status,"different-drum-body");assert(c.bodyRelativeDeltaDb<=-6&&c.highRelativeDeltaDb<=-6);
});
test("one changed section and fader-only change do not trigger source texture warning",()=>{
 assert.equal(describeDrumRoleContrast(profile(rich),profile(sparse,[rich,rich,rich,sparse])).status,"no-strong-contrast");
 const quieter=Object.fromEntries(Object.entries(rich).map(([k,b])=>[k,{...b,rmsDb:b.rmsDb-6,peakDb:b.peakDb-6}])) as DrumRoleQuarter;
 const r=describeDrumRoleContrast(profile(rich),profile(quieter));assert.equal(r.status,"no-strong-contrast");assert.equal(drumRoleContrastNotice(r),null);
});
test("actual stereo impact measurement survives opposite polarity and detects repeated sparse low rhythm",()=>{
 const frames=SR*60,make=(period:number)=>{const pcm=new Float32Array(frames*2);for(let hit=0;hit<frames;hit+=Math.round(period*SR))for(let i=0;i<Math.min(SR*.10,frames-hit);i++){const f=.5*Math.sin(2*Math.PI*70*i/SR)*Math.exp(-i/(SR*.026));pcm[2*(hit+i)]=f;pcm[2*(hit+i)+1]=-f;}return pcm;};
 const a=measureDrumRoleProfile(make(.5),120),b=measureDrumRoleProfile(make(2),120);assert(a&&b);assert(a.full.low.peakDb>-35);assert(a.full.low.eventsPerBeat>.8);assert(b.full.low.eventsPerBeat<.35);
 assert.equal(describeDrumRoleContrast(a,b).status,"sparse-low-impact");
});
test("no warning for stale selected stem identity or unrelated role geometry",()=>{
 const c=(id:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="a"?"a":"b").repeat(64),sampleRate:44100,frames:SR*60,bpm:120,confidence:1,beatGridMs:Array.from({length:120},(_,i)=>i*500),stemChecksums:Object.fromEntries(["drums","vocals","bass","other"].map(role=>[role,(id==="a"?"c":"d").repeat(64)]))});
 const p=planNativeRoleClock({leadSourceId:"a",roleSourceIds:{vocals:"a",drums:"b",bass:"a",other:"a"},clocks:[c("a"),c("b")]});assert(p.ok);
 const a={sourceId:"a",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"c".repeat(64),role:"drums" as const,sampleRate:44100 as const,pcm:new Float32Array(4)};
 const b={...a,sourceId:"b",sourceChecksumSha256:"b".repeat(64),stemChecksumSha256:"e".repeat(64)};
 assert.equal(inspectNativeDrumRoleContrast(p.plan,a,b),null);
 assert.equal(measureDrumRoleProfile(new Float32Array(100),120),null);
});

test("independent body and high-band contrasts remain visible when the alternate bank restores just one",()=>{
 const dullBody={...rich,body:{...rich.body,rmsDb:-38}},dullHigh={...rich,high:{...rich.high,rmsDb:-42}};
 const b=describeDrumRoleContrast(profile(rich),profile(dullBody));assert.equal(b.status,"different-drum-body");assert.match(drumRoleContrastNotice(b)!,/8.0 dB less mid-low/);assert.doesNotMatch(drumRoleContrastNotice(b)!,/less high-frequency/);
 const h=describeDrumRoleContrast(profile(rich),profile(dullHigh));assert.equal(h.status,"different-drum-high");assert.match(drumRoleContrastNotice(h)!,/9.0 dB less high-frequency/);
 assert.equal(describeDrumRoleContrast(profile(rich),profile(dullBody,[rich,rich,dullBody,dullBody])).status,"no-strong-contrast");
});
