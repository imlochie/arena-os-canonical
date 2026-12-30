import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {cropPreparedRole} from "./local-tempo-map";
import {nativeVolumeEvaluator} from "./native-volume-curve";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

const RATE=44100, BLOCK=4410;
const finite=(x:number)=>Number.isFinite(x);
const sha=(x:string)=>/^[a-f0-9]{64}$/.test(x);
type RhythmRole="drums"|"bass";
export type NativeRhythmIntroLane={
 role:RhythmRole;nativeSourceId:string;nativeSourceChecksumSha256:string;nativeStemChecksumSha256:string;
 sourceFrames:number;donorSourceId:string;donorSourceChecksumSha256:string;donorStemChecksumSha256:string;
 donorEntryFrame:number;donorRatio:number;donorPitch:number;cutoffMs:number;cutoffFrames:number;fadeMs:number;
 maxQuietRmsDb:number;maxShortPeakDb:number;nativeActiveShare:number;firstSustainedMs:number|null;firstConfidentNoteMs:number|null;firstProtectedTransientMs:number|null;
};
export type NativeRhythmIntroSupport={version:"native-rhythm-intro-v1";lanes:NativeRhythmIntroLane[]};
function level(pcm:Float32Array,start:number,end:number){
 let sum=0,peak=0;for(let i=start*2;i<end*2;i++){const v=pcm[i]!;if(!finite(v))return {rms:Infinity,peak:Infinity};sum+=v*v;peak=Math.max(peak,Math.abs(v));}
 return {rms:10*Math.log10(Math.max(1e-12,sum/Math.max(1,2*(end-start)))),peak:20*Math.log10(Math.max(1e-6,peak))};
}
/** Confirm the quiet opening in the actual timeline, not merely the source
 * label or nominal beat number. Bass onset also includes a confident pitched
 * onset witness. Short residual clicks are not sustained role activity, but
 * are not removed or muted. Nothing overlaps strong/tonal donor activity. */
