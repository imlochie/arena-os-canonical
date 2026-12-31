import {parsePersistedClipTempoMap,type PersistedClipTempoMap} from "./local-tempo-map";
/** A prepared range's sample identity excludes timeline placement on purpose:
 * checking a draft offset must request the same parent audio and crop. */
export function preparedRangeSourceBinding(input:PersistedClipTempoMap):string|null{
 const m=parsePersistedClipTempoMap(input),p=m?.preparedRole;
 if(!m||!p)return null;
 if(p.keptReplay)return JSON.stringify(["kept-lead-range-v1",m.clipId,m.remixTrackId,m.stemAssetId,m.sourceAssetId,m.sourceChecksumSha256,m.stemChecksumSha256,m.sourceOffsetMs,m.durationMs,p.sourceFrames,p.clipFrames,p.pitchSemitones,p.keptReplay.receiptSha256]);
 if(p.selectedVocalQuietReplay)return JSON.stringify(["selected-vocal-quiet-range-v1",m.clipId,m.remixTrackId,m.stemAssetId,m.sourceAssetId,m.sourceChecksumSha256,m.stemChecksumSha256,m.sourceOffsetMs,m.durationMs,p.sourceFrames,p.clipFrames,p.pitchSemitones,p.selectedVocalQuietReplay.receiptSha256]);
 if(m.uniformStretchRatio===undefined)return null;
 return JSON.stringify(["prepared-range-v1",m.clipId,m.remixTrackId,m.stemAssetId,m.sourceAssetId,m.sourceChecksumSha256,m.stemChecksumSha256,m.sourceOffsetMs,m.durationMs,m.uniformStretchRatio,p.sourceFrames,p.preparedFrames,p.clipFrames,p.pitchSemitones,p.taper,p.renderMode??null,p.draftSlice?.startFrame??null,p.draftSlice?.parentClipFrames??null,...(p.nativeRepeatStartFrame!==undefined?["native-repeat",p.nativeRepeatStartFrame]:[]),...(p.warpPoints?[p.warpPoints]:[]),...(p.quietPhraseRotation?["quiet-phrase",p.quietPhraseRotation]:[]),...(p.structuralVocalOutroSha256?["structural-vocal-outro",p.structuralVocalOutroSha256]:[]),...(p.structuredBassPreparationSha256?["structured-bass-preparation",p.structuredBassPreparationSha256]:[])]);
}
export function preparedRangeBindingMatches(input:PersistedClipTempoMap,binding:string|null,expectedVersion:string|null,currentVersion:number):boolean{
 if(expectedVersion!==null&&(!/^\d+$/.test(expectedVersion)||Number(expectedVersion)!==currentVersion))return false;
 if(binding===null)return true; // historical direct range callers
 const actual=preparedRangeSourceBinding(input);
 return actual!==null&&actual===binding;
}
