import type {NativeRoleClock,NativeRoleClockPlan,NativeRolePass} from "./native-lead-role-clock";
import {donorClipTempoMap} from "./local-tempo-map";
import type {NativeRolePcm} from "./native-lead-role-render";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectSpectralAttacks,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import type {Quarter,Training,ExtendedVocalEntryEvidence} from "./native-extended-vocal-entry-geometry";
const ms=(n:number)=>n/44.1,frames=(n:number)=>Math.round(n*44.1);
const mod=(n:number,p:number)=>((n%p)+p)%p,wrap=(n:number,p:number)=>mod(n+p/2,p)-p/2;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
function lag(grid:readonly number[],t:number):number|null{
 if(t<grid[0]!||t>grid.at(-1)!)return null;
 let lo=0,hi=grid.length;
 while(lo<hi){const m=(lo+hi)>>>1;if(grid[m]!<t)lo=m+1;else hi=m;}
 const a=grid[lo-1],b=grid[lo];return a===undefined?t-b!:b===undefined?t-a:Math.abs(t-a)<=Math.abs(t-b)?t-a:t-b;
}
const nativePass=(at:number,n:number):NativeRolePass=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});
/** Coarse phase candidate ONLY for a complete extended vocal performance over
 * three unchanged native backing lanes. No tempo/pitch change, no extra break,
 * no shortened phrase or source tail. The independently observed beat and
 * voiced-attack phase must agree on training quarters 1/3, and both improve
 * held-out quarters 2/4. This is not a fine phrase-fit or listening verdict. */
export function proposeExtendedVocalEntry(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];voicedAttacksMs:readonly number[]}):{plan:NativeRoleClockPlan;evidence:ExtendedVocalEntryEvidence}|null{
 const {plan,clocks,voicedAttacksMs}=input,voice=plan.roles.find(r=>r.role==="vocals"),bed=plan.roles.filter(r=>r.native),ref=plan.clockRefinement;
 if(!voice||voice.native||voice.entryFrame!==0||voice.passes.length!==1||plan.roles.length!==4||bed.length!==3||
  !["drums","bass","other"].every(r=>bed.some(b=>b.role===r))||!ref||plan.crossPulse||plan.nativeDeepBacking||
  Object.keys(plan).some(k=>!["leadSourceId","durationFrames","masterBpm","clockRefinement","octaveSnapCorrection","roles"].includes(k)))return null;
 const lead=clocks.find(c=>c.sourceId===plan.leadSourceId),donor=clocks.find(c=>c.sourceId===voice.sourceId);
 if(clocks.length!==2||!lead||!donor||lead.sourceId===donor.sourceId||lead.sampleRate!==44100||donor.sampleRate!==44100||
  lead.confidence<.7||donor.confidence<.7||voice.sourceChecksumSha256!==donor.sourceChecksumSha256||voice.stemChecksumSha256!==donor.stemChecksums.vocals||
  voice.preparedSourceFrames!==donor.frames||voice.pitchSemitones!==0||voice.warpPoints!==undefined||voice.renderMode!==undefined)return null;
 const period=ref.lead.periodMs,ratio=voice.durationRatio,span=ms(donor.frames),cycle=ms(lead.frames),original=voice.passes[0]!;
 if(![period,ratio,span,cycle].every(Number.isFinite)||period<250||period>1500||ratio<.75||ratio>1.33||
  Math.abs(ref.durationRatio-ratio)>1e-9||Math.abs(ref.donor.periodMs*ratio/period-1)>.015||
  voice.preparedOutputFrames!==frames(span*ratio)||plan.durationFrames!==voice.preparedOutputFrames||
  plan.durationFrames<=lead.frames||plan.durationFrames>=2*lead.frames||
  original.timelineStartFrame!==0||original.durationFrames!==plan.durationFrames||original.sourceOffsetFrame!==0||original.sourceDurationFrames!==donor.frames||
  !same(original.tempoMap,donorClipTempoMap(span,ms(original.durationFrames),ratio))||
  bed.some(r=>r.sourceId!==lead.sourceId||r.sourceChecksumSha256!==lead.sourceChecksumSha256||r.stemChecksumSha256!==lead.stemChecksums[r.role]||
  r.durationRatio!==1||r.pitchSemitones!==0||r.entryFrame!==0||r.preparedSourceFrames!==lead.frames||r.preparedOutputFrames!==lead.frames||
  r.renderMode!==undefined||r.warpPoints!==undefined||!same(r.passes,[nativePass(0,lead.frames),nativePass(lead.frames,plan.durationFrames-lead.frames)])))return null;
 const valid=(g:readonly number[],n:number)=>g.length>=60&&g.length<=10000&&g.every((t,i)=>Number.isFinite(t)&&t>=0&&t<n&&(!i||t>g[i-1]!));
 if(!valid(lead.beatGridMs,cycle)||!valid(donor.beatGridMs,span)||!voicedAttacksMs.every((t,i)=>Number.isFinite(t)&&t>=0&&t<span&&(!i||t>voicedAttacksMs[i-1]!)))return null;
 const error=(t:number,entry:number)=>{const when=t*ratio+entry;const a=lag(donor.beatGridMs,t),b=lag(lead.beatGridMs,when<cycle?when:when-cycle);return a===null||b===null?null:wrap(b-a*ratio,period);};
 const train=(events:readonly number[]):Training|null=>{
  const e=events.filter(t=>t<span/4||t>=span/2&&t<span*3/4).map(t=>error(t,0)).filter((t):t is number=>t!==null);
  if(e.length<30)return null;const x=e.reduce((s,t)=>s+Math.cos(t/period*2*Math.PI),0),y=e.reduce((s,t)=>s+Math.sin(t/period*2*Math.PI),0);
  return {events:e.length,strength:Math.hypot(x,y)/e.length,entryMs:mod(-Math.atan2(y,x)*period/(2*Math.PI),period)};
 };
 const beats=train(donor.beatGridMs),attacks=train(voicedAttacksMs);
 if(!beats||!attacks||Math.min(beats.strength,attacks.strength)<.6||Math.abs(beats.entryMs-attacks.entryMs)>35)return null;
 const entry=frames((beats.entryMs+attacks.entryMs)/2),duration=plan.durationFrames+entry;
 // Only a substantial, bounded phase adjustment. Do not jump a near-entire
 // beat if the correct phase actually lies just before the current origin.
 if(entry<frames(period*.2)||entry>frames(period*.6)||duration>=2*lead.frames)return null;
 const evidence=(events:readonly number[],minimum:number):Quarter[]|null=>{
  const results:Quarter[]=[];
  for(let q=0;q<4;q++){const old:number[]=[],next:number[]=[],selected=events.filter(t=>t>=span*q/4&&t<span*(q+1)/4);let missingBefore=0,missingAfter=0;
   for(const t of selected){const a=error(t,0),b=error(t,ms(entry));if(a===null)missingBefore++;if(b===null)missingAfter++;if(a!==null&&b!==null){old.push(Math.abs(a));next.push(Math.abs(b));}}
   if(old.length<minimum||missingAfter>missingBefore||Math.max(missingBefore,missingAfter)>Math.max(1,selected.length*.03))return null;
   const mean=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length,p90=(xs:number[])=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length*.9)]!;
   const s={events:old.length,missingBefore,missingAfter,beforeMeanMs:mean(old),afterMeanMs:mean(next),beforeP90Ms:p90(old),afterP90Ms:p90(next)};
   // A coarse placement must make a material improvement in every quarter,
   // but residual error is explicitly reported, not called a verified pocket.
   if(s.beforeMeanMs-s.afterMeanMs<Math.max(period*.04,s.beforeMeanMs*.20)||
    s.beforeP90Ms-s.afterP90Ms<period*.04||s.afterP90Ms>period*.36)return null;
   results.push(s);
  }return results;
 };
 const beatRows=evidence(donor.beatGridMs,20),attackRows=evidence(voicedAttacksMs,8);
 if(!beatRows||!attackRows)return null;
 const candidate:NativeRoleClockPlan={...plan,durationFrames:duration,roles:plan.roles.map(r=>r.native?
  {...r,passes:[r.passes[0]!,nativePass(lead.frames,duration-lead.frames)]}:
  {...r,entryFrame:entry,passes:[{...original,timelineStartFrame:entry}]})};
 return {plan:candidate,evidence:{leadSourceChecksumSha256:lead.sourceChecksumSha256,leadDrumChecksumSha256:lead.stemChecksums.drums!,donorSourceChecksumSha256:donor.sourceChecksumSha256,donorVocalChecksumSha256:voice.stemChecksumSha256,entryFrames:entry,previousDurationFrames:plan.durationFrames,candidateDurationFrames:duration,periodMs:period,training:{beats,attacks},beats:beatRows,attacks:attackRows}};
}

