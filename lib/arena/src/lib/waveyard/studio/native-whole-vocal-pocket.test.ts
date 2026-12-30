import assert from "node:assert/strict";
import {test} from "node:test";
import {assessWholeVocalPocket,shiftWholeVocalEntry,resolveWholePocketPulseRelation} from "./native-whole-vocal-pocket";
import {planNativeRoleClock,type NativeRoleClock,type NativeRoleClockPlan} from "./native-lead-role-clock";
const src=96000,ratio=1,entryFrame=4410;
const grid=Array.from({length:193},(_,i)=>i*500);
const voice=Array.from({length:190},(_,i)=>({sourceMs:375+i*500,preparedMs:375+i*500}));
const windows=Array.from({length:4},(_,i)=>({from:i*24000,to:(i+1)*24000,donorGrid:grid,leadGrid:grid.map(t=>t+150),passIndex:0}));
const input={sourceMs:src,ratio,entryFrame,windows,attemptedWindows:4,attacks:voice,seamsMs:[]};
test("one learned entry offset preserves the source syncopation and improves all four held-out quarters",()=>{
 const report=assessWholeVocalPocket(input);
 assert.equal(report.status,"improved",JSON.stringify(report));
 assert.equal(report.proposedEntryFrame,6615);
 for(const r of report.candidate!)assert.ok(r.meanMs!<.01);
 for(const r of report.candidateHeldOutBeats!)assert.ok(r.meanMs!<.01);
});
test("candidate cannot be justified by the first half, conflicting local clocks, missing output, or crossing a backing restart",()=>{
 assert.equal(assessWholeVocalPocket({...input,windows:windows.slice(0,2)}).status,"unverified");
 assert.equal(assessWholeVocalPocket({...input,windows:windows.map((w,i)=>i===3?{...w,leadGrid:grid.map(t=>t+60)}:w)}).proposedEntryFrame,null);
 assert.equal(assessWholeVocalPocket({...input,attacks:voice.map(a=>({...a,preparedMs:null}))}).status,"unverified");
 assert.equal(assessWholeVocalPocket({...input,seamsMs:[voice[50]!.preparedMs+100]}).proposedEntryFrame,null);
});
test("actual acoustic articulation does not approve a shift merely because training anchors improve",()=>{
 const attacks=voice.map(a=>({...a,preparedMs:a.preparedMs+50}));
 assert.equal(assessWholeVocalPocket({...input,attacks}).proposedEntryFrame,null);
});
const hash=(s:string)=>s.repeat(64);
function clock(id:string,seconds:number):NativeRoleClock{
 return {sourceId:id,sourceChecksumSha256:hash(id),stemChecksums:{vocals:hash("1"),drums:hash("2"),bass:hash("3"),other:hash("4")},frames:seconds*44100,sampleRate:44100,bpm:120,confidence:.9,beatGridMs:Array.from({length:seconds*2},(_,i)=>i*500),bpmCandidates:[120]};
}
test("offset preserves complete source preparation, first native pass and repeat start",()=>{
 const a=clock("a",60),b=clock("b",96);
 const r=planNativeRoleClock({leadSourceId:"a",roleSourceIds:{vocals:"b",drums:"a",bass:"a",other:"a"},clocks:[a,b],extendForCompleteDonor:true});
 assert(r.ok);
 const p=r.plan,next=shiftWholeVocalEntry(p,2205);assert(next);
 assert.equal(next.durationFrames,p.durationFrames+2205);
 const before=p.roles[0]!,after=next.roles[0]!;
 assert.equal(after.preparedSourceFrames,b.frames);assert.equal(after.preparedOutputFrames,b.frames);
 assert.deepEqual(after.passes[0],{...before.passes[0],timelineStartFrame:2205});
 for(const role of next.roles.filter(r=>r.native)){
  const original=p.roles.find(r=>r.role===role.role)!;
  assert.deepEqual(role.passes[0],original.passes[0]);
  assert.equal(role.passes[1]!.timelineStartFrame,a.frames);
  assert.equal(role.passes[1]!.durationFrames,original.passes[1]!.durationFrames+2205);
 }
 assert.equal(shiftWholeVocalEntry(p,-1),null);
});

