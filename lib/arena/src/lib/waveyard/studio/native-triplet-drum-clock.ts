import {prepareTripletDrumLevel,measureTripletDrumLevel,tripletDrumLevelProofAccepted,TRIPLET_DRUM_LEVEL_MODE} from "./native-triplet-drum-prepare";
import {measureDrumBandClock} from "./drum-band-clock-evidence";
import {weightedPulseEnvelopeSet,measureCoherentPulse,pulseWrap} from "./native-coherent-pulse";
import {prepareWholeRoleSource,donorClipTempoMap} from "./local-tempo-map";
import type {NativeRoleClock,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {measureTripletRepeatEdges,tripletWindowTimes,validateNativeTripletDrumClock,tripletBandRetentionAccepted,type NativeTripletDrumClockProof,type TripletBandRow,type TripletRapidRow} from "./native-triplet-drum-geometry";
type Envelope=ReturnType<typeof weightedPulseEnvelopeSet>["all"];
type Original={sourceId:string;checksum:string;pcm:Float32Array};
const mod=(a:number,b:number)=>(a%b+b)%b;
function windowPhase(a:Envelope,bpm:number,from:number,to:number,offset=0){
 const center=256/11025*1000,i=Math.max(0,Math.ceil((from-offset-center)/a.frameMs)),j=Math.min(a.envelope.length,Math.floor((to-offset-center)/a.frameMs));
 if(j-i<10)return {strength:0,phase:0};let avg=0;for(let k=i;k<j;k++)avg+=a.envelope[k]!;avg/=j-i;
 let re=0,im=0,total=0;for(let k=i;k<j;k++){const v=a.envelope[k]!-avg,t=k*a.frameMs+center+offset,z=-2*Math.PI*bpm*t/60000;re+=v*Math.cos(z);im+=v*Math.sin(z);total+=Math.abs(v);}
 return {strength:Math.hypot(re,im)/Math.max(1e-12,total),phase:Math.atan2(im,re)*180/Math.PI};
}
/** The fixed third subdivision is an independent source hypothesis, not a
 * free tempo search. Both original masters and independently isolated drums
 * must corroborate it; actual prepared drum and held-out repeat phase must
 * verify. Retain the complete native vocal and both melodic lanes, and skip
 * only an independently silent prefix on their later repeat, never the first pass. */
export function fitNativeTripletDrumClock(input:{plan:NativeRoleClockPlan;clocks:readonly NativeRoleClock[];originals:readonly Original[];nativeDrums:NativeRolePcm;donorDrums:NativeRolePcm;nativeBass:NativeRolePcm;nativeOther:NativeRolePcm}):NativeRoleClockPlan{
 const {plan,clocks,originals,nativeDrums,donorDrums,nativeBass,nativeOther}=input;
 const drum=plan.roles.find(r=>r.role==="drums"),bass=plan.roles.find(r=>r.role==="bass"),other=plan.roles.find(r=>r.role==="other"),voice=plan.roles.find(r=>r.role==="vocals");
 if(!drum||drum.native||!bass?.native||!other?.native||!voice?.native||plan.roles.length!==4||plan.nativeDeepBacking||plan.nativeDrumPhysicalClock||plan.nativeSharedClockDrumRestart||plan.nativeMeterAlias||plan.nativeBackingRestart||plan.nativeBackingRepeatCue||plan.crossPulse||plan.nativeDrumEntry||drum.renderMode||drum.pitchSemitones!==0||drum.passes.length!==1||bass.passes.length!==2||other.passes.length!==2)return plan;
 const l=clocks.find(c=>c.sourceId===plan.leadSourceId),d=clocks.find(c=>c.sourceId===drum.sourceId);
 if(!l||!d||l.frames<44100*90||d.frames<=l.frames||l.frames>44100*300||d.frames>44100*300||drum.durationRatio<.92||drum.durationRatio>1.12)return plan;
 const match=(s:NativeRolePcm,r:typeof drum,c:NativeRoleClock)=>s.role===r!.role&&s.sourceId===c.sourceId&&s.sourceId===r!.sourceId&&s.sourceChecksumSha256===c.sourceChecksumSha256&&s.sourceChecksumSha256===r!.sourceChecksumSha256&&s.stemChecksumSha256===r!.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===c.frames*2;
 if(!match(donorDrums,drum,d)||!match(nativeBass,bass,l)||!match(nativeOther,other,l)||nativeDrums.sourceId!==l.sourceId||nativeDrums.sourceChecksumSha256!==l.sourceChecksumSha256||nativeDrums.role!=="drums"||nativeDrums.pcm.length!==l.frames*2)return plan;
 const original=(c:NativeRoleClock)=>originals.find(o=>o.sourceId===c.sourceId&&o.checksum===c.sourceChecksumSha256&&o.pcm.length===c.frames*2);
 const lo=original(l),ro=original(d);if(!lo||!ro)return plan;
 const en=(a:Float32Array)=>weightedPulseEnvelopeSet(a);
 const ld=en(nativeDrums.pcm).middle,dd=en(donorDrums.pcm).middle,lr=en(lo.pcm).all,dr=en(ro.pcm).all;
 const measure=(e:Envelope,coarseBpm:number)=>measureCoherentPulse({...e,coarseBpm});
 const lp=measure(ld,l.bpm*3),dp=measure(dd,d.bpm*3),rawL=measure(lr,l.bpm*3),rawD=measure(dr,d.bpm*3);
 if(!lp?.stable||!dp?.stable||!rawL?.stable||!rawD?.stable||Math.abs(lp.bpm-rawL.bpm)>.16||Math.abs(dp.bpm-rawD.bpm)>.16)return plan;
 const ratio=dp.bpm/lp.bpm,oldRatio=drum.durationRatio,bpm=lp.bpm/3,period=60000/lp.bpm,T=l.frames/44.1;
 if(ratio<.92||ratio>1.12||Math.abs(ratio-oldRatio)>.02||Math.abs(ratio-oldRatio)<.0003)return plan;
 const offset=Math.round(mod(T,4*60000/bpm)*44.1),edgesBass=measureTripletRepeatEdges(nativeBass.pcm,offset),edgesOther=measureTripletRepeatEdges(nativeOther.pcm,offset);
 if(!edgesBass||!edgesOther)return plan;
 const baseline=prepareWholeRoleSource(donorDrums.pcm,oldRatio,0),{pcm:prepared,standard}=prepareTripletDrumLevel(donorDrums.pcm,ratio);
 const levelProof=measureTripletDrumLevel(donorDrums.pcm,standard,prepared,ratio);if(!tripletDrumLevelProofAccepted(levelProof))return plan;
 const old=en(baseline).middle,fresh=en(prepared).middle,actual=measure(fresh,lp.bpm);
 if(!actual?.stable||Math.abs(actual.bpm-lp.bpm)>.16||prepared.length/2!==Math.round(d.frames*ratio))return plan;
 const training=[[4000,T/4],[T/4,T/2]].map(([a,b])=>{const x=windowPhase(ld,lp.bpm,a!,b!),y=windowPhase(fresh,lp.bpm,a!,b!);return {delta:pulseWrap(y.phase-x.phase),nativeStrength:x.strength,donorStrength:y.strength};});
 const vx=training.reduce((s,r)=>s+Math.cos(r.delta*Math.PI/180),0),vy=training.reduce((s,r)=>s+Math.sin(r.delta*Math.PI/180),0);
 const entryFrame=Math.round(mod(Math.atan2(vy,vx)*180/Math.PI,360)*period/360*44.1),durationFrames=prepared.length/2+entryFrame,extent=durationFrames-l.frames;
 if(extent<=0||extent+offset>l.frames)return plan;
 const windows=tripletWindowTimes(l.frames,durationFrames).map(([a,b],i)=>{const repeat=i>=4,oldRef=windowPhase(ld,lp.bpm,a!,b!,repeat?T:0),newRef=windowPhase(ld,lp.bpm,a!,b!,repeat?T-offset/44.1:0),o=windowPhase(old,lp.bpm,a!,b!,drum.entryFrame/44.1),f=windowPhase(fresh,lp.bpm,a!,b!,entryFrame/44.1);return {a:a!,b:b!,repeat,oldErrorMs:Math.abs(pulseWrap(o.phase-oldRef.phase))*period/360,newErrorMs:Math.abs(pulseWrap(f.phase-newRef.phase))*period/360,oldStrength:Math.min(oldRef.strength,o.strength),newStrength:Math.min(newRef.strength,f.strength)};});
 // Independent stereo band-event quality at each rate, not phase alone.
 const beforeBands=measureDrumBandClock(donorDrums.pcm,baseline,baseline,oldRatio),afterBands=measureDrumBandClock(donorDrums.pcm,prepared,prepared,ratio);
 if(!beforeBands||!afterBands||beforeBands.some(r=>!r)||afterBands.some(r=>!r))return plan;
 const bands:TripletBandRow[]=[],rapid:TripletRapidRow[]=[];
 for(let ch=0;ch<2;ch++){const a=beforeBands[ch]!,b=afterBands[ch]!;if(a.bandRows.length!==b.bandRows.length||a.rapidRows.length!==b.rapidRows.length)return plan;
  for(const [i,row] of a.bandRows.entries()){const other=b.bandRows[i];if(!other||row.band!==other.band||row.quarters.length!==4||other.quarters.length!==4)return plan;
   for(let q=0;q<4;q++){const x=row.quarters[q]!,y=other.quarters[q]!;if(x.source!==y.source)return plan;
    bands.push({channel:ch,band:row.band,quarter:q,source:x.source,beforeMatched:x.afterMatched,afterMatched:y.afterMatched,beforeTimingP90Ms:x.afterTimingP90Ms,afterTimingP90Ms:y.afterTimingP90Ms,beforeTextureP10:x.afterTextureP10,afterTextureP10:y.afterTextureP10,beforeLevelP90Db:x.afterBandLevelErrorP90Db,afterLevelP90Db:y.afterBandLevelErrorP90Db});}
  }
  for(const [i,x] of a.rapidRows.entries()){const y=b.rapidRows[i];if(!y||x.startMs!==y.startMs||x.endMs!==y.endMs||x.source!==y.source)return plan;
   rapid.push({channel:ch,startMs:x.startMs,endMs:x.endMs,source:x.source,beforeMatched:x.afterMatched,afterMatched:y.afterMatched,beforeGapP90Ms:x.afterGapP90Ms,afterGapP90Ms:y.afterGapP90Ms});}
 }
 if(!tripletBandRetentionAccepted(bands,rapid))return plan;
 const map=donorClipTempoMap(d.frames/44.1,prepared.length/2/44.1,ratio);if(!map)return plan;
 const info:NativeTripletDrumClockProof={version:"measured-triplet-drum-swap-v1",
  lead:{sourceId:l.sourceId,sourceChecksumSha256:l.sourceChecksumSha256,stemChecksumSha256:nativeDrums.stemChecksumSha256,frames:l.frames,nominalBpm:l.bpm,raw:rawL,drum:lp},
  donor:{sourceId:d.sourceId,sourceChecksumSha256:d.sourceChecksumSha256,stemChecksumSha256:donorDrums.stemChecksumSha256,frames:d.frames,nominalBpm:d.bpm,raw:rawD,drum:dp},
  prepared:actual,baselineRatio:oldRatio,durationRatio:ratio,entryFrame,preparedFrames:prepared.length/2,repeatOffsetFrame:offset,durationFrames,training,edges:{bass:edgesBass,other:edgesOther},windows,bands,rapid,levelProof};
 const next:NativeRoleClockPlan={...plan,durationFrames,masterBpm:bpm,nativeTripletDrumClock:info,roles:plan.roles.map(r=>r.role==="drums"?{...r,durationRatio:ratio,entryFrame,renderMode:TRIPLET_DRUM_LEVEL_MODE,preparedOutputFrames:prepared.length/2,passes:[{timelineStartFrame:entryFrame,durationFrames:prepared.length/2,sourceOffsetFrame:0,sourceDurationFrames:d.frames,tempoMap:map}]}:r.role==="vocals"?r:{...r,nativeRepeatStartFrame:offset,passes:[r.passes[0]!,{timelineStartFrame:l.frames,durationFrames:extent,sourceOffsetFrame:offset,sourceDurationFrames:extent,tempoMap:null}]})};
 delete next.clockRefinement;delete next.octaveSnapCorrection;
 return validateNativeTripletDrumClock(next)?next:plan;
}
