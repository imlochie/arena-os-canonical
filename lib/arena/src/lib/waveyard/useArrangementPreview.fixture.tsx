import React, { useState } from "react";
import { createRoot } from "react-dom/client";

import {
  ARRANGEMENT_PREVIEW_DECODE_HEADROOM_FACTOR,
  ARRANGEMENT_PREVIEW_MAX_STREAM_ASSET_BYTES,
  ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES,
  ARRANGEMENT_PREVIEW_STREAM_OVERHEAD_BYTES,
  ARRANGEMENT_PREVIEW_STREAM_WINDOW_MS,
} from "./arrangement-preview-memory";
import { useArrangementPreview } from "./useArrangementPreview";
import { makeInstantMixContract } from "./studio/instant-mix-contract";

function asset(
  id: string,
  durationSeconds: number,
  fileSizeBytes = 1_000_000,
  channels = 2,
  codec = "pcm_s16le",
) {
  return { id, durationSeconds, sampleRate: 44_100, channels, fileSizeBytes, codec };
}

function stateFor(
  assetIds: string[],
  previewAssets: ReturnType<typeof asset>[],
  mutedAssetIds: string[] = [],
  clipDurationMs = 8_000,
  sourceOffsetsMs: number[] = [],
  fadeInMs = 0,
  fadeOutMs = 0,
) {
  return {
    masterVolume: 1,
    loopStartMs: 0,
    loopEndMs: null,
    tracks: assetIds.map((assetId, index) => ({
      id: `fixture-track-${assetId}`,
      stemAssetId: assetId,
      name: assetId,
      sortOrder: index,
      volume: 1,
      pan: 0,
      muted: mutedAssetIds.includes(assetId),
      solo: false,
      clips: [{
        id: `fixture-clip-${assetId}`,
        stemAssetId: assetId,
        timelineStartMs: 0,
        // Web Audio decodes the full source even when the clip uses only part.
        durationMs: clipDurationMs,
        sourceOffsetMs: sourceOffsetsMs[index] ?? 0,
        gain: 1,
        fadeInMs,
        fadeOutMs,
        fadeShape: "linear",
        tempoSyncEnabled: false,
        keySyncEnabled: false,
        beatSnapEnabled: false,
      }],
    })),
    previewAssets,
  };
}

type PreviewScenarioName = "instantMix" | "normal" | "long" | "longEncoded" | "oversized" | "many" | "muted" | "switchA" | "switchB";
type PreviewInput = Parameters<ReturnType<typeof useArrangementPreview>["play"]>[0];

declare global {
  interface Window {
    __previewFixtureConfig?: {
      longAudioSeconds: number;
      longAudioFileSizeBytes: number;
      oversizedAudioFileSizeBytes: number;
    };
    __previewMemoryBudget?: {
      limitBytes: number;
      decodeHeadroomFactor: number;
    };
  }
}

const longAudioConfig = window.__previewFixtureConfig ?? {
  longAudioSeconds: 240,
  longAudioFileSizeBytes: 4_000_000,
  oversizedAudioFileSizeBytes: ARRANGEMENT_PREVIEW_MAX_STREAM_ASSET_BYTES + 1,
};

