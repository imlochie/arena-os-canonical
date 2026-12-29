import {validateNativeTripletMelodicRestart,type NativeTripletMelodicRestart} from "./native-melodic-triplet-restart";
import {weightedPulseEnvelope,measureCoherentPulse,pulseWrap} from "./native-coherent-pulse";
import {measureAliasTimelinePulse} from "./native-meter-alias";
import {measurePhysicalDrumRestartEdge} from "./native-drum-physical-clock";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
type Envelope=ReturnType<typeof weightedPulseEnvelope>;
type Pulse=NonNullable<ReturnType<typeof measureCoherentPulse>>;
type Edge=NonNullable<ReturnType<typeof measurePhysicalDrumRestartEdge>>;
type Row={strength:number;errorMs:number};
type RestartPulse={training:{strength:number;phaseDegrees:number};quarters:Row[];before:Row;head:Row;firstActive?:Row&{start:number};quietHead:boolean};
export type LegacyNativeMelodicRestart={
 kind?:undefined;
 sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;sourceFrames:number;
 bpm:number;interceptMs:number;nativeFull:Pulse;nativeDouble:Pulse;originalDouble:Pulse;
 restartFrame:number;gapFrames:number;edge:Edge;headLevels:number[];
 fullPulse:RestartPulse;doublePulse:RestartPulse;
 physicalSubdivisionOnly?:{acceptedSemanticBpm:number;originalTimeline:RestartPulse};
};
export type NativeMelodicRestart=LegacyNativeMelodicRestart|NativeTripletMelodicRestart;
const ms=(f:number)=>f/44.1;
const finite=(x:number)=>Number.isFinite(x);
// A measured subdivision is twice the physical source tempo, not a second song tempo.
const validPulse=(p:Pulse|undefined,subdivision=false)=>!!p&&p.stable&&finite(p.bpm)&&p.bpm>=(subdivision?80:40)&&p.bpm<=(subdivision?480:240)&&finite(p.train)&&p.train>=.12&&p.train<=1&&
 !!p.runner&&finite(p.runner.strength)&&p.runner.strength>=0&&p.train>=p.runner.strength*1.35&&finite(p.maxPhaseDegrees)&&p.maxPhaseDegrees<=35&&p.maxPhaseDegrees>=0&&
 p.quarters.length===4&&p.quarters.every(q=>finite(q.strength)&&q.strength>=.1&&q.strength<=1&&finite(q.phaseDegrees));
const validLevel=(x:{rmsDb:number;peakDb:number}|undefined)=>!!x&&finite(x.rmsDb)&&finite(x.peakDb)&&x.rmsDb<=x.peakDb;
const quiet=(x:{rmsDb:number;peakDb:number},rms:number,peak:number)=>x.rmsDb<=rms&&x.peakDb<=peak;
function validEdge(e:Edge|undefined){
 if(!e||![e.tail,e.end20,e.end5,e.head].every(validLevel)||!quiet(e.head,-45,-35))return false;
 return e.mode==="quiet-tail"?quiet(e.tail,-48,-35):e.mode==="verified-terminal-decay"&&quiet(e.tail,-38,-28)&&quiet(e.end20,-52,-45)&&quiet(e.end5,-52,-45)&&e.tail.rmsDb-e.end20.rmsDb>=15;
}
const validRow=(r:Row|undefined,bound:number,min=.1)=>!!r&&finite(r.strength)&&r.strength>=min&&r.strength<=1&&finite(r.errorMs)&&Math.abs(r.errorMs)<=bound;
function validRestartPulse(p:RestartPulse|undefined,levels:number[]|null,remainingMs:number){
 if(!p||!p.training||!finite(p.training.strength)||p.training.strength<.12||p.training.strength>1||!finite(p.training.phaseDegrees)||
  p.quarters.length!==4||!p.quarters.every(q=>validRow(q,35))||!validRow(p.before,60))return false;
 if(!p.head||!finite(p.head.strength)||p.head.strength<0||p.head.strength>1||!finite(p.head.errorMs))return false;
 if(p.quietHead!==(levels!==null&&levels.every(x=>x<=-40)))return false;
 return validRow(p.head,60)||p.quietHead&&!!p.firstActive&&validRow(p.firstActive,60)&&Number.isSafeInteger(p.firstActive.start)&&p.firstActive.start>=0&&p.firstActive.start%5000===0&&p.firstActive.start+20000<remainingMs;
}
/** A source may have stable subdivisions but no distinguished alternate
 * accent (e.g. measured 200 pulses/min, no independently stable 100 phase).
 * Preserve the already accepted semantic cycle of TWO physical pulses;
 * independently corroborate frequency and phase in original and drums.
 * This is not a new downbeat, rate, or permission to infer a meter. */
