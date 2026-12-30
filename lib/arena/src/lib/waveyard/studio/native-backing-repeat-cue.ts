import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {measureRepeatedBackingContext} from "./repeated-backing-context";
import {findBackingRoleEntryCues} from "./backing-role-entry-cues";
import {chooseNativeBackingRepeatCue,nativeBackingRepeatCueGeometry,validateNativeBackingRepeatCue} from "./native-backing-repeat-cue-geometry";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {fitFullLengthVocalHarmony,measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
const SR=44100;
function db(p:Float32Array,from:number,to:number){
 if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to>p.length/2||to<=from)return NaN;
 let s=0;for(let i=from*2;i<to*2;i++){const x=p[i]!;if(!Number.isFinite(x))return NaN;s+=x*x;}
 return 10*Math.log10(Math.max(1e-20,s/((to-from)*2)));
}
function matching(r:NativeRolePlacement,selected:readonly NativeRolePcm[]){
 const a=selected.filter(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===SR&&s.pcm.length===r.preparedSourceFrames*2);return a.length===1?a[0]:null;
}
function readRoles(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],offset=0){
 const g=nativeBackingRepeatCueGeometry(plan,offset);if(!g)return null;
 const d=matching(g.drums,selected),b=matching(g.bass,selected),o=matching(g.other,selected),v=matching(g.voice,selected);return d&&b&&o&&v?{g,d,b,o,v}:null;
}
export type NativeBackingRepeatActivity={sourceStartFrame:number;inspectedSeconds:number;originalBasslessVocalDrumSeconds:number;candidateBassDrumVocalSeconds:number;candidateFullBackingVocalSeconds:number;originalQuietRhythmVocalSeconds?:number;candidateRestoredRhythmVocalSeconds?:number;candidateFullRhythmBodyVocalSeconds?:number;};
/** Compare the exact same mapped vocal windows. Missing bass in the prior
 * source prefix is the condition of interest; changing the other source's
 * natural rests is NOT a goal. Counts describe source activity, not fit. */
export function measureNativeBackingRepeatActivity(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):NativeBackingRepeatActivity|null{
 const cue=plan.nativeBackingRepeatCue;if(!cue||!validateNativeBackingRepeatCue(plan))return null;
 const r=readRoles(plan,selected,cue.sourceStartFrame);if(!r)return null;
 const {g,d,b,o,v}=r;let inspected=0,old=0,restored=0,full=0,sparse=0,body=0,bodyFull=0;
 for(let from=0;from<g.repeatFrames;from+=SR){const to=Math.min(g.repeatFrames,from+SR),span=(to-from)/SR;if(span<.5)continue;
  const a=Math.max(0,Math.round((g.repeatStartFrame+from-g.voice.entryFrame)/g.voice.durationRatio)),z=Math.min(v.pcm.length/2,Math.round((g.repeatStartFrame+to-g.voice.entryFrame)/g.voice.durationRatio));if(a>=z)return null;
  const vocal=db(v.pcm,a,z),oldDrum=db(d.pcm,from,to),oldBass=db(b.pcm,from,to),newDrum=db(d.pcm,cue.sourceStartFrame+from,cue.sourceStartFrame+to),newBass=db(b.pcm,cue.sourceStartFrame+from,cue.sourceStartFrame+to),newOther=db(o.pcm,cue.sourceStartFrame+from,cue.sourceStartFrame+to);
  if([vocal,oldDrum,oldBass,newDrum,newBass,newOther].some(x=>!Number.isFinite(x)))return null;
  inspected+=span;if(vocal>=-42&&oldDrum>=-40&&oldBass<=-55){old+=span;if(newBass>=-38&&newDrum>=-40){restored+=span;if(newOther>=-38)full+=span;}}
  if(vocal>=-42&&oldDrum<=-55&&oldBass<=-55){sparse+=span;if(newBass>=-38&&newDrum>=-40){body+=span;if(newOther>=-38)bodyFull+=span;}}
 }
 return {sourceStartFrame:cue.sourceStartFrame,inspectedSeconds:inspected,originalBasslessVocalDrumSeconds:old,candidateBassDrumVocalSeconds:restored,candidateFullBackingVocalSeconds:full,...(sparse?{originalQuietRhythmVocalSeconds:sparse,candidateRestoredRhythmVocalSeconds:body,candidateFullRhythmBodyVocalSeconds:bodyFull}:{})};
}
export type NativeBackingRepeatCueRecommendation={version:"backing-expansion-audition-v1"|"backing-rhythm-body-audition-v1";sourceStartMs:number;sourceStartFrame:number;repeatStartFrame:number;repeatFrames:number;bassRiseDb:number;otherRiseDb:number;activity:NativeBackingRepeatActivity};
/** Suggest an audition only for an independently measured sustained bass and
 * Instruments expansion, after active drums, on the same original backing.
 * The full alternative must fit and restore substantial bass/drum activity
 * in the exact previously bassless vocal windows. It is NOT a verified
 * downbeat, groove match or automatic placement. Don't choose between
 * ambiguous expansions or hide a potential timing issue. */
