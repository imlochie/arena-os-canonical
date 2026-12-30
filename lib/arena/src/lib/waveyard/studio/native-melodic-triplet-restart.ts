/** Alternate complete-donor continuation for a physically triplet-based
 * retained rhythm. The accepted source grid remains non-affine; source
 * frames are never moved, resampled, trimmed, or reordered. The measured
 * subdivision is not a new tempo or a fabricated semantic downbeat. */
import {measureRoleBandNovelty} from "./native-melodic-cross-meter";
import {measurePhysicalDrumRestartEdge} from "./native-drum-physical-clock";
import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

const RATE=44100,WIN=8000,ms=(frames:number)=>frames/44.1;
const finite=Number.isFinite,wrap=(v:number)=>((v+180)%360+360)%360-180;
const median=(a:readonly number[])=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]??NaN;
const hash=(s:string)=>/^[a-f0-9]{64}$/.test(s);
type Pulse={strength:number;phaseDegrees:number;straightStrength:number};
type BandPair={original:Pulse;drum:Pulse};
export type TripletWindow={startMs:number;drumRmsDb:number;bands:[BandPair,BandPair]};
type Training={original:number;drum:number}[];
type Edge=NonNullable<ReturnType<typeof measurePhysicalDrumRestartEdge>>;
export type NativeTripletMelodicRestart={
 kind:"measured-triplet-grid-v1";gridOrigin?:"original-source";sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;sourceFrames:number;
 restartFrame:number;gapFrames:number;edge:Edge;
 leadGroupBeats:2|3;donorGroupBeats:2|3;groupPeriodMs:number;subdivisionMs:number;physicalErrorMs:number;
 sourceGridMs:number[];windows:TripletWindow[];training:Training;
};
const validGrid=(g:readonly number[],duration:number)=>{
 if(g.length<40||g.length>5000||!g.every((v,i)=>finite(v)&&v>=0&&v<=duration+2&&(!i||v>g[i-1]!))||
  (g.at(-1)!-g[0]!)/duration<.85)return false;
 const intervals=g.slice(1).map((v,i)=>v-g[i]!),mid=median(intervals);
 return mid>=250&&mid<=1500&&intervals.every(v=>v>=mid*.65&&v<=mid*1.35);
};
const active=(w:TripletWindow)=>w.drumRmsDb>-40;
function circularMean(values:number[]){
 const radians=values.map(v=>v*Math.PI/180);
 return Math.atan2(radians.reduce((n,v)=>n+Math.sin(v),0),radians.reduce((n,v)=>n+Math.cos(v),0))*180/Math.PI;
}
function trainingFor(windows:TripletWindow[],durationMs:number):Training{
 const rows=windows.filter(w=>active(w)&&w.startMs+WIN/2<durationMs/2);
 return [0,1].map(b=>({original:circularMean(rows.map(w=>w.bands[b]!.original.phaseDegrees)),drum:circularMean(rows.map(w=>w.bands[b]!.drum.phaseDegrees))}));
}
function pulsesAccepted(windows:TripletWindow[],training:Training,durationMs:number,subdivisionMs:number){
 if(!Array.isArray(windows)||!Array.isArray(training)||windows.length!==Math.floor(durationMs/WIN)||training.length!==2||
  windows.some((w,i)=>!w||w.startMs!==i*WIN||!finite(w.drumRmsDb)||!Array.isArray(w.bands)||w.bands.length!==2||
    w.bands.some(b=>!b||[b.original,b.drum].some(p=>!p||![p.strength,p.phaseDegrees,p.straightStrength].every(finite)||p.strength<0||p.strength>1||
      p.straightStrength<0||p.straightStrength>1||Math.abs(p.phaseDegrees)>180))))return false;
 const activeRows=windows.filter(active);
 if(activeRows.length*WIN<durationMs*.65||[0,1,2,3].some(q=>activeRows.filter(w=>Math.min(3,Math.floor(4*(w.startMs+WIN/2)/durationMs))===q).length<2))return false;
 if(JSON.stringify(training)!==JSON.stringify(trainingFor(windows,durationMs)))return false;
 // The same fixed low and upper bands independently support the triplet
 // physical phase. A strong straight subdivision or drifting later phase
 // disqualifies the alternate. Quiet tails are kept, not scored as music.
 return activeRows.every(w=>w.bands.every((b,i)=>
  ([["original",b.original],["drum",b.drum]] as const).every(([lane,p])=>p.strength>=.12&&p.strength>=1.35*p.straightStrength&&
    Math.abs(wrap(p.phaseDegrees-training[i]![lane]))<=35)&&
  Math.abs(wrap(b.original.phaseDegrees-b.drum.phaseDegrees))*subdivisionMs/360<=35));
}
function measureWindows(originalPcm:Float32Array,drumPcm:Float32Array,grid:readonly number[],sourceFrames:number):TripletWindow[]|null{
 const original=measureRoleBandNovelty(originalPcm,[0,3]),drum=measureRoleBandNovelty(drumPcm,[0,3]);
 if(!original||!drum||original.count!==drum.count||original.frameMs!==drum.frameMs)return null;
 const windows:TripletWindow[]=[];
 const duration=ms(sourceFrames);
 let gi=0;
 const positions=Array.from({length:drum.count},(_,i)=>{
  const t=i*drum.frameMs+drum.centerMs;
  while(gi+1<grid.length&&grid[gi+1]!<t)gi++;
  return t<grid[0]!||gi+1>=grid.length?NaN:gi+(t-grid[gi]!)/(grid[gi+1]!-grid[gi]!);
 });
 function pulse(env:Float32Array,start:number,end:number):Pulse{
  let weight=0;const sin=[0,0,0,0],cos=[0,0,0,0],families=[3,1,2,4];
  for(let i=start;i<end;i++){const p=positions[i]!,v=env[i]!;if(!finite(p))continue;weight+=v;
   for(const [k,sub] of families.entries()){const a=2*Math.PI*p*sub;sin[k]!+=v*Math.sin(a);cos[k]!+=v*Math.cos(a);}}
  const strengths=sin.map((s,k)=>Math.min(1,Math.hypot(s,cos[k]!)/Math.max(1e-12,weight)));
  return {strength:strengths[0]!,phaseDegrees:Math.atan2(sin[0]!,cos[0]!)*180/Math.PI,straightStrength:Math.max(...strengths.slice(1))};
 }
 for(let start=0;start+WIN<=duration;start+=WIN){
  const from=Math.max(0,Math.ceil((start-drum.centerMs)/drum.frameMs)),to=Math.min(drum.count,Math.ceil((start+WIN-drum.centerMs)/drum.frameMs));
  let square=0,count=0;for(let i=Math.round(start*44.1)*2;i<Math.min(drumPcm.length,Math.round((start+WIN)*44.1)*2);i++){square+=drumPcm[i]!**2;count++;}
  const drumRmsDb=10*Math.log10(Math.max(1e-12,square/Math.max(1,count)));
  windows.push({startMs:start,drumRmsDb,bands:[0,1].map(b=>({original:pulse(original.flux[b]!,from,to),drum:pulse(drum.flux[b]!,from,to)})) as [BandPair,BandPair]});
 }
 return windows;
}
const validEdge=(e:Edge|undefined)=>!!e&&[e.tail,e.end20,e.end5,e.head].every(x=>!!x&&finite(x.rmsDb)&&finite(x.peakDb)&&x.rmsDb<=x.peakDb)&&
 e.head.rmsDb<=-45&&e.head.peakDb<=-35&&(e.mode==="quiet-tail"?e.tail.rmsDb<=-48&&e.tail.peakDb<=-35:
 e.mode==="verified-terminal-decay"&&e.tail.rmsDb<=-38&&e.tail.peakDb<=-28&&e.end20.rmsDb<=-52&&e.end20.peakDb<=-45&&e.end5.rmsDb<=-52&&e.end5.peakDb<=-45&&e.tail.rmsDb-e.end20.rmsDb>=15);