export function melodicSubdivisionClock(input:{acceptedSemanticBpm:number;nativeDouble:Pulse;originalDouble:Pulse}){
 const {acceptedSemanticBpm,nativeDouble:d,originalDouble:o}=input;
 if(!validPulse(d,true)||!validPulse(o,true)||!finite(acceptedSemanticBpm)||
  Math.abs(d.bpm-o.bpm)>.12||
  d.quarters.some((q,i)=>Math.abs(pulseWrap(q.phaseDegrees-o.quarters[i]!.phaseDegrees))>35))return null;
 const bpm=(d.bpm+o.bpm)/4;
 return bpm>=40&&bpm<=240&&Math.abs(bpm-acceptedSemanticBpm)<=.12?bpm:null;
}
const continuousDonor=(p:NativeRolePlacement,n:number)=>!p.native&&p.entryFrame>=0&&p.passes.length===1&&
 p.passes[0]?.timelineStartFrame===p.entryFrame&&p.passes[0]?.sourceOffsetFrame===0&&p.passes[0]?.sourceDurationFrames===p.preparedSourceFrames&&p.passes[0]?.durationFrames===p.preparedOutputFrames&&p.entryFrame+p.preparedOutputFrames===n&&
 !!p.passes[0]?.tempoMap&&p.passes[0].tempoMap.points.length>=2&&p.passes[0].tempoMap.points.every(x=>finite(x.sourceMs)&&finite(x.outputMs)&&Math.abs(x.outputMs-x.sourceMs*p.durationRatio)<.1);
/** Only the native drums repeat. The singer plays once and the complete incoming
 * melodic pair shares source timing. This is checked again on every render. */