/** Bind the source timing evidence to the same decoded vocal used by the
 * renderer. Expensive source analysis is confined to a narrow candidate. */
export function fitExtendedVocalEntry(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[]):NativeRoleClockPlan{
 const v=plan.roles.find(r=>r.role==="vocals"),d=plan.roles.find(r=>r.role==="drums");
 if(!v||v.native||v.entryFrame!==0||v.passes.length!==1||!d?.native||plan.roles.length!==4||plan.roles.filter(r=>r.native).length!==3||
  !plan.clockRefinement||plan.crossPulse||plan.durationFrames<=d.preparedSourceFrames||plan.durationFrames!==v.preparedOutputFrames)return plan;
 const sources=selected.filter(s=>s.role==="vocals"&&s.sourceId===v.sourceId);
 if(sources.length!==1)return plan;
 const s=sources[0]!;
 if(s.sourceChecksumSha256!==v.sourceChecksumSha256||s.stemChecksumSha256!==v.stemChecksumSha256||s.sampleRate!==44100||s.pcm.length!==v.preparedSourceFrames*2)return plan;
 const mono=downsampleToAnalysisPcm(s.pcm);
 const voiced=detectVocalPitchFrames(mono).filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null);
 const attacks=detectSpectralAttacks(mono).filter(a=>a.confidence>=.5&&a.strength>=.15&&voiced.some(f=>Math.abs(f.timestampMs-a.timestampMs)<=100)).map(a=>a.timestampMs);
 const r=proposeExtendedVocalEntry({plan,clocks,voicedAttacksMs:attacks});
 return r?{...r.plan,nativeExtendedVocalEntry:r.evidence}:plan;
}
