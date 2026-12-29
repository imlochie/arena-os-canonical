import test from "node:test";
import assert from "node:assert/strict";
import {renderedInstrumentSupportAccepted,reviewNativeInstrumentPitch} from "./native-instrument-render-fit";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const pair=(first:number,second:number,firstMs=45000,secondMs=45000)=>({first,second,firstMs,secondMs,mean:(first+second)/2});
test("the real rendered +4 case is rejected instead of trusting the predicted source chroma",()=>{
 // Rounded to six decimals; actual independent complete CC0 Instruments
 // render, both retained bass/singer halves, not synthetic source scoring.
 const a={activeMs:170000,bass:pair(.281053,.198971,30918,46870),vocal:pair(.329286,.320249,46146,15773)};
 const b={activeMs:168000,bass:pair(.365825,.403783,30101,46553),vocal:pair(.313324,.273983,44707,15293)};
 assert.equal(renderedInstrumentSupportAccepted(a,b),false);
 const good={...b,bass:pair(.451,.405,30600,46553),vocal:pair(.325,.310,44707,15293)};
 assert.equal(renderedInstrumentSupportAccepted(a,good),true);
 assert.equal(renderedInstrumentSupportAccepted(a,{...good,vocal:pair(.325,.310,44707,12000)}),false);
 assert.equal(renderedInstrumentSupportAccepted(a,{...good,bass:{...good.bass,second:NaN}}),false);
});
test("an independently rendered matching pitch can pass without changing retained lanes",()=>{
 const sr=44100,frames=24*sr;
 const clock=(id:string):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),drums:"3".repeat(64),other:"4".repeat(64)},frames,sampleRate:sr,bpm:120,confidence:.95,beatGridMs:Array.from({length:48},(_,i)=>i*500)});
 const r=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",bass:"A",drums:"A",other:"B"},clocks:[clock("A"),clock("B")],extendForCompleteDonor:true});assert(r.ok);
 const notes=[36,41,43,38],make=(oct:number,delta:number)=>{const out=new Float32Array(frames*2);for(let i=0;i<frames;i++){const time=i/sr,local=time%3,note=notes[Math.floor(time/3)%4]!+oct+delta,f=440*2**((note-69)/12);const env=Math.min(1,local/.04,(3-local)/.04);const v=.14*env*Math.sin(2*Math.PI*f*local);out[2*i]=out[2*i+1]=v;}return out;};
 const selected:NativeRolePcm[]=r.plan.roles.map(p=>({role:p.role,sourceId:p.sourceId,sourceChecksumSha256:p.sourceChecksumSha256,stemChecksumSha256:p.stemChecksumSha256,sampleRate:sr,pcm:p.role==="bass"?make(0,0):p.role==="vocals"?make(24,0):p.role==="other"?make(24,-2):new Float32Array(frames*2)}));
 const proof=reviewNativeInstrumentPitch(r.plan,r.plan,selected,2);
 assert.equal(proof.status,"accepted",JSON.stringify(proof));assert(proof.baseline&&proof.candidate);
 assert.equal(reviewNativeInstrumentPitch(r.plan,r.plan,selected,-2).status,"rejected");
 const stale=selected.map(s=>s.role==="other"?{...s,stemChecksumSha256:"f".repeat(64)}:s);
 assert.equal(reviewNativeInstrumentPitch(r.plan,r.plan,stale,2).status,"unavailable");
});