export function validateNativeMelodicRestartPlan(plan:NativeRoleClockPlan,allowPitched=false):boolean{
 if(plan.nativeMelodicRestart?.kind==="measured-triplet-grid-v1")return validateNativeTripletMelodicRestart(plan,allowPitched);
 if(plan.nativeMelodicRestart?.kind!==undefined)return false;
 const e=plan.nativeMelodicRestart,v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other"),n=plan.durationFrames;
 if(!e||!v||!d||!b||!o||plan.roles.length!==4||plan.nativeDeepBacking||plan.nativeBackingRestart||plan.nativeMeterAlias||plan.nativeDrumPhysicalClock||
  !v.native||!d.native||b.native||o.native||v.sourceId!==plan.leadSourceId||d.sourceId!==v.sourceId||b.sourceId===v.sourceId||o.sourceId!==b.sourceId||
  d.sourceChecksumSha256!==v.sourceChecksumSha256||b.sourceChecksumSha256!==o.sourceChecksumSha256||e.sourceId!==v.sourceId||e.sourceChecksumSha256!==v.sourceChecksumSha256||e.drumChecksumSha256!==d.stemChecksumSha256||
  v.durationRatio!==1||d.durationRatio!==1||v.pitchSemitones!==0||d.pitchSemitones!==0||v.entryFrame!==0||d.entryFrame!==0||v.preparedSourceFrames!==e.sourceFrames||d.preparedSourceFrames!==e.sourceFrames||
  v.preparedOutputFrames!==e.sourceFrames||d.preparedOutputFrames!==e.sourceFrames||e.sourceFrames<44100*90||!Number.isSafeInteger(e.sourceFrames)||
  !Number.isSafeInteger(n)||n>44100*360||n<=e.sourceFrames||v.nativeBackingRestartGapFrames!==undefined||d.nativeBackingRestartGapFrames!==e.gapFrames||
  b.durationRatio!==o.durationRatio||b.pitchSemitones!==o.pitchSemitones||!allowPitched&&b.pitchSemitones!==0||!Number.isInteger(b.pitchSemitones)||Math.abs(b.pitchSemitones)>4||
  !finite(b.durationRatio)||b.durationRatio<.75||b.durationRatio>1.33||b.preparedSourceFrames!==o.preparedSourceFrames||b.preparedOutputFrames!==Math.round(b.preparedSourceFrames*b.durationRatio)||
  b.preparedOutputFrames!==o.preparedOutputFrames||!continuousDonor(b,n)||!continuousDonor(o,n)||JSON.stringify(b.passes)!==JSON.stringify(o.passes)||
  !validPulse(e.nativeDouble,true)||!validPulse(e.originalDouble,true)||Math.abs(e.nativeDouble.bpm-e.originalDouble.bpm)>.12||
  !finite(e.bpm)||e.bpm!==plan.masterBpm||
  (e.physicalSubdivisionOnly?melodicSubdivisionClock({acceptedSemanticBpm:e.physicalSubdivisionOnly.acceptedSemanticBpm,nativeDouble:e.nativeDouble,originalDouble:e.originalDouble})!==e.bpm||!e.nativeFull||e.nativeFull.stable:
    !validPulse(e.nativeFull)||Math.abs(e.bpm-(e.nativeFull.bpm+e.nativeDouble.bpm/2+e.originalDouble.bpm/2)/3)>1e-9||Math.abs(e.nativeFull.bpm-e.bpm)>.2)||!finite(e.interceptMs)||Math.abs(e.interceptMs)>60000/e.bpm*2||
  !Number.isSafeInteger(e.restartFrame)||!Number.isSafeInteger(e.gapFrames)||e.gapFrames<0||e.gapFrames>17640||e.restartFrame!==e.sourceFrames+e.gapFrames||
  e.restartFrame!==Math.round(Math.ceil(ms(e.sourceFrames)/(60000/e.bpm))*(60000/e.bpm)*44.1)||n-e.restartFrame>e.sourceFrames||ms(n-e.restartFrame)<35000||
  !validEdge(e.edge)||e.headLevels.length!==4||!e.headLevels.every(finite)||(!e.physicalSubdivisionOnly&&!validRestartPulse(e.fullPulse,e.headLevels,ms(n-e.restartFrame)))||!validRestartPulse(e.doublePulse,e.headLevels,ms(n-e.restartFrame)))return false;
 // The alternate lacks semantic accent evidence; require an extra independent
 // full original-source timeline at the same measured physical subdivision.
 // Unlike the audible drum track it may not invoke a quiet-head exception.
 if(e.physicalSubdivisionOnly){
  const raw=e.physicalSubdivisionOnly.originalTimeline;
  if(!raw||raw.quietHead||!validRestartPulse(raw,null,ms(n-e.restartFrame))||
   Math.abs(pulseWrap(raw.training.phaseDegrees-e.doublePulse.training.phaseDegrees))>35)return false;
 }
 const first={timelineStartFrame:0,durationFrames:e.sourceFrames,sourceOffsetFrame:0,sourceDurationFrames:e.sourceFrames,tempoMap:null};
 const same=(p:NativeRolePlacement,passes:NativeRolePlacement["passes"])=>JSON.stringify(p.passes)===JSON.stringify(passes);
 return same(v,[first])&&same(d,[first,{timelineStartFrame:e.restartFrame,durationFrames:n-e.restartFrame,sourceOffsetFrame:0,sourceDurationFrames:n-e.restartFrame,tempoMap:null}]);
}
/** Independently corroborate physical lead rhythm from original and isolated
 * drums. A sparse intro is not a cue to fabricate drums. Donor phase, pitch,
 * paired-attack and dynamics proof are still mandatory after this candidate. */
