import type {StructuredDrumGainProof} from "./native-structured-drum-gain-geometry";
import {DRUM_SOURCE_ATTACK_GAIN_MODE,restoreDrumSourceAttackGain,drumSourceAttackGainAccepted} from "./native-drum-source-attack-gain";
import {measureDrumBandClock,drumBandClockPreserved} from "./drum-band-clock-evidence";
import {validateNativeStructuredRhythm} from "./native-structured-rhythm-geometry";
import {NATIVE_ROLES,type NativeRole,type NativeRoleClock,type NativeRolePlacement,type NativeRoleClockPlan} from "./native-lead-role-clock";
import {measureRoleBandNovelty} from "./native-melodic-cross-meter";
import {measureCoherentPulse,weightedPulseEnvelope,pulseQuarterRange,pulseWrap} from "./native-coherent-pulse";
import {detectBassPitchSegments,detectHarmonyTimeline,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm,measureVocalBackingPitchBank} from "./mashup";
import {harmonyPitchClasses,HARMONY_TEMPLATE_MIN_MARGIN} from "../types/harmony-analysis";
import {fitFullLengthBass} from "./full-length-bass-fit";
import {fitNativeRoleHarmony} from "./native-role-harmony";
import {donorClipTempoMap} from "./local-tempo-map";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import {measureNativeRhythmTexturePocket,nativeRhythmTextureAccepted,type NativeRhythmTextureEvidence} from "./native-rhythm-texture-pocket";
import {measureNativeRhythmIntroLane,validNativeRhythmIntroSupport,type NativeRhythmIntroSupport} from "./native-rhythm-intro-support";
const ms=(n:number)=>n/44.1,pc=(x:number)=>(x%12+12)%12;
const sha=(x:string)=>/^[a-f0-9]{64}$/.test(x);
type Env=NonNullable<ReturnType<typeof measureRoleBandNovelty>>;
type Phase={entryMs:number;train:number;heldout:number;windows:number};
type Source={sourceId:string;checksum:string;pcm:Float32Array};
type VoiceWitness={confidentVoiceFrames:number;actualOverlap:number;nativeOverlap:number;nativeDissonance:number;actualDissonance:number;unshiftedDissonance:number};
export type NativeStructuredRhythmProof={version:"structured-rhythm-v1";leadSourceChecksum:string;leadVocalChecksum:string;leadOtherChecksum:string;donorSourceChecksum:string;nativeDrumChecksum:string;nativeBassChecksum:string;donorDrumChecksum:string;donorBassChecksum:string;
 leadBpm:number;donorBpm:number;leadRawBpm:number;donorRawDoubleBpm:number;previousRatio:number;durationRatio:number;entryFrame:number;bassPitchSemitones:number;
 sourcePhase:Phase;texture:NativeRhythmTextureEvidence;pairedErrorMs:number[];pitchQuarters:{expectedMs:number;coverage:number;exact:number}[];voiceQuarters:VoiceWitness[];intro:NativeRhythmIntroSupport;attackGain?:StructuredDrumGainProof};