export function recommendNativeBackingRepeatCue(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):NativeBackingRepeatCueRecommendation|null{
 const r=readRoles(plan,selected);if(!r||plan.nativeBackingRepeatCue)return null;
 const {g,d,b,o,v}=r;
 const context=measureRepeatedBackingContext({bass:b.pcm,drums:d.pcm,vocal:v.pcm,repeatStartFrame:g.repeatStartFrame,repeatFrames:g.repeatFrames,vocalEntryFrame:g.voice.entryFrame,vocalDurationRatio:g.voice.durationRatio});if(!context)return null;
 const rows=[];for(let i=0;i+SR<=g.repeatStartFrame;i+=SR)rows.push({startMs:i/44.1,endMs:(i+SR)/44.1,drumsDb:db(d.pcm,i,i+SR),bassDb:db(b.pcm,i,i+SR),otherDb:db(o.pcm,i,i+SR)});
 if(context.quietRhythmWithVocalSeconds!==undefined){
  // Look for a unique sustained bass entrance into a complete active
  // rhythm body, not simply the loudest section of the song. The existing
  // other/instrument part may already be active; do not invent its rise.
  const candidates=[];
  for(let i=2;i+3<rows.length;i++){
   const left=rows.slice(i-2,i),right=rows.slice(i,i+4),row=rows[i]!;
   if(Math.round(row.startMs*44.1)+g.repeatFrames>g.repeatStartFrame||[...left,...right].some(x=>![x.drumsDb,x.bassDb,x.otherDb].every(Number.isFinite)))continue;
   if(left.every(x=>x.bassDb<=-50)&&right.every(x=>x.bassDb>=-38&&x.drumsDb>=-40&&x.otherDb>=-38))candidates.push({left,right,row});
  }
  if(candidates.length!==1)return null;
  const {left,right,row}=candidates[0]!,step=Math.round(.05*SR),threshold=Math.max(-44,Math.max(...left.map(x=>x.bassDb))+8,right[0]!.bassDb-13);
  const onsets:number[]=[];
  const lo=Math.max(4*step,Math.round((row.startMs-900)*44.1)),hi=Math.min(g.repeatStartFrame-SR,Math.round((row.startMs+900)*44.1));
  for(let f=lo;f<=hi;f+=step){
   // A rhythm body may be staccato, not a sustained bass note. Require
   // a quiet 200ms lead-in and a distinct onset, sustained one-second
   // energy in all three roles, and recurring bass activity in separate
   // 50ms windows within that second. The independent four-second
   // source entry and exact mapped late-vocal activity still must pass.
   if(db(b.pcm,f,f+step)<threshold||db(b.pcm,f-4*step,f)>-50||
    db(b.pcm,f,f+SR)<-38||db(d.pcm,f,f+SR)<-40||db(o.pcm,f,f+SR)<-38)continue;
   let active=0;for(let j=0;j<20;j++)if(db(b.pcm,f+j*step,f+(j+1)*step)>=threshold)active++;
   if(active>=3)onsets.push(f);
  }
  if(onsets.length!==1)return null;const onset=onsets[0]!;
  const sourceStartMs=Math.round(onset/44.1),alternate=chooseNativeBackingRepeatCue(plan,sourceStartMs);if(!alternate)return null;
  const activity=measureNativeBackingRepeatActivity(alternate,selected);
  if(!activity||activity.originalQuietRhythmVocalSeconds===undefined||activity.originalQuietRhythmVocalSeconds<6||activity.candidateFullRhythmBodyVocalSeconds===undefined||activity.candidateFullRhythmBodyVocalSeconds<Math.max(6,.75*activity.originalQuietRhythmVocalSeconds))return null;
  const average=(v:number[])=>10*Math.log10(Math.max(1e-20,v.reduce((s,x)=>s+10**(x/10),0)/v.length));
  return {version:"backing-rhythm-body-audition-v1",sourceStartMs,sourceStartFrame:alternate.nativeBackingRepeatCue!.sourceStartFrame,repeatStartFrame:g.repeatStartFrame,repeatFrames:g.repeatFrames,bassRiseDb:average(right.map(x=>x.bassDb))-average(left.map(x=>x.bassDb)),otherRiseDb:average(right.map(x=>x.otherDb))-average(left.map(x=>x.otherDb)),activity};
 }
 const possible=findBackingRoleEntryCues(rows).filter(x=>x.drumsAlreadyActive&&Math.round(x.atMs*44.1)+g.repeatFrames<=g.repeatStartFrame);
 if(possible.length!==1)return null;const cue=possible[0]!;
 const previous=rows.find(x=>x.startMs===cue.atMs-1000),after=rows.find(x=>x.startMs===cue.atMs);if(!previous||!after)return null;
 const thresholdB=Math.max(-44,previous.bassDb+8,after.bassDb-13),thresholdO=Math.max(-44,previous.otherDb+8,after.otherDb-13),step=Math.round(.05*SR);
 let onset:number|null=null;const lo=Math.max(0,Math.round((cue.atMs-900)*44.1)),hi=Math.min(g.repeatStartFrame-Math.round(.6*SR),Math.round((cue.atMs+900)*44.1));
 for(let f=lo;f<=hi;f+=step){let sustained=0;for(let j=0;j<12;j++){const a=f+j*step,z=a+step;if(db(b.pcm,a,z)>=thresholdB&&db(o.pcm,a,z)>=thresholdO)sustained++;}
  if(sustained>=8&&db(b.pcm,f,f+step)>=thresholdB&&db(o.pcm,f,f+step)>=thresholdO){onset=f;break;}}
 if(onset===null)return null;
 const sourceStartMs=Math.round(onset/44.1),alternate=chooseNativeBackingRepeatCue(plan,sourceStartMs);if(!alternate)return null;
 const activity=measureNativeBackingRepeatActivity(alternate,selected);if(!activity||activity.originalBasslessVocalDrumSeconds<6||activity.candidateBassDrumVocalSeconds<Math.max(6,.5*activity.originalBasslessVocalDrumSeconds))return null;
 return {version:"backing-expansion-audition-v1",sourceStartMs,sourceStartFrame:alternate.nativeBackingRepeatCue!.sourceStartFrame,repeatStartFrame:g.repeatStartFrame,repeatFrames:g.repeatFrames,bassRiseDb:cue.bassRiseDb,otherRiseDb:cue.otherRiseDb,activity};
}
/** Analyze tonal evidence on the actual changed backing source path without
 * applying an independent pitch correction. Mapping original measured windows
 * skips the clipped edges; the full original pass and new partial pass are
 * both represented, rather than pretending the intro is still repeated. */