const instantState=stateFor(["fixture-stem","preview-switch-a"],[asset("fixture-stem",8,705_644),asset("preview-switch-a",8,705_644)]);
const instantDepth=new Float32Array(Math.ceil(8*44100/44));
instantDepth.fill(1,Math.floor(2*44100/44),Math.floor(5*44100/44));
instantState.tracks[0]!.volume=.7;
instantState.tracks[1]!.clips[0]!.gain=.5;
const previewScenarios: Record<PreviewScenarioName, PreviewInput> = {
  instantMix:{...instantState,instantMixContract:makeInstantMixContract({hop:44,depth:instantDepth},44100,8*44100,.28,["fixture-track-preview-switch-a"]),
    automation:[{remixTrackId:"fixture-track-preview-switch-a",parameter:"volume",points:[{timelineMs:0,value:.8},{timelineMs:8000,value:.4}]}]},
  normal: stateFor(["fixture-stem"], [asset("fixture-stem", 8, 705_644)]),
  long: stateFor(
    ["preview-long"],
    [asset("preview-long", 300, 44 + 300 * 44_100 * 2 * 2)],
    [],
    30_000,
  ),
  longEncoded: stateFor(
    ["preview-long-encoded"],
    [asset("preview-long-encoded", longAudioConfig.longAudioSeconds, longAudioConfig.longAudioFileSizeBytes, 2, "mp3")],
    [],
    longAudioConfig.longAudioSeconds * 1_000,
  ),
  oversized: stateFor(
    ["preview-oversized"],
    [asset("preview-oversized", 3_600, longAudioConfig.oversizedAudioFileSizeBytes, 2, "mp3")],
    [],
    3_600_000,
  ),
  many: stateFor(
    ["preview-many-vocals", "preview-many-bass", "preview-many-drums", "preview-many-melody"],
    ["vocals", "bass", "drums", "melody"].map((stem) =>
      asset(`preview-many-${stem}`, 80, 44 + 80 * 44_100 * 2 * 2)),
    [],
    15_000,
    [0, 1_000, 2_000, 3_000],
    500,
    5_000,
  ),
  muted: stateFor(
    ["preview-muted-vocals", "preview-muted-bass", "preview-muted-drums", "preview-muted-melody"],
    ["vocals", "bass", "drums", "melody"].map((stem) => asset(`preview-muted-${stem}`, 80)),
    ["preview-muted-bass", "preview-muted-drums", "preview-muted-melody"],
  ),
  switchA: stateFor(["preview-switch-a"], [asset("preview-switch-a", 8, 705_644)]),
  switchB: stateFor(["preview-switch-b"], [asset("preview-switch-b", 8, 705_644)]),
};

declare global {
  interface Window {
    preview: ReturnType<typeof useArrangementPreview>;
    previewPosition: number;
    playPreview: () => void;
    playPreviewScenario: (scenario: PreviewScenarioName) => Promise<void>;
  }
}

function Fixture() {
  const [position, setPosition] = useState(0);
  const preview = useArrangementPreview(setPosition);
  Object.assign(window, {
    preview,
    previewPosition: position,
    __previewMemoryBudget: {
      limitBytes: ARRANGEMENT_PREVIEW_MEMORY_LIMIT_BYTES,
      decodeHeadroomFactor: ARRANGEMENT_PREVIEW_DECODE_HEADROOM_FACTOR,
      maxStreamAssetBytes: ARRANGEMENT_PREVIEW_MAX_STREAM_ASSET_BYTES,
      streamWindowMs: ARRANGEMENT_PREVIEW_STREAM_WINDOW_MS,
      streamElementOverheadBytes: ARRANGEMENT_PREVIEW_STREAM_OVERHEAD_BYTES,
    },
    playPreview: () => void preview.play(previewScenarios.normal, position),
    playPreviewScenario: (scenario: keyof typeof previewScenarios) =>
      preview.play(previewScenarios[scenario], 0),
  });

  return (
    <main>
      <button onClick={() => void preview.play(previewScenarios.normal, position)}>Play preview</button>
      <button onClick={() => void preview.play(previewScenarios.instantMix, 0)}>Play Instant mix</button>
      <button onClick={() => void preview.play(previewScenarios.long, 0)}>Play long preview</button>
      <button onClick={() => void preview.play(previewScenarios.longEncoded, 0)}>Play realistic long encoded preview</button>
      <button onClick={() => void preview.play(previewScenarios.oversized, 0)}>Reject oversized encoded preview</button>
      <button onClick={() => void preview.play(previewScenarios.many, 0)}>Play many-stem preview</button>
      <button onClick={() => void preview.play(previewScenarios.muted, 0)}>Play muted arrangement</button>
      <button onClick={() => void preview.play(previewScenarios.switchA, 0)}>Play switch arrangement A</button>
      <button onClick={() => void preview.play(previewScenarios.switchB, 0)}>Play switch arrangement B</button>
      <button onClick={preview.pause}>Pause preview</button>
      <button onClick={preview.stop}>Stop preview</button>
      <output data-testid="playing">{String(preview.playing)}</output>
      <output data-testid="pending">{String(preview.pending)}</output>
      <output data-testid="position">{position}</output>
      <output data-testid="error">{preview.error}</output>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Fixture />);
