import {validSavedInitialProtectedVocalTiming} from "../studio/protected-vocal-timing-snapshot";
import {verifyStructuralVocalOutroAudio,verifyStructuralVocalOutroBacking} from "../studio/native-structural-vocal-outro";
import type {NativeRoleClockPlan} from "../studio/native-lead-role-clock";
import type {NativeRolePcm} from "../studio/native-lead-role-render";
/**
 * Local export job handler — a faithful port of the worker's processExport
 * WAV path (waveyard-worker/apps/worker/src/export.ts): snapshot parsing,
 * crossfade validation, tempo/key sync analysis requirements, and the same
 * FFmpeg filter_complex construction, with one documented substitution —
 * the final mix sums explicitly (amerge+pan) instead of `amix normalize=0`
 * because the bundled GPL ffmpeg 4.1 predates that option.
 *
 * MIDI exports consume the same persisted, versioned analyses as the direct
 * audio-to-MIDI route. Desktop-local DSP results are first-class inputs.
 */

import { createHash } from "node:crypto";
import {prepareSelectedVocalQuietReplayRole,cropSelectedVocalQuietReplayRole} from "../studio/native-selected-vocal-quiet-replay";
import { replayKeptLeadClip } from "../library/kept-lead-replay";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, inArray } from "drizzle-orm";

import { db } from "@workspace/db";
import { exportAssets, exportJobs, remixSessions, remixVersions, sourceAnalyses, sourceAssets, stemAssets,
  drumAnalyses, drumEvents, harmonyAnalyses, harmonyEvents, vocalAnalyses, vocalPitchFrames } from "@workspace/db/waveyardSchema";
import { checksumFile, exec, validateAudio } from "@workspace/arena/lib/waveyard/audio";
import { decodeWav16, encodeWav16 } from "@workspace/arena/lib/waveyard/mixer/synth";
import {
  clipTempoMapMatches,
  makeLocalTempoMapWindow,
  parseSavedClipTimingMaps,
  reconcileRoundedUniformSourceEnd,
  renderLocalTempoMapRange,
  prepareWholeRoleSource,preparedRoleModeMatchesStem,
  cropPreparedRole,
  type PersistedClipTempoMap,
} from "@workspace/arena/lib/waveyard/studio/local-tempo-map";
import { requireTool } from "@workspace/arena/lib/waveyard/ffmpeg";
import { nativeVolumeEvaluator } from "../studio/native-volume-curve";
import { filterNativeResidualTracks, eligibleNativeResidualTrackId } from "../studio/native-residual-track";
import { instantMixGainAt, parseInstantMixContract } from "../studio/instant-mix-contract";
import { panGains as unityPanGains } from "../mixer/gain";
import { getStorage, privateObjectKey } from "@workspace/arena/lib/waveyard/storage";
import {
  AUTOMATION_PARAMETERS,
  normaliseAutomationPoints,
  normaliseMusicalKey,
  type ExportJobPayload,
  type RemixAutomationLane,
} from "@workspace/arena/lib/waveyard/types";
import { drumAnalysisProvenanceReason, harmonyAnalysisProvenanceReason, vocalAnalysisProvenanceReason,
  drumEventsToMidiNotes, harmonyEventsToMidiNotes, vocalFramesToMidiNotes, MIDI_PPQ,
  type DrumEvent, type HarmonyEvent, type VocalPitchFrame } from "@workspace/arena/lib/waveyard/types";
import { currentMidiSourceTempo, resolveMidiTempoBpm } from "@workspace/arena/lib/waveyard/midi-analysis-readiness";
import { encodeMidiFile, parseStandardMidiFile } from "../midi-file";
import { automatedTrackBusFilters, atempoFilterChain, ffmpegClipDelay, ffmpegFadeFilters, mixSumFilters, padToTimeline, pitchFilterChain, requiredSourceDurationMs, resolveKeySync, sourceDurationFits, tempoRatio, timelineSampleCount } from "./render-helpers";
import { SOURCE_DURATION_ROUNDING_TOLERANCE_MS } from "../types/clip-editing";
import { isClipFadeShape, type ClipFadeShape } from "../fades";
import { readSessionPeakMixContract, sessionPeakInitialFrameExtent, sessionPeakInitialBankBindingsMatch,
  sessionPeakMixSupport, type SessionPeakMixContract } from "../studio/session-peak-mix-contract";
import { canonicalSessionPeakWavFrames, sessionPeakStaticClipFilter } from "./session-peak-static-render";
import { renderOfflineStereoPeak } from "./offline-stereo-peak-render";
import { parsePcm16WavHeader } from "../arrangement-preview-segments";

type SnapshotClip = {
  id: string | null;
  stemAssetId: string;
  timelineStartMs: number;
  durationMs: number;
  sourceOffsetMs: number;
  gain: number;
  fadeInMs: number;
  fadeOutMs: number;
  fadeShape: ClipFadeShape;
  tempoSyncEnabled: boolean;
  keySyncEnabled: boolean;
  pitchShiftSemitones: number | null;
  sourceRate: number | null;
  beatSnapEnabled: boolean;
  localTempoMap?: PersistedClipTempoMap;
};


type SnapshotTrack = {
  name?: string;
  phaseInverted?: boolean;
  inserts?: unknown;
  id: string | null;
  stemAssetId: string;
  sortOrder: number;
  volume: number;
  pan: number;
  muted: boolean;
  solo: boolean;
  clips: SnapshotClip[];
};
type ExportSnapshot = {
  masterVolume: number;
  tempoBpm: number;
  targetKey: string | null;
  requiredBedTempoStemIds: string[];
  tracks: SnapshotTrack[];
  automation: RemixAutomationLane[];
  instantMix?: NonNullable<ReturnType<typeof parseInstantMixContract>>;
  nativeSourceReconstruction?: true;
  structuralOutroPlan?:NativeRoleClockPlan;
  sessionPeakMix?: SessionPeakMixContract;
};

export class ExportFailure extends Error {
  readonly code: string;
  // No TypeScript parameter properties: node's type-stripping loader
  // (used by the test battery's src-loader for plain TS) rejects them.
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function encodeFloatWav32(samples: Float32Array, sampleRate: number): Uint8Array {
  if (samples.length % 2 !== 0 || !Number.isSafeInteger(sampleRate) || sampleRate <= 0)
    throw new ExportFailure("local_tempo_render_failed", "The locally stretched clip could not be encoded safely.");
  const dataBytes = samples.length * 4;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 8, true);
  view.setUint16(32, 8, true);
  view.setUint16(34, 32, true);
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index]!;
    if (!Number.isFinite(sample)) throw new ExportFailure("local_tempo_render_failed", "The locally stretched clip contains invalid samples.");
    view.setFloat32(44 + index * 4, sample, true);
  }
  return bytes;
}

function finite(value: unknown, lower: number, upper: number) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < lower || number > upper) throw new ExportFailure("invalid_snapshot", "Persisted remix version is invalid.");
  return number;
}

