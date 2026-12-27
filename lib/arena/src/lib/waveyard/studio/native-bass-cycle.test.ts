import test from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {fitNativeBassCycle,bassCycleRetainsHarmony} from "./native-bass-cycle";
const frames=(ms:number)=>Math.round(ms*44.1);
function make(leadMs=199700,donorMs=99910){
 const a:NativeRoleClock={sourceId:"lead",sourceChecksumSha256:"a".repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"2".repeat(64),other:"3".repeat(64)},frames:frames(leadMs),sampleRate:44100,bpm:120,confidence:1,beatGridMs:Array.from({length:Math.floor((leadMs-250)/500)+1},(_,i)=>250+i*500)};
 const b:NativeRoleClock={sourceId:"donor",sourceChecksumSha256:"b".repeat(64),stemChecksums:{bass:"4".repeat(64)},frames:frames(donorMs),sampleRate:44100,bpm:120,confidence:1,beatGridMs:Array.from({length:Math.floor(donorMs/500)+1},(_,i)=>500*i)};
 const result=planNativeRoleClock({leadSourceId:a.sourceId,roleSourceIds:{vocals:a.sourceId,drums:a.sourceId,other:a.sourceId,bass:b.sourceId},clocks:[a,b],extendForCompleteDonor:true});assert(result.ok);
 const events=Array.from({length:Math.floor(donorMs/250)-1},(_,i)=>i*250+90);
 return {plan:result.plan,clocks:[a,b],attacksMs:events,noteStartsMs:events.filter((_,i)=>i%2===0)};
}
test("balances a small active donor cycle error without inserting silence or clipping a first pass",()=>{
 const input=make(),res=fitNativeBassCycle(input);assert(res);
 assert.equal(res.plan.durationFrames,input.plan.durationFrames);
 assert.deepEqual(res.plan.roles.filter(r=>r.native),input.plan.roles.filter(r=>r.native));
 const bass=res.plan.roles.find(r=>r.role==="bass")!;assert.equal(bass.passes[0]!.sourceDurationFrames,bass.preparedSourceFrames);
 assert.equal(bass.passes[1]!.timelineStartFrame,bass.entryFrame+bass.preparedOutputFrames);
 assert.equal(bass.passes[1]!.timelineStartFrame+bass.passes[1]!.durationFrames,res.plan.durationFrames);
 assert.equal(bass.pitchSemitones,input.plan.roles.find(r=>r.role==="bass")!.pitchSemitones);
 assert.equal(res.evidence.cycleAdjustmentFrames,frames(90));
 assert(Object.values(res.evidence.repeat).flat().every(x=>x.beforeMs-x.afterMs>=50));
});
test("abstains on incomplete, unsafe, or already aligned evidence",()=>{
 const input=make();
 assert.equal(fitNativeBassCycle({...input,noteStartsMs:[]}),null);
 assert.equal(fitNativeBassCycle(make(299700)),null);
 assert.equal(fitNativeBassCycle(make(199700,100000)),null);
 assert.equal(fitNativeBassCycle({...input,clocks:input.clocks.map((c,i)=>i?{...c,stemChecksums:{bass:"5".repeat(64)}}:c)}),null);
});
test("native first-pass drift is guarded independently of better repeat timing",()=>{
 const input=make(),clocks=input.clocks.map((c,i)=>i?{...c,beatGridMs:c.beatGridMs.map((t,j)=>j>100?t+Math.min(150,(j-100)*4):t)}:c);
 assert.equal(fitNativeBassCycle({...input,clocks}),null);
});
test("repeat timing cannot buy alignment by changing the established harmonic fit",()=>{
 const a={score:{pitchSemitones:-1,contradictionShare:.27,supportShare:.68,examinedMs:66000,judgedMs:14000},salience:{pitchSemitones:-1,first:.44,second:.48,mean:.46,coveredMs:64000}};
 const b={score:{...a.score,contradictionShare:.285,supportShare:.666},salience:{...a.salience,first:.445,second:.475}};
 assert(bassCycleRetainsHarmony(a,b));
 assert(!bassCycleRetainsHarmony(a,{...b,score:{...b.score,pitchSemitones:0}}));
 assert(!bassCycleRetainsHarmony(a,{...b,score:{...b.score,contradictionShare:.30}}));
 assert(!bassCycleRetainsHarmony(a,{...b,salience:{...b.salience,second:.43}}));
 assert(!bassCycleRetainsHarmony(a,{...b,score:{...b.score,judgedMs:12000}}));
});
