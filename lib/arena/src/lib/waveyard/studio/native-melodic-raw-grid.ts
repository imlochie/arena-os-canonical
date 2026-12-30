import {analyseStereoPcm} from "./mashup";
import {fitNativeTripletMelodicRestart} from "./native-melodic-triplet-restart";
import {verifyMelodicGroupPhase} from "./native-melodic-group-clock";
import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

/** A complete separation may assign a quiet terminal beat differently.
 * Frequency and source geometry are already selected; do not re-fit a
 * duration or use the reference mix. If the selected-drum grid's triplet
 * restart fails the actual pair's phase gate, offer exactly the measured
 * original-source grid as an independent hypothesis. It must pass the
 * same fixed-band original/drum proof and the unchanged phase gate, then
 * callers must re-run full harmonic and actual preparation acceptance. */
export function fitNativeRawTripletGridAlternative(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];selected:readonly NativeRolePcm[];original:{pcm:Float32Array;sourceChecksumSha256:string}}){
 const {plan,clocks,selected,original}=input,restart=plan.nativeMelodicRestart;
 const lead=clocks.find(x=>x.sourceId===plan.leadSourceId),drum=selected.find(x=>x.sourceId===plan.leadSourceId&&x.role==="drums");
 if(!lead||!drum||clocks.length!==2||!plan.crossPulse||restart?.kind!=="measured-triplet-grid-v1"||restart.gridOrigin||plan.nativeMelodicGroupClock||
  original.sourceChecksumSha256!==lead.sourceChecksumSha256||original.pcm.length!==lead.frames*2||
  drum.sourceChecksumSha256!==lead.sourceChecksumSha256||drum.stemChecksumSha256!==restart.drumChecksumSha256||
  verifyMelodicGroupPhase(plan,clocks,selected))return null;
 const raw=analyseStereoPcm(original.pcm);
 const bpm=raw.bpm,grid=raw.beatGridMs,confidence=raw.beatConfidence??0;
 if(!bpm||!grid||!Number.isFinite(bpm)||Math.abs(bpm/lead.bpm-1)>.015||
  (raw.bpmConfidence??0)<.5||confidence<.7||grid.length<40||
  JSON.stringify(grid)===JSON.stringify(lead.beatGridMs))return null;
 // Keep the selected/cooperatively measured BPM family, ratio, pitch,
 // role selection and entry. Only the source phase view is reconsidered.
 const alternateLead={...lead,confidence:Math.min(lead.confidence,confidence),beatGridMs:grid};
 const alternateClocks=clocks.map(x=>x===lead?alternateLead:x);
 const {nativeMelodicRestart:_,...bare}=plan;
 const candidate=fitNativeTripletMelodicRestart({plan:bare,clocks:alternateClocks,nativeDrums:drum,nativeOriginal:original});
 if(!candidate||candidate.nativeMelodicRestart?.kind!=="measured-triplet-grid-v1"||!verifyMelodicGroupPhase(candidate,alternateClocks,selected))return null;
 return {plan:{...candidate,nativeMelodicRestart:{...candidate.nativeMelodicRestart,gridOrigin:"original-source" as const}},clocks:alternateClocks};
}
