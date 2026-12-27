import {resolveSessionKeyMatch, type SessionKeyMode} from "./session-key-matching";

/** New candidate: receiving lead is already in its audible key. A donor's
 * correction is relative to the donor's original samples, not the deck's
 * already-transposed output. Never add or subtract the deck transform here. */
export type DonorPitchDecision = {
  semitones: number;
  basis: "native-percussion"|"native-bed"|"native-key-mode"|"native-unknown"|"saved-fit"|"key-match"|"invalid-fit";
};
export function absoluteDonorPitch(input:{
  mode:SessionKeyMode;
  audibleReferenceKey:unknown;
  donorKey:unknown;
  confidentKeyEvidence:boolean;
  nativeBedRole:boolean;
  stemType:string;
  savedPassageShift:number|null;
  useSavedPassageShift:boolean;
}):DonorPitchDecision {
  // A percussion lane must not acquire a melodic transformation.
  if(input.stemType==="drums"||input.stemType==="percussion")return {semitones:0,basis:"native-percussion"};
  // A verified fitted passage is explicit geometry; the existing caller owns
  // whether key-mode changes retain that fit. No implicit policy switch here.
  if(input.savedPassageShift!==null&&input.useSavedPassageShift) {
    if(!Number.isInteger(input.savedPassageShift)||Math.abs(input.savedPassageShift)>4)
      return {semitones:0,basis:"invalid-fit"};
    return {semitones:input.savedPassageShift,basis:"saved-fit"};
  }
  if(input.nativeBedRole)return {semitones:0,basis:"native-bed"};
  if(input.mode==="off"||input.mode==="preserve")return {semitones:0,basis:"native-key-mode"};
  if(!input.confidentKeyEvidence)return {semitones:0,basis:"native-unknown"};
  const match=resolveSessionKeyMatch(input.mode,input.audibleReferenceKey,input.donorKey);
  if(match.semitones===null)return {semitones:0,basis:"native-unknown"};
  return {semitones:match.semitones,basis:"key-match"};
}

// A deck pitch transform affects the original samples, not an independently
// fitted donor bed. Determine a queued deck's eligibility from its selections
// before calculating any deck shift (not from nextSwapSetup, which itself
// consumes that shift). Unknown/child backing selections also abstain.
export function queuedNativeDeckKeyAvailable(
  sessionTrackId:string|null,
  swaps:readonly {id:string;sessionTrackId:string;stemType:string}[],
  cancelled:ReadonlySet<string>,
):boolean {
  if(!sessionTrackId)return false;
  return !swaps.some(s=>s.sessionTrackId===sessionTrackId&&!cancelled.has(s.id)
    &&s.stemType!=="vocals");
}
export function resolveQueuedNativeDeckKeyMatch(
  mode:SessionKeyMode,leadKey:unknown,nativeNextKey:unknown,nativeDeckEligible:boolean,
) {
  if(!nativeDeckEligible) {
    if(mode==="off"||mode==="preserve")
      return {...resolveSessionKeyMatch(mode,leadKey,null), reason:"Queued backing retains its independent fits."};
    return {semitones:null,sourceKey:null,targetKey:null,
      reason:"The queued backing has independent stem choices; no automatic whole-deck pitch shift was applied."} as const;
  }
  return resolveSessionKeyMatch(mode,leadKey,nativeNextKey);
}

// The queued deck actually receives zero through the transport when a
// changed backing blocks auto-match. Do not persist a new "matched" shift,
// but clear an obsolete saved auto-match for that same queued source so
// promotion/reopen cannot resurrect it. Unknown key on an otherwise native
// deck retains the legacy persistence behavior. Per-stem fits are separate.
export function queuedDeckShiftToPersist(
  matchedShift:number|null,nativeDeckEligible:boolean,oldShift:number|null,
):number|null {
  if(matchedShift!==null)return matchedShift;
  if(!nativeDeckEligible&&oldShift!==null&&oldShift!==0)return 0;
  return null;
}
