import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const SR=44100;
export type MelodicRepeatHalf={events:number;beforeMean:number;beforeP90:number;afterMean:number;afterP90:number};
export type NativeMelodicPairRepeatProof={
 version:"coherent-melodic-pair-repeat-v1";sourceId:string;sourceChecksumSha256:string;leadSourceId:string;leadSourceChecksumSha256:string;
 bassChecksum:string;otherChecksum:string;gapFrames:number;beatPeriodMs:number;trainSignedBeats:[number,number];nearestBeat:number;firstFrames:number;repeatStartFrame:number;
 bassSourceQuiet:{leadingFrames:number;trailingFrames:number};bassPreparedQuiet:{leadingFrames:number;trailingFrames:number};
 roles:{role:"bass"|"other";halves:[MelodicRepeatHalf,MelodicRepeatHalf]}[];
};
const validHalf=(h:MelodicRepeatHalf|undefined)=>!!h&&Number.isSafeInteger(h.events)&&h.events>=40&&[h.beforeMean,h.beforeP90,h.afterMean,h.afterP90].every(x=>Number.isFinite(x)&&x>=0&&x<=.5)&&h.afterMean<=.1&&h.afterP90<=.2&&h.beforeMean-h.afterMean>=.07&&h.beforeP90-h.afterP90>=.07;
export function quietBassRepeatEdge(q:{leadingFrames:number;trailingFrames:number}|undefined,gap:number,ratio=1){
 return !!q&&Number.isSafeInteger(q.leadingFrames)&&Number.isSafeInteger(q.trailingFrames)&&q.leadingFrames>=4410&&q.trailingFrames>=4410&&(q.leadingFrames+q.trailingFrames)*ratio>=gap;
}
export function melodicPairRepeatRoles(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),b=plan.roles.find(r=>r.role==="bass"),o=plan.roles.find(r=>r.role==="other");
 if(!v||!d||!b||!o||plan.roles.length!==4||!v.native||!d.native||b.native||o.native||v.sourceId!==plan.leadSourceId||d.sourceId!==v.sourceId||v.sourceChecksumSha256!==d.sourceChecksumSha256||b.sourceId===v.sourceId||o.sourceId!==b.sourceId||b.sourceChecksumSha256!==o.sourceChecksumSha256||
 plan.nativeDeepBacking||plan.nativeMelodicRestart||plan.crossPulse||plan.nativeStructuredRhythm||plan.nativeTonalOutroFade||plan.nativeBackingRestart||plan.bassRestartTiming||plan.nativeInstrumentPocket||
 [v,d].some(r=>r.entryFrame!==0||r.durationRatio!==1||r.pitchSemitones!==0||r.preparedSourceFrames!==plan.durationFrames||r.preparedOutputFrames!==plan.durationFrames||r.passes.length!==1||r.passes[0]!.timelineStartFrame!==0||r.passes[0]!.sourceOffsetFrame!==0||r.passes[0]!.durationFrames!==plan.durationFrames||r.passes[0]!.sourceDurationFrames!==plan.durationFrames||r.passes[0]!.tempoMap!==null||r.restartGapFrames!==undefined)||
 [b,o].some(r=>r.pitchSemitones!==0||r.renderMode||r.warpPoints||r.quietPhraseRotation||r.nativeRepeatStartFrame||r.nativeBackingRestartGapFrames||r.passes.length!==2||!Number.isFinite(r.durationRatio)||r.durationRatio<.75||r.durationRatio>1.33||r.preparedOutputFrames!==Math.round(r.preparedSourceFrames*r.durationRatio)||r.preparedSourceFrames<SR*45||r.preparedSourceFrames>SR*360)||
 b.durationRatio!==o.durationRatio||b.preparedSourceFrames!==o.preparedSourceFrames||b.preparedOutputFrames!==o.preparedOutputFrames||b.entryFrame!==o.entryFrame||JSON.stringify(b.passes)!==JSON.stringify(o.passes))return null;
 const [first,repeat]=b.passes;
 if(!first||!repeat||first.timelineStartFrame!==b.entryFrame||first.durationFrames!==b.preparedOutputFrames||first.sourceOffsetFrame!==0||first.sourceDurationFrames!==b.preparedSourceFrames||repeat.sourceOffsetFrame!==0||repeat.timelineStartFrame+repeat.durationFrames!==plan.durationFrames||repeat.durationFrames<SR*45||repeat.durationFrames>=b.preparedOutputFrames||
 [first,repeat].some(p=>!p.tempoMap||p.tempoMap.points.length<2||Math.abs(p.sourceDurationFrames*b.durationRatio-p.durationFrames)>2||Math.abs(p.tempoMap.points[0]!.sourceMs)>.03||Math.abs(p.tempoMap.points[0]!.outputMs)>.03||Math.abs(p.tempoMap.points.at(-1)!.sourceMs-p.sourceDurationFrames/44.1)>.05||Math.abs(p.tempoMap.points.at(-1)!.outputMs-p.durationFrames/44.1)>.05||p.tempoMap.points.some(x=>!Number.isFinite(x.sourceMs)||!Number.isFinite(x.outputMs)||Math.abs(x.outputMs-x.sourceMs*b.durationRatio)>.05)))return null;
 return {v,d,b,o,first,repeat};
}
export function validateNativeMelodicPairRepeat(plan:NativeRoleClockPlan){
 const p=plan.nativeMelodicPairRepeat;if(!p)return !["bass","other"].every(role=>plan.roles.some(r=>r.role===role&&!r.native&&r.restartGapFrames));
 const e=melodicPairRepeatRoles(plan);if(!e)return false;
 const {v,b,o,first,repeat}=e;
 return p.version==="coherent-melodic-pair-repeat-v1"&&b.sourceId===p.sourceId&&b.sourceChecksumSha256===p.sourceChecksumSha256&&v.sourceId===p.leadSourceId&&v.sourceChecksumSha256===p.leadSourceChecksumSha256&&b.stemChecksumSha256===p.bassChecksum&&o.stemChecksumSha256===p.otherChecksum&&
 Number.isSafeInteger(p.gapFrames)&&p.gapFrames>=2646&&p.gapFrames<=6615&&b.restartGapFrames===p.gapFrames&&o.restartGapFrames===p.gapFrames&&p.firstFrames===first.durationFrames&&p.repeatStartFrame===repeat.timelineStartFrame&&repeat.timelineStartFrame===first.timelineStartFrame+first.durationFrames+p.gapFrames&&repeat.sourceDurationFrames===Math.min(b.preparedSourceFrames,Math.ceil(repeat.durationFrames/b.durationRatio))&&
 Number.isFinite(p.beatPeriodMs)&&p.beatPeriodMs>=250&&p.beatPeriodMs<=1500&&Math.abs(p.beatPeriodMs-(plan.clockRefinement?.lead.periodMs??60000/plan.masterBpm))<1e-6&&p.gapFrames/44.1<=p.beatPeriodMs*.35&&Array.isArray(p.trainSignedBeats)&&p.trainSignedBeats.length===2&&p.trainSignedBeats.every(x=>Number.isFinite(x)&&x<-.1&&x>=-.35)&&Math.abs(p.trainSignedBeats[0]-p.trainSignedBeats[1])<=.05&&p.gapFrames===Math.round(-(.5*(p.trainSignedBeats[0]+p.trainSignedBeats[1]))*p.beatPeriodMs*44.1)&&Number.isSafeInteger(p.nearestBeat)&&p.nearestBeat>0&&
 quietBassRepeatEdge(p.bassSourceQuiet,p.gapFrames,b.durationRatio)&&quietBassRepeatEdge(p.bassPreparedQuiet,p.gapFrames)&&p.bassSourceQuiet.leadingFrames+p.bassSourceQuiet.trailingFrames<=b.preparedSourceFrames&&p.bassPreparedQuiet.leadingFrames+p.bassPreparedQuiet.trailingFrames<=b.preparedOutputFrames&&(!plan.nativeMelodicGroupClock||[plan.nativeMelodicGroupClock.bass,plan.nativeMelodicGroupClock.other].every(x=>x?.repeats?.length===1&&x.repeats[0]!.nearestBeat===p.nearestBeat))&&Array.isArray(p.roles)&&p.roles.length===2&&[b,o].every((r,i)=>p.roles[i]?.role===r.role&&Array.isArray(p.roles[i]!.halves)&&p.roles[i]!.halves.length===2&&p.roles[i]!.halves.every(validHalf));
}
