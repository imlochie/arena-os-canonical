import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePlacement,NativeRolePass} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import type {VocalPitchFrame} from "../types/vocal-analysis";
import {measureNativeRecurringChordCores,measureNativeDirectChordCores} from "./native-recurring-harmony-source";
import {stableVocalPitchFrames} from "./native-vocal-pitch-proof";
import {chooseNativeDeepHarmony} from "./native-deep-vocal-harmony";
import type {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
const at=(bank:ReturnType<typeof measureVocalBackingPitchBank>,t:number)=>{let lo=0,hi=bank.windows.length;while(lo<hi){const m=(lo+hi)>>>1;if(bank.windows[m]!.atMs<t)lo=m+1;else hi=m;}const w=[bank.windows[lo-1],bank.windows[lo]].filter(Boolean).sort((a,b)=>Math.abs(a!.atMs-t)-Math.abs(b!.atMs-t))[0];return w&&Math.abs(w.atMs-t)<=bank.hopMs*.8?w.chroma:null;};
/** Resolve only the exact shared native accompaniment: the source first
 * pass starts at zero and subsequent passes are the same full performance
 * or exact terminal prefix. All three backing roles must agree byte-for-byte
 * in geometry. This does not authorize an unproved gap or a new restart. */
export function recurringNativeBackingPasses(plan:NativeRoleClockPlan,lead:NativeRoleClock):readonly NativeRolePass[]|null {
 const backing=["bass","other","drums"].map(role=>plan.roles.find(r=>r.role===role));
 if(plan.durationFrames<lead.frames||!Number.isSafeInteger(plan.durationFrames)||!Number.isSafeInteger(lead.frames)||lead.frames<=0||
  backing.some(r=>!r||!r.native||r.sourceId!==lead.sourceId||r.sourceChecksumSha256!==lead.sourceChecksumSha256||
   r.stemChecksumSha256!==lead.stemChecksums[r.role]||r.durationRatio!==1||r.pitchSemitones!==0||r.entryFrame!==0||
   r.preparedSourceFrames!==lead.frames||r.preparedOutputFrames!==lead.frames||r.nativeBackingRestartGapFrames!==undefined||
   r.renderMode!==undefined||r.warpPoints!==undefined||r.quietPhraseRotation!==undefined||r.restartGapFrames!==undefined||
   r.passes.length<1||r.passes.length>128))return null;
 const passes=backing[0]!.passes;
 if(backing.some(r=>JSON.stringify(r!.passes)!==JSON.stringify(passes)))return null;
 let cursor=0;
 for(const p of passes){
  const n=Math.min(lead.frames,plan.durationFrames-cursor);
  if(n<=0||p.timelineStartFrame!==cursor||p.sourceOffsetFrame!==0||p.durationFrames!==n||p.sourceDurationFrames!==n||p.tempoMap!==null)return null;
  cursor+=n;
 }
 return cursor===plan.durationFrames?passes:null;
}
/** Map audible time to the actual source pass; silence, the final endpoint
 * and join tapers supply no evidence. Exclude the 375ms FFT half-window
 * on either side of a repeated boundary rather than mixing two passages. */
export function recurringBackingTimeMs(passes:readonly NativeRolePass[],timelineFrame:number):number|null{
 if(!Number.isFinite(timelineFrame)||timelineFrame<0)return null;
 const pass=passes.find(p=>timelineFrame>=p.timelineStartFrame&&timelineFrame<p.timelineStartFrame+p.durationFrames);
 if(!pass)return null;
 const local=timelineFrame-pass.timelineStartFrame;
 if(passes.length>1&&(local<44100*.375||pass.durationFrames-local<44100*.375))return null;
 return (pass.sourceOffsetFrame+local)/44.1;
}
function validAffineVoice(v:NativeRolePlacement){
 return v.pitchSemitones===0&&!v.native&&!v.renderMode&&!v.warpPoints&&!v.quietPhraseRotation&&
  Number.isFinite(v.durationRatio)&&v.durationRatio>=.75&&v.durationRatio<=1.33&&
  v.preparedOutputFrames===Math.round(v.preparedSourceFrames*v.durationRatio)&&v.passes.length>=1&&v.passes.length<=3&&
  v.passes[0]?.timelineStartFrame===v.entryFrame&&v.passes[0]?.sourceDurationFrames===v.preparedSourceFrames&&v.passes[0]?.durationFrames===v.preparedOutputFrames&&
  v.passes.every((p,i)=>{
   const points=p.tempoMap?.points,previous=v.passes[i-1];
   return p.sourceOffsetFrame===0&&Number.isSafeInteger(p.sourceDurationFrames)&&p.sourceDurationFrames>0&&p.sourceDurationFrames<=v.preparedSourceFrames&&
    Number.isSafeInteger(p.durationFrames)&&p.durationFrames>0&&p.durationFrames<=v.preparedOutputFrames&&
    (i===v.passes.length-1||p.sourceDurationFrames===v.preparedSourceFrames&&p.durationFrames===v.preparedOutputFrames)&&
    (!previous||p.timelineStartFrame===previous.timelineStartFrame+previous.durationFrames+(i===1?v.restartGapFrames??0:0))&&!!points&&points.length>=2&&
    Math.abs(points[0]!.sourceMs)<.03&&Math.abs(points[0]!.outputMs)<.03&&
    Math.abs(points.at(-1)!.outputMs-p.durationFrames/44.1)<.05&&
    Math.abs(points.at(-1)!.sourceMs-p.sourceDurationFrames/44.1)<.05&&
    points.every((x,i)=>Number.isFinite(x.sourceMs)&&Number.isFinite(x.outputMs)&&Math.abs(x.outputMs-x.sourceMs*v.durationRatio)<.05&&
     (!i||x.sourceMs>points[i-1]!.sourceMs&&x.outputMs>points[i-1]!.outputMs));
  });
}
/** Conservative second look when global pitch collection failed. Use only
 * held-out verified recurring cores on the original native accompaniment,
 * mapped through its actual retained passes. Each complete singer pass and
 * real final prefix must independently agree. No new clock/entry decision. */
export function fitNativeRecurringVocalHarmony(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[],pitchFrames:readonly VocalPitchFrame[]){
 const voice=plan.roles.find(r=>r.role==="vocals");
 const lead=clocks.find(x=>x.sourceId===plan.leadSourceId);
 if(!lead||plan.nativeDeepBacking||!voice||!validAffineVoice(voice))return null;
 const backingPasses=recurringNativeBackingPasses(plan,lead);
 if(!backingPasses)return null;
 const b=selected.find(x=>x.role==="bass"),o=selected.find(x=>x.role==="other");if(!b||!o)return null;
 const core=measureNativeRecurringChordCores(lead,b,o)??measureNativeDirectChordCores(lead,b,o);if(!core)return null;
 return scorePlacedRecurringVocal(voice,backingPasses,core,pitchFrames);
}
/** The source core must have been independently verified before this pure
 * placement score is used. No invented bass or chord evidence at a restart. */
export function scorePlacedRecurringVocal(voice:NativeRolePlacement,backingPasses:readonly NativeRolePass[],core:NonNullable<ReturnType<typeof measureNativeRecurringChordCores>>,pitchFrames:readonly VocalPitchFrame[]){
 const stable=stableVocalPitchFrames(pitchFrames),passFits=voice.passes.map(pass=>{
  const fs=stable.filter(x=>x.timestampMs<pass.sourceDurationFrames/44.1);
  const rows=fs.flatMap(x=>{const t=pass.timelineStartFrame+x.timestampMs*44.1*voice.durationRatio;if(t>=pass.timelineStartFrame+pass.durationFrames)return [];
   const local=recurringBackingTimeMs(backingPasses,t);
   if(local===null)return [];
   const bc=at(core.bassBank,local),mc=at(core.melodyBank,local);
   return bc&&mc?[{note:x.nearestMidiNote!,quarter:Math.min(3,Math.floor(x.timestampMs/(pass.sourceDurationFrames/44.1)*4)),timeMs:t/44.1,chroma:{bass:bc,other:mc,melody:mc,guitar:null,piano:null},chord:core.chords.find(c=>local>=c.start&&local<c.end)?.pcs??null}]:[];
  });const decision=chooseNativeDeepHarmony(rows,fs.length);
  if(core.summary.method==="direct-source-windows"&&decision.status==="measured"){
   // Freeze the winner and independently inspect distinct note events
   // in each half of each performance quarter. No recurring prediction
   // or repeated singer source counts as a new observation.
   const distinct=rows.filter((r,i)=>!i||r.note!==rows[i-1]!.note||r.timeMs-rows[i-1]!.timeMs>=150);
   const p=decision.pitchSemitones, pc=(n:number)=>(n+120)%12;
   const support=(group:typeof rows,role:"bass"|"melody",shift:number)=>group.reduce((sum,r)=>sum+r.chroma[role][pc(r.note+shift)]!,0)/Math.max(1,group.length);
   for(let q=0;q<4;q++){
    const g=distinct.filter(r=>r.quarter===q),mid=g[Math.floor(g.length/2)]?.timeMs;
    for(const part of [g.filter(r=>r.timeMs<(mid??0)),g.filter(r=>r.timeMs>=(mid??0))]){
     const named=part.filter(r=>r.chord);
     if(part.length<12||named.length<12||new Set(part.map(r=>pc(r.note))).size<4||
      (["bass","melody"] as const).some(role=>support(part,role,p)-Math.max(...Array.from({length:9},(_,i)=>i-4).filter(shift=>shift!==p).map(shift=>support(part,role,shift)))<.025)||
      named.filter(r=>r.chord!.includes(pc(r.note+p))).length/named.length<.5)
       return {...decision,status:"unavailable" as const,pitchSemitones:0,reason:"Direct source cores do not independently support this vocal pitch in every held-out event partition."};
    }
   }
  }
  return decision;
 });
 const agreed=passFits.every(f=>f.status==="measured"&&f.pitchSemitones===passFits[0]!.pitchSemitones);
 return {semitones:agreed?passFits[0]!.pitchSemitones:0,status:agreed?"measured" as const:"unavailable" as const,
  summary:core.summary,passFits:passFits.map(f=>({status:f.status,reason:f.reason,pitchSemitones:f.pitchSemitones,stableFrames:f.stableFrames,matchedFrames:f.matchedFrames}))};
}
