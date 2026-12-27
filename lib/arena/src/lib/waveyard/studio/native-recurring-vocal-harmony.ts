import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import type {VocalPitchFrame} from "../types/vocal-analysis";
import {measureNativeRecurringChordCores} from "./native-recurring-harmony-source";
import {stableVocalPitchFrames} from "./native-vocal-pitch-proof";
import {chooseNativeDeepHarmony} from "./native-deep-vocal-harmony";
import type {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
const at=(bank:ReturnType<typeof measureVocalBackingPitchBank>,t:number)=>{let lo=0,hi=bank.windows.length;while(lo<hi){const m=(lo+hi)>>>1;if(bank.windows[m]!.atMs<t)lo=m+1;else hi=m;}const w=[bank.windows[lo-1],bank.windows[lo]].filter(Boolean).sort((a,b)=>Math.abs(a!.atMs-t)-Math.abs(b!.atMs-t))[0];return w&&Math.abs(w.atMs-t)<=bank.hopMs*.8?w.chroma:null;};
/** Conservative second look when global pitch collection failed. Use only
 * held-out verified recurring cores on the native unlooped backing. Each
 * complete singer pass and real final prefix must independently agree;
 * unchanged or sparse evidence never authorizes a new transpose. */
export function fitNativeRecurringVocalHarmony(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[],pitchFrames:readonly VocalPitchFrame[]){
 const voice=plan.roles.find(r=>r.role==="vocals"),bass=plan.roles.find(r=>r.role==="bass"),other=plan.roles.find(r=>r.role==="other"),drum=plan.roles.find(r=>r.role==="drums");
 const lead=clocks.find(x=>x.sourceId===plan.leadSourceId);
 if(!lead||plan.nativeDeepBacking||!voice||voice.native||voice.pitchSemitones!==0||!bass||!other||!drum||
  ![bass,other,drum].every(r=>r.native&&r.sourceId===lead.sourceId&&r.passes.length===1&&r.passes[0]?.timelineStartFrame===0&&r.passes[0]?.sourceDurationFrames===lead.frames)||
  voice.passes.length<1||voice.passes.length>3||voice.passes[0]?.sourceDurationFrames!==voice.preparedSourceFrames||voice.passes.some(p=>p.sourceOffsetFrame!==0||!p.tempoMap)||plan.durationFrames!==lead.frames)return null;
 const b=selected.find(x=>x.role==="bass"),o=selected.find(x=>x.role==="other");if(!b||!o)return null;
 const core=measureNativeRecurringChordCores(lead,b,o);if(!core)return null;
 const stable=stableVocalPitchFrames(pitchFrames),passFits=voice.passes.map(pass=>{
  const fs=stable.filter(x=>x.timestampMs<pass.sourceDurationFrames/44.1);
  const rows=fs.flatMap(x=>{const t=pass.timelineStartFrame+x.timestampMs*44.1*voice.durationRatio;if(t>=pass.timelineStartFrame+pass.durationFrames)return [];
   const local=t/44.1,bc=at(core.bassBank,local),mc=at(core.melodyBank,local);
   return bc&&mc?[{note:x.nearestMidiNote!,quarter:Math.min(3,Math.floor(x.timestampMs/(pass.sourceDurationFrames/44.1)*4)),timeMs:local,chroma:{bass:bc,other:mc,melody:mc,guitar:null,piano:null},chord:core.chords.find(c=>local>=c.start&&local<c.end)?.pcs??null}]:[];
  });return chooseNativeDeepHarmony(rows,fs.length);
 });
 const agreed=passFits.every(f=>f.status==="measured"&&f.pitchSemitones===passFits[0]!.pitchSemitones);
 return {semitones:agreed?passFits[0]!.pitchSemitones:0,status:agreed?"measured" as const:"unavailable" as const,
  summary:core.summary,passFits:passFits.map(f=>({status:f.status,reason:f.reason,pitchSemitones:f.pitchSemitones,stableFrames:f.stableFrames,matchedFrames:f.matchedFrames}))};
}
