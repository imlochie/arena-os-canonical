import test from "node:test";
import assert from "node:assert/strict";
import {fitNativeTonalOutroFade,verifyTonalOutroSources,verifyTonalOutroPreparedDrum} from "./native-tonal-outro";
import {nativeTonalOutroAutomation,validateNativeTonalOutroFade,nativeTonalOutroFadeGeometry} from "./native-tonal-outro-geometry";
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
function fittedFixture(){
 const n=10*SR,ratio=.9,prepared=Math.round(n*ratio),repeat=frames-prepared,sourceRepeat=Math.round(repeat/ratio);
 const roles=([ "vocals","drums","bass","other"] as const).map((role,i):NativeRolePlacement=>{
  const native=role==="vocals"||role==="drums",size=native?frames:n,output=native?frames:prepared;
  return {role,native,sourceId:native?"lead":"ensemble",sourceChecksumSha256:(native?"a":"b").repeat(64),stemChecksumSha256:String(i+1).repeat(64),preparedSourceFrames:size,preparedOutputFrames:output,pitchSemitones:0,durationRatio:native?1:ratio,entryFrame:0,
   passes:native?[{timelineStartFrame:0,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:frames,tempoMap:null}]:[
    {timelineStartFrame:0,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(n/44.1,prepared/44.1,ratio)!},
    {timelineStartFrame:prepared,durationFrames:repeat,sourceOffsetFrame:0,sourceDurationFrames:sourceRepeat,tempoMap:donorClipTempoMap(sourceRepeat/44.1,repeat/44.1,ratio)!}]};
 });
 const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:frames,masterBpm:100,roles,nativeMelodicGroupClock:{pitchChecks:{bass:{verified:true},other:{verified:true}}} as NativeRoleClockPlan["nativeMelodicGroupClock"]};
 const selected=roles.map((r,i):NativeRolePcm=>{
  const pcm=new Float32Array(r.preparedSourceFrames*2);
  for(let j=0;j<r.preparedSourceFrames;j++){const x=r.native&&j>=11*SR?0:.13*Math.sin(j*(i+1)*.018);pcm[j*2]=x;pcm[j*2+1]=x;}
  return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:SR,pcm};
 });
 return {plan,selected};
}
test("verified fitted ensemble fades only its partial reprise after the complete native voice and drums are silent",()=>{
 const {plan,selected}=fittedFixture(),f=fitNativeTonalOutroFade(plan,selected),p=f.nativeTonalOutroFade;
 assert(p&&p.version==="fitted-tonal-outro-fade-v1");assert.equal(p.startMs,12600);assert.equal(p.endMs,15000);
 assert.equal(p.preparedCutFrame,6*SR);assert.equal(p.sourceCutFrame,Math.round(6*SR/.9));assert.deepEqual(f.roles,plan.roles);
 assert(validateNativeTonalOutroFade(f));assert(verifyTonalOutroSources(f,selected));
 const before=renderNativeRoleStaticMaster(plan,selected),after=renderNativeRoleStaticMaster(f,selected);
 const start=Math.floor(p.startMs*44.1)*2;assert.equal(before.masterGain,after.masterGain);assert.deepEqual(before.pcm.subarray(0,start),after.pcm.subarray(0,start));
 const power=(x:Float32Array)=>x.reduce((s,v)=>s+v*v,0)/x.length;
 assert(power(after.pcm.subarray(-8820))<power(before.pcm.subarray(-8820))*.01);assert.equal(before.pcm.length,after.pcm.length);
 const forged={...p,tonalRoles:p.tonalRoles.map(x=>({...x,preparedAfter:{rmsDb:x.preparedAfter.rmsDb+1,peakDb:x.preparedAfter.peakDb+1}}))};
 assert.throws(()=>renderNativeRoleStaticMaster({...f,nativeTonalOutroFade:forged},selected),/no longer verifies/);
});
test("fitted outro refuses active final syllable or drum hit, unverified pair, mismatched source and nonaffine/unaligned repeat",()=>{
 const {plan,selected}=fittedFixture();
 for(const role of ["vocals","drums"]){
  const active=selected.map(s=>s.role===role?{...s,pcm:Float32Array.from(s.pcm,(x,i)=>i>=14.1*SR*2&&i<14.2*SR*2?.12:x)}:s);
  assert.equal(fitNativeTonalOutroFade(plan,active),plan);
 }
 const noProof={...plan,nativeMelodicGroupClock:undefined};assert.equal(fitNativeTonalOutroFade(noProof,selected),noProof);
 const shifted={...plan,roles:plan.roles.map(r=>r.role==="other"?{...r,passes:[r.passes[0]!,{...r.passes[1]!,sourceOffsetFrame:1}]}:r)};assert.equal(fitNativeTonalOutroFade(shifted,selected),shifted);
 assert.equal(fitNativeTonalOutroFade(plan,selected.map(s=>s.role==="bass"?{...s,stemChecksumSha256:"f".repeat(64)}:s)),plan);
});
function shortRepriseFixture(tailSeconds=.7){
 const {plan,selected}=fixture(),end=lead+Math.round(tailSeconds*SR);plan.durationFrames=end;
 for(const r of plan.roles){
  const s=selected.find(x=>x.role===r.role)!;
  if(r.role==="drums"){
   r.preparedSourceFrames=r.preparedOutputFrames=end;
   r.passes=[{timelineStartFrame:0,durationFrames:end,sourceOffsetFrame:0,sourceDurationFrames:end,tempoMap:donorClipTempoMap(end/44.1,end/44.1,1)!}];
   s.pcm=s.pcm.slice(0,end*2);s.pcm.fill(0,Math.round(8.8*SR)*2);
  }else{
   s.pcm.fill(0,Math.round(8.8*SR)*2);
   if(r.role!=="vocals")r.passes[1]={...r.passes[1]!,durationFrames:end-lead,sourceDurationFrames:end-lead};
  }
 }
 return {plan,selected};
}
test("short silent ending does not start a new audible tonal fragment; editable clip geometry is preserved",()=>{
 const {plan,selected}=shortRepriseFixture(),f=fitNativeTonalOutroFade(plan,selected),p=f.nativeTonalOutroFade;
 assert(p&&p.version==="quiet-short-tonal-reprise-v1");assert.equal(p.startMs,9000);assert.equal(p.endMs,10000);
 assert.deepEqual(f.roles,plan.roles);
 assert(validateNativeTonalOutroFade(f)&&verifyTonalOutroSources(f,selected));
 const before=renderNativeRoleStaticMaster(plan,selected),after=renderNativeRoleStaticMaster(f,selected);
 assert.deepEqual(before.pcm.subarray(0,9000*44.1*2),after.pcm.subarray(0,9000*44.1*2));
 assert.equal(before.pcm.length,after.pcm.length);
 assert(after.pcm.subarray(lead*2).every(x=>Math.abs(x)<1e-7));
 assert(before.pcm.subarray(lead*2).some(x=>Math.abs(x)>.05));
});
test("short reprise must remain if any source performance is active in the protected ending",()=>{
 for(const role of ["vocals","drums","bass","other"]){
  const {plan,selected}=shortRepriseFixture();
  selected.find(s=>s.role===role)!.pcm.fill(.1,Math.round(9.2*SR)*2,Math.round(9.25*SR)*2);
  assert.equal(fitNativeTonalOutroFade(plan,selected),plan);
 }
 const {plan,selected}=shortRepriseFixture(),f=fitNativeTonalOutroFade(plan,selected);
 assert(f.nativeTonalOutroFade?.version==="quiet-short-tonal-reprise-v1");
 assert(!validateNativeTonalOutroFade({...f,nativeTonalOutroFade:{...f.nativeTonalOutroFade,endMs:10001}}));
 const active=selected.map(s=>s.role==="drums"?{...s,pcm:Float32Array.from(s.pcm,(v,i)=>i>lead*2&&i<lead*2+8820?.03:v)}:s);
 assert.throws(()=>renderNativeRoleStaticMaster(f,active),/no longer matches/);
});
test("short reprise preserves independent incoming drum attenuation and refuses nonunity tonal faders",()=>{
 const {plan,selected}=shortRepriseFixture();
 plan.groupBalance={status:"applied",anchorSourceId:plan.leadSourceId,fittedRoles:["drums"],volume:{vocals:1,drums:.6,bass:1,other:1},appliedDifferenceDb:-4.44,reason:"test"} as NativeRoleClockPlan["groupBalance"];
 const f=fitNativeTonalOutroFade(plan,selected);assert(f.nativeTonalOutroFade?.version==="quiet-short-tonal-reprise-v1");
 assert.deepEqual(f.groupBalance,plan.groupBalance);
 const altered=structuredClone(plan);altered.groupBalance!.volume.bass=.8;
 assert.equal(fitNativeTonalOutroFade(altered,selected),altered);
});