export function measureNativeRhythmIntroLane(input:{role:RhythmRole;native:NativeRolePcm;donor:NativeRolePlacement;preparedTimeline:Float32Array;plan:NativeRoleClockPlan}):NativeRhythmIntroLane|null{
 const {role,native,donor,preparedTimeline,plan}=input;
 if(donor.native||donor.role!==role||native.role!==role||native.sourceId!==plan.leadSourceId||native.sourceId===donor.sourceId||
  !sha(native.sourceChecksumSha256)||!sha(native.stemChecksumSha256)||!sha(donor.sourceChecksumSha256)||!sha(donor.stemChecksumSha256)||
  native.sampleRate!==RATE||native.pcm.length%2||preparedTimeline.length!==2*plan.durationFrames||
  !finite(plan.masterBpm)||plan.masterBpm<=0||!finite(donor.durationRatio))return null;
 const sourceFrames=native.pcm.length/2,limit=Math.min(plan.durationFrames,sourceFrames,60*RATE);
 if(limit<4*RATE)return null;
 const windows:{rms:number;peak:number}[]=[];for(let i=0;i+BLOCK<=limit;i+=BLOCK)windows.push(level(preparedTimeline,i,i+BLOCK));
 const sustained=windows.findIndex((w,i)=>w.rms>-45&&windows.slice(i,i+10).filter(q=>q.rms>-45).length>=5);
 // Bass pitches are measured from the actual selected timeline. Do not infer
 // missing tonal notes through silence or hide a confirmed early attack.
 const notes=role==="bass"?detectBassPitchSegments(downsampleToAnalysisPcm(preparedTimeline.subarray(0,2*limit))).filter(n=>{
  if(n.confidence<.6||n.endMs-n.startMs<75)return false;
  const a=Math.max(0,Math.floor(n.startMs*44.1)),b=Math.min(limit,Math.ceil(n.endMs*44.1));
  if(b<=a)return false;const strength=level(preparedTimeline,a,b);
  // Pitch confidence alone can latch onto a very quiet leakage tone. It
  // only ends native support if it is also an audible selected-role event.
  return strength.rms>=-45||strength.peak>=-35;
 }):[];
 const firstNote=notes.length?Math.floor(notes[0]!.startMs/100):Infinity;
 const transient=role==="drums"?windows.findIndex(w=>w.rms>-45||w.peak>-33):-1;
 const first=Math.min(sustained<0?Infinity:sustained,firstNote,transient<0?Infinity:transient);
 if(!Number.isFinite(first)||first<20||first*BLOCK>sourceFrames)return null;
 const cutoffFrames=first*BLOCK,cutoffMs=first*100,fadeMs=Math.round(Math.min(400,Math.max(150,30000/plan.masterBpm)));
 if(fadeMs>=cutoffMs)return null;
 const quiet=[];for(let i=0;i<cutoffFrames;i+=RATE)quiet.push(level(preparedTimeline,i,Math.min(i+RATE,cutoffFrames)));
 const maxQuietRmsDb=Math.max(...quiet.map(q=>q.rms)),maxShortPeakDb=Math.max(...windows.slice(0,first).map(q=>q.peak));
 if(!finite(maxQuietRmsDb)||maxQuietRmsDb> -42||!finite(maxShortPeakDb)||maxShortPeakDb> -18)return null;
 const nativeWindows=[];for(let i=0;i+RATE<=cutoffFrames;i+=RATE)nativeWindows.push(level(native.pcm,i,i+RATE));
 const nativeActiveShare=nativeWindows.filter(q=>q.rms>= -42).length/nativeWindows.length;
 if(!finite(nativeActiveShare)||nativeActiveShare<.5)return null;
 return {role,nativeSourceId:native.sourceId,nativeSourceChecksumSha256:native.sourceChecksumSha256,nativeStemChecksumSha256:native.stemChecksumSha256,
  sourceFrames,donorSourceId:donor.sourceId,donorSourceChecksumSha256:donor.sourceChecksumSha256,donorStemChecksumSha256:donor.stemChecksumSha256,
  donorEntryFrame:donor.entryFrame,donorRatio:donor.durationRatio,donorPitch:donor.pitchSemitones,
  cutoffMs,cutoffFrames,fadeMs,maxQuietRmsDb,maxShortPeakDb,nativeActiveShare,firstSustainedMs:sustained<0?null:sustained*100,firstConfidentNoteMs:Number.isFinite(firstNote)?firstNote*100:null,firstProtectedTransientMs:transient<0?null:transient*100};
}
export function nativeRhythmIntroAutomation(lane:NativeRhythmIntroLane,sourceGroupGain=1){
 if(!finite(sourceGroupGain)||sourceGroupGain<.5||sourceGroupGain>1)throw Error("Invalid native rhythm intro source-group gain.");
 return [{timelineMs:0,value:sourceGroupGain},{timelineMs:lane.cutoffMs-lane.fadeMs,value:sourceGroupGain},{timelineMs:lane.cutoffMs,value:0}];
}
export function validNativeRhythmIntroSupport(plan:NativeRoleClockPlan,proof:NativeRhythmIntroSupport|undefined){
 if(!proof)return true;
 if(proof.version!=="native-rhythm-intro-v1"||!Array.isArray(proof.lanes)||!proof.lanes.length||proof.lanes.length>2||new Set(proof.lanes.map(l=>l.role)).size!==proof.lanes.length)return false;
 const lead=plan.roles.find(r=>r.native&&r.role==="vocals");
 if(!lead||lead.sourceId!==plan.leadSourceId)return false;
 return proof.lanes.every(l=>{
  const d=plan.roles.find(r=>r.role===l.role&&!r.native);
  return d&&["drums","bass"].includes(l.role)&&l.nativeSourceId===plan.leadSourceId&&l.nativeSourceChecksumSha256===lead.sourceChecksumSha256&&sha(l.nativeStemChecksumSha256)&&
   l.sourceFrames===lead.preparedSourceFrames&&l.donorSourceId===d.sourceId&&l.donorSourceChecksumSha256===d.sourceChecksumSha256&&l.donorStemChecksumSha256===d.stemChecksumSha256&&l.donorEntryFrame===d.entryFrame&&l.donorRatio===d.durationRatio&&l.donorPitch===d.pitchSemitones&&
   Number.isSafeInteger(l.cutoffMs)&&l.cutoffMs>=2000&&l.cutoffMs<=60000&&l.cutoffMs%100===0&&l.cutoffFrames===Math.round(l.cutoffMs*44.1)&&l.cutoffFrames<=Math.min(l.sourceFrames,plan.durationFrames)&&
   Number.isInteger(l.fadeMs)&&l.fadeMs===Math.round(Math.min(400,Math.max(150,30000/plan.masterBpm)))&&finite(l.maxQuietRmsDb)&&l.maxQuietRmsDb<= -42&&finite(l.maxShortPeakDb)&&l.maxShortPeakDb<= -18&&finite(l.nativeActiveShare)&&l.nativeActiveShare>=.5&&l.nativeActiveShare<=1&&
   [l.firstSustainedMs,l.firstConfidentNoteMs,l.firstProtectedTransientMs].every(t=>t===null||Number.isSafeInteger(t)&&t>=l.cutoffMs&&t%100===0)&&
   Math.min(l.firstSustainedMs??Infinity,l.firstConfidentNoteMs??Infinity,l.firstProtectedTransientMs??Infinity)===l.cutoffMs;
 });
}
/** Preview and worker automation share the same linear sample-clock curve.
 * Native role is an additional editable clip, never a replacement for the
 * incoming role or its complete source geometry. */
export function addNativeRhythmIntro(sum:Float32Array,lane:NativeRhythmIntroLane,native:NativeRolePcm,sourceGroupGain=1){
 if(native.role!==lane.role||native.sourceId!==lane.nativeSourceId||native.sourceChecksumSha256!==lane.nativeSourceChecksumSha256||native.stemChecksumSha256!==lane.nativeStemChecksumSha256||
  native.pcm.length!==lane.sourceFrames*2||native.sampleRate!==RATE||sum.length<lane.cutoffFrames*2)throw Error("Native intro support source changed.");
 // A partial exact native role uses the same 8 ms edge taper as the
 // ordinary persisted prepared-clip renderer. The much longer musical
 // transition remains editable absolute volume automation.
 const prepared=cropPreparedRole(native.pcm,{sourceFrames:lane.sourceFrames,preparedFrames:lane.sourceFrames,timelineStartFrame:0,clipFrames:lane.cutoffFrames,pitchSemitones:0,taper:true},0,lane.cutoffFrames);
 if(!prepared)throw Error("Native intro support crop is invalid.");
 const gain=nativeVolumeEvaluator(nativeRhythmIntroAutomation(lane,sourceGroupGain),sourceGroupGain);
 for(let frame=0;frame<lane.cutoffFrames;frame++){const g=gain(frame/44.1);sum[frame*2]!+=prepared[frame*2]!*g;sum[frame*2+1]!+=prepared[frame*2+1]!*g;}
}
