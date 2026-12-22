"use client";

import { useMemo, useState } from "react";
import type { RemixClipInput } from "@workspace/arena/lib/waveyard/remix";
import {
  moveVocalPhrase,
  sourceBeatToTimelineMs,
  vocalPhrasesOnClip,
  type DetectedVocalPhrase,
  type MappedVocalPhrase,
} from "@workspace/arena/lib/waveyard/studio/phrase-editing";
import type { Remix } from "./types";

export type LeadGridCandidate = {
  trackId: string;
  name: string;
  beatGridMs: number[];
  downbeatGridMs: number[] | null;
  sourceBpm: number | null;
  clips: RemixClipInput[];
};

function rateFor(clip: RemixClipInput, tempoBpm: number, sourceBpm: number | null) {
  if (clip.sourceRate && Number.isFinite(clip.sourceRate) && clip.sourceRate > 0) return clip.sourceRate;
  if (clip.localTempoMap) return 1;
  return clip.tempoSyncEnabled && sourceBpm && sourceBpm > 0
    ? tempoBpm / sourceBpm
    : 1;
}

function gridOnTimeline(candidate: LeadGridCandidate | undefined, tempoBpm: number) {
  if (!candidate) return { beats: [] as number[], bars: [] as number[] };
  const mapGrid = (sourceGrid: number[]) => [...new Set(candidate.clips.flatMap((clip) =>
    sourceGrid.flatMap((beat) => {
      const timeline = sourceBeatToTimelineMs(clip, beat, rateFor(clip, tempoBpm, candidate.sourceBpm));
      return timeline === null ? [] : [Math.round(timeline)];
    }),
  ))].sort((a, b) => a - b);
  return {
    beats: mapGrid(candidate.beatGridMs),
    bars: candidate.downbeatGridMs ? mapGrid(candidate.downbeatGridMs) : [],
  };
}

function nearestIndex(grid: number[], value: number) {
  let selected = -1;
  let distance = Number.POSITIVE_INFINITY;
  grid.forEach((entry, index) => {
    const nextDistance = Math.abs(entry - value);
    if (nextDistance < distance) {
      selected = index;
      distance = nextDistance;
    }
  });
  return selected;
}

function withMovedPhrase(
  remix: Remix,
  trackId: string,
  clip: RemixClipInput & { id: string },
  phrase: MappedVocalPhrase,
  deltaMs: number,
  mode: "move" | "layer",
): { state: Remix; phraseClipId: string; layerTrackId: string } | null {
  const layerId = mode === "layer" ? crypto.randomUUID() : trackId;
  const slices = moveVocalPhrase(
    clip,
    layerId,
    phrase,
    deltaMs,
    () => crypto.randomUUID(),
  );
  if (!slices) return null;
  if (mode === "move") {
    return {
      state: {
        ...remix,
        tracks: remix.tracks.map((track) => track.id !== trackId ? track : {
        ...track,
        clips: track.clips.flatMap((candidate) => candidate.id === clip.id
          ? slices.map((slice) => slice.clip)
          : [candidate]),
        }),
      },
      phraseClipId: slices.find((slice) => slice.phrase)!.clip.id!,
      layerTrackId: trackId,
    };
  }
  const phraseClip = slices.find((slice) => slice.phrase)?.clip;
  if (!phraseClip) return null;
  const sourceTrack = remix.tracks.find((track) => track.id === trackId);
  if (!sourceTrack) return null;
  return {
    state: {
      ...remix,
      tracks: [...remix.tracks, {
      ...sourceTrack,
      id: layerId,
      name: `${sourceTrack.name} phrase layer`,
      volume: sourceTrack.volume,
      pan: sourceTrack.pan,
      muted: false,
      solo: false,
      clips: [phraseClip],
      }],
    },
    phraseClipId: phraseClip.id!,
    layerTrackId: layerId,
  };
}

