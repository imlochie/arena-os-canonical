import type {weightedPulseEnvelopeSet} from "./native-coherent-pulse";
import type {NativeRoleClockPlan,NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import type {DrumTextureEvent} from "./drum-texture-context";
import type {SelectedAttack} from "./native-grid-phase";
import {prepareWholeRoleSource} from "./local-tempo-map";
import {downsampleToAnalysisPcm} from "./mashup";
import {detectSpectralAttacks,detectVocalPitchFrames} from "../worker-local/analysis-engine";
import {measureVocalQuietGaps} from "./native-vocal-pause-proof";
import {qualifyLocalVocalPhraseClock,proposeQuietLocalVocalPhase} from "./native-local-vocal-phrase";
import {reconstructQuietPhraseRotation,type QuietPhraseRotation} from "./native-quiet-phrase-rotation";
import {matchPreparedVocalAttacks} from "./native-vocal-loop-timing";
import {localVocalPlacement,validateNativeLocalVocalPlan,type NativeLocalVocalProof,type LocalVocalScore} from "./native-local-vocal-geometry";
export type LocalVocalClockWitness={sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;rawAttacks:SelectedAttack[];drumAttacks:SelectedAttack[];rawTexture?:readonly DrumTextureEvent[];drumTexture?:readonly DrumTextureEvent[];longPulse?:{raw:ReturnType<typeof weightedPulseEnvelopeSet>;drums:ReturnType<typeof weightedPulseEnvelopeSet>}};
const SR=44100,ms=(f:number)=>f/44.1,frame=(m:number)=>Math.round(m*44.1);
const wrap=(v:number,p:number)=>((v+p/2)%p+p)%p-p/2;
const q=(xs:number[],p:number)=>[...xs].sort((a,b)=>a-b)[Math.floor((xs.length-1)*p)]??Infinity;
const mean=(x:number[])=>x.reduce((a,b)=>a+b,0)/x.length;
function nearest(g:readonly number[],t:number){
 if(t<g[0]!||t>g.at(-1)!)return null;let a=0,b=g.length-1;
 while(b-a>1){const m=(a+b)>>>1;if(g[m]!<=t)a=m;else b=m;}
 return t-(Math.abs(g[a]!-t)<=Math.abs(g[b]!-t)?g[a]!:g[b]!);
}
function uniqueNearest(g:readonly number[],t:number,tolerance:number){
 let lo=0,hi=g.length;while(lo<hi){const m=(lo+hi)>>>1;if(g[m]!<t)lo=m+1;else hi=m;}
 const rows=[lo-1,lo].filter(i=>i>=0&&i<g.length).sort((a,b)=>Math.abs(g[a]!-t)-Math.abs(g[b]!-t));
 const i=rows[0];return i!==undefined&&Math.abs(g[i]!-t)<=tolerance&&(rows.length===1||Math.abs(g[rows[1]!]!-t)-Math.abs(g[i]!-t)>=8)?i:null;
}
/** A detector can report the attack and decay of one physical transient.
 * A clock witness must not count both as two pulses. Suppress only a clearly
 * weaker event within 85ms of a stronger one, regardless of beat position;
 * equally strong syncopations/fills survive and can cause an abstention. */
export function dominantLocalClockAttacks(input:readonly SelectedAttack[]):SelectedAttack[]{
 const events=input.filter(a=>Number.isFinite(a.timestampMs)&&a.timestampMs>=0&&Number.isFinite(a.strength)&&a.strength>=.15&&a.strength<=1&&Number.isFinite(a.confidence)&&a.confidence>=.5&&a.confidence<=1).sort((a,b)=>a.timestampMs-b.timestampMs);
 return events.filter((a,i)=>{const w=a.strength*a.confidence;
  for(let k=i-1;k>=0&&a.timestampMs-events[k]!.timestampMs<=85;k--)if(events[k]!.strength*events[k]!.confidence>=w*1.7)return false;
  for(let k=i+1;k<events.length&&events[k]!.timestampMs-a.timestampMs<=85;k++)if(events[k]!.strength*events[k]!.confidence>=w*1.7)return false;
  return true;
 });
}
export function measureLocalVocalRotationOutput(input:{rotation:QuietPhraseRotation;sourceAttacks:readonly number[];beforeAttacks:readonly number[];afterAttacks:readonly number[];ratio:number;offsetMs:number;donorGrid:readonly number[];leadGrid:readonly number[];periodMs:number}):{halves:LocalVocalScore[];outside:number;outsideMatched:number}|null{
 const {rotation:r,sourceAttacks,beforeAttacks,afterAttacks,ratio,offsetMs,donorGrid,leadGrid,periodMs}=input;
 const matches=matchPreparedVocalAttacks(sourceAttacks,beforeAttacks,ratio),seen=new Set<number>(),from=ms(r.startFrame),to=ms(r.endFrame),d=ms(r.deltaFrames),middle=(from+to)/2;
 const xs=[{eligible:0,x:[] as number[],y:[] as number[]},{eligible:0,x:[] as number[],y:[] as number[]}];
 let outside=0,outsideMatched=0;
 for(const t of sourceAttacks){
  const p=matches.get(t);if(p===undefined)continue;
  const inside=p>=from&&p<to;
  // Acoustic events close to a newly joined edge are not eligible for a
  // purported intact phrase move, even if the energy detector missed one.
  if(Math.abs(p-from)<Math.abs(d)+30||Math.abs(p-to)<Math.abs(d)+30)return null;
  const j=uniqueNearest(afterAttacks,p+(inside?d:0),20);
  if(!inside){outside++;if(j===null||seen.has(j)||Math.abs(afterAttacks[j]!-p)>12)return null;outsideMatched++;seen.add(j);continue;}
  const row=xs[p<middle?0:1]!;row.eligible++;
  if(j===null||seen.has(j))return null;seen.add(j);
  const own=nearest(donorGrid,t),old=nearest(leadGrid,offsetMs+p),next=nearest(leadGrid,offsetMs+afterAttacks[j]!);
  if(own===null||old===null||next===null)return null;
  const a=Math.abs(wrap(old-own*ratio,periodMs)),b=Math.abs(wrap(next-own*ratio,periodMs));
  if(b>a+10||b>55)return null;
  row.x.push(a);row.y.push(b);
 }
 if(outside<8||outsideMatched!==outside)return null;
 const halves=xs.map(r=>({eligible:r.eligible,n:r.x.length,beforeMeanMs:mean(r.x),afterMeanMs:mean(r.y),beforeP90Ms:q(r.x,.9),afterP90Ms:q(r.y,.9)}));
 if(halves.some(r=>r.n<5||r.n!==r.eligible||r.beforeMeanMs-r.afterMeanMs<12||r.beforeP90Ms-r.afterP90Ms<8||r.afterMeanMs>32||r.afterP90Ms>55))return null;
 return {halves,outside,outsideMatched};
}
/** A source-selected acoustic phrase is eligible only if independent drums
 * and raw mix measure a consistent local timing discrepancy. The edit is an
 * exact sample permutation with separately measured actual output attacks. */
export function fitNativeLocalVocal(plan:NativeRoleClockPlan,clocks:readonly NativeRoleClock[],selected:readonly NativeRolePcm[],witnesses:readonly LocalVocalClockWitness[]):NativeRoleClockPlan{
 const pair=localVocalPlacement(plan);if(!pair||pair.voice.quietPhraseRotation||plan.nativeLocalVocal)return plan;
 const {voice:v,backing:b}=pair,donor=clocks.find(c=>c.sourceId===v.sourceId),lead=clocks.find(c=>c.sourceId===b.sourceId);
 if(!donor||!lead)return plan;
 const dw=witnesses.find(x=>x.sourceId===donor.sourceId&&x.sourceChecksumSha256===donor.sourceChecksumSha256),
 lw=witnesses.find(x=>x.sourceId===lead.sourceId&&x.sourceChecksumSha256===lead.sourceChecksumSha256&&x.drumChecksumSha256===b.stemChecksumSha256);
 const voice=selected.find(s=>s.role==="vocals"&&s.sourceId===v.sourceId&&s.sourceChecksumSha256===v.sourceChecksumSha256&&s.stemChecksumSha256===v.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===v.preparedSourceFrames*2);
 if(!dw||!lw||!voice||donor.frames!==v.preparedSourceFrames||lead.frames!==b.preparedSourceFrames||donor.confidence<.7||lead.confidence<.7)return plan;
 const source=voice.pcm,gaps=measureVocalQuietGaps(source,SR)?.gaps.filter(g=>g.endMs-g.startMs>=380);if(!gaps||gaps.length<2)return plan;
 const ratio=v.durationRatio,prepared=prepareWholeRoleSource(source,ratio,0),mono=downsampleToAnalysisPcm(source);
 const pitch=detectVocalPitchFrames(mono).filter(f=>f.voiced&&f.confidence>=.75&&f.nearestMidiNote!==null).map(f=>f.timestampMs);
 const events=(p:Float32Array)=>detectSpectralAttacks(downsampleToAnalysisPcm(p)).filter(a=>a.confidence>=.5&&a.strength>=.15).map(a=>a.timestampMs);
 const sourceAttacks=events(source).filter(t=>uniqueNearest(pitch,t,100)!==null||pitch.some(x=>Math.abs(x-t)<=50)),beforeAttacks=events(prepared);
 if(sourceAttacks.length<20||beforeAttacks.length<20)return plan;
 const windows:{a:number;b:number;weight:number;quarter:number}[]=[];
 for(let i=0;i<gaps.length;i++){
  const l=gaps[i]!,a=(l.startMs+l.endMs)/2;
  for(let j=i+1;j<gaps.length;j++){const r=gaps[j]!,z=(r.startMs+r.endMs)/2;
   if(z-a>34000)break;if(z-a<18000||(z-a)*ratio<16000||(z-a)*ratio>42000)continue;
   windows.push({a,b:z,weight:Math.min(l.endMs-l.startMs,r.endMs-r.startMs),quarter:Math.min(3,Math.floor(a/ms(donor.frames)*4))});
  }
 }
 // Source-rest geometry alone prioritizes candidates, not their target score.
 const rawDonor=dominantLocalClockAttacks(dw.rawAttacks),drumDonor=dominantLocalClockAttacks(dw.drumAttacks),rawLead=dominantLocalClockAttacks(lw.rawAttacks),drumLead=dominantLocalClockAttacks(lw.drumAttacks);
 const candidates=Array.from({length:4},(_,q)=>windows.filter(w=>w.quarter===q).sort((a,b)=>b.weight-a.weight||a.a-b.a).slice(0,2)).flat();
 for(const w of candidates){
  const a=frame(w.a*ratio),z=frame(w.b*ratio),index=b.passes.findIndex(p=>v.entryFrame+a-4410>=p.timelineStartFrame&&v.entryFrame+z+4410<=p.timelineStartFrame+p.durationFrames);
  if(index<0)continue;
  const pass=b.passes[index]!,offset=ms(v.entryFrame-pass.timelineStartFrame+pass.sourceOffsetFrame),from=w.a-130,to=w.b+130,leadFrom=offset+ms(a)-250,leadTo=offset+ms(z)+250;
  const d=qualifyLocalVocalPhraseClock({sourceChecksumSha256:donor.sourceChecksumSha256,drumChecksumSha256:dw.drumChecksumSha256,frames:donor.frames,grid:donor.beatGridMs,confidence:donor.confidence,rawAttacks:rawDonor,drumAttacks:drumDonor,startMs:from,endMs:to});
  const l=qualifyLocalVocalPhraseClock({sourceChecksumSha256:lead.sourceChecksumSha256,drumChecksumSha256:lw.drumChecksumSha256,frames:lead.frames,grid:lead.beatGridMs,confidence:lead.confidence,rawAttacks:rawLead,drumAttacks:drumLead,startMs:leadFrom,endMs:leadTo});
  if(!d||!l)continue;
  const proof=proposeQuietLocalVocalPhase({lead:l,donor:d,vocal:v,backing:b,backingPassIndex:index,timelineFrames:plan.durationFrames,startFrame:a,endFrame:z,source,prepared,
   sourceIdentity:{sourceChecksumSha256:voice.sourceChecksumSha256,stemChecksumSha256:voice.stemChecksumSha256,sampleRate:44100},voicedAttacksMs:sourceAttacks,preparedAttacksMs:beforeAttacks});
  if(!proof)continue;
  const rotated=reconstructQuietPhraseRotation(source,prepared,ratio,proof.rotation);if(!rotated)continue;
  const after=measureLocalVocalRotationOutput({rotation:proof.rotation,sourceAttacks,beforeAttacks,afterAttacks:events(rotated),ratio,offsetMs:offset,donorGrid:d.grid,leadGrid:l.grid,periodMs:l.fit.periodMs});if(!after)continue;
  const bound:NativeLocalVocalProof={version:"native-local-vocal-pocket-v1",voiceSourceId:v.sourceId,voiceChecksum:v.sourceChecksumSha256,voiceStemChecksum:v.stemChecksumSha256,leadSourceId:b.sourceId,leadChecksum:b.sourceChecksumSha256,leadDrumChecksum:b.stemChecksumSha256,donorDrumChecksum:dw.drumChecksumSha256,sourceFrames:v.preparedSourceFrames,preparedFrames:v.preparedOutputFrames,ratio,entryFrame:v.entryFrame,backingPassIndex:index,backingStartFrame:pass.timelineStartFrame,periodMs:l.fit.periodMs,donorPeriodMs:d.fit.periodMs,sourceRange:d.range,leadRange:l.range,leadRaw:l.raw,leadDrums:l.drum,donorRaw:d.raw,donorDrums:d.drum,...proof,actualOutput:after.halves,outsideEvents:after.outside,outsideMatched:after.outsideMatched};
  const candidate={...plan,nativeLocalVocal:bound,roles:plan.roles.map(r=>r===v?{...r,quietPhraseRotation:proof.rotation}:r)};
  if(validateNativeLocalVocalPlan(candidate))return candidate;
 }
 return plan;
}