export function parseExportSnapshot(raw: string): ExportSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ExportFailure("invalid_snapshot", "Persisted remix version is invalid JSON.");
  }
  if (!parsed || typeof parsed !== "object") throw new ExportFailure("invalid_snapshot", "Persisted remix version is invalid.");
  const value = parsed as Record<string, unknown>;
  if (!Array.isArray(value.tracks)) throw new ExportFailure("invalid_snapshot", "Persisted remix tracks are missing.");
  const tempoBpm = finite(value.tempoBpm ?? 120, 20, 300);
  const rawMashupPlan = value.mashupPlan;
  const requiredBedTempoStemIds = rawMashupPlan && typeof rawMashupPlan === "object"
    && !Array.isArray(rawMashupPlan) && Array.isArray((rawMashupPlan as Record<string, unknown>).bedTempoStemIds)
    ? ((rawMashupPlan as Record<string, unknown>).bedTempoStemIds as unknown[])
    : [];
  const requiredDonorTempoStemIds = rawMashupPlan && typeof rawMashupPlan === "object"
    && !Array.isArray(rawMashupPlan) && Array.isArray((rawMashupPlan as Record<string, unknown>).donorTempoStemIds)
    ? ((rawMashupPlan as Record<string, unknown>).donorTempoStemIds as unknown[])
    : [];
  requiredBedTempoStemIds.push(...requiredDonorTempoStemIds);
  if (!requiredBedTempoStemIds.every((id) => typeof id === "string")) {
    throw new ExportFailure("invalid_snapshot", "Saved stem timing identities are invalid.");
  }
  const rawBindings = rawMashupPlan && typeof rawMashupPlan === "object" && !Array.isArray(rawMashupPlan)
    ? (rawMashupPlan as Record<string, unknown>).clipTimingMaps
    : undefined;
  const liveClipIds=new Set<string>();
  for(const track of value.tracks){
    if(track&&typeof track==="object"&&Array.isArray(track.clips))
      for(const clip of track.clips)if(clip&&typeof clip.id==="string")liveClipIds.add(clip.id);
  }
  const sessionPeak = readSessionPeakMixContract(rawMashupPlan);
  if (sessionPeak.status === "invalid" || (sessionPeak.status === "valid" &&
      createHash("sha256").update(sessionPeak.canonical).digest("hex") !== sessionPeak.sha256)) {
    throw new ExportFailure("invalid_snapshot", "The saved Session peak mix contract is invalid.");
  }
  if (sessionPeak.status === "valid") {
    const support = sessionPeakMixSupport(sessionPeak.contract, value);
    if (!support.supported) throw new ExportFailure("session_peak_mix_unsupported",
      support.reason ?? "This Session peak mix edit is not supported by exact export.");
  }
  const structural=rawMashupPlan as Record<string,unknown>|undefined;
  if(!validSavedInitialProtectedVocalTiming(structural))throw Error("Saved local vocal timing provenance is invalid.");
  if(structural?.structuralVocalOutroSha256!==undefined&&createHash("sha256").update(JSON.stringify(structural.nativeRolePlan??null)).digest("hex")!==structural.structuralVocalOutroSha256)
    throw new ExportFailure("invalid_snapshot","Saved structural vocal outro fingerprint is invalid.");
  if(structural?.structuredBassPreparationSha256!==undefined&&createHash("sha256").update(JSON.stringify(structural.nativeRolePlan??null)).digest("hex")!==structural.structuredBassPreparationSha256)
    throw new ExportFailure("invalid_snapshot","Saved structured Bass preparation fingerprint is invalid.");
  const mapByClipId=parseSavedClipTimingMaps(rawBindings,liveClipIds,rawMashupPlan&&typeof rawMashupPlan==="object"?(rawMashupPlan as Record<string,unknown>).requiredKeptLeadClipIds:undefined,rawMashupPlan&&typeof rawMashupPlan==="object"?(rawMashupPlan as Record<string,unknown>).requiredSelectedVocalQuietClipIds:undefined,{receipt:(rawMashupPlan as Record<string,unknown>|undefined)?.selectedVocalQuietReplay,receiptSha256:(rawMashupPlan as Record<string,unknown>|undefined)?.selectedVocalQuietReplaySha256},{plan:structural?.nativeRolePlan,sha256:structural?.structuralVocalOutroSha256,ids:structural?.requiredStructuralVocalOutroClipIds,bassSha256:structural?.structuredBassPreparationSha256,bassClipId:structural?.structuredBassPreparationClipId});
  if(!mapByClipId)throw new ExportFailure("invalid_snapshot","Saved prepared clip timing bindings are invalid or duplicated.");
  const tracks = value.tracks.map((track): SnapshotTrack => {
    if (!track || typeof track !== "object") throw new ExportFailure("invalid_snapshot", "Persisted remix track is invalid.");
    const candidate = track as Record<string, unknown>;
    if (typeof candidate.stemAssetId !== "string" || !Array.isArray(candidate.clips)) throw new ExportFailure("invalid_snapshot", "Persisted remix track is invalid.");
    const trackId = typeof candidate.id === "string" ? candidate.id : null;
    return {
      id: trackId,
      name: typeof candidate.name === "string" ? candidate.name : undefined,
      phaseInverted: candidate.phaseInverted === true,
      inserts: candidate.inserts,
      stemAssetId: candidate.stemAssetId,
      sortOrder: finite(candidate.sortOrder, 0, 99),
      volume: finite(candidate.volume, 0, 2),
      pan: finite(candidate.pan, -1, 1),
      muted: candidate.muted === true,
      solo: candidate.solo === true,
      clips: candidate.clips.map((clip): SnapshotClip => {
        if (!clip || typeof clip !== "object") throw new ExportFailure("invalid_snapshot", "Persisted remix clip is invalid.");
        const item = clip as Record<string, unknown>;
        if (typeof item.stemAssetId !== "string") throw new ExportFailure("invalid_snapshot", "Persisted remix clip is invalid.");
        const durationMs = finite(item.durationMs, 1, 86_400_000);
        const fadeInMs = item.fadeInMs === undefined ? 0 : finite(item.fadeInMs, 0, durationMs);
        const fadeOutMs = item.fadeOutMs === undefined ? 0 : finite(item.fadeOutMs, 0, durationMs);
        if (fadeInMs + fadeOutMs > durationMs) throw new ExportFailure("invalid_snapshot", "Persisted remix clip fades exceed its duration.");
        const fadeShape = item.fadeShape === undefined ? "linear" : item.fadeShape;
        if (!isClipFadeShape(fadeShape)) throw new ExportFailure("invalid_snapshot", "Persisted remix clip fade shape is invalid.");
        const pitchShiftSemitones = item.pitchShiftSemitones === undefined || item.pitchShiftSemitones === null
          ? null
          : item.pitchShiftSemitones;
        if (pitchShiftSemitones !== null
          && (!Number.isSafeInteger(pitchShiftSemitones) || Math.abs(pitchShiftSemitones as number) > 11)) {
          throw new ExportFailure("invalid_snapshot", "Persisted remix clip pitch shift is invalid.");
        }
        const sourceRate = item.sourceRate === undefined || item.sourceRate === null ? null : item.sourceRate;
        if (sourceRate !== null
          && (typeof sourceRate !== "number" || !Number.isFinite(sourceRate) || sourceRate < 0.5 || sourceRate > 2)) {
          throw new ExportFailure("invalid_snapshot", "Persisted remix clip source rate is invalid.");
        }
        const snapshotClip: SnapshotClip = {
          id: typeof item.id === "string" ? item.id : null,
          stemAssetId: item.stemAssetId,
          timelineStartMs: finite(item.timelineStartMs, 0, 86_400_000),
          durationMs,
          sourceOffsetMs: finite(item.sourceOffsetMs, 0, 86_400_000),
          gain: finite(item.gain, 0, 4),
          fadeInMs,
          fadeOutMs,
          fadeShape,
          tempoSyncEnabled: item.tempoSyncEnabled === true,
          keySyncEnabled: item.keySyncEnabled === true,
          pitchShiftSemitones: pitchShiftSemitones as number | null,
          sourceRate: sourceRate as number | null,
          beatSnapEnabled: item.beatSnapEnabled === true,
        };
        const map = snapshotClip.id ? mapByClipId.get(snapshotClip.id) : undefined;
        if (map && trackId && clipTempoMapMatches(map, {
          clipId: snapshotClip.id!,
          remixTrackId: trackId,
          stemAssetId: snapshotClip.stemAssetId,
          sourceAssetId: map.sourceAssetId,
          sourceChecksumSha256: map.sourceChecksumSha256,
          stemChecksumSha256: map.stemChecksumSha256,
          sourceOffsetMs: snapshotClip.sourceOffsetMs,
          timelineStartMs: snapshotClip.timelineStartMs,
          durationMs: snapshotClip.durationMs,
          sessionTempoBpm: tempoBpm,
          stemDurationMs: snapshotClip.sourceOffsetMs + (map.preparedRole?map.preparedRole.sourceFrames/44.1:map.points.at(-1)!.sourceMs),
        })) snapshotClip.localTempoMap = map;
        if(map?.preparedRole&&(!snapshotClip.localTempoMap||!snapshotClip.tempoSyncEnabled||snapshotClip.sourceRate!==null||
            snapshotClip.pitchShiftSemitones!==map.preparedRole.pitchSemitones))
          throw new ExportFailure("invalid_snapshot","Saved prepared clip no longer matches its exact timeline or transform.");
        return snapshotClip;
      }),
    };
  });
  let automation: RemixAutomationLane[] = [];
  if (value.automation !== undefined) {
    if (!Array.isArray(value.automation)) throw new ExportFailure("invalid_snapshot", "Persisted automation is invalid.");
    automation = value.automation.map((lane): RemixAutomationLane => {
      if (!lane || typeof lane !== "object") throw new ExportFailure("invalid_snapshot", "Persisted automation is invalid.");
      const candidate = lane as Record<string, unknown>;
      if (typeof candidate.remixTrackId !== "string" || !AUTOMATION_PARAMETERS.includes(candidate.parameter as (typeof AUTOMATION_PARAMETERS)[number]))
        throw new ExportFailure("invalid_snapshot", "Persisted automation is invalid.");
      const parameter = candidate.parameter as (typeof AUTOMATION_PARAMETERS)[number];
      const points = normaliseAutomationPoints(parameter, candidate.points);
      if (!points) throw new ExportFailure("invalid_snapshot", "Persisted automation is invalid.");
      return { remixTrackId: candidate.remixTrackId, parameter, points };
    });
    const trackIds = new Set(tracks.map((track) => track.id).filter((trackId): trackId is string => Boolean(trackId)));
    const laneKeys = new Set<string>();
    for (const lane of automation) {
      const key = `${lane.remixTrackId}:${lane.parameter}`;
      if (!trackIds.has(lane.remixTrackId) || laneKeys.has(key)) throw new ExportFailure("invalid_snapshot", "Persisted automation track identity is invalid.");
      laneKeys.add(key);
    }
  }
  const rawInstantMix = rawMashupPlan && typeof rawMashupPlan === "object"
    ? (rawMashupPlan as Record<string, unknown>).instantMixContract : undefined;
  const instantMix = rawInstantMix === undefined ? null : parseInstantMixContract(rawInstantMix);
  if (rawInstantMix !== undefined && !instantMix)
    throw new ExportFailure("invalid_snapshot", "The stored Instant Mashup gain envelope is invalid.");
  const reconstruction = rawMashupPlan && typeof rawMashupPlan === "object" ? (rawMashupPlan as Record<string, unknown>).nativeSourceReconstruction : undefined;
  if(reconstruction !== undefined) {
    const r = reconstruction as {version?:unknown;correctionStemAssetId?:unknown;nativeStemAssetIds?:unknown};
    const validId=(id:unknown)=>typeof id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    if(!r || r.version!==1 || !validId(r.correctionStemAssetId) || !Array.isArray(r.nativeStemAssetIds) || r.nativeStemAssetIds.length!==4 || !r.nativeStemAssetIds.every(validId) || new Set([r.correctionStemAssetId,...r.nativeStemAssetIds]).size!==5)
      throw new ExportFailure("invalid_snapshot", "The native reconstruction mix contract is invalid.");
  }
  return {
    ...(instantMix ? {instantMix} : {}),
    ...(sessionPeak.status === "valid" ? {sessionPeakMix:sessionPeak.contract} : {}),
    ...(structural?.structuralVocalOutroSha256!==undefined?{structuralOutroPlan:structural.nativeRolePlan as NativeRoleClockPlan}:{}),
    ...(reconstruction !== undefined ? {nativeSourceReconstruction: true as const} : {}),
    masterVolume: finite(value.masterVolume, 0, 2),
    tempoBpm,
    requiredBedTempoStemIds: requiredBedTempoStemIds as string[],
    targetKey: normaliseMusicalKey(value.targetKey),
    tracks,
    automation:sessionPeak.status === "valid" ? [] : automation,
  };
}

