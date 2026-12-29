import type {NativeRole,NativeRoleClockPlan} from "./native-lead-role-clock";
import type {QuietArrangementWitness} from "./native-selected-vocal-quiet-arrangement";
import type {SelectedVocalOutroWitness} from "./native-selected-vocal-outro";
import {validateSelectedVocalQuietArrangement} from "./native-selected-vocal-quiet-arrangement-geometry";
import {validateSelectedVocalOutro} from "./native-selected-vocal-outro-geometry";

const SR=44100,MAX_CLIPS=128;
const VERSION="selected-vocal-quiet-replay-v1" as const;
const roles=["drums","bass","other","vocals"] as const;
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const id=(x:unknown):x is string=>typeof x==="string"&&x.length>0&&x.length<=128;
const serial=(x:unknown)=>JSON.stringify(x);
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const only=(x:object,keys:readonly string[])=>Object.keys(x).every(k=>keys.includes(k));

export type SelectedVocalQuietReplayPart="native-backing"|"vocal-cycle"|"vocal-release"|"vocal-echo";
export type SelectedVocalQuietReplayGeometry={
 role:NativeRole;part:SelectedVocalQuietReplayPart;sourceId:string;
 sourceChecksumSha256:string;stemChecksumSha256:string;sourceFrames:number;
 timelineStartFrame:number;clipFrames:number;
 /** Local coordinate of the actual prepared *part*, never the raw source. */
 preparedStartFrame:number;
 /** Original-source UI/provenance anchors only. Quiet compaction and echo
  * cannot be rendered as the affine interpolation between these anchors. */
 sourceViewStartFrame:number;sourceViewEndFrame:number;
};
export type SelectedVocalQuietReplayClip=SelectedVocalQuietReplayGeometry&{clipId:string;stemAssetId:string};
export type SelectedVocalQuietReplayReceipt={
 version:typeof VERSION;sampleRate:44100;
 frequencyPlan:NativeRoleClockPlan;quiet:QuietArrangementWitness;outro?:SelectedVocalOutroWitness;
 bankFingerprint:string;planFingerprint:string;previewWavSha256:string;previewFrames:number;masterGain:number;
 clips:SelectedVocalQuietReplayClip[];
};
export type SelectedVocalQuietReplayInput={
 frequencyPlan:NativeRoleClockPlan;quiet:QuietArrangementWitness;outro?:SelectedVocalOutroWitness;
 bankFingerprint:string;planFingerprint:string;previewWavSha256:string;masterGain:number;
 stemAssetIds:Readonly<Record<NativeRole,string>>;clipIds:readonly string[];
};
/** Invert the measured quiet-only area mapping for display provenance. The
 * actual renderer uses the existing verified compaction, not this inverse. */
function inverseQuietFrame(frame:number,quiet:QuietArrangementWitness){
 let removed=0;
 for(const s of quiet.compactSpans){
  const from=s.from-removed,to=from+s.outputFrames;
  if(frame<=from)return frame+removed;
  if(frame<=to)return s.from+(frame-from)*(s.to-s.from)/s.outputFrames;
  removed+=s.to-s.from-s.outputFrames;
 }
 return frame+removed;
}
function sourceView(from:number,to:number,ratio:number,sourceFrames:number){
 const start=Math.max(0,Math.min(sourceFrames,Math.floor(from/ratio)));
 const end=Math.max(0,Math.min(sourceFrames,Math.ceil(to/ratio)));
 return end>start?{sourceViewStartFrame:start,sourceViewEndFrame:end}:
  {sourceViewStartFrame:0,sourceViewEndFrame:sourceFrames};
}
/** The exact same cycle slicing as renderQuietArrangement. Only the source
 * zero trim, whole interstitial cycles, terminal prefix and optional
 * release/echo are represented; never manufacture a new arrangement. */
