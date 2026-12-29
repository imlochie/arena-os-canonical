import {prepareWholeRoleSource} from "./local-tempo-map";
import {appendSelectedVocalOutro,measureSelectedVocalOutro} from "./native-selected-vocal-outro";
import {renderQuietArrangement} from "./native-selected-vocal-quiet-arrangement";
import {truePeakDb} from "../mixer/meters";
import {parseSelectedVocalQuietReplayReceipt,type SelectedVocalQuietReplayReceipt,type SelectedVocalQuietReplayClip} from "./native-selected-vocal-quiet-replay-geometry";
import type {NativeRole} from "./native-lead-role-clock";
export * from "./native-selected-vocal-quiet-replay-geometry";
const SR=44100;
export type SelectedVocalQuietReplaySource={
 sourceId:string;stemAssetId:string;sourceChecksumSha256:string;stemChecksumSha256:string;pcm:Float32Array;
};
export type SelectedVocalPreparedReplayRole=SelectedVocalQuietReplaySource&{
 role:NativeRole;planFingerprint:string;bankFingerprint:string;previewWavSha256:string;
};
function matches(c:SelectedVocalQuietReplayClip,s:SelectedVocalQuietReplaySource){
 return c.sourceId===s.sourceId&&c.stemAssetId===s.stemAssetId&&c.sourceChecksumSha256===s.sourceChecksumSha256&&
  c.stemChecksumSha256===s.stemChecksumSha256;
}
/** Reconstruct exactly one unscaled role. Backing is the original intact
 * source (not padded to the echo endpoint). Vocal uses the EXISTING exact
 * quiet compaction and optional release/echo functions, no extra seam
 * taper, stretch, pitch adjustment, normalization or EQ. */
export function prepareSelectedVocalQuietReplayRole(receipt:SelectedVocalQuietReplayReceipt,source:SelectedVocalQuietReplaySource):SelectedVocalPreparedReplayRole|null{
 const r=parseSelectedVocalQuietReplayReceipt(receipt),c=r?.clips.find(c=>matches(c,source));
 if(!r||!c||!source.pcm||source.pcm.length!==c.sourceFrames*2||!source.pcm.every(Number.isFinite))return null;
 try{
  let pcm=source.pcm;
  if(c.role==="vocals"){
   const v=r.frequencyPlan.roles.find(x=>x.role==="vocals")!,e=r.frequencyPlan.nativeSelectedVocalFrequency!;
   const prepared=prepareWholeRoleSource(source.pcm,e.durationRatio,0);
   if(prepared.length!==v.preparedOutputFrames*2)return null;
   const quiet=renderQuietArrangement(prepared,e.sourceEvidence.vocalEndMs*e.durationRatio,r.quiet);
   if(!quiet||quiet.length!==r.quiet.durationFrames*2)return null;
   pcm=quiet;
   if(r.outro){
    const measured=measureSelectedVocalOutro({source:source.pcm,prepared,quiet:r.quiet,ratio:e.durationRatio,leadBpm:e.leadBpm});
    if(!measured||JSON.stringify(measured)!==JSON.stringify(r.outro))return null;
    const extended=appendSelectedVocalOutro(quiet,prepared,r.outro);
    if(!extended)return null;pcm=extended;
   }
  }
  if(pcm.length!==(c.role==="vocals"?r.previewFrames:r.frequencyPlan.durationFrames)*2)return null;
  return {...source,role:c.role,planFingerprint:r.planFingerprint,bankFingerprint:r.bankFingerprint,previewWavSha256:r.previewWavSha256,pcm};
 }catch{return null;}
}
/** Crop an already prepared exact role into its independently editable clip;
 * from/to are clip-local 44.1kHz frames. No new transformation or edge fade. */
export function cropSelectedVocalQuietReplayRole(receipt:SelectedVocalQuietReplayReceipt,clipId:string,rolePcm:SelectedVocalPreparedReplayRole,fromFrame=0,toFrame?:number):Float32Array|null{
 const r=parseSelectedVocalQuietReplayReceipt(receipt),c=r?.clips.find(c=>c.clipId===clipId),end=toFrame??c?.clipFrames;
 if(!r||!c||!rolePcm||rolePcm.role!==c.role||!matches(c,rolePcm)||
  rolePcm.planFingerprint!==r.planFingerprint||rolePcm.bankFingerprint!==r.bankFingerprint||rolePcm.previewWavSha256!==r.previewWavSha256||
  rolePcm.pcm.length!==(c.role==="vocals"?r.previewFrames:r.frequencyPlan.durationFrames)*2||
  typeof end!=="number"||!Number.isSafeInteger(end)||!Number.isSafeInteger(fromFrame)||fromFrame<0||end<=fromFrame||end>c.clipFrames)return null;
 const from=(c.timelineStartFrame+fromFrame)*2,to=(c.timelineStartFrame+end)*2;
 return to<=rolePcm.pcm.length?rolePcm.pcm.slice(from,to):null;
}
export function replaySelectedVocalQuietClip(receipt:SelectedVocalQuietReplayReceipt,clipId:string,source:SelectedVocalQuietReplaySource,fromFrame=0,toFrame?:number):Float32Array|null{
 const role=prepareSelectedVocalQuietReplayRole(receipt,source);
 return role?cropSelectedVocalQuietReplayRole(receipt,clipId,role,fromFrame,toFrame):null;
}
/** Proof only: preserve the existing route's two exact summation orders.
 * The quiet preview assigns sequential sum to Float32 then applies gain.
 * The outro instead adds grouped original backing to the unscaled extended
 * vocal before the final Float32 assignment. Both use pre-outro true peak.
 * No baked master is persisted and independently edited clips stay separate. */
export function renderSelectedVocalQuietReplayMaster(receipt:SelectedVocalQuietReplayReceipt,sources:readonly SelectedVocalQuietReplaySource[]):{pcm:Float32Array;masterGain:number}|null{
 const r=parseSelectedVocalQuietReplayReceipt(receipt);if(!r||sources.length!==4)return null;
 const byRole=new Map<NativeRole,Float32Array>();
 for(const source of sources){
  const p=prepareSelectedVocalQuietReplayRole(r,source);
  if(!p||byRole.has(p.role))return null;
  byRole.set(p.role,p.pcm);
 }
 const v=byRole.get("vocals"),d=byRole.get("drums"),b=byRole.get("bass"),o=byRole.get("other");
 if(!v||!d||!b||!o)return null;
 const base=new Float32Array(r.quiet.durationFrames*2);
 for(let i=0;i<base.length;i++)base[i]=v[i]!+d[i]!+b[i]!+o[i]!;
 const masterGain=Math.floor(Math.min(1,.95/10**(truePeakDb(base,SR)/20))*1e6)/1e6;
 if(!Number.isFinite(masterGain)||masterGain<=0||masterGain!==r.masterGain)return null;
 if(!r.outro){for(let i=0;i<base.length;i++)base[i]*=masterGain;return {pcm:base,masterGain};}
 const extended=v.slice();
 for(let i=0;i<extended.length;i++){
  const backing=i<base.length?d[i]!+b[i]!+o[i]!:0;
  extended[i]=(extended[i]!+backing)*masterGain;
 }
 if(truePeakDb(extended,SR)>20*Math.log10(.951))return null;
 return {pcm:extended,masterGain};
}
