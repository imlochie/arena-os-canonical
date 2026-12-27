import type {NativeRoleClockPlan,NativeRolePass} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
export type Quarter={events:number;missingBefore:number;missingAfter:number;beforeMeanMs:number;afterMeanMs:number;beforeP90Ms:number;afterP90Ms:number};
export type Training={events:number;strength:number;entryMs:number};
export type ExtendedVocalEntryEvidence={leadSourceChecksumSha256:string;leadDrumChecksumSha256:string;donorSourceChecksumSha256:string;donorVocalChecksumSha256:string;entryFrames:number;previousDurationFrames:number;candidateDurationFrames:number;periodMs:number;training:{beats:Training;attacks:Training};beats:Quarter[];attacks:Quarter[]};
const ms=(n:number)=>n/44.1,frames=(n:number)=>Math.round(n*44.1);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const nativePass=(at:number,n:number):NativeRolePass=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});
/** Re-check exact saved geometry before rendering; the evidence describes
 * source-relative coarse placement, not a new time/pitch transform. */
export function validateNativeExtendedVocalEntry(plan:NativeRoleClockPlan):boolean{
 const e=plan.nativeExtendedVocalEntry,v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums"),ref=plan.clockRefinement;
 if(!e||!v||v.native||!d?.native||!ref||plan.roles.length!==4||plan.roles.filter(r=>r.native).length!==3||plan.crossPulse||plan.nativeDeepBacking||
  ![e.leadSourceChecksumSha256,e.leadDrumChecksumSha256,e.donorSourceChecksumSha256,e.donorVocalChecksumSha256].every(x=>/^[a-f0-9]{64}$/i.test(x))||
  e.leadSourceChecksumSha256!==d.sourceChecksumSha256||e.leadDrumChecksumSha256!==d.stemChecksumSha256||
  e.donorSourceChecksumSha256!==v.sourceChecksumSha256||e.donorVocalChecksumSha256!==v.stemChecksumSha256||
  e.periodMs!==ref.lead.periodMs||e.periodMs<250||e.periodMs>1500||!Number.isSafeInteger(e.entryFrames)||
  e.entryFrames<frames(e.periodMs*.2)||e.entryFrames>frames(e.periodMs*.6)||v.entryFrame!==e.entryFrames||
  v.preparedOutputFrames!==e.previousDurationFrames||plan.durationFrames!==e.candidateDurationFrames||
  e.candidateDurationFrames!==e.previousDurationFrames+e.entryFrames||v.passes.length!==1||
  v.passes[0]?.timelineStartFrame!==e.entryFrames||v.passes[0]?.durationFrames!==v.preparedOutputFrames||
  v.passes[0]?.sourceOffsetFrame!==0||v.passes[0]?.sourceDurationFrames!==v.preparedSourceFrames||
  !same(v.passes[0]?.tempoMap,donorClipTempoMap(ms(v.preparedSourceFrames),ms(v.preparedOutputFrames),v.durationRatio)))return false;
 const leadFrames=d.preparedSourceFrames;
 if(e.previousDurationFrames<=leadFrames||plan.durationFrames>=2*leadFrames||
  !["drums","bass","other"].every(role=>plan.roles.some(r=>r.role===role&&r.native&&r.sourceId===plan.leadSourceId&&r.sourceChecksumSha256===e.leadSourceChecksumSha256&&
  r.preparedSourceFrames===leadFrames&&r.preparedOutputFrames===leadFrames&&r.entryFrame===0&&r.durationRatio===1&&r.pitchSemitones===0&&
  same(r.passes,[nativePass(0,leadFrames),nativePass(leadFrames,plan.durationFrames-leadFrames)]))))return false;
 const train=e.training;
 if(!train||![train.beats,train.attacks].every(t=>t&&Number.isSafeInteger(t.events)&&t.events>=30&&Number.isFinite(t.strength)&&t.strength>=.6&&t.strength<=1&&Number.isFinite(t.entryMs)&&t.entryMs>=0&&t.entryMs<e.periodMs)||
  Math.abs(train.beats.entryMs-train.attacks.entryMs)>35||frames((train.beats.entryMs+train.attacks.entryMs)/2)!==e.entryFrames)return false;
 const good=(rows:Quarter[],min:number)=>Array.isArray(rows)&&rows.length===4&&rows.every(q=>q&&Number.isSafeInteger(q.events)&&q.events>=min&&
  [q.missingBefore,q.missingAfter].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=Math.max(1,(q.events+n)*.03))&&q.missingAfter<=q.missingBefore&&
  [q.beforeMeanMs,q.afterMeanMs,q.beforeP90Ms,q.afterP90Ms].every(n=>Number.isFinite(n)&&n>=0&&n<=e.periodMs/2+1e-6)&&
  q.beforeMeanMs-q.afterMeanMs>=Math.max(e.periodMs*.04,q.beforeMeanMs*.20)&&q.beforeP90Ms-q.afterP90Ms>=e.periodMs*.04&&q.afterP90Ms<=e.periodMs*.36);
 return good(e.beats,20)&&good(e.attacks,8);
}