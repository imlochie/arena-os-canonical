import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {dominantLocalClockAttacks,type LocalVocalClockWitness} from "./native-local-vocal-fit";
import {qualifyLocalVocalPhraseClock} from "./native-local-vocal-phrase";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {measurePreparedVocalTiming} from "./native-vocal-source-timing";
import {measureDraftLocalClockSupport,type DraftLocalClockSupport} from "./draft-local-clock-support";
import {inspectIndependentLocalPulse,type IndependentLocalPulseReport} from "./independent-local-pulse";
import {inspectLocalBandPhase,type LocalBandPhaseReport} from "./local-band-phase";
import type {SelectedAttack} from "./native-grid-phase";

const ms=(frames:number)=>frames/44.1;
const frame=(value:number)=>Math.round(value*44.1);
type Window={from:number;to:number;donorGrid:readonly number[];leadGrid:readonly number[];passIndex:number};
type Attack={sourceMs:number;preparedMs:number|null};
type Row={eligible:number;matched:number;meanMs:number|null;p90Ms:number|null};
type MeasuredRows={scores:Row[];matchedIds:number[][]};
type WindowClockEvidence={
 confidence:number; bpm:number; qualified:boolean;
 existingRaw:DraftLocalClockSupport|null;existingDrums:DraftLocalClockSupport|null;
 independent:Omit<IndependentLocalPulseReport,"grid">|null;
 spectral?:Omit<LocalBandPhaseReport,"grid">;
};
export type WholePocketPulseRelation={relation:"direct"|"lead-half-period"|"donor-half-period";donorPeriodMs:number;leadPeriodMs:number};
type WindowEvidence={from:number;to:number;passIndex:number;donor:WindowClockEvidence;lead:WindowClockEvidence;pulseComparison?:WholePocketPulseRelation};
export type WholeVocalPocketReport={
 status:"improved"|"unchanged"|"unverified";
 reason:string;verifiedWindows:number;attemptedWindows:number;coverage:number;
 entryFrame:number;proposedEntryFrame:number|null;windowEvidence?:WindowEvidence[];
 scope?:"first-complete-vocal-pass";
 baseline:Row[];candidate:Row[]|null;heldOutBeats:Row[];candidateHeldOutBeats:Row[]|null;
};
/** The accepted affine render may use a half/double source pulse family.
 * Comparing unrelated semantic BPM grids makes an otherwise coherent
 * render fail the phase comparator mechanically (e.g. 375ms * 0.8
 * against 600ms). Derive only a compatible candidate period from the
 * existing accepted ratio. This never establishes a beat: the shorter
 * physical period must itself survive both independent acoustic views
 * and held-out quarters, with no interpolated grid or bar claim. */
export function resolveWholePocketPulseRelation(refinement:NonNullable<NativeRoleClockPlan["clockRefinement"]>,ratio:number):WholePocketPulseRelation|null{
 const d=refinement.donor.periodMs,l=refinement.lead.periodMs;
 if(![d,l,ratio,refinement.durationRatio].every(Number.isFinite)||d<=0||l<=0||ratio<=0||
  Math.abs(ratio/refinement.durationRatio-1)>.00001)return null;
 const candidates:WholePocketPulseRelation[]=[
  {relation:"direct",donorPeriodMs:d,leadPeriodMs:l},
  {relation:"lead-half-period",donorPeriodMs:d,leadPeriodMs:l/2},
  {relation:"donor-half-period",donorPeriodMs:d/2,leadPeriodMs:l},
 ];
 return candidates.find(c=>c.donorPeriodMs>=250&&c.donorPeriodMs<=1500&&c.leadPeriodMs>=250&&c.leadPeriodMs<=1500&&
  Math.abs(c.donorPeriodMs*ratio/c.leadPeriodMs-1)<=.015)??null;
}
const quantile=(v:number[],q:number)=>v.length?[...v].sort((a,b)=>a-b)[Math.floor((v.length-1)*q)]!:null;
const row=(v:number[],eligible:number):Row=>({eligible,matched:v.length,meanMs:v.length?v.reduce((s,x)=>s+Math.abs(x),0)/v.length:null,p90Ms:quantile(v.map(Math.abs),.9)});
function phase(grid:readonly number[],time:number){
 if(grid.length<2||time<grid[0]!||time>=grid.at(-1)!)return null;
 let a=0,b=grid.length-1;while(b-a>1){const i=(a+b)>>>1;if(grid[i]!<=time)a=i;else b=i;}
 const p=grid[b]!-grid[a]!;
 return p>=200&&p<=1800?{phase:(time-grid[a]!)/p,period:p}:null;
}
const finiteOrdered=(v:readonly number[])=>v.length>=2&&v.every((x,i)=>Number.isFinite(x)&&(!i||x>v[i-1]!));
/** Compare source-relative rhythmic phase, not distance to the nearest beat.
 * Windows must already be qualified by independent original and drum attacks.
 * Learn only from alternating beat anchors. Vocal articulations and held-out
 * beats cannot select the offset, and missing evidence stays in denominators. */