import {fitWholeVocalPocket} from "./native-whole-vocal-pocket";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {makeLocalVocalDiagnostic} from "./native-local-vocal-fixture";
import {detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {createHash} from "node:crypto";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
test("actual independent acoustic windows can move a complete vocal without changing any backing samples",()=>{
 const n=44100*96,leadN=44100*72,shift=2205;
 const diag=makeLocalVocalDiagnostic(0,n),leadDiag=makeLocalVocalDiagnostic(0,leadN);
 // A quiet diagnostic seam prevents an ambiguous restart articulation.
 diag.vocal.fill(0,Math.round(71.5*44100)*2,Math.round(72.5*44100)*2);
 const drum=new Float32Array(leadN*2);drum.set(leadDiag.donorDrum.subarray(0,drum.length-shift*2),shift*2);
 const a={...clock("a",72),beatGridMs:leadDiag.donorGrid.map(t=>t+50)},b={...clock("b",96),beatGridMs:diag.donorGrid};
 const result=planNativeRoleClock({leadSourceId:"a",roleSourceIds:{vocals:"b",drums:"a",bass:"a",other:"a"},clocks:[a,b],extendForCompleteDonor:true});
 assert(result.ok);const base=shiftWholeVocalEntry(result.plan,0);assert(base);
 // Deliberately start at zero to model a coarse grid-admitted placement.
 const selected:NativeRolePcm[]=base.roles.map(r=>({sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,role:r.role,sampleRate:44100,
  pcm:r.role==="vocals"?diag.vocal:r.role==="drums"?drum:new Float32Array(leadN*2)}));
 const attacks=(p:Float32Array)=>detectSpectralAttacks(downsampleToAnalysisPcm(p));
 const witnesses=[
  {sourceId:"a",sourceChecksumSha256:a.sourceChecksumSha256,drumChecksumSha256:a.stemChecksums.drums!,rawAttacks:attacks(drum),drumAttacks:attacks(drum)},
  {sourceId:"b",sourceChecksumSha256:b.sourceChecksumSha256,drumChecksumSha256:b.stemChecksums.drums!,rawAttacks:attacks(diag.donorDrum.map((x,i)=>x+.25*diag.vocal[i]!)),drumAttacks:attacks(diag.donorDrum)}
 ];
 const fitted=fitWholeVocalPocket(base,[a,b],selected,witnesses);
 console.log("WHOLE_VOCAL_POCKET_DIAGNOSTIC",JSON.stringify(fitted.report));
 assert.equal(fitted.report?.status,"improved",JSON.stringify(fitted.report));
 assert.equal(fitted.report.windowEvidence?.length,fitted.report.attemptedWindows);
 assert.ok(fitted.report.windowEvidence?.every(w=>w.donor.qualified&&w.lead.qualified));
 // Lowering global confidence produces honest diagnostics, never a forced
 // placement based on the alternate report-only local clock.
 const weak=fitWholeVocalPocket(base,[{...a,confidence:.6},{...b,confidence:.6}],selected,witnesses);
 assert.equal(weak.report?.status,"unverified");
 assert.deepEqual(weak.plan,base);
 assert.ok(weak.report.windowEvidence?.some(w=>w.donor.existingRaw?.verified&&w.lead.existingDrums?.verified));

 const lead=refineVerifiedNativeClock({...a,durationMs:72000}),donor=refineVerifiedNativeClock({...b,durationMs:96000});
 assert.ok(lead&&donor);
 const refined={...base,clockRefinement:{durationRatio:1,lead,donor,estimatedDriftMs:0}};
 const assessed=fitWholeVocalPocket(refined,[a,b],selected,witnesses);
 assert.equal(assessed.report?.status,"unchanged","a refined accepted clock may be inspected but not independently shifted");
 assert.ok(assessed.report?.windowEvidence?.every(w=>w.donor.qualified&&w.lead.qualified));
 assert.equal(assessed.report?.proposedEntryFrame,null);
 assert.deepEqual(assessed.plan,refined);

 // Controlled spectral event witnesses verify the fallback plumbing.
 // The actual production corpus (not these calibration events) establishes
 // whether the independent band detector can observe real musical phase.
 const textures=(grid:readonly number[],duration:number)=>grid.filter(t=>t>=0&&t<duration).map(t=>({
  timestampMs:t,strength:.9,bands:["low","mid"] as ("low"|"mid")[],energyShares:[.5,.1,.35,.05] as [number,number,number,number],highDecayDb100ms:null,texture:"mixed" as const}));
 const bandWitnesses=witnesses.map(w=>({...w,rawAttacks:[],drumAttacks:[],
  rawTexture:textures(w.sourceId==="a"?a.beatGridMs:b.beatGridMs,w.sourceId==="a"?72000:96000),
  drumTexture:textures(w.sourceId==="a"?a.beatGridMs:b.beatGridMs,w.sourceId==="a"?72000:96000)}));
 const spectral=fitWholeVocalPocket(refined,[a,b],selected,bandWitnesses);
 assert.ok(spectral.report?.windowEvidence?.some(w=>w.donor.spectral?.status==="verified"&&w.lead.spectral?.status==="verified"));
 assert.equal(spectral.report?.proposedEntryFrame,null);
 assert.deepEqual(spectral.plan,refined);

 // The opposite geometry has a complete shorter vocal and a partial
 // repeat. Measure the first complete performance without touching the
 // accepted repeat or reporting the prefix as separately verified.
 const repeated=planNativeRoleClock({leadSourceId:"b",roleSourceIds:{vocals:"a",drums:"b",bass:"b",other:"b"},clocks:[a,b],extendForCompleteDonor:true});
 assert.ok(repeated.ok);
 const repeatedSources:NativeRolePcm[]=repeated.plan.roles.map(r=>({sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,role:r.role,sampleRate:44100,
  pcm:r.role==="vocals"?leadDiag.vocal:r.role==="drums"?diag.donorDrum:new Float32Array(n*2)}));
 const repeatedReport=fitWholeVocalPocket(repeated.plan,[a,b],repeatedSources,witnesses);
 assert.equal(repeatedReport.report?.scope,"first-complete-vocal-pass");
 assert.deepEqual(repeatedReport.plan,repeated.plan);
 assert.notEqual(repeatedReport.report?.status,"improved");

 const entry=fitted.plan.roles[0]!.entryFrame;
 assert.ok(Math.abs(entry/44.1-50)<12,JSON.stringify(fitted.report));
 const digest=(pcm:Float32Array)=>createHash("sha256").update(Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength)).digest("hex");
 for(const source of selected){
  const before=renderNativeRoleTrack(base.roles.find(r=>r.role===source.role)!,source,base.durationFrames);
  const after=renderNativeRoleTrack(fitted.plan.roles.find(r=>r.role===source.role)!,source,fitted.plan.durationFrames);
  if(source.role==="vocals")assert.equal(digest(after.subarray(entry*2,(entry+n)*2)),digest(before.subarray(0,n*2)));
  else assert.equal(digest(after.subarray(0,before.length)),digest(before));
 }
});