function restartGeometry(grid:readonly number[],sourceFrames:number,leadBeats:2|3){
 const groups=grid.filter((_,i)=>i%leadBeats===0),period=median(groups.slice(1).map((v,i)=>v-groups[i]!));
 if(!finite(period)||period<500||period>4500)return null;
 const next=groups.at(-1)!+period-groups[0]!,subdivision=period/(3*leadBeats),end=ms(sourceFrames);
 const off=end-next,delta=Math.abs(off-Math.round(off/subdivision)*subdivision);
 // Choose the earliest physical-boundary-compatible legal restart. A
 // zero-gap seam is preferred when it already meets the phase tolerance.
 // This is determined only from the native grid, before any donor proof.
 const raw=delta<=35?end:next+Math.ceil((end-next)/subdivision)*subdivision;
 const restartFrame=Math.round(raw*44.1),gapFrames=restartFrame-sourceFrames;
 const offset=ms(restartFrame)-next,physicalErrorMs=Math.abs(offset-Math.round(offset/subdivision)*subdivision);
 if(gapFrames<0||gapFrames>17640||physicalErrorMs>35)return null;
 return {restartFrame,gapFrames,groupPeriodMs:period,subdivisionMs:subdivision,physicalErrorMs};
}
const continuous=(p:NativeRolePlacement,n:number)=>!p.native&&p.entryFrame>=0&&p.passes.length===1&&
 p.passes[0]?.timelineStartFrame===p.entryFrame&&p.passes[0]?.sourceOffsetFrame===0&&p.passes[0]?.sourceDurationFrames===p.preparedSourceFrames&&p.passes[0]?.durationFrames===p.preparedOutputFrames&&p.entryFrame+p.preparedOutputFrames===n&&
 !!p.passes[0]?.tempoMap&&p.passes[0].tempoMap.points.length>=2&&p.passes[0].tempoMap.points.every(x=>finite(x.sourceMs)&&finite(x.outputMs)&&Math.abs(x.outputMs-x.sourceMs*p.durationRatio)<.1);
