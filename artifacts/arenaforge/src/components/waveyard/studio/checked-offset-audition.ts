import {parsePersistedClipTempoMap,type PersistedClipTempoMap} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import {translateVerifiedClipTempoMap,checkedVocalComparisonWindow} from "@workspace/arena/lib/waveyard/studio/draft-tempo-map-translation";
import {parseInstantMixContract} from "@workspace/arena/lib/waveyard/studio/instant-mix-contract";
import type {Remix} from "./types";

export type CheckedOffsetProposal={fingerprint:string;expectedVersion:number;clipId:string;oldStartMs:number;newStartMs:number;durationMs:number;timelineDeltaMs:number;previewLocalTempoMap?:PersistedClipTempoMap;edgeContextWarning?:"nearby-vocal-activity"|"context-unverified"};

/** Build only a transient preview state. The server's checked move is compared
 * to a fresh local translation of the exact saved map. Never update the
 * actual arrangement or its revision, and never fetch a new prepared source. */
export function checkedOffsetAudition(state:Remix,proposal:CheckedOffsetProposal,mode:"original"|"offset",cueMs?:number):Remix|null{
 if(state.version!==proposal.expectedVersion||! /^[a-f0-9]{64}$/.test(proposal.fingerprint)||
 !Number.isSafeInteger(proposal.timelineDeltaMs)||Math.abs(proposal.timelineDeltaMs)<10||
 proposal.newStartMs!==proposal.oldStartMs+proposal.timelineDeltaMs||state.automation.length)return null;
 if(state.instantMixContract&&parseInstantMixContract(state.instantMixContract)?.contract.duckDepth!==0)return null;
 const hits=state.tracks.flatMap(track=>track.clips.filter(c=>c.id===proposal.clipId).map(clip=>({track,clip})));
 if(hits.length!==1)return null;
 const {track,clip}=hits[0]!,map=parsePersistedClipTempoMap(clip.localTempoMap),preview=parsePersistedClipTempoMap(proposal.previewLocalTempoMap);
 if(!map?.preparedRole||!preview?.preparedRole||clip.timelineStartMs!==proposal.oldStartMs||clip.durationMs!==proposal.durationMs||
  map.clipId!==clip.id||map.stemAssetId!==clip.stemAssetId||map.remixTrackId!==track.id||clip.pitchShiftSemitones!==map.preparedRole.pitchSemitones||!clip.tempoSyncEnabled||clip.sourceRate!=null)return null;
 const before={clipId:proposal.clipId,remixTrackId:track.id,stemAssetId:clip.stemAssetId,sourceAssetId:map.sourceAssetId,sourceChecksumSha256:map.sourceChecksumSha256,stemChecksumSha256:map.stemChecksumSha256,
  timelineStartMs:clip.timelineStartMs,durationMs:clip.durationMs,sourceOffsetMs:clip.sourceOffsetMs,sessionTempoBpm:state.tempoBpm,stemDurationMs:map.preparedRole.sourceFrames/44.1,stemDurationIsRounded:false};
 const translated=translateVerifiedClipTempoMap({map,before,after:{...before,timelineStartMs:proposal.newStartMs},approvedTimelineDeltaMs:proposal.timelineDeltaMs,maximumApprovedMoveMs:map.preparedRole.draftSlice?5000:150});
 if(!translated||JSON.stringify(translated)!==JSON.stringify(preview))return null;
 if(cueMs!==undefined){
  const a=map.preparedRole,b=translated.preparedRole;
  if(!b||!checkedVocalComparisonWindow(cueMs,{start:a.timelineStartFrame,end:a.timelineStartFrame+a.clipFrames},{start:b.timelineStartFrame,end:b.timelineStartFrame+b.clipFrames},state.loopStartMs,state.loopEndMs)||
   track.muted||track.volume<=0||clip.gain<=0||state.masterVolume<=0||state.tracks.some(t=>t.solo)&&!track.solo)return null;
 }

 if(mode==="original")return state;
 return {...state,tracks:state.tracks.map(t=>t.id!==track.id?t:{...t,clips:t.clips.map(c=>c.id!==clip.id?c:{...c,timelineStartMs:proposal.newStartMs,localTempoMap:translated})})};
}
