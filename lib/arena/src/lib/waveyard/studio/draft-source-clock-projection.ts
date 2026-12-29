import {clipTempoMapMatches,parsePersistedClipTempoMap,type ClipTempoMapIdentity,type PersistedClipTempoMap} from "./local-tempo-map";

type SourceClock = {
  sourceAssetId:string;stemAssetId:string;sourceChecksumSha256:string;stemChecksumSha256:string;
  evidenceChecksumSha256:string;sourceBeatMs:readonly number[];decodedStemFrames:number;
};

/** Project measured native clock anchors through the exact persisted edit.
 * This is a geometric prediction, NOT a measurement of rendered audio.
 * Caller must separately establish which source clock is musically relevant.
 * No inferred uniform tempo, extrapolation, repeat creation or rounding of
 * input evidence into new beats. Out-of-window native beats are omitted. */
export function projectDraftSourceClock(input:{
  identity:ClipTempoMapIdentity;map:PersistedClipTempoMap;clock:SourceClock;
}):{timelineBeatMs:number[];evidenceChecksumSha256:string;kind:"projected-source-clock"}|null {
  const {identity,clock}=input;
  const map=parsePersistedClipTempoMap(input.map);
  if(!map||map.preparedRole?.quietPhraseRotation||!clipTempoMapMatches(map,identity)||identity.stemDurationIsRounded||
    clock.sourceAssetId!==identity.sourceAssetId||clock.stemAssetId!==identity.stemAssetId||
    clock.sourceChecksumSha256!==identity.sourceChecksumSha256||
    clock.stemChecksumSha256!==identity.stemChecksumSha256||
    !/^[a-f0-9]{64}$/i.test(clock.evidenceChecksumSha256)||
    !Number.isSafeInteger(clock.decodedStemFrames)||clock.decodedStemFrames<=0||
    Math.abs(clock.decodedStemFrames/44.1-identity.stemDurationMs)>1e-6||
    clock.sourceBeatMs.length<2||clock.sourceBeatMs.length>10000||
    !clock.sourceBeatMs.every((t,i)=>Number.isFinite(t)&&t>=0&&t<identity.stemDurationMs&&
      (!i||t>clock.sourceBeatMs[i-1]!)))return null;
  const last=map.points.at(-1)!;
  if(map.sourceOffsetMs+last.sourceMs>identity.stemDurationMs+1e-6)return null;
  if(map.preparedRole&&map.preparedRole.sourceFrames!==clock.decodedStemFrames)return null;
  const origin=map.preparedRole?map.preparedRole.timelineStartFrame/44.1:map.timelineStartMs;
  const extent=map.preparedRole?map.preparedRole.clipFrames/44.1:last.outputMs;
  const sourceOrigin=map.sourceOffsetMs+(map.preparedRole?.nativeRepeatStartFrame!==undefined?map.preparedRole.nativeRepeatStartFrame/44.1:map.preparedRole?.draftSlice?(map.preparedRole.draftSlice.startFrame/44.1/map.uniformStretchRatio!):0);
  if(sourceOrigin+last.sourceMs>identity.stemDurationMs+1/44.1)return null;
  const projected:number[]=[];
  let j=1;
  for(const beat of clock.sourceBeatMs){
    const relative=beat-sourceOrigin;
    if(relative<0||relative>=last.sourceMs)continue;
    while(j<map.points.length-1&&map.points[j]!.sourceMs<relative)j++;
    const left=map.points[j-1]!,right=map.points[j]!;
    const output=map.uniformStretchRatio!==undefined?relative*map.uniformStretchRatio:
      left.outputMs+(relative-left.sourceMs)/(right.sourceMs-left.sourceMs)*(right.outputMs-left.outputMs);
    if(!Number.isFinite(output)||output<0||output>=extent)continue;
    projected.push(origin+output);
  }
  return projected.length>=2&&projected.every((t,i)=>!i||t>projected[i-1]!)?
    {timelineBeatMs:projected,evidenceChecksumSha256:clock.evidenceChecksumSha256,kind:"projected-source-clock"}:null;
}
