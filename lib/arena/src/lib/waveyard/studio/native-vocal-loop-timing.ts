import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectSpectralAttacks,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {validateNativeVocalLoopTiming,vocalLoopScoresAccepted,type VocalLoopScore,type VocalLoopRows} from "./native-vocal-loop-timing-geometry";
const ms=(n:number)=>n/44.1,frame=(n:number)=>Math.round(n*44.1),mod=(x:number,p:number)=>((x%p)+p)%p,wrap=(x:number,p:number)=>mod(x+p/2,p)-p/2;
const nativePass=(at:number,n:number):NativeRolePass=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});
const ordered=(a:readonly number[],span:number)=>a.length>0&&a.every((t,i)=>Number.isFinite(t)&&t>=0&&t<span&&(!i||t>a[i-1]!));
function lag(g:readonly number[],t:number){
 if(t<g[0]!||t>g.at(-1)!)return null;let lo=0,hi=g.length;
 while(lo<hi){const m=(lo+hi)>>>1;if(g[m]!<t)lo=m+1;else hi=m;}
 const a=g[lo-1],b=g[lo];return a===undefined?t-b!:b===undefined?t-a:Math.abs(t-a)<=Math.abs(t-b)?t-a:t-b;
}
/** Each corroborated source attack may be matched to at most one actual
 * prepared attack, in order, and never more than 65 ms from its map. */
export function matchPreparedVocalAttacks(source:readonly number[],prepared:readonly number[],ratio:number){
 const result=new Map<number,number>();let previous=-1;
 for(const t of source){const target=t*ratio;let lo=previous+1,hi=prepared.length;while(lo<hi){const m=(lo+hi)>>>1;if(prepared[m]!<target)lo=m+1;else hi=m;}
  const candidates=[lo-1,lo].filter(i=>i>previous&&i<prepared.length).sort((a,b)=>Math.abs(prepared[a]!-target)-Math.abs(prepared[b]!-target));
  const k=candidates[0];if(k===undefined||Math.abs(prepared[k]!-target)>65)continue;result.set(t,prepared[k]!);previous=k;
 }return result;
}
/** Require every 10ms window at both physical edges to be quiet. Preserving
 * these exact samples and adding silence must not interrupt active backing. */
export function quietNativeVocalLoopJoin(pcm:Float32Array){
 const edge=4410,hop=441;
 if(pcm.length%2||pcm.length<edge*4)return false;
 for(const at of [0,pcm.length/2-edge])for(let i=at;i<at+edge;i+=hop){let power=0,peak=0;for(let j=i*2;j<(i+hop)*2;j++){const x=pcm[j]!;if(!Number.isFinite(x))return false;power+=x*x;peak=Math.max(peak,Math.abs(x));}if(peak>10**(-35/20)||Math.sqrt(power/(hop*2))>10**(-48/20))return false;}
 return true;
}
/** Compare the exact same original source events and actual prepared attacks
 * before/after; learn no lyric timing and do not quantize syncopation. The
 * candidate is determined by the independently measured source intercepts
 * and complete native cycle; all quarters and both passes must corroborate. */
