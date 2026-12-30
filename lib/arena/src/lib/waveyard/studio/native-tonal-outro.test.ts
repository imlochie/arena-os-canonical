import test from "node:test";
import assert from "node:assert/strict";
import {fitNativeTonalOutroFade,verifyTonalOutroSources,verifyTonalOutroPreparedDrum} from "./native-tonal-outro";
import {nativeTonalOutroAutomation,validateNativeTonalOutroFade} from "./native-tonal-outro-geometry";
import {renderNativeRoleStaticMaster, type NativeRolePcm} from "./native-lead-role-render";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
const SR=44100,lead=10*SR,tail=5*SR,frames=lead+tail;
function fixture(){
 const first={timelineStartFrame:0,durationFrames:lead,sourceOffsetFrame:0,sourceDurationFrames:lead,tempoMap:null};
 const repeat={timelineStartFrame:lead,durationFrames:tail,sourceOffsetFrame:0,sourceDurationFrames:tail,tempoMap:null};
 const roles=(["vocals","drums","bass","other"] as const).map((role,i):NativeRolePlacement=>{
  const native=role!=="drums",n=native?lead:frames;
  return {role,native,sourceId:native?"lead":"drum",sourceChecksumSha256:(native?"a":"b").repeat(64),stemChecksumSha256:String(i+1).repeat(64),preparedSourceFrames:n,preparedOutputFrames:n,pitchSemitones:0,durationRatio:1,entryFrame:0,
   passes:native?(role==="vocals"?[first]:[first,repeat]):[{timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap:donorClipTempoMap(frames/44.1,frames/44.1,1)!}]};
 });
 const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:frames,masterBpm:100,roles};
 const selected:NativeRolePcm[]=roles.map((r,i)=>{
  const pcm=new Float32Array(r.preparedSourceFrames*2);
  for(let j=0;j<r.preparedSourceFrames;j++){
   const x=r.role==="drums"&&j>=11*SR?0:r.role==="vocals"&&j>=9*SR?0:.12*Math.sin(j*(i+1)*.018);
   pcm[2*j]=x;pcm[2*j+1]=x;
  }
  return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:SR,pcm};
 });
 return {plan,selected};
}
test("complete quiet donor allows bounded editable tonal fade without moving any source pass",()=>{
 const {plan,selected}=fixture();
 const fitted=fitNativeTonalOutroFade(plan,selected);
 const proof=fitted.nativeTonalOutroFade;assert(proof);assert.equal(proof.startMs,12600);assert.equal(proof.endMs,15000);
 assert.deepEqual(fitted.roles,plan.roles);assert.equal(fitted.durationFrames,plan.durationFrames);
 assert(validateNativeTonalOutroFade(fitted));assert(verifyTonalOutroSources(fitted,selected));assert(verifyTonalOutroPreparedDrum(fitted,selected[1]!.pcm));
 assert.deepEqual(nativeTonalOutroAutomation(proof),[{timelineMs:12600,value:1},{timelineMs:15000,value:0}]);
 const before=renderNativeRoleStaticMaster(plan,selected),after=renderNativeRoleStaticMaster(fitted,selected);
 const start=Math.floor(proof.startMs*44.1)*2;assert.equal(before.masterGain,after.masterGain);
 assert.deepEqual(before.pcm.subarray(0,start),after.pcm.subarray(0,start));
 const power=(x:Float32Array)=>x.reduce((s,v)=>s+v*v,0)/x.length;
 assert(power(after.pcm.subarray(-8820))<power(before.pcm.subarray(-8820))*.01);
 assert.equal(after.pcm.length,before.pcm.length);
});
test("active donor fill, natural tonal silence, wrong source, nonaffine or forged evidence abstains",()=>{
 const {plan,selected}=fixture(),f=fitNativeTonalOutroFade(plan,selected);assert(f.nativeTonalOutroFade);
 const active=selected.map(s=>s.role==="drums"?{...s,pcm:Float32Array.from(s.pcm,(x,i)=>i>=14*SR*2&&i<14.1*SR*2?.15:x)}:s);
 assert.equal(fitNativeTonalOutroFade(plan,active),plan);
 const oneSilent=selected.map(s=>s.role==="bass"?{...s,pcm:Float32Array.from(s.pcm,(x,i)=>Math.abs(i/2-tail)<4410?0:x)}:s);
 assert.ok(fitNativeTonalOutroFade(plan,oneSilent).nativeTonalOutroFade,"one active retained tonal lane is enough to prove an audible cut");
 const silent=oneSilent.map(s=>s.role==="other"?{...s,pcm:Float32Array.from(s.pcm,(x,i)=>Math.abs(i/2-tail)<4410?0:x)}:s);
 assert.equal(fitNativeTonalOutroFade(plan,silent),plan);
 assert.equal(fitNativeTonalOutroFade(plan,selected.map(s=>s.role==="other"?{...s,stemChecksumSha256:"f".repeat(64)}:s)),plan);
 assert(!validateNativeTonalOutroFade({...f,nativeTonalOutroFade:{...f.nativeTonalOutroFade,startMs:12599}}));
 assert.throws(()=>renderNativeRoleStaticMaster(f,active),/no longer matches/);
});
