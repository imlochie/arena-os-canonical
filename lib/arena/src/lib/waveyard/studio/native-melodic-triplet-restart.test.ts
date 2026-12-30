import test from "node:test";
import assert from "node:assert/strict";
import {coalesceTripletGroupSeam,fitNativeTripletMelodicRestart,nativeTripletMelodicGroupGrid,validateNativeTripletMelodicRestart} from "./native-melodic-triplet-restart";
import {validateNativeMelodicRestartPlan} from "./native-melodic-restart";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";

const RATE=44100,leadFrames=RATE*92,donorFrames=RATE*134;
const source="a".repeat(64),donorHash="b".repeat(64),drumHash="c".repeat(64);
const leadGrid=Array.from({length:138},(_,i)=>i*60000/90+Math.sin(i*.37)*3);
const donorGrid=Array.from({length:Math.floor(134*133.5/60)},(_,i)=>i*60000/133.5);
const lead:NativeRoleClock={sourceId:"lead",sourceChecksumSha256:source,stemChecksums:{vocals:"d".repeat(64),drums:drumHash,bass:"e".repeat(64),other:"f".repeat(64)},frames:leadFrames,sampleRate:44100,bpm:90,confidence:1,beatGridMs:leadGrid};
const donor:NativeRoleClock={sourceId:"incoming",sourceChecksumSha256:donorHash,stemChecksums:{vocals:"0".repeat(64),drums:"1".repeat(64),bass:"2".repeat(64),other:"3".repeat(64)},frames:donorFrames,sampleRate:44100,bpm:133.5,confidence:1,beatGridMs:donorGrid};
const witness=(periodMs:number)=>({periodMs,windows:4,first:.45,second:.45,firstSupport:1,secondSupport:1});
const crossPulse={leadBeats:2 as const,donorBeats:3 as const,durationRatio:2*donor.bpm/(3*lead.bpm),lead:witness(2*60000/lead.bpm),donor:witness(3*60000/donor.bpm)};
const proposal=planNativeRoleClock({leadSourceId:lead.sourceId,clocks:[lead,donor],roleSourceIds:{vocals:lead.sourceId,drums:lead.sourceId,bass:donor.sourceId,other:donor.sourceId},extendForCompleteDonor:true,crossPulse});
assert(proposal.ok);
const pulse=(sub:number,frequencies:number[],lateShift=0)=>{
 const pcm=new Float32Array(leadFrames*2);
 for(let k=0;k<leadGrid.length-1;k++)for(let q=0;q<sub;q++){
  const t=(leadGrid[k]!+(leadGrid[k+1]!-leadGrid[k]!)*q/sub)/1000+(k>leadGrid.length/2?lateShift:0);
  if(t<.3||t>91.6)continue;
  const at=Math.round(t*RATE);
  for(let j=0;j<Math.round(.065*RATE)&&at+j<leadFrames;j++){
   const x=j/RATE,env=Math.sin(Math.PI*Math.min(x/.004,1)/2)*Math.exp(-40*x);
   const val=.4*env*frequencies.reduce((sum,f)=>sum+Math.sin(2*Math.PI*f*x),0)/frequencies.length;
   pcm[(at+j)*2]+=val;pcm[(at+j)*2+1]+=val;
  }
 }
 return pcm;
};
const role=(pcm:Float32Array):NativeRolePcm=>({sourceId:lead.sourceId,sourceChecksumSha256:source,stemChecksumSha256:drumHash,role:"drums",sampleRate:44100,pcm});
const drum=pulse(3,[90,3100]),original=pulse(3,[100,3300]);
const input={plan:proposal.plan,clocks:[lead,donor],nativeDrums:role(drum),nativeOriginal:{pcm:original,sourceChecksumSha256:source}};
test("actual triplet rhythm preserves variable source geometry and complete drum performance while continuing donor",()=>{
 const p=fitNativeTripletMelodicRestart(input);assert(p);
 assert(validateNativeMelodicRestartPlan(p));
 const e=p.nativeMelodicRestart!;assert.equal(e.kind,"measured-triplet-grid-v1");if(e.kind!=="measured-triplet-grid-v1")throw Error("wrong proof");
 assert.deepEqual(e.sourceGridMs,leadGrid);
 const grid=nativeTripletMelodicGroupGrid(p)!;assert.deepEqual(grid.slice(0,leadGrid.filter((_,i)=>i%2===0).length),leadGrid.filter((_,i)=>i%2===0));
 const d=p.roles.find(r=>r.role==="drums")!,v=p.roles.find(r=>r.role==="vocals")!;
 assert.equal(d.passes[0]!.durationFrames,leadFrames);assert.equal(v.passes.length,1);assert.equal(d.passes[1]!.sourceOffsetFrame,0);
 const placed=renderNativeRoleTrack(d,input.nativeDrums,p.durationFrames);
 // Apart from existing quiet edge taper, the original and continued frames
 // are the same source samples, not resampled or reordered.
 assert.equal(placed.length,p.durationFrames*2);
 const a=RATE*10*2,b=RATE*11*2;assert.deepEqual(placed.subarray(a,b),drum.subarray(a,b));
 assert.deepEqual(placed.subarray(e.restartFrame*2+a,e.restartFrame*2+b),drum.subarray(a,b));
 const bad=structuredClone(p);bad.roles.find(r=>r.role==="drums")!.passes[0]!.durationFrames--;assert(!validateNativeTripletMelodicRestart(bad));
 const wrong=structuredClone(p);const w=wrong.nativeMelodicRestart;if(w?.kind==="measured-triplet-grid-v1")w.windows[7]!.bands[0].original.phaseDegrees+=100;assert(!validateNativeTripletMelodicRestart(wrong));
 const fake=structuredClone(p);const f=fake.nativeMelodicRestart;if(f?.kind==="measured-triplet-grid-v1")f.restartFrame++;assert(!validateNativeTripletMelodicRestart(fake));
});
test("straight subdivision, missing independent band and withheld phase change do not authorize a triplet repeat",()=>{
 assert.equal(fitNativeTripletMelodicRestart({...input,nativeDrums:role(pulse(2,[90,3100]))}),null);
 assert.equal(fitNativeTripletMelodicRestart({...input,nativeDrums:role(pulse(3,[90]))}),null);
 assert.equal(fitNativeTripletMelodicRestart({...input,nativeDrums:role(pulse(3,[90,3100],.1))}),null);
});
test("unverified source identity, mismatched requested role or missing cross-meter proof fail closed",()=>{
 assert.equal(fitNativeTripletMelodicRestart({...input,nativeOriginal:{...input.nativeOriginal,sourceChecksumSha256:"9".repeat(64)}}),null);
 assert.equal(fitNativeTripletMelodicRestart({...input,nativeDrums:{...input.nativeDrums,role:"bass"}}),null);
 assert.equal(fitNativeTripletMelodicRestart({...input,plan:{...input.plan,crossPulse:undefined}}),null);
});

test("near-coincident terminal and restart group markers count once without changing either stored grid",()=>{
 const native=Object.freeze([0,1347,2694,4041]),repeat=Object.freeze([4065,5412,6759]);
 assert.deepEqual(coalesceTripletGroupSeam(native,repeat),[0,1347,2694,4065,5412,6759]);
 assert.deepEqual(native,[0,1347,2694,4041]);assert.deepEqual(repeat,[4065,5412,6759]);
 assert.deepEqual(coalesceTripletGroupSeam(native,[4077,5424]),[0,1347,2694,4041,4077,5424]);
 assert.deepEqual(coalesceTripletGroupSeam(native,[5388,6735]),[0,1347,2694,4041,5388,6735]);
});
