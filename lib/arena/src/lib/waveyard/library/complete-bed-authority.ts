/** A whole-song key is not a valid proxy for an incomplete instrumental bed.
 * Standard's Other includes melodic material; Deep-six's Other is only one
 * of three melodic lanes. Never label a mixture of their roles a complete
 * donor's bed. This contract certifies selected source topology, not whether
 * a future cue is already audible or the rendered pitches are consonant. */
export type BedStem={id:string;stemType:string;engine?:string};
export type BedSelection={stemType:string;donorTrackId:string;donorAssetId:string|null;donorBank:readonly BedStem[]};
const CORE=["drums","bass","other"] as const;
const SIX=[...CORE,"guitar","piano"] as const;
export function completeBedRoles(stems:readonly BedStem[]):string[]|null{
  const roots=stems.filter(s=>s.stemType!=="mix-correction"&&!s.stemType.includes("/"));
  if(roots.some(s=>!s.id||!s.engine||s.engine==="passthrough-unseparated")
    ||new Set(roots.map(s=>s.id)).size!==roots.length
    ||new Set(roots.map(s=>s.stemType)).size!==roots.length)return null;
  const found=roots.filter(s=>s.stemType!=="vocals").map(s=>s.stemType);
  const required=found.length===SIX.length?SIX:CORE;
  return found.length===required.length&&required.every(r=>found.includes(r))?[...required]:null;
}
export function isInstrumentalSelection(stemType:string){
  return stemType!=="vocals"&&stemType!=="mix-correction"&&!stemType.includes("/");
}
export type BedAuthority={hasInstrumentalSwap:boolean;nativeComplete:boolean;donorTrackId:string|null;roles:string[];reason:"native"|"donor"|"partial-or-mixed"|"incomplete-native"|"unverified-donor-bank"};
export function resolveCompleteBedAuthority(
  nativeTrackId:string, nativeStems:readonly BedStem[], selections:readonly BedSelection[],
):BedAuthority{
  const roles=completeBedRoles(nativeStems);
  const instrumental=selections.filter(s=>isInstrumentalSelection(s.stemType));
  const hasInstrumentalSwap=instrumental.length>0;
  const base={hasInstrumentalSwap,nativeComplete:false,donorTrackId:null,roles:roles??[]};
  if(!roles)return {...base,reason:"incomplete-native"};
  if(!hasInstrumentalSwap)return {...base,nativeComplete:true,reason:"native"};
  if(instrumental.length!==roles.length||new Set(instrumental.map(s=>s.stemType)).size!==roles.length
    ||!roles.every(r=>instrumental.some(s=>s.stemType===r)))return {...base,reason:"partial-or-mixed"};
  const source=instrumental[0]?.donorTrackId;
  if(!source||source===nativeTrackId||instrumental.some(s=>s.donorTrackId!==source))
    return {...base,reason:"partial-or-mixed"};
  // Donor rows may include a saved alternate asset. Duplicate roles or a
  // bank whose active identities differ cannot prove one whole donor bank.
  let canonical:string|null=null;
  for(const s of instrumental){
    const donorRoles=completeBedRoles(s.donorBank);
    if(!donorRoles||donorRoles.length!==roles.length||!roles.every(r=>donorRoles.includes(r))
      ||!s.donorAssetId||!s.donorBank.some(x=>x.stemType===s.stemType&&x.id===s.donorAssetId))
      return {...base,reason:"unverified-donor-bank"};
    const identity=JSON.stringify(s.donorBank.filter(x=>isInstrumentalSelection(x.stemType))
      .map(x=>[x.stemType,x.id]).sort((a,b)=>a[0]!.localeCompare(b[0]!)));
    if(canonical!==null&&canonical!==identity)return {...base,reason:"unverified-donor-bank"};
    canonical=identity;
  }
  return {...base,donorTrackId:source,reason:"donor"};
}

/** Explicit Instruments GROUP is separate from a swap of Deep's Other
 * residual. A group route may have different numbers of source lanes; the
 * caller must support atomically muting all removed lanes and rendering all
 * donor lanes on one shared source clock. Never fall back to some of them. */
export type InstrumentGroupPlan =
  | {status:"ready"; removeNative:BedStem[]; addDonor:BedStem[]; preserveNative:BedStem[]; requiresLaneTopologyChange:boolean}
  | {status:"unavailable";reason:"incomplete-bank"|"shared-asset"|"source-identity-unverified"};
export function planCompleteInstrumentsGroup(
  nativeTrackId:string, nativeStems:readonly BedStem[],
  donorTrackId:string, donorStems:readonly BedStem[],
):InstrumentGroupPlan{
  if(!nativeTrackId||!donorTrackId||nativeTrackId===donorTrackId)return {status:"unavailable",reason:"source-identity-unverified"};
  const host=completeBedRoles(nativeStems), donor=completeBedRoles(donorStems);
  if(!host||!donor)return {status:"unavailable",reason:"incomplete-bank"};
  const melodic=(roles:readonly string[],bank:readonly BedStem[])=>
    roles.filter(r=>r!=="drums"&&r!=="bass").map(r=>bank.find(s=>s.stemType===r)!);
  const removeNative=melodic(host,nativeStems),addDonor=melodic(donor,donorStems);
  if(addDonor.some(s=>nativeStems.some(x=>x.id===s.id)))return {status:"unavailable",reason:"shared-asset"};
  const preserveNative=nativeStems.filter(s=>["vocals","drums","bass"].includes(s.stemType));
  if(preserveNative.length!==3)return {status:"unavailable",reason:"incomplete-bank"};
  return {status:"ready",removeNative,addDonor,preserveNative,
    requiresLaneTopologyChange:removeNative.length!==addDonor.length};
}

// Selected whole-bank topology is necessary, not sufficient for granting
// a single raw key across the whole arrangement. A delayed (or unknown)
// change leaves a different bed before its cue. Explicitly fitted melodic
// roles have passage-specific authority, even when their shift is zero.
// This static helper deliberately does not infer live audible state;
// a clock-aware caller may establish a narrower time-local reference.
export function canUseRawDonorBedKey(authority:BedAuthority, selections:readonly {
  stemType:string; donorTrackId:string; atSeconds:number; passageShift?:number|null;
}[]):boolean {
  if(authority.donorTrackId===null)return false;
  return authority.roles.every(role=>{
    const matching=selections.filter(s=>s.stemType===role&&s.donorTrackId===authority.donorTrackId);
    return matching.length===1&&matching[0]!.atSeconds===0
      &&(role==="drums"||matching[0]!.passageShift==null);
  });
}
