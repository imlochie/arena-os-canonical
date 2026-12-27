import test from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {fitNativeVocalRestart} from "./native-vocal-restart";

const c=(id:string,durationMs:number):NativeRoleClock=>({
 sourceId:id,sourceChecksumSha256:(id==="lead"?"a":"b").repeat(64),
 stemChecksums:{vocals:"1".repeat(64),bass:"2".repeat(64),other:"3".repeat(64),drums:"4".repeat(64)},
 frames:Math.round(durationMs*44.1),sampleRate:44100,bpm:120,confidence:.95,
 beatGridMs:Array.from({length:Math.floor(durationMs/500)},(_,i)=>i*500),bpmCandidates:[120,60,240]
});
function fixture(durationMs=112150,grouped=false){
 const clocks=[c("lead",270000),c("donor",durationMs)];
 const result=planNativeRoleClock({leadSourceId:"lead",roleSourceIds:{vocals:"donor",bass:"lead",other:"lead",drums:grouped?"donor":"lead"},clocks,extendForCompleteDonor:true});
 assert.ok(result.ok);
 return {plan:result.plan,clocks,quietEdges:{leadingFrames:44100/2,trailingFrames:44100},
  voicedAttacksMs:Array.from({length:Math.floor(durationMs/500)-2},(_,i)=>i*500+620)};
}
test("only silence between complete vocal passes changes; retained lead and first performance remain identical",()=>{
 const input=fixture(),adjusted=fitNativeVocalRestart(input);
 assert.ok(adjusted);
 assert.equal(adjusted.evidence.gapFrames,Math.round(350*44.1));
 const a=input.plan.roles.find(r=>r.role==="vocals")!,b=adjusted.plan.roles.find(r=>r.role==="vocals")!;
 assert.deepEqual(a.passes[0],b.passes[0]);
 assert.equal(a.preparedSourceFrames,b.preparedSourceFrames);
 assert.equal(a.durationRatio,b.durationRatio);
 assert.equal(b.passes.length,a.passes.length);
 assert.equal(b.passes[1]!.timelineStartFrame,a.passes[1]!.timelineStartFrame+adjusted.evidence.gapFrames);
 assert.equal(b.passes[2]!.timelineStartFrame,a.passes[2]!.timelineStartFrame+2*adjusted.evidence.gapFrames);
 assert.ok(b.passes.every(p=>p.sourceOffsetFrame===0));
 assert.equal(b.passes.at(-1)!.timelineStartFrame+b.passes.at(-1)!.durationFrames,input.plan.durationFrames);
 assert.deepEqual(adjusted.plan.roles.filter(r=>r.role!=="vocals"),input.plan.roles.filter(r=>r.role!=="vocals"));
 assert.ok(adjusted.evidence.passes.every(p=>[...p.beatHalves,...p.vocalHalves].every(h=>h.afterMs<1)));
});
test("near-integer repeat, grouped drums, unquiet edges or insufficient voice cannot insert a gap",()=>{
 const input=fixture();
 assert.equal(fitNativeVocalRestart(fixture(112010)),null);
 assert.equal(fitNativeVocalRestart(fixture(112150,true)),null);
 assert.equal(fitNativeVocalRestart({...input,quietEdges:{leadingFrames:0,trailingFrames:0}}),null);
 assert.equal(fitNativeVocalRestart({...input,voicedAttacksMs:input.voicedAttacksMs.slice(0,12)}),null);
 const clocks=[input.clocks[0]!,{...input.clocks[1]!,confidence:.51}];
 assert.equal(fitNativeVocalRestart({...input,clocks}),null);
});