type CandidatePlan=NativeRoleClockPlan&{nativeStructuredRhythm?:NativeStructuredRhythmProof};
function env(p:Float32Array):Env|null{
 const e=measureRoleBandNovelty(p,[0,1,2,3]);if(!e)return null;return {...e,flux:e.flux.map(a=>{const s=a.slice().sort(),q=Math.max(.00001,s[Math.floor(s.length*.9)]!);return a.map(x=>Math.min(6,x/q));})};
}
const sample=(e:Env,k:number,t:number)=>{const n=(t-e.centerMs)/e.frameMs,i=Math.floor(n);return i<0||i+1>=e.count?0:e.flux[k]![i]!*(1-n+i)+e.flux[k]![i+1]!*(n-i);};
const med=(x:number[])=>{if(!x.length)return -1;const a=x.slice().sort((a,b)=>a-b);return (a[(a.length-1)>>1]!+a[a.length>>1]!)/2;};
function phase(a:Env,b:Env,ratio:number,period:number,span:number,entryMs:number):Phase{
 const rows=[];for(let start=period*16;start+8*period<span-5000;start+=8*period){
  const bands=[];for(let k=0;k<4;k++){let x=0,y=0,xx=0,yy=0,xy=0,n=0;for(let t=start;t<start+8*period;t+=10){const u=sample(a,k,t),v=sample(b,k,(t-entryMs)/ratio);x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;n++;}bands.push((xy-x*y/n)/Math.max(1e-12,Math.sqrt(Math.max(0,(xx-x*x/n)*(yy-y*y/n)))));}
  rows.push(med(bands));
 }return {entryMs,train:med(rows.filter((_,i)=>i%2===0)),heldout:med(rows.filter((_,i)=>i%2===1)),windows:rows.length};
}
const owns=(x:NativeRolePcm,c:NativeRoleClock,role:NativeRole)=>x.role===role&&x.sourceId===c.sourceId&&x.sourceChecksumSha256===c.sourceChecksumSha256&&sha(x.stemChecksumSha256)&&x.sampleRate===44100&&x.pcm.length===c.frames*2;
const ownsRaw=(x:Source,c:NativeRoleClock)=>x.sourceId===c.sourceId&&x.checksum===c.sourceChecksumSha256&&x.pcm.length===2*c.frames;
/** A separate evidence path for source pairs with a verified donor double
 * subdivision, a sparse opening, and recurring band-specific drum texture.
 * It never relaxes the former broadband phase or exact pitch gates. */
