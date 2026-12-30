import {test} from "node:test";
import assert from "node:assert/strict";
import {planNativeRoleClock,type NativeRoleClock} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
import {describeSelectedInstrumentClockUnsupportedGeometry,selectedInstrumentRepeatGap,selectedInstrumentPhaseAccepted,selectedInstrumentHarmonyRetained,selectedInstrumentTransferPreserved,validateNativeSelectedInstrumentClockPlan,type NativeSelectedInstrumentClockProof} from "./native-selected-instrument-clock-geometry";
import {validateNativeInstrumentPocketPlan} from "./native-instrument-pocket";

const score=(first:number,second:number)=>({first,second,mean:(first+second)/2,firstMs:85000,secondMs:80000});
const support={bass:score(.33,.42),vocal:score(.46,.48),activeMs:180000};
const phase={windows:19,qualifiedWindows:18,medianMs:14,p90Ms:39,maxMs:88,quarters:[4,5,4,5]};
const repeat={windows:4,qualifiedWindows:4,medianMs:17,p90Ms:41,maxMs:62,quarters:[4]};
const transfer={matched:19,heldout:9,beforeMedianMs:0,afterMedianMs:0,beforeP90Ms:10,afterP90Ms:10,beforeCorrelation:.69,afterCorrelation:.69};

test("selected Instruments actual pocket requires complete coverage, phase and retained harmony",()=>{
 assert.equal(selectedInstrumentRepeatGap(Math.round(170*44100*120/132),132),0);
 assert(selectedInstrumentPhaseAccepted(phase,false,450));
 assert(selectedInstrumentPhaseAccepted(repeat,true,450));
 assert(!selectedInstrumentPhaseAccepted({...phase,quarters:[4,0,4,5]},false,450));
 assert(!selectedInstrumentPhaseAccepted({...phase,qualifiedWindows:12},false,450));
 assert(!selectedInstrumentPhaseAccepted({...repeat,p90Ms:91},true,450));
 assert(!selectedInstrumentPhaseAccepted({...phase,maxMs:120},false,450));
 assert(selectedInstrumentTransferPreserved(transfer,170*44100));
 assert(!selectedInstrumentTransferPreserved({...transfer,heldout:5},170*44100));
 assert(!selectedInstrumentTransferPreserved({...transfer,afterP90Ms:31},170*44100));
 assert(selectedInstrumentHarmonyRetained(support,support));
 assert(!selectedInstrumentHarmonyRetained(support,{...support,vocal:score(.55,.44)}));
 assert(!selectedInstrumentHarmonyRetained(support,{...support,activeMs:150000}));
});
test("selected role receipt binds both exact origins, source audio ranges, and verified quiet restart",()=>{
 const clock=(id:string,bpm:number,sec:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"d".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:sec*44100,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>i*60000/bpm)});
 const a=clock("A",132,218),b=clock("B",120.3,170),p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b]});assert(p.ok);
 const old=p.plan.roles.find(x=>x.role==="other")!,ratio=b.bpm/a.bpm,whole=Math.round(b.frames*ratio),gap=selectedInstrumentRepeatGap(whole,a.bpm)!;
 const entry=old.entryFrame,second=entry+whole+gap,remaining=p.plan.durationFrames-second;
 const pass=(at:number,n:number)=>{const sourceDurationFrames=n===whole?b.frames:Math.ceil(n/ratio);return {timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames,tempoMap:donorClipTempoMap(sourceDurationFrames/44.1,n/44.1,ratio)!};};
 const changed={...old,durationRatio:ratio,preparedOutputFrames:whole,...(gap?{restartGapFrames:gap}:{}),passes:[pass(entry,whole),pass(second,remaining)]};
 const hits=Array.from({length:4},()=>({events:80,support:.44})),targetHits=hits.map(x=>({n:x.events,support:x.support}));
 const evidence:NativeSelectedInstrumentClockProof={version:"selected-instrument-role-clock-v1",source:{sourceId:"B",sourceChecksumSha256:b.sourceChecksumSha256,stemChecksumSha256:b.stemChecksums.other!,frames:b.frames,bpm:b.bpm,originMs:0,sourceHits:hits,roleHits:hits,maxSourcePhaseMs:12,maxRolePhaseMs:9,maxCrossPhaseMs:8},target:{sourceId:"A",sourceChecksumSha256:a.sourceChecksumSha256,drumChecksumSha256:a.stemChecksums.drums!,frames:a.frames,bpm:a.bpm,originMs:0,doubleCrossMs:[12,15,8,11],drumHits:targetHits,rawDoubleHits:targetHits},ratio,pitchSemitones:0,entryFrame:entry,gapFrames:gap,preparedFrames:whole,transfer,preparedBpm:132.01,preparedBands:[132,132.02],first:phase,repeat:{...repeat,windows:Math.floor((remaining/44.1-2000)/8000),qualifiedWindows:Math.floor((remaining/44.1-2000)/8000),quarters:[Math.floor((remaining/44.1-2000)/8000)]},before:support,after:support};
 const plan={...p.plan,masterBpm:a.bpm,roles:p.plan.roles.map(x=>x===old?changed:x),nativeSelectedInstrumentClock:evidence};
 assert(validateNativeSelectedInstrumentClockPlan(plan));
 assert(validateNativeInstrumentPocketPlan(plan));
 assert(validateNativeSelectedInstrumentClockPlan(JSON.parse(JSON.stringify(plan))));
 assert(!validateNativeSelectedInstrumentClockPlan({...plan,nativeSelectedInstrumentClock:{...evidence,source:{...evidence.source,stemChecksumSha256:"f".repeat(64)}}}));
 assert(!validateNativeSelectedInstrumentClockPlan({...plan,nativeSelectedInstrumentClock:{...evidence,target:{...evidence.target,doubleCrossMs:[12,15,8,26]}}}));
 assert(!validateNativeSelectedInstrumentClockPlan({...plan,nativeSelectedInstrumentClock:{...evidence,repeat:{...repeat,medianMs:95}}}));
 assert(!validateNativeSelectedInstrumentClockPlan({...plan,roles:plan.roles.map(x=>x===changed?{...x,passes:[x.passes[0]!,{...x.passes[1]!,timelineStartFrame:x.passes[1]!.timelineStartFrame+1}]}:x)}));
 assert(!validateNativeSelectedInstrumentClockPlan({...plan,roles:plan.roles.map(x=>x.role==="bass"?{...x,entryFrame:1}:x)}));
});


