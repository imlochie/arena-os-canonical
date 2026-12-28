import {validateVocalGrooveOpening,type VocalGrooveOpeningProof} from "./native-vocal-groove-opening-geometry";
export {validateVocalGrooveOpening,type VocalGrooveOpeningProof} from "./native-vocal-groove-opening-geometry";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {findBackingRoleEntryCues,type AlignedRoleEnergy} from "./backing-role-entry-cues";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {validateNativeVocalPlayOnce} from "./native-vocal-ending-geometry";
const SR=44100;
const db=(p:number)=>10*Math.log10(Math.max(1e-20,p));
const power=(pcm:Float32Array,from:number,to:number)=>{
 let sum=0;
 for(let i=from*2;i<to*2;i++){const v=pcm[i]!;if(!Number.isFinite(v))return NaN;sum+=v*v;}
 return sum/Math.max(1,(to-from)*2);
};
const absolute=(n:number)=>Math.round(n*SR/1000);
const find=(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],role:NativeRolePlacement["role"])=>{
 const r=plan.roles.find(x=>x.role===role);
 return r&&selected.find(s=>s.role===role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.sampleRate===SR&&s.pcm.length===r.preparedSourceFrames*2);
};
/** First sustained separated-vocal activity, not a syllable/lyric label.
 * An isolated click, breath or faint bleed cannot select the entrance.
 * Protect earlier genuine sound by retaining the complete raw source. */
export function firstSustainedVocalActivity(pcm:Float32Array):number|null{
 if(pcm.length<SR*8||pcm.length%2!==0)return null;
 const hop=882,frames=pcm.length/2,windows:number[]=[];
 for(let i=0;i+hop<=frames;i+=hop)windows.push(db(power(pcm,i,i+hop)));
 if(windows.some(x=>!Number.isFinite(x)))return null;
 const sorted=[...windows].sort((a,b)=>a-b),active=sorted[Math.floor(sorted.length*.9)]!;
 if(active< -38)return null;
 const threshold=Math.max(-46,active-22),limit=Math.min(windows.length-75,Math.round(40*SR/hop));
 for(let i=0;i<limit;i++){
  if(windows[i]!<threshold||windows.slice(i,i+10).filter(x=>x>=threshold).length<4||
   windows.slice(i,i+75).filter(x=>x>=threshold).length<30)continue;
  return i*hop;
 }
 return null;
}
/**
 * A bounded, opt-in musical arrangement alternative. The original backing
 * opens from drums alone into both bass and instruments. A complete vocal
 * can wait for that opening, without cropping its intro or rewarping it.
 * Move by whole periods of the already accepted refined clock; the
 * measurement still does not establish a downbeat or subjective goodness.
 * Never extend or touch the native backing, or introduce a vocal repeat.
 */