test("the actually observed 160-to-100 half-time render needs a 300ms physical comparison, not a 600ms semantic grid",()=>{
 const source=(periodMs:number)=>({bpm:60000/periodMs,rawBpm:60000/periodMs,coverage:.998,periodMs,interceptMs:0,residualRmsMs:25,quarterBpms:Array(4).fill(60000/periodMs)});
 // Numeric metadata from the accepted real genre contrast, not musical notes.
 const refinement:NonNullable<NativeRoleClockPlan["clockRefinement"]>={durationRatio:.8001770168985078,
  lead:source(600.1566282017782),donor:source(375.0149126551959),estimatedDriftMs:2256.84};
 const relation=resolveWholePocketPulseRelation(refinement,refinement.durationRatio);
 assert.ok(relation);assert.equal(relation.relation,"lead-half-period");
 assert.equal(relation.leadPeriodMs,refinement.lead.periodMs/2);
 assert.ok(Math.abs(relation.donorPeriodMs*refinement.durationRatio-relation.leadPeriodMs)<.001);
 assert.equal(resolveWholePocketPulseRelation({...refinement,durationRatio:1.2},1.2),null,"A three-to-two or other unsupported rate must not be inferred");
 assert.equal(resolveWholePocketPulseRelation(refinement,1),null,"Stale ratio cannot select a different rhythmic family");
 const reverse={...refinement,lead:refinement.donor,donor:refinement.lead,durationRatio:1/refinement.durationRatio};
 assert.equal(resolveWholePocketPulseRelation(reverse,reverse.durationRatio)?.relation,"donor-half-period");
 const direct={...refinement,lead:source(450),donor:source(375),durationRatio:1.2};
 assert.equal(resolveWholePocketPulseRelation(direct,1.2)?.relation,"direct");
});
test("an independently witnessed shorter physical pulse can assess the same accepted half-time vocal geometry",async()=>{
 const {inspectLocalBandPhase}=await import("./local-band-phase");
 const sourceMs=96000,ratio=.8,entryFrame=0,sourcePeriod=375,leadPeriod=300;
 const make=(p:number,phase:number,duration:number)=>Array.from({length:Math.ceil(duration/p)},(_,i)=>({
  timestampMs:phase+i*p,strength:.9,bands:["low","mid"] as ("low"|"mid")[],energyShares:[.45,.1,.4,.05] as [number,number,number,number],
  highDecayDb100ms:null,texture:"mixed" as const
 })).filter(x=>x.timestampMs<duration);
 const dMix=make(sourcePeriod,20,sourceMs),dDrum=make(sourcePeriod,22,sourceMs);
 const leadMs=sourceMs*ratio,lMix=make(leadPeriod,56,leadMs),lDrum=make(leadPeriod,58,leadMs);
 const windows=Array.from({length:4},(_,i)=>{
  const from=i*24000+200,to=(i+1)*24000-200;
  const d=inspectLocalBandPhase({mix:dMix,drums:dDrum,periodMs:sourcePeriod,startMs:from,endMs:to,durationMs:sourceMs});
  const l=inspectLocalBandPhase({mix:lMix,drums:lDrum,periodMs:leadPeriod,startMs:from*ratio,endMs:to*ratio,durationMs:leadMs});
  assert.equal(d.status,"verified");assert.equal(l.status,"verified");
  return {from,to,donorGrid:d.grid!,leadGrid:l.grid!,passIndex:0};
 });
 const attacks=Array.from({length:255},(_,i)=>({sourceMs:100+i*sourcePeriod,preparedMs:(100+i*sourcePeriod)*ratio}));
 const base={sourceMs,ratio,entryFrame,attemptedWindows:4,attacks,seamsMs:[]};
 const wrong=assessWholeVocalPocket({...base,windows:windows.map(w=>({...w,leadGrid:w.leadGrid.filter((_,i)=>i%2===0)}))});
 assert.equal(wrong.status,"unverified","The unrelated 600ms semantic grid cannot compare this physical ratio");
 const measured=assessWholeVocalPocket({...base,windows});
 assert.equal(measured.status,"improved",JSON.stringify(measured));
 assert.ok(Math.abs(measured.proposedEntryFrame!/44.1-40.2)<1);
 // The actual refined production arrangement is still report-only:
 // a positive physical phase measurement does not establish bar/lyric intent.
});