export function assessWholeVocalPocket(input:{sourceMs:number;ratio:number;entryFrame:number;windows:readonly Window[];attemptedWindows:number;attacks:readonly Attack[];seamsMs:readonly number[]}):WholeVocalPocketReport{
 const {sourceMs,ratio,entryFrame,windows,attemptedWindows,attacks,seamsMs}=input,entry=ms(entryFrame);
 const empty=():WholeVocalPocketReport=>({status:"unverified",reason:"Insufficient independent whole-performance rhythmic evidence.",verifiedWindows:windows.length,attemptedWindows,
  coverage:0,entryFrame,proposedEntryFrame:null,baseline:[],candidate:null,heldOutBeats:[],candidateHeldOutBeats:null});
 if(!Number.isFinite(sourceMs)||sourceMs<45000||sourceMs>300000||!Number.isFinite(ratio)||ratio<.75||ratio>1.33||
 !Number.isSafeInteger(entryFrame)||entryFrame<0||windows.some((w,i)=>!Number.isFinite(w.from)||!Number.isFinite(w.to)||w.from<0||w.to>w.from+45000||w.to>sourceMs||w.to<=w.from||i>0&&w.from<windows[i-1]!.to||
 !finiteOrdered(w.donorGrid)||!finiteOrdered(w.leadGrid))||attacks.some((a,i)=>!Number.isFinite(a.sourceMs)||a.sourceMs<0||a.sourceMs>=sourceMs||
 i>0&&a.sourceMs<=attacks[i-1]!.sourceMs||a.preparedMs!==null&&(!Number.isFinite(a.preparedMs)||a.preparedMs<0||a.preparedMs>=sourceMs*ratio+1)))return empty();
 const quarter=(t:number)=>Math.min(3,Math.floor(t/sourceMs*4));
 const coverage=windows.reduce((s,w)=>s+w.to-w.from,0)/sourceMs;
 const passEdges=[0,...seamsMs.map(t=>(t-entry)/ratio).filter(t=>t>0&&t<sourceMs).sort((a,b)=>a-b),sourceMs];
 const passCoverage=passEdges.slice(1).map((end,i)=>{const begin=passEdges[i]!;return windows.reduce((s,w)=>s+Math.max(0,Math.min(w.to,end)-Math.max(w.from,begin)),0)/Math.max(1,end-begin);});
 const eachCoverage=Array.from({length:4},(_,i)=>windows.reduce((s,w)=>s+Math.max(0,Math.min(w.to,(i+1)*sourceMs/4)-Math.max(w.from,i*sourceMs/4)),0)/(sourceMs/4));
 const error=(source:number,prepared:number,delta:number,w:Window)=>{
  const a=phase(w.donorGrid,source),b=phase(w.leadGrid,entry+prepared+delta);
  if(!a||!b||Math.abs(a.period*ratio/b.period-1)>.075)return null;
  const wrapped=((b.phase-a.phase+.5)%1+1)%1-.5;return wrapped*b.period;
 };
 const train:number[][]=Array.from({length:4},()=>[]);
 const anchors=windows.flatMap(w=>w.donorGrid.flatMap((t,i)=>t>=w.from&&t<w.to?[{t,w,training:i%2===0}]:[]));
 for(const a of anchors.filter(x=>x.training)){const e=error(a.t,a.t*ratio,0,a.w);if(e!==null)train[quarter(a.t)]!.push(e);}
 const measure=(delta:number,voice:boolean):MeasuredRows=>{
  const samples:number[][]=Array.from({length:4},()=>[]),matchedIds:number[][]=Array.from({length:4},()=>[]),eligible=[0,0,0,0];
  if(voice){for(const a of attacks){const q=quarter(a.sourceMs);eligible[q]!++;const w=windows.find(w=>a.sourceMs>=w.from&&a.sourceMs<w.to);
   if(!w||a.preparedMs===null)continue;const e=error(a.sourceMs,a.preparedMs,delta,w);if(e!==null){samples[q]!.push(e);matchedIds[q]!.push(a.sourceMs);}}}
  else{for(const a of anchors.filter(x=>!x.training)){const q=quarter(a.t);eligible[q]!++;const e=error(a.t,a.t*ratio,delta,a.w);if(e!==null){samples[q]!.push(e);matchedIds[q]!.push(a.t);}}}
  return {scores:samples.map((v,i)=>row(v,eligible[i]!)),matchedIds};
 };
 const actualBase=measure(0,true),heldOutBase=measure(0,false),baseline=actualBase.scores,heldOutBeats=heldOutBase.scores;
 const report={...empty(),coverage,baseline,heldOutBeats};
 if(coverage<.75||eachCoverage.some(v=>v<.65)||passCoverage.some(v=>v<.65)||train.some(v=>v.length<10)||
 baseline.some(r=>r.eligible<8||r.matched<Math.max(6,r.eligible*.70))||heldOutBeats.some(r=>r.matched<Math.max(10,r.eligible*.95)))return report;
 const med=train.map(x=>quantile(x,.5)!);
 const deltaFrame=frame(-quantile(train.flat(),.5)!),delta=ms(deltaFrame);
 if(med.some(x=>Math.sign(x)!==Math.sign(med[0]!))||Math.max(...med)-Math.min(...med)>20||
 Math.abs(delta)<15||Math.abs(delta)>120||entryFrame+deltaFrame<0)return {...report,status:"unchanged",reason:"No consistent safe whole-performance entry shift was verified."};
 // Avoid moving an observed articulation across a physical backing restart.
 if(attacks.some(a=>seamsMs.some(s=>Math.abs(entry+(a.preparedMs??a.sourceMs*ratio)-s)<=Math.abs(delta)+100)))
  return {...report,status:"unchanged",reason:"The suggested offset could change articulation across a backing restart."};
 const actualNext=measure(delta,true),heldOutNext=measure(delta,false),candidate=actualNext.scores,candidateHeldOutBeats=heldOutNext.scores;
 const improves=(before:Row[],after:Row[],mean:number,p90:number)=>before.every((a,i)=>{
  const b=after[i]!;return b.matched===a.matched&&a.meanMs!==null&&a.p90Ms!==null&&b.meanMs!==null&&b.p90Ms!==null&&
   a.meanMs-b.meanMs>=12&&a.p90Ms-b.p90Ms>=8&&b.meanMs<=mean&&b.p90Ms<=p90;
 });
 const next={...report,candidate,candidateHeldOutBeats};
 if(JSON.stringify(actualBase.matchedIds)!==JSON.stringify(actualNext.matchedIds)||JSON.stringify(heldOutBase.matchedIds)!==JSON.stringify(heldOutNext.matchedIds)||!improves(baseline,candidate,32,55)||!improves(heldOutBeats,candidateHeldOutBeats,28,55))return {...next,status:"unchanged",reason:"Withheld beats and actual vocal articulations did not all improve."};
 return {...next,status:"improved",reason:"One offset improved separately observed articulations and withheld beats in all four quarters.",proposedEntryFrame:entryFrame+deltaFrame};
}
/** Preserve the complete vocal and every native backing source, clock,
 * first pass and repeat boundary. Only the last backing prefix may grow or
 * shrink; do not create a new repeat or trim the full original backing. */