function measureBackingOpening(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]){
 const d=find(plan,selected,"drums"),b=find(plan,selected,"bass"),o=find(plan,selected,"other");
 if(!d||!b||!o)return null;
 const rows:AlignedRoleEnergy[]=[];
 const limit=Math.min(plan.durationFrames,SR*32);
 for(let i=0;i+SR<=limit;i+=SR)rows.push({startMs:i/SR*1000,endMs:(i+SR)/SR*1000,drumsDb:db(power(d.pcm,i,i+SR)),bassDb:db(power(b.pcm,i,i+SR)),otherDb:db(power(o.pcm,i,i+SR))});
 const cues=findBackingRoleEntryCues(rows).filter(x=>x.drumsAlreadyActive&&x.atMs<=24000);
 if(cues.length!==1)return null;
 const cue=cues[0]!;
 // Refine the coarse 1s cue on actual bass and melodic energy. Require
 // both lanes to remain active for the majority of the following 600 ms.
 const lo=Math.max(0,absolute(cue.atMs-900)),hi=Math.min(plan.durationFrames-absolute(600),absolute(cue.atMs+900));
 const previous=rows.find(r=>r.startMs===cue.atMs-1000),after=rows.find(r=>r.startMs===cue.atMs);
 if(!previous||!after)return null;
 const thB=Math.max(-44,previous.bassDb+8,after.bassDb-13),thO=Math.max(-44,previous.otherDb+8,after.otherDb-13),step=absolute(50);
 let opening:number|null=null;
 for(let i=lo;i<=hi;i+=step){
  let hits=0;
  for(let j=0;j<12;j++){const from=i+j*step,to=from+step;if(db(power(b.pcm,from,to))>=thB&&db(power(o.pcm,from,to))>=thO)hits++;}
  if(hits>=8&&db(power(b.pcm,i,i+step))>=thB&&db(power(o.pcm,i,i+step))>=thO){opening=i;break;}
 }
 if(opening===null)return null;
 return {opening,cue};

}
export function proposeVocalGrooveOpening(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):{plan:NativeRoleClockPlan;proof:VocalGrooveOpeningProof}|null{
 if(!validateNativeVocalPlayOnce(plan)||!plan.clockRefinement||plan.nativeVocalPitchProof||plan.groupBalance)return null;
 const voice=plan.roles.find(r=>r.role==="vocals")!,v=find(plan,selected,"vocals"),d=find(plan,selected,"drums"),b=find(plan,selected,"bass"),o=find(plan,selected,"other");
 if(!v||!d||!b||!o||voice.pitchSemitones!==0)return null;
 const period=plan.clockRefinement.lead.periodMs;
 if(!Number.isFinite(period)||period<250||period>1250||Math.abs(plan.clockRefinement.donor.periodMs*voice.durationRatio/period-1)>.015)return null;
 const measured=measureBackingOpening(plan,selected),onset=firstSustainedVocalActivity(v.pcm);
 if(!measured||onset===null)return null;
 const {opening,cue}=measured;
 const periodFrames=period*44.1;
 const estimatedOld=voice.entryFrame+Math.round(onset*voice.durationRatio),estimatedShift=Math.round((opening-estimatedOld)/periodFrames);
 if(estimatedShift<1||estimatedShift>32||voice.entryFrame+Math.round(estimatedShift*periodFrames)+voice.preparedOutputFrames>plan.durationFrames)return null;
 const prepared=prepareWholeRoleSource(v.pcm,voice.durationRatio,0);
 if(prepared.length!==voice.preparedOutputFrames*2)return null;
 const preparedOnset=firstSustainedVocalActivity(prepared);
 if(preparedOnset===null||Math.abs(preparedOnset-onset*voice.durationRatio)>absolute(100))return null;
 const oldOnset=voice.entryFrame+preparedOnset,beatShift=Math.round((opening-oldOnset)/periodFrames),entryFrame=voice.entryFrame+Math.round(beatShift*periodFrames);
 const error=Math.abs(entryFrame+preparedOnset-opening)/44.1;
 // Only wait for a later, clearly identified opening. A too-late vocal
 // would require advancing into source silence or cropping, which is not
 // authorized here. No material circular or whole-song restructuring.
 if(beatShift<1||beatShift>32||entryFrame-voice.entryFrame>SR*16||error>Math.min(95,period*.18)||
  entryFrame+voice.preparedOutputFrames>plan.durationFrames)return null;
 const candidate={...plan,roles:plan.roles.map(r=>r===voice?{...r,entryFrame,passes:[{...r.passes[0]!,timelineStartFrame:entryFrame}]}:r)};
 if(!validateNativeVocalPlayOnce(candidate))return null;
 const proof:VocalGrooveOpeningProof={version:"vocal-groove-opening-v1",vocalSourceId:v.sourceId,vocalStemChecksumSha256:v.stemChecksumSha256,leadSourceId:d.sourceId,backingStemChecksums:[d.stemChecksumSha256,b.stemChecksumSha256,o.stemChecksumSha256],sourceVocalOnsetFrame:onset,preparedVocalOnsetFrame:preparedOnset,backingOpeningFrame:opening,previousEntryFrame:voice.entryFrame,entryFrame,beatShift,periodMs:period,bassRiseDb:cue.bassRiseDb,otherRiseDb:cue.otherRiseDb,openingErrorMs:error};
 const bound={...candidate,nativeVocalGrooveOpening:proof};
 return validateVocalGrooveOpening(bound)?{plan:bound,proof}:null;
}

/** A measured pitch correction is permitted only if the actual new
 * preparation still places the sustained vocal activity near the opening. */
export function verifyGrooveOpeningPreparedVoice(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):boolean{
 if(!validateVocalGrooveOpening(plan))return false;
 const v=plan.roles.find(r=>r.role==="vocals")!,source=find(plan,selected,"vocals"),p=plan.nativeVocalGrooveOpening!;
 if(!source||!verifyVocalGrooveOpeningSource(plan,selected))return false;
 if(v.pitchSemitones===0)return true; // exact unpitched candidate already prepared during planning
 return verifyVocalGrooveOpeningOutput(plan,prepareWholeRoleSource(source.pcm,v.durationRatio,v.pitchSemitones));
}
/** Source and rendered checks are also used by the actual renderer,
 * independently of whether a route reused an analysis-cache entry. */
export function verifyVocalGrooveOpeningSource(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[]):boolean{
 if(!validateVocalGrooveOpening(plan))return false;
 const source=find(plan,selected,"vocals"),p=plan.nativeVocalGrooveOpening!,opening=measureBackingOpening(plan,selected);
 return !!source&&!!opening&&opening.opening===p.backingOpeningFrame&&
  opening.cue.bassRiseDb===p.bassRiseDb&&opening.cue.otherRiseDb===p.otherRiseDb&&firstSustainedVocalActivity(source.pcm)===p.sourceVocalOnsetFrame;
}
export function verifyVocalGrooveOpeningOutput(plan:NativeRoleClockPlan,prepared:Float32Array):boolean{
 const p=plan.nativeVocalGrooveOpening,v=plan.roles.find(r=>r.role==="vocals");
 if(!p||!v||prepared.length!==v.preparedOutputFrames*2)return false;
 const onset=firstSustainedVocalActivity(prepared);
 return onset!==null&&(v.pitchSemitones!==0||onset===p.preparedVocalOnsetFrame)&&Math.abs(v.entryFrame+onset-p.backingOpeningFrame)/44.1<=Math.min(95,p.periodMs*.18);
}
