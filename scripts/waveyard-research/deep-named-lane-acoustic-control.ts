// Optional offline DSP negative control. Uses generated oscillator packets,
// no recordings, no saved music, no output audio or external calls.
import assert from "node:assert/strict";
import {fitNativeDeepVocalHarmony} from "../../lib/arena/src/lib/waveyard/studio/native-deep-vocal-harmony";
import {planNativeRoleClock,type NativeRoleClock} from "../../lib/arena/src/lib/waveyard/studio/native-lead-role-clock";
import type {NativeRolePcm} from "../../lib/arena/src/lib/waveyard/studio/native-lead-role-render";
const block=88200,blocks=112,frames=block*blocks;
const mk=(id:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="lead"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),other:"3".repeat(64),drums:"4".repeat(64),guitar:"5".repeat(64),piano:"6".repeat(64)},frames,sampleRate:44100,bpm:120,confidence:.95,beatGridMs:Array.from({length:blocks*4},(_,i)=>i*500)});
const p=planNativeRoleClock({leadSourceId:"lead",roleSourceIds:{vocals:"donor",bass:"lead",other:"lead",drums:"lead"},nativeDeepBacking:true,clocks:[mk("lead"),mk("donor")],extendForCompleteDonor:true});
assert(p.ok);
const seq=[48,50,53,49,55,51,54,52,56,59,57,58];
const synth=(role:string)=>{
 const a=new Float32Array(frames*2);
 if(role==="other"||role==="drums")return a;
 for(let b=0;b<blocks;b++){
  const n=seq[(b*7+Math.floor(b/13))%seq.length]!,r=n+3;
  const a1=b%2?r-4:r+4,a2=b%2?r+3:r+7;
  const partials=role==="vocals"?[[n,.2],[n+12,.045]]:role==="bass"?[[r-24,.2]]:role==="guitar"?[[r,.19],[a1,.14],[a2,.13]]:[[r+12,.19],[a1,.13],[a2,.14]];
  const waves=partials.map(([note,amp])=>[2*Math.PI*440*2**((note!-69)/12)/44100,amp]);
  for(let i=0;i<block;i++){
   const g=Math.min(1,i/4410,(block-1-i)/4410);
   let x=0;for(const [f,amp] of waves)x+=amp!*Math.sin(f!*i);
   const at=(b*block+i)*2;a[at]=a[at+1]=x*g;
  }
 }
 return a;
};
const selected:NativeRolePcm[]=p.plan.roles.map(r=>({...r,sampleRate:44100,pcm:synth(r.role)}));
const result=fitNativeDeepVocalHarmony(p.plan,selected);
assert.equal(result.harmony.status,"unavailable");
assert.equal(result.harmony.pitchSemitones,0);
assert(result.harmony.stableFrames>=120);
assert.deepEqual(result.plan.roles,p.plan.roles);
assert(result.harmony.backingCoverage?.every(q=>q.matched===0&&(q.namedMatched??0)>=40));
console.log(JSON.stringify({status:result.harmony.status,pitch:result.harmony.pitchSemitones,reason:result.harmony.reason,stableFrames:result.harmony.stableFrames,backingCoverage:result.harmony.backingCoverage},null,2));
