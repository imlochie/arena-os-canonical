import {keptSharedFrameMap,parseKeptLeadGeometry,projectKeptRoleGeometry,type KeptLeadGeometry,type KeptRoleGeometry} from "./kept-lead-geometry";
import {decodeSharedStretchSchedule,makeSharedStretchSchedule,replaySharedStretch,timeStretch,pitchShift,type SharedStretchSchedule} from "../elastic";

const SR=44100;
const SHA=/^[a-f0-9]{64}$/i;
const roles=["vocals","drums","bass","other","guitar","piano"] as const;
const frames=(ms:number)=>Math.round(ms*SR/1000);
type Role=typeof roles[number];
export type KeptReplayClip={
 clipId:string;role:Role;sourceAssetId:string;stemAssetId:string;sourceChecksum:string;stemChecksum:string;
 sourceFrames:number;hostStartMs:number;hostDurationMs:number;sourceOffsetMs:number;sourceRate:number;pitchSemitones:number;
 /** Audible guide gain, separate from the unscaled independent returned PCM. */
 fittedGain:number;
};
type BoundClip=KeptReplayClip&{
 geometry:KeptRoleGeometry;
 hostStartFrame:number;hostEndFrame:number;
 preparedStartFrame:number;preparedEndFrame:number;
};
export type KeptReplaySource={sourceAssetId:string;stemAssetId:string;sourceChecksum:string;stemChecksum:string;pcm:Float32Array};
export type KeptLeadReplayReceipt={
 version:"kept-lead-shared-replay-v1";sampleRate:44100;clock:KeptLeadGeometry;
 clips:BoundClip[];schedule:SharedStretchSchedule;
};
const text=(s:unknown):s is string=>typeof s==="string"&&s.length>0&&s.length<=128;
const serial=(x:unknown)=>JSON.stringify(x);

/** Derive exact host and output boundaries from the accepted timing and
 * individual fitted source offsets, not from a flattened global tempo.
 * This does NOT claim audio equality with browser-native elastic playback.
 */
function bindClip(clock:KeptLeadGeometry,c:KeptReplayClip):BoundClip|null{
 if(!c||!text(c.clipId)||!text(c.sourceAssetId)||!text(c.stemAssetId)||!roles.includes(c.role)||
  !SHA.test(c.sourceChecksum)||!SHA.test(c.stemChecksum)||![c.sourceRate,c.fittedGain].every(Number.isFinite)||
  c.sourceRate<.75||c.sourceRate>1.33||!Number.isSafeInteger(c.pitchSemitones)||Math.abs(c.pitchSemitones)>4||
  c.fittedGain<0||c.fittedGain>4||!Number.isSafeInteger(c.sourceFrames)||c.sourceFrames<=0||c.sourceFrames>SR*900)return null;
 const projected=projectKeptRoleGeometry(clock,c,SR);if(!projected)return null;
 const start=Math.max(clock.startMs,c.hostStartMs),end=Math.min(clock.endMs,c.hostStartMs+c.hostDurationMs);
 const hostStartFrame=frames(start)-frames(clock.startMs),hostEndFrame=frames(end)-frames(clock.startMs);
 const preparedStartFrame=frames(c.sourceOffsetMs/c.sourceRate+start-c.hostStartMs);
 // Both ends share a single absolute host frame axis: do not round each
 // duration independently and accumulate fractional frames.
 const preparedEndFrame=preparedStartFrame+hostEndFrame-hostStartFrame;
 if(hostEndFrame<=hostStartFrame||preparedStartFrame<0||preparedEndFrame>Math.round(c.sourceFrames/c.sourceRate))return null;
 return {clipId:c.clipId,role:c.role,sourceAssetId:c.sourceAssetId,stemAssetId:c.stemAssetId,
  sourceChecksum:c.sourceChecksum,stemChecksum:c.stemChecksum,sourceFrames:c.sourceFrames,
  hostStartMs:c.hostStartMs,hostDurationMs:c.hostDurationMs,sourceOffsetMs:c.sourceOffsetMs,sourceRate:c.sourceRate,
  pitchSemitones:c.pitchSemitones,fittedGain:c.fittedGain,geometry:projected,hostStartFrame,hostEndFrame,preparedStartFrame,preparedEndFrame};
}
function bindAll(clock:KeptLeadGeometry,clips:readonly KeptReplayClip[]){
 const map=keptSharedFrameMap(clock,SR);
 // Bounded first version: 2–5 audible role lanes, no hidden residual
 // correlation or unqualified six-stem grouping. Keep refusal explicit.
 if(!map||map.hostFrames>SR*300||map.outputFrames>SR*300||clips.length<2||clips.length>12||
  clips.some(c=>!c||typeof c!=="object")||new Set(clips.map(c=>c.clipId)).size!==clips.length)return null;
 const bound=clips.map(c=>bindClip(clock,c));
 if(bound.some(c=>c===null))return null;
 const entries=bound as BoundClip[];
 const groups=[...new Set(entries.map(c=>c.role))];
 if(groups.length<2||groups.length>5)return null;
 // This first exact replay accepts non-overlapping existing role takes.
 // A crossfade is a separate arrangement decision and cannot be invented.
 for(const role of groups){
  const xs=entries.filter(c=>c.role===role).sort((a,b)=>a.hostStartFrame-b.hostStartFrame);
  if(xs[0]!.hostStartFrame!==0||xs.at(-1)!.hostEndFrame!==map.hostFrames||
    xs.some((c,i)=>i>0&&c.hostStartFrame!==xs[i-1]!.hostEndFrame))return null;
 }
 return {map,entries,groups};
}
function matchesSource(c:BoundClip,s:KeptReplaySource){
 return s.sourceAssetId===c.sourceAssetId&&s.stemAssetId===c.stemAssetId&&s.sourceChecksum===c.sourceChecksum
  &&s.stemChecksum===c.stemChecksum&&s.pcm.length===c.sourceFrames*2;
}
function preparedHost(c:BoundClip,s:KeptReplaySource,hostFrames:number):Float32Array|null{
 if(!matchesSource(c,s))return null;
 try{
  // Same uniform preparation primitives as normal fitted role playback.
  const stretched=c.sourceRate===1?s.pcm:timeStretch(s.pcm,1/c.sourceRate,SR);
  const prepared=c.pitchSemitones===0?stretched:pitchShift(stretched,c.pitchSemitones,SR);
  if(prepared.length!==Math.round(c.sourceFrames/c.sourceRate)*2||c.preparedEndFrame*2>prepared.length)return null;
  const lane=new Float32Array(hostFrames*2);
  lane.set(prepared.subarray(c.preparedStartFrame*2,c.preparedEndFrame*2),c.hostStartFrame*2);
  return lane;
 }catch{return null;}
}