export function validateNativeTripletMelodicRestart(plan:NativeRoleClockPlan,allowPitched=false){
 const e=plan.nativeMelodicRestart;
 if(e?.kind!=="measured-triplet-grid-v1"||e.gridOrigin!==undefined&&e.gridOrigin!=="original-source")return false;
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other"),n=plan.durationFrames,c=plan.crossPulse;
 if(!v||!d||!b||!o||!c||plan.roles.length!==4||plan.nativeDeepBacking||plan.nativeBackingRestart||plan.nativeMeterAlias||plan.nativeDrumPhysicalClock||
  c.leadBeats!==e.leadGroupBeats||c.donorBeats!==e.donorGroupBeats||!((c.leadBeats===2&&c.donorBeats===3)||(c.leadBeats===3&&c.donorBeats===2))||
  !v.native||!d.native||b.native||o.native||v.sourceId!==plan.leadSourceId||d.sourceId!==v.sourceId||b.sourceId===v.sourceId||o.sourceId!==b.sourceId||
  d.sourceChecksumSha256!==v.sourceChecksumSha256||b.sourceChecksumSha256!==o.sourceChecksumSha256||e.sourceId!==v.sourceId||e.sourceChecksumSha256!==v.sourceChecksumSha256||e.drumChecksumSha256!==d.stemChecksumSha256||
  !hash(e.sourceChecksumSha256)||!hash(e.drumChecksumSha256)||!Number.isSafeInteger(e.sourceFrames)||e.sourceFrames<90*RATE||!Number.isSafeInteger(n)||n<=e.sourceFrames||n>360*RATE||
  !finite(plan.masterBpm)||plan.masterBpm<40||plan.masterBpm>300||!Array.isArray(e.sourceGridMs)||!validGrid(e.sourceGridMs,ms(e.sourceFrames))||
  !c.lead||!c.donor||![c.lead.periodMs,c.donor.periodMs,c.durationRatio].every(x=>finite(x)&&x>0)||Math.abs(c.durationRatio-c.lead.periodMs/c.donor.periodMs)>1e-6||Math.abs(b.durationRatio/c.durationRatio-1)>.02||
  v.durationRatio!==1||d.durationRatio!==1||v.pitchSemitones!==0||d.pitchSemitones!==0||v.entryFrame!==0||d.entryFrame!==0||
  v.preparedSourceFrames!==e.sourceFrames||d.preparedSourceFrames!==e.sourceFrames||v.preparedOutputFrames!==e.sourceFrames||d.preparedOutputFrames!==e.sourceFrames||v.nativeBackingRestartGapFrames!==undefined||d.nativeBackingRestartGapFrames!==e.gapFrames||
  b.durationRatio!==o.durationRatio||!finite(b.durationRatio)||b.durationRatio<.96||b.durationRatio>1.04||b.pitchSemitones!==o.pitchSemitones||!Number.isInteger(b.pitchSemitones)||Math.abs(b.pitchSemitones)>4||(!allowPitched&&b.pitchSemitones!==0)||
  b.preparedSourceFrames!==o.preparedSourceFrames||b.preparedOutputFrames!==Math.round(b.preparedSourceFrames*b.durationRatio)||b.preparedOutputFrames!==o.preparedOutputFrames||!continuous(b,n)||!continuous(o,n)||JSON.stringify(b.passes)!==JSON.stringify(o.passes)||
  !validEdge(e.edge)||!pulsesAccepted(e.windows,e.training,ms(e.sourceFrames),e.subdivisionMs))return false;
 const g=restartGeometry(e.sourceGridMs,e.sourceFrames,c.leadBeats);
 if(!g||Math.abs(g.groupPeriodMs/c.lead.periodMs-1)>.025||Math.abs(g.groupPeriodMs/(60000/plan.masterBpm*c.leadBeats)-1)>.025||Object.keys(g).some(k=>g[k as keyof typeof g]!==e[k as keyof typeof g])||n-e.restartFrame>e.sourceFrames||ms(n-e.restartFrame)<35000)return false;
 const first={timelineStartFrame:0,durationFrames:e.sourceFrames,sourceOffsetFrame:0,sourceDurationFrames:e.sourceFrames,tempoMap:null};
 return JSON.stringify(v.passes)===JSON.stringify([first])&&JSON.stringify(d.passes)===JSON.stringify([first,{timelineStartFrame:e.restartFrame,durationFrames:n-e.restartFrame,sourceOffsetFrame:0,sourceDurationFrames:n-e.restartFrame,tempoMap:null}]);
}
/** Keep the actual accepted beat geometry (including its local variations).
 * Only complete group boundaries are compared to the selected donor's
 * corresponding groups. No fabricated beats are inserted into the gap. */