/** Final gate after actual PCM preparation, before any generic tempo fallback.
 * A prepared draft slice is required in its own right, even in older plans
 * without the redundant bed/donor stem-id lists. */
export function assertRequiredExportClipMaps(
  clips:readonly Pick<SnapshotClip,"stemAssetId"|"localTempoMap">[],
  requiredStemIds:readonly string[],
  rendered:ReadonlyMap<number,unknown>,
):void {
  const required=new Set(requiredStemIds);
  for(const [index,clip] of clips.entries()){
    if((required.has(clip.stemAssetId)||clip.localTempoMap?.preparedRole)&&!rendered.has(index))
      throw new ExportFailure("bed_tempo_map_unavailable",
        "A required saved stem timing map no longer matches its clip or source audio. Restore the original clip or regenerate the mashup; export will not silently use a different tempo.");
  }
}

function assertValidCrossfades(tracks: SnapshotTrack[]) {
  for (const track of tracks) {
    const clips = [...track.clips].sort((left, right) => left.timelineStartMs - right.timelineStartMs);
    for (let index = 0; index < clips.length - 1; index += 1) {
      const left = clips[index];
      const right = clips[index + 1];
      const overlap = left.timelineStartMs + left.durationMs - right.timelineStartMs;
      if (overlap <= 0) continue;
      if ((left.fadeOutMs > 0 || right.fadeInMs > 0) && (left.fadeOutMs !== overlap || right.fadeInMs !== overlap))
        throw new ExportFailure("invalid_snapshot", "Persisted remix crossfade is invalid.");
    }
  }
}

function seconds(milliseconds: number) {
  return (milliseconds / 1000).toFixed(3);
}

function panGains(pan: number) {
  return {
    left: Math.cos(((pan + 1) * Math.PI) / 4).toFixed(6),
    right: Math.sin(((pan + 1) * Math.PI) / 4).toFixed(6),
  };
}

async function updateJob(
  id: string,
  patch: Partial<typeof exportJobs.$inferInsert>,
  database: typeof db = db,
) {
  await database.update(exportJobs).set({ ...patch, updatedAt: new Date() }).where(eq(exportJobs.id, id));
}

