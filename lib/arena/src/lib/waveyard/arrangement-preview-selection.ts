import { effectiveMuted, type RemixTrackInput } from "./remix";
import { filterNativeResidualTracks, type NativeResidualAsset } from "./studio/native-residual-track";

export function selectArrangementPreviewTracks<T extends RemixTrackInput>(tracks: T[], assets: readonly NativeResidualAsset[] = [], automation: readonly unknown[] = []) {
  const anySolo = tracks.some((track) => track.solo);
  const audibleTracks = filterNativeResidualTracks(tracks, assets, automation).filter((track) => !effectiveMuted(track, anySolo));
  const assetIds = [...new Set(
    audibleTracks.flatMap((track) => track.clips.map((clip) => clip.stemAssetId)),
  )];
  return { audibleTracks, assetIds };
}