export function selectedVocalQuietReplayGeometry(frequencyPlan:NativeRoleClockPlan,quiet:QuietArrangementWitness,outro?:SelectedVocalOutroWitness):SelectedVocalQuietReplayGeometry[]|null{
 try{
  if(!validateSelectedVocalQuietArrangement(frequencyPlan,quiet)||
   outro!==undefined&&!validateSelectedVocalOutro(frequencyPlan,quiet,outro))return null;
  const plan=frequencyPlan,voice=plan.roles.find(r=>r.role==="vocals")!,ratio=voice.durationRatio;
  const roleFields=(role:NativeRole)=>{
   const r=plan.roles.find(x=>x.role===role)!;
   return {role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,
    stemChecksumSha256:r.stemChecksumSha256,sourceFrames:r.preparedSourceFrames};
  };
  const clips:SelectedVocalQuietReplayGeometry[]=[];
  for(const role of ["drums","bass","other"] as const){
   const r=roleFields(role);
   clips.push({...r,part:"native-backing",timelineStartFrame:0,clipFrames:plan.durationFrames,preparedStartFrame:0,
    sourceViewStartFrame:0,sourceViewEndFrame:r.sourceFrames});
  }
  const vocal=roleFields("vocals");
  for(let at=-quiet.trimFrames;at<quiet.durationFrames;at+=quiet.cycleFrames){
   const src=Math.max(0,-at),dst=Math.max(0,at),len=Math.min(quiet.cycleFrames-src,quiet.durationFrames-dst);
   if(len<=0||clips.length>=MAX_CLIPS)return null;
   clips.push({...vocal,part:"vocal-cycle",timelineStartFrame:dst,clipFrames:len,preparedStartFrame:src,
    ...sourceView(inverseQuietFrame(src,quiet),inverseQuietFrame(src+len,quiet),ratio,vocal.sourceFrames)});
  }
  if(outro){
   clips.push({...vocal,part:"vocal-release",timelineStartFrame:quiet.durationFrames,
    clipFrames:outro.extensionFrames,preparedStartFrame:outro.cutFrame,
    ...sourceView(outro.cutFrame,outro.cutFrame+outro.extensionFrames,ratio,vocal.sourceFrames)});
   const echoSourceEnd=outro.cutFrame+outro.extensionFrames,echoSourceStart=echoSourceEnd-Math.round(.7*SR);
   // Echo is fed by the final 700ms of the actual extended vocalist,
   // including its release fade. If that spans a cycle boundary, the
   // entire source is the safe provenance view, not an affine source crop.
   clips.push({...vocal,part:"vocal-echo",timelineStartFrame:quiet.durationFrames+outro.extensionFrames,
    clipFrames:outro.echoFrames,preparedStartFrame:0,
    ...(echoSourceStart>=0?sourceView(echoSourceStart,echoSourceEnd,ratio,vocal.sourceFrames):
      {sourceViewStartFrame:0,sourceViewEndFrame:vocal.sourceFrames})});
  }
  const total=outro?.previewFrames??plan.durationFrames;
  if(!Number.isSafeInteger(total)||total>SR*910||clips.length>MAX_CLIPS||
   clips.some(c=>![c.timelineStartFrame,c.clipFrames,c.preparedStartFrame,c.sourceViewStartFrame,c.sourceViewEndFrame,c.sourceFrames].every(Number.isSafeInteger)||
    c.timelineStartFrame<0||c.clipFrames<=0||c.timelineStartFrame+c.clipFrames>total||c.preparedStartFrame<0||
    c.sourceViewStartFrame<0||c.sourceViewEndFrame<=c.sourceViewStartFrame||c.sourceViewEndFrame>c.sourceFrames))return null;
  let at=0;
  for(const c of clips.filter(c=>c.role==="vocals")){
   if(c.timelineStartFrame!==at)return null;at+=c.clipFrames;
  }
  return at===total?clips:null;
 }catch{return null;}
}
export function createSelectedVocalQuietReplayReceipt(input:SelectedVocalQuietReplayInput):SelectedVocalQuietReplayReceipt|null{
 try{
  if(!object(input)||!sha(input.bankFingerprint)||!sha(input.planFingerprint)||!sha(input.previewWavSha256)||
   !Number.isFinite(input.masterGain)||input.masterGain<=0||input.masterGain>1||
   Math.abs(input.masterGain*1e6-Math.round(input.masterGain*1e6))>1e-7||
   !object(input.stemAssetIds)||!only(input.stemAssetIds,roles)||
   !roles.every(r=>id(input.stemAssetIds[r]))||
   new Set(roles.map(r=>input.stemAssetIds[r])).size!==4)return null;
  const geometry=selectedVocalQuietReplayGeometry(input.frequencyPlan,input.quiet,input.outro);
  if(!geometry||!Array.isArray(input.clipIds)||input.clipIds.length!==geometry.length||
   !input.clipIds.every(id)||new Set(input.clipIds).size!==geometry.length)return null;
  return {version:VERSION,sampleRate:SR,frequencyPlan:input.frequencyPlan,quiet:input.quiet,
   ...(input.outro?{outro:input.outro}:{}),bankFingerprint:input.bankFingerprint,
   planFingerprint:input.planFingerprint,previewWavSha256:input.previewWavSha256,previewFrames:input.outro?.previewFrames??input.frequencyPlan.durationFrames,
   masterGain:input.masterGain,clips:geometry.map((g,i)=>({...g,clipId:input.clipIds[i]!,stemAssetId:input.stemAssetIds[g.role]}))};
 }catch{return null;}
}
/** Browser-safe canonical geometry parser. The server separately checks
 * receipt SHA, composite plan fingerprint, selected bank IDs and actual
 * source byte checksums. Never reinterpret an unknown recipe as an ordinary
 * uniform render or accept a client-supplied alternative arrangement. */
export function parseSelectedVocalQuietReplayReceipt(raw:unknown):SelectedVocalQuietReplayReceipt|null{
 try{
  if(!object(raw)||!only(raw,["version","sampleRate","frequencyPlan","quiet","outro","bankFingerprint","planFingerprint","previewWavSha256","previewFrames","masterGain","clips"])||
   raw.version!==VERSION||raw.sampleRate!==SR||!Array.isArray(raw.clips)||raw.clips.length>MAX_CLIPS)return null;
  const r=raw as unknown as SelectedVocalQuietReplayReceipt;
  const stemAssetIds={} as Record<NativeRole,string>;
  for(const c of r.clips){
   if(!object(c)||!roles.includes(c.role)||!id(c.clipId)||!id(c.stemAssetId))return null;
   const prev=stemAssetIds[c.role];if(prev!==undefined&&prev!==c.stemAssetId)return null;
   stemAssetIds[c.role]=c.stemAssetId;
  }
  const expected=createSelectedVocalQuietReplayReceipt({frequencyPlan:r.frequencyPlan,quiet:r.quiet,outro:r.outro,
   bankFingerprint:r.bankFingerprint,planFingerprint:r.planFingerprint,previewWavSha256:r.previewWavSha256,masterGain:r.masterGain,
   stemAssetIds,clipIds:r.clips.map(c=>c.clipId)});
  return expected&&r.previewFrames===expected.previewFrames&&serial(r.clips)===serial(expected.clips)?expected:null;
 }catch{return null;}
}