export function inspectNativeBackingRepeatHarmony(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const cue=plan.nativeBackingRepeatCue;if(!cue||!validateNativeBackingRepeatCue(plan))return null;
 const r=readRoles(plan,selected,cue.sourceStartFrame);if(!r)return null;
 const {g,b,o,v}=r,voice=g.voice,repeatStartMs=cue.repeatStartFrame/44.1,sourceStartMs=cue.sourceStartFrame/44.1,spanMs=cue.repeatFrames/44.1,durationMs=plan.durationFrames/44.1;
 const mapBank=(p:Float32Array,role:"bass"|"melody")=>{const bank=measureVocalBackingPitchBank(p,SR,role);const margin=8192*4/2/44.1;return {...bank,durationMs,windows:[...bank.windows.filter(w=>w.atMs<repeatStartMs-margin),...bank.windows.filter(w=>w.atMs>=sourceStartMs+margin&&w.atMs<sourceStartMs+spanMs-margin).map(w=>({...w,atMs:repeatStartMs+w.atMs-sourceStartMs}))]};};
 const p=voice.passes[0]!;
 const result=fitFullLengthVocalHarmony({frames:detectVocalPitchFrames(downsampleToAnalysisPcm(v.pcm)),segments:[{mashupStartMs:p.timelineStartFrame/44.1,mashupEndMs:(p.timelineStartFrame+p.durationFrames)/44.1,vocalsFromMs:0,vocalsToMs:p.sourceDurationFrames/44.1,crossfadeMs:0,rationale:"Complete source; audition explicit backing repeat section.",localTempoMap:p.tempoMap!}],ratio:voice.durationRatio,sourceDurationMs:voice.preparedSourceFrames/44.1,durationMs,bass:mapBank(b.pcm,"bass"),melody:mapBank(o.pcm,"melody")});
 return result;
}