export function nativeTripletMelodicGroupGrid(plan:NativeRoleClockPlan):number[]|null{
 const e=plan.nativeMelodicRestart;if(e?.kind!=="measured-triplet-grid-v1"||!validateNativeTripletMelodicRestart(plan,true))return null;
 const groups=e.sourceGridMs.filter((_,i)=>i%e.leadGroupBeats===0);
 const repeated=groups.map(t=>t+ms(e.restartFrame)).filter(t=>t<=ms(plan.durationFrames));
 // A terminal observed group can be the same physical boundary as the
 // quiet restart head. Count it once in the comparison grid rather than
 // inserting an artificial sub-beat interval. The stored source grid and
 // every actual source sample remain unchanged; keep the restart marker.
 return coalesceTripletGroupSeam(groups,repeated);
}
/** Comparison coordinates only. A native terminal marker and a repeated
 * head within the already verified 35 ms physical tolerance describe one
 * boundary, not a new 0–35 ms group. Do not alter either source's PCM or
 * stored grid. Other short/long intervals remain subject to the phase gate. */
export function coalesceTripletGroupSeam(groups:readonly number[],repeated:readonly number[]):number[]{
 const seam=repeated[0]!-(groups.at(-1)??-Infinity);
 const before=finite(seam)&&Math.abs(seam)<=35?groups.slice(0,-1):groups;
 return [...before,...repeated];
}
/** Caller may offer this only when the existing constant physical restart
 * was refused. The complete donor phase and actual quality gates still run. */
export function fitNativeTripletMelodicRestart(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];nativeDrums:NativeRolePcm;nativeOriginal:{pcm:Float32Array;sourceChecksumSha256:string}}):NativeRoleClockPlan|null{
 const {plan,clocks,nativeDrums,nativeOriginal}=input,c=plan.crossPulse,d=plan.roles.find(r=>r.role==="drums"),l=clocks.find(x=>x.sourceId===plan.leadSourceId);
 if(!c||!d||!l||plan.nativeMelodicRestart||l.sampleRate!==44100||!finite(l.confidence)||l.confidence<.7||l.frames<90*RATE||l.frames>360*RATE||
  nativeDrums.role!=="drums"||nativeDrums.sourceId!==l.sourceId||nativeDrums.sourceChecksumSha256!==l.sourceChecksumSha256||nativeDrums.stemChecksumSha256!==d.stemChecksumSha256||
  nativeDrums.sampleRate!==44100||nativeDrums.pcm.length!==l.frames*2||nativeOriginal.pcm.length!==l.frames*2||nativeOriginal.sourceChecksumSha256!==l.sourceChecksumSha256||
  !validGrid(l.beatGridMs,ms(l.frames)))return null;
 const grid=[...l.beatGridMs],g=restartGeometry(grid,l.frames,c.leadBeats),edge=measurePhysicalDrumRestartEdge(nativeDrums.pcm);
 if(!g||!edge||!validEdge(edge)||ms(plan.durationFrames-g.restartFrame)<35000)return null;
 const windows=measureWindows(nativeOriginal.pcm,nativeDrums.pcm,grid,l.frames);
 if(!windows)return null;
 const training=trainingFor(windows,ms(l.frames));
 if(!pulsesAccepted(windows,training,ms(l.frames),g.subdivisionMs))return null;
 const nativeMelodicRestart:NativeTripletMelodicRestart={kind:"measured-triplet-grid-v1",sourceId:l.sourceId,sourceChecksumSha256:l.sourceChecksumSha256,drumChecksumSha256:d.stemChecksumSha256,sourceFrames:l.frames,
  ...g,edge,leadGroupBeats:c.leadBeats,donorGroupBeats:c.donorBeats,sourceGridMs:grid,windows,training};
 const first={timelineStartFrame:0,durationFrames:l.frames,sourceOffsetFrame:0,sourceDurationFrames:l.frames,tempoMap:null};
 const next={...plan,nativeMelodicRestart,roles:plan.roles.map(r=>r===d?{...r,nativeBackingRestartGapFrames:g.gapFrames,passes:[first,{timelineStartFrame:g.restartFrame,durationFrames:plan.durationFrames-g.restartFrame,sourceOffsetFrame:0,sourceDurationFrames:plan.durationFrames-g.restartFrame,tempoMap:null}]}:r)};
 return validateNativeTripletMelodicRestart(next)?next:null;
}