export function proposeNativeVocalLoopTiming(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];voicedAttacksMs:readonly number[];preparedAttacksMs:readonly number[]}):NativeRoleClockPlan|null{
 const {plan,clocks,voicedAttacksMs,preparedAttacksMs}=input,v=plan.roles.find(r=>r.role==="vocals"),ref=plan.clockRefinement,bed=plan.roles.filter(r=>r.native);
 if(!v||v.native||v.pitchSemitones!==0||v.renderMode!==undefined||v.warpPoints!==undefined||v.passes.length!==1||plan.roles.length!==4||bed.length!==3||!ref||
  Object.keys(plan).some(k=>!["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles"].includes(k)))return null;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===v.sourceId);
 if(!lead||!donor||lead.sourceId===donor.sourceId||lead.confidence<.7||donor.confidence<.7||lead.sampleRate!==44100||donor.sampleRate!==44100||
  v.sourceChecksumSha256!==donor.sourceChecksumSha256||v.stemChecksumSha256!==donor.stemChecksums.vocals||v.preparedSourceFrames!==donor.frames)return null;
 const l=refineVerifiedNativeClock({...lead,durationMs:ms(lead.frames)}),d=refineVerifiedNativeClock({...donor,durationMs:ms(donor.frames)}),period=ref.lead.periodMs,ratio=v.durationRatio;
 if(!l||!d||l.periodMs!==period||d.periodMs!==ref.donor.periodMs||l.interceptMs!==ref.lead.interceptMs||d.interceptMs!==ref.donor.interceptMs||ref.durationRatio!==ratio||Math.abs(d.periodMs*ratio/period-1)>.015)return null;
 const old=v.passes[0]!,cycle=ms(lead.frames),span=ms(donor.frames),oldTail=plan.durationFrames-lead.frames;
 if(old.sourceOffsetFrame!==0||old.sourceDurationFrames!==donor.frames||old.timelineStartFrame!==v.entryFrame||old.durationFrames!==v.preparedOutputFrames||
  plan.durationFrames!==v.entryFrame+v.preparedOutputFrames||oldTail<44100*25||oldTail>lead.frames||bed.some(r=>r.sourceId!==lead.sourceId||r.sourceChecksumSha256!==lead.sourceChecksumSha256||r.stemChecksumSha256!==lead.stemChecksums[r.role]||
   r.preparedSourceFrames!==lead.frames||r.preparedOutputFrames!==lead.frames||r.entryFrame!==0||r.durationRatio!==1||r.pitchSemitones!==0||JSON.stringify(r.passes)!==JSON.stringify([nativePass(0,lead.frames),nativePass(lead.frames,oldTail)])))return null;
 if(!ordered(lead.beatGridMs,cycle)||!ordered(donor.beatGridMs,span)||!ordered(voicedAttacksMs,span)||!ordered(preparedAttacksMs,ms(v.preparedOutputFrames)))return null;
 const desired=l.interceptMs-d.interceptMs*ratio,entry=frame(ms(v.entryFrame)+wrap(desired-ms(v.entryFrame),period)),restart=frame(Math.ceil(cycle/period)*period),gap=restart-lead.frames,duration=entry+v.preparedOutputFrames,tail=duration-restart;
 if(entry<0||entry>44100||Math.abs(ms(entry-v.entryFrame))<30||Math.abs(ms(entry-v.entryFrame))>200||gap<2646||gap>8820||tail<44100*25||tail>lead.frames)return null;
 const matches=matchPreparedVocalAttacks(voicedAttacksMs,preparedAttacksMs,ratio),seam=ms(restart),newEntry=ms(entry),oldEntry=ms(v.entryFrame);
 // Do not add an extra accompaniment gap across a corroborated new vocal
 // attack. A sustained vocal sound remains the same performance.
 if(voicedAttacksMs.some(t=>{const z=newEntry+t*ratio;return z>=cycle-100&&z<=seam+100;})||
  [...matches.values()].some(t=>{const z=newEntry+t;return z>=cycle-35&&z<=seam+35;}))return null;
 const score=(times:readonly number[],actual:boolean):VocalLoopRows=>{
  type Pair={t:number;previous:number;current:number;pass:number};
  const rows:Pair[]=[],eligible=Array(6).fill(0) as number[];
  for(const t of times){const q=Math.min(3,Math.floor(t/span*4)),nominal=t*ratio,prepared=actual?matches.get(t):nominal;
   const beforeNominal=oldEntry+nominal,afterNominal=newEntry+nominal;
   const pass=beforeNominal<cycle&&afterNominal<cycle?0:beforeNominal>=cycle&&afterNominal>=seam?1:-1;
   eligible[q]!++;if(pass>=0)eligible[4+pass]!++;if(prepared===undefined)continue;
   const previous=oldEntry+prepared,current=newEntry+prepared,oldBase=previous<cycle?0:cycle,newBase=current<cycle?0:current>=seam?seam:null;
   const donorPhase=lag(donor.beatGridMs,t),oldPhase=lag(lead.beatGridMs,previous-oldBase),newPhase=newBase===null?null:lag(lead.beatGridMs,current-newBase);
   if(donorPhase===null||oldPhase===null||newPhase===null)continue;
   rows.push({t,pass,previous:Math.abs(wrap(oldPhase-donorPhase*ratio,period)),current:Math.abs(wrap(newPhase-donorPhase*ratio,period))});
  }
  const row=(a:Pair[],n:number):VocalLoopScore=>{const x=a.map(r=>r.previous),y=a.map(r=>r.current),mean=(z:number[])=>z.reduce((s,v)=>s+v,0)/Math.max(1,z.length),p90=(z:number[])=>[...z].sort((a,b)=>a-b)[Math.floor(z.length*.9)]??Infinity;
   return {events:a.length,eligible:n,beforeMeanMs:mean(x),afterMeanMs:mean(y),beforeP90Ms:p90(x),afterP90Ms:p90(y)};};
  return {quarters:Array.from({length:4},(_,q)=>row(rows.filter(r=>Math.min(3,Math.floor(r.t/span*4))===q),eligible[q]!)),passes:[0,1].map(k=>row(rows.filter(r=>r.pass===k),eligible[4+k]!))};
 };
 const beats=score(donor.beatGridMs,false),sourceAttacks=score(voicedAttacksMs,false),preparedAttacks=score(voicedAttacksMs,true);
 if(!vocalLoopScoresAccepted(beats,.95,20)||!vocalLoopScoresAccepted(sourceAttacks,.95,20)||!vocalLoopScoresAccepted(preparedAttacks,.70,15))return null;
 const candidate:NativeRoleClockPlan={...plan,durationFrames:duration,nativeVocalBackingTiming:{oldEntryFrame:v.entryFrame,entryFrame:entry,gapFrames:gap,restartFrame:restart,leadFrames:lead.frames,oldDurationFrames:plan.durationFrames,periodMs:period,
  leadSourceChecksumSha256:lead.sourceChecksumSha256,donorSourceChecksumSha256:donor.sourceChecksumSha256,donorVocalChecksumSha256:v.stemChecksumSha256,beats,sourceAttacks,preparedAttacks,seamAttacks:0},
  roles:plan.roles.map(r=>r.native?{...r,nativeBackingRestartGapFrames:gap,passes:[r.passes[0]!,nativePass(restart,tail)]}:{...r,entryFrame:entry,passes:[{...old,timelineStartFrame:entry}]})};
 return validateNativeVocalLoopTiming(candidate)?candidate:null;
}
export function fitNativeVocalLoopTiming(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 const v=plan.roles.find(r=>r.role==="vocals"&&!r.native),bed=plan.roles.filter(r=>r.native);
 if(!v||!plan.clockRefinement||v.passes.length!==1||v.pitchSemitones!==0||plan.roles.length!==4||bed.length!==3||
  plan.durationFrames<=bed[0]!.preparedSourceFrames||plan.nativeExtendedVocalEntry||plan.nativeVocalBackingTiming||plan.nativeVocalPitchProof||plan.groupBalance)return plan;
 const valid=(r:typeof v,s:NativeRolePcm|undefined)=>s&&s.sourceId===r!.sourceId&&s.sourceChecksumSha256===r!.sourceChecksumSha256&&s.stemChecksumSha256===r!.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===r!.preparedSourceFrames*2;
 for(const r of bed){const s=selected.find(s=>s.role===r.role&&s.sourceId===r.sourceId);if(!valid(r,s)||!quietNativeVocalLoopJoin(s!.pcm))return plan;}
 const voice=selected.find(s=>s.role==="vocals"&&s.sourceId===v.sourceId);if(!valid(v,voice))return plan;
 const mono=downsampleToAnalysisPcm(voice!.pcm),voiced=detectVocalPitchFrames(mono).filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null);
 const voicedAttacksMs=detectSpectralAttacks(mono).filter(a=>a.confidence>=.5&&a.strength>=.15&&voiced.some(f=>Math.abs(f.timestampMs-a.timestampMs)<=100)).map(a=>a.timestampMs);
 const prepared=prepareWholeRoleSource(voice!.pcm,v.durationRatio,0);if(prepared.length!==v.preparedOutputFrames*2)return plan;
 const preparedAttacksMs=detectSpectralAttacks(downsampleToAnalysisPcm(prepared)).filter(a=>a.confidence>=.5&&a.strength>=.15).map(a=>a.timestampMs);
 return proposeNativeVocalLoopTiming({plan,clocks,voicedAttacksMs,preparedAttacksMs})??plan;
}
