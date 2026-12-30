import test from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {proposeNativeDrumLeadIn} from "./native-drum-lead-in";
import {validNativeDrumLeadIn,nativeRhythmIntroLanes} from "./native-rhythm-intro-geometry";
import {renderNativeRoleStaticMaster,renderNativeRoleMix,type NativeRolePcm} from "./native-lead-role-render";
const sr=44100,frames=45*sr,h=(s:string)=>s.repeat(64);
const make=()=>{
 const clock=(id:string,sha:string,drum:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:h(sha),stemChecksums:{drums:h(drum),bass:h("3"),other:h("4"),vocals:h("5")},sampleRate:44100,frames,bpm:120,confidence:.9,beatGridMs:Array.from({length:90},(_,i)=>i*500)});
 const a=clock("a","a","1"),b=clock("b","b","2");
 const p=planNativeRoleClock({leadSourceId:"a",roleSourceIds:{vocals:"a",bass:"a",other:"a",drums:"b"},clocks:[a,b]});assert(p.ok);
 const stem=(role:NativeRolePcm["role"],clock:NativeRoleClock,pcm:Float32Array):NativeRolePcm=>({role,sourceId:clock.sourceId,sourceChecksumSha256:clock.sourceChecksumSha256,stemChecksumSha256:clock.stemChecksums[role]!,sampleRate:44100,pcm});
 const source=new Float32Array(frames*2),donor=new Float32Array(frames*2),silence=new Float32Array(frames*2);
 // Isolated deterministic signal for regression, not a composition.
 for(let i=0;i<frames;i++){const x=.08*Math.sin(2*Math.PI*113*i/sr);source[2*i]=source[2*i+1]=x;if(i>=20*sr)donor[2*i]=donor[2*i+1]=.07*Math.sin(2*Math.PI*211*i/sr);}
 const native=stem("drums",a,source),incoming=stem("drums",b,donor);
 return {plan:p.plan,native,incoming,stems:[stem("vocals",a,silence),stem("bass",a,silence),stem("other",a,silence),incoming]};
};
test("explicit drum lead-in is bound to the actual sustained quiet entrance, not the discarded role or donor gain",()=>{
 const f=make(),proof=proposeNativeDrumLeadIn(f.plan,f.native,f.incoming);assert(proof);
 const lane=proof.lanes[0]!;assert.equal(lane.cutoffMs,20000);assert.equal(lane.role,"drums");
 const p={...f.plan,nativeDrumLeadIn:proof};assert(validNativeDrumLeadIn(p));assert.deepEqual(nativeRhythmIntroLanes(p),[lane]);
 assert.deepEqual(p.roles,f.plan.roles);
 assert(!validNativeDrumLeadIn({...p,nativeDrumLeadIn:{...proof,lanes:[{...lane,cutoffMs:21000}]}}));
 assert(!validNativeDrumLeadIn({...p,roles:p.roles.map(r=>r.role==="drums"?{...r,stemChecksumSha256:h("d")}:r)}));
 assert(!validNativeDrumLeadIn({...p,roles:p.roles.map(r=>r.role==="bass"?{...r,entryFrame:1}:r)}));
 assert(!validNativeDrumLeadIn({...p,nativeDrumLeadIn:{...proof,lanes:[{...lane,firstSustainedMs:null}]}}));
 assert.throws(()=>renderNativeRoleMix(p,[...f.stems,f.native]),/exact static renderer/);
 const ordinary=renderNativeRoleStaticMaster(f.plan,f.stems),supported=renderNativeRoleStaticMaster(p,[...f.stems,f.native]);
 assert(supported.pcm.slice(0,sr*2).some(x=>Math.abs(x)>.01));assert(ordinary.pcm.slice(0,sr*2).every(x=>x===0));
 for(let i=lane.cutoffFrames*2;i<ordinary.pcm.length;i+=691)assert(Math.abs(ordinary.pcm[i]!/ordinary.masterGain-supported.pcm[i]!/supported.masterGain)<1e-7);
 assert.throws(()=>renderNativeRoleStaticMaster(p,f.stems),/source is unavailable/);
});
test("no native support may obscure an early donor transient, or use an unrelated source identity",()=>{
 const f=make();f.incoming.pcm[2*sr*3]=.8;
 assert.equal(proposeNativeDrumLeadIn(f.plan,f.native,f.incoming),null);
 assert.equal(proposeNativeDrumLeadIn(f.plan,{...f.native,sourceChecksumSha256:h("f")},f.incoming),null);
});