test("a quiet completed ending covers only the existing uncovered tonal-reprise interval",()=>{
 const {plan,selected}=shortRepriseFixture(2.5);
 assert.equal(nativeTonalOutroFadeGeometry(plan),null);
 assert.equal(nativeTonalOutroFadeGeometry(plan,true),null);
 assert(nativeTonalOutroFadeGeometry(plan,true,true));
 const f=fitNativeTonalOutroFade(plan,selected),p=f.nativeTonalOutroFade;
 assert(p&&p.version==="quiet-completed-tonal-reprise-v2");
 assert.equal(p.startMs,9000);assert.equal(p.endMs,10000);
 assert.deepEqual(f.roles,plan.roles);assert.equal(f.durationFrames,plan.durationFrames);
 assert.deepEqual(f.groupBalance,plan.groupBalance);
 assert(validateNativeTonalOutroFade(f)&&verifyTonalOutroSources(f,selected));
 assert(verifyTonalOutroPreparedDrum(f,selected.find(x=>x.role==="drums")!.pcm));
 const before=renderNativeRoleStaticMaster(plan,selected),after=renderNativeRoleStaticMaster(f,selected);
 assert.equal(before.masterGain,after.masterGain);assert.equal(before.pcm.length,after.pcm.length);
 assert.deepEqual(before.pcm.subarray(0,9000*44.1*2),after.pcm.subarray(0,9000*44.1*2));
 assert(before.pcm.subarray(lead*2).some(x=>Math.abs(x)>.05));
 assert(after.pcm.subarray(lead*2).every(x=>Math.abs(x)<1e-7));
 assert(!validateNativeTonalOutroFade({...f,nativeTonalOutroFade:{...p,version:"quiet-short-tonal-reprise-v1"}}));
 const old=fitNativeTonalOutroFade(...(()=>{const x=shortRepriseFixture();return [x.plan,x.selected] as const;})());
 assert.equal(old.nativeTonalOutroFade?.version,"quiet-short-tonal-reprise-v1");
 assert(!validateNativeTonalOutroFade({...old,nativeTonalOutroFade:{...old.nativeTonalOutroFade!,version:"quiet-completed-tonal-reprise-v2"} as typeof p}));
 const longer=shortRepriseFixture(3.5);
 assert.equal(nativeTonalOutroFadeGeometry(longer.plan,true,true),null);
 assert.notEqual(fitNativeTonalOutroFade(longer.plan,longer.selected).nativeTonalOutroFade?.version,"quiet-completed-tonal-reprise-v2");
});
test("quiet completed reprise requires all native endings and entire donor source and prepared suffix",()=>{
 for(const [role,seconds] of [["vocals",9.3],["bass",9.3],["other",9.3],["drums",9.3],["drums",11.5]] as const){
  const {plan,selected}=shortRepriseFixture(2.5);
  selected.find(s=>s.role===role)!.pcm.fill(.1,Math.round(seconds*SR)*2,Math.round((seconds+.05)*SR)*2);
  assert.equal(fitNativeTonalOutroFade(plan,selected),plan);
 }
 const {plan,selected}=shortRepriseFixture(2.5),f=fitNativeTonalOutroFade(plan,selected),p=f.nativeTonalOutroFade;
 assert(p&&p.version==="quiet-completed-tonal-reprise-v2");
 const prepared=Float32Array.from(selected.find(s=>s.role==="drums")!.pcm);
 prepared.fill(.1,11.5*SR*2,Math.round(11.55*SR)*2);
 assert(!verifyTonalOutroPreparedDrum(f,prepared));
 assert(!validateNativeTonalOutroFade({...f,nativeTonalOutroFade:{...p,endMs:p.endMs+1}}));
 assert.equal(fitNativeTonalOutroFade(plan,selected.map(s=>s.role==="other"?{...s,stemChecksumSha256:"f".repeat(64)}:s)),plan);
 const quiet=selected.map(s=>s.role==="bass"||s.role==="other"?{...s,pcm:new Float32Array(s.pcm.length)}:s);
 assert.equal(fitNativeTonalOutroFade(plan,quiet),plan);
 plan.groupBalance={status:"applied",anchorSourceId:plan.leadSourceId,fittedRoles:["drums"],volume:{vocals:1,drums:.6,bass:1,other:1},appliedDifferenceDb:-4.44,reason:"test"} as NativeRoleClockPlan["groupBalance"];
 assert.equal(fitNativeTonalOutroFade(plan,selected).nativeTonalOutroFade?.version,"quiet-completed-tonal-reprise-v2");
 plan.groupBalance.volume.bass=.8;assert.equal(fitNativeTonalOutroFade(plan,selected),plan);
});