export function VocalPhraseEditor({
  remix,
  trackId,
  clip,
  trackClips,
  phrases,
  leadGrids,
  sourceBpm,
  onPreview,
  onStop,
  onSave,
  onExportWav,
}: {
  remix: Remix;
  trackId: string;
  clip: RemixClipInput & { id: string };
  trackClips: RemixClipInput[];
  phrases: DetectedVocalPhrase[];
  leadGrids: LeadGridCandidate[];
  sourceBpm: number | null;
  onPreview: (state: Remix, startMs: number, endMs: number) => void;
  onStop: () => void;
  onSave: (state: Remix, mode: "move" | "layer", sourceTrackId: string, phraseClipId: string) => Promise<string | null>;
  onExportWav: () => Promise<{ url: string | null; error: string | null }>;
}) {
  const fittedRate = rateFor(clip, remix.tempoBpm, sourceBpm);
  const mappedPhrases = useMemo(() => vocalPhrasesOnClip(clip, phrases, fittedRate), [clip, phrases, fittedRate]);
  const mappedTrackPhrases = useMemo(() => {
    const byPhrase = new Map<string, MappedVocalPhrase>();
    for (const candidate of trackClips) {
      const rate = rateFor(candidate, remix.tempoBpm, sourceBpm);
      for (const mapped of vocalPhrasesOnClip(candidate, phrases, rate)) {
        if (!byPhrase.has(mapped.id)) byPhrase.set(mapped.id, mapped);
      }
    }
    return [...byPhrase.values()].sort((a, b) => a.timelineStartMs - b.timelineStartMs);
  }, [phrases, remix.tempoBpm, sourceBpm, trackClips]);
  const [phraseId, setPhraseId] = useState(mappedPhrases[0]?.id ?? "");
  const [leadTrackId, setLeadTrackId] = useState(leadGrids[0]?.trackId ?? "");
  const [mode, setMode] = useState<"move" | "layer">("move");
  const [deltaMs, setDeltaMs] = useState(0);
  const [gapMs, setGapMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const phrase = mappedPhrases.find((candidate) => candidate.id === phraseId) ?? mappedPhrases[0];
  const leadGrid = gridOnTimeline(leadGrids.find((candidate) => candidate.trackId === leadTrackId), remix.tempoBpm);
  const selectedStart = phrase ? phrase.timelineStartMs + deltaMs : 0;
  const selectedEnd = phrase ? phrase.timelineEndMs + deltaMs : 0;
  const windowStart = Math.max(0, Math.floor((phrase ? Math.min(phrase.timelineStartMs, selectedStart) : selectedStart) - 250));
  const windowEnd = Math.max(windowStart + 100, Math.ceil((phrase ? Math.max(phrase.timelineEndMs, selectedEnd) : selectedEnd) + 250));
  const nearestBeatIndex = nearestIndex(leadGrid.beats, selectedStart);
  const nearestBarIndex = nearestIndex(leadGrid.bars, selectedStart);
  const nearbyGridMarkers = [
    ...leadGrid.beats
      .filter((beat) => Math.abs(beat - selectedStart) <= 2_000)
      .map((beat) => ({ position: beat, label: `Beat ${leadGrid.beats.indexOf(beat) + 1}`, bar: false })),
    ...leadGrid.bars
      .filter((bar) => Math.abs(bar - selectedStart) <= 2_000)
      .map((bar) => ({ position: bar, label: `Bar ${leadGrid.bars.indexOf(bar) + 1}`, bar: true })),
  ].sort((a, b) => a.position - b.position);
  const previousPhrase = phrase
    ? mappedTrackPhrases.filter((candidate) => candidate.id !== phrase.id && candidate.timelineEndMs <= phrase.timelineStartMs)
      .at(-1)
    : undefined;
  const currentGapMs = previousPhrase && phrase
    ? Math.round(phrase.timelineStartMs - previousPhrase.timelineEndMs)
    : null;
  const timingMaps = (state: Remix) => state.tracks.flatMap((track) => track.clips.flatMap((candidate) =>
    candidate.localTempoMap ? [candidate.localTempoMap] : [],
  ));
  const previewState = phrase
    ? withMovedPhrase(remix, trackId, clip, phrase, deltaMs, mode)
    : null;
  const compare = (state: Remix) => {
    setMessage("");
    onPreview(state, windowStart, windowEnd);
  };
  const setGridNudge = (grid: number[], count: number) => {
    if (!phrase || grid.length < 2) return;
    const index = nearestIndex(grid, phrase.timelineStartMs + deltaMs);
    const target = grid[index + count];
    if (index < 0 || target === undefined) {
      setMessage("There is no measured grid point in that direction.");
      return;
    }
    setDeltaMs(Math.round(target - phrase.timelineStartMs));
  };
  const save = async () => {
    if (!previewState || !phrase || !clip.id) return;
    setBusy(true);
    setMessage("");
    const error = await onSave(previewState.state, mode, trackId, previewState.phraseClipId);
    setBusy(false);
    setMessage(error ?? "Phrase edit saved. Reopen the arrangement to verify the stored map.");
    if (!error) setDeltaMs(0);
  };
  const exportSavedVersion = async () => {
    setExporting(true);
    setMessage("");
    setExportUrl(null);
    const result = await onExportWav();
    setExporting(false);
    if (result.error) setMessage(result.error);
    else if (result.url) {
      setExportUrl(result.url);
      setMessage("WAV rendered from the latest saved Studio version.");
    }
  };
  if (phrases.length === 0 || mappedPhrases.length === 0) {
    return <fieldset className="phrase-editor"><legend>Vocal phrase editing</legend>
      <p>No analyzed vocal phrase falls inside this clip&apos;s current source window. The editor will not invent phrase boundaries.</p>
    </fieldset>;
  }
  return <fieldset className="phrase-editor" aria-label="Vocal phrase editing">
    <legend>Vocal phrase editing</legend>
    <p>Phrase boundaries come from the source vocal analysis, not lyric recognition. Each edit keeps this clip&apos;s stem, source range, pitch, gain and fitted timing map.</p>
    <label>Detected phrase
      <select aria-label="Selected vocal phrase" value={phrase?.id ?? ""} onChange={(event) => {
        setPhraseId(event.target.value);
        setDeltaMs(0);
        setGapMs(null);
        setMessage("");
      }}>
        {mappedPhrases.map((item, index) => <option key={item.id} value={item.id}>
          Phrase {index + 1} · source {Math.round(item.sourceStartMs)}–{Math.round(item.sourceEndMs)} ms · {Math.round(item.timelineStartMs)} ms on lead
        </option>)}
      </select>
    </label>
    {phrase && <dl className="phrase-evidence">
      <dt>Original source</dt><dd>{Math.round(phrase.sourceStartMs)}–{Math.round(phrase.sourceEndMs)} ms</dd>
      <dt>Lead timeline</dt><dd>{Math.round(phrase.timelineStartMs)}–{Math.round(phrase.timelineEndMs)} ms</dd>
      <dt>Fitted transform</dt><dd>{clip.localTempoMap ? "saved piecewise timing map" : `${fittedRate.toFixed(5)}× source rate`} · {clip.pitchShiftSemitones ?? 0} st · {clip.gain.toFixed(2)}×</dd>
      <dt>Phrase confidence</dt><dd>{phrase.confidence.toFixed(2)}</dd>
    </dl>}
    <label>Lead beat/bar clock
      <select aria-label="Lead beat grid" value={leadTrackId} onChange={(event) => setLeadTrackId(event.target.value)}>
        {leadGrids.map((candidate) => <option key={candidate.trackId} value={candidate.trackId}>{candidate.name}</option>)}
      </select>
    </label>
    <p className="phrase-grid-readout">
      {nearestBeatIndex < 0 ? "No measured lead beat falls near this phrase."
        : `Nearest lead beat ${nearestBeatIndex + 1} · ${leadGrid.beats[nearestBeatIndex]} ms`}
      {nearestBarIndex >= 0 ? ` · Bar ${nearestBarIndex + 1} downbeat · ${leadGrid.bars[nearestBarIndex]} ms`
        : " · No reliable measured downbeat grid; bar nudges are disabled."}
    </p>
    {nearbyGridMarkers.length > 0 && <div className="phrase-grid-ruler" aria-label="Measured lead beat and bar grid">
      {nearbyGridMarkers.map((marker) => <span className={marker.bar ? "is-bar" : ""} key={`${marker.label}:${marker.position}`}>
        <i />{marker.label} · {marker.position} ms
      </span>)}
    </div>}
    <div className="phrase-edit-row">
      <span>Move phrase only</span>
      <button className="button secondary" disabled={nearestBeatIndex <= 0} onClick={() => setGridNudge(leadGrid.beats, -1)}>− 1 beat</button>
      <button className="button secondary" disabled={nearestBeatIndex < 0 || nearestBeatIndex >= leadGrid.beats.length - 1} onClick={() => setGridNudge(leadGrid.beats, 1)}>+ 1 beat</button>
      <button className="button secondary" disabled={nearestBarIndex <= 0} onClick={() => setGridNudge(leadGrid.bars, -1)}>− 1 bar</button>
      <button className="button secondary" disabled={nearestBarIndex < 0 || nearestBarIndex >= leadGrid.bars.length - 1} onClick={() => setGridNudge(leadGrid.bars, 1)}>+ 1 bar</button>
    </div>
    <label>Milliseconds
      <input aria-label="Phrase nudge milliseconds" type="number" min="-60000" max="60000" step="1" value={deltaMs} onChange={(event) => setDeltaMs(Math.max(-60_000, Math.min(60_000, Number(event.target.value) || 0)))} />
    </label>
    {previousPhrase && <div className="phrase-edit-row">
      <label>Breathing gap after previous phrase (ms)
        <input aria-label="Breathing gap milliseconds" type="number" min="0" max="60000" value={gapMs ?? currentGapMs ?? 0} onChange={(event) => {
          const requestedGap = Math.max(0, Math.min(60_000, Number(event.target.value) || 0));
          setGapMs(requestedGap);
          setDeltaMs(Math.round(previousPhrase.timelineEndMs + requestedGap - phrase!.timelineStartMs));
        }} />
      </label>
    </div>}
    <label>Apply as
      <select aria-label="Phrase edit mode" value={mode} onChange={(event) => setMode(event.target.value as "move" | "layer")}>
        <option value="move">Move selected phrase</option>
        <option value="layer">Add a phrase layer; keep original</option>
      </select>
    </label>
    <p>{mode === "layer"
      ? "Layer mode keeps the original phrase and adds the fitted phrase as a separate track. It does not cut or mute the source."
      : "Move mode splits only this voice clip at the detected phrase boundaries. Other tracks and detected phrases keep their timeline positions; overlaps use explicit matched fades."}</p>
    <div className="phrase-edit-row">
      <button className="button secondary" onClick={() => compare(remix)}>Audition before</button>
      <button className="button secondary" disabled={!previewState} onClick={() => previewState && compare(previewState.state)}>Audition after · short loop</button>
      <button className="button secondary" onClick={() => { setDeltaMs(0); setGapMs(null); setMessage("Restored the saved arrangement before this edit."); onStop(); }}>Restore before</button>
      <button className="button secondary" onClick={onStop}>Stop audition</button>
      <button className="button primary" disabled={!previewState || busy || Math.abs(deltaMs) < 1} onClick={() => void save()}>{busy ? "Saving…" : mode === "layer" ? "Save phrase layer" : "Save phrase move"}</button>
    </div>
    <div className="phrase-edit-row">
      <button className="button secondary" disabled={exporting} onClick={() => void exportSavedVersion()}>{exporting ? "Rendering WAV…" : "Export saved version as WAV"}</button>
    </div>
    {exportUrl && <div className="phrase-export-result">
      <audio controls preload="metadata" src={exportUrl} aria-label="Rendered Studio phrase-edit WAV" />
      <a className="button secondary" href={`${exportUrl}?download=1`} download="waveyard-phrase-edit.wav">Download WAV</a>
    </div>}
    {!previewState && Math.abs(deltaMs) > 0 && <p role="alert" className="notice">This nudge cannot preserve a valid phrase boundary map. Try a smaller move or add a separate layer.</p>}
    {message && <p role="status" className="notice">{message}</p>}
    <small>Preview loops {windowStart}–{windowEnd} ms. Saving writes a new immutable Studio version so the source transform survives cold reopen.</small>
  </fieldset>;
}