export type NativeMelodicRestartRefusal={stage:"geometry"|"accepted-clock"|"physical-pulse"|"semantic-phase"|"quiet-edges"|"restart-extent"|"held-out-phase";message:string;measurements?:Record<string,unknown>};
export function fitNativeMelodicRestart(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];nativeDrums:NativeRolePcm;nativeOriginal:Envelope},onRefusal?:(reason:NativeMelodicRestartRefusal)=>void):NativeRoleClockPlan|null{
 const refuse=(stage:NativeMelodicRestartRefusal["stage"],message:string,measurements?:Record<string,unknown>)=>{
  onRefusal?.({stage,message,...(measurements?{measurements}:{})});return null;
 };
 const {plan,clocks,nativeDrums,nativeOriginal}=input,d=plan.roles.find(r=>r.role==="drums"),v=plan.roles.find(r=>r.role==="vocals"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other");
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId);
 if(!lead||!d||!v||!b||!o||!d.native||!v.native||b.native||o.native||plan.durationFrames<=lead.frames||plan.durationFrames>44100*360||lead.frames<44100*90||
  d.sourceId!==lead.sourceId||v.sourceId!==lead.sourceId||b.sourceId!==o.sourceId||nativeDrums.role!=="drums"||nativeDrums.sourceId!==lead.sourceId||
  nativeDrums.sourceChecksumSha256!==lead.sourceChecksumSha256||nativeDrums.stemChecksumSha256!==d.stemChecksumSha256||nativeDrums.pcm.length!==lead.frames*2||nativeDrums.sampleRate!==44100||
  b.pitchSemitones!==0||o.pitchSemitones!==0||!continuousDonor(b,plan.durationFrames)||!continuousDonor(o,plan.durationFrames))return refuse("geometry","The current complete source geometry cannot support an extended native drum restart.");
 const span=ms(lead.frames),full=ms(plan.durationFrames),ref=refineVerifiedNativeClock({...lead,durationMs:span});
 if(!ref)return refuse("accepted-clock","No independently refined native source clock was available.");
 const drum=weightedPulseEnvelope(nativeDrums.pcm),m1=measureCoherentPulse({...drum,coarseBpm:ref.bpm}),m2=measureCoherentPulse({...drum,coarseBpm:ref.bpm*2}),r2=measureCoherentPulse({...nativeOriginal,coarseBpm:ref.bpm*2});
 if(!m1||!m2||!r2||!validPulse(m2,true)||!validPulse(r2,true)||Math.abs(m2.bpm-r2.bpm)>.12)return refuse("physical-pulse","The original and isolated drum subdivision did not corroborate a stable physical pulse.",{acceptedSemanticBpm:ref.bpm,nativeFull:m1,nativeDouble:m2,originalDouble:r2});
 const ordinary=validPulse(m1);
 // Only a specifically unsupported semantic phase can use this alternate,
 // never a conflicting stable one or a different tempo.
 const physical=!ordinary&&!m1.stable?melodicSubdivisionClock({acceptedSemanticBpm:ref.bpm,nativeDouble:m2,originalDouble:r2}):null;
 if(!ordinary&&physical===null)return refuse("semantic-phase","The native accent phase is unverified and the physical subdivision cannot independently preserve its accepted cycle.",{acceptedSemanticBpm:ref.bpm,nativeFull:m1,nativeDouble:m2,originalDouble:r2});
 const bpm=ordinary?(m1.bpm+m2.bpm/2+r2.bpm/2)/3:physical!,period=60000/bpm;
 const restartFrame=Math.round(Math.ceil(span/period)*period*44.1),restart=ms(restartFrame),gapFrames=restartFrame-lead.frames,edge=measurePhysicalDrumRestartEdge(nativeDrums.pcm);
 if(!edge)return refuse("quiet-edges","The original drum head and terminal decay cannot be verified as a safe repeat boundary.",{bpm,physicalSubdivisionOnly:!ordinary,restartFrame,gapFrames});
 if(gapFrames<0||gapFrames>17640||plan.durationFrames-restartFrame>lead.frames||full-restart<35000)return refuse("restart-extent","The complete donor cannot fit the verified bounded native restart extent.",{bpm,physicalSubdivisionOnly:!ordinary,restartFrame,gapFrames,remainingMs:full-restart});
 const level=(lo:number,hi:number)=>{let ss=0,n=0;for(let i=Math.round(lo*44.1)*2;i<Math.min(nativeDrums.pcm.length,Math.round(hi*44.1)*2);i++){ss+=nativeDrums.pcm[i]!*nativeDrums.pcm[i]!;n++;}return 10*Math.log10(Math.max(1e-20,ss/Math.max(1,n)));};
 const headLevels=[0,5000,10000,15000].map(t=>level(t,t+5000));
 const measure=(bpm:number,env:Envelope=drum,raw=false):RestartPulse=>{
  const period=60000/bpm,training=measureAliasTimelinePulse(env,[0],bpm,0,span/2);
  const at=(lo:number,hi:number)=>{const q=measureAliasTimelinePulse(env,[0,restart],bpm,lo,hi);return {strength:q.strength,errorMs:pulseWrap(q.phaseDegrees-training.phaseDegrees)/360*period};};
  const quarters=[0,1,2,3].map(i=>at(full*i/4,full*(i+1)/4)),before=at(span-20000,span),head=at(restart,Math.min(full,restart+20000));
  let firstActive:RestartPulse["firstActive"];
  for(let s=0;!raw&&restart+s+20000<full;s+=5000){const p=at(restart+s,restart+s+20000);if(p.strength>=.1&&Math.abs(p.errorMs)<=60&&level(s,s+20000)>-40){firstActive={start:s,...p};break;}}
  return {training,quarters,before,head,quietHead:!raw&&headLevels.every(v=>v<=-40),...(firstActive?{firstActive}:{})};
 };
 const nativeMelodicRestart:LegacyNativeMelodicRestart={sourceId:lead.sourceId,sourceChecksumSha256:lead.sourceChecksumSha256,drumChecksumSha256:nativeDrums.stemChecksumSha256,
  sourceFrames:lead.frames,bpm,interceptMs:ref.interceptMs,nativeFull:m1,nativeDouble:m2,originalDouble:r2,restartFrame,gapFrames,edge,headLevels,fullPulse:measure(bpm),doublePulse:measure(bpm*2),...(!ordinary?{physicalSubdivisionOnly:{acceptedSemanticBpm:ref.bpm,originalTimeline:measure(bpm*2,nativeOriginal,true)}}:{})};
 const first={timelineStartFrame:0,durationFrames:lead.frames,sourceOffsetFrame:0,sourceDurationFrames:lead.frames,tempoMap:null};
 const result={...plan,masterBpm:bpm,nativeMelodicRestart,roles:plan.roles.map(r=>r.role==="drums"?{...r,nativeBackingRestartGapFrames:gapFrames,passes:[first,{timelineStartFrame:restartFrame,durationFrames:plan.durationFrames-restartFrame,sourceOffsetFrame:0,sourceDurationFrames:plan.durationFrames-restartFrame,tempoMap:null}]}:r)};
 return validateNativeMelodicRestartPlan(result)?result:refuse("held-out-phase","The proposed restart does not preserve independently held-out source rhythm and exact arrangement geometry.",{bpm,physicalSubdivisionOnly:!ordinary,restartFrame,gapFrames,fullPulse:nativeMelodicRestart.fullPulse,doublePulse:nativeMelodicRestart.doublePulse,originalTimeline:nativeMelodicRestart.physicalSubdivisionOnly?.originalTimeline});
}
export function nativeMelodicRestartGrid(plan:NativeRoleClockPlan):number[]|null{
 if(!validateNativeMelodicRestartPlan(plan,true)||plan.nativeMelodicRestart?.kind==="measured-triplet-grid-v1")return null;
 const e=plan.nativeMelodicRestart!,period=60000/e.bpm,grid:number[]=[];
 for(let k=Math.ceil(-e.interceptMs/period);e.interceptMs+k*period<=ms(plan.durationFrames);k++)grid.push(e.interceptMs+k*period);
 return grid;
}
