import test from "node:test";
import assert from "node:assert/strict";
import {fitNativeDeepBackingRestart,quietDeepBackingJoin,verifyDeepVocalRestartGap} from "./native-deep-backing-restart";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";

const mk=(id:string,durationMs:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="lead"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),other:"3".repeat(64),drums:"4".repeat(64),guitar:"5".repeat(64),piano:"6".repeat(64)},frames:Math.round(durationMs*44.1),sampleRate:44100,bpm:120,confidence:.95,beatGridMs:Array.from({length:Math.floor(durationMs/500)},(_,i)=>i*500)});
test("all five native lanes restart together only after independently quiet edges and both-half measured phase improvement",()=>{
 const lead=mk("lead",60400),donor=mk("donor",110000),clocks=[lead,donor];
 const p=planNativeRoleClock({leadSourceId:"lead",roleSourceIds:{vocals:"donor",bass:"lead",other:"lead",drums:"lead"},nativeDeepBacking:true,clocks,extendForCompleteDonor:true});assert(p.ok);
 const pcm=new Float32Array(lead.frames*2);
 pcm[44100*2]=.2; // non-musical test impulse well inside the existing source
 const vocalPcm=new Float32Array(donor.frames*2);
 const vocal=p.plan.roles.find(r=>r.role==="vocals")!;
 // An actual quiet pocket, between two active diagnostic transients.
 vocalPcm[44100*2]=.2;vocalPcm[(donor.frames-44100)*2]=.2;
 const selected:NativeRolePcm[]=p.plan.roles.map(r=>({...r,sampleRate:44100,pcm:r.native?pcm:vocalPcm}));
 const fitted=fitNativeDeepBackingRestart(p.plan,clocks,selected);
 assert(fitted.nativeBackingRestart);assert.equal(fitted.nativeBackingRestart.gapFrames,4410);
 assert.equal(fitted.durationFrames,p.plan.durationFrames);
 assert(verifyDeepVocalRestartGap(fitted,selected));
 const vocalSource=selected.find(s=>s.role==="vocals")!;
 assert.deepEqual(renderNativeRoleTrack(vocal,vocalSource,p.plan.durationFrames),renderNativeRoleTrack(fitted.roles.find(r=>r.role==="vocals")!,vocalSource,fitted.durationFrames));
 assert.deepEqual(fitted.roles.find(r=>r.role==="vocals"),p.plan.roles.find(r=>r.role==="vocals"));
 for(const r of fitted.roles.filter(r=>r.native)){
  assert.deepEqual(r.passes[0],p.plan.roles.find(x=>x.role===r.role)!.passes[0]);
  assert.equal(r.passes[1]!.timelineStartFrame,lead.frames+4410);
  assert.equal(r.passes[1]!.timelineStartFrame+r.passes[1]!.durationFrames,fitted.durationFrames);
 }
 const role=fitted.roles.find(r=>r.role==="bass")!,source=selected.find(s=>s.role==="bass")!;
 const rendered=renderNativeRoleTrack(role,source,fitted.durationFrames);
 assert.equal(rendered[44100*2],.20000000298023224);
 assert(rendered.subarray(lead.frames*2,(lead.frames+4410)*2).every(x=>x===0));
 assert.equal(rendered[(lead.frames+4410+44100)*2],rendered[44100*2]);
 const bad=selected.map(s=>s.role==="piano"?{...s,pcm:s.pcm.slice()}:s);
 bad.find(s=>s.role==="piano")!.pcm[0]=.02;
 assert.equal(fitNativeDeepBackingRestart(p.plan,clocks,bad),p.plan);
 assert.equal(fitNativeDeepBackingRestart(p.plan,clocks,selected.slice(1)),p.plan);
 // The original grid-only algorithm would insert this same gap even
 // under a donor attack. Opposite-polarity samples cannot hide the attack.
 const seamSource=Math.round((lead.frames-vocal.entryFrame+2000)/vocal.durationRatio);
 vocalPcm[seamSource*2]=.5;vocalPcm[seamSource*2+1]=-.5;
 assert.equal(fitNativeDeepBackingRestart(p.plan,clocks,selected),p.plan);
 assert(!verifyDeepVocalRestartGap(fitted,selected));
 vocalPcm[seamSource*2]=0;vocalPcm[seamSource*2+1]=0;
 assert.equal(fitNativeDeepBackingRestart(p.plan,clocks,selected.filter(s=>s.role!=="vocals")),p.plan);
 assert.equal(fitNativeDeepBackingRestart(p.plan,clocks,[...selected,vocalSource]),p.plan);
 assert.equal(fitNativeDeepBackingRestart(p.plan,clocks,selected.map(s=>s.role==="vocals"?{...s,stemChecksumSha256:"f".repeat(64)}:s)),p.plan);
 const late={...donor,beatGridMs:donor.beatGridMs.map(t=>t>=85000?t+100:t)};
 assert.equal(fitNativeDeepBackingRestart(p.plan,[lead,late],selected),p.plan);
});
test("a low average cannot conceal a transient in any selected edge",()=>{
 const pcm=new Float32Array(44100*2);
 assert(quietDeepBackingJoin(pcm));pcm[15]=.01;assert(!quietDeepBackingJoin(pcm));pcm[15]=0;pcm[pcm.length-1]=.01;assert(!quietDeepBackingJoin(pcm));
});