/** Persist a versioned analysis as a validated Standard MIDI File export. */
export async function handleMidiExportJob(
  job: typeof exportJobs.$inferSelect,
  version: typeof remixVersions.$inferSelect,
  database: typeof db = db,
  storage = getStorage(),
): Promise<void> {
  let storedKey: string | undefined;
  let complete = false;
  const temporaryDirectory = await mkdtemp(join(tmpdir(), "arena-midi-export-"));
  try {
    await updateJob(job.id, { status: "preparing", stage: "resolving-analysis",
      attempts: job.attempts + 1, startedAt: new Date(), completedAt: null, errorCode: null, errorMessage: null }, database);
    const kind = job.midiKind;
    const sourceId = job.midiSourceAssetId;
    if ((kind !== "vocal" && kind !== "drums" && kind !== "harmony") || !sourceId
      || !job.midiAnalysisId || !job.midiSourceChecksumSha256
      || !job.midiAnalysisEngine || !job.midiAnalysisEngineVersion)
      throw new ExportFailure("invalid_midi_job", "MIDI export provenance is incomplete.");
    const [source] = await database.select().from(sourceAssets).where(eq(sourceAssets.id, sourceId)).limit(1);
    if (!source || source.projectId !== job.projectId || source.checksumSha256 !== job.midiSourceChecksumSha256)
      throw new ExportFailure("analysis_stale", "The source audio changed after MIDI export was requested.");

    let notes;
    if (kind === "harmony") {
      if (job.midiStemAssetId) throw new ExportFailure("invalid_midi_job", "Harmony MIDI must target its source audio.");
      const [analysis] = await database.select().from(harmonyAnalyses).where(eq(harmonyAnalyses.id, job.midiAnalysisId)).limit(1);
      const reason = !analysis ? "analysis_missing" : harmonyAnalysisProvenanceReason({
        sourceAssetId: analysis.sourceAssetId, expectedSourceAssetId: source.id,
        sourceChecksumSha256: analysis.sourceChecksumSha256, expectedSourceChecksumSha256: source.checksumSha256,
        analysisEngine: analysis.analysisEngine, analysisEngineVersion: analysis.analysisEngineVersion,
      }, { engine: job.midiAnalysisEngine, version: job.midiAnalysisEngineVersion });
      if (!analysis || analysis.projectId !== job.projectId || analysis.status !== "complete" || reason)
        throw new ExportFailure("analysis_stale", "Complete current harmony analysis is required for MIDI export.");
      const rows = await database.select().from(harmonyEvents).where(eq(harmonyEvents.harmonyAnalysisId, analysis.id)).orderBy(harmonyEvents.eventIndex);
      const events: HarmonyEvent[] = rows.map((row) => ({ startMs: row.startMs, endMs: row.endMs, root: row.root,
        quality: row.quality as HarmonyEvent["quality"], confidence: row.confidence }));
      notes = harmonyEventsToMidiNotes(events);
    } else {
      const stemId = job.midiStemAssetId;
      if (!stemId) throw new ExportFailure("invalid_midi_job", "Stem MIDI requires its isolated audio asset.");
      const [stem] = await database.select().from(stemAssets).where(eq(stemAssets.id, stemId)).limit(1);
      if (!stem || stem.projectId !== job.projectId || stem.sourceAssetId !== source.id || !stem.checksumSha256)
        throw new ExportFailure("analysis_stale", "The isolated stem changed after MIDI export was requested.");
      if (kind === "vocal" && stem.stemType !== "vocals")
        throw new ExportFailure("invalid_midi_job", "Vocal MIDI requires an isolated vocal stem.");
      if (kind === "drums" && stem.stemType !== "drums" && stem.stemType !== "percussion")
        throw new ExportFailure("invalid_midi_job", "Drum MIDI requires an isolated drum stem.");
      if (kind === "vocal") {
        const [analysis] = await database.select().from(vocalAnalyses).where(eq(vocalAnalyses.id, job.midiAnalysisId)).limit(1);
        const reason = !analysis ? "analysis_missing" : vocalAnalysisProvenanceReason({
          sourceAssetId: analysis.sourceAssetId, expectedSourceAssetId: source.id,
          stemAssetId: analysis.stemAssetId, expectedStemAssetId: stem.id,
          sourceChecksumSha256: analysis.sourceChecksumSha256, expectedSourceChecksumSha256: source.checksumSha256,
          stemChecksumSha256: analysis.stemChecksumSha256, expectedStemChecksumSha256: stem.checksumSha256,
          analysisEngine: analysis.analysisEngine, analysisEngineVersion: analysis.analysisEngineVersion,
        }, { engine: job.midiAnalysisEngine, version: job.midiAnalysisEngineVersion });
        if (!analysis || analysis.projectId !== job.projectId || analysis.status !== "complete" || reason)
          throw new ExportFailure("analysis_stale", "Complete current vocal analysis is required for MIDI export.");
        const rows = await database.select().from(vocalPitchFrames).where(eq(vocalPitchFrames.vocalAnalysisId, analysis.id)).orderBy(vocalPitchFrames.frameIndex);
        const frames: VocalPitchFrame[] = rows.map((row) => ({ timestampMs: row.timestampMs, frequencyHz: row.frequencyHz,
          midiFloat: row.midiFloat, nearestMidiNote: row.nearestMidiNote, confidence: row.confidence, voiced: row.voiced }));
        notes = vocalFramesToMidiNotes(frames);
      } else {
        const [analysis] = await database.select().from(drumAnalyses).where(eq(drumAnalyses.id, job.midiAnalysisId)).limit(1);
        const reason = !analysis ? "analysis_missing" : drumAnalysisProvenanceReason({
          sourceAssetId: analysis.sourceAssetId, expectedSourceAssetId: source.id,
          stemAssetId: analysis.stemAssetId, expectedStemAssetId: stem.id,
          sourceChecksumSha256: analysis.sourceChecksumSha256, expectedSourceChecksumSha256: source.checksumSha256,
          stemChecksumSha256: analysis.stemChecksumSha256, expectedStemChecksumSha256: stem.checksumSha256,
          analysisEngine: analysis.analysisEngine, analysisEngineVersion: analysis.analysisEngineVersion,
        }, { engine: job.midiAnalysisEngine, version: job.midiAnalysisEngineVersion });
        if (!analysis || analysis.projectId !== job.projectId || analysis.status !== "complete" || reason)
          throw new ExportFailure("analysis_stale", "Complete current drum analysis is required for MIDI export.");
        const rows = await database.select().from(drumEvents).where(eq(drumEvents.drumAnalysisId, analysis.id)).orderBy(drumEvents.eventIndex);
        const events: DrumEvent[] = rows.map((row) => ({ timestampMs: row.timestampMs, strength: row.strength,
          confidence: row.confidence, rhythmicClass: row.rhythmicClass as DrumEvent["rhythmicClass"],
          nearestBeatIndex: row.nearestBeatIndex, beatOffsetMs: row.beatOffsetMs }));
        notes = drumEventsToMidiNotes(events);
      }
    }

    if (!notes.length)
      throw new ExportFailure("midi_no_notes", "No confident note events were found for this MIDI export.");
    const [tempoAnalysis] = await database.select().from(sourceAnalyses).where(eq(sourceAnalyses.sourceAssetId, source.id)).limit(1);
    const bpm = resolveMidiTempoBpm(null, currentMidiSourceTempo(tempoAnalysis, source.checksumSha256));
    const ppq = job.midiPpq ?? MIDI_PPQ;
    const bytes = encodeMidiFile(notes, bpm, ppq);
    const parsed = parseStandardMidiFile(bytes);
    if (!parsed || parsed.ppq !== ppq || parsed.notes.length !== notes.length)
      throw new ExportFailure("midi_validation_failed", "Generated Standard MIDI File failed round-trip validation.");
    const outputPath = join(temporaryDirectory, "export.mid");
    await writeFile(outputPath, bytes);
    const checksum = await checksumFile(outputPath);
    storedKey = privateObjectKey(job.projectId, "export", "mid");
    await storage.putFile(storedKey, outputPath, "audio/midi");
    await database.transaction(async (tx) => {
      await tx.insert(exportAssets).values({
        projectId: job.projectId, exportJobId: job.id, remixVersionId: version.id,
        storageKey: storedKey!, filename: "remix-" + version.id + "-" + kind + ".mid",
        checksumSha256: checksum, durationSeconds: Math.max(0, Math.ceil(parsed.durationMs / 1000)),
        sampleRate: 0, channels: 0, codec: "midi-smf", format: "midi", fileSizeBytes: bytes.byteLength,
      });
      await tx.update(exportJobs).set({ status: "complete", stage: "complete", completedAt: new Date(), updatedAt: new Date() })
        .where(eq(exportJobs.id, job.id));
    });
    complete = true;
  } catch (error) {
    await updateJob(job.id, { status: "failed", stage: "failed",
      errorCode: error instanceof ExportFailure ? error.code : "midi_export_failed",
      errorMessage: error instanceof Error ? error.message.slice(0, 1800) : "MIDI export failed.",
      completedAt: new Date() }, database);
    throw error;
  } finally {
    if (!complete && storedKey) await storage.delete(storedKey).catch(() => undefined);
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

/** Local export from immutable persisted RemixVersion authority. */
export async function handleExportJob(payloadInput: Record<string, unknown>): Promise<void> {
  const payload = payloadInput as unknown as ExportJobPayload;
  const [job] = await db.select().from(exportJobs).where(eq(exportJobs.id, payload.exportJobId)).limit(1);
  if (!job || job.status === "complete" || job.status === "cancelled") return;

  const [existingAsset] = await db.select().from(exportAssets).where(eq(exportAssets.exportJobId, job.id)).limit(1);
  if (existingAsset) {
    await updateJob(job.id, { status: "complete", stage: "complete", completedAt: job.completedAt ?? new Date() });
    return;
  }

  const invalidPayload = job.projectId !== payload.projectId || job.remixSessionId !== payload.remixSessionId || job.remixVersionId !== payload.remixVersionId || job.format !== payload.format;
  if (invalidPayload) {
    await updateJob(job.id, {
      status: "failed",
      stage: "failed",
      errorCode: "invalid_payload",
      errorMessage: "Export queue payload does not match its durable job target.",
      completedAt: new Date(),
    });
    throw new Error("Export payload does not match its durable job target.");
  }

  const [version] = await db.select().from(remixVersions).where(eq(remixVersions.id, job.remixVersionId)).limit(1);
  const [session] = await db.select().from(remixSessions).where(eq(remixSessions.id, job.remixSessionId)).limit(1);
  if (!version || !session || version.remixSessionId !== session.id || session.projectId !== job.projectId) {
    await updateJob(job.id, {
      status: "failed",
      stage: "failed",
      errorCode: "provenance_missing",
      errorMessage: "Export remix provenance is unavailable.",
      completedAt: new Date(),
    });
    throw new Error("Export remix provenance is unavailable.");
  }

  if (job.format === "midi") {
    await handleMidiExportJob(job, version);
    return;
  }
  if (job.format !== "wav") throw new ExportFailure("unsupported_format", "Export format is unsupported.");

  const temporaryDirectory = await mkdtemp(join(tmpdir(), "arena-export-"));
  const storage = getStorage();
  let storedKey: string | undefined;
  let complete = false;
  try {
    await updateJob(job.id, {
      status: "preparing",
      stage: "resolving-remix",
      attempts: (job.attempts ?? 0) + 1,
      startedAt: new Date(),
      completedAt: null,
      errorCode: null,
      errorMessage: null,
    });

    const snapshot = parseExportSnapshot(version.snapshot);
    assertValidCrossfades(snapshot.tracks);
    const hasSolo = snapshot.tracks.some((track) => track.solo && !track.muted);
    const referencedIds = [...new Set(snapshot.tracks.flatMap(track => [track.stemAssetId, ...track.clips.map(clip => clip.stemAssetId)]))];
    const referencedStems = referencedIds.length ? await db.select().from(stemAssets).where(inArray(stemAssets.id, referencedIds)) : [];
    if(snapshot.structuralOutroPlan){
      const p=snapshot.structuralOutroPlan,verified:NativeRolePcm[]=[];
      for(const [i,r] of p.roles.entries()){
        const candidates=referencedStems.filter(s=>s.sourceAssetId===r.sourceId&&s.stemType===r.role&&s.checksumSha256===r.stemChecksumSha256);
        if(candidates.length!==1)throw new ExportFailure("asset_changed","The structural vocal outro no longer has its complete original bank.");
        const stem=candidates[0]!;
        const [source]=await db.select().from(sourceAssets).where(eq(sourceAssets.id,stem.sourceAssetId)).limit(1);
        if(!source||source.checksumSha256!==r.sourceChecksumSha256||source.projectId!==stem.projectId||stem.projectId!==job.projectId)throw new ExportFailure("asset_changed","The structural vocal outro source changed.");
        const path=join(temporaryDirectory,"structural-source-"+i+".wav");await storage.getToFile(stem.storageKey,path);
        if(await checksumFile(path)!==r.stemChecksumSha256)throw new ExportFailure("asset_changed","The structural vocal outro stem bytes changed.");
        const decoded=decodeWav16(new Uint8Array(await readFile(path)));
        if(!decoded||decoded.sampleRate!==44100||decoded.frames!==r.preparedSourceFrames||decoded.channels!==2)throw new ExportFailure("asset_changed","The structural outro source frame geometry changed.");
        if(r.role==="vocals"){
          const prepared=prepareWholeRoleSource(decoded.samples,r.durationRatio,r.pitchSemitones);
          if(!verifyStructuralVocalOutroAudio(r,p.durationFrames,decoded.samples,prepared,p.nativeStructuralVocalOutro))throw new ExportFailure("asset_changed","The structural vocal outro quiet boundary no longer verifies.");
        }
        verified.push({sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,role:r.role,sampleRate:44100,pcm:decoded.samples});
      }
      if(!verifyStructuralVocalOutroBacking(p,verified))throw new ExportFailure("asset_changed","The structural vocal outro backing evidence changed.");
    }
    if (snapshot.sessionPeakMix) {
      if (job.sampleRate !== snapshot.sessionPeakMix.sampleRate || job.channels !== snapshot.sessionPeakMix.channels)
        throw new ExportFailure("session_peak_mix_unsupported", "This Session peak mix requires the saved stereo 44.1 kHz output geometry.");
      const referencedOriginalRoles=snapshot.sessionPeakMix.initialRoles.filter(role=>referencedIds.includes(role.stemAssetId));
      if (referencedOriginalRoles.length) {
        const [original] = await db.select().from(sourceAssets).where(eq(sourceAssets.id,snapshot.sessionPeakMix.sourceAssetId)).limit(1);
        if (!original || referencedOriginalRoles.some(role=>!referencedStems.some(stem=>stem.id===role.stemAssetId)) ||
            !sessionPeakInitialBankBindingsMatch(snapshot.sessionPeakMix,referencedStems,[original]))
          throw new ExportFailure("asset_changed", "The referenced original Session peak mix source bank no longer matches its saved identity.");
      }
      if (referencedStems.some(stem=>stem.stemType==="mix-correction" || stem.engine==="waveyard-source-residual"))
        throw new ExportFailure("session_peak_mix_unsupported", "Source reconstruction cannot be combined with the Session peak mix contract.");
    }
    const residualId = eligibleNativeResidualTrackId(snapshot.tracks, referencedStems, snapshot.automation);
    const activeTracks = filterNativeResidualTracks(snapshot.tracks, referencedStems, snapshot.automation).filter((track) => !track.muted && (!hasSolo || track.solo)).sort((left, right) => left.sortOrder - right.sortOrder);
    const clips = activeTracks.flatMap((track) => track.clips.map((clip) => ({ ...clip, track })));
    if (!clips.length) throw new ExportFailure("empty_remix", "The persisted remix version has no audible clips to export.");

    const stemIds = [...new Set(clips.map((clip) => clip.stemAssetId))];
    const stems = referencedStems.filter(stem => stemIds.includes(stem.id));
    if (stems.length !== stemIds.length)
      throw new ExportFailure("asset_missing", "The persisted remix references unavailable audio.");
    const stemById = new Map(stems.map((stem) => [stem.id, stem]));
  const sourceIds = [...new Set(stems.map((stem) => stem.sourceAssetId))];
  const sources = sourceIds.length
    ? await db.select().from(sourceAssets).where(inArray(sourceAssets.id, sourceIds))
    : [];
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const inputPaths = new Map<string, string>();
  const sessionPeakFrames = new Map<string,number>();
  for (const [index, stem] of stems.entries()) {
    const inputPath = join(temporaryDirectory, `stem-${index}.wav`);
    await storage.getToFile(stem.storageKey, inputPath);
    if (residualId !== null && await checksumFile(inputPath) !== stem.checksumSha256)
      throw new ExportFailure("asset_changed", "The source reconstruction bank changed after separation. Reopen without reconstruction or re-separate the source.");
    if (snapshot.sessionPeakMix) {
      const source=sourceById.get(stem.sourceAssetId);
      if (!source || source.projectId!==stem.projectId || stem.sampleRate!==44100 ||
          stem.channels!==2 || stem.codec!=="pcm_s16le" || await checksumFile(inputPath)!==stem.checksumSha256)
        throw new ExportFailure("asset_changed", "A selected Session peak mix stem no longer matches its saved source bytes.");
      const fd=await open(inputPath,"r");
      let frames:number|null;
      try {
        const stat=await fd.stat(), header=Buffer.alloc(44);
        if (stat.size!==stem.fileSizeBytes || (await fd.read(header,0,44,0)).bytesRead!==44) frames=null;
        else frames=canonicalSessionPeakWavFrames(header,stat.size);
      } finally {await fd.close();}
      const initial=snapshot.sessionPeakMix.initialRoles.find(role=>role.stemAssetId===stem.id);
      if (frames===null || (initial && frames!==initial.sourceFrames))
        throw new ExportFailure("asset_changed", "A selected Session peak mix stem no longer has its verified frame geometry.");
      sessionPeakFrames.set(stem.id,frames);
    }
    inputPaths.set(stem.id, inputPath);
  }

  // A saved local map is used only when its clip, session tempo, source bytes,
  // stem bytes, and decoded PCM window all still agree. Otherwise that clip
  // returns to the existing BPM-based continuous tempo path only for legacy
  // optional maps; required and exact prepared clips fail closed below.
  const mappedInputByClipIndex = new Map<number, { path: string; inputIndex: number }>();
  const actualStemChecksumById = new Map<string, string>();
  let nextInputIndex = stems.length;
  // One prepared source per donor transform; repeated passes crop the same buffer.
  const quietVocalCache:{entry?:{key:string;lane:NonNullable<ReturnType<typeof prepareSelectedVocalQuietReplayRole>>}}={};
  let preparedCache:{key:string;pcm:Float32Array}|null=null;
  for (const [index, clip] of clips.entries()) {
    if (clip.sourceRate !== null) continue;
    const map = clip.localTempoMap;
    if (!map || !clip.tempoSyncEnabled) continue;
    const stem = stemById.get(clip.stemAssetId);
    const source = stem ? sourceById.get(stem.sourceAssetId) : undefined;
    if (!stem || !source || source.projectId !== stem.projectId
      || map.sourceAssetId !== stem.sourceAssetId
      || map.sourceChecksumSha256 !== source.checksumSha256
      || map.stemChecksumSha256 !== stem.checksumSha256
      || stem.channels !== 2
      || stem.format?.toLowerCase() !== "wav") continue;
    const matches = clipTempoMapMatches(map, {
      clipId: clip.id ?? "",
      remixTrackId: clip.track.id ?? "",
      stemAssetId: clip.stemAssetId,
      sourceAssetId: stem.sourceAssetId,
      sourceChecksumSha256: source.checksumSha256,
      stemChecksumSha256: stem.checksumSha256 ?? "",
      sourceOffsetMs: clip.sourceOffsetMs,
      timelineStartMs: clip.timelineStartMs,
      durationMs: clip.durationMs,
      sessionTempoBpm: snapshot.tempoBpm,
      stemDurationMs: stem.durationSeconds * 1_000,
      stemDurationIsRounded: true,
    });
    if (!matches) continue;
    let actualChecksum = actualStemChecksumById.get(stem.id);
    if (!actualChecksum) {
      actualChecksum = await checksumFile(inputPaths.get(stem.id)!);
      actualStemChecksumById.set(stem.id, actualChecksum);
    }
    if (actualChecksum !== stem.checksumSha256) continue;
    let decoded;
    try {
      decoded = decodeWav16(new Uint8Array(await readFile(inputPaths.get(stem.id)!)));
    } catch {
      continue;
    }
    if (!decoded || decoded.channels !== 2 || decoded.frames <= 0
      || Math.abs(decoded.frames * 1_000 / decoded.sampleRate - stem.durationSeconds * 1_000) > 1_100) continue;
    if(map.preparedRole){
      const p=map.preparedRole;
      if(decoded.sampleRate!==44100||job.sampleRate!==44100||decoded.frames!==p.sourceFrames||
        clip.pitchShiftSemitones!==p.pitchSemitones)continue;
      if(p.selectedVocalQuietReplay){
        const k=p.selectedVocalQuietReplay,c=k.receipt.clips.find(x=>x.clipId===k.clipId);
        if(!c||c.role!==stem.stemType||createHash("sha256").update(JSON.stringify(k.receipt)).digest("hex")!==k.receiptSha256)continue;
        const key=stem.id+":"+stem.checksumSha256+":"+k.receiptSha256;
        let lane:ReturnType<typeof prepareSelectedVocalQuietReplayRole>=c.role==="vocals"&&quietVocalCache.entry?.key===key?quietVocalCache.entry.lane:null;
        if(!lane)lane=prepareSelectedVocalQuietReplayRole(k.receipt,{sourceId:source.id,stemAssetId:stem.id,
          sourceChecksumSha256:source.checksumSha256,stemChecksumSha256:stem.checksumSha256!,pcm:decoded.samples});
        if(!lane)continue;
        if(c.role==="vocals")quietVocalCache.entry={key,lane};
        const rendered=cropSelectedVocalQuietReplayRole(k.receipt,k.clipId,lane);
        if(!rendered||rendered.length!==p.clipFrames*2)continue;
        const mappedPath=join(temporaryDirectory,"mapped-clip-"+index+".wav");
        await writeFile(mappedPath,encodeFloatWav32(rendered,44100));
        mappedInputByClipIndex.set(index,{path:mappedPath,inputIndex:nextInputIndex++});
        continue;
      }
      if(p.keptReplay){
        const k=p.keptReplay,c=k.receipt.clips.find(x=>x.clipId===k.clipId);
        if(!c||c.role!==stem.stemType||createHash("sha256").update(JSON.stringify(k.receipt)).digest("hex")!==k.receiptSha256)continue;
        const rendered=replayKeptLeadClip(k.receipt,k.clipId,{sourceAssetId:source.id,stemAssetId:stem.id,
          sourceChecksum:source.checksumSha256,stemChecksum:stem.checksumSha256!,pcm:decoded.samples});
        if(!rendered||rendered.length!==p.clipFrames*2)continue;
        const mappedPath=join(temporaryDirectory,"mapped-clip-"+index+".wav");
        await writeFile(mappedPath,encodeFloatWav32(rendered,44100));
        mappedInputByClipIndex.set(index,{path:mappedPath,inputIndex:nextInputIndex++});
        continue;
      }
      if(clip.sourceOffsetMs!==0||!map.uniformStretchRatio)continue;
      if(!preparedRoleModeMatchesStem(p.renderMode,stem.stemType)||p.quietPhraseRotation&&stem.stemType!=="vocals"||p.nativeRepeatStartFrame!==undefined&&!["drums","bass","other"].includes(stem.stemType))continue;
      const key=stem.id+":"+stem.checksumSha256+":"+map.uniformStretchRatio+":"+p.pitchSemitones+":"+(p.renderMode??"legacy")+(p.warpPoints?":"+JSON.stringify(p.warpPoints):"")+(p.quietPhraseRotation?":quiet-phrase:"+JSON.stringify(p.quietPhraseRotation):"");
      if(!preparedCache||preparedCache.key!==key)preparedCache={key,pcm:prepareWholeRoleSource(decoded.samples,map.uniformStretchRatio,p.pitchSemitones,p.renderMode,p.warpPoints,p.quietPhraseRotation)};
      const rendered=cropPreparedRole(preparedCache.pcm,p,0,p.clipFrames);
      if(!rendered)continue;
      const mappedPath=join(temporaryDirectory,"mapped-clip-"+index+".wav");
      await writeFile(mappedPath,encodeFloatWav32(rendered,44100));
      mappedInputByClipIndex.set(index,{path:mappedPath,inputIndex:nextInputIndex++});
      continue;
    }
    // The Instant renderer uses the fractional map endpoint. Rounding it
    // before WSOLA changes every overlap choice, even when the clip's final
    // editable duration differs by less than a millisecond. Render first,
    // then trim to the persisted timeline in the existing FFmpeg graph.
    const renderDuration=snapshot.instantMix?map.points.at(-1)!.outputMs:clip.durationMs;
    let window = makeLocalTempoMapWindow(map, decoded.sampleRate, 0, renderDuration, 0);
    if (!window || window.inputStartFrame !== 0) continue;
    const sourceStartFrame = Math.round(clip.sourceOffsetMs * decoded.sampleRate / 1_000);
    let sourceEndFrame = sourceStartFrame + window.inputEndFrame;
    if (sourceStartFrame < 0 || sourceEndFrame > decoded.frames + Math.round(decoded.sampleRate / 1000)) continue;
    // The planner stores integer milliseconds, while decoded audio can finish
    // between them. Correct at most one ms of end rounding to the actual
    // checksum-verified sample boundary; never fabricate missing audio.
    if (sourceEndFrame > decoded.frames) {
      sourceEndFrame = decoded.frames;
      const exactInputFrames = sourceEndFrame - sourceStartFrame;
      if(window.uniformStretchRatio!==undefined){
        const reconciled=reconcileRoundedUniformSourceEnd(window,exactInputFrames,decoded.sampleRate);
        if(!reconciled)continue;
        window=reconciled;
      }else{
        const previous = window.renderMap.at(-2);
        if (!previous || exactInputFrames <= previous.inputFrame) continue;
        window.inputEndFrame = exactInputFrames;
        window.renderMap[window.renderMap.length - 1] = { ...window.renderMap.at(-1)!, inputFrame: exactInputFrames };
      }
    }
    const sourcePcm = decoded.samples.subarray(sourceStartFrame * 2, sourceEndFrame * 2);
    const rendered = renderLocalTempoMapRange(sourcePcm, decoded.sampleRate, window, clip.pitchShiftSemitones ?? 0);
    if (!rendered) continue;
    const mappedPath = join(temporaryDirectory, `mapped-clip-${index}.wav`);
    await writeFile(mappedPath, encodeFloatWav32(rendered, decoded.sampleRate));
    mappedInputByClipIndex.set(index, { path: mappedPath, inputIndex: nextInputIndex++ });
  }
  assertRequiredExportClipMaps(clips,snapshot.requiredBedTempoStemIds,mappedInputByClipIndex);

  const transformedSourceIds = [...new Set(clips.flatMap((clip, index) =>
    (clip.sourceRate === null && clip.tempoSyncEnabled && !mappedInputByClipIndex.has(index)
      || clip.pitchShiftSemitones === null && clip.keySyncEnabled)
      ? [stemById.get(clip.stemAssetId)!.sourceAssetId]
      : [],
  ))];
  const analyses = transformedSourceIds.length
    ? await db.select().from(sourceAnalyses).where(inArray(sourceAnalyses.sourceAssetId, transformedSourceIds))
    : [];
  const analysisBySourceId = new Map(analyses.map((analysis) => [analysis.sourceAssetId, analysis]));
  const tempoByClip = new Map<number, { ratio: number; sourceDurationMs: number }>();
  const keyShiftByClip = new Map<number, number>();
  for (const [index, clip] of clips.entries()) {
    const stem = stemById.get(clip.stemAssetId)!;
    let sourceDurationMs = clip.durationMs;
    const usesResolvedSourceRate = clip.sourceRate !== null
      && Math.abs(clip.sourceRate - 1) >= 0.001;
    if ((usesResolvedSourceRate || clip.sourceRate === null && clip.tempoSyncEnabled)
      && !mappedInputByClipIndex.has(index)) {
      let ratio = clip.sourceRate;
      if (ratio === null) {
        const analysis = analysisBySourceId.get(stem.sourceAssetId);
        if (!analysis || analysis.projectId !== stem.projectId || analysis.status !== "complete") throw new ExportFailure("tempo_sync_analysis_missing", "Tempo sync requires complete source BPM analysis.");
        if (!Number.isFinite(analysis.bpm) || analysis.bpm! < 40 || analysis.bpm! > 300) throw new ExportFailure("tempo_sync_bpm_unavailable", "Tempo sync requires a usable source BPM.");
        ratio = tempoRatio(snapshot.tempoBpm, analysis.bpm!);
      }
      sourceDurationMs = requiredSourceDurationMs(clip.durationMs, ratio);
      tempoByClip.set(index, { ratio, sourceDurationMs });
    }
    if (clip.pitchShiftSemitones !== null) {
      // Explicit pitch on a mapped clip was already rendered by the shared
      // WSOLA/sinc path above. Do not pitch it a second time with FFmpeg.
      if (clip.pitchShiftSemitones !== 0 && !mappedInputByClipIndex.has(index)) keyShiftByClip.set(index, clip.pitchShiftSemitones);
    } else if (clip.keySyncEnabled) {
      const analysis = analysisBySourceId.get(stem.sourceAssetId);
      const resolution = resolveKeySync(analysis?.projectId === stem.projectId ? analysis.status : undefined, normaliseMusicalKey(analysis?.musicalKey), snapshot.targetKey);
      if ("errorCode" in resolution)
        throw new ExportFailure(
          resolution.errorCode,
          resolution.errorCode === "key_sync_analysis_missing" ? "Key sync requires complete source key analysis." : "Key sync requires usable source and target keys.",
        );
      keyShiftByClip.set(index, resolution.semitones);
    }
    if (!snapshot.sessionPeakMix && !mappedInputByClipIndex.has(index) && !sourceDurationFits(
      clip.sourceOffsetMs,
      clip.durationMs,
      tempoByClip.get(index)?.ratio ?? 1,
      stem.durationSeconds * 1000,
      SOURCE_DURATION_ROUNDING_TOLERANCE_MS,
    )) {
      throw new ExportFailure(
        "invalid_snapshot",
        clip.sourceRate !== null || clip.tempoSyncEnabled ? "A tempo-synced clip requires more source audio than its stem contains." : "A persisted remix clip extends beyond its source stem.",
      );
    }
  }

  await updateJob(job.id, { status: "processing", stage: "rendering" });

    const inputIndex = new Map(stems.map((stem, index) => [stem.id, index]));
    const automationByTrackId = new Map(snapshot.automation.map((lane) => [`${lane.remixTrackId}:${lane.parameter}`, lane.points]));
    const automatedTrackIds = new Set(snapshot.automation.map((lane) => lane.remixTrackId));
    const automatedTrackIndex = new Map(activeTracks.map((track, index) => [track.id, index]));
    // Desktop mix strategy (docs/desktop-runtime-plan.md): the bundled GPL
    // ffmpeg 4.1 predates `amix normalize`, so clips are apad'd to the
    // timeline and summed explicitly (amerge+pan) — mathematically identical
    // to the worker's `amix ... normalize=0 duration=longest`.
    const exactRoles=clips.some(clip=>clip.localTempoMap?.preparedRole);
    if(exactRoles&&(!clips.every(clip=>clip.localTempoMap?.preparedRole)||job.sampleRate!==44100))
      throw new ExportFailure("native_role_clock_unavailable","Native role export requires matching 44.1kHz exact clip maps on all active tracks.");
    const sessionPeakExtents=snapshot.sessionPeakMix?clips.map(clip=>{
      const initial=sessionPeakInitialFrameExtent(snapshot.sessionPeakMix!,clip.track,clip);
      const startFrame=initial?.timelineStartFrame??Math.round(clip.timelineStartMs*44.1);
      const sourceOffsetFrame=initial?.sourceOffsetFrame??Math.round(clip.sourceOffsetMs*44.1);
      const clipFrames=initial?.clipFrames??Math.round(clip.durationMs*44.1);
      if (clipFrames<=0 || sourceOffsetFrame+clipFrames>(sessionPeakFrames.get(clip.stemAssetId)??0))
        throw new ExportFailure("invalid_snapshot", "An edited Session peak mix clip exceeds its verified source sample range.");
      return {startFrame,sourceOffsetFrame,clipFrames};
    }):null;
    const timelineSamples=sessionPeakExtents?Math.max(...sessionPeakExtents.map(c=>c.startFrame+c.clipFrames)):
      exactRoles?Math.max(...clips.map(clip=>{
      const p=clip.localTempoMap!.preparedRole!;return p.timelineStartFrame+p.clipFrames;
    })):timelineSampleCount(clips,job.sampleRate);
    const filters = clips.map((clip, index) => {
      if (sessionPeakExtents) return sessionPeakStaticClipFilter({inputIndex:inputIndex.get(clip.stemAssetId)!,
        ...sessionPeakExtents[index]!,timelineFrames:timelineSamples,gain:clip.gain,trackVolume:clip.track.volume,pan:clip.track.pan,label:`clip${index}`});
      const exact=clip.localTempoMap?.preparedRole;
      if(exactRoles&&exact){
        const mapped=mappedInputByClipIndex.get(index);
        if(!mapped)throw new ExportFailure("native_role_clock_unavailable","Exact native role clip audio is missing.");
        const gains=unityPanGains(clip.track.pan);
        const automated=Boolean(clip.track.id&&automatedTrackIds.has(clip.track.id));
        if(clip.fadeInMs||clip.fadeOutMs||clip.track.id&&automationByTrackId.has(`${clip.track.id}:pan`))
          throw new ExportFailure("native_role_clock_unavailable","Native role export cannot yet preserve extra clip fades or pan automation.");
        const volume=((automated?1:clip.track.volume)*clip.gain).toFixed(6);
        return "["+mapped.inputIndex+":a]atrim=end_sample="+exact.clipFrames+",asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo,pan=stereo|c0="+gains.left+"*c0|c1="+gains.right+"*c1,volume="+volume+",adelay="+exact.timelineStartFrame+"S|"+exact.timelineStartFrame+"S,apad=whole_len="+timelineSamples+",atrim=end_sample="+timelineSamples+",aformat=sample_rates=44100:channel_layouts=stereo:sample_fmts=fltp[clip"+index+"]";
      }
      const delay = ffmpegClipDelay(clip.timelineStartMs,job.sampleRate,Boolean(snapshot.instantMix));
      const tempo = tempoByClip.get(index);
      const mappedInput = mappedInputByClipIndex.get(index);
      const sourceInputIndex = mappedInput?.inputIndex ?? inputIndex.get(clip.stemAssetId);
      const sourceStartMs = mappedInput ? 0 : clip.sourceOffsetMs;
      const sourceDurationMs = mappedInput ? clip.durationMs : (tempo?.sourceDurationMs ?? clip.durationMs);
      const keyShift = keyShiftByClip.get(index);
      const fades = ffmpegFadeFilters(clip);
      const fadeSegment = fades ? `,${fades}` : "";
      const padSegment = `,${padToTimeline(job.sampleRate, timelineSamples, clip.timelineStartMs + clip.durationMs)}`;
      const automated = Boolean(clip.track.id && automatedTrackIds.has(clip.track.id));
      if (automated) {
        const tempoSegment = tempo ? `,${atempoFilterChain(tempo.ratio)},atrim=duration=${seconds(clip.durationMs)}` : "";
        if (keyShift === undefined)
          return `[${sourceInputIndex}:a]atrim=start=${seconds(sourceStartMs)}:duration=${seconds(sourceDurationMs)},asetpts=PTS-STARTPTS${tempoSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo,volume=${clip.gain.toFixed(6)}${fadeSegment},adelay=${delay}|${delay}${padSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo:sample_fmts=fltp[clip${index}]`;
        const keyTempoSegment = tempo ? `,${atempoFilterChain(tempo.ratio)}` : "";
        return `[${sourceInputIndex}:a]atrim=start=${seconds(sourceStartMs)}:duration=${seconds(sourceDurationMs)},asetpts=PTS-STARTPTS${keyTempoSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo,${pitchFilterChain(keyShift, job.sampleRate)},atrim=duration=${seconds(clip.durationMs)},volume=${clip.gain.toFixed(6)}${fadeSegment},adelay=${delay}|${delay}${padSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo:sample_fmts=fltp[clip${index}]`;
      }
      const gains = snapshot.instantMix || snapshot.nativeSourceReconstruction
        ? unityPanGains(clip.track.pan) : panGains(clip.track.pan);
      const volume = (clip.track.volume * clip.gain).toFixed(6);
      if (keyShift === undefined) {
        const tempoSegment = tempo ? `,${atempoFilterChain(tempo.ratio)},atrim=duration=${seconds(clip.durationMs)}` : "";
        return `[${sourceInputIndex}:a]atrim=start=${seconds(sourceStartMs)}:duration=${seconds(sourceDurationMs)},asetpts=PTS-STARTPTS${tempoSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo,pan=stereo|c0=${gains.left}*c0|c1=${gains.right}*c1,volume=${volume}${fadeSegment},adelay=${delay}|${delay}${padSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo:sample_fmts=fltp[clip${index}]`;
      }
      const tempoSegment = tempo ? `,${atempoFilterChain(tempo.ratio)}` : "";
      return `[${sourceInputIndex}:a]atrim=start=${seconds(sourceStartMs)}:duration=${seconds(sourceDurationMs)},asetpts=PTS-STARTPTS${tempoSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo,${pitchFilterChain(keyShift, job.sampleRate)},atrim=duration=${seconds(clip.durationMs)},pan=stereo|c0=${gains.left}*c0|c1=${gains.right}*c1,volume=${volume}${fadeSegment},adelay=${delay}|${delay}${padSegment},aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo:sample_fmts=fltp[clip${index}]`;
    });
    const nativeAutomationInputArgs:string[]=[];
    let nativeAutomationInputs=0;
    const trackBusLabels = new Map<string, string>();
    for (const [trackId, trackIndex] of automatedTrackIndex) {
      if (!trackId || !automatedTrackIds.has(trackId)) continue;
      const track = activeTracks[trackIndex];
      const clipLabels = clips.flatMap((clip, clipIndex) => (clip.track.id === trackId ? [`[clip${clipIndex}]`] : []));
      if (!clipLabels.length) continue;
      const trackLabel = `track${trackIndex}`;
      if(exactRoles){
        // Exact role clips retain their persisted sample clock. Volume is
        // evaluated per arrangement sample, not per FFmpeg packet/frame.
        const points=automationByTrackId.get(`${trackId}:volume`)??[];
        const evaluate=nativeVolumeEvaluator(points,track.volume);
        const gainPath=join(temporaryDirectory,`native-volume-${trackIndex}.f32`);
        const fd=await open(gainPath,"w");
        try{
          const block=Buffer.alloc(job.sampleRate*8);
          for(let at=0;at<timelineSamples;at+=job.sampleRate){
            const count=Math.min(job.sampleRate,timelineSamples-at);
            for(let n=0;n<count;n++){
              const value=evaluate((at+n)*1000/job.sampleRate);
              block.writeFloatLE(value,n*8);block.writeFloatLE(value,n*8+4);
            }
            await fd.writeFile(block.subarray(0,count*8));
          }
        }finally{await fd.close();}
        const gainIndex=stems.length+mappedInputByClipIndex.size+nativeAutomationInputs++;
        nativeAutomationInputArgs.push("-f","f32le","-ar",String(job.sampleRate),"-ac","2","-i",gainPath);
        const raw=trackLabel+"raw",gain=trackLabel+"gain";
        filters.push(...mixSumFilters(clipLabels,raw),`[${gainIndex}:a]aformat=sample_rates=44100:channel_layouts=stereo:sample_fmts=fltp[${gain}]`,
          `[${raw}][${gain}]amultiply[${trackLabel}]`);
      }else filters.push(
        ...automatedTrackBusFilters(
          clipLabels,
          trackLabel,
          automationByTrackId.get(`${trackId}:volume`) ?? [],
          automationByTrackId.get(`${trackId}:pan`) ?? [],
          track.volume,
          track.pan,
          Boolean(snapshot.instantMix || snapshot.nativeSourceReconstruction),
        ),
      );
      trackBusLabels.set(trackId, `[${trackLabel}]`);
    }
    const backingIds = new Set(snapshot.instantMix?.contract.backingTrackIds ?? []);
    const backingLabels: string[] = [];
    const topLabels: string[] = [];
    for (const [index,clip] of clips.entries()) {
      const labels = clip.track.id && backingIds.has(clip.track.id) ? backingLabels : topLabels;
      if (clip.track.id && trackBusLabels.has(clip.track.id)) {
        labels.push(trackBusLabels.get(clip.track.id)!);
        trackBusLabels.delete(clip.track.id);
      } else if (!(clip.track.id && automatedTrackIds.has(clip.track.id))) labels.push(`[clip${index}]`);
    }
    // Apply automatic ducking to the backing bus, AFTER editable clip/track
    // gains and delivery-space automation. No stem audio is baked or replaced.
    // Stream the gain signal in bounded blocks instead of a huge FFmpeg command.
    let duckInputArgs: string[] = [];
    if (snapshot.instantMix && backingLabels.length) {
      const duckPath = join(temporaryDirectory, "instant-gain.f32");
      const fd = await open(duckPath, "w");
      try {
        const block = Buffer.alloc(job.sampleRate * 8);
        for (let at=0;at<timelineSamples;at+=job.sampleRate) {
          const count=Math.min(job.sampleRate,timelineSamples-at);
          for(let n=0;n<count;n++){
            const value=instantMixGainAt(snapshot.instantMix,at+n,job.sampleRate);
            block.writeFloatLE(value,n*8); block.writeFloatLE(value,n*8+4);
          }
          await fd.writeFile(block.subarray(0,count*8));
        }
      } finally { await fd.close(); }
      const duckIndex = stems.length + mappedInputByClipIndex.size + nativeAutomationInputs;
      duckInputArgs = ["-f","f32le","-ar",String(job.sampleRate),"-ac","2","-i",duckPath];
      filters.push(...mixSumFilters(backingLabels,"instantbacking"));
      filters.push(`[${duckIndex}:a]aformat=sample_rates=${job.sampleRate}:channel_layouts=stereo:sample_fmts=fltp[instantgain]`);
      filters.push("[instantbacking][instantgain]amultiply[instantducked]");
      topLabels.push("[instantducked]");
    } else topLabels.push(...backingLabels);
    filters.push(...mixSumFilters(topLabels, "premaster"));
    // The mix runs in float; convert to the encoder's 16-bit format inside
    // the graph so the requantization applies high-pass-shaped TPDF dither
    // (aresample) instead of truncating.
    // The preview uses nearest-frame rounding. Clip filters and FFmpeg's
    // millisecond durations may otherwise produce a surplus/missing frame
    // at the end of an odd-length arrangement. Pin the mixed stream to
    // the same exact output frame count before quantizing it.
    if (snapshot.sessionPeakMix) filters.push(`[premaster]volume=${snapshot.masterVolume},apad=whole_len=${timelineSamples},atrim=end_sample=${timelineSamples},aformat=sample_fmts=flt:channel_layouts=stereo[mix]`);
    else filters.push(`[premaster]volume=${snapshot.masterVolume.toFixed(6)},apad=whole_len=${timelineSamples},atrim=end_sample=${timelineSamples},aresample=out_sample_fmt=s16:dither_method=triangular_hp[mix]`);

    const outputPath = join(temporaryDirectory, "export.wav");
    const premasterPath = join(temporaryDirectory,"session-premaster.f32");
    const args = [
      "-y",
      ...stems.flatMap((stem) => ["-i", inputPaths.get(stem.id)!]),
      ...[...mappedInputByClipIndex.values()].flatMap((mapped) => ["-i", mapped.path]),
      ...nativeAutomationInputArgs,
      ...duckInputArgs,
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[mix]",
      "-vn",
      "-c:a",
      snapshot.sessionPeakMix ? "pcm_f32le" : "pcm_s16le",
      "-ar",
      String(job.sampleRate),
      "-ac",
      String(job.channels),
      ...(snapshot.sessionPeakMix?["-f","f32le",premasterPath]:[outputPath]),
    ];
    const ffmpeg = await requireTool("ffmpeg");
    await exec(ffmpeg.path, args, { cwd: temporaryDirectory });
    if (snapshot.sessionPeakMix) {
      const limitedPath=join(temporaryDirectory,"session-limited.f32");
      await renderOfflineStereoPeak({inputPath:premasterPath,outputPath:limitedPath,frames:timelineSamples,
        sampleRate:job.sampleRate,ceiling:snapshot.sessionPeakMix.ceiling});
      await exec(ffmpeg.path,["-y","-f","f32le","-ar",String(job.sampleRate),"-ac","2","-i",limitedPath,
        "-af","aresample=out_sample_fmt=s16:dither_method=triangular_hp","-c:a","pcm_s16le","-ar",String(job.sampleRate),"-ac","2",outputPath],{cwd:temporaryDirectory});
      // Quantization must preserve the exact sample extent, including the
      // final lookahead-drained samples. FFmpeg WAV may include metadata
      // chunks; probeAudio rounds duration to ms and cannot prove this.
      const fd=await open(outputPath,"r");
      try {
        const stat=await fd.stat(), header=new Uint8Array(Math.min(stat.size,65536));
        const read=await fd.read(header,0,header.length,0);
        const wav=read.bytesRead===header.length?parsePcm16WavHeader(header.buffer,stat.size):null;
        if (!wav || wav.sampleRate!==job.sampleRate || wav.channels!==2 || wav.dataBytes!==timelineSamples*4)
          throw new ExportFailure("session_peak_mix_render_failed", "The Session peak mix encoder changed the exact render extent.");
      } finally {await fd.close();}
    }

    await updateJob(job.id, { status: "finalizing", stage: "validating" });
    const metadata = await validateAudio(outputPath);
    const checksum = await checksumFile(outputPath);
    storedKey = privateObjectKey(job.projectId, "export", "wav");
    await storage.putFile(storedKey, outputPath, "audio/wav");

    await db.transaction(async (tx) => {
      await tx.insert(exportAssets).values({
        projectId: job.projectId,
        exportJobId: job.id,
        remixVersionId: version.id,
        storageKey: storedKey!,
        filename: `remix-${version.id}.wav`,
        checksumSha256: checksum,
        durationSeconds: Math.max(1, Math.round(metadata.durationSeconds)),
        sampleRate: metadata.sampleRate,
        channels: metadata.channels,
        codec: metadata.codec,
        format: "wav",
        fileSizeBytes: metadata.sizeBytes,
      });
      await tx.update(exportJobs).set({ status: "complete", stage: "complete", completedAt: new Date(), updatedAt: new Date() }).where(eq(exportJobs.id, job.id));
    });
    complete = true;
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 1800) : "Unknown export failure.";
    await updateJob(job.id, {
      status: "failed",
      stage: "failed",
      errorCode: error instanceof ExportFailure ? error.code : "export_failed",
      errorMessage: message,
      completedAt: new Date(),
    });
    throw error;
  } finally {
    if (!complete && storedKey) await storage.delete(storedKey).catch(() => undefined);
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}