test("extended full-song observations retain coverage without authorizing long vocal offsets",()=>{
 const duration=338000,grid=Array.from({length:677},(_,i)=>i*500);
 const windows=Array.from({length:11},(_,i)=>({from:i*30000,to:i===10?duration:(i+1)*30000,donorGrid:grid,leadGrid:grid.map(t=>t+150),passIndex:0}));
 const attacks=Array.from({length:675},(_,i)=>({sourceMs:375+i*500,preparedMs:375+i*500}));
 const report=assessWholeVocalPocket({sourceMs:duration,ratio:1,entryFrame:4410,windows,attemptedWindows:11,attacks,seamsMs:[]});
 assert.equal(report.coverage,1);
 assert.equal(report.longSourceObservation,true);
 assert.equal(report.status,"unverified");
 assert.equal(report.proposedEntryFrame,null);
 assert.equal(report.candidate,null);
 assert.ok(report.heldOutBeats.every(q=>q.matched>0));
 assert.equal(assessWholeVocalPocket({sourceMs:601000,ratio:1,entryFrame:4410,windows,attemptedWindows:11,attacks,seamsMs:[]}).coverage,0);
});
test("long native backing and repeated complete vocal return observation without changing a sample mapping",()=>{
 const a=clock("a",557),b=clock("b",338);
 const r=planNativeRoleClock({leadSourceId:"a",roleSourceIds:{vocals:"b",drums:"a",bass:"a",other:"a"},clocks:[a,b],extendForCompleteDonor:true});
 assert.ok(r.ok);
 const voice=r.plan.roles.find(x=>x.role==="vocals")!;
 assert.equal(voice.passes.length,2);
 const selected:NativeRolePcm[]=[{role:"vocals",sourceId:b.sourceId,sourceChecksumSha256:b.sourceChecksumSha256,stemChecksumSha256:b.stemChecksums.vocals!,sampleRate:44100,pcm:new Float32Array(b.frames*2)}];
 const witnesses=[a,b].map(c=>({sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,drumChecksumSha256:c.stemChecksums.drums!,rawAttacks:[],drumAttacks:[]}));
 const before=structuredClone(r.plan),result=fitWholeVocalPocket(r.plan,[a,b],selected,witnesses);
 assert.deepEqual(result.plan,before);
 assert.equal(result.report?.scope,"first-complete-vocal-pass");
 assert.equal(result.report?.longSourceObservation,true);
 assert.equal(result.report?.status,"unverified");
 assert.equal(result.report?.proposedEntryFrame,null);
 assert.ok((result.report?.attemptedWindows??0)>=10);
});
