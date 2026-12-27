/** Source reconstruction is a whole-bank correction, not a fifth musical stem.
 * Permit only one exact native four-lane bank at the original source clock,
 * either full-length or the prefix before the first staged donor. A shortened
 * native role must have exactly one matching donor starting at its cut; no
 * residual may persist after the earliest cut. Invalid/edited ownership,
 * faders, isolation, automation, extra overlaps or missing evidence fail closed.
 * The same selector is used by Studio browser and WAV export. */
export const NATIVE_RESIDUAL_LABEL = "Source reconstruction (automatic)";
const ROLES = ["vocals", "drums", "bass", "other"];
export type NativeResidualAsset = {id:string;stemType?:string|null;engine?:string|null;projectId?:string|null;sourceAssetId?:string|null;separationJobId?:string|null;durationSeconds?:number|null;sampleRate?:number|null;channels?:number|null;codec?:string|null;fileSizeBytes?:number|null;checksumSha256?:string|null};
type Clip = {stemAssetId:string;timelineStartMs:number;durationMs:number;sourceOffsetMs:number;gain:number;fadeInMs:number;fadeOutMs:number;tempoSyncEnabled:boolean;keySyncEnabled:boolean;pitchShiftSemitones?:number|null;sourceRate?:number|null;localTempoMap?:unknown};
type Track = {stemAssetId:string;name?:string;volume:number;pan:number;muted:boolean;solo:boolean;phaseInverted?:boolean;inserts?:unknown;clips:readonly Clip[]};
function emptyInserts(value:unknown){return value===undefined||value===null||value==="[]"||Array.isArray(value)&&value.length===0;}
function unityTrack(t:Track){return t.volume===1&&t.pan===0&&!t.muted&&!t.solo&&!t.phaseInverted&&emptyInserts(t.inserts);}
function unityClip(c:Clip,id:string){return c.stemAssetId===id&&c.timelineStartMs===0&&c.sourceOffsetMs===0&&Number.isSafeInteger(c.durationMs)&&c.durationMs>0&&c.gain===1&&c.fadeInMs===0&&c.fadeOutMs===0&&!c.tempoSyncEnabled&&!c.keySyncEnabled&&(c.pitchShiftSemitones==null||c.pitchShiftSemitones===0)&&(c.sourceRate==null||c.sourceRate===1)&&c.localTempoMap==null;}
function canonical(a:NativeResidualAsset){return a.sampleRate===44100&&a.channels===2&&a.codec==="pcm_s16le"&&typeof a.fileSizeBytes==="number"&&Number.isSafeInteger(a.fileSizeBytes)&&a.fileSizeBytes>44&&(a.fileSizeBytes-44)%4===0&&typeof a.checksumSha256==="string"&&/^[a-f0-9]{64}$/i.test(a.checksumSha256)&&typeof a.projectId==="string"&&a.projectId.length>0&&typeof a.sourceAssetId==="string"&&a.sourceAssetId.length>0&&typeof a.separationJobId==="string"&&a.separationJobId.length>0;}
const distinctNativeRole=(a:NativeResidualAsset)=>Boolean(a.engine&&a.engine!=="waveyard-source-residual"&&a.engine!=="passthrough-unseparated"&&ROLES.includes(a.stemType??""));
function donorClipValid(c:Clip,id:string,entry:number,full:number){return c.stemAssetId===id&&c.timelineStartMs===entry&&Number.isSafeInteger(c.sourceOffsetMs)&&c.sourceOffsetMs>=0&&Number.isSafeInteger(c.durationMs)&&c.durationMs>0&&entry+c.durationMs<=full&&Number.isFinite(c.gain)&&c.gain>0&&c.gain<=2&&c.fadeInMs===0&&c.fadeOutMs===0&&c.localTempoMap==null&&(c.sourceRate==null||Number.isFinite(c.sourceRate)&&c.sourceRate>=.5&&c.sourceRate<=2)&&(c.pitchShiftSemitones==null||Number.isSafeInteger(c.pitchShiftSemitones)&&Math.abs(c.pitchShiftSemitones)<=11);}
export function eligibleNativeResidualTrackId(tracks:readonly Track[],assets:readonly NativeResidualAsset[],automation:readonly unknown[]=[]):string|null{
 if(tracks.length<5||tracks.length>9||automation.length!==0||new Set(tracks.map(t=>t.stemAssetId)).size!==tracks.length)return null;
 const byId=new Map(assets.map(a=>[a.id,a]));
 const selected=tracks.map(t=>({t,a:byId.get(t.stemAssetId)}));
 if(selected.some(({a,t})=>!a||!canonical(a)||!unityTrack(t)||t.clips.length!==1||t.clips[0]!.stemAssetId!==t.stemAssetId))return null;
 const residuals=selected.filter(row=>row.a?.stemType==="mix-correction"||row.a?.engine==="waveyard-source-residual");
 const residual=residuals[0];if(residuals.length!==1||!residual?.a||residual.a.stemType!=="mix-correction"||residual.a.engine!=="waveyard-source-residual"||!unityClip(residual.t.clips[0]!,residual.t.stemAssetId))return null;
 const authority=residual.a,bytes=authority.fileSizeBytes!,full=Math.round((bytes-44)/4/44.1);
 const sameBank=(a:NativeResidualAsset)=>a.projectId===authority.projectId&&a.sourceAssetId===authority.sourceAssetId&&a.separationJobId===authority.separationJobId&&a.fileSizeBytes===bytes;
 const native=selected.filter(row=>row!==residual&&sameBank(row.a!));
 if(native.length!==4||!ROLES.every(r=>native.filter(row=>row.a!.stemType===r).length===1)||native.some(({a,t})=>!distinctNativeRole(a!)||!unityClip(t.clips[0]!,t.stemAssetId)||t.clips[0]!.durationMs>full))return null;
 const firstCut=Math.min(...native.map(row=>row.t.clips[0]!.durationMs));
 // The correction cannot outlive ANY native role, and it must be the exact
 // whole native prefix, not a moved/trimmed/crossfaded support clip.
 if(firstCut<=0||residual.t.clips[0]!.durationMs!==firstCut)return null;
 const donors=selected.filter(row=>row!==residual&&!native.includes(row));
 const replaced=native.filter(row=>row.t.clips[0]!.durationMs<full);
 if(donors.length!==replaced.length)return null;
 for(const row of replaced){const matches=donors.filter(d=>d.a!.stemType===row.a!.stemType);
  if(matches.length!==1)return null;
  const d=matches[0]!,a=d.a!,c=d.t.clips[0]!,entry=row.t.clips[0]!.durationMs;
    const donorSpanMs=(a.fileSizeBytes!-44)/4/44.1;
  if(!distinctNativeRole(a)||a.sourceAssetId===authority.sourceAssetId||a.separationJobId===authority.separationJobId||!donorClipValid(c,d.t.stemAssetId,entry,full)||entry<firstCut||c.tempoSyncEnabled&&c.sourceRate==null||c.keySyncEnabled&&c.pitchShiftSemitones==null||c.sourceOffsetMs+c.durationMs*(c.sourceRate??1)>donorSpanMs+1)return null;
 }
 return authority.id;
}
/** A label alone cannot enable a correction, but it can fail closed when a
 * stale response lost its metadata. The asset kind is the actual authority. */
export function filterNativeResidualTracks<T extends Track>(tracks:readonly T[],assets:readonly NativeResidualAsset[],automation:readonly unknown[]=[]):T[]{
 const correctionIds=new Set(assets.filter(a=>a.stemType==="mix-correction"||a.engine==="waveyard-source-residual").map(a=>a.id));
 const allowed=eligibleNativeResidualTrackId(tracks,assets,automation);
 const knownIds=new Set(assets.map(a=>a.id));
 return tracks.flatMap(t=>{
  const correctionTrack=correctionIds.has(t.stemAssetId)||!knownIds.has(t.stemAssetId)&&t.name===NATIVE_RESIDUAL_LABEL;
  if(allowed!==null&&t.stemAssetId===allowed&&t.clips.every(c=>c.stemAssetId===allowed))return [t];
  const clips=t.clips.filter(c=>!correctionIds.has(c.stemAssetId)&&!(correctionTrack&&c.stemAssetId===t.stemAssetId));
  if(!clips.length&&correctionTrack)return [];
  return clips.length===t.clips.length?[t]:[{...t,clips} as T];
 });
}
