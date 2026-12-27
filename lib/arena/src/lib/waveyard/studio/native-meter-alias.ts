import {weightedPulseEnvelope,measureCoherentPulse,pulseQuarterRange,pulseWrap,type PulseQuarter} from "./native-coherent-pulse";
import {timeStretch} from "../elastic";
import type {NativeRoleClock,NativeRole,NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {donorClipTempoMap} from "./local-tempo-map";

type Envelope=ReturnType<typeof weightedPulseEnvelope>;
type PulseFit=NonNullable<ReturnType<typeof measureCoherentPulse>>;
type SourceRole={id:string;sourceChecksumSha256:string;original:Envelope;drums:Envelope;drumsChecksum:string;frames:number};
export type NativeMeterAliasEvidence={
 nominalLeadBpm:number;nominalDonorBpm:number;aliasFactor:number;leadBpm:number;donorBpm:number;
 donorOriginalBpm:number;donorDrumBpm:number;durationRatio:number;entryFrames:number;
 nativeBassHalfBpm:number;leadQuarterStrengths:number[];nativeBassQuarterStrengths:number[];
 donorQuarterStrengths:number[];renderedDrumErrorMs:number[];renderedDrumStrengths:number[];
 backingRestart:{gapFrames:number;restartFrame:number;tailDb:{role:string;rmsDb:number;peakDb:number}[]};
};
const ms=(f:number)=>f/44.1;
const origin=256/11025*1000;
const sha=(s:string)=>/^[a-f0-9]{64}$/i.test(s);
const minStrength=(q:readonly PulseQuarter[])=>Math.min(...q.map(x=>x.strength));
const maxPhase=(q:readonly PulseQuarter[])=>Math.max(...q.map(x=>Math.abs(pulseWrap(x.phaseDegrees-q[0]!.phaseDegrees))));
const strongPeak=(p:PulseFit|null,min:number)=>!!p&&p.train>=min&&!!p.runner&&p.train>=p.runner.strength*1.35;
const valid=(s:NativeRolePcm|undefined,c:NativeRoleClock,role:NativeRole):s is NativeRolePcm=>!!s&&s.role===role&&s.sourceId===c.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&s.stemChecksumSha256===c.stemChecksums[role]&&sha(s.stemChecksumSha256)&&s.sampleRate===44100&&s.pcm.length===c.frames*2;
const amplitudeDb=(x:number)=>20*Math.log10(Math.max(x,1e-10));
function tailLevel(s:NativeRolePcm){
 const frames=s.pcm.length/2,n=4410;if(frames<n*3)return null;
 let power=0,peak=0;
 for(let i=(frames-n)*2;i<s.pcm.length;i++){const v=s.pcm[i]!;if(!Number.isFinite(v))return null;power+=v*v;peak=Math.max(peak,Math.abs(v));}
 return {role:s.role,rmsDb:amplitudeDb(Math.sqrt(power/(n*2))),peakDb:amplitudeDb(peak)};
}
/** Phase of observed onset envelopes on a real source timeline; no missing
 * beat markers or invented audio. A complete native pass and repeated
 * prefix are evaluated on their actual offsets, including the quiet gap. */
export function measureAliasTimelinePulse(env:Envelope,offsets:readonly number[],bpm:number,loMs:number,hiMs:number):PulseQuarter{
 let count=0,mean=0;
 for(const offset of offsets){const a=Math.max(0,Math.ceil((loMs-origin-offset)/env.frameMs)),z=Math.min(env.envelope.length,Math.ceil((hiMs-origin-offset)/env.frameMs));for(let i=a;i<z;i++){mean+=env.envelope[i]!;count++;}}
 mean/=Math.max(1,count);let re=0,im=0,total=0;
 for(const offset of offsets){
  const a=Math.max(0,Math.ceil((loMs-origin-offset)/env.frameMs)),z=Math.min(env.envelope.length,Math.ceil((hiMs-origin-offset)/env.frameMs));
  for(let i=a;i<z;i++){const v=env.envelope[i]!-mean,p=-2*Math.PI*bpm*(i*env.frameMs+origin+offset)/60000;re+=v*Math.cos(p);im+=v*Math.sin(p);total+=Math.abs(v);}
 }
 return {strength:Math.hypot(re,im)/(total||1),phaseDegrees:Math.atan2(im,re)*180/Math.PI};
}
/** Narrow fallback for a native backing plus the complete incoming singer
 * and drums. Only an independently observed 3:2 meter alias can repair an
 * otherwise out-of-domain ratio. The reference recording is never an input. */
export function fitNativeMeterAlias(input:{
 clocks:readonly NativeRoleClock[];roleSourceIds:Readonly<Record<NativeRole,string>>;leadSourceId:string;
 sources:readonly SourceRole[];selected:readonly NativeRolePcm[];
}):NativeRoleClockPlan|null{
 const {clocks,roleSourceIds:roles,leadSourceId,sources,selected}=input;
 const lead=clocks.find(c=>c.sourceId===leadSourceId),donor=clocks.find(c=>c.sourceId!==leadSourceId);
 if(!lead||!donor||clocks.length!==2||selected.length!==4||sources.length!==2||roles.bass!==lead.sourceId||roles.other!==lead.sourceId||roles.vocals!==donor.sourceId||roles.drums!==donor.sourceId||
  lead.confidence<.7||donor.confidence<.7||!sha(lead.sourceChecksumSha256)||!sha(donor.sourceChecksumSha256))return null;
 const ordinary=donor.bpm/lead.bpm;
 if(ordinary>=.75&&ordinary<=1.33)return null;
 const aliases=[1.5,2/3].filter(f=>Math.abs(Math.log(donor.bpm/(lead.bpm*f)))<=Math.log(1.04));
 if(aliases.length!==1)return null;
 const factor=aliases[0]!,nominalAlias=lead.bpm*factor;
 const L=sources.find(s=>s.id===lead.sourceId),D=sources.find(s=>s.id===donor.sourceId);
 if(!L||!D||L.frames!==lead.frames||D.frames!==donor.frames||L.sourceChecksumSha256!==lead.sourceChecksumSha256||D.sourceChecksumSha256!==donor.sourceChecksumSha256||!sha(L.drumsChecksum)||D.drumsChecksum!==donor.stemChecksums.drums)return null;
 // Limit this evidence path to one complete incoming performance and at
 // most one backing restart; no truncating a longer source to make it fit.
 if(ms(lead.frames)<90000||ms(donor.frames)<90000||ms(donor.frames)>540000)return null;
 const bass=selected.find(s=>s.role==="bass"),other=selected.find(s=>s.role==="other"),voice=selected.find(s=>s.role==="vocals"),drums=selected.find(s=>s.role==="drums");
 if(!valid(bass,lead,"bass")||!valid(other,lead,"other")||!valid(voice,donor,"vocals")||!valid(drums,donor,"drums"))return null;
 const rawAlias=measureCoherentPulse({...L.original,coarseBpm:nominalAlias}),drumAlias=measureCoherentPulse({...L.drums,coarseBpm:nominalAlias});
 const bassEnvelope=weightedPulseEnvelope(bass.pcm),bassAlias=measureCoherentPulse({...bassEnvelope,coarseBpm:nominalAlias}),bassHalf=measureCoherentPulse({...bassEnvelope,coarseBpm:nominalAlias/2});
 if(!rawAlias||!drumAlias||!bassAlias||!bassHalf||!drumAlias.stable||!bassAlias.stable||!bassHalf.stable||!strongPeak(rawAlias,.12)||
  Math.max(Math.abs(rawAlias.bpm-drumAlias.bpm),Math.abs(bassAlias.bpm-drumAlias.bpm),Math.abs(bassHalf.bpm*2-drumAlias.bpm))>.12)return null;
 const leadBpm=drumAlias.bpm,leadSpan=ms(lead.frames),donorSpan=ms(donor.frames);
 const orig=measureCoherentPulse({...L.original,coarseBpm:lead.bpm}),origDrums=measureCoherentPulse({...L.drums,coarseBpm:lead.bpm});
 // Ordinary clock genuinely weak, not just a competing subdivision.
 if(!orig||!origDrums||orig.train>rawAlias.train*.45||origDrums.train>drumAlias.train*.45)return null;
 const rawLeadQ=pulseQuarterRange(L.original,leadBpm,leadSpan),nativeDrumQ=pulseQuarterRange(L.drums,leadBpm,leadSpan),nativeBassQ=pulseQuarterRange(bassEnvelope,leadBpm,leadSpan);
 if(minStrength(rawLeadQ)<.10||maxPhase(rawLeadQ)>40||minStrength(nativeDrumQ)<.10||maxPhase(nativeDrumQ)>30||minStrength(nativeBassQ)<.09||maxPhase(nativeBassQ)>40)return null;
 const dRaw=measureCoherentPulse({...D.original,coarseBpm:donor.bpm}),dDrums=measureCoherentPulse({...D.drums,coarseBpm:donor.bpm});
 if(!dRaw||!dDrums||!strongPeak(dRaw,.075)||!strongPeak(dDrums,.075)||Math.abs(dRaw.bpm-dDrums.bpm)>.12)return null;
 // Equal independent source/drum estimates, trained on first half. The
 // actual fitted role must then pass every held-out quarter on the lead.
 const donorBpm=(dRaw.bpm+dDrums.bpm)/2,ratio=donorBpm/leadBpm;
 const dRawQ=pulseQuarterRange(D.original,donorBpm,donorSpan),dDrumQ=pulseQuarterRange(D.drums,donorBpm,donorSpan);
 if(ratio<.96||ratio>1.04||minStrength(dRawQ)<.07||minStrength(dDrumQ)<.07||maxPhase(dRawQ)>60||maxPhase(dDrumQ)>60)return null;
 const preparedFrames=Math.round(donor.frames*ratio);
 const prepared=ratio===1?drums.pcm:timeStretch(drums.pcm,ratio,44100);
 if(prepared.length!==preparedFrames*2)return null;
 const pe=weightedPulseEnvelope(prepared),period=60000/leadBpm;
 const a=measureAliasTimelinePulse(L.drums,[0],leadBpm,0,leadSpan/2),b=measureAliasTimelinePulse(pe,[0],leadBpm,0,leadSpan/2);
 if(a.strength<.10||b.strength<.07)return null;
 const entryFrames=Math.round(((b.phaseDegrees-a.phaseDegrees)%360+360)%360/360*period*44.1);
 const durationFrames=entryFrames+preparedFrames;
 // Half-pulse is independently supported in the retained Bass. Restart on
 // the next even beat after the entire native source, never truncate to fit.
 const restartFrame=Math.round(Math.ceil(leadSpan/(2*period))*2*period*44.1),gapFrames=restartFrame-lead.frames;
 if(gapFrames<0||gapFrames>17640||durationFrames<=restartFrame||durationFrames-restartFrame>lead.frames||durationFrames>44100*900)return null;
 const tails=[tailLevel(bass),tailLevel(other)];
 // These are very quiet recorded tail samples; all remain in the first pass.
 // Do not insert a gap after an audible abrupt tail or invent head silence.
 if(tails.some(t=>!t||t.rmsDb> -48||t.peakDb> -35))return null;
 const offsets=[0,ms(restartFrame)],full=ms(durationFrames);
 const actual=Array.from({length:4},(_,i)=>{
   const lo=full*i/4,hi=full*(i+1)/4;
   const native=measureAliasTimelinePulse(L.drums,offsets,leadBpm,lo,hi),retained=measureAliasTimelinePulse(bassEnvelope,offsets,leadBpm,lo,hi),fitted=measureAliasTimelinePulse(pe,[ms(entryFrames)],leadBpm,lo,hi);
   return {native,retained,fitted,error:pulseWrap(fitted.phaseDegrees-native.phaseDegrees)/360*period};
 });
 if(actual.some(q=>q.native.strength<.10||q.retained.strength<.07||q.fitted.strength<.07||Math.abs(q.error)>50))return null;
 const nativePasses=[{timelineStartFrame:0,durationFrames:lead.frames,sourceOffsetFrame:0,sourceDurationFrames:lead.frames,tempoMap:null},
 {timelineStartFrame:restartFrame,durationFrames:durationFrames-restartFrame,sourceOffsetFrame:0,sourceDurationFrames:durationFrames-restartFrame,tempoMap:null}];
 const map=donorClipTempoMap(donorSpan,ms(preparedFrames),ratio);if(!map)return null;
 const placements:NativeRolePlacement[]=(["vocals","drums","bass","other"] as const).map(role=>{
   const native=roles[role]===lead.sourceId,c=native?lead:donor;
   return {role,sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:c.stemChecksums[role]!,preparedSourceFrames:c.frames,
     preparedOutputFrames:native?lead.frames:preparedFrames,native,durationRatio:native?1:ratio,pitchSemitones:0,entryFrame:native?0:entryFrames,
     ...(native?{nativeBackingRestartGapFrames:gapFrames}:{}),passes:native?nativePasses.map(p=>({...p})):[
       {timelineStartFrame:entryFrames,durationFrames:preparedFrames,sourceOffsetFrame:0,sourceDurationFrames:donor.frames,tempoMap:{...map,points:map.points.map(p=>({...p}))}}]};
 });
 const evidence:NativeMeterAliasEvidence={nominalLeadBpm:lead.bpm,nominalDonorBpm:donor.bpm,aliasFactor:factor,leadBpm,donorBpm,donorOriginalBpm:dRaw.bpm,donorDrumBpm:dDrums.bpm,durationRatio:ratio,entryFrames,
   nativeBassHalfBpm:bassHalf.bpm,leadQuarterStrengths:nativeDrumQ.map(q=>q.strength),nativeBassQuarterStrengths:nativeBassQ.map(q=>q.strength),donorQuarterStrengths:dDrumQ.map(q=>q.strength),
   renderedDrumErrorMs:actual.map(q=>q.error),renderedDrumStrengths:actual.map(q=>q.fitted.strength),backingRestart:{gapFrames,restartFrame,tailDb:tails as NonNullable<typeof tails[number]>[]}};
 return {leadSourceId:lead.sourceId,durationFrames,masterBpm:leadBpm,roles:placements,nativeMeterAlias:evidence};
}
