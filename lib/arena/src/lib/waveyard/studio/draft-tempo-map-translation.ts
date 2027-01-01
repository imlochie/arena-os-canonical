import {clipTempoMapMatches,parsePersistedClipTempoMap,type ClipTempoMapIdentity,type PersistedClipTempoMap} from "./local-tempo-map";

/** A user-approved pure translation is the only supported edit here.
 * Rebind position without changing the native source window, points,
 * prepared frames, pitch, rate, taper or rest geometry. Keep the exact
 * old/current identities as proof; never infer approval from a mismatch.
 * Generated arrangement automation must be handled by the caller. */
export function translateVerifiedClipTempoMap(input:{
 map:PersistedClipTempoMap;before:ClipTempoMapIdentity;after:ClipTempoMapIdentity;
 approvedTimelineDeltaMs:number;
 /** Explicit manual placement only for a prepared draft slice. */
 maximumApprovedMoveMs?:number;
}):PersistedClipTempoMap|null{
 const {map,before,after,approvedTimelineDeltaMs:delta}=input;
 const maximum=input.maximumApprovedMoveMs??150;
 if(!Number.isSafeInteger(maximum)||maximum<10||maximum>5000||maximum>150&&!map.preparedRole?.draftSlice||
    !Number.isSafeInteger(delta)||Math.abs(delta)>maximum||!clipTempoMapMatches(map,before)||
    after.timelineStartMs!==before.timelineStartMs+delta||after.timelineStartMs<0||
    after.clipId!==before.clipId||after.remixTrackId!==before.remixTrackId||
    after.stemAssetId!==before.stemAssetId||after.sourceAssetId!==before.sourceAssetId||
    after.sourceChecksumSha256!==before.sourceChecksumSha256||after.stemChecksumSha256!==before.stemChecksumSha256||
    after.sourceOffsetMs!==before.sourceOffsetMs||after.durationMs!==before.durationMs||
    after.sessionTempoBpm!==before.sessionTempoBpm||after.stemDurationMs!==before.stemDurationMs||
    after.stemDurationIsRounded!==before.stemDurationIsRounded)return null;
 const preparedRole=map.preparedRole?{...map.preparedRole,timelineStartFrame:map.preparedRole.timelineStartFrame+Math.round(delta*44.1)}:undefined;
 const translated=parsePersistedClipTempoMap({...map,timelineStartMs:after.timelineStartMs,...(preparedRole?{preparedRole}:{})});
 return translated&&clipTempoMapMatches(translated,after)?translated:null;
}

/** The initial comparison window must actually reach the selected vocal in
 * both placements. A scheduler starting a backing-only cue is insufficient.
 * Preserve the user's saved loop; abstain if its end excludes either voice. */
export function checkedVocalComparisonWindow(cueMs:number,original:{start:number;end:number},candidate:{start:number;end:number},loopStartMs:number,loopEndMs:number|null):boolean{
 if(!Number.isSafeInteger(cueMs)||cueMs<0||!Number.isFinite(loopStartMs)||loopStartMs<0||
  ![original.start,original.end,candidate.start,candidate.end].every(Number.isSafeInteger)||
  original.start<0||candidate.start<0||original.end<=original.start||candidate.end<=candidate.start)return false;
 const cue=Math.round(cueMs*44.1);
 if(cue>=Math.min(original.end,candidate.end))return false;
 if(loopEndMs===null)return true;
 if(!Number.isFinite(loopEndMs)||loopEndMs<=loopStartMs||cueMs>=loopEndMs)return false;
 const end=Math.round(loopEndMs*44.1);
 return Math.max(cue,original.start)<Math.min(end,original.end)&&Math.max(cue,candidate.start)<Math.min(end,candidate.end);
}