test("selected-role refusal identifies only exact unsupported whole-donor native rhythm reprise",()=>{
 const clock=(id:string,bpm:number,sec:number):NativeRoleClock=>({sourceId:id,sourceChecksumSha256:(id==="A"?"a":"b").repeat(64),stemChecksums:{vocals:"1".repeat(64),drums:"d".repeat(64),bass:"3".repeat(64),other:"4".repeat(64)},frames:sec*44100,sampleRate:44100,bpm,confidence:.92,beatGridMs:Array.from({length:Math.floor(sec*bpm/60)},(_,i)=>i*60000/bpm)});
 const a=clock("A",100,200),b=clock("B",123,170);
 const hits=Array.from({length:4},()=>({events:80,support:.44})),targetHits=hits.map(x=>({n:x.events,support:x.support}));
 const source={sourceId:"B",sourceChecksumSha256:b.sourceChecksumSha256,stemChecksumSha256:b.stemChecksums.other!,frames:b.frames,bpm:b.bpm,originMs:0,sourceHits:hits,roleHits:hits,maxSourcePhaseMs:12,maxRolePhaseMs:9,maxCrossPhaseMs:8};
 const target={sourceId:"A",sourceChecksumSha256:a.sourceChecksumSha256,drumChecksumSha256:a.stemChecksums.drums!,frames:a.frames,bpm:a.bpm,originMs:0,doubleCrossMs:[12,15,8,11],drumHits:targetHits,rawDoubleHits:targetHits};
 const p=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,b],extendForCompleteDonor:true});assert(p.ok);
 const r=p.plan.roles.find(x=>x.role==="other")!,receipt=describeSelectedInstrumentClockUnsupportedGeometry(p.plan,source,target);
 assert.deepEqual(receipt,{stage:"complete-donor-native-reprise-not-verified",nativeFrames:a.frames,preparedFrames:r.preparedOutputFrames,entryFrame:r.entryFrame,arrangementFrames:p.plan.durationFrames,nativeRepriseFrames:p.plan.durationFrames-a.frames,selectedPassCount:1,sampleRate:44100});
 assert.equal(describeSelectedInstrumentClockUnsupportedGeometry(p.plan,{...source,stemChecksumSha256:"e".repeat(64)},target),null);
 assert.equal(describeSelectedInstrumentClockUnsupportedGeometry(p.plan,source,{...target,drumChecksumSha256:"e".repeat(64)}),null);
 const tampered=structuredClone(p.plan);tampered.roles.find(x=>x.role==="drums")!.passes[1]!.sourceOffsetFrame=1;
 assert.equal(describeSelectedInstrumentClockUnsupportedGeometry(tampered,source,target),null);
 const shorter=planNativeRoleClock({leadSourceId:"A",roleSourceIds:{vocals:"A",drums:"A",bass:"A",other:"B"},clocks:[a,clock("B",110,100)],extendForCompleteDonor:true});assert(shorter.ok);
 assert.equal(describeSelectedInstrumentClockUnsupportedGeometry(shorter.plan,source,target),null);
});