export function fitNativeStructuredRhythm(input:{clocks:readonly NativeRoleClock[];roleSourceIds:Record<NativeRole,string>;leadSourceId:string;leadOriginal:Source;donorOriginal:Source;nativeDrums:NativeRolePcm;nativeBass:NativeRolePcm;selected:readonly NativeRolePcm[]}){
 const {clocks,roleSourceIds:roles,leadSourceId,selected,nativeBass,nativeDrums}=input;
 const lead=clocks.find(c=>c.sourceId===leadSourceId),donor=clocks.find(c=>c.sourceId!==leadSourceId);
 if(!lead||!donor||clocks.length!==2||roles.vocals!==lead.sourceId||roles.other!==lead.sourceId||roles.bass!==donor.sourceId||roles.drums!==donor.sourceId||
 lead.frames<45*44100||lead.frames>360*44100||donor.frames<45*44100||donor.frames>360*44100||lead.confidence<.7||donor.confidence<.7||
 !ownsRaw(input.leadOriginal,lead)||!ownsRaw(input.donorOriginal,donor)||!owns(nativeDrums,lead,"drums")||!owns(nativeBass,lead,"bass")||selected.length!==4)return null;
 for(const role of NATIVE_ROLES){const s=selected.find(x=>x.role===role),c=roles[role]===lead.sourceId?lead:donor;if(!s||!owns(s,c,role)||s.stemChecksumSha256!==c.stemChecksums[role])return null;}
 const dr=selected.find(x=>x.role==="drums")!,ba=selected.find(x=>x.role==="bass")!,vo=selected.find(x=>x.role==="vocals")!,ot=selected.find(x=>x.role==="other")!;
 const l=measureCoherentPulse({...weightedPulseEnvelope(nativeDrums.pcm),coarseBpm:lead.bpm}),lr=measureCoherentPulse({...weightedPulseEnvelope(input.leadOriginal.pcm),coarseBpm:lead.bpm});
 const dp=measureCoherentPulse({...weightedPulseEnvelope(dr.pcm),coarseBpm:2*donor.bpm}),raw=measureCoherentPulse({...weightedPulseEnvelope(input.donorOriginal.pcm),coarseBpm:2*donor.bpm});
 if(!l?.stable||!lr?.stable||!dp?.stable||!raw?.stable||Math.abs(l.bpm-lr.bpm)>.12||Math.abs(dp.bpm-raw.bpm)>.12)return null;
 const ratio=dp.bpm/2/l.bpm,period=60000/l.bpm,coarse=donor.bpm/lead.bpm,span=ms(lead.frames),prepared=Math.round(donor.frames*ratio);
 if(ratio<.75||ratio>1.33||Math.abs(ratio/coarse-1)>.02||Math.abs(ratio-coarse)*ms(donor.frames)<50||prepared<=lead.frames||prepared>2*lead.frames)return null;
 const a=env(nativeDrums.pcm),b=env(dr.pcm);if(!a||!b)return null;
 const initial:Phase[]=[];for(let t=0;t<period;t+=10)initial.push(phase(a,b,ratio,period,span,t));
 const peaks:Phase[]=[];for(const q of initial.sort((a,b)=>b.train-a.train)){if(!peaks.some(p=>Math.abs(p.entryMs-q.entryMs)<100))peaks.push(q);if(peaks.length===3)break;}
 const candidates=peaks.flatMap(p=>Array.from({length:17},(_,i)=>phase(a,b,ratio,period,span,p.entryMs+i*period))).sort((a,b)=>b.train-a.train).slice(0,12);
 const notes=detectBassPitchSegments(downsampleToAnalysisPcm(ba.pcm));
 const chords=detectHarmonyTimeline(downsampleToAnalysisPcm(ot.pcm),2).flatMap(c=>{const pcs=harmonyPitchClasses(c);return pcs&&c.confidence>=HARMONY_TEMPLATE_MIN_MARGIN?[{startMs:c.startMs,endMs:c.endMs,root:pcs[0]??null,pitchClasses:pcs}]:[]});
 const bank=measureVocalBackingPitchBank(ot.pcm,44100,"melody"),salience=bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:w.atMs+bank.hopMs/2,relativeChroma:w.chroma.map(x=>x/Math.max(...w.chroma,1e-9))}));
 const make=(entryFrame:number):CandidatePlan=>{
  const durationFrames=entryFrame+prepared;
  const placements:NativeRolePlacement[]=NATIVE_ROLES.map(role=>{
   const native=roles[role]===lead.sourceId,c=native?lead:donor,s=selected.find(x=>x.role===role)!,passes:NativeRolePlacement["passes"]=[];
   if(native){for(let t=0;t<durationFrames;t+=lead.frames){const n=Math.min(lead.frames,durationFrames-t);passes.push({timelineStartFrame:t,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:null});if(role==="vocals")break;}}
   else{const tempoMap=donorClipTempoMap(ms(donor.frames),ms(prepared),ratio)!;passes.push({timelineStartFrame:entryFrame,durationFrames:prepared,sourceOffsetFrame:0,sourceDurationFrames:donor.frames,tempoMap});}
   return {role,sourceId:c.sourceId,sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:s.stemChecksumSha256,preparedSourceFrames:c.frames,preparedOutputFrames:native?c.frames:prepared,native,durationRatio:native?1:ratio,pitchSemitones:0,entryFrame:native?0:entryFrame,passes};
  });return {leadSourceId,durationFrames,masterBpm:l.bpm,roles:placements};
 };
 for(const q of candidates){
  if(q.windows<16||q.train<.30||q.heldout<.30)continue;
  const entryFrame=Math.round(q.entryMs*44.1),plan=make(entryFrame),bass=plan.roles.find(r=>r.role==="bass")!,p=bass.passes[0]!;
  const fit=fitFullLengthBass({notes,chords,passes:[{timelineStartMs:ms(entryFrame),sourceOffsetMs:0,durationMs:ms(prepared),map:p.tempoMap!}],durationMs:ms(plan.durationFrames),backingLoopMs:span,salience});
  if(fit.status!=="measured"||!fit.pitchSemitones||fit.salienceScores?.[0]?.pitchSemitones!==fit.pitchSemitones)continue;
  const full=fitNativeRoleHarmony({plan,clocks:[...clocks],roleSourceIds:roles,selected:[...selected],originalNativeBass:nativeBass.pcm,fixedPlacement:true});
  if(full.harmony.status!=="measured"||full.harmony.pitchSemitones!==fit.pitchSemitones)continue;
  let preparedDrum:Float32Array|undefined;
  const drum=full.plan.roles.find(r=>r.role==="drums")!,fittedBass=full.plan.roles.find(r=>r.role==="bass")!,actualDrum=renderNativeRoleTrack(drum,dr,plan.durationFrames,(_r,pcm)=>{preparedDrum=pcm;}),actualBass=renderNativeRoleTrack(fittedBass,ba,plan.durationFrames);
  const texture=measureNativeRhythmTexturePocket(nativeDrums.pcm,actualDrum,period,span);if(!texture||!nativeRhythmTextureAccepted(texture))continue;
  const rd=pulseQuarterRange(weightedPulseEnvelope(actualDrum),l.bpm,span),rb=pulseQuarterRange(weightedPulseEnvelope(actualBass),l.bpm,span);
  const sd=pulseQuarterRange(weightedPulseEnvelope(dr.pcm),dp.bpm/2,(span-ms(entryFrame))/ratio),sb=pulseQuarterRange(weightedPulseEnvelope(ba.pcm),dp.bpm/2,(span-ms(entryFrame))/ratio);
  const pairedErrorMs=rb.map((v,i)=>pulseWrap((v.phaseDegrees-rd[i]!.phaseDegrees)-(sb[i]!.phaseDegrees-sd[i]!.phaseDegrees))/360*period);
  if(rb.some((v,i)=>v.strength<.03||sb[i]!.strength<.03||Math.abs(pairedErrorMs[i]!)>35))continue;
  const actualNotes=detectBassPitchSegments(downsampleToAnalysisPcm(actualBass));
  const pitchQuarters=Array.from({length:4},(_,i)=>{let expectedMs=0,observed=0,correct=0;const lo=i*ms(donor.frames)/4,hi=(i+1)*ms(donor.frames)/4;
   for(const s of notes){const a=Math.max(lo,s.startMs),b=Math.min(hi,s.endMs);if(b<=a)continue;expectedMs+=(b-a)*ratio;for(const d of actualNotes){const w=Math.max(0,Math.min(ms(entryFrame)+b*ratio,d.endMs)-Math.max(ms(entryFrame)+a*ratio,d.startMs));if(w>0){observed+=w;correct+=w*Number(d.midiNote===s.midiNote+fittedBass.pitchSemitones);}}}return {expectedMs,coverage:observed/(expectedMs||1),exact:correct/(observed||1)};});
  if(pitchQuarters.some(v=>v.expectedMs<3000||v.coverage<.8||v.exact<.9))continue;
  const lanes=[measureNativeRhythmIntroLane({role:"drums",native:nativeDrums,donor:drum,preparedTimeline:actualDrum,plan:full.plan}),measureNativeRhythmIntroLane({role:"bass",native:nativeBass,donor:fittedBass,preparedTimeline:actualBass,plan:full.plan})].filter((x):x is NonNullable<typeof x>=>!!x);
  const intro:NativeRhythmIntroSupport={version:"native-rhythm-intro-v1",lanes};if(!validNativeRhythmIntroSupport(full.plan,intro))continue;
  const voice=detectVocalPitchFrames(downsampleToAnalysisPcm(vo.pcm)),nativeNotes=detectBassPitchSegments(downsampleToAnalysisPcm(nativeBass.pcm)),dis=(x:number)=>[1,6,11].includes(pc(x))?1:0;
  const voiceQuarters=Array.from({length:4},(_,i)=>{const lo=i*span/4,hi=(i+1)*span/4,frames=voice.filter(v=>v.timestampMs>=lo&&v.timestampMs<hi&&v.voiced&&v.confidence>=.75&&v.nearestMidiNote!==null);
   let actualOverlap=0,nativeOverlap=0,o=0,a=0,z=0;for(const f of frames){const t=f.timestampMs,m=nativeNotes.find(s=>s.startMs<=t&&t<s.endMs&&s.confidence>=.6),n=actualNotes.find(s=>s.startMs<=t&&t<s.endMs&&s.confidence>=.6),u=notes.find(s=>s.startMs<=(t-ms(entryFrame))/ratio&&(t-ms(entryFrame))/ratio<s.endMs&&s.confidence>=.6);
    if(m){nativeOverlap++;o+=dis(f.nearestMidiNote!-m.midiNote);}if(n&&u){actualOverlap++;a+=dis(f.nearestMidiNote!-n.midiNote);z+=dis(f.nearestMidiNote!-u.midiNote);}}
   return {confidentVoiceFrames:frames.length,actualOverlap,nativeOverlap,nativeDissonance:o/(nativeOverlap||1),actualDissonance:a/(actualOverlap||1),unshiftedDissonance:z/(actualOverlap||1)};});
  const bassIntro=lanes.find(r=>r.role==="bass");let corroborated=0;
  if(voiceQuarters.some((w,i)=>{
   if(w.confidentVoiceFrames<100||w.nativeOverlap<50)return true;
   // Only the exactly measured, native-supported sparse donor intro can
   // account for unavailable new-bass overlap; never impute consonance.
   if(w.actualOverlap<50)return !bassIntro||bassIntro.cutoffMs<(i+1)*span/4;
   corroborated++;return w.actualDissonance>w.nativeDissonance+.07||w.actualDissonance>w.unshiftedDissonance-.12;
  })||corroborated<3)continue;
  const evidence:NativeStructuredRhythmProof={version:"structured-rhythm-v1",leadSourceChecksum:lead.sourceChecksumSha256,leadVocalChecksum:vo.stemChecksumSha256,leadOtherChecksum:ot.stemChecksumSha256,donorSourceChecksum:donor.sourceChecksumSha256,nativeDrumChecksum:nativeDrums.stemChecksumSha256,nativeBassChecksum:nativeBass.stemChecksumSha256,donorDrumChecksum:dr.stemChecksumSha256,donorBassChecksum:ba.stemChecksumSha256,leadBpm:l.bpm,donorBpm:dp.bpm/2,leadRawBpm:lr.bpm,donorRawDoubleBpm:raw.bpm,previousRatio:coarse,durationRatio:ratio,entryFrame,bassPitchSemitones:fittedBass.pitchSemitones,sourcePhase:q,texture,pairedErrorMs,pitchQuarters,voiceQuarters,intro};
  const result:CandidatePlan={...full.plan,nativeStructuredRhythm:evidence};if(!validateNativeStructuredRhythm(result))continue;
  // After the base arrangement passed independently, a source-bound gain
  // preparation may recover already-present drum attacks without changing
  // its accepted entry, tempo, or paired Bass. Recheck actual band and group
  // witnesses; an inconclusive result returns the intact v1 arrangement.
  if(preparedDrum){
   try{
    const correction=restoreDrumSourceAttackGain(dr.pcm,preparedDrum,ratio);
    if(correction&&drumSourceAttackGainAccepted(correction.evidence)){
     const bands=measureDrumBandClock(dr.pcm,preparedDrum,correction.pcm,ratio);
     if(bands&&drumBandClockPreserved(bands)){
      const enhancedDrum:NativeRolePlacement={...drum,renderMode:DRUM_SOURCE_ATTACK_GAIN_MODE};
      const corrected=renderNativeRoleTrack(enhancedDrum,dr,result.durationFrames);
      const updatedTexture=measureNativeRhythmTexturePocket(nativeDrums.pcm,corrected,period,span);
      const correctedPulse=pulseQuarterRange(weightedPulseEnvelope(corrected),l.bpm,span);
      const updatedErrors=rb.map((v,i)=>pulseWrap((v.phaseDegrees-correctedPulse[i]!.phaseDegrees)-(sb[i]!.phaseDegrees-sd[i]!.phaseDegrees))/360*period);
      const originalDrumIntro=intro.lanes.find(x=>x.role==="drums")??null;
      const changedDrumIntro=measureNativeRhythmIntroLane({role:"drums",native:nativeDrums,donor:enhancedDrum,preparedTimeline:corrected,plan:result})??null;
      if(updatedTexture&&JSON.stringify(originalDrumIntro)===JSON.stringify(changedDrumIntro)){
       const attackGain:StructuredDrumGainProof={version:DRUM_SOURCE_ATTACK_GAIN_MODE,sourceId:dr.sourceId,sourceChecksum:dr.sourceChecksumSha256,stemChecksum:dr.stemChecksumSha256,levels:correction.evidence,bands,baselineTexture:texture,baselinePairedErrorMs:pairedErrorMs};
       const updatedEvidence:NativeStructuredRhythmProof={...evidence,texture:updatedTexture,pairedErrorMs:updatedErrors,attackGain};
       const updatedPlan:CandidatePlan={...result,roles:result.roles.map(x=>x===drum?enhancedDrum:x),nativeStructuredRhythm:updatedEvidence};
       if(validateNativeStructuredRhythm(updatedPlan))return {plan:updatedPlan,harmony:full.harmony,evidence:updatedEvidence};
      }
     }
    }
   }catch{/* Preserve the verified original on an unavailable optional fit. */}
  }
  return {plan:result,harmony:full.harmony,evidence};
 }
 return null;
}
