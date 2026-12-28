import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import type {DraftLocalClockSupport} from "./draft-local-clock-support";
import {parseQuietPhraseRotation,type QuietPhraseRotation} from "./native-quiet-phrase-rotation";
const SR=44100,ms=(f:number)=>f/44.1;
const int=(v:unknown,min=0)=>Number.isSafeInteger(v)&&Number(v)>=min;
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const sha=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/i.test(v);
export type LocalVocalScore={eligible:number;n:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
export type NativeLocalVocalProof={
 version:"native-local-vocal-pocket-v1";voiceSourceId:string;voiceChecksum:string;voiceStemChecksum:string;leadSourceId:string;leadChecksum:string;leadDrumChecksum:string;donorDrumChecksum:string;
 sourceFrames:number;preparedFrames:number;ratio:number;entryFrame:number;backingPassIndex:number;backingStartFrame:number;periodMs:number;donorPeriodMs:number;
 sourceRange:{startMs:number;endMs:number};leadRange:{startMs:number;endMs:number};leadRaw:DraftLocalClockSupport;leadDrums:DraftLocalClockSupport;donorRaw:DraftLocalClockSupport;donorDrums:DraftLocalClockSupport;
 rotation:QuietPhraseRotation;training:{events:number;halfMedianMs:number[]};heldoutBeats:LocalVocalScore[];sourceAttacks:LocalVocalScore[];preparedAttacks:LocalVocalScore[];actualOutput:LocalVocalScore[];outsideEvents:number;outsideMatched:number;
};
export function localVocalPlacement(plan:NativeRoleClockPlan){
 const v=plan.roles.find(r=>r.role==="vocals"),b=plan.roles.find(r=>r.role==="drums");
 const roles=plan.roles.map(r=>r.role).sort().join(",");
 // A deliberate local shift is not a replacement for a stronger established
 // source preparation or any specialized placement/balance decision.
 if(!v||!b||v.native||!b.native||v.sourceId===plan.leadSourceId||b.sourceId!==plan.leadSourceId||
 roles!=="bass,drums,other,vocals"||v.renderMode!==undefined||v.pitchSemitones!==0||v.warpPoints!==undefined||v.restartGapFrames!==undefined||v.passes.length!==1||
 plan.nativeVocalPlayOnce||plan.nativeExtendedVocalEntry||plan.nativeVocalEnding||plan.nativeVocalBackingTiming||plan.nativeVocalIntensity||plan.nativeFusedVocal||plan.nativeVocalPitchProof||plan.groupBalance||plan.deepVocalBalance||plan.nativeDeepBacking||plan.nativeDeepHarmony||plan.nativeBackingRestart||plan.crossPulse||plan.nativeMeterAlias||
 plan.roles.some(r=>r!==v&&(!r.native||r.sourceId!==b.sourceId||r.sourceChecksumSha256!==b.sourceChecksumSha256||r.preparedSourceFrames!==b.preparedSourceFrames||r.durationRatio!==1||r.pitchSemitones!==0||r.entryFrame!==0||r.renderMode!==undefined||r.quietPhraseRotation!==undefined||r.nativeBackingRestartGapFrames!==undefined||JSON.stringify(r.passes)!==JSON.stringify(b.passes)))||
 !finite(v.durationRatio)||v.durationRatio<.75||v.durationRatio>1.33||!int(v.preparedSourceFrames,SR*45)||v.preparedSourceFrames>SR*300||v.preparedOutputFrames!==Math.round(v.preparedSourceFrames*v.durationRatio)||
 v.passes[0]!.sourceOffsetFrame!==0||v.passes[0]!.sourceDurationFrames!==v.preparedSourceFrames||v.passes[0]!.durationFrames!==v.preparedOutputFrames||v.passes[0]!.timelineStartFrame!==v.entryFrame||v.entryFrame+v.preparedOutputFrames!==plan.durationFrames)return null;
 return {voice:v,backing:b};
}
function clock(x:DraftLocalClockSupport){
 return !!x&&x.verified===true&&finite(x.periodMs)&&x.periodMs>=250&&x.periodMs<=1500&&finite(x.phaseOffsetMs)&&Math.abs(x.phaseOffsetMs)<=Math.min(40,x.periodMs*.12)&&Array.isArray(x.quarters)&&x.quarters.length===4&&x.quarters.every(q=>q&&int(q.observed,6)&&int(q.beatSlots,4)&&int(q.covered,Math.max(3,Math.ceil(q.beatSlots*.45)))&&q.covered<=q.observed&&finite(q.support)&&q.support>=.4&&q.support<=1&&finite(q.offPhaseSupport)&&q.offPhaseSupport>=0&&q.offPhaseSupport<=1&&q.support-q.offPhaseSupport>=.18&&finite(q.phaseErrorMs)&&Math.abs(q.phaseErrorMs)<=18);
}
function pairClock(a:DraftLocalClockSupport,b:DraftLocalClockSupport,period:number){
 return clock(a)&&clock(b)&&(a.periodMs+b.periodMs)/2===period&&Math.abs(a.phaseOffsetMs-b.phaseOffsetMs)<=10&&Math.abs(a.periodMs/b.periodMs-1)<=.005;
}
function scores(s:LocalVocalScore[],min:number,coverage:number,meanWin=15,p90Win=10,maxMean=28){
 return Array.isArray(s)&&s.length===2&&s.every(r=>r&&int(r.eligible,min)&&int(r.n,min)&&r.n<=r.eligible&&r.n>=r.eligible*coverage&&[r.beforeMeanMs,r.afterMeanMs,r.beforeP90Ms,r.afterP90Ms].every(x=>finite(x)&&x>=0)&&r.beforeMeanMs-r.afterMeanMs>=meanWin&&r.beforeP90Ms-r.afterP90Ms>=p90Win&&r.afterMeanMs<=maxMean&&r.afterP90Ms<=55);
}
function range(x:{startMs:number;endMs:number},frames:number){return !!x&&finite(x.startMs)&&finite(x.endMs)&&x.startMs>=0&&x.endMs<=ms(frames)&&x.endMs-x.startMs>=16000&&x.endMs-x.startMs<=45000;}
export function validateNativeLocalVocalPlan(plan:NativeRoleClockPlan){
 const pair=localVocalPlacement(plan),p=plan.nativeLocalVocal;if(!pair||!p||p.version!=="native-local-vocal-pocket-v1")return false;
 const {voice:v,backing:b}=pair,r=parseQuietPhraseRotation(p.rotation,v.preparedOutputFrames),vr=parseQuietPhraseRotation(v.quietPhraseRotation,v.preparedOutputFrames);
 if(!r||!vr||JSON.stringify(r)!==JSON.stringify(vr)||!sha(p.voiceChecksum)||!sha(p.voiceStemChecksum)||!sha(p.leadChecksum)||!sha(p.leadDrumChecksum)||!sha(p.donorDrumChecksum)||p.donorDrumChecksum===p.voiceChecksum||
 p.voiceSourceId!==v.sourceId||p.voiceChecksum!==v.sourceChecksumSha256||p.voiceStemChecksum!==v.stemChecksumSha256||p.leadSourceId!==b.sourceId||p.leadChecksum!==b.sourceChecksumSha256||p.leadDrumChecksum!==b.stemChecksumSha256||p.sourceFrames!==v.preparedSourceFrames||p.preparedFrames!==v.preparedOutputFrames||p.ratio!==v.durationRatio||p.entryFrame!==v.entryFrame||
 !int(p.backingPassIndex)||!finite(p.periodMs)||!finite(p.donorPeriodMs)||Math.abs(p.donorPeriodMs*p.ratio/p.periodMs-1)>.015||Math.abs(ms(r.deltaFrames))>.22*p.periodMs)return false;
 const pass=b.passes[p.backingPassIndex];if(!pass||pass.timelineStartFrame!==p.backingStartFrame||pass.tempoMap!==null||pass.sourceDurationFrames!==pass.durationFrames||v.entryFrame+r.changedStartFrame<pass.timelineStartFrame||v.entryFrame+r.changedEndFrame>pass.timelineStartFrame+pass.durationFrames)return false;
 const offset=ms(v.entryFrame-pass.timelineStartFrame+pass.sourceOffsetFrame);
 if(!range(p.sourceRange,v.preparedSourceFrames)||!range(p.leadRange,b.preparedSourceFrames)||p.sourceRange.startMs>ms(r.startFrame)/p.ratio||p.sourceRange.endMs<ms(r.endFrame)/p.ratio||p.leadRange.startMs>offset+ms(r.changedStartFrame)||p.leadRange.endMs<offset+ms(r.changedEndFrame)||
 !pairClock(p.leadRaw,p.leadDrums,p.periodMs)||!pairClock(p.donorRaw,p.donorDrums,p.donorPeriodMs))return false;
 const t=p.training;
 return !!t&&int(t.events,6)&&Array.isArray(t.halfMedianMs)&&t.halfMedianMs.length===2&&t.halfMedianMs.every(finite)&&Math.sign(t.halfMedianMs[0]!)===Math.sign(t.halfMedianMs[1]!)&&Math.abs(t.halfMedianMs[0]!-t.halfMedianMs[1]!)<=15&&t.halfMedianMs.every(x=>Math.abs(x+ms(r.deltaFrames))<=16)&&
 scores(p.heldoutBeats,3,.95)&&scores(p.sourceAttacks,5,.95)&&scores(p.preparedAttacks,5,.70)&&scores(p.actualOutput,5,1,12,8,32)&&int(p.outsideEvents,8)&&p.outsideMatched===p.outsideEvents;
}
