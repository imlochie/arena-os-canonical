import {validateNativeDeepPhysicalRate,type NativeDeepPhysicalRate} from "./native-deep-physical-rate";
import type {NativeRoleClock} from "./native-lead-role-clock";
import type {MashupSourceProfile} from "./mashup";

/** Frequency-only proof from the original recordings and complete isolated
 * drums. Clocks remain request-local; only the portable rate witness enters
 * the accepted plan and preview fingerprint. */
export type OrdinaryDeepPhysicalRateDecision={
  proof:NativeDeepPhysicalRate;
  lead:NativeRoleClock;
  donor:NativeRoleClock;
};
const sameFamily=(a:number,b:number)=>[.25,.5,1,2,4].some(f=>Math.abs(a/b/f-1)<=.025);
const bound=(profile:MashupSourceProfile,clock:NativeRoleClock)=>
  profile.sourceAssetId===clock.sourceId&&profile.sourceChecksumSha256===clock.sourceChecksumSha256&&
  Math.abs(profile.durationMs-clock.frames/44.1)<=1&&profile.tempoEvidenceScope!=="retained-backing";

/** Initially authorize only a rejected donor family over an intact,
 * corroborated backing family. Never replace the backing's real clock
 * or promote a measured high subdivision to bar/downbeat evidence. */
export function acceptedOrdinaryDeepPhysicalRate(
  decision:OrdinaryDeepPhysicalRateDecision|undefined,
  voice:MashupSourceProfile,bed:MashupSourceProfile,
  legacyRatio:number,donorBpm:number,masterBpm:number,
):NativeDeepPhysicalRate|null{
  if(!decision||!Number.isFinite(legacyRatio)||legacyRatio<=0)return null;
  const {proof,lead,donor}=decision;
  if(proof.lead.selectedFamily!=="same-octave"||proof.donor.selectedFamily!=="unsupported-three-to-two"||
    !bound(voice,donor)||!bound(bed,lead)||!sameFamily(masterBpm,lead.bpm)||!sameFamily(donorBpm,donor.bpm)||
    Math.abs(Math.log(legacyRatio/proof.previousRatio))>.01||
    donor.stemChecksums.drums!==proof.donor.drumChecksumSha256||
    !validateNativeDeepPhysicalRate(proof,lead,donor,proof.previousRatio))return null;
  return proof;
}
