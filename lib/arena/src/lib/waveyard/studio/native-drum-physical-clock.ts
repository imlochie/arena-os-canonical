import {weightedPulseEnvelope,weightedPulseEnvelopeSet,measureCoherentPulse,pulseWrap} from "./native-coherent-pulse";
import {measureRetainedPocketRegression} from "./native-retained-pocket";
import {measureAliasTimelinePulse} from "./native-meter-alias";
import {prepareWholeRoleSource,taperPreparedRoleRange,donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const ms=(frames:number)=>frames/44.1;
const db=(a:number)=>20*Math.log10(Math.max(a,1e-10));
type Envelope=ReturnType<typeof weightedPulseEnvelope>;
type Pulse=NonNullable<ReturnType<typeof measureCoherentPulse>>;
export type PhysicalSourcePulse={sourceId:string;checksum:string;frames:number;nominalBpm:number;double:Pulse|null;half:Pulse|null};
type Level={rmsDb:number;peakDb:number};
const level=(pcm:Float32Array,start:number,end:number):Level=>{
 let power=0,peak=0;
 for(let i=start*2;i<end*2;i++){const x=pcm[i]!;if(!Number.isFinite(x))return {rmsDb:Infinity,peakDb:Infinity};power+=x*x;peak=Math.max(peak,Math.abs(x));}
 return {rmsDb:db(Math.sqrt(power/((end-start)*2))),peakDb:db(peak)};
};
const quiet=(x:Level,rms:number,peak:number)=>x.rmsDb<=rms&&x.peakDb<=peak;
/** The recorded source ending remains complete. For a decaying tail, check
 * the terminal samples AND quiet new head rather than classifying an entire
 * 100ms window as silence. No gain or timing edits to the recorded tail. */
export function measurePhysicalDrumRestartEdge(pcm:Float32Array){
 const f=pcm.length/2;if(!Number.isSafeInteger(f)||f<44100)return null;
 const tail=level(pcm,f-4410,f),end20=level(pcm,f-882,f),end5=level(pcm,f-221,f),head=level(pcm,0,4410);
 const strictlyQuiet=quiet(tail,-48,-35)&&quiet(head,-45,-35);
 const naturalDecay=quiet(tail,-38,-28)&&quiet(end20,-52,-45)&&quiet(end5,-52,-45)&&tail.rmsDb-end20.rmsDb>=15&&quiet(head,-45,-35);
 return strictlyQuiet||naturalDecay?{tail,end20,end5,head,mode:strictlyQuiet?"quiet-tail" as const:"verified-terminal-decay" as const}:null;
}
const min=(p:Pulse)=>Math.min(...p.quarters.map(q=>q.strength));
const strong=(p:Pulse|null,train=.16,quarter=.10,phase=35)=>!!p&&p.train>=train&&min(p)>=quarter&&p.maxPhaseDegrees<=phase&&!!p.runner&&p.train>=p.runner.strength*1.35;
const fit=(e:Envelope,coarseBpm:number)=>measureCoherentPulse({...e,coarseBpm});
export function analysePhysicalDrumSource(sourceId:string,checksum:string,pcm:Float32Array,nominalBpm:number):PhysicalSourcePulse{
 const e=weightedPulseEnvelope(pcm);
 return {sourceId,checksum,frames:pcm.length/2,nominalBpm,double:fit(e,nominalBpm*2),half:fit(e,nominalBpm/2)};
}
type Input={leadBpm:number;donorBpm:number;leadFrames:number;donorFrames:number;baselineRatio:number;baselineEntryFrame:number;
 leadOriginal:Envelope|PhysicalSourcePulse;donorOriginal:Envelope|PhysicalSourcePulse;leadDrums:Envelope;nativeBass:Float32Array;nativeOther:Float32Array;donorDrums:Float32Array;};
type Row={fullErrorMs:number;doubleErrorMs:number;nativeFullStrength:number;nativeDoubleStrength:number;donorFullStrength:number;donorDoubleStrength:number;bassHalfStrength:number};
export function analysePhysicalDrumClock(input:Input){
 const {leadFrames,donorFrames,leadBpm,donorBpm,baselineRatio,baselineEntryFrame}=input;
 if(![leadFrames,donorFrames,baselineEntryFrame].every(Number.isSafeInteger)||leadFrames<44100*90||donorFrames<=leadFrames||baselineRatio<.92||baselineRatio>1.08||
  baselineEntryFrame<0||input.nativeBass.length!==leadFrames*2||input.nativeOther.length!==leadFrames*2||input.donorDrums.length!==donorFrames*2)return {reason:"outside complete extended drum-only scope"};
 const ld=input.leadDrums,dd=weightedPulseEnvelope(input.donorDrums),bass=weightedPulseEnvelope(input.nativeBass);
 const l=fit(ld,leadBpm*2),d=fit(dd,donorBpm*2),lh=fit(bass,leadBpm/2),lr="double" in input.leadOriginal?input.leadOriginal.double:fit(input.leadOriginal,leadBpm*2),lrh="half" in input.leadOriginal?input.leadOriginal.half:fit(input.leadOriginal,leadBpm/2),dr="double" in input.donorOriginal?input.donorOriginal.double:fit(input.donorOriginal,donorBpm*2);
 const evidence={leadDrumDouble:l,donorDrumDouble:d,retainedBassHalf:lh,leadOriginalDouble:lr,leadOriginalHalf:lrh,donorOriginalDouble:dr};
 if(!l||!d||!lh||!lr||!lrh||!dr||!strong(l)||!strong(d)||!strong(lh,.14,.10,45)||
  !(strong(lr,.10,.075,45)&&Math.abs(l.bpm-lr.bpm)<=.16||strong(lrh,.10,.075,40)&&Math.abs(l.bpm-lrh.bpm*4)<=.16)||!strong(dr,.10,.075,45)||
  Math.abs(l.bpm-lh.bpm*4)>.16||Math.abs(d.bpm-dr.bpm)>.16)return {reason:"physical subdivision unverified",evidence};
 const bpm=l.bpm/2,ratio=d.bpm/l.bpm,period=60000/bpm,leadSpan=ms(leadFrames);
 if(Math.abs(ratio-baselineRatio)>.008||Math.abs(ratio-baselineRatio)<.0003||ratio<.92||ratio>1.08)return {reason:"ratio is already same or outside bounded refinement",evidence,ratio};
 const restartFrame=Math.round(Math.ceil(leadSpan/(2*period))*2*period*44.1),gap=restartFrame-leadFrames;
 const tailBass=measurePhysicalDrumRestartEdge(input.nativeBass),tailOther=measurePhysicalDrumRestartEdge(input.nativeOther);
 if(gap<=0||gap>17640||!tailBass||!tailOther)return {reason:"no safe complete native backing restart",evidence,ratio,gap,tailBass,tailOther};
 const prepare=(ratio:number)=>{
  const out=prepareWholeRoleSource(input.donorDrums,ratio,0),frames=Math.round(donorFrames*ratio);
  if(out.length!==frames*2)return null;
  const extent={sourceFrames:donorFrames,preparedFrames:frames,timelineStartFrame:0,clipFrames:frames,pitchSemitones:0,taper:true};
  if(!taperPreparedRoleRange(out,extent,0,frames))return null;
  return {frames,bands:weightedPulseEnvelopeSet(out)};
 };
 const current=prepare(baselineRatio),next=prepare(ratio);if(!current||!next)return {reason:"actual prepared clock mismatch",evidence};
 const currentEnv={frames:current.frames,env:current.bands.all},nextEnv={frames:next.frames,env:next.bands.all};
 const phase=measureAliasTimelinePulse,mod=(a:number,b:number)=>(a%b+b)%b;
 const lp=phase(ld,[0],bpm*2,0,leadSpan/2),dp=phase(nextEnv.env,[0],bpm*2,0,leadSpan/2);
 const lf=phase(ld,[0],bpm,0,leadSpan/2),df=phase(nextEnv.env,[0],bpm,0,leadSpan/2);
 if(Math.min(lp.strength,dp.strength,lf.strength,df.strength)<.10)return {reason:"weak first half entry phase",evidence};
 const baseEntry=mod(dp.phaseDegrees-lp.phaseDegrees,360)/360*period/2;
 const err=(e:number)=>Math.abs(pulseWrap(df.phaseDegrees-lf.phaseDegrees-360*e/period));
 const entryFrame=Math.round([baseEntry,baseEntry+period/2].sort((a,b)=>err(a)-err(b))[0]!*44.1);
 const durationFrames=next.frames+entryFrame;
 if(durationFrames<=restartFrame||durationFrames-restartFrame>leadFrames)return {reason:"new extent not bounded",evidence};
 const score=(prep:{frames:number;env:Envelope},entry:number,restart:number)=>{
   const full=ms(entry+prep.frames),offsets=[0,ms(restart)],e=ms(entry);
   const row=(lo:number,hi:number):Row=>{
    const n=phase(ld,offsets,bpm,lo,hi),d=phase(prep.env,[e],bpm,lo,hi),n2=phase(ld,offsets,bpm*2,lo,hi),d2=phase(prep.env,[e],bpm*2,lo,hi),
      b=phase(bass,offsets,bpm/2,lo,hi);
    return {fullErrorMs:pulseWrap(d.phaseDegrees-n.phaseDegrees)/360*period,doubleErrorMs:pulseWrap(d2.phaseDegrees-n2.phaseDegrees)/360*period/2,
     nativeFullStrength:n.strength,nativeDoubleStrength:n2.strength,donorFullStrength:d.strength,donorDoubleStrength:d2.strength,bassHalfStrength:b.strength};
   };
   const quarters=Array.from({length:4},(_,i)=>row(i*full/4,(i+1)*full/4));
   const seams=[[ms(restart)-25000,ms(restart)-5000],[ms(restart)+5000,Math.min(full,ms(restart)+25000)],[ms(restart)+25000,full]]
    .filter(([a,b])=>b!-a!>5000).map(([a,b])=>row(a!,b!));
   return {quarters,seams};
 };
 const before=score(currentEnv,baselineEntryFrame,leadFrames),after=score(nextEnv,entryFrame,restartFrame);
 const support=(r:Row)=>r.nativeFullStrength>=.10&&r.nativeDoubleStrength>=.10&&r.donorFullStrength>=.10&&r.donorDoubleStrength>=.10&&r.bassHalfStrength>=.07;
 const result={evidence,leadBpm:bpm,donorBpm:d.bpm/2,ratio,entryFrame,durationFrames,preparedFrames:next.frames,restartFrame,gapFrames:gap,tailBass,tailOther,before,after};
 if(before.quarters.filter(q=>Math.abs(q.fullErrorMs)>70||Math.abs(q.doubleErrorMs)>50).length<2||
   !after.quarters.every(q=>support(q)&&Math.abs(q.fullErrorMs)<=50&&Math.abs(q.doubleErrorMs)<=35)||
   !after.seams.every(q=>support(q)&&Math.abs(q.fullErrorMs)<=60&&Math.abs(q.doubleErrorMs)<=50))
  return {reason:"actual complete phase proof refused",...result};
 const retainedPocket=measureRetainedPocketRegression({bpm,nativeFrames:leadFrames,
  nativeBass:weightedPulseEnvelopeSet(input.nativeBass),nativeOther:weightedPulseEnvelopeSet(input.nativeOther),
  baseline:{bands:current.bands,entryFrame:baselineEntryFrame,restartFrame:leadFrames,endFrame:baselineEntryFrame+current.frames},
  candidate:{bands:next.bands,entryFrame,restartFrame,endFrame:durationFrames}});
 if(retainedPocket.status==="regression")return {reason:"retained melodic pocket regression",retainedPocket,...result};
 return {reason:"eligible physical drum clock",retainedPocket,...result};
}


type Edge=NonNullable<ReturnType<typeof measurePhysicalDrumRestartEdge>>;
type PhaseSummary={quarters:Row[];seams:Row[]};
export type NativeDrumPhysicalClockEvidence={
 nominalLeadBpm:number;nominalDonorBpm:number;leadBpm:number;donorBpm:number;durationRatio:number;
 entryFrame:number;preparedFrames:number;before:PhaseSummary;after:PhaseSummary;
 backingRestart:{restartFrame:number;gapFrames:number;tailBass:Edge;tailOther:Edge};
};
const finite=(n:number)=>Number.isFinite(n);
function validEdge(e:Edge|undefined){
 if(!e||![e.tail,e.end20,e.end5,e.head].every(x=>x&&finite(x.rmsDb)&&finite(x.peakDb)))return false;
 if(e.mode==="quiet-tail")return quiet(e.tail,-48,-35)&&quiet(e.head,-45,-35);
 return e.mode==="verified-terminal-decay"&&quiet(e.tail,-38,-28)&&quiet(e.end20,-52,-45)&&quiet(e.end5,-52,-45)&&
  e.tail.rmsDb-e.end20.rmsDb>=15&&quiet(e.head,-45,-35);
}
const validRow=(r:Row,full:number,double:number)=>r&&finite(r.fullErrorMs)&&finite(r.doubleErrorMs)&&Math.abs(r.fullErrorMs)<=full&&Math.abs(r.doubleErrorMs)<=double&&
 [r.nativeFullStrength,r.nativeDoubleStrength,r.donorFullStrength,r.donorDoubleStrength].every(x=>finite(x)&&x>=.10&&x<=1)&&finite(r.bassHalfStrength)&&r.bassHalfStrength>=.07&&r.bassHalfStrength<=1;
export function validatePhysicalDrumClockPlan(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeDrumPhysicalClock;
 if(!p)return false;
 if(plan.nativeMeterAlias||plan.nativeBackingRestart||plan.nativeDeepBacking||plan.crossPulse||plan.nativeCoherentRhythm||plan.nativeFusedBass||plan.nativeDrumEntry||
  ![p.nominalLeadBpm,p.nominalDonorBpm,p.leadBpm,p.donorBpm,p.durationRatio].every(finite)||p.leadBpm<=0||p.donorBpm<=0||
  p.durationRatio<.92||p.durationRatio>1.08||Math.abs(p.donorBpm/p.leadBpm-p.durationRatio)>1e-9||plan.masterBpm!==p.leadBpm||
  !p.before||!Array.isArray(p.before.quarters)||p.before.quarters.length!==4||p.before.quarters.filter(q=>q&&finite(q.fullErrorMs)&&finite(q.doubleErrorMs)&&(Math.abs(q.fullErrorMs)>70||Math.abs(q.doubleErrorMs)>50)).length<2||
  !p.after||!Array.isArray(p.after.quarters)||p.after.quarters.length!==4||!p.after.quarters.every(r=>validRow(r,50,35))||!Array.isArray(p.after.seams)||p.after.seams.length<2||!p.after.seams.every(r=>validRow(r,60,50)))return false;
 const voice=plan.roles.find(r=>r.role==="vocals"),drums=plan.roles.find(r=>r.role==="drums"),bass=plan.roles.find(r=>r.role==="bass"),other=plan.roles.find(r=>r.role==="other");
 const restart=p.backingRestart;
 if(!voice||!drums||!bass||!other||plan.roles.length!==4||!restart||!validEdge(restart.tailBass)||!validEdge(restart.tailOther)||
  !Number.isSafeInteger(restart.gapFrames)||restart.gapFrames<=0||restart.gapFrames>17640||!Number.isSafeInteger(p.entryFrame)||p.entryFrame<0||
  !voice.native||voice.sourceId!==plan.leadSourceId||voice.passes.length!==1||voice.nativeBackingRestartGapFrames!==undefined||
  drums.native||drums.sourceId===plan.leadSourceId||drums.pitchSemitones!==0||drums.durationRatio!==p.durationRatio||drums.entryFrame!==p.entryFrame||
  drums.preparedOutputFrames!==p.preparedFrames||p.preparedFrames!==Math.round(drums.preparedSourceFrames*p.durationRatio)||drums.passes.length!==1||drums.passes[0]?.sourceDurationFrames!==drums.preparedSourceFrames||drums.passes[0]?.durationFrames!==p.preparedFrames||drums.passes[0]?.timelineStartFrame!==p.entryFrame||drums.passes[0]?.sourceOffsetFrame!==0||
  plan.durationFrames!==p.entryFrame+p.preparedFrames||restart.restartFrame!==voice.preparedSourceFrames+restart.gapFrames||
  restart.restartFrame!==Math.round(Math.ceil(ms(voice.preparedSourceFrames)/(120000/p.leadBpm))*(120000/p.leadBpm)*44.1))return false;
 return [bass,other].every(r=>r.native&&r.sourceId===plan.leadSourceId&&r.preparedSourceFrames===voice.preparedSourceFrames&&
  r.nativeBackingRestartGapFrames===restart.gapFrames&&r.passes.length===2&&r.passes[1]?.timelineStartFrame===restart.restartFrame);
}
/** Independently refine an already accepted extended drums-only plan, not a
 * generic BPM override. Current checksums are bound before audio analysis. */
export function fitNativeDrumPhysicalClock(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];
 nativeDrums:NativeRolePcm;donorDrums:NativeRolePcm;nativeBass:NativeRolePcm;nativeOther:NativeRolePcm;
 originals:readonly PhysicalSourcePulse[]}):NativeRoleClockPlan{
 const {plan,clocks,nativeDrums,donorDrums,nativeBass,nativeOther}=input;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===donorDrums.sourceId);
 const drum=plan.roles.find(r=>r.role==="drums"&&!r.native),bass=plan.roles.find(r=>r.role==="bass"&&r.native),other=plan.roles.find(r=>r.role==="other"&&r.native),voice=plan.roles.find(r=>r.role==="vocals"&&r.native);
 const valid=(s:NativeRolePcm,r:NativeRolePlacement,c:NativeRoleClock)=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===c.frames*2;
 if(!lead||!donor||!drum||!bass||!other||!voice||plan.roles.length!==4||clocks.length!==2||plan.durationFrames<=lead.frames||donor.frames<=lead.frames||
  plan.nativeDeepBacking||plan.nativeMeterAlias||plan.nativeBackingRestart||plan.crossPulse||plan.nativeDrumEntry||drum.pitchSemitones!==0||drum.passes.length!==1||
  drum.passes[0]?.sourceDurationFrames!==donor.frames||!valid(donorDrums,drum,donor)||!valid(nativeBass,bass,lead)||!valid(nativeOther,other,lead)||
  nativeDrums.role!=="drums"||nativeDrums.sourceId!==lead.sourceId||nativeDrums.sourceChecksumSha256!==lead.sourceChecksumSha256||
  !/^[a-f0-9]{64}$/i.test(nativeDrums.stemChecksumSha256)||nativeDrums.pcm.length!==lead.frames*2||nativeDrums.sampleRate!==44100)return plan;
 const original=(c:NativeRoleClock)=>input.originals.find(o=>o.sourceId===c.sourceId&&o.checksum===c.sourceChecksumSha256&&o.frames===c.frames&&o.nominalBpm===c.bpm);
 const l=original(lead),d=original(donor);if(!l||!d)return plan;
 const q=analysePhysicalDrumClock({leadBpm:lead.bpm,donorBpm:donor.bpm,leadFrames:lead.frames,donorFrames:donor.frames,
  baselineRatio:drum.durationRatio,baselineEntryFrame:drum.entryFrame,leadOriginal:l,donorOriginal:d,leadDrums:weightedPulseEnvelope(nativeDrums.pcm),
  nativeBass:nativeBass.pcm,nativeOther:nativeOther.pcm,donorDrums:donorDrums.pcm});
 if(!("after" in q)||q.reason!=="eligible physical drum clock"||!q.after||!q.before||!q.tailBass||!q.tailOther||
  q.leadBpm===undefined||q.donorBpm===undefined||q.ratio===undefined||q.entryFrame===undefined||q.preparedFrames===undefined||
  q.durationFrames===undefined||q.restartFrame===undefined||q.gapFrames===undefined)return plan;
 const map=donorClipTempoMap(ms(donor.frames),ms(q.preparedFrames),q.ratio);if(!map)return plan;
 const info:NativeDrumPhysicalClockEvidence={nominalLeadBpm:lead.bpm,nominalDonorBpm:donor.bpm,leadBpm:q.leadBpm,donorBpm:q.donorBpm,
  durationRatio:q.ratio,entryFrame:q.entryFrame,preparedFrames:q.preparedFrames,before:q.before,after:q.after,
  backingRestart:{restartFrame:q.restartFrame,gapFrames:q.gapFrames,tailBass:q.tailBass,tailOther:q.tailOther}};
 const {durationFrames,leadBpm,ratio,entryFrame,preparedFrames,restartFrame,gapFrames}=q;
 const extent=durationFrames-restartFrame;
 const next:NativeRoleClockPlan={...plan,durationFrames,masterBpm:leadBpm,nativeDrumPhysicalClock:info,
  roles:plan.roles.map(r=>r.role==="drums"?{...r,durationRatio:ratio,entryFrame,preparedOutputFrames:preparedFrames,
   passes:[{timelineStartFrame:entryFrame,durationFrames:preparedFrames,sourceOffsetFrame:0,sourceDurationFrames:donor.frames,tempoMap:map}]}:
  r.role==="vocals"?r:{...r,nativeBackingRestartGapFrames:gapFrames,
   passes:[{...r.passes[0]!},{timelineStartFrame:restartFrame,durationFrames:extent,sourceOffsetFrame:0,sourceDurationFrames:extent,tempoMap:null}]})};
 delete next.clockRefinement;delete next.octaveSnapCorrection;
 return validatePhysicalDrumClockPlan(next)?next:plan;
}