/** Generate versioned replay decisions from exact, checksum-verified source
 * PCM supplied by the trusted server. The common overlap schedule is selected
 * once from the audible role guide; every independently exported clip later
 * replays that SAME program. No raw PCM or new source is stored in the receipt.
 */
export function createKeptLeadReplayReceipt(input:{clock:KeptLeadGeometry;clips:readonly KeptReplayClip[];sources:readonly KeptReplaySource[]}):KeptLeadReplayReceipt|null{
 const clock=parseKeptLeadGeometry(input.clock);if(!clock)return null;
 const bound=bindAll(clock,input.clips);if(!bound)return null;
 const {map,entries,groups}=bound;
 const guide=groups.map(()=>new Float32Array(map.hostFrames*2));
 for(const c of entries){
  const source=input.sources.find(s=>matchesSource(c,s));if(!source)return null;
  const lane=preparedHost(c,source,map.hostFrames);if(!lane)return null;
  const target=guide[groups.indexOf(c.role)]!;
  for(let i=c.hostStartFrame*2;i<c.hostEndFrame*2;i++){
   if(!Number.isFinite(lane[i]!))return null;
   target[i]+=lane[i]!*c.fittedGain;
  }
 }
 const schedule=makeSharedStretchSchedule(guide,map.outputFrames/map.hostFrames,SR,map.points);
 if(!schedule)return null;
 return {version:"kept-lead-shared-replay-v1",sampleRate:SR,clock,clips:entries,schedule};
}

/** Cold-reopen validation: reject any change to accepted clock, role identity,
 * source span or scheduled program. Expected clock/clips come from the
 * independent saved server-side arrangement, never arbitrary client data.
 * A structurally valid replacement schedule is not authenticated; callers
 * must obtain the original receipt from their trusted, versioned store.
 */
export function validateKeptLeadReplayReceipt(receipt:unknown,expected:{clock:KeptLeadGeometry;clips:readonly KeptReplayClip[]}):KeptLeadReplayReceipt|null{
 if(!receipt||typeof receipt!=="object"||Array.isArray(receipt))return null;
 const r=receipt as Partial<KeptLeadReplayReceipt>;
 const clock=parseKeptLeadGeometry(expected.clock),saved=parseKeptLeadGeometry(r.clock);
 if(r.version!=="kept-lead-shared-replay-v1"||r.sampleRate!==SR||!clock||!saved||serial(clock)!==serial(saved))return null;
 const bound=bindAll(clock,expected.clips);if(!bound||!r.schedule||!Array.isArray(r.clips)||
  serial(r.clips)!==serial(bound.entries)||serial(r.schedule.points)!==serial(bound.map.points))return null;
 const ratio=bound.map.outputFrames/bound.map.hostFrames;
 if(!decodeSharedStretchSchedule(r.schedule,bound.map.hostFrames,ratio,SR))return null;
 return {version:r.version,sampleRate:SR,clock,clips:bound.entries,schedule:r.schedule};
}
/** Render only the requested independent clip, with exact frame crop. Both
 * Studio ranges and worker export must use this identical replay program.
 * Native preview fidelity and crossfade/fader automation still require
 * explicit end-to-end acceptance before production enablement.
 */
export function replayKeptLeadClip(receipt:KeptLeadReplayReceipt,clipId:string,source:KeptReplaySource,fromFrame=0,toFrame?:number):Float32Array|null{
 const c=receipt.clips.find(c=>c.clipId===clipId);if(!c)return null;
 const end=toFrame??c.geometry.clipFrames;
 if(!Number.isSafeInteger(fromFrame)||!Number.isSafeInteger(end)||fromFrame<0||end<=fromFrame||end>c.geometry.clipFrames)return null;
 const lane=preparedHost(c,source,receipt.schedule.sourceFrames);if(!lane)return null;
 try{
  const rendered=replaySharedStretch(lane,receipt.schedule);
  if(rendered.length!==receipt.schedule.outputFrames*2)return null;
  const start=c.geometry.timelineStartFrame+fromFrame,stop=c.geometry.timelineStartFrame+end;
  if(stop*2>rendered.length)return null;
  return rendered.slice(start*2,stop*2);
 }catch{return null;}
}

/** Read the canonical shape of a receipt from the trusted snapshot. This
 * does not authenticate it; persisted consumers must additionally verify
 * the receipt digest and the live clip/source binding. */
export function parseKeptLeadReplayReceipt(raw:unknown):KeptLeadReplayReceipt|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const r=raw as Partial<KeptLeadReplayReceipt>;
 if(!r.clock||!Array.isArray(r.clips))return null;
 return validateKeptLeadReplayReceipt(raw,{clock:r.clock,clips:r.clips});
}