export function shiftWholeVocalEntry(plan:NativeRoleClockPlan,entryFrame:number):NativeRoleClockPlan|null{
 const v=plan.roles.find(r=>r.role==="vocals"),backing=plan.roles.filter(r=>r.native);
 if(Object.keys(plan).some(k=>!["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles"].includes(k))||!v||v.native||plan.roles.length!==4||backing.length!==3||v.passes.length!==1||v.warpPoints||v.renderMode||v.quietPhraseRotation||
 v.pitchSemitones!==0||v.passes[0]!.timelineStartFrame!==v.entryFrame||v.passes[0]!.durationFrames!==v.preparedOutputFrames||
 v.passes[0]!.sourceOffsetFrame!==0||v.passes[0]!.sourceDurationFrames!==v.preparedSourceFrames||
 !Number.isSafeInteger(entryFrame)||entryFrame<0||Math.abs(entryFrame-v.entryFrame)>5292)return null;
 const n=backing[0]!.preparedSourceFrames,total=Math.max(n,entryFrame+v.preparedOutputFrames);
 if(!Number.isSafeInteger(n)||n<=0||!Number.isSafeInteger(total)||total>44100*900||plan.durationFrames!==Math.max(n,v.entryFrame+v.preparedOutputFrames))return null;
 const count=Math.ceil(total/n);
 if(backing.some(r=>r.sourceId!==plan.leadSourceId||r.durationRatio!==1||r.pitchSemitones!==0||r.preparedSourceFrames!==n||r.preparedOutputFrames!==n||r.entryFrame!==0||
 r.passes.length!==count||r.passes.some((p,i)=>p.timelineStartFrame!==i*n||p.durationFrames!==Math.min(n,plan.durationFrames-i*n)||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==p.durationFrames||p.tempoMap!==null)))return null;
 return {...plan,durationFrames:total,roles:plan.roles.map(r=>r===v?{...r,entryFrame,passes:[{...r.passes[0]!,timelineStartFrame:entryFrame}]}:
  {...r,passes:r.passes.map((p,i)=>i===count-1?{...p,durationFrames:total-i*n,sourceDurationFrames:total-i*n}:p)})};
}
export function fitWholeVocalPocket(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[],witnesses:readonly LocalVocalClockWitness[]):{plan:NativeRoleClockPlan;report:WholeVocalPocketReport|null}{
 const v=plan.roles.find(r=>r.role==="vocals"),b=plan.roles.find(r=>r.role==="drums");
 if(!v||!b||v.native||!b.native||v.preparedSourceFrames<44100*45||v.preparedSourceFrames>44100*300)return {plan,report:null};
 // A repeated vocal prefix must never be mistaken for part of the first
 // complete performance. Inspect that complete pass separately while
 // keeping the repeat, entry, native backing, and approved timing intact.
 const first=v.passes[0],repeat=v.passes[1];
 const repeated=plan.roles.length===4&&v.passes.length===2&&!!first&&!!repeat&&
  v.pitchSemitones===0&&!v.renderMode&&!v.warpPoints&&!v.quietPhraseRotation&&!v.restartGapFrames&&
  first.timelineStartFrame===v.entryFrame&&first.sourceOffsetFrame===0&&first.sourceDurationFrames===v.preparedSourceFrames&&
  first.durationFrames===v.preparedOutputFrames&&repeat.timelineStartFrame===first.timelineStartFrame+first.durationFrames&&
  repeat.sourceOffsetFrame===0&&repeat.durationFrames>0&&repeat.durationFrames<v.preparedOutputFrames&&
  repeat.sourceDurationFrames===Math.ceil(repeat.durationFrames/v.durationRatio)&&repeat.timelineStartFrame+repeat.durationFrames===plan.durationFrames&&
  plan.roles.filter(r=>r!==v).every(r=>r.native&&r.sourceId===plan.leadSourceId&&r.durationRatio===1&&r.pitchSemitones===0&&
    r.entryFrame===0&&r.passes.length===1&&r.passes[0]!.timelineStartFrame===0&&r.passes[0]!.sourceOffsetFrame===0&&
    r.passes[0]!.durationFrames===plan.durationFrames&&r.passes[0]!.sourceDurationFrames===plan.durationFrames);
 // The refined clock is also an accepted decision, not a permission to
 // change entry based on the separate coarse-clock fit.
 const reportOnly=!!plan.clockRefinement||repeated;
 if(!repeated&&!shiftWholeVocalEntry(plan,v.entryFrame))return {plan,report:null};
 const scope=repeated?{scope:"first-complete-vocal-pass" as const}:{};
 const d=clocks.find(c=>c.sourceId===v.sourceId&&c.sourceChecksumSha256===v.sourceChecksumSha256),l=clocks.find(c=>c.sourceId===b.sourceId&&c.sourceChecksumSha256===b.sourceChecksumSha256);
 const dw=witnesses.find(w=>w.sourceId===d?.sourceId&&w.sourceChecksumSha256===d.sourceChecksumSha256),lw=witnesses.find(w=>w.sourceId===l?.sourceId&&w.sourceChecksumSha256===l.sourceChecksumSha256&&w.drumChecksumSha256===b.stemChecksumSha256);
 const voice=selected.find(s=>s.role==="vocals"&&s.sourceId===v.sourceId&&s.sourceChecksumSha256===v.sourceChecksumSha256&&s.stemChecksumSha256===v.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===v.preparedSourceFrames*2);
 if(!d||!l||!dw||!lw||!voice||d.frames!==v.preparedSourceFrames||l.frames!==b.preparedSourceFrames)return {plan,report:null};
 const sourceMs=ms(d.frames),ratio=v.durationRatio,entry=ms(v.entryFrame),windows:Window[]=[];
 const pulseComparison=plan.clockRefinement?resolveWholePocketPulseRelation(plan.clockRefinement,ratio):null;
 const rawD=dominantLocalClockAttacks(dw.rawAttacks),drumD=dominantLocalClockAttacks(dw.drumAttacks),rawL=dominantLocalClockAttacks(lw.rawAttacks),drumL=dominantLocalClockAttacks(lw.drumAttacks);
 // Fixed, non-overlapping source intervals. Split at actual backing pass
 // boundaries; a silence or short remainder remains unverified.
 let attemptedWindows=0;
 const windowEvidence:WindowEvidence[]=[];
 const inspect=(clock:NativeRoleClock,raw:readonly SelectedAttack[],drums:readonly SelectedAttack[],startMs:number,endMs:number,qualified:boolean):WindowClockEvidence=>{
  // Report the current grid even if its whole-source confidence gate fails.
  // A separate candidate is fit from independent acoustic streams and
  // measured through the existing strict held-out test. Never use this
  // report-only evaluation as a production placement permission.
  const existingRaw=measureDraftLocalClockSupport({grid:clock.beatGridMs,attacks:raw,startMs,endMs});
  const existingDrums=measureDraftLocalClockSupport({grid:clock.beatGridMs,attacks:drums,startMs,endMs});
  let independent:WindowClockEvidence["independent"]=null;
  if(!qualified){
   const {grid:_,...measured}=inspectIndependentLocalPulse({grid:clock.beatGridMs,rawAttacks:raw,drumAttacks:drums,startMs,endMs,durationMs:ms(clock.frames)});
   independent=measured;
  }
  return {confidence:clock.confidence,bpm:clock.bpm,qualified,existingRaw,existingDrums,independent};
 };
 for(const [passIndex,p] of b.passes.entries()){
  const offset=entry-ms(p.timelineStartFrame)+ms(p.sourceOffsetFrame);
  const from=Math.max(0,(200-offset)/ratio),to=Math.min(sourceMs,(ms(p.durationFrames)-200-offset)/ratio);
  if(to-from<17000)continue;
  const count=Math.max(1,Math.ceil((to-from)/32000));
  for(let j=0;j<count;j++){
   const a=from+(to-from)*j/count,z=from+(to-from)*(j+1)/count;
   if(z-a<17000)continue;attemptedWindows++;
   const da=qualifyLocalVocalPhraseClock({sourceChecksumSha256:d.sourceChecksumSha256,drumChecksumSha256:dw.drumChecksumSha256,frames:d.frames,grid:d.beatGridMs,confidence:d.confidence,rawAttacks:rawD,drumAttacks:drumD,startMs:a,endMs:z});
   const la=qualifyLocalVocalPhraseClock({sourceChecksumSha256:l.sourceChecksumSha256,drumChecksumSha256:lw.drumChecksumSha256,frames:l.frames,grid:l.beatGridMs,confidence:l.confidence,rawAttacks:rawL,drumAttacks:drumL,startMs:offset+a*ratio-150,endMs:offset+z*ratio+150});
   const donor=inspect(d,rawD,drumD,a,z,!!da),lead=inspect(l,rawL,drumL,offset+a*ratio-150,offset+z*ratio+150,!!la);
   if(da&&la&&(!plan.clockRefinement||pulseComparison?.relation==="direct"))windows.push({from:a,to:z,donorGrid:da.grid,leadGrid:la.grid.map(t=>t-offset+entry),passIndex});
   else if(pulseComparison&&dw.rawTexture&&dw.drumTexture&&lw.rawTexture&&lw.drumTexture){
    // The accepted clock supplies a candidate period, not phase. Both
    // sources must independently witness a common band phase at that same
    // period. This route remains report-only for refined arrangements.
    const {grid:dg,...ds}=inspectLocalBandPhase({mix:dw.rawTexture,drums:dw.drumTexture,periodMs:pulseComparison.donorPeriodMs,startMs:a,endMs:z,durationMs:ms(d.frames)});
    const {grid:lg,...ls}=inspectLocalBandPhase({mix:lw.rawTexture,drums:lw.drumTexture,periodMs:pulseComparison.leadPeriodMs,startMs:offset+a*ratio-150,endMs:offset+z*ratio+150,durationMs:ms(l.frames)});
    donor.spectral=ds;lead.spectral=ls;
    if(dg&&lg)windows.push({from:a,to:z,donorGrid:dg,leadGrid:lg.map(t=>t-offset+entry),passIndex});
   }
   windowEvidence.push({from:a,to:z,passIndex,donor,lead,...(pulseComparison?{pulseComparison}:{})});
  }
 }
 const covered=windows.reduce((sum,w)=>sum+w.to-w.from,0)/sourceMs;
 if(covered<.75)return {plan,report:{...assessWholeVocalPocket({sourceMs,ratio,entryFrame:v.entryFrame,windows,attemptedWindows,attacks:[],seamsMs:b.passes.slice(1).map(p=>ms(p.timelineStartFrame))}),windowEvidence,...scope}};
 const prepared=prepareWholeRoleSource(voice.pcm,ratio,0);
 if(prepared.length!==v.preparedOutputFrames*2)return {plan,report:null};
 const observed=measurePreparedVocalTiming(voice.pcm,prepared,44100,[{sourceFrame:0,outputFrame:0},{sourceFrame:d.frames,outputFrame:v.preparedOutputFrames}]);
 const attacks=(observed?.rows??[]).filter(r=>r.kind==="attack").map(r=>({sourceMs:ms(r.sourceFrame),preparedMs:r.status==="matched"&&r.lagMs!==null?ms(r.expectedOutputFrame)+r.lagMs:null}));
 const report={...assessWholeVocalPocket({sourceMs,ratio,entryFrame:v.entryFrame,windows,attemptedWindows,attacks,seamsMs:b.passes.slice(1).map(p=>ms(p.timelineStartFrame))}),windowEvidence,...scope};
 if(reportOnly)return {plan,report:report.status==="improved"?
   {...report,status:"unchanged",proposedEntryFrame:null,reason:"A local offset merits investigation, but the accepted refined or repeated arrangement remains unchanged pending independent verification."}:report};
 const fitted=report.proposedEntryFrame===null?null:shiftWholeVocalEntry(plan,report.proposedEntryFrame);
 if(report.status==="improved"&&!fitted)return {plan,report:{...report,status:"unchanged",proposedEntryFrame:null,reason:"The offset would change the backing repeat count or source geometry."}};
 return {plan:fitted??plan,report};
}
