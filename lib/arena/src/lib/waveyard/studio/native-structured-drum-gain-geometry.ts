import {DRUM_SOURCE_ATTACK_GAIN_MODE,drumSourceAttackGainAccepted,type DrumSourceAttackGainEvidence} from "./native-drum-source-attack-gain";
import {drumBandClockPreserved,type DrumBandClockReports} from "./drum-band-clock-geometry";
import {nativeRhythmTextureAccepted,type NativeRhythmTextureEvidence} from "./native-rhythm-texture-geometry";
import type {NativeRolePlacement} from "./native-lead-role-clock";
export type StructuredDrumGainProof={version:typeof DRUM_SOURCE_ATTACK_GAIN_MODE;sourceId:string;sourceChecksum:string;stemChecksum:string;levels:DrumSourceAttackGainEvidence;bands:NonNullable<DrumBandClockReports>;baselineTexture:NativeRhythmTextureEvidence;baselinePairedErrorMs:number[]};
const BANDS=["low","low-mid","mid","high"];
const count=(x:number)=>Number.isSafeInteger(x)&&x>=0;
const numeric=(x:number|null)=>x===null||Number.isFinite(x)&&x>=0;
function validBandReport(x:DrumBandClockReports){
 if(!Array.isArray(x)||x.length!==2)return false;
 for(const channel of x){
  if(!channel||!Array.isArray(channel.bandRows)||channel.bandRows.length!==4||!Array.isArray(channel.rapidRows)||BANDS.some(b=>channel.bandRows.filter(r=>r.band===b).length!==1))return false;
  for(const band of channel.bandRows){
   if(!Array.isArray(band.quarters)||band.quarters.length!==4)return false;
   for(const q of band.quarters){
    if(![q.source,q.beforeMatched,q.afterMatched,q.lostPreviouslyMatched].every(count)||q.beforeMatched>q.source||q.afterMatched>q.source||q.lostPreviouslyMatched>q.beforeMatched||
      ![q.beforeTimingP90Ms,q.afterTimingP90Ms,q.beforeTextureP10,q.afterTextureP10,q.beforeBandLevelErrorP90Db,q.afterBandLevelErrorP90Db].every(numeric))return false;
   }
  }
  for(const r of channel.rapidRows)if(![r.source,r.beforeMatched,r.afterMatched,r.lostPreviouslyMatched].every(count)||r.beforeMatched>r.source||r.afterMatched>r.source||r.lostPreviouslyMatched>r.beforeMatched||![r.beforeGapP90Ms,r.afterGapP90Ms].every(numeric))return false;
 }
 return drumBandClockPreserved(x);
}
/** The alternate rendering is only valid when the base arrangement and
 * the actual altered rhythmic group independently pass. The old mode and
 * receipts have no dependency on this additional proof. */
export function structuredDrumGainAccepted(proof:StructuredDrumGainProof|undefined,dr:NativeRolePlacement,texture:NativeRhythmTextureEvidence,pairedErrorMs:number[]){
 if(dr.renderMode!==DRUM_SOURCE_ATTACK_GAIN_MODE)return proof===undefined;
 if(!proof||proof.version!==DRUM_SOURCE_ATTACK_GAIN_MODE||proof.sourceId!==dr.sourceId||proof.sourceChecksum!==dr.sourceChecksumSha256||proof.stemChecksum!==dr.stemChecksumSha256||
  !drumSourceAttackGainAccepted(proof.levels)||proof.levels.sourceFrames!==dr.preparedSourceFrames||proof.levels.preparedFrames!==dr.preparedOutputFrames||proof.levels.ratio!==dr.durationRatio||
  !validBandReport(proof.bands)||!nativeRhythmTextureAccepted(proof.baselineTexture)||!nativeRhythmTextureAccepted(texture)||
  proof.baselineTexture.spanMs!==texture.spanMs||proof.baselineTexture.periodMs!==texture.periodMs||
  !Array.isArray(proof.baselinePairedErrorMs)||proof.baselinePairedErrorMs.length!==4||pairedErrorMs.length!==4)return false;
 if(proof.baselinePairedErrorMs.some((x,i)=>!Number.isFinite(x)||Math.abs(x)>35||!Number.isFinite(pairedErrorMs[i])||Math.abs(pairedErrorMs[i]!)>Math.min(35,Math.abs(x)+1)))return false;
 return texture.bands.every(b=>{const prev=proof.baselineTexture.bands.find(x=>x.band===b.band)!;return b.train>=prev.train-.02&&b.heldout>=prev.heldout-.02&&b.trainWindows>=prev.trainWindows&&b.heldoutWindows>=prev.heldoutWindows;});
}
