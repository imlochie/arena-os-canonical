"use client";
import { sectionMeasurementGrid } from "@workspace/arena/lib/waveyard/types/section-clock-witness";
import {capturePickerChoiceLease} from "./picker-choice-authority";
import { ordinaryRecoveryBankFor } from "@workspace/arena/lib/waveyard/native-poisoned-bank-recovery";
import { ordinarySessionClockPolicy } from "./ordinary-session-clock-policy";
import { nativeCorrectionBankFor } from "@workspace/arena/lib/waveyard/native-bank-correction";


import Link from "@/routing/Link";
import { resolveCompleteBedAuthority, canUseRawDonorBedKey } from "@workspace/arena/lib/waveyard/library/complete-bed-authority";
import { LeadComparison, leadTime, type LeadPreview } from "./LeadComparison";
import { captureKeptLeadGeometry,type KeptClockHandoff } from "@workspace/arena/lib/waveyard/library/kept-lead-geometry";
import { constantLeadSpan, firstRhythmGap, planLeadGroove } from "@workspace/arena/lib/waveyard/library/lead-groove";
import { makeLeadClockRoute, readLeadClockWitness, resolveLeadClockGrids, witnessMatchesBanks, witnessedLeadRoute, type LeadClockFitRoute, type LeadClockBank } from "@workspace/arena/lib/waveyard/library/lead-clock-witness";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LibraryTrackSummary } from "@workspace/api-client-react";
import {
  useStemTransport,
  normalizeSessionPlaybackRate,
  supportsLiveKeyMatching,
  supportsSessionPitchModes,
  SESSION_PLAYBACK_RATE_MAX,
  SESSION_PLAYBACK_RATE_MIN,
  type ChannelMeter,
  type MixerValues,
  SessionAudioAssetPool,
  type SessionAudioMediaLease,
} from "@workspace/arena/lib/waveyard/useStemTransport";
import {
  assessRecipientVocalLayerEnergy,
  fittedBassPreparationRatio,
  estimateLiveStemPitchLockMemory,
  LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES,
  recipientVocalLayerEnergyMessage,
  type LiveStemSwapResult,
  type RecipientVocalLayerEnergyCheck,
} from "@workspace/arena/lib/waveyard/live-stem-layers";
import {
  hasReliableSessionBeatEvidence,
  hasReliableSessionDownbeatEvidence,
  nextSessionBarLoop,
  nextSessionBeatLoop,
  SESSION_DJ_BAR_LENGTHS,
  SESSION_DJ_LOOP_LENGTHS,
} from "@workspace/arena/lib/waveyard/session-dj-controls";
import { useHardwareMediaKeys } from "@workspace/arena/lib/waveyard/stem2";
import { isMultiPassSeparationPhase, normalizeStemMix } from "@workspace/arena/lib/waveyard/library/model";
import type { SourceSection } from "@workspace/arena/lib/waveyard/types/source-sections";
import {
  localStorageSessionSaveJournal,
  sessionSavePatchAgainstPending,
  sessionSavePatchForTrack,
  SessionSaveQueue,
} from "@workspace/arena/lib/waveyard/library/session-save-queue";
import Stem2Panel from "@/components/waveyard/stem2/Stem2Panel";
import { boundDiscoveryDrumTexture, camelotCodeForKey, hasDiscoveryConfidence, discoverySourceEvidence, discoveryTempoConflict,type DiscoveryEvidence,type DiscoveryDrumTextureTarget } from "@workspace/arena/lib/waveyard/library/camelot-wheel";
import CamelotWheel from "./CamelotWheel";
import SessionKeyMatchingControls from "./SessionKeyMatchingControls";
import LiveStemSwapPicker, {
  type LiveStemDonorOption,
  type LiveStemEntryReviewEvidence,
  type LiveStemPreparationOption,
} from "./LiveStemSwapPicker";
import LocalSessionPairing from "./LocalSessionPairing";
import { resolveSessionPersistenceCue, type BoundSessionCue } from "./session-persistence-cue";
import type { LocalRemoteCommand } from "./local-session-crypto";
import {
  automaticCueTiming,
  authoritativeAutomaticTransitionCue,
  authoritativeTransitionStart,
  resolveSessionTransitionClock,
  remainingTransitionWallSeconds,
  bindIsolatedDrumTempoToStem,
  compatibilityEvidence,
  crossfadeCancel,
  crossfadeEnvelope,
  hasReliableLiveStemBeatEvidence,
  hasReliableLiveStemTempoEvidence,
  isHalfDoubleTempoPair,
  hasUsableLiveDrumTempoDonor,
  keyCompatibilityEvidence,
  liveStemTempoStretchRatio,
  liveStemBeatOffsetSeconds,
  liveStemDownbeatOffsetSeconds,
  projectLiveStemGridToCommonClock,
  resolveLiveRecipientVocalTiming,
  resolveLiveStemSectionClock,
  liveStemDonorEntryOffsetSeconds,
  liveStemSectionAlignment,
  liveStemSectionAlignmentCandidates,
  liveStemCandidateDonorEntryMs,
  liveStemAutomaticEntryChoice,
  matchUpcomingVocalEntry,
  chooseLiveBassPassage,
  chooseLiveDrumPassage,
  findLivePassages,
  fittedLevelGain,
  suggestLaterInstrumentCueMs,
  sameVocalTakePitch,
  planRecipientDrumRests,
  recipientDrumRestOptions,
  type FittedBacking,
  resolveLiveStemDonorOffset,
  nearestEntryEvidenceMs,
  normalizeManualTempoBpm,
  resolveLiveDrumTempoMaster,
  savedLeadFitPinsClock,
  resolveSavedFitStretchRatio,
  validSavedFitGain,
  selectLiveTempoAnalysis,
  nextSessionTrack,
  sessionMediaBankReachedEnd,
  scaleCrossfadeStemVolumes,
  tempoCompatibility,
  validateStemSwap,
  normalizeTransitionConfig,
  shouldEnableSessionMixCorrection,
  sessionMixCorrectionEnvelope,
  type TransitionConfig,
  type TransitionMode,
  type LiveStemSectionAlignmentBasis,
  type LiveStemSectionAlignmentCandidate,
} from "@workspace/arena/lib/waveyard/library/session-logic";
import {
  resolveSessionKeyMatch,
  resolveInstrumentalBedVocalCorrection,
  shiftMusicalKey,
  type SessionKeyMode,
  type SessionKeyShifts,
} from "@workspace/arena/lib/waveyard/library/session-key-matching";
import { absoluteDonorPitch, queuedNativeDeckKeyAvailable, resolveQueuedNativeDeckKeyMatch, queuedDeckShiftToPersist } from "@workspace/arena/lib/waveyard/library/absolute-donor-pitch";
import {
  defaultPerformance,
  PERFORMANCE_MINIMUM_LEAD_SECONDS,
  nextPerformanceBoundary,
  planLiveStemSwapBoundary,
  performMix,
  performanceTick,
  type PerformanceAction,
  type PerformanceSettings,
  type PerformanceSnap,
} from "@workspace/arena/lib/waveyard/library/performance";
import {
  publishWaveyardLibraryTrackChange,
  publishWaveyardQueueChange,
  publishWaveyardTransportChange,
  subscribeToWaveyardQueueChanges,
  subscribeToWaveyardResume,
  type WaveyardRemoteTransport,
} from "./queue-sync";

// ---------------------------------------------------------------------------
// Types mirrored from the session API payload.
// ---------------------------------------------------------------------------

const SESSION_MASTER_LEVEL_STORAGE_KEY = "waveyard:session-master-level:v1";
const SESSION_TEMPO_CORRECTIONS_STORAGE_KEY = "waveyard:session-tempo-corrections:v1";

function readStoredSessionMasterLevel(): number {
  if (typeof window === "undefined") return 1;
  try {
    const stored = window.localStorage.getItem(SESSION_MASTER_LEVEL_STORAGE_KEY);
    if (stored === null) return 1;
    const value = Number(stored);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  } catch {
    return 1;
  }
}

type IsolatedDrumTempo = {
  bpm: number;
  bpmConfidence: number;
  beatGridMs: number[];
  beatConfidence: number;
  stemAssetId: string;
  sourceChecksumSha256: string;
  stemChecksumSha256: string;
  analysisEngine: string;
  analysisEngineVersion: string;
};

interface SessionTrackItem {
  id: string;
  position: number;
  queueItemId: string | null;
  track: { id: string; title: string; artist: string; durationSeconds: number; labels?: string[]; vocalPitchTarget?: LibraryTrackSummary["vocalPitchTarget"] };
  sourceAssetId: string | null;
  stems: Array<{ id: string; stemType: string; engine: string; durationSeconds: number; checksumSha256?:string;separationJobId?:string;localExactPcmRange?:true;pcmGeometry?:{frames:number;sampleRate:number;channels:number} }>;
  mixCorrectionAssetId: string | null;
  playback: { assetIds: string[]; kind: "stems" | "source" } | null;
  playbackPreference: "source" | "stems" | null;
  stemMix: Record<string, number>;
  transition: TransitionConfig;
  analysis: {
    bpm: number | null;
    bpmConfidence: number | null;
    beatConfidence: number | null;
    downbeatConfidence: number | null;
    keyConfidence: number | null;
    musicalKey: string | null;
    beatGridMs: number[] | null;
    downbeatGridMs: number[] | null;
    isolatedDrumTempo: IsolatedDrumTempo | null;
    vocalRoleCoverage?: DiscoveryEvidence["vocalRole"];
    drumTextureProfile?: DiscoveryEvidence["drumTexture"];
    isolatedDrumTempoStatus: "not_applicable" | "queued" | "processing" | "complete" | "failed" | "unavailable";
    sections: SourceSection[] | null;
    sectionOrdinalClock?: {beatsMs:number[]; confidence:number|null; durationMs:number; sourceChecksumSha256:string|null} | null;
    vocalActivityStartsMs: { startMs: number; confidence: number }[] | null;
    vocalActivityIntervals: { startMs: number; endMs: number; confidence: number }[] | null;
    voicedPhraseStartsMs: { startMs: number; confidence: number }[] | null;
    voicedPhraseIntervals: { startMs: number; endMs: number; confidence: number }[] | null;
  } | null;
}

type SessionTrackAnalysis = NonNullable<SessionTrackItem["analysis"]>;
// An older server can omit the new field. This is not an in-process
// diagnostic fixture: browser ordinal consumers must fail closed.
function strictSectionAnalysis<T extends SessionTrackAnalysis | null | undefined>(analysis: T): T {
  return analysis && analysis.sectionOrdinalClock === undefined
    ? {...analysis,sectionOrdinalClock:null} : analysis;
}
type DonorEntryAnalysisEvidence = {
  analysis: SessionTrackAnalysis | null;
  vocalStemDurationMs: number | null;
};

type FitPassageDonor = Pick<SessionTrackItem, "track" | "stems" | "analysis">;

function measuredVocalStemDurationMs(
  stems: readonly { stemType: string; durationSeconds: number }[] | undefined,
): number | null {
  const seconds = stems?.find((stem) => stem.stemType === "vocals")?.durationSeconds;
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
    ? Math.round(seconds * 1_000)
    : null;
}

function liveStemAssetUrl(stemIdOrUrl: string): string {
  if (stemIdOrUrl.startsWith("/api/assets/")) {
    return `/api/assets/${stemIdOrUrl.replace(/^(?:\/api\/assets\/)+/, "")}`;
  }
  return `/api/assets/${encodeURIComponent(stemIdOrUrl)}`;
}

function liveStemAssetId(stemIdOrUrl: string): string {
  return stemIdOrUrl.replace(/^(?:\/api\/assets\/)+/, "");
}

function needsDetailedDonorEntryAnalysis(analysis: SessionTrackAnalysis | null): boolean {
  if (analysis === null
    || !Array.isArray(analysis.vocalActivityStartsMs)
    || !Array.isArray(analysis.vocalActivityIntervals)
    || !Array.isArray(analysis.voicedPhraseStartsMs)
    || !Array.isArray(analysis.voicedPhraseIntervals)
    || !Array.isArray(analysis.sections)) return true;
  return analysis.sections.some((section) => section.passageFingerprint == null);
}

interface SessionDetail {
  id: string;
  name: string;
  currentSessionTrackId: string | null;
  positionSeconds: number;
  keyMatchMode?: SessionKeyMode;
  keyShifts?: SessionKeyShifts;
  tracks: SessionTrackItem[];
  swaps: Array<{
    id: string;
    sessionTrackId: string;
    stemType: string;
    fromTrackId: string;
    toTrackId: string;
    fromStemAssetId: string | null;
    toStemAssetId: string | null;
    atSeconds: number;
    donorEntryOffsetMs: number | null;
    passageShift?: number | null;
    fittedStretchRatio?: number | null;
    fittedGain?: number | null;
    grooveAnchorTrackId?: string | null;
    grooveAnchorStemAssetId?: string | null;
    grooveCorrection?: {
      status: "measured" | "unavailable";
      correctionMs: number;
      comparedOnsets: number;
      beforeErrorMs: number | null;
      afterErrorMs: number | null;
      reason: string;
    } | null;
    createdAt: string;
    donorTrack?: {
      id: string;
      title: string;
      durationSeconds: number;
      stems: Array<{ id: string; stemType: string; durationSeconds: number; engine?: string; checksumSha256?:string;separationJobId?:string;pcmGeometry?:{frames:number;sampleRate:number;channels:number} }>;
      analysis?: SessionTrackItem["analysis"];
    } | null;
  }>;
  createdAt: string;
  updatedAt: string;
}

type TempoAnalysis = {
  bpm: number | null;
  bpmConfidence?: number | null;
  beatConfidence?: number | null;
  beatGridMs?: number[] | null;
  isolatedDrumTempo?: IsolatedDrumTempo | null;
} | null;
type ManualTempoCorrections = Record<string, number>;

function readSessionTempoCorrections(sessionId: string): ManualTempoCorrections {
  if (typeof window === "undefined") return {};
  try {
    const stored = window.localStorage.getItem(`${SESSION_TEMPO_CORRECTIONS_STORAGE_KEY}:${sessionId}`);
    if (stored === null) return {};
    const parsed = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).flatMap(([trackId, value]) => {
      const bpm = normalizeManualTempoBpm(value);
      return trackId.length > 0 && bpm !== null ? [[trackId, bpm]] : [];
    }));
  } catch {
    return {};
  }
}

function tempoForTrack(
  trackId: string,
  analysis: TempoAnalysis | undefined,
  corrections: ManualTempoCorrections,
) {
  const correction = corrections[trackId];
  const corrected = correction !== undefined;
  const selected = selectLiveTempoAnalysis({
    bpm: analysis?.bpm ?? null,
    bpmConfidence: analysis?.bpmConfidence ?? null,
    beatConfidence: analysis?.beatConfidence ?? null,
    beatGridMs: analysis?.beatGridMs ?? null,
    isolatedDrumTempo: analysis?.isolatedDrumTempo ?? null,
  });
  const manualGridAgrees = !corrected || (
    selected.bpm !== null && Math.abs(correction - selected.bpm) / selected.bpm <= 0.08
  );
  return {
    bpm: corrected ? correction : selected.bpm,
    confidence: corrected ? 1 : selected.bpmConfidence,
    beatConfidence: manualGridAgrees ? selected.beatConfidence : null,
    beatGridMs: manualGridAgrees ? selected.beatGridMs : null,
    evidenceSource: corrected ? "manual" as const : selected.evidenceSource,
    automaticBpm: selected.bpm,
    corrected,
  };
}

function vocalPulseGrids(role: string, lead: ReturnType<typeof tempoForTrack>, donor: ReturnType<typeof tempoForTrack>) {
  if (role !== "vocals" || lead.evidenceSource !== "isolated-drums" || donor.evidenceSource !== "isolated-drums"
    || !lead.beatGridMs || !donor.beatGridMs) return undefined;
  return [lead.beatGridMs, donor.beatGridMs] as const;
}

function savedKeyShiftFor(item: SessionTrackItem | null, shifts: SessionKeyShifts): number {
  if (item === null) return 0;
  const saved = shifts[item.id];
  return saved?.trackId === item.track.id ? saved.semitones : 0;
}

function keyShiftsForTracks(shifts: SessionKeyShifts, tracks: SessionTrackItem[]): SessionKeyShifts {
  const tracksById = new Map(tracks.map((item) => [item.id, item.track.id]));
  return Object.fromEntries(Object.entries(shifts).filter(([sessionTrackId, shift]) =>
    tracksById.get(sessionTrackId) === shift.trackId));
}

function stemsPlaybackTarget(item: SessionTrackItem): SessionTrackItem | null {
  const stems = item.stems.filter((stem) => stem.engine !== "passthrough-unseparated");
  if (stems.length === 0) return null;
  return {
    ...item,
    playback: {
      kind: "stems",
      assetIds: [
        ...stems.map((stem) => stem.id),
        ...(item.mixCorrectionAssetId ? [item.mixCorrectionAssetId] : []),
      ],
    },
    playbackPreference: "stems",
  };
}

interface PendingLiveSwap {
  swapId: string;
  requestSequence: number;
  selectedAt: number;
  sessionTrackId: string;
  stemType: string;
  donorTitle: string;
  savePending?: boolean;
  cancelRequested?: boolean;
  retryDonor: {
    id: string;
    title: string;
    stems?: SessionTrackItem["stems"];
    bpm?: number | null;
    bpmConfidence?: number | null;
    beatConfidence?: number | null;
    analysis?: TempoAnalysis;
    donorEntryOffsetMs?: number | null;
    passageShift?: number | null;
    fittedStretchRatio?: number | null;
    fittedGain?: number | null;
    atSeconds?: number;
  };
  previousSwap?: SessionDetail["swaps"][number];
  failed?: boolean;
}

interface FailedLiveSwap {
  sessionTrackId: string;
  stemType: string;
  selectedAt: number;
  message: string;
  donor: PendingLiveSwap["retryDonor"];
}

interface SwapMutationScope {
  sessionId: string;
  sessionTrackId: string;
  stemType: string;
  requestSequence?: number;
}

function swapMutationKey(scope: SwapMutationScope) {
  return `${scope.sessionId}:${scope.sessionTrackId}:${scope.stemType}`;
}

interface PendingPerformance {
  itemId: string;
  deckIndex: 0 | 1;
  snap: PerformanceSnap;
  target: number;
  previous: number;
  actions: PerformanceAction[];
}

interface TemporaryIsolation {
  itemId: string;
  stemType: string;
  level: number;
}

type LibraryTrackOption = Pick<
  LibraryTrackSummary,
  "id" | "title" | "artist" | "durationSeconds" | "analysis" | "stemAvailability" | "vocalPitchTarget"
>;

export function getPersistedSwapSetup(
  session: SessionDetail | null,
  item: SessionTrackItem | null,
  library: LibraryTrackOption[],
  cancelledSwapIds: Set<string>,
  tempoCorrections: ManualTempoCorrections,
  keyMode: SessionKeyMode,
  deckSemitones: number,
  manualPlaybackRate: number,
) {
  const swaps: Record<string, string> = {};
  const tempoStretchRatios: Record<string, number> = {};
  const beatOffsets: Record<string, number> = {};
  const donorBeatGrids: Record<string, number[]> = {};
  const alignmentBases: Record<string, LiveStemSectionAlignmentBasis | "downbeat-phase"> = {};
  const grooveCorrectionsMs: Record<string, number> = {};
  const keyCorrections: Record<string, number> = {};
  const fittedGains: Record<string, number> = {};
  const keyMatchStatuses: Record<string, string> = {};
  if (session === null || item === null) {
    return {
      swaps,
      tempoStretchRatios,
      beatOffsets,
      donorBeatGrids,
      alignmentBases,
      grooveCorrectionsMs,
      keyCorrections,
      fittedGains,
      keyMatchStatuses,
      tempoMasterRate: 1,
      tempoMasterBpm: null,
      tempoMasterConfidence: null,
      tempoMasterReference: null,
      keyReferenceTitle: null,
      rhythmClockBeatGridMs: null,
      rhythmClockBeatConfidence: null,
      rhythmClockDownbeatGridMs: null,
      rhythmClockDownbeatConfidence: null,
      sectionClock: {
        beatGridMs: null,
        beatConfidence: null,
        sections: null,
        basis: "recipient-structure",
      },
      tempoMasterStatus: "Current track remains the tempo reference.",
      keyMasterStatus: "Current track remains the key reference.",
      keyReferenceKey: null,
      keyReferenceConfidence: null,
      sourceKeyShiftSemitones: null,
      fullBedDonorTrackId: null,
      hasInstrumentalSwap: false,
    };
  }

  const activeSwaps = session.swaps.filter((swap) =>
    swap.sessionTrackId === item.id && !cancelledSwapIds.has(swap.id),
  );
  const savedWitness = item.transition?.leadClock?.witness;
  const witnessedPartner = savedWitness && session.tracks.find(t => t.track.id === savedWitness.guest.trackId);
  const acceptedWitness = savedWitness && witnessedPartner && witnessMatchesBanks(savedWitness,
    {trackId:item.track.id,stemAssetIds:item.stems.map(s=>s.id),mixCorrectionAssetId:item.mixCorrectionAssetId},
    {trackId:witnessedPartner.track.id,stemAssetIds:witnessedPartner.stems.map(s=>s.id),mixCorrectionAssetId:witnessedPartner.mixCorrectionAssetId}) ? savedWitness : null;
  const findDonorStem = (swap: SessionDetail["swaps"][number]) => {
    const donor = session.tracks.find((track) => track.track.id === swap.toTrackId);
    const stems = donor?.stems ?? swap.donorTrack?.stems ?? [];
    // The saved asset identity is authoritative. Never silently substitute a
    // different same-role stem if the selected donor asset has disappeared.
    if (swap.toStemAssetId !== null) {
      return stems.find((stem) => stem.id === swap.toStemAssetId)
        ?? swap.donorTrack?.stems.find((stem) => stem.id === swap.toStemAssetId)
        ?? null;
    }
    return stems.find((stem) => stem.stemType === swap.stemType) ?? null;
  };
  const bedAuthority = resolveCompleteBedAuthority(item.track.id, item.stems, activeSwaps.map((swap) => {
    const donor = session.tracks.find((track) => track.track.id === swap.toTrackId);
    const bank = donor?.stems ?? (swap.donorTrack?.id === swap.toTrackId ? swap.donorTrack.stems : []);
    return { stemType: swap.stemType, donorTrackId: swap.toTrackId,
      donorAssetId: swap.toStemAssetId, donorBank: bank };
  }));
  const fullBedDonorTrackId = bedAuthority.donorTrackId;
  const bedSwaps = fullBedDonorTrackId === null
    ? []
    : bedAuthority.roles.map(role => activeSwaps.find(swap =>
      swap.stemType === role && swap.toTrackId === fullBedDonorTrackId));
  const bedDonorItem = fullBedDonorTrackId === null
    ? null
    : session.tracks.find((track) => track.track.id === fullBedDonorTrackId) ?? null;
  const bedDonorSwap = fullBedDonorTrackId === null
    ? null
    : activeSwaps.find((swap) => swap.toTrackId === fullBedDonorTrackId) ?? null;
  const hasInstrumentalSwap = bedAuthority.hasInstrumentalSwap;
  const currentTrackHasCompleteBed = bedAuthority.nativeComplete;
  const rawDonorBedKeyAllowed = canUseRawDonorBedKey(bedAuthority, activeSwaps.map(swap => ({ stemType: swap.stemType, donorTrackId: swap.toTrackId, atSeconds: swap.atSeconds, passageShift: swap.passageShift })));
  const bedKeyAnalysis = fullBedDonorTrackId !== null && !rawDonorBedKeyAllowed
    ? null
    : bedDonorItem?.analysis ?? bedDonorSwap?.donorTrack?.analysis
      ?? library.find((track) => track.id === fullBedDonorTrackId)?.analysis
      ?? (currentTrackHasCompleteBed ? item.analysis : null);
  const vocalSwap = activeSwaps.find((swap) => swap.stemType === "vocals") ?? null;
  const drumSwapCandidate = activeSwaps.find((swap) => swap.stemType === "drums") ?? null;
  const drumCandidateStem = drumSwapCandidate === null ? null : findDonorStem(drumSwapCandidate);
  // A stale/missing/passthrough selection cannot retime the whole receiving
  // deck. The verified donor audio must be the source of that decision.
  const drumSwap = hasUsableLiveDrumTempoDonor(drumCandidateStem)
    ? drumSwapCandidate
    : null;
  const recipientTempo = tempoForTrack(item.track.id, item.analysis, tempoCorrections);
  const drumDonor = drumSwap === null
    ? null
    : session.tracks.find((track) => track.track.id === drumSwap.toTrackId) ?? null;
  const drumDonorAnalysis = drumDonor?.analysis ?? drumSwap?.donorTrack?.analysis ?? null;
  const drumDonorSummaryAnalysis = library.find((track) => track.id === drumSwap?.toTrackId)?.analysis ?? null;
  const drumDonorAnalysisForSelectedStem = drumDonorAnalysis ?? drumDonorSummaryAnalysis;
  const boundDrumDonorAnalysis = drumDonorAnalysisForSelectedStem === null
    ? null
    : bindIsolatedDrumTempoToStem(
      drumDonorAnalysisForSelectedStem,
      drumCandidateStem?.id ?? null,
    );
  const drumDonorTempo = drumSwap === null
    ? null
    : tempoForTrack(drumSwap.toTrackId, boundDrumDonorAnalysis ?? undefined, tempoCorrections);
  const tempoEvidence = {
    recipientBpmConfidence: recipientTempo.confidence,
    donorBpmConfidence: drumDonorTempo?.confidence,
    recipientBeatConfidence: recipientTempo.beatConfidence,
    donorBeatConfidence: drumDonorTempo?.beatConfidence,
  };
  // An explicit drum fit was measured against the lead clock. Keep that
  // clock rather than changing the song tempo after selecting the passage.
  const savedFitClockLocked = activeSwaps.some(swap => swap.fromTrackId===item.track.id
    && savedLeadFitPinsClock(swap,item.stems,findDonorStem(swap)));
  const keepLeadDrumTempo = drumSwap?.passageShift === 0 && drumSwap.donorEntryOffsetMs != null;
  const tempoMaster = drumSwap && drumDonorTempo
    ? resolveLiveDrumTempoMaster(recipientTempo.bpm, drumDonorTempo.bpm, tempoEvidence, savedFitClockLocked ? "saved-role-fit" : keepLeadDrumTempo)
    : null;
  const proposedMasterRate = tempoMaster?.master === "donor-drums" ? tempoMaster.playbackRate : 1;
  const proposedEffectiveRate = manualPlaybackRate * proposedMasterRate;
  const masterWouldExceedPlaybackBounds = tempoMaster?.master === "donor-drums"
    && normalizeSessionPlaybackRate(proposedEffectiveRate) !== proposedEffectiveRate;
  const tempoMasterRate = tempoMaster?.master === "donor-drums" && !masterWouldExceedPlaybackBounds
    ? tempoMaster.playbackRate
    : 1;
  const drumTempoMasterActive = tempoMaster?.master === "donor-drums" && !masterWouldExceedPlaybackBounds;
  const rhythmClockStretchRatio = drumTempoMasterActive ? tempoMasterRate : 1;
  const drumRhythmIsolated = drumDonorTempo?.evidenceSource === "isolated-drums";
  const rhythmClockSourceBeatGrid = drumRhythmIsolated
    ? drumDonorTempo?.beatGridMs
    : drumDonorAnalysis?.beatGridMs ?? drumDonorTempo?.beatGridMs;
  const rhythmClockBeatGridMs = drumTempoMasterActive
    ? projectLiveStemGridToCommonClock(
      rhythmClockSourceBeatGrid,
      rhythmClockStretchRatio,
    )
    : recipientTempo.beatGridMs;
  const rhythmClockBeatConfidence = drumTempoMasterActive
    ? drumRhythmIsolated
      ? drumDonorTempo?.beatConfidence ?? null
      : drumDonorAnalysis?.beatConfidence ?? drumDonorTempo?.beatConfidence ?? null
    : recipientTempo.beatConfidence;
  const rhythmClockDownbeatGridMs = drumTempoMasterActive && !drumRhythmIsolated
    ? projectLiveStemGridToCommonClock(drumDonorAnalysis?.downbeatGridMs, rhythmClockStretchRatio)
    : drumTempoMasterActive ? null : item.analysis?.downbeatGridMs ?? null;
  const rhythmClockDownbeatConfidence = drumTempoMasterActive && !drumRhythmIsolated
    ? drumDonorAnalysis?.downbeatConfidence ?? null
    : drumTempoMasterActive ? null : item.analysis?.downbeatConfidence ?? null;
  const sectionClock = resolveLiveStemSectionClock({
    mode: !drumTempoMasterActive ? "recipient" : drumRhythmIsolated ? "isolated-drum" : "active-drum",
    stretchRatio: rhythmClockStretchRatio,
    recipientBeatGridMs: item.analysis?.beatGridMs,
    recipientBeatConfidence: item.analysis?.beatConfidence ?? null,
    recipientSections: item.analysis?.sections,
    recipientSectionOrdinalClock: item.analysis?.sectionOrdinalClock ?? null,
    activeDrumBeatGridMs: rhythmClockSourceBeatGrid,
    activeDrumBeatConfidence: drumDonorTempo?.beatConfidence ?? null,
    activeDrumSections: drumDonorAnalysis?.sections,
    activeDrumSectionOrdinalClock: drumDonorAnalysis?.sectionOrdinalClock ?? null,
  });
  const tempoMasterBpm = tempoMaster?.master === "donor-drums" && !masterWouldExceedPlaybackBounds
    ? tempoMaster.donorBpm
    : recipientTempo.bpm;
  const tempoMasterConfidence = tempoMaster?.master === "donor-drums" && !masterWouldExceedPlaybackBounds
    ? drumDonorTempo?.confidence ?? null
    : recipientTempo.confidence;
  const donorTitle = drumDonor?.track.title ?? drumSwap?.donorTrack?.title ?? "Donor";
  // Keep display provenance on the exact authority selected above. A unity
  // rate does not imply the receiving track still supplies the rhythm.
  const selectedRecipientDrumId = item.playback?.kind === "stems"
    ? item.stems.find(stem => stem.stemType === "drums" && item.playback?.assetIds.includes(stem.id))?.id
    : null;
  const tempoMasterReference = drumTempoMasterActive && drumDonorTempo
    ? { title: donorTitle, source: drumDonorTempo.evidenceSource, selectedDrumBound: true, donor: true }
    : { title: item.track.title, source: recipientTempo.evidenceSource,
        selectedDrumBound: !!selectedRecipientDrumId && item.analysis?.isolatedDrumTempo?.stemAssetId === selectedRecipientDrumId, donor: false };
  const keyReferenceTitle = fullBedDonorTrackId !== null
    ? bedDonorItem?.track.title ?? bedDonorSwap?.donorTrack?.title ?? library.find(track => track.id === fullBedDonorTrackId)?.title ?? null
    : item.track.title;
  const tempoEvidenceNote = drumSwap && drumDonorTempo
    ? `Timing evidence: receiving side from ${recipientTempo.evidenceSource === "isolated-drums" ? "its current separated drums" : "the full mix"}; donor from ${drumDonorTempo.evidenceSource === "isolated-drums" ? "its current separated drums" : "the full mix"}.`
    : "";
  const tempoMasterStatus = savedFitClockLocked && drumSwap
    ? "Your saved fitted passage keeps the current track's tempo. Replacement drums follow that clock."
    : keepLeadDrumTempo
    ? "Fitted drums follow the current track's tempo."
    : tempoMaster?.master === "donor-drums" && masterWouldExceedPlaybackBounds
    ? `${donorTitle} drum tempo cannot safely become the mix master at the current speed setting; reduce the manual speed to stay within the playback engine's rate limits. The current track remains the tempo reference.`
    : tempoMaster?.master === "donor-drums"
    ? `${donorTitle} drums set the mix tempo at ${Math.round(tempoMaster.donorBpm)} BPM. The receiving track and every donor layer follow this clock. ${tempoEvidenceNote} ${tempoMaster.reason}`
    : tempoMaster
      ? `${donorTitle} drums do not safely set the mix tempo. ${tempoEvidenceNote} ${tempoMaster.reason}`
      : drumSwapCandidate !== null
        ? "The saved drum donor is unavailable or not a separated drum stem, so it cannot retime the receiving mix."
        : "Current track remains the tempo reference; a donor drum layer is not active.";
  let sourceKeyShiftSemitones: number | null = null;
  let keyMasterStatus = "Current track remains the key reference; every instrumental lane from one complete donor bank is needed to change it.";
  let keyReferenceKey: string | null = null;
  let keyReferenceConfidence: number | null = null;
  if (fullBedDonorTrackId !== null) {
    keyReferenceKey = bedKeyAnalysis?.musicalKey ?? null;
    keyReferenceConfidence = bedKeyAnalysis?.keyConfidence ?? null;
    const bedTitle = bedDonorItem?.track.title ?? bedDonorSwap?.donorTrack?.title ?? "Donor";
    if (!rawDonorBedKeyAllowed) {
      keyMasterStatus = "Fitted or delayed backing layers do not establish one raw whole-song key; saved fits and vocal pitch stay independent.";
    } else if (vocalSwap === null && bedSwaps.some(swap => swap?.passageShift != null)) {
      // These parts were fitted against the audible vocal, not the donor's
      // whole-song key. Finishing the bed must not retune the singer.
      keyMasterStatus = "Fitted instrumental layers keep the original vocal pitch.";
    } else if (vocalSwap === null) {
      const vocalCorrection = resolveInstrumentalBedVocalCorrection(
        keyMode,
        keyReferenceKey,
        keyReferenceConfidence,
        item.analysis?.musicalKey,
        item.analysis?.keyConfidence ?? null,
      );
      sourceKeyShiftSemitones = vocalCorrection.semitones;
      keyMasterStatus = `${bedTitle} complete instrumental bed is the key reference${keyReferenceKey ? ` (${keyReferenceKey})` : ""}. ${vocalCorrection.reason}`;
    } else {
      keyMasterStatus = `${bedTitle} complete instrumental bed is the key reference${keyReferenceKey ? ` (${keyReferenceKey})` : ""}. The vocal layer is matched only when both key analyses are confident.`;
    }
  } else if (hasInstrumentalSwap) {
    keyMasterStatus = "The complete instrumental source bank is not established, so automatic whole-song vocal key correction is unavailable.";
  } else if (currentTrackHasCompleteBed) {
    keyReferenceKey = bedKeyAnalysis?.musicalKey ?? null;
    keyReferenceConfidence = bedKeyAnalysis?.keyConfidence ?? null;
    keyMasterStatus = keyReferenceKey !== null && typeof keyReferenceConfidence === "number" && keyReferenceConfidence < 0.5
      ? `${item.track.title}'s separated instrumental bed remains the key reference, but its ${keyReferenceKey} estimate is low confidence; donor vocals stay at source pitch.`
      : `${item.track.title}'s separated instrumental bed remains the key reference. Vocal correction is applied only when both analyses are confident.`;
  }

  for (const swap of activeSwaps) {
    const donor = session.tracks.find((track) => track.track.id === swap.toTrackId);
    const donorStem = findDonorStem(swap);
    if (donorStem) swaps[swap.stemType] = donorStem.id;

    const libraryDonorAnalysis = library.find((track) => track.id === swap.toTrackId)?.analysis ?? null;
    const donorTrackId = swap.toTrackId;
    // Only the full session analysis carries phrase/section/downbeat grids.
    // Library summaries may still supply BPM, but must not be treated as
    // structural evidence for live alignment.
    const donorAnalysis = donor?.analysis ?? swap.donorTrack?.analysis ?? null;
    const donorTempo = tempoForTrack(donorTrackId, donorAnalysis ?? libraryDonorAnalysis, tempoCorrections);
    const pairTempoEvidence = {
      vocalPulseGrids: vocalPulseGrids(swap.stemType, recipientTempo, donorTempo),
      recipientBpmConfidence: recipientTempo.confidence,
      donorBpmConfidence: donorTempo.confidence,
      recipientBeatConfidence: recipientTempo.beatConfidence,
      donorBeatConfidence: donorTempo.beatConfidence,
    };
    const reliableBeatEvidence = hasReliableLiveStemBeatEvidence({
      ...pairTempoEvidence,
      recipientBeatConfidence: rhythmClockBeatConfidence,
    }) && rhythmClockBeatGridMs !== null;
    const ratio = resolveSavedFitStretchRatio(swap,liveStemTempoStretchRatio(recipientTempo.bpm, donorTempo.bpm, pairTempoEvidence));
    if (ratio !== null) tempoStretchRatios[swap.stemType] = ratio;
    // A fitted passage already verifies a constant stretch at the chosen offset.
    // Warping donor beat N onto recipient beat N would move that phrase and
    // invalidate the buffer we just prepared for the audible handoff.
    if (swap.passageShift == null && ratio !== null && reliableBeatEvidence && donorTempo.beatGridMs && donorTempo.beatGridMs.length >= 4) {
      donorBeatGrids[swap.stemType] = donorTempo.beatGridMs;
    }
    const alignmentRecipientKey = fullBedDonorTrackId !== null
      ? bedKeyAnalysis?.musicalKey ?? null
      : hasInstrumentalSwap ? null : shiftMusicalKey(item.analysis?.musicalKey, deckSemitones);
    const alignmentRecipientKeyConfidence = fullBedDonorTrackId !== null
      ? bedKeyAnalysis?.keyConfidence
      : hasInstrumentalSwap ? null : item.analysis?.keyConfidence;
    const sectionAlignment = ratio === null ? null : liveStemSectionAlignment(
      sectionClock.sections,
      donorAnalysis?.sectionOrdinalClock ? donorAnalysis.sections : null,
      swap.atSeconds,
      ratio,
      {
        recipientBeatGridMs: sectionClock.beatGridMs,
        donorBeatGridMs: donorAnalysis?.sectionOrdinalClock?.beatsMs ?? null,
        recipientBpm: recipientTempo.bpm,
        donorBpm: donorTempo.bpm,
        recipientBpmConfidence: recipientTempo.confidence,
        donorBpmConfidence: donorTempo.confidence,
        recipientBeatConfidence: sectionClock.beatConfidence,
        donorBeatConfidence: donorAnalysis?.sectionOrdinalClock?.confidence ?? null,
        recipientKey: alignmentRecipientKey,
        donorKey: donorAnalysis?.musicalKey ?? null,
        recipientKeyConfidence: alignmentRecipientKeyConfidence,
        donorKeyConfidence: donorAnalysis?.keyConfidence,
      },
    );
    const sectionOffset = sectionAlignment?.offsetSeconds ?? null;
    const beatOffset = ratio === null || !reliableBeatEvidence ? null : liveStemBeatOffsetSeconds(
      rhythmClockBeatGridMs,
      donorTempo.beatGridMs,
      ratio,
    );
    const downbeatEvidenceReliable = ratio !== null
      && rhythmClockDownbeatGridMs !== null
      && hasReliableSessionDownbeatEvidence(rhythmClockDownbeatConfidence, rhythmClockDownbeatGridMs)
      && hasReliableSessionDownbeatEvidence(donorAnalysis?.downbeatConfidence, donorAnalysis?.downbeatGridMs);
    const downbeatOffset = downbeatEvidenceReliable
      ? liveStemDownbeatOffsetSeconds(
        rhythmClockDownbeatGridMs,
        donorAnalysis?.downbeatGridMs,
        ratio!,
      )
      : null;
    const explicitDonorEntryOffset = liveStemDonorEntryOffsetSeconds(
      swap.donorEntryOffsetMs,
      swap.atSeconds,
      ratio,
    );
    // The service's small same-role correction was measured from beat-zero
    // alignment. Do not reuse it after changing the phase anchor to a bar
    // downbeat; that would apply evidence measured for a different placement.
    const useDownbeatPhase = downbeatOffset !== null
      && swap.grooveCorrection?.status !== "measured"
      && sectionOffset === null
      && explicitDonorEntryOffset === null;
    const offsetPlan = resolveLiveStemDonorOffset({
      explicitOffsetSeconds: explicitDonorEntryOffset,
      sectionOffsetSeconds: sectionOffset,
      beatOffsetSeconds: useDownbeatPhase ? downbeatOffset : beatOffset,
      beatOffsetBasis: useDownbeatPhase ? "downbeat" : "beat",
      sameRoleGrooveCorrectionMs: !useDownbeatPhase && swap.grooveCorrection?.status === "measured"
        ? swap.grooveCorrection.correctionMs
        : null,
      manualTempoOverride: recipientTempo.corrected || donorTempo.corrected,
    });
    if (offsetPlan.offsetSeconds !== null) beatOffsets[swap.stemType] = offsetPlan.offsetSeconds;
    if (swap.passageShift != null && donorStem && offsetPlan.offsetSeconds !== null && ratio !== null) {
      const original = item.stems.find(stem => stem.stemType === swap.stemType);
      if (original) {
        const heard = swap.fromStemAssetId === original.id && swap.donorEntryOffsetMs != null
          ? witnessedLeadRoute(acceptedWitness, makeLeadClockRoute({role:swap.stemType,fromStemAssetId:original.id,
            toStemAssetId:donorStem.id,startMs:swap.atSeconds*1000,donorEntryOffsetMs:swap.donorEntryOffsetMs,
            stretch:ratio,durationMs:donorStem.durationSeconds*1000})) : undefined;
        if (swap.fittedStretchRatio === ratio && validSavedFitGain(swap.fittedGain)
          && swap.fromStemAssetId === original.id && swap.toStemAssetId === donorStem.id) {
          fittedGains[swap.stemType] = swap.fittedGain;
        } else if (heard) fittedGains[swap.stemType] = heard.fittedGain;
        else if (donorAnalysis && item.analysis && recipientTempo.beatGridMs) {
          fittedGains[swap.stemType] = fittedLevelGain(strictSectionAnalysis(item.analysis), strictSectionAnalysis(donorAnalysis),
            recipientTempo.beatGridMs, swap.stemType, original.id, donorStem.id, swap.atSeconds * 1000,
            offsetPlan.offsetSeconds * 1000, ratio);
        }
      }
    }
    if (offsetPlan.basis === "same-role-stem-groove") {
      alignmentBases[swap.stemType] = "same-role-stem-groove";
      grooveCorrectionsMs[swap.stemType] = swap.grooveCorrection!.correctionMs;
    } else if (sectionAlignment !== null && explicitDonorEntryOffset === null) {
      alignmentBases[swap.stemType] = sectionAlignment.basis;
    } else if (offsetPlan.basis === "downbeat") {
      alignmentBases[swap.stemType] = "downbeat-phase";
    }
    const donorKey = donor?.analysis?.musicalKey ?? swap.donorTrack?.analysis?.musicalKey
      ?? library.find((track) => track.id === swap.toTrackId)?.analysis?.musicalKey;
    const donorKeyConfidence = donor?.analysis?.keyConfidence ?? swap.donorTrack?.analysis?.keyConfidence
      ?? libraryDonorAnalysis?.keyConfidence;
    const leadKey = fullBedDonorTrackId !== null
      ? bedKeyAnalysis?.musicalKey ?? null
      : hasInstrumentalSwap ? null : shiftMusicalKey(item.analysis?.musicalKey, deckSemitones);
    const leadKeyConfidence = fullBedDonorTrackId !== null
      ? bedKeyAnalysis?.keyConfidence
      : hasInstrumentalSwap ? null : item.analysis?.keyConfidence;
    const keyEvidence = keyCompatibilityEvidence(
      leadKey,
      leadKeyConfidence,
      donorKey ?? null,
      donorKeyConfidence,
    );
    const keyEvidenceConfident = keyEvidence.confidenceLevel === "confident";
    const match = keyEvidenceConfident
      ? resolveSessionKeyMatch(keyMode, leadKey, donorKey)
      : { targetKey: null, semitones: null };
    const bedInstrumentRole = fullBedDonorTrackId !== null
      && swap.toTrackId === fullBedDonorTrackId
      && bedAuthority.roles.includes(swap.stemType);
    const bedVocalRole = fullBedDonorTrackId !== null && swap.stemType === "vocals";
    const decision = absoluteDonorPitch({
      mode: keyMode,
      audibleReferenceKey: leadKey,
      donorKey,
      confidentKeyEvidence: keyEvidenceConfident,
      nativeBedRole: bedInstrumentRole,
      stemType: swap.stemType,
      savedPassageShift: swap.passageShift ?? null,
      // Keep the existing fitted-passage policy pending a separate UX decision
      // about saved fits when global key-matching is turned Off.
      useSavedPassageShift: keyMode !== "preserve",
    });
    keyCorrections[swap.stemType] = decision.semitones;
    if (swap.passageShift != null && swap.stemType !== "drums") {
      const shift = decision.semitones;
      keyMatchStatuses[swap.stemType] = `Four-bar entry · ${shift > 0 ? "+" : ""}${shift} st`;
      continue;
    }
    const matchedMode = match.targetKey?.split(" ")[1];
    const leadMode = leadKey?.split(" ")[1];
    const modeDiffers = keyMode === "match" && matchedMode !== undefined && leadMode !== undefined
      && matchedMode !== leadMode;
    keyMatchStatuses[swap.stemType] = bedInstrumentRole || swap.stemType === "drums"
      ? "Drum/instrumental bed pitch preserved"
      : bedVocalRole && !keyEvidenceConfident
        ? "Bed key reference uncertain · donor vocal pitch preserved"
      : keyMode === "preserve" || keyMode === "off"
        ? "Donor pitch preserved"
        : match.semitones === null
          ? keyEvidence.confidenceLevel === "tentative"
            ? "Key uncertain · donor pitch preserved"
            : "Key confidence unavailable · donor pitch preserved"
          : modeDiffers
            ? "Tonic matched · mode preserved"
            : match.semitones === 0
            ? "Key already aligned"
            : keyMode === "camelot" ? "Camelot-compatible key matched" : "Key matched to lead";
  }
  if (fullBedDonorTrackId !== null && vocalSwap !== null && rawDonorBedKeyAllowed) {
    const donorVocalAnalysis = session.tracks.find((track) => track.track.id === vocalSwap.toTrackId)?.analysis
      ?? vocalSwap.donorTrack?.analysis
      ?? library.find((track) => track.id === vocalSwap.toTrackId)?.analysis
      ?? null;
    const vocalCorrection = resolveInstrumentalBedVocalCorrection(
      keyMode,
      keyReferenceKey,
      keyReferenceConfidence,
      donorVocalAnalysis?.musicalKey,
      donorVocalAnalysis?.keyConfidence ?? null,
    );
    keyMasterStatus = `${bedDonorItem?.track.title ?? bedDonorSwap?.donorTrack?.title ?? "Donor"} complete instrumental bed is the key reference${keyReferenceKey ? ` (${keyReferenceKey})` : ""}. ${vocalCorrection.reason}`;
  }
  return {
    swaps,
    tempoStretchRatios,
    beatOffsets,
    donorBeatGrids,
    alignmentBases,
    grooveCorrectionsMs,
    keyCorrections,
    fittedGains,
    keyMatchStatuses,
    tempoMasterRate,
    tempoMasterBpm,
    tempoMasterConfidence,
    tempoMasterReference,
    keyReferenceTitle,
    rhythmClockBeatGridMs,
    rhythmClockBeatConfidence,
    rhythmClockDownbeatGridMs,
    rhythmClockDownbeatConfidence,
    sectionClock,
    tempoMasterStatus,
    keyMasterStatus,
    keyReferenceKey,
    keyReferenceConfidence,
    sourceKeyShiftSemitones,
    fullBedDonorTrackId,
    hasInstrumentalSwap,
  };
}

/** Native, unchanged deck only: a kept clock, role swap or explicit tempo
 * belongs to a different arrangement and cannot inherit the source conflict. */
function nativeDeckDiscoveryConflict(item:SessionTrackItem|null,hasInstrumentalSwap:boolean,rate:number,kept:boolean,manual:boolean) {
  if(!item||kept||hasInstrumentalSwap||rate!==1||manual)return undefined;
  const playback=item.playback;
  const drumId=playback?.kind==="stems"?item.stems.find(stem=>stem.stemType==="drums"&&playback.assetIds.includes(stem.id))?.id:null;
  return discoveryTempoConflict(item.analysis,drumId);
}

function getStudioTrackReadiness(item: SessionTrackItem, library: LibraryTrackOption[]) {
  const separatedStems = item.stems.filter((stem) => stem.engine !== "passthrough-unseparated");
  if (separatedStems.length > 0) {
    return { ready: true, canUseFullSource: false, label: `Ready · ${separatedStems.length} stems` };
  }
  if (item.stems.some((stem) => stem.engine === "passthrough-unseparated")) {
    return { ready: true, canUseFullSource: false, label: "Ready · full-source audio" };
  }

  const availability = library.find((track) => track.id === item.track.id)?.stemAvailability;
  if (availability?.status === "source-only") {
    return {
      ready: false,
      canUseFullSource: item.sourceAssetId !== null,
      label: item.sourceAssetId === null ? "Source unavailable" : "Full source only · not separated",
    };
  }
  if (availability?.status === "processing") {
    const finishing = availability.stage === "finalizing" || availability.progress?.percent === 100;
    const progress = availability.progress;
    const progressDetail = progress
      ? progress.phase && isMultiPassSeparationPhase(progress.phase)
        ? ` · ${progress.phase}`
        : ` · ${progress.percent}%${progress.phase ? ` · ${progress.phase}` : ""}`
      : "";
    const sourceLabel = item.sourceAssetId === null ? "" : " · full source available";
    const stageLabel = availability.stage === "queued"
      ? "Queued"
      : availability.stage === "preparing"
        ? "Preparing"
        : finishing
          ? "Finishing"
          : "Separating";
    return { ready: false, canUseFullSource: item.sourceAssetId !== null, label: `${stageLabel}${progressDetail}${sourceLabel}` };
  }
  if (availability?.status === "failed" || availability?.status === "rejected") {
    const sourceLabel = item.sourceAssetId === null ? " · retry in Library" : " · full source available";
    return { ready: false, canUseFullSource: item.sourceAssetId !== null, label: `Separation failed${sourceLabel}` };
  }
  if (availability?.status === "unavailable") {
    return {
      ready: false,
      canUseFullSource: item.sourceAssetId !== null,
      label: item.sourceAssetId === null ? "Source unavailable" : "No separated stems · full source available",
    };
  }
  if (availability?.status === "not-started") {
    return {
      ready: false,
      canUseFullSource: false,
      label: item.sourceAssetId === null ? "Source unavailable" : "Separation not started · open Library",
    };
  }
  if (item.sourceAssetId !== null) {
    return { ready: false, canUseFullSource: false, label: "Checking separation status…" };
  }
  return { ready: false, canUseFullSource: false, label: "Source unavailable" };
}

export type HostCommandKind = "play" | "load" | "next" | "enqueue" | "refresh";
export interface HostCommand {
  seq: number;
  kind: HostCommandKind;
  trackId: string;
  trackIds?: string[];
  queueItemIds?: string[];
}

type DeckApi = {
  itemId: string | null;
  readPersistenceCue: () => number | null;
  transport: ReturnType<typeof useStemTransport>;
  tempoMasterRate: number;
  hasStemChannels: boolean;
  applyStemVolumes: (volumes: Record<string, number>) => void;
  preloadStem: (recipientStemId: string, donorStemId: string, tempoStretchRatio: number, selectedAt?: number, warmPitch?: boolean, fittedBass?: boolean) => Promise<void>;
  preloadStemAsset: (url: string) => Promise<void>;
  prepareHandoff: (
    target: SessionTrackItem,
    volumes: Record<string, number>,
  ) => Promise<{ position: number; playing: boolean } | null>;
};

type FadePhase = "idle" | "fading";

const SAVE_INTERVAL_MS = 10_000;

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Numeric fader state is the audible mix and the value persisted as stemMix. */
function effectiveMix(item: SessionTrackItem | null, levels: Record<string, number> | undefined) {
  const out: Record<string, number> = {};
  if (item === null) return out;
  for (const stem of item.stems) {
    out[stem.stemType] = levels?.[stem.stemType] ?? 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// One physical deck. Rendered at a FIXED JSX position by deck index, so a
// role change (current ↔ next) never remounts audio elements or the graph.
// ---------------------------------------------------------------------------

const ignorePreviewEvent = () => {};

function SessionDeck({
  preview,
  savedBlend,
  parked,
  deckIndex,
  outputGroup,
  item,
  active,
  startAt,
  swaps,
  swapSelectionTimes,
  passageStarts,
  fittedGains,
  tempoStretchRatios,
  beatOffsets,
  donorBeatGrids,
  keyCorrections,
  masterLevel,
  autoPlay,
  onAutoPlayed,
  levels,
  onLevel,
  performanceSettings,
  playbackRate,
  tempoMasterRate,
  tempoMasterBpm,
  tempoMasterConfidence,
  rhythmClockBeatGridMs,
  rhythmClockBeatConfidence,
  rhythmClockDownbeatGridMs,
  rhythmClockDownbeatConfidence,
  tempoMasterStatus,
  keyMasterStatus,
  onPlaybackRateChange,
  pitchModesAvailable,
  pitchPreserving,
  pitchLockBusy,
  pitchLockMessage,
  onPitchPreservingChange,
  keyShiftSemitones,
  onKeyShiftFailure,
  onPerformanceAction,
  onSnapChange,
  onInstantRestoreChange,
  onHoldStart,
  onHoldEnd,
  heldStem,
  pendingPerformanceLabel,
  onCancelPendingPerformance,
  performanceDisabled,
  onReset,
  stemExtra,
  openSwapPickerStem,
  onOpenSwapPicker,
  onLiveLayerReady,
  onLiveLayerFailed,
  liveSwapFailure,
  onRetryLiveSwap,
  onReturnToSource,
  onAttachOriginalAudio,
  attachingOriginalAudio,
  onApi,
  onPlaying,
  onStarting,
  onProgress,
  onEnded,
  audioAssetPool,
  mixCorrectionEnabled,
  verifiedOriginalClock,
  onVerifiedOriginalClock,
}: {
  preview?: LeadPreview;
  savedBlend?: LeadPreview | null;
  parked?: boolean;
  deckIndex: 0 | 1;
  outputGroup: string;
  item: SessionTrackItem | null;
  active: boolean;
  startAt: number;
  swaps: Record<string, string>;
  swapSelectionTimes: Record<string, number>;
  passageStarts: Record<string, number>;
  fittedGains: Record<string, number>;
  tempoStretchRatios: Record<string, number>;
  beatOffsets: Record<string, number>;
  donorBeatGrids?: Record<string, number[]>;
  keyCorrections: Record<string, number>;
  masterLevel: number;
  autoPlay: boolean;
  onAutoPlayed: () => void;
  levels: Record<string, number>;
  onLevel: (stemType: string, value: number) => void;
  performanceSettings: PerformanceSettings;
  playbackRate: number;
  tempoMasterRate: number;
  tempoMasterBpm: number | null;
  tempoMasterConfidence: number | null;
  rhythmClockBeatGridMs: number[] | null;
  rhythmClockBeatConfidence: number | null;
  rhythmClockDownbeatGridMs: number[] | null;
  rhythmClockDownbeatConfidence: number | null;
  tempoMasterStatus: string;
  keyMasterStatus: string;
  onPlaybackRateChange: (value: number) => void;
  pitchModesAvailable: boolean;
  pitchPreserving: boolean;
  pitchLockBusy: boolean;
  pitchLockMessage: string | null;
  onPitchPreservingChange: (enabled: boolean) => void;
  keyShiftSemitones: number;
  onKeyShiftFailure: (itemId: string | null, message: string) => void;
  onPerformanceAction: (action: PerformanceAction) => void;
  onSnapChange: (snap: PerformanceSnap) => void;
  onInstantRestoreChange: (enabled: boolean) => void;
  onHoldStart: (stemType: string) => void;
  onHoldEnd: () => void;
  heldStem: string | null;
  pendingPerformanceLabel: string | null;
  onCancelPendingPerformance: () => void;
  performanceDisabled: boolean;
  onReset: () => void;
  stemExtra?: (stemType: string) => ReactNode;
  openSwapPickerStem?: string | null;
  onOpenSwapPicker?: (stemType: string) => void;
  onLiveLayerReady?: (
    sessionTrackId: string,
    stemType: string,
    selectedAt: number | null,
    result?: LiveStemSwapResult | null,
  ) => void;
  onLiveLayerFailed?: (sessionTrackId: string, stemType: string, message: string, selectedAt: number | null) => void;
  liveSwapFailure?: string | null;
  onRetryLiveSwap?: () => void;
  onReturnToSource?: () => void;
  onAttachOriginalAudio?: (file: File) => void;
  attachingOriginalAudio?: boolean;
  onApi: (deckIndex: number, api: DeckApi | null) => void;
  onPlaying: (deckIndex: number, playing: boolean) => void;
  onStarting: (deckIndex: number, starting: boolean) => void;
  onProgress: (deckIndex: number, position: number) => void;
  onEnded: (deckIndex: number, itemId: string) => void;
  audioAssetPool: SessionAudioAssetPool;
  mixCorrectionEnabled: boolean;
  verifiedOriginalClock:boolean;
  onVerifiedOriginalClock:(enabled:boolean)=>void;
}) {
  const assetIds = useMemo(() => item?.playback?.assetIds ?? [], [item?.playback]);
  const duration = item?.track.durationSeconds ?? 0;
  // Six progressive media streams can take every HTTP/1 connection and stall
  // save/restore requests. Use the existing blob pool for one or two lanes on
  // bounded full banks; their audio and common clock are unchanged.
  const reservedMediaIds = useMemo(() => duration > 0 && duration <= 240 && assetIds.length >= 6 && assetIds.length <= 7
    ? assetIds.slice(5) : [], [assetIds, duration]);
  const quickPadLayout = item?.stems.length === 4
    && ["vocals", "drums", "bass", "other"].every((stemType) =>
      item.stems.some((stem) => stem.stemType === stemType),
    )
    ? "four"
    : "grid";
  const [handoffTarget, setHandoffTarget] = useState<SessionTrackItem | null>(null);
  const holdGestureRef = useRef<"pointer" | "keyboard" | null>(null);
  const suppressHoldClickRef = useRef(false);
  const stagingTarget = handoffTarget !== null
    && (handoffTarget.playback?.kind !== item?.playback?.kind
      || JSON.stringify(handoffTarget.playback?.assetIds) !== JSON.stringify(item?.playback?.assetIds))
    ? handoffTarget
    : null;
  const stagedIds = useMemo(
    () => stagingTarget?.playback?.assetIds ?? [],
    [stagingTarget?.playback],
  );
  const transportIds = useMemo(
    () => [...new Set([...assetIds, ...stagedIds])],
    [assetIds, stagedIds],
  );
  // Staged handoff audio must not be treated as a required live channel until
  // the replacement is ready. In particular, a failed donor load must not
  // pause the source that is currently audible.
  const nativeCorrectionBanks = useMemo(() => [item, stagingTarget].flatMap(nativeCorrectionBankFor), [item, stagingTarget]);
  const ordinaryRecoveryBanks = useMemo(() => [item,stagingTarget].flatMap(track=>{const bank=ordinaryRecoveryBankFor(track);return bank?[bank]:[];}),[item,stagingTarget]);
  // A verified local ordinary bank is delivered through bounded PCM ranges.
  // Keep HTML elements as independent native fallback controls/graph anchors,
  // but do not eagerly fetch complete role blobs just to hold their metadata.
  const webKitOriginalClock=useMemo(()=>typeof navigator!=="undefined"&&/AppleWebKit/i.test(navigator.userAgent)&&!/(Chrome|Chromium|Edg|OPR|CriOS|FxiOS)/i.test(navigator.userAgent),[]);
  // Conservative opt-in: the exact first-play route is proven only for
  // local unmodified WebKit banks. A preselected tempo/key/lead transform
  // keeps the original native media preparation and playback policy.
  const {canUseOriginalClock,preferOriginalClock,allowAutomaticFaultRecovery}=ordinarySessionClockPolicy({
    webKitOriginalClock,verifiedOriginalClock,preview:!!preview,savedBlend:!!savedBlend,
    rate:playbackRate*tempoMasterRate,keyShiftSemitones,active,staging:!!stagingTarget,performanceDisabled,parked:!!parked,
  });
  const exactLocalIds=useMemo(()=>new Set(preferOriginalClock?ordinaryRecoveryBanks.filter(bank=>bank.localRangeAvailable===true).flatMap(bank=>bank.stems.map(stem=>stem.id)):[]),[ordinaryRecoveryBanks,preferOriginalClock]);
  // Automatic recovery is separate from the WebKit-only first-play preference:
  // it requires an actual authority fault and the transport's complete,
  // immutable local PCM bank, current play request and bounded retry gates.
  const transport = useStemTransport(transportIds, duration, assetIds, outputGroup, audioAssetPool, nativeCorrectionBanks, true,ordinaryRecoveryBanks,preferOriginalClock,allowAutomaticFaultRecovery);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const lead = preview ?? savedBlend;
  const comparing = !!lead;
  const leadRate = lead?.groove.rateAt(Math.max(lead.start, transport.position) * 1000) ?? tempoMasterRate;
  const effectivePlaybackRate = normalizeSessionPlaybackRate(playbackRate * leadRate);
  const leadLock = useRef<Promise<void> | null>(null);
  useEffect(() => {
    if (!comparing) {
      if (leadLock.current) void transport.setPitchPreserving(pitchPreserving).catch(() => undefined);
      leadLock.current = null;
      return;
    }
    const lock = transport.setPitchPreserving(true);
    leadLock.current = lock;
    void lock.catch(() => {
      if (leadLock.current === lock) setPreviewError("Pitch lock is unavailable.");
    });
  }, [comparing, pitchPreserving, transport.setPitchPreserving]);
  const [cuePosition, setCuePosition] = useState(0);
  const [selectedLoopBeats, setSelectedLoopBeats] = useState<number | null>(null);
  const [selectedLoopBars, setSelectedLoopBars] = useState<number | null>(null);
  useEffect(() => {
    transport.setPlaybackRate(effectivePlaybackRate);
  }, [effectivePlaybackRate, transport.setPlaybackRate]);
  useEffect(() => {
    let stale = false;
    const applyKeyShift = async () => {
      try {
        if ((comparing || keyShiftSemitones !== 0) && assetIds.length > 0) transport.prepareChannels(assetIds);
        await transport.setKeyShiftSemitones(keyShiftSemitones);
      } catch (error) {
        if (comparing) setPreviewError("The saved key shift could not be applied.");
        else if (!stale) onKeyShiftFailure(
          item?.id ?? null,
          error instanceof Error ? error.message : "Live key matching could not be applied.",
        );
      }
    };
    void applyKeyShift();
    return () => { stale = true; };
  }, [assetIds, comparing, item?.id, keyShiftSemitones, onKeyShiftFailure, transport.prepareChannels, transport.setKeyShiftSemitones]);
  useEffect(() => {
    setCuePosition(0);
    setSelectedLoopBeats(null);
    setSelectedLoopBars(null);
    transport.setLoop({ enabled: false, start: 0, end: 0 });
  }, [item?.id, transport.setLoop]);
  // Beats for seek/loop/snap must be on the same internal A clock as a
  // kept B playback. A newly analysed bar grid is not evidence of B's old
  // downbeats; leave bar snapping unavailable when those grids disagree.
  const activeBeatGridMs = lead?.hostBeatGridMs ?? rhythmClockBeatGridMs ?? item?.analysis?.beatGridMs ?? null;
  const activeBeatConfidence = lead ? .5 : rhythmClockBeatConfidence ?? item?.analysis?.beatConfidence ?? null;
  const rawBeatGrid = item?.analysis?.beatGridMs;
  const barClockAgrees = !lead || !!rawBeatGrid && rawBeatGrid.length === lead.hostBeatGridMs.length
    && rawBeatGrid.every((ms,index) => ms === lead.hostBeatGridMs[index]);
  const activeDownbeatGridMs = barClockAgrees ? rhythmClockDownbeatGridMs ?? item?.analysis?.downbeatGridMs ?? null : null;
  const activeDownbeatConfidence = barClockAgrees ? rhythmClockDownbeatConfidence ?? item?.analysis?.downbeatConfidence ?? null : null;
  const selectBeatLoop = (beats: number) => {
    if (transport.loop.enabled && selectedLoopBeats === beats) {
      transport.setLoop({ ...transport.loop, enabled: false });
      setSelectedLoopBeats(null);
      setSelectedLoopBars(null);
      return;
    }
    const range = nextSessionBeatLoop(
      activeBeatGridMs,
      transport.currentPosition(),
      beats,
      activeBeatConfidence,
    );
    if (!range) return;
    transport.setLoop({ enabled: true, ...range });
    setSelectedLoopBeats(beats);
    setSelectedLoopBars(null);
  };
  const selectBarLoop = (bars: number) => {
    if (transport.loop.enabled && selectedLoopBars === bars) {
      transport.setLoop({ ...transport.loop, enabled: false });
      setSelectedLoopBars(null);
      return;
    }
    const range = nextSessionBarLoop(
      activeDownbeatGridMs,
      transport.currentPosition(),
      bars,
      activeDownbeatConfidence,
    );
    if (!range) return;
    transport.setLoop({ enabled: true, ...range });
    setSelectedLoopBars(bars);
    setSelectedLoopBeats(null);
  };
  const mediaElements = useRef<Record<string, HTMLAudioElement | null>>({});
  const mediaAssetLeases = useRef(new Map<string, SessionAudioMediaLease>());
  const reservedMediaStreamingFallbacks = useRef(new Set<string>());
  const [, setMediaAssetSourceRevision] = useState(0);
  const pendingHandoff = useRef<{
    target: SessionTrackItem;
    volumes: Record<string, number>;
    fromKind: "source" | "stems";
    resolve: (result: { position: number; playing: boolean } | null) => void;
    running: boolean;
  } | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [loadingLayers, setLoadingLayers] = useState(false);
  const [swapRetry, setSwapRetry] = useState(0);

  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    const wantedIds = new Set(transportIds);
    for (const [id, lease] of mediaAssetLeases.current) {
      if (wantedIds.has(id)) continue;
      lease.release();
      mediaAssetLeases.current.delete(id);
    }

    const controller = new AbortController();
    let stale = false;
    const shouldShare = (activeRef.current
      ? [...new Set([...stagedIds, ...reservedMediaIds])]
      : transportIds).filter(id=>!exactLocalIds.has(id)||stagedIds.includes(id));
    const acquire = (id: string, replace = false) => {
      if (!replace && (mediaAssetLeases.current.has(id) || reservedMediaStreamingFallbacks.current.has(id))) return;
      void audioAssetPool.acquireMediaUrl(`/api/assets/${id}`, controller.signal).then((lease) => {
        if (stale || !wantedIds.has(id)) {
          lease.release();
          return;
        }
        // Replace only prepared/standby media. The audible deck retains its
        // current lease even if a donor decoder rejects those same bytes.
        if (replace && activeRef.current && !stagedIds.includes(id)) {
          lease.release();
          return;
        }
        mediaAssetLeases.current.get(id)?.release();
        mediaAssetLeases.current.set(id, lease);
        setMediaAssetSourceRevision((revision) => revision + 1);
      }).catch((error: unknown) => {
        if (stale || (error instanceof DOMException && error.name === "AbortError")) return;
        if (activeRef.current && reservedMediaIds.includes(id)) {
          // Keep playback available if buffering a bounded lane failed. Never
          // swap an already playing URL out from under the transport.
          reservedMediaStreamingFallbacks.current.add(id);
          setMediaAssetSourceRevision((revision) => revision + 1);
          return;
        }
        setMediaError(error instanceof Error
          ? error.message
          : "Session audio could not be prepared.");
      });
    };
    for (const id of shouldShare) acquire(id);
    const unsubscribe = audioAssetPool.subscribeToReplacement((url) => {
      for (const id of shouldShare) {
        if (url === `/api/assets/${id}` && (!activeRef.current || stagedIds.includes(id))) acquire(id, true);
      }
    });
    return () => {
      stale = true;
      unsubscribe();
      controller.abort();
    };
  }, [audioAssetPool, exactLocalIds, reservedMediaIds, stagedIds, transportIds]);
  useEffect(() => () => {
    for (const lease of mediaAssetLeases.current.values()) lease.release();
    mediaAssetLeases.current.clear();
  }, [audioAssetPool]);

  const stemTypeByAsset = useMemo(() => {
    const map = new Map<string, string>();
    for (const stem of item?.stems ?? []) map.set(stem.id, stem.stemType);
    if (item?.mixCorrectionAssetId) map.set(item.mixCorrectionAssetId, "mix-correction");
    for (const stem of stagingTarget?.stems ?? []) map.set(stem.id, stem.stemType);
    if (stagingTarget?.mixCorrectionAssetId) map.set(stagingTarget.mixCorrectionAssetId, "mix-correction");
    return map;
  }, [item?.stems, item?.mixCorrectionAssetId, stagingTarget?.stems, stagingTarget?.mixCorrectionAssetId]);

  const recipientRestPlans = useMemo(() => new Map((item?.stems ?? [])
    .filter(stem => stem.stemType === "drums" || stem.stemType === "percussion")
    .map(stem => [stem.id, planRecipientDrumRests(item?.analysis ? sectionMeasurementGrid(strictSectionAnalysis(item.analysis)) : null, item?.analysis?.sections, stem.id)] as const)),
  [item?.stems, item?.analysis?.beatGridMs, item?.analysis?.sections, item?.analysis?.sectionOrdinalClock]);

  const swapKey = JSON.stringify(assetIds.filter((id) => id !== item?.mixCorrectionAssetId).map((id) => {
    const stemType = stemTypeByAsset.get(id) ?? "source";
    const donor = parked ? null : swaps[stemType] ?? null;
    const selectedAt = donor === null ? null : swapSelectionTimes[stemType] ?? null;
    return [id, donor, donor === null ? 1 : tempoStretchRatios[stemType] ?? 1, selectedAt, beatOffsets[stemType] ?? 0, keyCorrections[stemType] ?? 0, donor !== null ? passageStarts[stemType] ?? null : null, fittedGains[stemType] ?? 1];
  }));
  useEffect(() => {
    let stale = false;
    const layers = JSON.parse(swapKey) as Array<[string, string | null, number, number | null, number, number, number | null, number]>;
    const snapRequested = active && transport.playing && performanceSettings.snap !== "off";
    const resolveActivationTime = snapRequested
      ? () => planLiveStemSwapBoundary({
        snap: performanceSettings.snap,
        playing: active && transport.playing,
        beatEvidenceReliable: hasReliableSessionBeatEvidence(activeBeatConfidence),
        downbeatEvidenceReliable: hasReliableSessionDownbeatEvidence(
          activeDownbeatConfidence,
          activeDownbeatGridMs,
        ),
        positionSeconds: transport.currentPosition(),
        beatGridMs: activeBeatGridMs,
        downbeatGridMs: activeDownbeatGridMs,
        contextTimeAtPosition: transport.contextTimeAtPosition,
        minimumLeadSeconds: PERFORMANCE_MINIMUM_LEAD_SECONDS,
      }).activationTime
      : undefined;
    setLoadingLayers(layers.some(([, donor]) => donor !== null));
    const replacements = layers.map(([id, donor, tempoStretchRatio, selectedAt, beatOffset, keyCorrection, passageStart, fittedGain]) => {
      const stemType = stemTypeByAsset.get(id) ?? "source";
      // Kept/previewed leads keep each fitted layer's own handoff, not just vocals.
      // Legacy playback still uses its existing immediate non-vocal swaps.
      const usesSavedEntry = stemType === "vocals" || comparing;
      const futurePassage = donor && usesSavedEntry && passageStart != null
        && passageStart > transport.currentPosition() ? passageStart : null;
      if (donor && futurePassage !== null && !transport.playing) {
        return transport.preloadStem(id, liveStemAssetUrl(donor), tempoStretchRatio, selectedAt ?? undefined,
          keyCorrection !== 0, stemType === "bass");
      }
      return transport.replaceStem(
        id,
        donor ? liveStemAssetUrl(donor) : null,
        tempoStretchRatio,
        selectedAt ?? undefined,
        beatOffset,
        keyCorrection,
        {
          snapRequested: futurePassage !== null || snapRequested,
          savedPassageStartSeconds: donor && usesSavedEntry ? passageStart ?? undefined : undefined,
          resolveActivationTime: futurePassage !== null
            ? () => {
              const target = transport.contextTimeAtPosition(futurePassage);
              if (target === null) throw new Error("This entry passed while preparing. Try the next phrase.");
              return target;
            }
            : resolveActivationTime,
          fittedGain,
          fitBassPitch: stemType === "bass" && passageStart != null,
          compareLead: !!preview,
          ...(donor !== null && recipientDrumRestOptions(stemType, comparing, recipientRestPlans.get(id) ?? null)),
          donorBeatGridMs: donor !== null ? donorBeatGrids?.[stemType] ?? null : null,
          recipientBeatGridMs: donor !== null ? activeBeatGridMs : null,
          // Streaming skips decode-time donor RMS validation. Keep the current
          // layer playing until the buffer path has rejected silent stems.
          progressiveLiveDonor: false,
        },
      ).then((installed) => {
        if (!stale && installed !== false && donor !== null && item !== null) {
          onLiveLayerReady?.(
            item.id,
            stemType,
            selectedAt,
            typeof installed === "object" ? installed : null,
          );
        }
        return installed;
      }).catch((error: unknown) => {
        if (!stale && donor !== null && item !== null) {
          // The engine returns false for cancellation. Any rejection here is a
          // real preparation failure; roll back only this pending stem.
          const message = error instanceof Error ? error.message : "Live stem loading failed.";
          if (comparing && !onLiveLayerFailed) throw new Error("Could not prepare " + stemType + ". " + message);
          onLiveLayerFailed?.(item.id, stemType, `${stemType} switch failed: ${message} The previous layer was kept.`, selectedAt);
        }
        throw error;
      });
    });
    // One rejected donor must not mark other preparations complete or cancel
    // their independent audio layers.
    const prepared = Promise.allSettled(leadLock.current ? [...replacements, leadLock.current] : replacements);
    // On a cold reopen, the media elements can be ready well before a
    // selected stem finishes decoding, stretching or pitching. A future
    // vocal contributes only its preload here, never its musical wait.
    const release = !transport.playing && layers.some(([, donor]) => donor !== null)
      ? transport.playReadiness.track(prepared)
      : undefined;
    void prepared.then((results) => {
      if (stale) return;
      const failure = results.find((result) => result.status === "rejected");
      setMediaError(failure?.status === "rejected"
        ? `${failure.reason instanceof Error ? failure.reason.message : "Live stem loading failed."} The previous layer was kept.`
        : null);
      setLoadingLayers(false);
    });
    return () => { stale = true; release?.(); };
  }, [
    transport.playReadiness,
    preview,
    comparing,
    swapKey,
    recipientRestPlans,
    stemTypeByAsset,
    tempoStretchRatios,
    transport.replaceStem,
    transport.currentPosition,
    transport.contextTimeAtPosition,
    transport.playing,
    onLiveLayerReady,
    onLiveLayerFailed,
    item?.id,
    item?.analysis?.beatConfidence,
    item?.analysis?.beatGridMs,
    item?.analysis?.downbeatConfidence,
    item?.analysis?.downbeatGridMs,
    rhythmClockBeatGridMs,
    rhythmClockBeatConfidence,
    rhythmClockDownbeatGridMs,
    rhythmClockDownbeatConfidence,
    active,
    performanceSettings.snap,
    swapRetry,
  ]);

  const applyStemVolumes = useCallback(
    (volumes: Record<string, number>) => {
      const values: Record<string, MixerValues> = {};
      for (const stem of item?.stems ?? []) {
        values[stem.id] = { volume: volumes[stem.stemType] ?? 1, pan: 0, muted: false, solo: false };
      }
      if (item?.mixCorrectionAssetId) {
        values[item.mixCorrectionAssetId] = {
          volume: mixCorrectionEnabled
            ? sessionMixCorrectionEnvelope(volumes, (item.stems ?? []).map((stem) => stem.stemType))
            : 0,
          pan: 0,
          muted: false,
          solo: false,
        };
      }
      transport.applyMix(values);
    },
    [item?.stems, item?.mixCorrectionAssetId, mixCorrectionEnabled, transport],
  );
  const prepareHandoff = useCallback(
    (target: SessionTrackItem, volumes: Record<string, number>) => {
      const targetIds = target.playback?.assetIds ?? [];
      const targetStemIds = [
        ...target.stems.map((stem) => stem.id),
        ...(target.mixCorrectionAssetId ? [target.mixCorrectionAssetId] : []),
      ];
      const sourceToStems = item?.playback?.kind === "source"
        && target.playback?.kind === "stems"
        && target.stems.length > 0
        && targetIds.length === targetStemIds.length
        && targetStemIds.every((id) => targetIds.includes(id));
      const stemsToSource = item?.playback?.kind === "stems"
        && target.playback?.kind === "source"
        && target.sourceAssetId !== null
        && targetIds.length === 1
        && targetIds[0] === target.sourceAssetId;
      if (
        item === null
        || target.id !== item.id
        || (!sourceToStems && !stemsToSource)
        || pendingHandoff.current !== null
      ) return Promise.resolve(null);
      return new Promise<{ position: number; playing: boolean } | null>((resolve) => {
        pendingHandoff.current = { target, volumes, fromKind: item.playback?.kind ?? "source", resolve, running: false };
        setMediaError(null);
        setHandoffTarget(target);
      });
    },
    [item],
  );
  useEffect(() => {
    const request = pendingHandoff.current;
    if (request !== null && (
      item === null
      || item.id !== request.target.id
      || item.playback?.kind !== request.fromKind
    )) {
      pendingHandoff.current = null;
      setHandoffTarget(null);
      request.resolve(null);
      return;
    }
    if (
      handoffTarget !== null
      && item?.id === handoffTarget.id
      && item.playback?.kind === handoffTarget.playback?.kind
      && JSON.stringify(item.playback?.assetIds) === JSON.stringify(handoffTarget.playback?.assetIds)
    ) setHandoffTarget(null);
  }, [handoffTarget, item]);
  const finishHandoff = useCallback(async () => {
    const request = pendingHandoff.current;
    if (request === null || request.running) return;
    const targetIds = request.target.playback?.assetIds ?? [];
    const elements = targetIds.map((id) => mediaElements.current[id]);
    if (elements.some((element) => !element || element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)) return;
    const validElements = elements as HTMLAudioElement[];
    if (validElements.some((element) => !Number.isFinite(element.duration) || element.duration <= 0)) return;
    request.running = true;
    const anchor = assetIds
      .map((id) => mediaElements.current[id])
      .find((element) => element && !element.paused && !element.ended);
    const sharedNativeClock = transport.nativePcmStatus === "shared";
    const at = sharedNativeClock ? transport.currentPosition() : anchor?.currentTime ?? transport.position;
    try {
      if (!sharedNativeClock) transport.seek(at);
      transport.prepareChannels(targetIds);
      // Start the new layers at the recipient's clock while muted. Only after
      // all play promises resolve are the original and replacement gains
      // changed together, avoiding a gap or a doubled section.
      transport.applyMix(Object.fromEntries(targetIds.map((id) => [
        id,
        { volume: 0, pan: 0, muted: false, solo: false },
      ])));
      if (transport.playing) await transport.playChannels(targetIds, at);
      const targetMix: Record<string, MixerValues> = request.target.playback?.kind === "stems"
        ? {
          ...Object.fromEntries(request.target.stems.map((stem) => [
            stem.id,
            { volume: request.volumes[stem.stemType] ?? 1, pan: 0, muted: false, solo: false },
          ])),
          ...(request.target.mixCorrectionAssetId
            ? {
              [request.target.mixCorrectionAssetId]: {
                volume: mixCorrectionEnabled ? 1 : 0,
                pan: 0,
                muted: false,
                solo: false,
              },
            }
            : {}),
        }
        : Object.fromEntries(targetIds.map((id) => [
          id,
          { volume: 1, pan: 0, muted: false, solo: false },
        ]));
      const handoffMix: Record<string, MixerValues> = {
        ...Object.fromEntries(assetIds.map((id) => [
          id,
          { volume: 0, pan: 0, muted: false, solo: false },
        ])),
        ...targetMix,
      };
      transport.applyMix(handoffMix);
      pendingHandoff.current = null;
      request.resolve({ position: at, playing: transport.playing });
    } catch {
      pendingHandoff.current = null;
      setHandoffTarget(null);
      setMediaError(request.target.playback?.kind === "source"
        ? "The full track could not be prepared. The current stem mix is still playing."
        : "The separated stems could not be prepared. The original track is still playing.");
      request.resolve(null);
    }
  }, [assetIds, mixCorrectionEnabled, transport]);
  useEffect(() => {
    void finishHandoff();
  }, [finishHandoff, stagingTarget]);

  const loadedItemId = useRef<string | null>(null);
  useEffect(() => {
    onApi(deckIndex, {
      itemId: item?.id ?? null,
      // The item prop can change one render before the transport has accepted
      // that item's opening seek. Never expose the previous item's cue.
      readPersistenceCue: () => item !== null && loadedItemId.current === item.id
        ? transport.currentPosition() : null,
      transport,
      tempoMasterRate,
      applyStemVolumes,
      preloadStem: (recipientStemId, donorStemId, ratio, selectedAt, warmPitch, fittedBass) =>
        transport.preloadStem(recipientStemId, `/api/assets/${donorStemId}`, ratio, selectedAt, warmPitch, fittedBass),
      preloadStemAsset: (url) => transport.preloadStemAsset(url),
      hasStemChannels: item?.playback?.kind === "stems" && (item?.stems ?? []).some((stem) => assetIds.includes(stem.id)),
      prepareHandoff,
    });
  }, [deckIndex, transport, item, applyStemVolumes, prepareHandoff, onApi, tempoMasterRate]);
  useEffect(() => () => onApi(deckIndex, null), [deckIndex, onApi]);

  useEffect(() => {
    onPlaying(deckIndex, transport.playing);
  }, [deckIndex, transport.playing, onPlaying]);
  useEffect(() => {
    onStarting(deckIndex, transport.starting);
  }, [deckIndex, transport.starting, onStarting]);
  useEffect(() => {
    onProgress(deckIndex, transport.position);
  }, [deckIndex, transport.position, onProgress]);

  const endBankIdentity = JSON.stringify([item?.id ?? null, assetIds]);
  const observedNativeEnds = useRef({identity:endBankIdentity,count:transport.nativePcmEndCount});
  useEffect(() => {
    const previous=observedNativeEnds.current;
    observedNativeEnds.current={identity:endBankIdentity,count:transport.nativePcmEndCount};
    // An asynchronous native completion belongs to the bank that produced
    // it, not the new track after a handoff. Its position is the actual
    // native sample-clock endpoint (track metadata may be rounded).
    if(previous.identity!==endBankIdentity||previous.count===transport.nativePcmEndCount)return;
    if(item!==null&&Number.isFinite(transport.position)&&transport.position>=Math.max(0,duration-.75))onEnded(deckIndex,item.id);
  }, [transport.nativePcmEndCount,transport.position,endBankIdentity,item,deckIndex,onEnded,duration]);

  const startAtRef = useRef(startAt);
  startAtRef.current = startAt;
  const masterRef = useRef(masterLevel);
  masterRef.current = masterLevel;
  const autoPlayRef = useRef(autoPlay);
  autoPlayRef.current = autoPlay;
  const onAutoPlayedRef = useRef(onAutoPlayed);
  onAutoPlayedRef.current = onAutoPlayed;

  const loadKey = item?.id ?? null;
  useEffect(() => {
    if (item === null) {
      loadedItemId.current = null;
      return;
    }
    if (loadedItemId.current === loadKey) return;
    loadedItemId.current = null;
    transport.pause();
    transport.setMasterVolume(masterRef.current);
    transport.seek(Math.max(0, Math.min(startAtRef.current, item.track.durationSeconds)));
    loadedItemId.current = loadKey;
    if (autoPlayRef.current) {
      onAutoPlayedRef.current();
      void transport.play();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only when this deck's track or its asset set changes
  }, [loadKey]);

  // Real meters while this deck is playing (both decks during a fade).
  const [meters, setMeters] = useState<Record<string, ChannelMeter> | null>(null);
  useEffect(() => {
    if (!transport.playing) {
      const idleId = requestAnimationFrame(() => setMeters(null));
      return () => cancelAnimationFrame(idleId);
    }
    let rafId = 0;
    let last = 0;
    const tick = (now: number) => {
      if (now - last > 60) {
        last = now;
        setMeters(transport.readMeters().channels);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readMeters is stable; bind to play state
  }, [transport.playing]);

  const separated = item?.playback?.kind === "stems" && (item?.stems.length ?? 0) > 0;
  const anySolo = performanceSettings.isolatedStem !== null;
  const mixChanged = (item?.stems ?? []).some((stem) => Math.abs((levels[stem.stemType] ?? 1) - 1) > 0.001)
    || anySolo;

  const mediaNodes = transportIds.map((assetId) => {
        const stemType = stemTypeByAsset.get(assetId) ?? "source";
        const donorAssetId = swaps[stemType];
        const isStaged = stagedIds.includes(assetId);
        const mediaLease = mediaAssetLeases.current.get(assetId);
        const exactLocal=exactLocalIds.has(assetId)&&!isStaged;
        const streamAllowed = exactLocal || !reservedMediaIds.includes(assetId) || reservedMediaStreamingFallbacks.current.has(assetId);
        // A freshly selected, local exact bank needs no HTML decoder at all.
        // Keep an already prepared/playing native src (e.g. a standby deck
        // moving into the current position or explicit tempo/key fallback).
        // The transport lazily attaches the same asset URL when native mode
        // is actually requested; do not delete it on later React renders.
        const existingSrc=mediaElements.current[assetId]?.getAttribute("src")||undefined;
        const deferExactCurrent=exactLocal&&active&&!existingSrc&&!mediaLease;
        const src = mediaLease?.src ?? (deferExactCurrent ? undefined : (active||exactLocal) && !isStaged && streamAllowed ? existingSrc??`/api/assets/${assetId}` : undefined);
        return (
          <audio
            key={assetId}
            aria-label={`${stemType} audio${donorAssetId ? " (swapped layer)" : ""}`}
            aria-hidden={stemType === "mix-correction" ? true : undefined}
            tabIndex={stemType === "mix-correction" ? -1 : undefined}
            data-waveyard-asset-url={`/api/assets/${assetId}`}
            ref={(element) => {
              mediaElements.current[assetId] = element;
              transport.register(assetId, element);
            }}
            src={src}
            preload={exactLocal||(!isStaged && nativeCorrectionBanks.some(bank => bank.nativeIds.length > 0 && (bank.correctionId === assetId || bank.nativeIds.includes(assetId)))) ? "metadata" : "auto"}
            onLoadedMetadata={(event) => {
              if (isStaged) {
                void finishHandoff();
                return;
              }
              if (transport.nativePcmStatus === "shared" || transport.nativePcmStatus === "preparing") return;
              // Replacing a playing element's src (Swap/Undo) resets its
              // clock and pauses it. Join the running deck, not donor time 0.
              const element = event.currentTarget;
              // The EOF-recovery transport owns this lane's decoder until
              // it has joined the verified peers. A metadata handler must
              // not independently seek or play it during that recovery.
              if(element.dataset.waveyardRecovery)return;
              const anchor = Object.values(mediaElements.current).find(
                (peer) => peer && peer !== element && !peer.paused && !peer.ended,
              );
              const at = anchor?.currentTime ?? transport.position;
              element.currentTime = Math.min(at, Math.max(0, element.duration - 0.01));
              if (transport.playing && !element.ended) {
                void element.play().then(() => setMediaError(null)).catch(() => {
                  setMediaError("The replacement stem could not resume. Pause and play to retry.");
                });
              }
            }}
            onCanPlay={() => { if (isStaged) void finishHandoff(); }}
            onError={(event) => {
              // A verified PCM lane has its own bounded failure path; the
              // deliberately retired HTML decoder no longer owns its audio.
              if(event.currentTarget.dataset.waveyardRecovery)return;
              if (pendingHandoff.current?.target.playback?.assetIds.includes(assetId)) {
                const pending = pendingHandoff.current;
                pendingHandoff.current = null;
                setHandoffTarget(null);
                setMediaError(pending.target.playback?.kind === "source"
                  ? "The full track could not load. The current stem mix is still playing."
                  : "A separated stem could not load. The original track is still playing.");
                pending.resolve(null);
                return;
              }
              if (transport.nativePcmStatus !== "shared" && transport.nativePcmStatus !== "preparing") setMediaError("An audio asset could not load. Check the connection and try playback again.");
            }}
            onEnded={(event) => {
              // A staged or stale node, or one channel's isolated EOF, is
              // never authority to end the still-playing complete bank.
              if(transport.nativePcmStatus==="shared"||transport.nativePcmStatus==="preparing"||
                item===null||mediaElements.current[assetId]!==event.currentTarget||!assetIds.includes(assetId)
                ||assetIds.some(id=>transport.recoveredLanePlaying(id)))return;
              const current=assetIds.flatMap(id=>{
                const element=mediaElements.current[id];
                return element?[{assetId:id,ended:element.ended,currentTime:element.currentTime}]:[];
              });
              if(sessionMediaBankReachedEnd({durationSeconds:duration,endedAssetId:assetId,activeAssetIds:assetIds,current}))onEnded(deckIndex,item.id);
            }}
          />
        );
      });
  const previewEnd = lead ? lead.groove.endMs / 1000 : null;
  const unavailable = !preview && !!item?.transition.leadClock && !savedBlend;
  useEffect(() => {
    if (transport.playing && (unavailable || (previewEnd !== null &&
      (transport.position >= previewEnd || previewError || mediaError)))) {
      transport.pause();
    }
  }, [unavailable, previewEnd, previewError, mediaError, transport.playing, transport.position, transport.pause]);

  if (preview && previewEnd !== null) {
    const toLead = (time: number) => preview.groove.leadAt(time * 1000) / 1000;
    const ended = transport.position >= previewEnd;
    const error = transport.error ?? mediaError ?? previewError;
    return <div data-role="lead-preview">
      {mediaNodes}
      <p><output data-testid="lead-time">{leadTime(toLead(transport.position))}</output> / {leadTime(toLead(previewEnd))}
        {" · "}{effectivePlaybackRate.toFixed(3)}× · Pitch locked</p>
      <input style={{ width: "100%" }} type="range" data-testid="lead-seek" aria-label="Seek B blend"
        min={toLead(preview.start)} max={toLead(previewEnd)} step="any"
        value={toLead(Math.min(previewEnd, Math.max(preview.start, transport.position)))}
        onChange={e => transport.seek(preview.groove.mixAt(Number(e.target.value) * 1000) / 1000)} />
      {error && <p role="alert">{error}</p>}
      {transport.nativePcmNotice && <p role="status">{transport.nativePcmNotice}</p>}
      {mediaError && <button type="button" className="button secondary" disabled={loadingLayers}
        onClick={() => setSwapRetry(n => n + 1)}>Retry preparation</button>}
      <button type="button" className="button" data-testid="play-preview"
        disabled={!!previewError || !!mediaError || (!transport.playing && !transport.starting && loadingLayers)}
        onClick={() => {
          if (transport.playing || transport.starting) { transport.pause(); return; }
          if (ended) transport.seek(preview.start);
          void transport.play();
        }}>
        {transport.starting ? "Cancel" : transport.playing ? "Pause" : loadingLayers ? "Preparing…" : ended ? "Replay B" : "Play with B leading"}
      </button>
    </div>;
  }

  return (
    <section
      className={`sess-deck wy-deck${active ? " sess-deck-active" : ""}`}
      style={{ order: active ? 1 : 3 }}
      aria-label={`Deck ${deckIndex === 0 ? "A" : "B"} · ${active ? "current" : "next"} · ${item?.track.title ?? "empty"}`}
      data-testid={`session-deck-${deckIndex === 0 ? "a" : "b"}`}
      data-role={active ? "current" : "next"}
    >
      {mediaNodes}
      {active&&webKitOriginalClock&&ordinaryRecoveryBanks.some(bank=>bank.localRangeAvailable===true)&&<button type="button" className="button secondary" data-testid="verified-original-clock" aria-pressed={verifiedOriginalClock} disabled={transport.playing||transport.starting||!canUseOriginalClock} onClick={()=>onVerifiedOriginalClock(!verifiedOriginalClock)} title="Use the verified shared sample clock for local stems at their original tempo and key.">Verified original clock: {verifiedOriginalClock?"On":"Off"}</button>}
      {(item?.mixCorrectionAssetId||transport.nativePcmStatus==="shared"||transport.nativePcmStatus==="preparing") && transport.nativePcmStatus !== "idle" && <p className="wy-deck-note" role="status" data-testid="native-pcm-status" data-clock={transport.nativePcmStatus}>{transport.nativePcmStatus === "shared" ? item?.mixCorrectionAssetId?"Source reconstruction uses a shared sample clock.":(transport.nativePcmNotice??"Original stems use a verified shared sample clock.") : transport.nativePcmStatus === "preparing" ? (transport.nativePcmNotice??"Preparing the original stem clock.") : transport.nativePcmNotice}</p>}
      {savedBlend && previewError && <p role="alert">{previewError}</p>}
      {loadingLayers && <p className="wy-deck-note" role="status">Preparing live layers — the current audio keeps playing.</p>}
      {stagingTarget?.playback?.kind === "source" && (
        <p className="wy-deck-note" role="status" data-testid="source-handoff-status">Preparing the full track — the stem mix keeps playing.</p>
      )}
      {liveSwapFailure && onRetryLiveSwap ? (
        <button type="button" className="sess-small-btn" onClick={onRetryLiveSwap}>Retry live stems</button>
      ) : mediaError && /previous layer|replacement stem|live stem loading/i.test(mediaError) && (
        <button type="button" className="sess-small-btn" onClick={() => setSwapRetry((n) => n + 1)}>Retry live stems</button>
      )}
      {item === null ? (
        <div className="wy-deck-empty">
          <span className="eyebrow">{`Deck ${deckIndex === 0 ? "A" : "B"} · ${active ? "current" : "next"}`}</span>
          <p>{active ? "Nothing loaded." : "Free. Press Next on a song in the library to line it up here."}</p>
        </div>
      ) : (
        <>
          <div className="sess-deck-head">
            <span className="eyebrow wy-deck-role" data-testid={active ? "waveyard-mix-lead" : "waveyard-queued-next"}>
              {savedBlend ? "Blend sources" : active ? "Lead track" : "Queued next"}
            </span>
            <span className="eyebrow wy-deck-letter">{`Deck ${deckIndex === 0 ? "A" : "B"} · ${active ? "current" : "next"}`}</span>
            <h3>{item.track.title}</h3>
            <p className="sess-deck-sub">
              {item.track.artist || "Unknown artist"}
              {item.analysis?.bpm != null
                ? item.analysis.bpmConfidence === null || item.analysis.bpmConfidence < 0.5
                  ? ` · ~${Math.round(item.analysis.bpm)} BPM (uncertain)`
                  : ` · ${Math.round(item.analysis.bpm)} BPM`
                : ""}
              {item.analysis?.musicalKey ? ` · ${item.analysis.musicalKey}` : ""}
              {item.analysis === null ? " · analysis pending" : ""}
            </p>
          </div>
          {(liveSwapFailure || mediaError || transport.error) && (
            <p role="alert" className="sess-status">{liveSwapFailure ?? mediaError ?? transport.error}</p>
          )}
          <div className="wy-deck-seek">
            <span>{formatClock(transport.position)}</span>
            <input
              type="range"
              aria-label={`Seek ${active ? "current" : "next"} deck`}
              min={0}
              max={Math.max(duration, 1)}
              step={0.5}
              value={Math.min(transport.position, duration)}
              onChange={(event) => transport.seek(Number(event.target.value))}
              data-testid={`seek-deck-${deckIndex}`}
            />
            <span>{formatClock(duration)}</span>
          </div>
          {active && (
            <div className="wy-session-speed">
              <span>Speed</span>
              <input
                type="range"
                aria-label="Session playback speed"
                aria-valuetext={`${effectivePlaybackRate.toFixed(2)} times${tempoMasterBpm === null ? "" : `, ${tempoMasterConfidence === null || tempoMasterConfidence < 0.5 ? "approximately " : ""}${Math.round(tempoMasterBpm * playbackRate)} BPM${tempoMasterConfidence === null || tempoMasterConfidence < 0.5 ? ", tempo uncertain" : ""}`}; ${pitchModesAvailable ? (pitchPreserving ? "pitch preserved" : "pitch follows speed") : "pitch mode unavailable"}`}
                min={SESSION_PLAYBACK_RATE_MIN}
                max={SESSION_PLAYBACK_RATE_MAX}
                step={0.01}
                value={playbackRate}
                onChange={(event) => onPlaybackRateChange(Number(event.target.value))}
                data-testid="session-playback-speed" disabled={!!savedBlend}
              />
              <output data-testid="session-speed-value">{effectivePlaybackRate.toFixed(2)}×</output>
              <button
                type="button"
                aria-label="Reset manual speed to 1.00x"
                data-testid="session-speed-reset"
                disabled={Math.abs(playbackRate - 1) < 0.001}
                onClick={() => onPlaybackRateChange(1)}
              >
                Reset
              </button>
              <small>
                {tempoMasterBpm === null
                  ? "Tempo analysis unavailable"
                  : tempoMasterConfidence === null || tempoMasterConfidence < 0.5
                    ? `~${Math.round(tempoMasterBpm * playbackRate)} BPM · tempo uncertain`
                    : `${Math.round(tempoMasterBpm * playbackRate)} BPM`}
                {` · ${pitchModesAvailable ? (pitchPreserving ? "pitch stays steady" : "pitch follows speed") : "pitch control unavailable in this browser"}`}
              </small>
              <small role="status" data-testid="session-tempo-master-status">{tempoMasterStatus}</small>
              <small role="status" data-testid="session-key-master-status">{keyMasterStatus}</small>
              {pitchModesAvailable && <button
                type="button"
                className={`wy-session-pitch-lock${pitchPreserving ? " is-active" : ""}`}
                aria-label={pitchPreserving
                  ? "Pitch locked; switch to pitch follows speed"
                  : "Pitch follows speed; enable pitch lock"}
                aria-pressed={pitchPreserving}
                disabled={pitchLockBusy || !!savedBlend}
                onClick={() => onPitchPreservingChange(!pitchPreserving)}
                data-testid="session-pitch-lock"
              >
                <span aria-hidden="true">{pitchPreserving ? "♫" : "♪"}</span>
                {pitchLockBusy ? "Switching…" : pitchPreserving ? "Pitch locked" : "Pitch follows speed"}
              </button>}
              {pitchLockMessage && (
                <small role="status" data-testid="session-pitch-lock-message">{pitchLockMessage}</small>
              )}
            </div>
          )}
          {active && (
            <div className="wy-dj-controls" role="group" aria-label="DJ cue and loop controls">
              <div className="wy-dj-loop-buttons" role="group" aria-label="Beat loops">
                <span>Loop</span>
                {SESSION_DJ_LOOP_LENGTHS.map((beats) => {
                  const range = nextSessionBeatLoop(
                    activeBeatGridMs,
                    transport.position,
                    beats,
                    activeBeatConfidence,
                  );
                  return (
                    <button
                      key={beats}
                      type="button"
                      aria-pressed={transport.loop.enabled && selectedLoopBeats === beats}
                      aria-label={`Loop ${beats} ${beats === 1 ? "beat" : "beats"}`}
                      disabled={!range}
                      onClick={() => selectBeatLoop(beats)}
                      data-testid={`session-loop-${beats}`}
                    >
                      {beats}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={!transport.loop.enabled}
                  onClick={() => {
                    transport.setLoop({ ...transport.loop, enabled: false });
                    setSelectedLoopBeats(null);
                  setSelectedLoopBars(null);
                  }}
                  data-testid="session-loop-off"
                >
                  Off
                </button>
              </div>
              <div className="wy-dj-loop-buttons" role="group" aria-label="Bar loops">
                <span>Bars</span>
                {SESSION_DJ_BAR_LENGTHS.map((bars) => {
                  const range = nextSessionBarLoop(
                    activeDownbeatGridMs,
                    transport.position,
                    bars,
                    activeDownbeatConfidence,
                  );
                  return (
                    <button
                      key={`bar-${bars}`}
                      type="button"
                      aria-pressed={transport.loop.enabled && selectedLoopBars === bars}
                      aria-label={`Loop ${bars} ${bars === 1 ? "bar" : "bars"}`}
                      disabled={!range}
                      onClick={() => selectBarLoop(bars)}
                      data-testid={`session-loop-bar-${bars}`}
                    >
                      {bars} {bars === 1 ? "bar" : "bars"}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setCuePosition(transport.currentPosition())}
                aria-label={`Set cue at ${formatClock(transport.position)}`}
                data-testid="session-set-cue"
              >
                Set cue
              </button>
              <button
                type="button"
                onClick={() => transport.seek(cuePosition)}
                aria-label={`Jump to cue at ${formatClock(cuePosition)}`}
                data-testid="session-return-cue"
              >
                Cue {formatClock(cuePosition)}
              </button>
              <small>
                {hasReliableSessionBeatEvidence(activeBeatConfidence)
                  ? "Beat loops use the measured pulse; bar actions need stable repeated four-beat accents."
                  : activeBeatGridMs?.length
                    ? "Beat evidence is low confidence; beat loops are disabled."
                    : "No measured beat grid is stored; beat loops are disabled."}
              </small>
              <small data-testid="session-bar-meter-limit">
                Bar timing is based on rhythmic accents, not a detected time signature. A disabled loop length may also lack a full span before the track ends.
              </small>
              {!hasReliableSessionDownbeatEvidence(
                activeDownbeatConfidence,
                activeDownbeatGridMs,
              ) && (
                <small data-testid="session-bar-loop-unavailable">
                  {typeof activeDownbeatConfidence === "number"
                    ? "The accent pattern does not support a stable four-beat phase; bar snap and loops are disabled."
                    : activeBeatGridMs?.length
                      ? "This stored analysis has no supported downbeat grid. A beat grid or BPM alone cannot establish bars."
                      : "No measured beat grid is stored. BPM alone cannot establish a bar."}
                </small>
              )}
            </div>
          )}
          {!active && <p className="wy-deck-note">Seeking here only previews the cue; a beat/bar transition re-cues from the grid.</p>}
          {!separated ? (
            <p className="wy-deck-note">Full source — stem controls unlock once separation finishes.</p>
          ) : (
            <div className="wy-stems" role="group" aria-label={`${active ? "Current" : "Next"} deck stems`}>
              {active && item.playback?.kind === "stems" && item.sourceAssetId === null && (
                <div className="wy-stem-toolbar sess-source-restore">
                  <p
                    role="status"
                    data-testid={`full-track-unavailable-${item.id}`}
                  >
                    Original audio unavailable · stem playback and controls remain available
                  </p>
                  {onAttachOriginalAudio && (
                    <label className="sess-source-restore-picker">
                      <span>{attachingOriginalAudio ? "Attaching…" : "Attach original audio"}</span>
                      <input
                        type="file"
                        accept=".wav,.mp3,.flac,.m4a,.aac,.ogg,audio/wav,audio/mpeg,audio/flac,audio/mp4,audio/aac,audio/ogg"
                        aria-label={`Attach original audio for ${item.track.title}`}
                        data-testid={`input-attach-original-audio-${item.id}`}
                        disabled={attachingOriginalAudio}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = "";
                          if (file) onAttachOriginalAudio(file);
                        }}
                      />
                    </label>
                  )}
                  <small>Choose a local audio file you own or are authorized to use.</small>
                </div>
              )}
              {active && item.sourceAssetId && onReturnToSource && (
                <div className="wy-stem-toolbar">
                  <span>Separated mix playing</span>
                  <button
                    type="button"
                    className="wy-stem-reset"
                    data-testid={`button-return-full-track-${item.id}`}
                    disabled={loadingLayers || stagingTarget !== null}
                    onClick={onReturnToSource}
                  >
                    Return to full track
                  </button>
                </div>
              )}
              {active && !savedBlend && <p className="wy-deck-note wy-live-note">Live swaps stay on this song&rsquo;s clock · shorter layers loop; use the Camelot wheel to cue compatible tracks.</p>}
              {active && (
                <div className="wy-stem-pad-section">
                  <div className="wy-stem-pad-caption">
                    <strong>Quick isolate</strong>
                    <span>Tap a stem to hear it alone; restore all when ready.</span>
                  </div>
                  <div className="wy-stem-pad-grid" data-layout={quickPadLayout} role="group" aria-label="Quick stem isolation">
                    {item.stems.map((stem) => {
                      const isolated = performanceSettings.isolatedStem === stem.stemType;
                      return (
                        <div key={stem.id} className="wy-stem-pad-cell" data-stem-type={stem.stemType}>
                          <button
                            type="button"
                            className="wy-stem-pad"
                            data-testid={`quick-isolate-${stem.stemType}`}
                            aria-label={`Quick isolate ${stem.stemType}`}
                            aria-pressed={isolated}
                            disabled={performanceDisabled}
                            onClick={() => onPerformanceAction({ kind: "isolate", stem: stem.stemType })}
                          >
                            <span className="wy-stem-pad-glyph" aria-hidden="true">{stem.stemType.slice(0, 1).toUpperCase()}</span>
                            <span className="wy-stem-pad-name">{stem.stemType}</span>
                          </button>
                          <button
                            type="button"
                            className={`wy-stem-pad-swap${swaps[stem.stemType] ? " has-donor" : ""}`}
                            data-testid={`quick-open-live-swap-${stem.stemType}`}
                            data-live-swap-anchor={stem.stemType}
                            aria-label={`${swaps[stem.stemType] ? "Change" : "Choose"} live donor for ${stem.stemType}`}
                            aria-expanded={openSwapPickerStem === stem.stemType}
                            aria-controls={`live-swap-picker-${stem.stemType}`}
                            disabled={onOpenSwapPicker === undefined}
                            title={`Swap ${stem.stemType} from another track`}
                            onClick={() => onOpenSwapPicker?.(stem.stemType)}
                          >
                            <span aria-hidden="true">⇄</span>
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      className="wy-stem-pad-reset"
                      data-testid="quick-restore-mix"
                      aria-label="Restore all stem levels and isolation"
                      disabled={performanceDisabled}
                      onClick={onReset}
                    >
                      <span aria-hidden="true">↻</span>
                      <small>ALL</small>
                    </button>
                  </div>
                </div>
              )}
              {active && (
                <div className="wy-performance-controls" role="group" aria-label="Live stem performance">
                  <label>
                    Snap
                    <select
                      aria-label="Snap stem changes"
                      value={performanceSettings.snap}
                      disabled={performanceDisabled}
                      onChange={(event) => onSnapChange(event.target.value as PerformanceSnap)}
                    >
                      <option value="off">Off</option>
                      <option value="quarter" disabled={!hasReliableSessionBeatEvidence(activeBeatConfidence)}>¼ beat</option>
                      <option value="half" disabled={!hasReliableSessionBeatEvidence(activeBeatConfidence)}>½ beat</option>
                      <option value="beat" disabled={!hasReliableSessionBeatEvidence(activeBeatConfidence)}>Beat</option>
                      <option
                        value="bar"
                        disabled={!hasReliableSessionDownbeatEvidence(
                          activeDownbeatConfidence,
                          activeDownbeatGridMs,
                        )}
                      >
                        {hasReliableSessionDownbeatEvidence(
                          activeDownbeatConfidence,
                          activeDownbeatGridMs,
                        ) ? "Bar" : "Bar unavailable"}
                      </option>
                    </select>
                  </label>
                  <label className="wy-performance-restore">
                    <input
                      type="checkbox"
                      aria-label="Instant Restore"
                      checked={performanceSettings.instantRestore}
                      disabled={performanceDisabled}
                      onChange={(event) => onInstantRestoreChange(event.target.checked)}
                    />
                    Instant restore
                  </label>
                  {pendingPerformanceLabel && (
                    <span className="wy-performance-pending" role="status">
                      {pendingPerformanceLabel}
                      <button type="button" onClick={onCancelPendingPerformance}>Cancel</button>
                    </span>
                  )}
                  {performanceSettings.snap !== "off" && !hasReliableSessionBeatEvidence(activeBeatConfidence) && (
                    <span className="wy-performance-note">Snap needs a beat grid with measured confidence of at least 0.50.</span>
                  )}
                  {performanceSettings.snap === "bar" && !hasReliableSessionDownbeatEvidence(
                    activeDownbeatConfidence,
                    activeDownbeatGridMs,
                  ) && (
                    <span className="wy-performance-note">No stable downbeat grid is available. Stem actions apply immediately; BPM alone cannot establish a bar.</span>
                  )}
                  <span className="wy-performance-note">Snaps use the analyzed source grid; they are not sample-locked.</span>
                </div>
              )}
              {mixChanged && (
                <div className="wy-stem-toolbar">
                  <span role="status">
                    {anySolo ? `Isolating ${performanceSettings.isolatedStem}` : "Stem levels adjusted"}
                  </span>
                  <button
                    type="button"
                    className="wy-stem-reset"
                    aria-label={`Restore all ${active ? "current" : "next"} stems`}
                    onClick={onReset}
                  >
                    Restore all
                  </button>
                </div>
              )}
              {item.stems.map((stem) => {
                const level = levels[stem.stemType] ?? 1;
                const muted = level <= 0.0001;
                const solo = performanceSettings.isolatedStem === stem.stemType;
                const silent = muted || (anySolo && !solo);
                const peak = meters?.[stem.id]?.peak ?? 0;
                return (
                  <section
                    key={stem.id}
                    className={`wy-stem-channel wy-stem-${stem.stemType}${silent ? " silent" : ""}`}
                    aria-label={`${stem.stemType} channel`}
                    data-stem-type={stem.stemType}
                  >
                    <div className="wy-stem">
                      <span
                        className="wy-stem-name"
                        title={stem.stemType === "vocals" && swaps[stem.stemType]
                          ? "Donor vocal layer selected; source-voice leakage in other stems is unverified."
                          : undefined}
                      >
                        {stem.stemType}{swaps[stem.stemType] ? stem.stemType === "vocals" ? " · donor" : " · swapped" : ""}
                      </span>
                      <span className="wy-stem-meter" aria-hidden="true">
                        <i style={{ transform: `scaleX(${Math.min(1, peak)})` }} />
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.01}
                        value={level}
                        aria-label={`${stem.stemType} level, ${active ? "current" : "next"} deck`}
                        onChange={(event) => onLevel(stem.stemType, Number(event.target.value))}
                      />
                      <span className="wy-stem-value">{level.toFixed(2)}</span>
                      <button type="button" className={`wy-toggle${muted ? " on" : ""}`} disabled={performanceDisabled} aria-pressed={muted} aria-label={`Mute ${stem.stemType}`} onClick={() => onPerformanceAction({ kind: "mute", stem: stem.stemType })}>Mute</button>
                      <button type="button" className={`wy-toggle solo${solo ? " on" : ""}`} disabled={performanceDisabled} aria-pressed={solo} aria-label={`Isolate ${stem.stemType}`} onClick={() => onPerformanceAction({ kind: "isolate", stem: stem.stemType })}>Isolate</button>
                      {active && (
                        <button
                          type="button"
                          className={`wy-toggle wy-hold-toggle${heldStem === stem.stemType ? " on" : ""}`}
                          disabled={performanceDisabled}
                          aria-pressed={heldStem === stem.stemType}
                          aria-label={`Hold to isolate ${stem.stemType}`}
                          onPointerDown={(event) => {
                            event.preventDefault();
                            holdGestureRef.current = "pointer";
                            event.currentTarget.setPointerCapture(event.pointerId);
                            onHoldStart(stem.stemType);
                          }}
                          onPointerUp={() => {
                            holdGestureRef.current = null;
                            suppressHoldClickRef.current = true;
                            onHoldEnd();
                          }}
                          onPointerCancel={() => {
                            holdGestureRef.current = null;
                            onHoldEnd();
                          }}
                          onLostPointerCapture={() => onHoldEnd()}
                          onBlur={() => onHoldEnd()}
                          onKeyDown={(event) => {
                            if ((event.key === " " || event.key === "Enter") && !event.repeat) {
                              event.preventDefault();
                              holdGestureRef.current = "keyboard";
                              onHoldStart(stem.stemType);
                            }
                          }}
                          onKeyUp={(event) => {
                            if (event.key === " " || event.key === "Enter") {
                              event.preventDefault();
                              holdGestureRef.current = null;
                              suppressHoldClickRef.current = true;
                              onHoldEnd();
                            }
                          }}
                          onClick={() => {
                            if (suppressHoldClickRef.current) {
                              suppressHoldClickRef.current = false;
                              return;
                            }
                            if (holdGestureRef.current !== null) return;
                            onHoldStart(stem.stemType);
                            window.setTimeout(onHoldEnd, 350);
                          }}
                        >
                          Hold
                        </button>
                      )}
                    </div>
                    {stemExtra?.(stem.stemType)}
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The session controller above two physical decks.
// ---------------------------------------------------------------------------

export default function SessionExperience({
  sessionId,
  variant = "full",
  command = null,
  onMissing,
  onClose,
}: {
  sessionId: string;
  variant?: "full" | "compact";
  command?: HostCommand | null;
  onMissing?: () => void;
  onClose?: () => void;
}) {
  const audioAssetPool = useMemo(() => new SessionAudioAssetPool(), [sessionId]);
  const [verifiedOriginalClock,setVerifiedOriginalClock]=useState<boolean>(()=>{try{return localStorage.getItem("waveyard-exact-original-clock-v1")==="1";}catch{return false;}});
  const updateVerifiedOriginalClock=useCallback((enabled:boolean)=>{setVerifiedOriginalClock(enabled);try{localStorage.setItem("waveyard-exact-original-clock-v1",enabled?"1":"0");}catch{}},[]);
  useEffect(() => () => audioAssetPool.dispose(), [audioAssetPool]);
  const [session, setSession] = useState<SessionDetail | null>(null);
  // Presentation only: never change the host variant or remount the playback decks.
  const [expandedPlayer, setExpandedPlayer] = useState(false);
  const [expandedControls, setExpandedControls] = useState(false);
  const [tempoCorrectionState, setTempoCorrectionState] = useState<{
    sessionId: string;
    values: ManualTempoCorrections;
  }>(() => ({ sessionId, values: readSessionTempoCorrections(sessionId) }));
  const manualTempoCorrections = tempoCorrectionState.sessionId === sessionId
    ? tempoCorrectionState.values
    : {};
  useEffect(() => {
    setTempoCorrectionState({ sessionId, values: readSessionTempoCorrections(sessionId) });
  }, [sessionId]);
  useEffect(() => {
    if (tempoCorrectionState.sessionId !== sessionId || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        `${SESSION_TEMPO_CORRECTIONS_STORAGE_KEY}:${sessionId}`,
        JSON.stringify(tempoCorrectionState.values),
      );
    } catch {
      // Corrections remain available in memory when browser storage is unavailable.
    }
  }, [sessionId, tempoCorrectionState]);
  const correctTrackTempo = useCallback((trackId: string, value: number | null) => {
    const bpm = value === null ? null : normalizeManualTempoBpm(value);
    if (value !== null && bpm === null) return;
    setTempoCorrectionState((previous) => {
      const values = previous.sessionId === sessionId ? { ...previous.values } : {};
      if (bpm === null) delete values[trackId];
      else values[trackId] = bpm;
      return { sessionId, values };
    });
  }, [sessionId]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [library, setLibrary] = useState<LibraryTrackOption[]>([]);
  const [preparingSeparationTrackIds, setPreparingSeparationTrackIds] = useState<Set<string>>(() => new Set());
  const [restoringOriginalTrackId, setRestoringOriginalTrackId] = useState<string | null>(null);
  const [addTrackId, setAddTrackId] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [movingTrack, setMovingTrack] = useState(false);
  const movingTrackRef = useRef(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const modeSavesRef = useRef(new Set<string>());
  const [modeSaves, setModeSaves] = useState<Set<string>>(() => new Set());
  const [mixSaveError, setMixSaveError] = useState(false);
  const [handoff, setHandoff] = useState<{
    projectId: string;
    remixTrackCount: number;
    preservedSwapCount?: number;
    preservedTransitionCount?: number;
    appliedTransforms?: {
      tempoBpm: number | null;
      tempoReference: string | null;
      key: string | null;
      keyReference: string | null;
      tempoSyncedClipCount: number;
      keySyncedClipCount: number;
      note: string;
    };
    transitionWarnings?: Array<{ fromTitle: string; toTitle: string; reason: string }>;
    fullSourceCount?: number;
    refused?: Array<{ title: string; reason: string }>;
  } | null>(null);
  const [sendingToStudio, setSendingToStudio] = useState(false);
  const studioHandoffInFlight = useRef(false);
  const liveSwapWarmupsRef = useRef(new Map<string, Promise<void>>());
  const donorAnalysisRequestsRef = useRef(new Map<string, Promise<DonorEntryAnalysisEvidence>>());
  const donorFitDetailsRef = useRef(new Map<string, Promise<FitPassageDonor>>());
  const fitPassageRequestRef = useRef(0);
  useEffect(() => {
    donorAnalysisRequestsRef.current.clear();
    donorFitDetailsRef.current.clear();
    fitPassageRequestRef.current++;
  }, [sessionId]);
  const [warmingLiveSwap, setWarmingLiveSwap] = useState<{
    key: string;
    sessionTrackId: string;
    stemType: string;
    donorId: string;
  } | null>(null);
  const [studioTrackSelection, setStudioTrackSelection] = useState<{ sessionId: string; trackIds: string[] } | null>(null);
  const studioReadyTrackIds = useMemo(
    () => session?.tracks.filter((item) => getStudioTrackReadiness(item, library).ready).map((item) => item.id) ?? [],
    [session?.tracks, library],
  );
  const studioSelectableTrackIds = useMemo(
    () => session?.tracks.filter((item) => {
      const readiness = getStudioTrackReadiness(item, library);
      return readiness.ready || readiness.canUseFullSource;
    }).map((item) => item.id) ?? [],
    [session?.tracks, library],
  );
  const selectedStudioTrackIds = useMemo(() => {
    if (session === null) return [];
    if (studioTrackSelection?.sessionId !== session.id) return studioReadyTrackIds;
    const availableIds = new Set(studioSelectableTrackIds);
    return studioTrackSelection.trackIds.filter((id) => availableIds.has(id));
  }, [session?.id, studioReadyTrackIds, studioSelectableTrackIds, studioTrackSelection]);

  const [currentId, setCurrentId] = useState<string | null>(null);
  const [activeDeck, setActiveDeck] = useState<0 | 1>(0);
  const [phase, setPhase] = useState<FadePhase>("idle");
  const [savingSwapKeys, setSavingSwapKeys] = useState<Set<string>>(() => new Set());
  const savingSwap = savingSwapKeys.size > 0;
  const setSwapSaving = useCallback((sessionTrackId: string, stemType: string, saving: boolean) => {
    const key = `${sessionTrackId}:${stemType}`;
    setSavingSwapKeys((previous) => {
      if (previous.has(key) === saving) return previous;
      const next = new Set(previous);
      if (saving) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const [pendingSwaps, setPendingSwaps] = useState<PendingLiveSwap[]>([]);
  const pendingLiveSwapRef = useRef(new Map<string, PendingLiveSwap>());
  const [failedLiveSwaps, setFailedLiveSwaps] = useState<FailedLiveSwap[]>([]);
  const [cancelledSwapIds, setCancelledSwapIds] = useState<Set<string>>(() => new Set());
  const pendingSwapRequestSequenceRef = useRef(0);
  const vocalChoiceRef = useRef(0);
  const swapMutationRequestVersionsRef = useRef(new Map<string, number>());
  const pendingSwapCancelRequestsRef = useRef(new Set<string>());
  const [openSwapStem, setOpenSwapStem] = useState<string | null>(null);
  const [recipientVocalHealth, setRecipientVocalHealth] = useState<{
    sessionTrackId: string;
    check: RecipientVocalLayerEnergyCheck;
  } | null>(null);
  const [mixes, setMixes] = useState<Record<string, Record<string, number>>>({});
  const [transitions, setTransitions] = useState<Record<string, TransitionConfig>>({});
  const [pendingPerformance, setPendingPerformance] = useState<PendingPerformance | null>(null);
  const [temporaryIsolation, setTemporaryIsolation] = useState<TemporaryIsolation | null>(null);
  const [masterLevel, setMasterLevel] = useState(readStoredSessionMasterLevel);
  const lastNonzeroMasterRef = useRef(masterLevel > 0 ? masterLevel : 1);
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(playbackRate);
  const [pitchModesAvailable] = useState(() => supportsSessionPitchModes());
  const [liveKeyMatchingAvailable] = useState(() => supportsLiveKeyMatching());
  const [pitchPreserving, setPitchPreserving] = useState(false);
  const pitchPreservingRef = useRef(pitchPreserving);
  const [pitchLockBusy, setPitchLockBusy] = useState(false);
  const [pitchLockMessage, setPitchLockMessage] = useState<string | null>(null);
  const [keyMode, setKeyMode] = useState<SessionKeyMode>("off");
  const [keyShiftByTrack, setKeyShiftByTrack] = useState<SessionKeyShifts>({});
  const [keyMatchBusy, setKeyMatchBusy] = useState(false);
  const [keyMatchError, setKeyMatchError] = useState<string | null>(null);
  useEffect(() => {
    setKeyMode("off");
    setKeyShiftByTrack({});
    setKeyMatchBusy(false);
    setKeyMatchError(null);
  }, [sessionId]);
  const [autoPlayId, setAutoPlayId] = useState<string | null>(null);
  const [autoCrossfadeEnabled, setAutoCrossfadeEnabled] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem("waveyard:auto-crossfade") === "on";
    } catch {
      return false;
    }
  });
  const [positions, setPositions] = useState<[number, number]>([0, 0]);
  const [laterInstrumentFit, setLaterInstrumentFit] = useState<{
    trackId: string; stemType: string; donorId: string; alternative: boolean; fromMs: number; cueMs: number;
  } | null>(null);
  const [remoteTransport, setRemoteTransport] = useState<WaveyardRemoteTransport | null>(null);
  /** Items whose stems finished while their source was audible: held until the user switches. */
  const [stemsReady, setStemsReady] = useState<Record<string, SessionTrackItem>>({});
  const [resumeAt, setResumeAt] = useState<{ itemId: string; seconds: number } | null>(null);

  const decksRef = useRef<Array<DeckApi | null>>([null, null]);

  const checkRecipientVocalLayer = useCallback((item: SessionTrackItem, deckIndex: 0 | 1) => {
    const deck = decksRef.current[deckIndex];
    const vocalStem = item.stems.find((stem) => stem.stemType === "vocals");
    if (
      !deck || deck.itemId !== item.id || !deck.hasStemChannels || !deck.transport.playing || !vocalStem
    ) {
      return assessRecipientVocalLayerEnergy(null, null);
    }
    const sourceMeters = deck.transport.readSourceMeters();
    const vocalRms = sourceMeters[vocalStem.id]?.rms;
    const bedRms = Math.sqrt(item.stems
      .filter((stem) => stem.stemType !== "vocals")
      .reduce((sum, stem) => {
        const rms = sourceMeters[stem.id]?.rms ?? 0;
        return sum + rms * rms;
      }, 0));
    return assessRecipientVocalLayerEnergy(vocalRms, bedRms);
  }, []);

  const reportKeyShiftFailure = useCallback((_itemId: string | null, message: string) => {
    setKeyMatchError(`${message} The current mix and playhead were kept.`);
  }, []);
  const pendingPerformanceRef = useRef<PendingPerformance | null>(null);
  const mixesRef = useRef(mixes);
  const transitionsRef = useRef(transitions);
  mixesRef.current = mixes;
  transitionsRef.current = transitions;
  const temporaryIsolationRef = useRef<TemporaryIsolation | null>(null);
  const fadeRef = useRef<{ raf: number; t0: number; fromDeck: 0 | 1; toDeck: 0 | 1; cfg: TransitionConfig; fromMix: Record<string, number> } | null>(null);
  const advancingRef = useRef(false);
  const [playingByDeck, setPlayingByDeck] = useState<[boolean, boolean]>([false, false]);
  const [startingByDeck, setStartingByDeck] = useState<[boolean, boolean]>([false, false]);
  const sessionRef = useRef<SessionDetail | null>(null);
  // All session GET paths share one order; committed edits invalidate older GETs.
  const sessionRequestVersion = useRef(0);
  const currentIdRef = useRef<string | null>(null);
  const autoCrossfadeStartedForRef = useRef<{
    trackId: string;
    nextTrackId: string;
    cueMs: number;
    requestId: number;
  } | null>(null);
  const automaticTransitionRequestIdRef = useRef(0);
  const pendingAutomaticTransitionRef = useRef<{
    requestId: number;
    trackId: string;
    nextTrackId: string;
    toDeck: 0 | 1;
    authority:string;
  } | null>(null);
  const activeDeckRef = useRef<0 | 1>(0);
  const masterRef = useRef(1);
  const playingRef = useRef(false);
  const remoteTransportRef = useRef<WaveyardRemoteTransport | null>(null);
  const transportOrderRef = useRef<{
    clock: number;
    sender: string;
    priority: "control" | "heartbeat";
    updatedAt: number;
  } | null>(null);
  const applyingRemoteTransportRef = useRef(false);
  const remoteApplyTimerRef = useRef<number | null>(null);
  const lastProgressBroadcastAtRef = useRef(0);
  const lastReportedPlayingRef = useRef<[boolean | null, boolean | null]>([null, null]);
  useEffect(() => { sessionRef.current = session; }, [session]);
  useEffect(() => { currentIdRef.current = currentId; }, [currentId]);
  useEffect(() => { activeDeckRef.current = activeDeck; }, [activeDeck]);
  useEffect(() => { masterRef.current = masterLevel; if (masterLevel > 0) lastNonzeroMasterRef.current = masterLevel; }, [masterLevel]);
  useEffect(() => { playingRef.current = playingByDeck[activeDeck]; }, [playingByDeck, activeDeck]);
  useEffect(() => {
    try {
      window.localStorage.setItem("waveyard:auto-crossfade", autoCrossfadeEnabled ? "on" : "off");
    } catch {
      // The control remains usable for this session when browser storage is unavailable.
    }
  }, [autoCrossfadeEnabled]);

  const currentIndex = useMemo(() => {
    if (session === null) return -1;
    if (currentId !== null) {
      const idx = session.tracks.findIndex((item) => item.id === currentId);
      if (idx !== -1) return idx;
    }
    return session.tracks.length > 0 ? 0 : -1;
  }, [session, currentId]);

  const currentItem = currentIndex >= 0 ? session?.tracks[currentIndex] ?? null : null;
  const validKeyShifts = useMemo(
    () => keyShiftsForTracks(keyShiftByTrack, session?.tracks ?? []),
    [keyShiftByTrack, session?.tracks],
  );
  useEffect(() => {
    if (!session) return;
    setKeyShiftByTrack((previous) => keyShiftsForTracks(previous, session.tracks));
  }, [session?.tracks]);
  useEffect(() => {
    setOpenSwapStem(null);
  }, [currentItem?.id]);
  const nextItem = currentIndex >= 0 ? session?.tracks[currentIndex + 1] ?? null : null;
  const previousItem = currentIndex > 0 ? session?.tracks[currentIndex - 1] ?? null : null;
  const standbyDeckIndex: 0 | 1 = activeDeck === 0 ? 1 : 0;
  const currentTransition = currentItem ? transitions[currentItem.id] ?? currentItem.transition : null;

  // ------------------------------------------------------------ persistence
  // Last accepted local cue, bound to the session AND the queue item. This
  // covers a deliberate opening/seek while a new deck is still being bound.
  const persistedCueRef = useRef<BoundSessionCue | null>(null);
  const persistState = useCallback(async (override?: {
    id?: string | null;
    position?: number;
    keyMatchMode?: SessionKeyMode;
    keyShifts?: SessionKeyShifts;
  }) => {
    const s = sessionRef.current;
    if (s === null) return;
    const id = currentIdRef.current;
    const deck = decksRef.current[activeDeckRef.current];
    const cue = resolveSessionPersistenceCue({
      sessionId: s.id,
      currentItemId: id,
      explicit: override?.position === undefined ? undefined : {
        itemId: override.id,
        position: override.position,
      },
      deck,
      previous: persistedCueRef.current,
      saved: { sessionId: s.id, itemId: s.currentSessionTrackId, position: s.positionSeconds },
    });
    if (cue === null) return;
    persistedCueRef.current = cue;
    setSaveState("saving");
    try {
      const response = await fetch(`/api/library/sessions/${s.id}/state`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentSessionTrackId: cue.itemId,
          positionSeconds: cue.position,
          keyMatchMode: override?.keyMatchMode ?? keyMode,
          keyShifts: keyShiftsForTracks(override?.keyShifts ?? keyShiftByTrack, s.tracks),
        }),
        keepalive: true,
      });
      setSaveState(response.ok ? "saved" : "error");
    } catch {
      setSaveState("error");
    }
  }, [keyMode, keyShiftByTrack]);

  // ------------------------------------------------------------------- load
  const [reloadNonce, setReloadNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        setLoadError(null);
        const requestId = ++sessionRequestVersion.current;
        try {
          const [sessionResponse, libraryResponse] = await Promise.all([
            fetch(`/api/library/sessions/${sessionId}`, { cache: "no-store" }),
            fetch("/api/library/tracks", { cache: "no-store" }),
          ]);
          if (cancelled || requestId !== sessionRequestVersion.current) return;
          if (sessionResponse.status === 404) {
            setLoadError("That session no longer exists.");
            onMissing?.();
            return;
          }
          if (!sessionResponse.ok) {
            setLoadError("The session could not be loaded right now.");
            return;
          }
          const detail = (await sessionResponse.json()).session as SessionDetail;
          if (cancelled || requestId !== sessionRequestVersion.current) return;
          const restoredCurrent =
            detail.currentSessionTrackId !== null && detail.tracks.some((item) => item.id === detail.currentSessionTrackId)
              ? detail.currentSessionTrackId
              : (detail.tracks[0]?.id ?? null);
          const nextMixes: Record<string, Record<string, number>> = {};
          const nextTransitions: Record<string, TransitionConfig> = {};
          let restoredPatches: Array<[string, string]> = [];
          if (typeof window !== "undefined") {
            try {
              restoredPatches = localStorageSessionSaveJournal(
                window.localStorage,
                `arena:waveyard:session-saves:${detail.id}`,
              ).read();
            } catch { /* Storage may be unavailable; server state remains usable. */ }
          }
          for (const item of detail.tracks) {
            const patch = sessionSavePatchForTrack(restoredPatches, detail.id, item.id);
            const allowedStemTypes = new Set(item.stems.map((stem) => stem.stemType));
            const restoredMix = normalizeStemMix(patch?.stemMixPatch);
            nextMixes[item.id] = {
              ...item.stemMix,
              ...Object.fromEntries(Object.entries(restoredMix).filter(([stemType]) => allowedStemTypes.has(stemType))),
            };
            nextTransitions[item.id] = normalizeTransitionConfig(patch?.transition) ?? item.transition;
          }
          currentIdRef.current = restoredCurrent;
          persistedCueRef.current = null;
          sessionRef.current = detail;
          setMixes(nextMixes);
          setStemsReady(Object.fromEntries(detail.tracks.flatMap((item) => {
            if (item.playbackPreference !== "source" || item.playback?.kind !== "source") return [];
            const target = stemsPlaybackTarget(item);
            return target === null ? [] : [[item.id, target]];
          })));
          setTransitions(nextTransitions);
          setCurrentId(restoredCurrent);
          setKeyMode(detail.keyMatchMode ?? "off");
          setKeyShiftByTrack(detail.keyShifts ?? {});
          setSession(detail);
          if (libraryResponse.ok) {
            const tracks = ((await libraryResponse.json()).tracks ?? []) as LibraryTrackOption[];
            if (!cancelled) setLibrary(tracks);
          }
        } catch {
          if (!cancelled && requestId === sessionRequestVersion.current) setLoadError("The session could not be loaded — check the connection and retry.");
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      ++sessionRequestVersion.current;
      clearTimeout(timer);
      // Leaving this session (switch or unmount): save where we were.
      if (sessionRef.current?.id === sessionId) void persistState();
    };
    // Retry uses the same initialization path so a session switch cannot race
    // a second loader that skips restoring the current track and saved mixes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload per session id or explicit retry only
  }, [reloadNonce, sessionId]);

  // Interval save while playing, plus pause/pagehide/hidden saves.
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (playingRef.current) void persistState();
    }, SAVE_INTERVAL_MS);
    const onHide = () => void persistState();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void persistState();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [persistState]);

  // Deck assignment: stable deck index identity; only items move between decks.
  const deckItems = useMemo<[SessionTrackItem | null, SessionTrackItem | null]>(
    () => (activeDeck === 0 ? [currentItem, nextItem] : [nextItem, currentItem]),
    [activeDeck, currentItem, nextItem],
  );

  const startAtFor = (deckIndex: 0 | 1): number => {
    const item = deckItems[deckIndex];
    if (item !== null && resumeAt !== null && resumeAt.itemId === item.id) return resumeAt.seconds;
    if (item !== null && session !== null && item.id === session.currentSessionTrackId && deckIndex === activeDeck) {
      return session.positionSeconds;
    }
    return 0;
  };

  const currentKeyShift = savedKeyShiftFor(currentItem, validKeyShifts);
  const currentSwapSetup = useMemo(
    () => getPersistedSwapSetup(session, currentItem, library, cancelledSwapIds, manualTempoCorrections, keyMode, currentKeyShift, playbackRate),
    [session, currentItem, library, cancelledSwapIds, manualTempoCorrections, keyMode, currentKeyShift, playbackRate],
  );
  const leadEffectiveKey = currentItem
    ? currentSwapSetup.fullBedDonorTrackId !== null
      ? currentSwapSetup.keyReferenceKey
      : currentSwapSetup.hasInstrumentalSwap ? null : shiftMusicalKey(currentItem.analysis?.musicalKey, currentKeyShift)
    : null;
  const leadKeyConfidence = currentSwapSetup.fullBedDonorTrackId !== null
    ? currentSwapSetup.keyReferenceConfidence
    : currentSwapSetup.hasInstrumentalSwap ? null : currentItem?.analysis?.keyConfidence;
  const nextNativeDeckKeyAvailable = queuedNativeDeckKeyAvailable(nextItem?.id ?? null, session?.swaps ?? [], cancelledSwapIds);
  const nextNativeDeckKey = nextNativeDeckKeyAvailable ? nextItem?.analysis?.musicalKey ?? null : null;
  const nextNativeDeckKeyConfidence = nextNativeDeckKeyAvailable ? nextItem?.analysis?.keyConfidence ?? null : null;
  const resolvedNextKeyMatch = nextItem
    ? resolveQueuedNativeDeckKeyMatch(keyMode, leadEffectiveKey, nextNativeDeckKey, nextNativeDeckKeyAvailable)
    : {
        semitones: null,
        sourceKey: null,
        targetKey: null,
        reason: "Choose a next track to calculate a key match.",
      };
  const nextKeyEvidence = nextItem
    ? keyCompatibilityEvidence(
        leadEffectiveKey,
        leadKeyConfidence,
        nextNativeDeckKey,
        nextNativeDeckKeyConfidence,
      )
    : null;
  const nextKeyMatch = nextItem
    && nextNativeDeckKeyAvailable
    && (keyMode === "camelot" || keyMode === "match")
    && nextKeyEvidence?.confidenceLevel !== "confident"
    ? {
        ...resolvedNextKeyMatch,
        semitones: null,
        targetKey: null,
        reason: "Key analysis confidence is too low for automatic pitch correction; preserve source pitch.",
      }
    : resolvedNextKeyMatch;
  const nextKeyShift = nextKeyMatch.semitones ?? 0;
  const nextSwapSetup = useMemo(
    () => getPersistedSwapSetup(session, nextItem, library, cancelledSwapIds, manualTempoCorrections, keyMode, nextKeyShift, playbackRate),
    [session, nextItem, library, cancelledSwapIds, manualTempoCorrections, keyMode, nextKeyShift, playbackRate],
  );
  useEffect(() => {
    if (!nextItem) return;
    const oldShift = validKeyShifts[nextItem.id]?.trackId === nextItem.track.id
      ? validKeyShifts[nextItem.id]!.semitones : null;
    const shift = queuedDeckShiftToPersist(nextKeyMatch.semitones, nextNativeDeckKeyAvailable, oldShift);
    if (shift === null || shift === oldShift) return;
    const shifts = {
      ...validKeyShifts,
      [nextItem.id]: { trackId: nextItem.track.id, semitones: shift },
    };
    setKeyShiftByTrack(shifts);
    void persistState({
      keyShifts: shifts,
    });
  }, [validKeyShifts, nextItem, nextKeyMatch.semitones, nextNativeDeckKeyAvailable, persistState, session]);
  const changeKeyMatchingMode = useCallback(async (requestedMode: SessionKeyMode) => {
    if (keyMatchBusy) return;
    if (!currentItem || !nextItem) {
      setKeyMatchError("Choose a current and next track before changing key modes.");
      return;
    }
    const matchingMode = requestedMode === "camelot" || requestedMode === "match";
    const requestedEvidence = keyCompatibilityEvidence(
      leadEffectiveKey,
      leadKeyConfidence,
      nextNativeDeckKey,
      nextNativeDeckKeyConfidence,
    );
    const requestedMatch = resolveQueuedNativeDeckKeyMatch(
      requestedMode, leadEffectiveKey, nextNativeDeckKey, nextNativeDeckKeyAvailable,
    );
    if (matchingMode && (
      !liveKeyMatchingAvailable
      || requestedMatch.semitones === null
      || requestedEvidence.confidenceLevel !== "confident"
    )) {
      setKeyMatchError(!liveKeyMatchingAvailable
        ? "Live key matching needs AudioWorklet support in a secure browser context."
        : !nextNativeDeckKeyAvailable
          ? requestedMatch.reason
          : requestedEvidence.confidenceLevel !== "confident"
            ? "Key matching needs confident analysis for both tracks; no pitch shift was applied."
            : requestedMatch.reason);
      return;
    }

    const otherDeck = activeDeck === 0 ? 1 : 0;
    const activeVocalSwap = session?.swaps.find((swap) =>
      swap.sessionTrackId === currentItem.id
      && swap.stemType === "vocals"
      && !cancelledSwapIds.has(swap.id),
    );
    const requestedCurrentShift = currentSwapSetup.fullBedDonorTrackId !== null && activeVocalSwap === undefined
      ? resolveInstrumentalBedVocalCorrection(
        requestedMode,
        currentSwapSetup.keyReferenceKey,
        currentSwapSetup.keyReferenceConfidence,
        currentItem.analysis?.musicalKey,
        currentItem.analysis?.keyConfidence ?? null,
      ).semitones
      : 0;
    const previousShifts = [
      {
        deck: activeDeck,
        item: currentItem,
        semitones: currentSwapSetup.sourceKeyShiftSemitones ?? savedKeyShiftFor(currentItem, keyShiftByTrack),
      },
      { deck: otherDeck, item: nextItem, semitones: savedKeyShiftFor(nextItem, keyShiftByTrack) },
    ] as const;
    const shifts: SessionKeyShifts = {
      [currentItem.id]: { trackId: currentItem.track.id, semitones: requestedCurrentShift },
      [nextItem.id]: { trackId: nextItem.track.id, semitones: requestedMatch.semitones ?? 0 },
    };
    const requestedShifts = [
      { deck: activeDeck, item: currentItem, semitones: requestedCurrentShift },
      { deck: otherDeck, item: nextItem, semitones: requestedMatch.semitones ?? 0 },
    ] as const;
    setKeyMatchBusy(true);
    setKeyMatchError(null);
    try {
      for (const request of requestedShifts) {
        const api = decksRef.current[request.deck];
        if (!api || api.itemId !== request.item.id) {
          throw new Error("A session deck is changing tracks. Try the key mode again in a moment.");
        }
        const assetIds = request.item.playback?.assetIds ?? [];
        if (request.semitones !== 0 && assetIds.length > 0) api.transport.prepareChannels(assetIds);
        await api.transport.setKeyShiftSemitones(request.semitones);
      }
      setKeyShiftByTrack(shifts);
      setKeyMode(requestedMode);
      void persistState({ keyMatchMode: requestedMode, keyShifts: shifts });
    } catch (error) {
      await Promise.all(previousShifts.map(async (previous) => {
        const api = decksRef.current[previous.deck];
        if (api?.itemId === previous.item.id) {
          await api.transport.setKeyShiftSemitones(previous.semitones).catch(() => undefined);
        }
      }));
      setKeyMatchError(`${error instanceof Error ? error.message : "Live key matching failed."} The previous mix and playhead were kept.`);
    } finally {
      setKeyMatchBusy(false);
    }
  }, [
    activeDeck,
    cancelledSwapIds,
    currentItem,
    currentSwapSetup,
    keyMatchBusy,
    keyShiftByTrack,
    leadEffectiveKey,
    leadKeyConfidence,
    liveKeyMatchingAvailable,
    nextItem,
    nextNativeDeckKeyAvailable,
    nextNativeDeckKey,
    nextNativeDeckKeyConfidence,
    persistState,
    session,
  ]);
  const activeSwaps = currentSwapSetup.swaps;
  const pairTrack = session?.tracks.length === 2 && currentItem?.playback?.kind === "stems"
    ? session.tracks.find(item => item.track.id !== currentItem.track.id && item.stems.length > 0) : undefined;
  const [parkOriginal, setParkOriginal] = useState(false);
  const savedClock = currentItem?.transition.leadClock;
  const planComparison = useCallback((cue?: number): LeadPreview | string => {
    if (!session || !currentItem || !pairTrack || (savedClock && pairTrack.track.id !== savedClock.trackId)) {
      return "Both songs and their original stems are needed for this lead.";
    }
    for (const role of ["drums", "bass", "vocals", "other"]) {
      if (!currentItem.stems.some(stem => stem.stemType === role && currentItem.playback?.assetIds.includes(stem.id))) {
        return "The " + role + " channel is unavailable on this deck.";
      }
      if (!savedClock && (pendingSwaps.some(p => p.sessionTrackId === currentItem.id && p.stemType === role && p.savePending)
        || failedLiveSwaps.some(p => p.sessionTrackId === currentItem.id && p.stemType === role))) {
        return "Finish the " + role + " change before comparing.";
      }
    }
    const hostBank = { trackId: currentItem.track.id, stemAssetIds: currentItem.stems.map(stem => stem.id), mixCorrectionAssetId:currentItem.mixCorrectionAssetId };
    const guestBank = { trackId: pairTrack.track.id, stemAssetIds: pairTrack.stems.map(stem => stem.id), mixCorrectionAssetId:pairTrack.mixCorrectionAssetId };
    const fixed = savedClock?.witness;
    const measured = (bank: LeadClockBank, analysis: SessionTrackItem["analysis"]) => {
      const fresh = tempoForTrack(bank.trackId, analysis, manualTempoCorrections);
      return !fresh.corrected && fresh.bpm && fresh.beatGridMs
        && (fresh.confidence ?? 0) >= .5 && (fresh.beatConfidence ?? 0) >= .5
        ? { ...bank, bpm: fresh.bpm, beatGridMs: fresh.beatGridMs } : null;
    };
    const clocks = resolveLeadClockGrids(fixed, hostBank, guestBank,
      measured(hostBank,currentItem.analysis), measured(guestBank,pairTrack.analysis));
    if (!clocks) {
      return fixed !== undefined ? "The kept lead's saved clock or exact audio bank is unavailable."
        : "Both songs need reliable measured beats.";
    }
    const { host, guest } = clocks;
    if (!pitchModesAvailable || currentSwapSetup.tempoMasterRate !== 1) {
      return "This blend needs pitch lock and the original lead clock.";
    }
    const start = cue ?? decksRef.current[activeDeck]?.transport.currentPosition() ?? 0;
    const routes: LeadClockFitRoute[] = [];
    let vocal: LeadPreview["vocal"];
    for (const saved of session.swaps) {
      if (saved.sessionTrackId !== currentItem.id || cancelledSwapIds.has(saved.id)) continue;
      const role = saved.stemType;
      const stem = pairTrack.stems.find(s => s.id === saved.toStemAssetId && s.stemType === role);
      const stretch = currentSwapSetup.tempoStretchRatios[role];
      const offset = currentSwapSetup.beatOffsets[role];
      if (saved.toTrackId !== pairTrack.track.id || !stem || activeSwaps[role] !== stem.id
        || !saved.fromStemAssetId || !currentItem.stems.some(s => s.id === saved.fromStemAssetId && s.stemType === role)
        || saved.passageShift == null || saved.donorEntryOffsetMs == null || stretch == null || offset == null
        || Math.abs((saved.atSeconds + offset) * 1000 / stretch - saved.donorEntryOffsetMs) > 2) {
        return "The saved " + role + " placement cannot be verified. Fit that part first.";
      }
      if (role === "vocals") vocal = { source: saved.donorEntryOffsetMs / 1000, at: saved.atSeconds };
      const route = makeLeadClockRoute({ role, stretch, startMs: saved.atSeconds * 1000,
        fromStemAssetId: saved.fromStemAssetId, toStemAssetId: stem.id,
        donorEntryOffsetMs: saved.donorEntryOffsetMs, durationMs: stem.durationSeconds * 1000,
        fittedGain: currentSwapSetup.fittedGains[role] ?? 1 });
      if (Math.abs(route.offsetMs - offset * 1000) > 1e-6) {
        return "The saved " + role + " offset differs from the fitted take.";
      }
      const originalRoute = witnessedLeadRoute(fixed, route);
      if (originalRoute) route.gapMs = originalRoute.gapMs;
      else if (currentItem.analysis && pairTrack.analysis) {
        route.gapMs = firstRhythmGap(host.beatGridMs, route, start * 1000, strictSectionAnalysis(currentItem.analysis),
          saved.fromStemAssetId, strictSectionAnalysis(pairTrack.analysis), stem.id);
      }
      routes.push(route);
    }
    const plan = planLeadGroove(host.beatGridMs, guest.beatGridMs, start * 1000, guest.bpm / host.bpm, routes,
      SESSION_PLAYBACK_RATE_MIN / playbackRate, SESSION_PLAYBACK_RATE_MAX / playbackRate, [host.bpm, guest.bpm], savedClock);
    if (!plan.groove) return plan.problem;
    // Both decks share one output and pitch-lock budget. If two copies
    // would exceed it, release only the paused deck's donor buffers while
    // the dialog owns playback. Closing it reinstalls the saved routes
    // through normal Play readiness without seeking or changing a choice.
    const bytes = routes.map(r => r.durationMs / 1000 * r.stretch * 48000 * 2 * Float32Array.BYTES_PER_ELEMENT);
    const parkOriginal = estimateLiveStemPitchLockMemory([...bytes, ...bytes]).peakBytes
      > LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES;
    const drums = routes.find(r => r.role === "drums");
    const rests = drums && pairTrack.analysis
      ? planRecipientDrumRests(sectionMeasurementGrid(strictSectionAnalysis(pairTrack.analysis)), pairTrack.analysis.sections, activeSwaps.drums ?? "")
      : null;
    const drumBreaks = drums ? (rests ?? []).map(rest => rest.startMs * drums.stretch - drums.offsetMs)
      .filter(ms => ms >= Math.max(start * 1000, drums.startMs) && ms < plan.groove.endMs)
      .map(ms => plan.groove.leadAt(ms) / 1000) : [];
    const witness = fixed ?? readLeadClockWitness({ version: 1,
      host: { ...hostBank, bpm: host.bpm, beatGridMs: host.beatGridMs },
      guest: { ...guestBank, bpm: guest.bpm, beatGridMs: guest.beatGridMs }, routes });
    if (!savedClock && !witness) return "This comparison's measured clock cannot be saved exactly.";
    return { groove: plan.groove, start, witness, hostBeatGridMs: host.beatGridMs, partnerBpm: guest.bpm,
      vocal, speed: playbackRate, parkOriginal, drumBreaks };
  }, [activeDeck, activeSwaps, cancelledSwapIds, currentItem, currentSwapSetup, failedLiveSwaps,
    manualTempoCorrections, pairTrack, pendingSwaps, pitchModesAvailable, playbackRate, savedClock, session]);
  const savedPlan = useMemo(() => savedClock ? planComparison(savedClock.start) : null, [savedClock, planComparison]);
  const savedLead = typeof savedPlan === "string" ? null : savedPlan;
  const leadProblem = typeof savedPlan === "string" ? savedPlan : null;
  // The source-analysis grid is not authority after an independent drum
  // placement or kept alternate lead. Manual transitions remain available;
  // beat/bar cues require the actual selected rhythm and measured downbeats.
  const currentTransitionClock=useMemo(()=>resolveSessionTransitionClock({
    beatGridMs:currentSwapSetup.rhythmClockBeatGridMs,beatConfidence:currentSwapSetup.rhythmClockBeatConfidence,
    downbeatGridMs:currentSwapSetup.rhythmClockDownbeatGridMs,downbeatConfidence:currentSwapSetup.rhythmClockDownbeatConfidence,
    independentRhythm:!!currentSwapSetup.swaps.drums,keptClock:!!savedClock,
  }),[currentSwapSetup,savedClock]);
  const nextTransitionClock=useMemo(()=>resolveSessionTransitionClock({
    beatGridMs:nextSwapSetup.rhythmClockBeatGridMs,beatConfidence:nextSwapSetup.rhythmClockBeatConfidence,
    downbeatGridMs:nextSwapSetup.rhythmClockDownbeatGridMs,downbeatConfidence:nextSwapSetup.rhythmClockDownbeatConfidence,
    independentRhythm:!!nextSwapSetup.swaps.drums,keptClock:!!nextItem?.transition.leadClock,
  }),[nextSwapSetup,nextItem?.transition.leadClock]);
  // Do not flatten a saved variable clock. An explicitly manual fade still
  // works; only duration-based auto scheduling needs a constant rate.
  const currentTransitionRate=savedClock?null:normalizeSessionPlaybackRate(playbackRate*currentSwapSetup.tempoMasterRate);
  const automaticTransitionAuthority=useMemo(()=>JSON.stringify([
    autoCrossfadeEnabled,currentTransition,currentTransitionRate,currentTransitionClock,nextTransitionClock,
  ]),[autoCrossfadeEnabled,currentTransition,currentTransitionRate,currentTransitionClock,nextTransitionClock]);
  const automaticTransitionAuthorityRef=useRef(automaticTransitionAuthority);
  automaticTransitionAuthorityRef.current=automaticTransitionAuthority;

  const activeSwapTempoStretchRatios = currentSwapSetup.tempoStretchRatios;

  const publishTransport = useCallback((snapshot: {
    trackId: string | null;
    positionSeconds: number;
    playing: boolean;
    action: "state" | "seek" | "speed" | "pitch";
    playbackRate?: number;
    pitchPreserving?: boolean;
    priority?: "control" | "heartbeat";
  }) => {
    // Speed and pitch are direct user controls even while a passive remote
    // snapshot is applying its playhead. Suppressing either command makes the
    // mirror's control appear to change briefly before the owner resets it.
    if (applyingRemoteTransportRef.current && snapshot.action !== "speed" && snapshot.action !== "pitch") return null;
    const published = publishWaveyardTransportChange({
      sessionId,
      ...snapshot,
      playbackRate: snapshot.playbackRate ?? playbackRateRef.current,
      pitchPreserving: snapshot.pitchPreserving ?? pitchPreservingRef.current,
      priority: snapshot.priority ?? "control",
    });
    if (published !== null && published.priority === "control") {
      transportOrderRef.current = {
        clock: published.clock,
        sender: published.sender,
        priority: published.priority,
        updatedAt: published.updatedAt,
      };
    }
    return published;
  }, [sessionId]);

  const changePlaybackRate = useCallback((value: number) => {
    const rate = normalizeSessionPlaybackRate(value);
    if (Math.abs(rate - playbackRateRef.current) < 0.001) return;
    playbackRateRef.current = rate;
    setPlaybackRate(rate);
    for (const deck of decksRef.current) {
      if (deck) deck.transport.setPlaybackRate(normalizeSessionPlaybackRate(rate * deck.tempoMasterRate));
    }

    const activeApi = decksRef.current[activeDeckRef.current];
    const remote = remoteTransportRef.current;
    const useRemoteState = activeApi?.transport.playing !== true && remote?.sessionId === sessionId;
    publishTransport({
      trackId: useRemoteState ? remote.trackId : currentIdRef.current,
      positionSeconds: useRemoteState
        ? remote.positionSeconds
        : activeApi?.transport.position ?? 0,
      playing: useRemoteState ? remote.playing : activeApi?.transport.playing ?? false,
      action: "speed",
      playbackRate: rate,
    });
  }, [publishTransport, sessionId]);

  const changePitchPreserving = useCallback(async (enabled: boolean) => {
    if (pitchLockBusy || !pitchModesAvailable || enabled === pitchPreservingRef.current) return;
    const previous = pitchPreservingRef.current;
    const active = decksRef.current[activeDeck];
    const standby = decksRef.current[activeDeck === 0 ? 1 : 0];
    setPitchLockBusy(true);
    setPitchLockMessage(null);
    try {
      if (!active) throw new Error("The active deck is not ready.");
      await active.transport.setPitchPreserving(enabled);
      if (standby) await standby.transport.setPitchPreserving(enabled);
      pitchPreservingRef.current = enabled;
      setPitchPreserving(enabled);
      const remote = remoteTransportRef.current;
      const activeApi = decksRef.current[activeDeckRef.current];
      const useRemoteState = activeApi?.transport.playing !== true && remote?.sessionId === sessionId;
      publishTransport({
        trackId: useRemoteState ? remote.trackId : currentIdRef.current,
        positionSeconds: useRemoteState
          ? remote.positionSeconds
          : activeApi?.transport.position ?? 0,
        playing: useRemoteState ? remote.playing : activeApi?.transport.playing ?? false,
        action: "pitch",
        pitchPreserving: enabled,
      });
    } catch (error) {
      await Promise.all([
        active?.transport.setPitchPreserving(previous).catch(() => undefined),
        standby?.transport.setPitchPreserving(previous).catch(() => undefined),
      ]);
      pitchPreservingRef.current = previous;
      setPitchLockMessage(error instanceof Error
        ? `${error.message} Playback was left running.`
        : "Pitch mode could not be changed. Playback was left running.");
    } finally {
      setPitchLockBusy(false);
    }
  }, [activeDeck, pitchLockBusy, pitchModesAvailable, publishTransport, sessionId]);

  const clearRemoteTransport = useCallback(() => {
    remoteTransportRef.current = null;
    setRemoteTransport(null);
  }, []);

  const handleDeckApi = useCallback((deckIndex: number, api: DeckApi | null) => {
    decksRef.current[deckIndex] = api;
  }, []);
  const handleDeckPlaying = useCallback((deckIndex: number, playing: boolean) => {
    const previousReported = lastReportedPlayingRef.current[deckIndex];
    lastReportedPlayingRef.current[deckIndex] = playing;
    setPlayingByDeck((prev) => {
      if (prev[deckIndex] === playing) return prev;
      const next: [boolean, boolean] = [prev[0], prev[1]];
      next[deckIndex] = playing;
      return next;
    });
    if (
      (previousReported === null ? playing : previousReported !== playing)
      && deckIndex === activeDeckRef.current
      && !applyingRemoteTransportRef.current
    ) {
      clearRemoteTransport();
      publishTransport({
        trackId: currentIdRef.current,
        positionSeconds: decksRef.current[deckIndex]?.transport.position ?? 0,
        playing,
        action: "state",
      });
    }
  }, [clearRemoteTransport, publishTransport]);
  const handleDeckStarting = useCallback((deckIndex: number, starting: boolean) => {
    setStartingByDeck((previous) => {
      if (previous[deckIndex] === starting) return previous;
      const next: [boolean, boolean] = [previous[0], previous[1]];
      next[deckIndex] = starting;
      return next;
    });
  }, []);
  const handleDeckProgress = useCallback((deckIndex: number, position: number) => {
    setPositions((prev) => {
      if (Math.abs(prev[deckIndex] - position) < 0.25) return prev;
      const next: [number, number] = [prev[0], prev[1]];
      next[deckIndex] = position;
      return next;
    });
    const api = decksRef.current[deckIndex];
    const now = Date.now();
    if (
      deckIndex === activeDeckRef.current
      && api?.transport.playing
      && !applyingRemoteTransportRef.current
      && now - lastProgressBroadcastAtRef.current >= 900
    ) {
      lastProgressBroadcastAtRef.current = now;
      clearRemoteTransport();
      publishTransport({ trackId: currentIdRef.current, positionSeconds: position, playing: true, action: "state", priority: "heartbeat" });
    }
  }, [clearRemoteTransport, publishTransport]);

  // Debounced mix + transition persistence for BOTH loaded items.
  const lastSentRef = useRef<Record<string, {
    stemMix: Record<string, number>;
    transitionJson: string;
  }>>({});
  const saveQueueRef = useRef<SessionSaveQueue | null>(null);
  useEffect(() => {
    if (session === null) return;
    let journal;
    if (typeof window !== "undefined") {
      try {
        journal = localStorageSessionSaveJournal(window.localStorage, `arena:waveyard:session-saves:${session.id}`);
      } catch {
        journal = undefined;
      }
    }
    const queue = new SessionSaveQueue(async (url, body) => {
      const response = await fetch(url, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body,
      });
      if (!response.ok) throw new Error(`Session save failed (${response.status}).`);
      const match = /^\/api\/library\/sessions\/([^/]+)\/tracks\/([^/]+)$/.exec(url);
      if (!match) return;
      const saved = lastSentRef.current[`${match[1]}:${match[2]}`];
      if (!saved) return;
      const patch = JSON.parse(body) as { stemMixPatch?: Record<string, number>; transition?: TransitionConfig };
      lastSentRef.current[`${match[1]}:${match[2]}`] = {
        stemMix: { ...saved.stemMix, ...patch.stemMixPatch },
        transitionJson: patch.transition === undefined ? saved.transitionJson : JSON.stringify(patch.transition),
      };
    }, (status) => setMixSaveError(status === "error"), 600, journal);
    saveQueueRef.current = queue;
    const flushPendingOnExit = () => { void queue.flush(); };
    window.addEventListener("pagehide", flushPendingOnExit);
    return () => {
      window.removeEventListener("pagehide", flushPendingOnExit);
      void queue.flush();
      if (saveQueueRef.current === queue) saveQueueRef.current = null;
    };
  }, [session?.id]);
  useEffect(() => {
    if (session === null) return;
    const items = [currentItem, nextItem].filter((item): item is SessionTrackItem => item !== null);
    const timer = setTimeout(() => {
      void (async () => {
        for (const item of items) {
          const key = `${session.id}:${item.id}`;
          if (lastSentRef.current[key] === undefined) {
            // First sight of this item: what's on the server is the baseline.
            lastSentRef.current[key] = {
              stemMix: effectiveMix(item, item.stemMix),
              transitionJson: JSON.stringify(item.transition),
            };
          }
          const mix = effectiveMix(item, mixes[item.id] ?? item.stemMix);
          const transition = transitions[item.id] ?? item.transition;
          const transitionJson = JSON.stringify(transition);
          const saved = lastSentRef.current[key];
          if (saved === undefined) continue;
          const url = `/api/library/sessions/${session.id}/tracks/${item.id}`;
          const pendingWrites = saveQueueRef.current?.pendingWrites(url) ?? {};
          const body = sessionSavePatchAgainstPending(saved, { stemMix: mix, transitionJson }, pendingWrites);
          if (body === null) continue;
          saveQueueRef.current?.enqueue(url, body);
        }
      })();
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on control changes for the loaded pair
  }, [session?.id, currentItem?.id, nextItem?.id, mixes, transitions]);

  // Apply effective mixes to the physical decks.
  const currentEffective = useMemo(() => effectiveMix(currentItem, currentItem ? mixes[currentItem.id] : undefined), [currentItem, mixes]);
  const nextEffective = useMemo(() => effectiveMix(nextItem, nextItem ? mixes[nextItem.id] : undefined), [nextItem, mixes]);
  const currentAudioMix = useMemo(() => {
    if (currentItem === null || temporaryIsolation?.itemId !== currentItem.id) return currentEffective;
    return Object.fromEntries(currentItem.stems.map((stem) => [
      stem.stemType,
      stem.stemType === temporaryIsolation.stemType ? temporaryIsolation.level : 0,
    ]));
  }, [currentItem, currentEffective, temporaryIsolation]);
  useEffect(() => {
    if (fadeRef.current !== null) return;
    decksRef.current[activeDeck]?.applyStemVolumes(currentAudioMix);
  }, [currentAudioMix, activeDeck, currentItem?.id]);
  useEffect(() => {
    decksRef.current[standbyDeckIndex]?.applyStemVolumes(nextEffective);
  }, [nextEffective, standbyDeckIndex, nextItem?.id]);

  const cancelPendingPerformance = useCallback((message?: string) => {
    if (pendingPerformanceRef.current !== null) {
      pendingPerformanceRef.current = null;
      setPendingPerformance(null);
    }
    if (message !== undefined) setStatus(message);
  }, []);

  const endTemporaryIsolation = useCallback(() => {
    if (temporaryIsolationRef.current === null) return;
    temporaryIsolationRef.current = null;
    setTemporaryIsolation(null);
  }, []);

  const setPerformanceForItem = useCallback((item: SessionTrackItem, patch: Partial<PerformanceSettings>) => {
    const currentConfig = transitionsRef.current[item.id] ?? item.transition;
    const performance = { ...(currentConfig.performance ?? defaultPerformance()), ...patch };
    const nextConfig = { ...currentConfig, performance };
    const nextTransitions = { ...transitionsRef.current, [item.id]: nextConfig };
    transitionsRef.current = nextTransitions;
    setTransitions(nextTransitions);
  }, []);

  const applyPerformanceActions = useCallback((
    item: SessionTrackItem,
    deckIndex: 0 | 1,
    actions: PerformanceAction[],
  ) => {
    const currentConfig = transitionsRef.current[item.id] ?? item.transition;
    let levels = effectiveMix(item, mixesRef.current[item.id] ?? item.stemMix);
    let settings = currentConfig.performance ?? defaultPerformance();
    for (const action of actions) {
      const result = performMix(levels, settings, action, item.stems.map((stem) => stem.stemType));
      levels = result.mix;
      settings = result.performance;
    }
    const nextMixes = { ...mixesRef.current, [item.id]: levels };
    mixesRef.current = nextMixes;
    setMixes(nextMixes);
    const nextTransitions = {
      ...transitionsRef.current,
      [item.id]: { ...currentConfig, performance: settings },
    };
    transitionsRef.current = nextTransitions;
    setTransitions(nextTransitions);
    decksRef.current[deckIndex]?.applyStemVolumes(levels);
    setStatus(null);
  }, []);

  const requestPerformance = useCallback((
    itemId: string,
    deckIndex: 0 | 1,
    action: PerformanceAction,
  ) => {
    const item = deckItems[deckIndex];
    if (item === null || item.id !== itemId || phase !== "idle") return;
    endTemporaryIsolation();
    const deck = decksRef.current[deckIndex];
    const settings = (transitionsRef.current[item.id] ?? item.transition).performance ?? defaultPerformance();
    const currentLevels = effectiveMix(item, mixesRef.current[item.id] ?? item.stemMix);
    const restoring = action.kind === "restore"
      || (action.kind === "isolate" && settings.isolatedStem === action.stem)
      || (action.kind === "mute" && (currentLevels[action.stem] ?? 1) <= 0.0001);
    const wantsSnap = deckIndex === activeDeck
      && item.id === currentIdRef.current
      && deck?.transport.playing === true
      && settings.snap !== "off";
    const snapEvidenceReliable = settings.snap === "bar"
      ? hasReliableSessionDownbeatEvidence(
        item.analysis?.downbeatConfidence,
        item.analysis?.downbeatGridMs,
      )
      : hasReliableSessionBeatEvidence(item.analysis?.beatConfidence);
    const shouldSnap = wantsSnap
      && snapEvidenceReliable
      && !(restoring && settings.instantRestore);
    if (!shouldSnap) {
      cancelPendingPerformance();
      applyPerformanceActions(item, deckIndex, [action]);
      if (wantsSnap && !snapEvidenceReliable) {
        setStatus(settings.snap === "bar"
          ? "Bar snap unavailable: no stable measured downbeat grid is available. The stem change was applied immediately."
          : "Beat snap unavailable: this track’s measured beat confidence is low. The stem change was applied immediately.");
      }
      return;
    }

    const position = deck?.transport.currentPosition() ?? NaN;
    let target = nextPerformanceBoundary(
      position,
      item.analysis?.beatGridMs,
      settings.snap,
      item.analysis?.downbeatGridMs,
      PERFORMANCE_MINIMUM_LEAD_SECONDS,
    );
    if (target === null) {
      cancelPendingPerformance();
      applyPerformanceActions(item, deckIndex, [action]);
      setStatus(settings.snap === "bar"
        ? "No stable measured downbeat boundary is available; applied immediately."
        : "No upcoming verified beat is available; applied immediately.");
      return;
    }
    const previous = pendingPerformanceRef.current;
    const actions = previous?.itemId === item.id && previous.deckIndex === deckIndex
      ? [...previous.actions, action]
      : [action];
    const pending: PendingPerformance = {
      itemId: item.id,
      deckIndex,
      snap: settings.snap,
      target: previous?.itemId === item.id && previous.deckIndex === deckIndex ? previous.target : target,
      previous: position,
      actions,
    };
    pendingPerformanceRef.current = pending;
    setPendingPerformance(pending);
    const targetAction = action.kind === "restore" ? "restore mix" : `${action.kind} ${action.stem}`;
    setStatus(`${targetAction} queued for the next ${settings.snap} boundary.`);
  }, [activeDeck, applyPerformanceActions, cancelPendingPerformance, deckItems, endTemporaryIsolation, phase]);

  const beginTemporaryIsolation = useCallback((itemId: string, stemType: string) => {
    if (phase !== "idle" || currentIdRef.current !== itemId || deckItems[activeDeck]?.id !== itemId) return;
    const item = deckItems[activeDeck];
    if (item === null || !item.stems.some((stem) => stem.stemType === stemType)) return;
    cancelPendingPerformance();
    const levels = effectiveMix(item, mixesRef.current[item.id] ?? item.stemMix);
    const settings = (transitionsRef.current[item.id] ?? item.transition).performance ?? defaultPerformance();
    const level = (levels[stemType] ?? 1) > 0 ? levels[stemType] : settings.recall[stemType] ?? 1;
    const temporary = { itemId, stemType, level: Math.max(0, Math.min(2, level)) };
    temporaryIsolationRef.current = temporary;
    setTemporaryIsolation(temporary);
  }, [activeDeck, cancelPendingPerformance, deckItems, phase]);

  useEffect(() => {
    const pending = pendingPerformance;
    if (pending === null) return;
    let frame = 0;
    const tick = () => {
      const live = pendingPerformanceRef.current;
      if (live === null) return;
      const item = sessionRef.current?.tracks.find((track) => track.id === live.itemId) ?? null;
      const deck = decksRef.current[live.deckIndex];
      const position = deck?.transport.currentPosition() ?? NaN;
      const valid = item !== null
        && currentIdRef.current === live.itemId
        && activeDeckRef.current === live.deckIndex
        && phase === "idle";
      const verdict = valid
        ? performanceTick(live.target, live.previous, position, deck?.transport.playing ?? false)
        : "cancel";
      live.previous = position;
      if (verdict === "wait") {
        frame = requestAnimationFrame(tick);
        return;
      }
      pendingPerformanceRef.current = null;
      setPendingPerformance(null);
      if (verdict === "apply" && item !== null) {
        applyPerformanceActions(item, live.deckIndex, live.actions);
      } else {
        setStatus("Pending stem changes cancelled: playback moved, paused, or missed the beat. Nothing was applied late.");
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [applyPerformanceActions, pendingPerformance, phase]);

  useEffect(() => {
    if (temporaryIsolation === null) return;
    if (temporaryIsolation.itemId !== currentItem?.id || phase !== "idle") endTemporaryIsolation();
  }, [currentItem?.id, endTemporaryIsolation, phase, temporaryIsolation]);

  useEffect(() => {
    const interrupt = () => endTemporaryIsolation();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") interrupt();
    };
    window.addEventListener("pointerup", interrupt);
    window.addEventListener("pointercancel", interrupt);
    window.addEventListener("blur", interrupt);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerup", interrupt);
      window.removeEventListener("pointercancel", interrupt);
      window.removeEventListener("blur", interrupt);
      document.removeEventListener("visibilitychange", onVisibility);
      interrupt();
    };
  }, [endTemporaryIsolation]);

  // Master level drives both decks outside a fade (the fade multiplies by it).
  useEffect(() => {
    try {
      window.localStorage.setItem(SESSION_MASTER_LEVEL_STORAGE_KEY, String(masterLevel));
    } catch {
      // Audio remains usable when browser storage is unavailable.
    }
  }, [masterLevel]);
  useEffect(() => {
    if (fadeRef.current !== null) return;
    decksRef.current[0]?.transport.setMasterVolume(masterLevel);
    decksRef.current[1]?.transport.setMasterVolume(masterLevel);
  }, [masterLevel]);

  // -------------------------------------------------------- transition core
  const finishTransition = useCallback(() => {
    const fade = fadeRef.current;
    if (fade === null || advancingRef.current) return;
    advancingRef.current = true;
    cancelAnimationFrame(fade.raf);
    fadeRef.current = null;
    const fromApi = decksRef.current[fade.fromDeck];
    const toApi = decksRef.current[fade.toDeck];
    fromApi?.transport.pause();
    fromApi?.transport.setMasterVolume(masterRef.current);
    toApi?.transport.setMasterVolume(masterRef.current);
    setPhase("idle");
    const s = sessionRef.current;
    if (s !== null) {
      const decision = nextSessionTrack(
        s.tracks.map((item) => ({ id: item.id, trackId: item.track.id })),
        currentIdRef.current,
      );
      if (decision.action === "play") {
        currentIdRef.current = decision.sessionTrackId;
        activeDeckRef.current = fade.toDeck;
        setCurrentId(decision.sessionTrackId);
        setActiveDeck(fade.toDeck);
        clearRemoteTransport();
        publishTransport({
          trackId: decision.sessionTrackId,
          positionSeconds: toApi?.transport.position ?? 0,
          playing: true,
          action: "state",
        });
      }
    }
    setStatus("Transition complete.");
    void persistState();
  }, [persistState, clearRemoteTransport, publishTransport]);

  const runFade = useCallback(
    (cfg: TransitionConfig, fromDeck: 0 | 1, toDeck: 0 | 1, fromMix: Record<string, number>) => {
      const t0 = performance.now();
      const tick = () => {
        const fade = fadeRef.current;
        if (fade === null) return;
        const env = crossfadeEnvelope((performance.now() - t0) / 1000, cfg.crossfadeSeconds);
        const scaled = scaleCrossfadeStemVolumes(fromMix, cfg.keepStems, env.fromGain);
        const outgoing = decksRef.current[fromDeck];
        if (outgoing?.hasStemChannels) outgoing.applyStemVolumes(scaled);
        else outgoing?.transport.applyMasterVolumeRealtime(env.fromGain * masterRef.current);
        decksRef.current[toDeck]?.transport.applyMasterVolumeRealtime(env.toGain * masterRef.current);
        if (env.done) {
          finishTransition();
          return;
        }
        fade.raf = requestAnimationFrame(tick);
      };
      fadeRef.current = { raf: 0, t0, fromDeck, toDeck, cfg, fromMix };
      fadeRef.current.raf = requestAnimationFrame(tick);
      setPhase("fading");
    },
    [finishTransition],
  );

  const beginTransition = useCallback(async (automaticCue?: {
    startInCurrentMs: number;
    incomingOffsetMs: number;
    nextTrackId: string;
    requestId: number;
    authority:string;
  }) => {
    if (phase === "fading") return;
    cancelPendingPerformance("Pending stem changes cancelled because a transition started.");
    endTemporaryIsolation();
    const fromDeck = activeDeck;
    const toDeck = standbyDeckIndex;
    const fromApi = decksRef.current[fromDeck];
    const toApi = decksRef.current[toDeck];
    const fromItem = deckItems[fromDeck];
    const toItem = deckItems[toDeck];
    if (fromApi === null || fromItem === null) {
      setStatus("Nothing is loaded in the current deck.");
      return;
    }
    if (toApi === null || toItem === null) {
      setStatus("The next deck is empty — press Next on a song in the library.");
      return;
    }
    if (toApi.itemId !== toItem.id) {
      setStatus("The next song is still loading. The current song keeps playing.");
      return;
    }
    const latestNextId = () => {
      const latest = sessionRef.current;
      const currentIndex = latest?.tracks.findIndex((item) => item.id === fromItem.id) ?? -1;
      return currentIndex >= 0 ? latest?.tracks[currentIndex + 1]?.id ?? null : null;
    };
    if (automaticCue && (
      currentIdRef.current !== fromItem.id
      || toItem.id !== automaticCue.nextTrackId
      || latestNextId() !== automaticCue.nextTrackId
      || automaticCue.authority!==automaticTransitionAuthorityRef.current
    )) return;
    let cfg = transitions[fromItem.id] ?? fromItem.transition;
    advancingRef.current = false;
    if (automaticCue) {
      pendingAutomaticTransitionRef.current = {
        requestId: automaticCue.requestId,
        trackId: fromItem.id,
        nextTrackId: automaticCue.nextTrackId,
        toDeck,
        authority:automaticCue.authority,
      };
    }

    let startInCurrent = automaticCue ? fromApi.transport.currentPosition() : fromApi.transport.position;
    let incomingOffset = 0;
    if (automaticCue) {
      // The live clock has reached the cue: do not seek or recalculate the
      // next beat. Bound the fade when a clock callback arrives slightly late.
      incomingOffset = automaticCue.incomingOffsetMs / 1000;
      cfg = { ...cfg, crossfadeSeconds: Math.min(cfg.crossfadeSeconds, remainingTransitionWallSeconds(fromItem.track.durationSeconds,startInCurrent,currentTransitionRate)??0) };
      setStatus(`Automatic ${cfg.mode === "manual" ? "crossfade" : `${cfg.mode}-aligned fade`} from ${formatClock(automaticCue.startInCurrentMs / 1000)}.`);
    } else if (cfg.mode === "beat" || cfg.mode === "bar") {
      const aligned = authoritativeTransitionStart(currentTransitionClock,nextTransitionClock,startInCurrent*1000,cfg.mode);
      if (!aligned.ok) {
        setStatus(aligned.reason);
        return;
      }
      startInCurrent = (aligned.startInCurrentMs ?? 0) / 1000;
      incomingOffset = (aligned.incomingOffsetMs ?? 0) / 1000;
      setStatus(`${aligned.reason} Fading ${cfg.crossfadeSeconds}s from ${formatClock(startInCurrent)}.`);
    } else {
      setStatus(`Crossfade ${cfg.crossfadeSeconds}s from ${formatClock(startInCurrent)}.`);
    }

    if (!automaticCue) {
      fromApi.transport.seek(startInCurrent);
      await fromApi.transport.play();
    }
    if(automaticCue&&cfg.crossfadeSeconds<=0){
      pendingAutomaticTransitionRef.current=null;
      setStatus("The automatic fade window has ended; the next track will start at the end.");
      return;
    }
    toApi.transport.seek(incomingOffset);
    if (cfg.crossfadeSeconds <= 0) {
      toApi.transport.setMasterVolume(masterRef.current);
      await toApi.transport.play();
      fromApi.transport.pause();
      fadeRef.current = { raf: 0, t0: performance.now(), fromDeck, toDeck, cfg, fromMix: {} };
      finishTransition();
      return;
    }
    toApi.transport.setMasterVolume(0);
    try {
      await toApi.transport.play();
    } catch (error) {
      if (!automaticCue) throw error;
      if (pendingAutomaticTransitionRef.current?.requestId === automaticCue.requestId) {
        pendingAutomaticTransitionRef.current = null;
        toApi.transport.setMasterVolume(masterRef.current);
      }
      return;
    }
    if (automaticCue) {
      const pending = pendingAutomaticTransitionRef.current;
      const stillSelected = currentIdRef.current === fromItem.id
        && latestNextId() === automaticCue.nextTrackId
        && pending?.requestId === automaticCue.requestId
        && pending.nextTrackId === automaticCue.nextTrackId
        && automaticCue.authority===automaticTransitionAuthorityRef.current;
      if (!stillSelected) {
        if (pending?.requestId === automaticCue.requestId) {
          toApi.transport.pause();
          toApi.transport.setMasterVolume(masterRef.current);
          pendingAutomaticTransitionRef.current = null;
        }
        return;
      }
      pendingAutomaticTransitionRef.current = null;
      cfg = { ...cfg, crossfadeSeconds: Math.min(cfg.crossfadeSeconds, remainingTransitionWallSeconds(fromItem.track.durationSeconds,fromApi.transport.currentPosition(),currentTransitionRate)??0) };
    }
    runFade(cfg, fromDeck, toDeck, { ...currentEffective });
  }, [phase, activeDeck, standbyDeckIndex, deckItems, transitions, runFade, finishTransition, currentEffective, cancelPendingPerformance, endTemporaryIsolation,currentTransitionClock,nextTransitionClock,currentTransitionRate]);

  const cancelTransition = useCallback(() => {
    const fade = fadeRef.current;
    if (fade === null) return;
    cancelAnimationFrame(fade.raf);
    const frozen = crossfadeCancel((performance.now() - fade.t0) / 1000, fade.cfg.crossfadeSeconds);
    const scaled = scaleCrossfadeStemVolumes(fade.fromMix, fade.cfg.keepStems, frozen.fromGain);
    const outgoing = decksRef.current[fade.fromDeck];
    if (outgoing?.hasStemChannels) outgoing.applyStemVolumes(scaled);
    else outgoing?.transport.setMasterVolume(frozen.fromGain * masterRef.current);
    decksRef.current[fade.toDeck]?.transport.setMasterVolume(frozen.toGain * masterRef.current);
    fadeRef.current = null;
    setPhase("idle");
    setStatus("Transition frozen — both decks hold their levels.");
  }, []);

  const abortTransition = useCallback((message: string) => {
    const fade = fadeRef.current;
    if (fade === null) return;
    cancelAnimationFrame(fade.raf);
    const outgoing = decksRef.current[fade.fromDeck];
    const incoming = decksRef.current[fade.toDeck];
    incoming?.transport.pause();
    incoming?.transport.setMasterVolume(masterRef.current);
    outgoing?.transport.setMasterVolume(masterRef.current);
    if (outgoing?.hasStemChannels) outgoing.applyStemVolumes(currentEffective);
    fadeRef.current = null;
    advancingRef.current = false;
    setPhase("idle");
    setStatus(message);
  }, [currentEffective]);

  const togglePlay = useCallback(async () => {
    if (phase === "fading") cancelTransition();
    cancelPendingPerformance("Pending stem changes cancelled by playback control.");
    endTemporaryIsolation();
    const api = decksRef.current[activeDeck];
    if (api === null) return;
    if (api.transport.starting) {
      api.transport.pause();
      return;
    }
    const remote = remoteTransportRef.current;
    if (!api.transport.playing && remote?.sessionId === sessionId && remote.playing) {
      const paused = publishTransport({
        trackId: remote.trackId,
        positionSeconds: remote.positionSeconds,
        playing: false,
        action: "state",
      });
      if (paused !== null) {
        remoteTransportRef.current = paused;
        setRemoteTransport(paused);
      }
      return;
    }
    if (api.transport.playing) {
      clearRemoteTransport();
      api.transport.pause();
      const position = api.readPersistenceCue();
      if (position !== null) void persistState({ id: api.itemId, position });
      else void persistState();
    } else {
      clearRemoteTransport();
      if (leadProblem) { setStatus(leadProblem); return; }
      if (savedLead && (api.transport.currentPosition() >= savedLead.groove.endMs / 1000 - .01
        || api.transport.currentPosition() < savedLead.start - .01)) api.transport.seek(savedLead.start);
      await api.transport.play();
    }
  }, [leadProblem, savedLead, activeDeck, phase, cancelTransition, persistState, sessionId, publishTransport, clearRemoteTransport, cancelPendingPerformance, endTemporaryIsolation]);

  const handleDeckEnded = useCallback(
    (deckIndex: number, itemId: string) => {
      // Each stem element fires ended; only the first, for the current item, counts.
      if (fadeRef.current !== null || itemId !== currentIdRef.current || deckIndex !== activeDeckRef.current) return;
      decksRef.current[deckIndex]?.transport.pause();
      const s = sessionRef.current;
      if (s === null) return;
      const decision = nextSessionTrack(s.tracks.map((item) => ({ id: item.id, trackId: item.track.id })), currentIdRef.current);
      if (decision.action === "play") {
        const toDeck: 0 | 1 = deckIndex === 0 ? 1 : 0;
        currentIdRef.current = decision.sessionTrackId;
        activeDeckRef.current = toDeck;
        setCurrentId(decision.sessionTrackId);
        setActiveDeck(toDeck);
        const toApi = decksRef.current[toDeck];
        if (toApi) {
          toApi.transport.setMasterVolume(masterRef.current);
          void toApi.transport.play();
        }
        clearRemoteTransport();
        publishTransport({
          trackId: decision.sessionTrackId,
          positionSeconds: toApi?.transport.position ?? 0,
          playing: true,
          action: "state",
        });
        setStatus("Track finished — the next deck took over.");
        void persistState({ id: decision.sessionTrackId, position: 0 });
      } else {
        setStatus(decision.reason === "empty-session" ? "This session has no tracks yet." : "End of session.");
        void persistState();
      }
    },
    [persistState, clearRemoteTransport, publishTransport],
  );

  // ----------------------------------------------------------- queue edits
  const mutate = useCallback(async (
    input: RequestInfo,
    init: RequestInit,
    swapScope?: SwapMutationScope,
  ): Promise<SessionDetail | null> => {
    const isCurrentSwapMutation = () =>
      swapScope?.requestSequence === undefined ||
      swapMutationRequestVersionsRef.current.get(swapMutationKey(swapScope)) === swapScope.requestSequence;
    try {
      const response = await fetch(input, init);
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string; session?: SessionDetail } | null;
        if (!isCurrentSwapMutation()) return null;
        if (response.status === 409 && body?.session && sessionRef.current?.id === body.session.id) {
          // Only replace ordering/membership. A rejected move must not reset
          // this tab's live transport, mix, or audible playback selection.
          const current = sessionRef.current;
          const previous = new Map(current.tracks.map((item) => [item.id, item]));
          const next = {
            ...current,
            tracks: body.session.tracks.map((item) => {
              const old = previous.get(item.id);
              return old ? { ...old, position: item.position, queueItemId: item.queueItemId } : item;
            }),
          };
          ++sessionRequestVersion.current;
          sessionRef.current = next;
          setSession(next);
        }
        setStatus(body?.error ?? "The session change was rejected.");
        return null;
      }
      const body = await response.json() as {
        session?: SessionDetail; sessionId?: string; selection?: SessionDetail["swaps"][number];
      };
      const detail = body.session ?? (body.selection && swapScope && sessionRef.current
        && body.sessionId === sessionRef.current.id
        ? { ...sessionRef.current, swaps: [body.selection] } : null);
      if (!detail || (sessionRef.current !== null && sessionRef.current.id !== detail.id)) return null;
      // A slower response for an earlier choice must not replace the session's
      // current donor or trigger another audio-graph swap.
      if (!isCurrentSwapMutation()) return detail;
      const current = sessionRef.current;
      const nextDetail = swapScope && current !== null
        ? {
          ...detail,
          // A swap changes one channel only. Keep the latest transport/track
          // state and merge only that channel so an older response cannot
          // erase a different stem's newer selection.
          tracks: current.tracks,
          currentSessionTrackId: current.currentSessionTrackId,
          positionSeconds: current.positionSeconds,
          swaps: [
            ...current.swaps.filter((swap) =>
              swap.sessionTrackId !== swapScope.sessionTrackId || swap.stemType !== swapScope.stemType,
            ),
            ...detail.swaps.filter((swap) =>
              swap.sessionTrackId === swapScope.sessionTrackId && swap.stemType === swapScope.stemType,
            ),
          ],
        }
        : detail;
      setMixes((prev) => {
        const next = { ...prev };
        for (const item of nextDetail.tracks) if (!(item.id in next)) next[item.id] = { ...item.stemMix };
        return next;
      });
      setTransitions((prev) => {
        const next = { ...prev };
        for (const item of nextDetail.tracks) if (!(item.id in next)) next[item.id] = item.transition;
        return next;
      });
      ++sessionRequestVersion.current;
      sessionRef.current = nextDetail;
      setSession(nextDetail);
      if (swapScope) publishWaveyardQueueChange([detail.id]);
      return nextDetail;
    } catch {
      if (isCurrentSwapMutation()) setStatus("The session change could not be saved — network error.");
      return null;
    }
  }, []);

  const jumpTo = useCallback(
    (itemId: string, autoplay = false) => {
      if (fadeRef.current !== null) cancelTransition();
      const api = decksRef.current[activeDeckRef.current];
      if (itemId === currentIdRef.current) {
        if (autoplay && api && !api.transport.playing) {
          clearRemoteTransport();
          void api.transport.play();
        }
        return;
      }
      api?.transport.pause();
      autoCrossfadeStartedForRef.current = null;
      currentIdRef.current = itemId;
      setAutoPlayId(autoplay ? itemId : null);
      setCurrentId(itemId);
      clearRemoteTransport();
      publishTransport({ trackId: itemId, positionSeconds: 0, playing: autoplay, action: "state" });
      void persistState({ id: itemId, position: 0 });
    },
    [cancelTransition, persistState, clearRemoteTransport, publishTransport],
  );

  const remotePitchApplyRef = useRef(Promise.resolve());
  const receiveRemoteTransport = useCallback((incoming: WaveyardRemoteTransport) => {
    if (incoming.sessionId !== sessionId) return;
    const previous = transportOrderRef.current;
    if (incoming.priority === "heartbeat") {
      if (previous && (
        incoming.sender !== previous.sender
        || incoming.clock !== previous.clock
        || incoming.updatedAt <= previous.updatedAt
      )) return;
    } else if (previous && (
      incoming.clock < previous.clock
      || (incoming.clock === previous.clock
        && previous.priority === "control"
        && incoming.sender <= previous.sender)
    )) return;
    transportOrderRef.current = {
      clock: incoming.clock,
      sender: incoming.sender,
      priority: incoming.priority,
      updatedAt: incoming.updatedAt,
    };
    if (incoming.pitchPreserving !== undefined) {
      const enabled = incoming.pitchPreserving;
      remotePitchApplyRef.current = remotePitchApplyRef.current.then(async () => {
        const previousMode = pitchPreservingRef.current;
        if (enabled !== previousMode) {
          setPitchLockBusy(true);
          setPitchLockMessage(null);
          try {
            const decks = decksRef.current.filter((deck): deck is DeckApi => deck !== null);
            await Promise.all(decks.map((deck) => deck.transport.setPitchPreserving(enabled)));
            pitchPreservingRef.current = enabled;
            setPitchPreserving(enabled);
          } catch (error) {
            await Promise.all(decksRef.current.map((deck) =>
              deck?.transport.setPitchPreserving(previousMode).catch(() => undefined),
            ));
            setPitchLockMessage(error instanceof Error
              ? `${error.message} Playback was left running.`
              : "Pitch mode could not be changed. Playback was left running.");
          } finally {
            setPitchLockBusy(false);
          }
        }
        if (incoming.action === "pitch") {
          const activeApi = decksRef.current[activeDeckRef.current];
          if (activeApi?.transport.playing) {
            publishTransport({
              trackId: currentIdRef.current,
              positionSeconds: activeApi.transport.position,
              playing: true,
              action: "pitch",
              pitchPreserving: pitchPreservingRef.current,
            });
          }
        }
      }).catch(() => undefined);
    }
    if (incoming.playbackRate !== undefined) {
      const rate = normalizeSessionPlaybackRate(incoming.playbackRate);
      playbackRateRef.current = rate;
      setPlaybackRate(rate);
      for (const deck of decksRef.current) {
        if (deck) deck.transport.setPlaybackRate(normalizeSessionPlaybackRate(rate * deck.tempoMasterRate));
      }
    }
    if (incoming.action === "speed" || incoming.action === "pitch") {
      // A mirror can change speed without moving the active owner's playhead.
      const activeApi = decksRef.current[activeDeckRef.current];
      if (incoming.action === "speed" && activeApi?.transport.playing && incoming.playbackRate !== undefined) {
        publishTransport({
          trackId: currentIdRef.current,
          positionSeconds: activeApi.transport.position,
          playing: true,
          action: "speed",
          playbackRate: playbackRateRef.current,
        });
      }
      return;
    }
    remoteTransportRef.current = incoming;
    setRemoteTransport(incoming);
    if (fadeRef.current !== null) abortTransition("The other Waveyard tab changed playback.");

    const matchingDeck = incoming.trackId === null
      ? activeDeckRef.current
      : deckItems[0]?.id === incoming.trackId
        ? 0
        : deckItems[1]?.id === incoming.trackId
          ? 1
          : activeDeckRef.current;
    const api = decksRef.current[matchingDeck];
    const sameTrack = incoming.trackId === currentIdRef.current;
    const preservePlayingSeek = incoming.action === "seek" && incoming.playing && sameTrack && api?.transport.playing;
    applyingRemoteTransportRef.current = true;
    if (!preservePlayingSeek) api?.transport.pause();
    if (sameTrack && incoming.trackId !== null) api?.transport.seek(incoming.positionSeconds);
    if (remoteApplyTimerRef.current !== null) window.clearTimeout(remoteApplyTimerRef.current);
    remoteApplyTimerRef.current = window.setTimeout(() => {
      applyingRemoteTransportRef.current = false;
      remoteApplyTimerRef.current = null;
    }, 300);

    activeDeckRef.current = matchingDeck;
    setActiveDeck(matchingDeck);
    currentIdRef.current = incoming.trackId;
    setCurrentId(incoming.trackId);
    setAutoPlayId(null);
    setPositions((previousPositions) => {
      const next: [number, number] = [previousPositions[0], previousPositions[1]];
      next[matchingDeck] = incoming.positionSeconds;
      return next;
    });
    if (!incoming.playing) void persistState({ id: incoming.trackId, position: incoming.positionSeconds });
  }, [sessionId, deckItems, abortTransition, persistState, publishTransport]);

  useEffect(() => {
    if (remoteTransport === null || remoteTransport.sessionId !== sessionId) return;
    const deckIndex = activeDeck;
    if (remoteTransport.trackId !== null && deckItems[deckIndex]?.id !== remoteTransport.trackId) return;
    const api = decksRef.current[deckIndex];
    if (api === null) return;
    const preservePlayingSeek = remoteTransport.action === "seek"
      && remoteTransport.playing
      && api.transport.playing;
    applyingRemoteTransportRef.current = true;
    if (!preservePlayingSeek) api.transport.pause();
    if (remoteTransport.trackId !== null) api.transport.seek(remoteTransport.positionSeconds);
    if (remoteApplyTimerRef.current !== null) window.clearTimeout(remoteApplyTimerRef.current);
    remoteApplyTimerRef.current = window.setTimeout(() => {
      applyingRemoteTransportRef.current = false;
      remoteApplyTimerRef.current = null;
    }, 300);
    return () => {
      if (remoteApplyTimerRef.current !== null) window.clearTimeout(remoteApplyTimerRef.current);
      remoteApplyTimerRef.current = null;
      applyingRemoteTransportRef.current = false;
    };
  }, [remoteTransport, sessionId, activeDeck, deckItems]);

  // Commands from the library (play now / load / line up next).
  const lastCommandRef = useRef(0);
  useEffect(() => {
    if (command === null || command.seq === lastCommandRef.current || session === null || session.id !== sessionId) return;
    lastCommandRef.current = command.seq;
    void (async () => {
      let s = sessionRef.current;
      if (s === null) return;
      if (command.kind === "refresh") {
        const previousCurrentId = currentIdRef.current;
        const previousIndex = s.tracks.findIndex((item) => item.id === previousCurrentId);
        const previousNextId = previousIndex >= 0 ? s.tracks[previousIndex + 1]?.id ?? null : null;
        const wasPlaying = playingRef.current;
        const requestId = ++sessionRequestVersion.current;
        try {
          const response = await fetch(`/api/library/sessions/${s.id}`, { cache: "no-store" });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const detail = (await response.json()).session as SessionDetail;
          if (requestId !== sessionRequestVersion.current || sessionRef.current?.id !== detail.id) return;
          const latest = sessionRef.current;
          if (latest === null || latest.id !== detail.id) return;
          const audible = new Set<string>();
          for (const [index, deck] of decksRef.current.entries()) {
            const deckItem = deckItems[index as 0 | 1];
            if (deck?.transport.playing && deckItem) audible.add(deckItem.id);
          }
          const tracks = detail.tracks.map((item) => {
            const old = latest.tracks.find((candidate) => candidate.id === item.id);
            // Keep the new saved preference, but don't replace media already
            // playing on either deck. The preference takes effect on a later load.
            return old && old.playback?.kind !== item.playback?.kind && audible.has(item.id)
              ? { ...item, playback: old.playback }
              : item;
          });
          const refreshed = { ...detail, tracks };
          const currentRetained = previousCurrentId === null || detail.tracks.some((item) => item.id === previousCurrentId);
          const nextRetained = previousNextId === null || detail.tracks.some((item) => item.id === previousNextId);
          const wasFading = fadeRef.current !== null;
          const removedCurrent = previousCurrentId !== null && !currentRetained;
          const removedNext = previousNextId !== null && !nextRetained;
          if (wasFading && (removedCurrent || removedNext)) {
            abortTransition(removedCurrent
              ? "The current song was removed; switching to a remaining song."
              : "The mix target was removed; current playback continues.");
          }

          const liveIds = new Set(detail.tracks.map((item) => item.id));
          setMixes((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => liveIds.has(id))));
          setTransitions((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => liveIds.has(id))));
          setStemsReady((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => liveIds.has(id))));
          sessionRef.current = refreshed;
          setSession(refreshed);

          if (previousCurrentId === null || currentRetained) {
            if (!(wasFading && removedNext)) {
              setStatus("Saved queue changes are reflected in the listening order.");
            }
            return;
          }
          const fallbackIndex = Math.min(Math.max(previousIndex, 0), detail.tracks.length - 1);
          const fallbackId = detail.tracks[fallbackIndex]?.id ?? null;
          if (fallbackId !== null) {
            jumpTo(fallbackId, wasPlaying);
            setStatus(wasPlaying ? "Removed the current song; playing the next remaining song." : "Removed the current song from the listening order.");
          } else {
            if (fadeRef.current !== null) cancelTransition();
            decksRef.current.forEach((api) => api?.transport.pause());
            currentIdRef.current = null;
            setCurrentId(null);
            setAutoPlayId(null);
            clearRemoteTransport();
            publishTransport({ trackId: null, positionSeconds: 0, playing: false, action: "state" });
            void persistState({ id: null, position: 0 });
            setStatus("The listening order is empty.");
          }
        } catch {
          if (requestId === sessionRequestVersion.current) setStatus("The saved queue changed, but the listening order could not be refreshed.");
        }
        return;
      }
      if (command.kind === "enqueue") {
        const ids = command.trackIds?.length ? command.trackIds : [command.trackId];
        const startFirst = s.tracks.length === 0 && currentIdRef.current === null;
        let firstAdded: string | null = null;
        for (const [index, trackId] of ids.entries()) {
          const latest = sessionRef.current;
          if (latest === null) return;
          const queueItemId = command.queueItemIds?.[index];
          const detail = await mutate(`/api/library/sessions/${latest.id}/tracks`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              trackId,
              position: latest.tracks.length,
              ...(queueItemId === undefined ? {} : { queueItemId }),
            }),
          });
          if (detail === null) return;
          s = detail;
          if (firstAdded === null) {
            firstAdded = detail.tracks.at(-1)?.id ?? null;
          }
        }
        if (startFirst && firstAdded !== null) jumpTo(firstAdded, true);
        setStatus(`${ids.length} song${ids.length === 1 ? "" : "s"} added to the listening order.`);
        return;
      }
      const curIdx = s.tracks.findIndex((item) => item.id === currentIdRef.current);
      const existing = s.tracks.find((item) => item.track.id === command.trackId) ?? null;
      const insertAt = curIdx >= 0 ? curIdx + 1 : s.tracks.length;
      if (command.kind === "next") {
        if (existing !== null && existing.id === currentIdRef.current) {
          setStatus("That song is already playing.");
          return;
        }
        const existingIdx = existing ? s.tracks.indexOf(existing) : -1;
        const detail = existing
          ? await mutate(`/api/library/sessions/${s.id}/tracks`, {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ sessionTrackId: existing.id, position: existingIdx < curIdx ? curIdx : insertAt, expectedOrder: s.tracks.map((item) => item.id) }),
            })
          : await mutate(`/api/library/sessions/${s.id}/tracks`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ trackId: command.trackId, position: insertAt }),
            });
        if (detail !== null) {
          const title = detail.tracks.find((item) => item.track.id === command.trackId)?.track.title ?? "Track";
          setStatus(`Up next: ${title}.`);
        }
        return;
      }
      let target = existing?.id ?? null;
      if (target === null) {
        const before = new Set(s.tracks.map((item) => item.id));
        const detail = await mutate(`/api/library/sessions/${s.id}/tracks`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ trackId: command.trackId, position: insertAt }),
        });
        if (detail === null) return;
        target = detail.tracks.find((item) => !before.has(item.id) && item.track.id === command.trackId)?.id ?? null;
      }
      if (target !== null) jumpTo(target, command.kind === "play");
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- process each command once, after load
  }, [command, session, sessionId]);

  const addTrack = useCallback(() => {
    if (addTrackId === "" || session === null) return;
    void mutate(`/api/library/sessions/${session.id}/tracks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ trackId: addTrackId }),
    }).then((detail) => detail && setStatus("Added to the end of the session."));
    setAddTrackId("");
  }, [addTrackId, session, mutate]);

  const setSessionTrackAsNext = useCallback(async (itemId: string) => {
    if (session === null || itemId === currentIdRef.current) return;
    const currentPosition = session.tracks.findIndex((item) => item.id === currentIdRef.current);
    const targetPosition = session.tracks.findIndex((item) => item.id === itemId);
    if (targetPosition < 0) return;
    const position = currentPosition < 0
      ? 0
      : targetPosition < currentPosition
        ? currentPosition
        : currentPosition + 1;
    const detail = await mutate(`/api/library/sessions/${session.id}/tracks`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionTrackId: itemId, position, expectedOrder: session.tracks.map((item) => item.id) }),
    });
    if (detail === null) return;
    const title = detail.tracks.find((item) => item.id === itemId)?.track.title ?? "Track";
    publishWaveyardQueueChange([session.id]);
    setStatus(`Up next: ${title}.`);
  }, [session, mutate]);

  const setLibraryTrackAsNext = useCallback(async (trackId: string) => {
    const latest = sessionRef.current;
    if (latest === null) return;
    const existing = latest.tracks.find((item) => item.track.id === trackId);
    if (existing !== undefined) {
      await setSessionTrackAsNext(existing.id);
      return;
    }
    const currentPosition = latest.tracks.findIndex((item) => item.id === currentIdRef.current);
    const position = currentPosition < 0 ? 0 : currentPosition + 1;
    const previousIds = new Set(latest.tracks.map((item) => item.id));
    const detail = await mutate(`/api/library/sessions/${latest.id}/tracks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ trackId, position }),
    });
    if (detail === null) return;
    const added = detail.tracks.find((item) => !previousIds.has(item.id) && item.track.id === trackId);
    if (added === undefined) {
      setStatus("The track was added, but could not be placed in the session.");
      return;
    }
    publishWaveyardQueueChange([latest.id]);
    setStatus(`Up next: ${added.track.title}.`);
  }, [mutate, setSessionTrackAsNext]);

  const moveTrack = useCallback(
    async (itemId: string, direction: -1 | 1) => {
      if (session === null || movingTrackRef.current) return;
      const item = session.tracks.find((entry) => entry.id === itemId);
      if (item === undefined) return;
      const sessionOnly = item.queueItemId === null;
      const candidates = sessionOnly ? session.tracks.filter((entry) => entry.queueItemId === null) : session.tracks;
      const target = candidates[candidates.findIndex((entry) => entry.id === itemId) + direction];
      if (target === undefined) return;
      movingTrackRef.current = true;
      setMovingTrack(true);
      try {
        const detail = await mutate(`/api/library/sessions/${session.id}/tracks`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionTrackId: itemId, position: target.position, sessionOnly, expectedOrder: session.tracks.map((entry) => entry.id) }),
        });
        if (detail !== null) {
          publishWaveyardQueueChange([session.id]);
          setStatus("Session order updated.");
        }
      } finally {
        movingTrackRef.current = false;
        setMovingTrack(false);
      }
    },
    [session, mutate],
  );

  const removeTrack = useCallback(
    (itemId: string) => {
      if (session === null) return;
      const previousIndex = session.tracks.findIndex((item) => item.id === itemId);
      const wasPlaying = playingRef.current;
      void mutate(`/api/library/sessions/${session.id}/tracks?sessionTrackId=${itemId}`, { method: "DELETE" }).then((detail) => {
        if (detail === null) return;
        saveQueueRef.current?.forget(`/api/library/sessions/${session.id}/tracks/${itemId}`);
        publishWaveyardQueueChange([session.id]);
        if (currentIdRef.current !== itemId) return;
        const fallbackIndex = Math.min(Math.max(previousIndex, 0), detail.tracks.length - 1);
        const fallback = detail.tracks[fallbackIndex]?.id ?? null;
        if (fallback !== null) jumpTo(fallback, wasPlaying);
        else {
          decksRef.current.forEach((api) => api?.transport.pause());
          currentIdRef.current = null;
          setCurrentId(null);
          setAutoPlayId(null);
          void persistState({ id: null, position: 0 });
        }
      });
    },
    [session, mutate, jumpTo, persistState, clearRemoteTransport, publishTransport],
  );

  const warmLiveSwap = useCallback(
    (stemType: string, donor: {
      id: string;
      stems?: SessionTrackItem["stems"];
      bpm?: number | null;
      bpmConfidence?: number | null;
      beatConfidence?: number | null;
      analysis?: TempoAnalysis;
    }) => {
      if (session === null || currentItem === null) return Promise.resolve();
      const recipientStemId = currentItem.stems.find((stem) => stem.stemType === stemType)?.id;
      if (!recipientStemId) return Promise.resolve();
      const recipientTempo = tempoForTrack(currentItem.track.id, currentItem.analysis, manualTempoCorrections);
      const donorTempo = tempoForTrack(donor.id, donor.analysis ?? {
        bpm: donor.bpm ?? null,
        bpmConfidence: donor.bpmConfidence,
        beatConfidence: donor.beatConfidence,
      }, manualTempoCorrections);
      const tempoStretchRatio = liveStemTempoStretchRatio(
        recipientTempo.bpm,
        donorTempo.bpm,
        {
          vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, donorTempo),
          recipientBpmConfidence: recipientTempo.confidence,
          donorBpmConfidence: donorTempo.confidence,
          recipientBeatConfidence: recipientTempo.beatConfidence,
          donorBeatConfidence: donorTempo.beatConfidence,
        },
      ) ?? 1;
      const key = `${activeDeck}:${currentItem.id}:${stemType}:${donor.id}:${tempoStretchRatio.toFixed(6)}`;
      const existing = liveSwapWarmupsRef.current.get(key);
      if (existing) return existing;

      const selectedAt = performance.now();
      setWarmingLiveSwap({
        key,
        sessionTrackId: currentItem.id,
        stemType,
        donorId: donor.id,
      });
      let warming!: Promise<void>;
      warming = (async () => {
        let donorStem = donor.stems?.find((stem) => stem.stemType === stemType);
        let donorAnalysis = donor.analysis;
        if (!donorStem || needsDetailedDonorEntryAnalysis(donorAnalysis as SessionTrackAnalysis | null ?? null)) {
          const response = await fetch(
            `/api/library/tracks/${encodeURIComponent(donor.id)}?includeSessionAnalysis=true`,
            { cache: "no-store" },
          );
          if (!response.ok) return;
          const body = await response.json() as {
            sessionAnalysis?: unknown;
            track?: { stems?: SessionTrackItem["stems"] };
          };
          donorStem ??= body.track?.stems?.find((stem) => stem.stemType === stemType);
          if (body.sessionAnalysis && typeof body.sessionAnalysis === "object") {
            donorAnalysis = body.sessionAnalysis as SessionTrackAnalysis;
          }
        }
        if (!donorStem) return;
        const selectedDonorTempo = tempoForTrack(donor.id, donorAnalysis, manualTempoCorrections);
        const preparationRatio = liveStemTempoStretchRatio(
          recipientTempo.bpm,
          selectedDonorTempo.bpm,
          {
            vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, selectedDonorTempo),
            recipientBpmConfidence: recipientTempo.confidence,
            donorBpmConfidence: selectedDonorTempo.confidence,
            recipientBeatConfidence: recipientTempo.beatConfidence,
            donorBeatConfidence: selectedDonorTempo.beatConfidence,
          },
        ) ?? 1;
        // The progressive native-tempo path needs only a bounded WAV header
        // preflight. Do not fetch/decode the entire donor during hover/save warmup.
        if (Math.abs(preparationRatio - 1) < 0.001) return;
        await decksRef.current[activeDeck]?.preloadStem(
          recipientStemId,
          liveStemAssetId(donorStem.id),
          preparationRatio,
          selectedAt,
        );
      })().catch(() => {
        // Warming is optional; the normal selection path still fetches and reports failures.
      }).finally(() => {
        if (liveSwapWarmupsRef.current.get(key) === warming) liveSwapWarmupsRef.current.delete(key);
        setWarmingLiveSwap((current) => current?.key === key ? null : current);
      });
      liveSwapWarmupsRef.current.set(key, warming);
      return warming;
    },
    [activeDeck, currentItem, manualTempoCorrections, session],
  );

  const resolveLiveSwapPreviewAsset = useCallback(async (donorId: string, stemType: string) => {
    const sessionDonor = sessionRef.current?.tracks.find((item) => item.track.id === donorId);
    let donorStem = sessionDonor?.stems.find((stem) => stem.stemType === stemType);
    if (!donorStem) {
      const response = await fetch(`/api/library/tracks/${encodeURIComponent(donorId)}`, { cache: "no-store" });
      if (!response.ok) return null;
      const body = await response.json() as { track?: { stems?: SessionTrackItem["stems"] } };
      donorStem = body.track?.stems?.find((stem) => stem.stemType === stemType);
    }
    return donorStem?.id ? liveStemAssetUrl(donorStem.id) : null;
  }, []);

  const prefetchLiveSwapAsset = useCallback((stemType: string, donorId: string) => {
    if (session === null || currentItem === null) return;
    const sessionDonor = session.tracks.find((item) => item.track.id === donorId);
    const existingStem = sessionDonor?.stems.find((stem) => stem.stemType === stemType);
    const isNativeTempoDonor = (analysis: TempoAnalysis | undefined) => {
      const recipientTempo = tempoForTrack(currentItem.track.id, currentItem.analysis, manualTempoCorrections);
      const donorTempo = tempoForTrack(donorId, analysis, manualTempoCorrections);
      const ratio = liveStemTempoStretchRatio(
        recipientTempo.bpm,
        donorTempo.bpm,
        {
          vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, donorTempo),
          recipientBpmConfidence: recipientTempo.confidence,
          donorBpmConfidence: donorTempo.confidence,
          recipientBeatConfidence: recipientTempo.beatConfidence,
          donorBeatConfidence: donorTempo.beatConfidence,
        },
      ) ?? 1;
      return Math.abs(ratio - 1) < 0.001;
    };
    const prefetch = (stemId: string) => {
      void decksRef.current[activeDeck]?.preloadStemAsset(liveStemAssetUrl(stemId)).catch(() => undefined);
    };
    if (existingStem) {
      if (isNativeTempoDonor(sessionDonor?.analysis)) return;
      prefetch(existingStem.id);
      return;
    }
    void fetch(`/api/library/tracks/${encodeURIComponent(donorId)}?includeSessionAnalysis=true`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        const body = await response.json() as {
          sessionAnalysis?: unknown;
          track?: { stems?: SessionTrackItem["stems"] };
        };
        const analysis = body.sessionAnalysis && typeof body.sessionAnalysis === "object"
          ? body.sessionAnalysis as TempoAnalysis
          : undefined;
        if (isNativeTempoDonor(analysis)) return null;
        return body.track?.stems?.find((stem) => stem.stemType === stemType)?.id ?? null;
      })
      .then((stemId) => { if (stemId) prefetch(stemId); })
      .catch(() => {
        // Prefetch is optional; selection still performs its normal fetch and reports failures.
      });
  }, [activeDeck, currentItem, manualTempoCorrections, session]);

  // ------------------------------------------------------------------ swaps
  const requestSwap = useCallback(
    async (stemType: string, donor: {
      id: string;
      title: string;
      stems?: SessionTrackItem["stems"];
      bpm?: number | null;
      bpmConfidence?: number | null;
      beatConfidence?: number | null;
      analysis?: TempoAnalysis;
    }, donorEntryOffsetMs: number | null = null, passageShift: number | null = null, atSeconds?: number, clickedAt?: number, fittedStretchRatio: number | null = null, fittedGain: number | null = null) => {
      if (session === null || currentItem === null) return;
      const validation = donor.stems ? validateStemSwap(currentItem.stems, donor.stems, stemType) : null;
      if (validation && !validation.ok) {
        setStatus(validation.reason);
        return;
      }
      const selectedAt = clickedAt ?? performance.now();
      const requestSequence = ++pendingSwapRequestSequenceRef.current;
      const localSwapId = `pending-${requestSequence}`;
      const scope: SwapMutationScope = {
        sessionId: session.id,
        sessionTrackId: currentItem.id,
        stemType,
        requestSequence,
      };
      swapMutationRequestVersionsRef.current.set(swapMutationKey(scope), requestSequence);
      setFailedLiveSwaps((previous) => previous.filter(
        (failed) => failed.sessionTrackId !== currentItem.id || failed.stemType !== stemType,
      ));
      // Reuse any source warmed while the picker was open; swaps stay silent
      // until the persisted choice is committed and the audio graph replaces it.
      // A pitched Fit prepares the combined bass transform, not the plain
      // tempo-only buffer used by manual selection.
      if (stemType !== "bass" || !passageShift || donorEntryOffsetMs == null) {
        void warmLiveSwap(stemType, donor);
      }
      const previousSwap = session.swaps.filter((swap) =>
        swap.sessionTrackId === currentItem.id && swap.stemType === stemType && !cancelledSwapIds.has(swap.id),
      ).at(-1);
      pendingSwapCancelRequestsRef.current.delete(localSwapId);
      const pendingChoice: PendingLiveSwap = {
        swapId: localSwapId,
        requestSequence,
        selectedAt,
        sessionTrackId: currentItem.id,
        stemType,
        donorTitle: donor.title,
        retryDonor: {
          id: donor.id,
          title: donor.title,
          stems: donor.stems,
          bpm: donor.bpm,
          bpmConfidence: donor.bpmConfidence,
          beatConfidence: donor.beatConfidence,
          analysis: donor.analysis,
          donorEntryOffsetMs,
          passageShift,
          fittedStretchRatio,
          fittedGain,
          atSeconds,
        },
        previousSwap,
        savePending: true,
      };
      pendingLiveSwapRef.current.set(swapMutationKey(scope), pendingChoice);
      setPendingSwaps((previous) => [
        ...previous.filter((pending) => !(pending.sessionTrackId === currentItem.id && pending.stemType === stemType)),
        pendingChoice,
      ]);
      setSwapSaving(currentItem.id, stemType, true);
      setStatus(`Saving ${stemType} source from “${donor.title}”… current playback continues.`);
      try {
        const detail = await mutate(`/api/library/sessions/${session.id}/swaps`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            sessionTrackId: currentItem.id,
            stemType,
            toTrackId: donor.id,
            passageShift,
            fittedStretchRatio,
            fittedGain,
            ...(fittedStretchRatio!=null?{toStemAssetId:donor.stems?.find(stem=>stem.stemType===stemType)?.id}:{}),
            selectionOnly: donorEntryOffsetMs != null && session.tracks.some((item) => item.track.id === donor.id),
            atSeconds: atSeconds ?? decksRef.current[activeDeck]?.transport.currentPosition()
              ?? decksRef.current[activeDeck]?.transport.position
              ?? 0,
            donorEntryOffsetMs,
          }),
        }, scope);
        if (detail) {
          const savedSwap = [...detail.swaps].reverse().find((swap) =>
            swap.sessionTrackId === currentItem.id && swap.stemType === stemType && swap.toTrackId === donor.id,
          );
          const cancelRequested = pendingSwapCancelRequestsRef.current.delete(localSwapId);
          const isLatestChoice = swapMutationRequestVersionsRef.current.get(swapMutationKey(scope)) === requestSequence;
          if (!isLatestChoice && !cancelRequested) return;
          if (savedSwap) {
            if (isLatestChoice) {
              const savedChoice = {
                ...pendingChoice,
                swapId: savedSwap.id,
                savePending: false,
                cancelRequested,
              };
              pendingLiveSwapRef.current.set(swapMutationKey(scope), savedChoice);
              setPendingSwaps((previous) => previous.map((pending) =>
                pending.swapId === localSwapId ? savedChoice : pending,
              ));
            }
            if (cancelRequested) {
              if (isLatestChoice) {
                setCancelledSwapIds((previous) => new Set([...previous, savedSwap.id]));
                for (const deck of decksRef.current) {
                  if (deck?.itemId !== currentItem.id) continue;
                  const stemId = currentItem.stems.find((stem) => stem.stemType === stemType)?.id;
                  if (stemId) deck.transport.cancelPendingStem(stemId);
                }
              }
              const removal = await mutate(
                `/api/library/sessions/${session.id}/swaps?swapId=${savedSwap.id}`,
                { method: "DELETE" },
                scope,
              );
              if (removal && isLatestChoice) {
                pendingLiveSwapRef.current.delete(swapMutationKey(scope));
                setPendingSwaps((previous) => previous.filter((pending) => pending.swapId !== savedSwap.id));
                setCancelledSwapIds((previous) => {
                  const next = new Set(previous);
                  next.delete(savedSwap.id);
                  return next;
                });
                setStatus(`${stemType} switch cancelled; the previous audio continues.`);
              } else if (!removal && isLatestChoice) {
                setStatus(`The ${stemType} switch is stopped locally, but its saved choice could not be removed. Retry removing it before leaving.`);
              }
            } else if (isLatestChoice) {
              const transport = decksRef.current[activeDeck]?.transport;
              const staged = stemType === "vocals" && passageShift != null && atSeconds != null
                && transport && !transport.playing && atSeconds > transport.currentPosition() + 0.2;
              setStatus(staged
                ? `Vocal fit saved from "${donor.title}". It switches near ${formatClock(atSeconds)} when you play.`
                : `${stemType} source saved: “${donor.title}”. Playback continues while the layer loads.`);
            }
          } else if (isLatestChoice) {
            pendingLiveSwapRef.current.delete(swapMutationKey(scope));
            setPendingSwaps((previous) => previous.filter((pending) => pending.swapId !== localSwapId));
            setStatus(`${stemType} source saved, but the selected source could not be confirmed.`);
          }
        } else {
          if (swapMutationRequestVersionsRef.current.get(swapMutationKey(scope)) === requestSequence) {
            pendingLiveSwapRef.current.delete(swapMutationKey(scope));
          }
          setPendingSwaps((previous) => previous.filter((pending) => pending.swapId !== localSwapId));
          if (swapMutationRequestVersionsRef.current.get(swapMutationKey(scope)) === requestSequence) {
            pendingSwapCancelRequestsRef.current.delete(localSwapId);
          }
        }
      } finally {
        pendingSwapCancelRequestsRef.current.delete(localSwapId);
        if (swapMutationRequestVersionsRef.current.get(swapMutationKey(scope)) === requestSequence) {
          setSwapSaving(currentItem.id, stemType, false);
        }
      }
    },
    [session, currentItem, mutate, activeDeck, warmLiveSwap, cancelledSwapIds, setSwapSaving],
  );

  const revertSwap = useCallback(
    async (swapId: string, successMessage = "Original stem restored.", failed = false) => {
      const currentSession = sessionRef.current?.id === session?.id
        ? sessionRef.current
        : session;
      if (currentSession === null) {
        setStatus("The session is unavailable; the failed stem change could not be restored.");
        return;
      }
      const pending = [...pendingLiveSwapRef.current.values()].find((swap) => swap.swapId === swapId)
        ?? pendingSwaps.find((swap) => swap.swapId === swapId);
      const savedSwap = currentSession.swaps.find((swap) => swap.id === swapId);
      const savedPendingSwap = pending && currentSession.swaps.find((swap) =>
        swap.sessionTrackId === pending.sessionTrackId &&
        swap.stemType === pending.stemType &&
        swap.toTrackId === pending.retryDonor.id,
      );
      const persistedSwap = savedSwap ?? savedPendingSwap;
      const targetSwap = pending ?? persistedSwap;
      if (!targetSwap) {
        setStatus("This failed stem change could not be matched to the saved session. The current saved choice was left unchanged.");
        return;
      }
      const persistedSwapId = persistedSwap?.id ?? swapId;
      const scopeKey = swapMutationKey({
        sessionId: currentSession.id,
        sessionTrackId: targetSwap.sessionTrackId,
        stemType: targetSwap.stemType,
      });
      const requestSequence = pending?.requestSequence ?? ++pendingSwapRequestSequenceRef.current;
      if (pending && swapMutationRequestVersionsRef.current.get(scopeKey) !== requestSequence) {
        setStatus("A newer stem choice is active; the older failure was ignored.");
        return;
      }
      if (!pending) swapMutationRequestVersionsRef.current.set(scopeKey, requestSequence);
      const scope: SwapMutationScope = {
        sessionId: currentSession.id,
        sessionTrackId: targetSwap.sessionTrackId,
        stemType: targetSwap.stemType,
        requestSequence,
      };
      if (pending?.savePending && !persistedSwap) {
        if (!pending.cancelRequested) {
          pendingSwapCancelRequestsRef.current.add(swapId);
          pendingLiveSwapRef.current.set(scopeKey, { ...pending, cancelRequested: true });
          setPendingSwaps((previous) => previous.map((swap) =>
            swap.swapId === swapId ? { ...swap, cancelRequested: true } : swap,
          ));
          for (const deck of decksRef.current) {
            if (deck?.itemId !== pending.sessionTrackId) continue;
            const item = currentSession.tracks.find((track) => track.id === pending.sessionTrackId);
            const stemId = item?.stems.find((stem) => stem.stemType === pending.stemType)?.id;
            if (stemId) deck.transport.cancelPendingStem(stemId);
          }
          setStatus(`${pending.stemType} switch cancellation queued; current playback continues.`);
        }
        return;
      }
      if (pending?.savePending && persistedSwap) {
        // The session response can render before requestSwap gets a chance to
        // replace its local pending id with the server id. A failure in that
        // small window must recover the committed selection, not cancel it.
        const savedChoice = { ...pending, swapId: persistedSwap.id, savePending: false };
        pendingLiveSwapRef.current.set(scopeKey, savedChoice);
        setPendingSwaps((previous) => previous.map((swap) =>
          swap.swapId === swapId ? savedChoice : swap,
        ));
      }
      const previousSwap = (failed || pending?.failed) ? pending?.previousSwap : undefined;
      if (pending) {
        if (previousSwap) {
          // Keep the saved failed selection in place until its guarded restore
          // finishes. Filtering it out here would tell the engine to remove A,
          // even though A is still playing underneath the failed preparation.
          if (pending) pendingLiveSwapRef.current.set(scopeKey, { ...pending, failed: true });
          setPendingSwaps((previous) => previous.map((swap) =>
            swap.swapId === swapId ? { ...swap, failed: true } : swap,
          ));
        } else {
          setCancelledSwapIds((previous) => new Set([...previous, persistedSwapId]));
        }
        // Cancel locally before waiting for persistence. A late donor response
        // must not take over even if the delete request is slow or fails.
        for (const deck of decksRef.current) {
          if (deck?.itemId !== pending.sessionTrackId) continue;
          const item = currentSession.tracks.find((track) => track.id === pending.sessionTrackId);
          const stemId = item?.stems.find((stem) => stem.stemType === pending.stemType)?.id;
          if (stemId) deck.transport.cancelPendingStem(stemId);
        }
        setStatus(successMessage);
      }
      setSwapSaving(targetSwap.sessionTrackId, targetSwap.stemType, true);
      try {
        const detail = previousSwap
          ? await mutate(`/api/library/sessions/${currentSession.id}/swaps`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionTrackId: previousSwap.sessionTrackId,
              stemType: previousSwap.stemType,
              toTrackId: previousSwap.toTrackId,
              toStemAssetId: previousSwap.toStemAssetId,
              atSeconds: previousSwap.atSeconds,
              passageShift: previousSwap.passageShift,
              fittedStretchRatio: previousSwap.fittedStretchRatio,
              fittedGain: previousSwap.fittedGain,
              donorEntryOffsetMs: previousSwap.donorEntryOffsetMs,
              expectedSwapId: persistedSwapId,
              grooveAnchorTrackId: previousSwap.grooveAnchorTrackId,
              grooveAnchorStemAssetId: previousSwap.grooveAnchorStemAssetId,
            }),
          }, scope)
          : await mutate(`/api/library/sessions/${currentSession.id}/swaps?swapId=${persistedSwapId}`, { method: "DELETE" },
            scope);
        const isLatestChoice = swapMutationRequestVersionsRef.current.get(scopeKey) === requestSequence;
        if (detail && isLatestChoice) {
          if (pendingLiveSwapRef.current.get(scopeKey)?.selectedAt === pending?.selectedAt) {
            pendingLiveSwapRef.current.delete(scopeKey);
          }
          setPendingSwaps((previous) => previous.filter((pending) =>
            pending.swapId !== swapId && pending.swapId !== persistedSwapId,
          ));
          const restored = !previousSwap || detail.swaps.some((swap) =>
            swap.sessionTrackId === previousSwap.sessionTrackId && swap.stemType === previousSwap.stemType &&
            swap.toTrackId === previousSwap.toTrackId && swap.toStemAssetId === previousSwap.toStemAssetId,
          );
          setStatus(restored ? successMessage : "The failed switch was superseded; the newer source selection was kept.");
        } else if (!detail && isLatestChoice && previousSwap) {
          setStatus("The previous audio is still playing, but its saved source could not be restored. Retry saving the previous source before leaving.");
        }
      } finally {
        if (swapMutationRequestVersionsRef.current.get(scopeKey) === requestSequence) {
          setSwapSaving(targetSwap.sessionTrackId, targetSwap.stemType, false);
        }
      }
    },
    [session, mutate, pendingSwaps, setSwapSaving],
  );

  const liveLayerFailureRef = useRef<(sessionTrackId: string, stemType: string, message: string, selectedAt: number | null) => void>(() => {});
  liveLayerFailureRef.current = (sessionTrackId, stemType, message, selectedAt) => {
    const scopeKey = session
      ? swapMutationKey({ sessionId: session.id, sessionTrackId, stemType })
      : null;
    const currentPending = scopeKey ? pendingLiveSwapRef.current.get(scopeKey) : undefined;
    const pending = currentPending?.selectedAt === selectedAt
      ? currentPending
      : pendingSwaps.find((swap) =>
        swap.sessionTrackId === sessionTrackId && swap.stemType === stemType && swap.selectedAt === selectedAt,
      );
    if (pending) {
      setFailedLiveSwaps((previous) => [
        ...previous.filter((failed) => failed.sessionTrackId !== sessionTrackId || failed.stemType !== stemType),
        { sessionTrackId, stemType, selectedAt: pending.selectedAt, message, donor: pending.retryDonor },
      ]);
      void revertSwap(pending.swapId, message, true);
    }
  };
  const markLiveLayerFailed = useCallback((sessionTrackId: string, stemType: string, message: string, selectedAt: number | null) => {
    liveLayerFailureRef.current(sessionTrackId, stemType, message, selectedAt);
  }, []);

  const markLiveLayerReady = useCallback((
    sessionTrackId: string,
    stemType: string,
    selectedAt: number | null,
    result?: LiveStemSwapResult | null,
  ) => {
    const activeSessionId = sessionRef.current?.id;
    let matchedPending = false;
    if (activeSessionId) {
      const key = swapMutationKey({ sessionId: activeSessionId, sessionTrackId, stemType });
      if (pendingLiveSwapRef.current.get(key)?.selectedAt === selectedAt) {
        matchedPending = true;
        pendingLiveSwapRef.current.delete(key);
      }
    }
    setPendingSwaps((previous) => previous.filter(
      (pending) => pending.sessionTrackId !== sessionTrackId || pending.stemType !== stemType || pending.selectedAt !== selectedAt,
    ));
    setFailedLiveSwaps((previous) => previous.filter(
      (failed) => failed.sessionTrackId !== sessionTrackId || failed.stemType !== stemType ||
        failed.selectedAt !== selectedAt,
    ));
    if (matchedPending && result) {
      const label = stemType === "vocals" ? "Vocal" : stemType[0]?.toUpperCase() + stemType.slice(1);
      if (result.snap === "scheduled") {
        setStatus(`${label} donor activated on the next verified beat boundary.`);
      } else if (result.snap === "missed") {
        setStatus(`${label} donor switched immediately; preparation missed the beat boundary, so no snapped swap was claimed.`);
      } else if (result.snap === "paused") {
        setStatus(`${label} donor is prepared, but playback paused before the beat. It will be used when playback resumes; no snapped swap was claimed.`);
      } else {
        setStatus(`${label} donor switched immediately; snap was unavailable because a reliable beat boundary or running audio clock was not available.`);
      }
    }
  }, []);

  const retryFailedLiveSwaps = useCallback(async (sessionTrackId: string) => {
    const failures = failedLiveSwaps.filter((failed) => failed.sessionTrackId === sessionTrackId);
    for (const failure of failures) {
      await requestSwap(failure.stemType, failure.donor, failure.donor.donorEntryOffsetMs ?? null, failure.donor.passageShift ?? null, failure.donor.atSeconds, undefined, failure.donor.fittedStretchRatio ?? null, failure.donor.fittedGain ?? null);
    }
  }, [failedLiveSwaps, requestSwap]);

  useEffect(() => {
    const savedSwapIds = new Set(session?.swaps.map((swap) => swap.id) ?? []);
    setPendingSwaps((previous) => previous.filter((pending) =>
      pending.savePending || savedSwapIds.has(pending.swapId),
    ));
    setCancelledSwapIds((previous) => {
      const next = new Set([...previous].filter((id) => savedSwapIds.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [session?.swaps]);

  const refreshSessionFromOtherTab = useCallback(async () => {
    if (sessionRef.current?.id !== sessionId) return null;
    const requestId = ++sessionRequestVersion.current;
    try {
      const [sessionResponse, libraryResponse] = await Promise.all([
        fetch(`/api/library/sessions/${sessionId}`, { cache: "no-store" }),
        fetch("/api/library/tracks", { cache: "no-store" }),
      ]);
      if (!sessionResponse.ok || !libraryResponse.ok) return null;
      const [sessionPayload, libraryPayload] = await Promise.all([
        sessionResponse.json(),
        libraryResponse.json(),
      ]);
      const fresh = sessionPayload.session as SessionDetail;
      const tracks = (Array.isArray(libraryPayload.tracks) ? libraryPayload.tracks : []) as LibraryTrackOption[];
      if (fresh.id !== sessionId) return null;
      const previous = sessionRef.current;
      if (previous === null || previous.id !== sessionId) return null;
      const audible = new Set<string>();
      for (const [index, deck] of decksRef.current.entries()) {
        const item = deckItems[index as 0 | 1];
        if (deck?.transport.playing && item) audible.add(item.id);
      }
      const merged = fresh.tracks.map((item) => {
        const old = previous.tracks.find((candidate) => candidate.id === item.id);
        // A refresh must retain the saved preference while keeping any
        // currently audible deck on its existing media until a later load.
        return old && old.playback?.kind !== item.playback?.kind && audible.has(item.id)
          ? { ...item, playback: old.playback }
          : item;
      });
      const next = { ...previous, ...fresh, tracks: merged };
      // A background poll may advance this shared request counter while the
      // explicit handoff revalidation is in flight. Keep that fresh snapshot
      // for the handoff even when a newer poll owns React state updates; do not
      // abort the user's Send to Studio action because of unrelated polling.
      if (requestId === sessionRequestVersion.current) {
        sessionRef.current = next;
        setSession(next);
        setLibrary(tracks);
      }
      return { session: next, library: tracks };
    } catch {
      /* The next queue update or tab resume will retry the refresh. */
      return null;
    }
  }, [sessionId, deckItems]);

  // -------------------------------------------------------- studio handoff
  const sendToStudio = useCallback(() => {
    if (session === null || studioHandoffInFlight.current) return;
    if (selectedStudioTrackIds.length === 0) {
      setStatus("Select at least one session track to send to Studio.");
      return;
    }
    if (savingSwap) {
      setStatus("Wait for the selected live stem swap to finish saving before sending it to Studio.");
      return;
    }
    const selectedAtClick = [...selectedStudioTrackIds];
    studioHandoffInFlight.current = true;
    setSendingToStudio(true);
    setHandoff(null);
    setStatus("Checking the selected audio before sending it to Studio…");
    void (async () => {
      try {
        // Revalidate against the latest session and library snapshot. A choice
        // can become unavailable after the picker rendered but before handoff.
        const latest = await refreshSessionFromOtherTab();
        if (latest === null) {
          setStatus("Could not confirm the latest audio readiness. Check the connection and try again.");
          return;
        }
        const currentById = new Map(latest.session.tracks.map((item) => [item.id, item]));
        const unavailableSelections: Array<{ title: string; reason: string }> = [];
        const selectedEntries = selectedAtClick.flatMap((id) => {
          const item = currentById.get(id);
          if (item === undefined) {
            const previous = session.tracks.find((candidate) => candidate.id === id);
            unavailableSelections.push({
              title: previous?.track.title ?? "Removed session entry",
              reason: "This entry is no longer in the session.",
            });
            return [];
          }
          const readiness = getStudioTrackReadiness(item, latest.library);
          if (!readiness.ready && !readiness.canUseFullSource) {
            unavailableSelections.push({ title: item.track.title, reason: readiness.label });
            return [];
          }
          return [item];
        });
        if (selectedEntries.length === 0) {
          setStatus(unavailableSelections.map((item) => `${item.title}: ${item.reason}`).join("; ")
            || "No selected track is currently available for Studio.");
          return;
        }
        const selectedFullSourceEntries = selectedEntries.filter((item) => {
          const readiness = getStudioTrackReadiness(item, latest.library);
          return !readiness.ready && readiness.canUseFullSource;
        });
        const fullSourceFailures: Array<{ title: string; reason: string }> = [];
        const failedFullSourceIds = new Set<string>();
        const preparedFullSourceIds: string[] = [];
        for (const item of selectedFullSourceEntries) {
          try {
            const bridgeResponse = await fetch("/api/stems/passthrough", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sourceAssetId: item.sourceAssetId }),
            });
            const bridgeBody = (await bridgeResponse.json().catch(() => null)) as {
              error?: string;
              stem?: { engine?: string };
            } | null;
            if (bridgeResponse.ok) {
              preparedFullSourceIds.push(item.id);
              continue;
            }
            // Separation can finish between the session load and this click.
            // In that case the handoff service will use the now-available stems.
            if (bridgeResponse.status === 409 && bridgeBody?.error === "This source already has separated stems.") {
              continue;
            }
            failedFullSourceIds.add(item.id);
            fullSourceFailures.push({
              title: item.track.title,
              reason: bridgeBody?.error ?? "Full-source audio could not be prepared.",
            });
          } catch {
            failedFullSourceIds.add(item.id);
            fullSourceFailures.push({
              title: item.track.title,
              reason: "Full-source audio could not be prepared because the connection failed.",
            });
          }
        }
        const handoffTrackIds = selectedEntries
          .map((item) => item.id)
          .filter((id) => !failedFullSourceIds.has(id));
        if (handoffTrackIds.length === 0) {
          setStatus(fullSourceFailures.map((item) => `${item.title}: ${item.reason}`).join("; ")
            || "No selected track could be prepared for Studio.");
          return;
        }
        const keptEntry = latest.session.tracks.find(item => handoffTrackIds.includes(item.id) && item.transition.leadClock);
        let keptClock: KeptClockHandoff | undefined;
        if (keptEntry) {
          const lead = savedLead;
          if (keptEntry.id !== currentItem?.id || handoffTrackIds.length !== 1 || !lead || lead.speed !== 1
            || keptEntry.transition.leadClock?.start !== lead.start) {
            setStatus("Select only the current kept lead to send its playable span to Studio.");
            return;
          }
          const span = constantLeadSpan(lead.groove, lead.start * 1000, lead.hostBeatGridMs);
          if(span)keptClock=span;
          else{
            const geometry=captureKeptLeadGeometry(lead.groove,lead.start*1000,lead.hostBeatGridMs);
            if(!geometry){setStatus("The kept lead clock could not be verified. No arrangement was created.");return;}
            keptClock={startMs:geometry.startMs,endMs:geometry.endMs,geometry};
          }
        }
        const response = await fetch(`/api/library/sessions/${latest.session.id}/studio-handoff`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionTrackIds: handoffTrackIds,
            keptClock,
            trackEdits: latest.session.tracks
              .filter((item) => handoffTrackIds.includes(item.id))
              .map((item) => {
                const setup = getPersistedSwapSetup(
                  latest.session,
                  item,
                  latest.library,
                  cancelledSwapIds,
                  manualTempoCorrections,
                  keyMode,
                  savedKeyShiftFor(item, validKeyShifts),
                  playbackRate,
                );
                const fittedTransforms = latest.session.swaps
                  .filter((swap) => swap.sessionTrackId === item.id
                    && !cancelledSwapIds.has(swap.id)
                    && swap.passageShift !== null
                    && setup.swaps[swap.stemType] === swap.toStemAssetId)
                  .map((swap) => ({
                    stemType: swap.stemType,
                    stemAssetId: swap.toStemAssetId,
                    // The player fit ratio is output-duration / source-duration;
                    // Studio stores source seconds consumed per output second.
                    sourceRate: 1 / (setup.tempoStretchRatios[swap.stemType] ?? 1),
                    pitchShiftSemitones: setup.keyCorrections[swap.stemType] ?? 0,
                    fittedGain: setup.fittedGains[swap.stemType] ?? 1,
                  }));
                return {
                  sessionTrackId: item.id,
                  stemMix: effectiveMix(item, mixes[item.id] ?? item.stemMix),
                  fittedTransforms,
                };
              }),
          }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          const reason = body?.error ?? "The Studio handoff failed.";
          setStatus(fullSourceFailures.length > 0
            ? `${reason} ${fullSourceFailures.map((item) => `${item.title}: ${item.reason}`).join("; ")}`
            : reason);
          return;
        }
        const body = (await response.json()) as {
          handoff: {
            projectId: string;
            remixTrackCount: number;
            preservedSwapCount?: number;
            preservedTransitionCount?: number;
            appliedTransforms?: {
              tempoBpm: number | null;
              tempoReference: string | null;
              key: string | null;
              keyReference: string | null;
              tempoSyncedClipCount: number;
              keySyncedClipCount: number;
              note: string;
            };
            transitionWarnings?: Array<{ fromTitle: string; toTitle: string; reason: string }>;
            refused?: Array<{ title: string; reason: string }>;
          };
        };
        const refused = [...(body.handoff.refused ?? []), ...unavailableSelections, ...fullSourceFailures];
        setHandoff({
          ...body.handoff,
          fullSourceCount: preparedFullSourceIds.length,
          refused: refused.length > 0 ? refused : undefined,
        });
        setStatus(preparedFullSourceIds.length > 0
          ? `Sent to Studio. ${preparedFullSourceIds.length} selected ${preparedFullSourceIds.length === 1 ? "entry uses" : "entries use"} full-source audio, not separated; source files remain untouched.`
          : "Sent to Studio as a derived arrangement — sources untouched.");
      } catch {
        setStatus("The Studio handoff could not be saved.");
      } finally {
        studioHandoffInFlight.current = false;
        setSendingToStudio(false);
      }
    })();
  }, [
    session,
    selectedStudioTrackIds,
    savingSwap,
    mixes,
    refreshSessionFromOtherTab,
    cancelledSwapIds,
    manualTempoCorrections,
    keyMode,
    validKeyShifts,
    playbackRate,
    savedLead,
    currentItem?.id,
  ]);

  // ------------------------------------- hardware media keys
  useHardwareMediaKeys({
    nowPlaying:
      currentItem === null
        ? null
        : { title: currentItem.track.title, artist: currentItem.track.artist, album: null, playing: playingByDeck[activeDeck] },
    handlers: {
      onPlayPause: () => void togglePlay(),
      onNext: () => {
        if (phase === "fading") finishTransition();
        else if (nextItem !== null) jumpTo(nextItem.id, playingByDeck[activeDeck]);
      },
      onPrevious: () => {
        if (previousItem !== null) jumpTo(previousItem.id, playingByDeck[activeDeck]);
      },
    },
  });

  useEffect(() => subscribeToWaveyardQueueChanges(({ affectedSessionIds, affectedTrackIds, transport }) => {
    if (transport !== undefined) receiveRemoteTransport(transport);
    else if (
      affectedSessionIds.includes(sessionId)
      || (affectedTrackIds.length > 0
        && (sessionRef.current?.tracks.some((item) => affectedTrackIds.includes(item.track.id)) ?? false))
    ) {
      void refreshSessionFromOtherTab();
    }
  }), [sessionId, receiveRemoteTransport, refreshSessionFromOtherTab]);

  useEffect(() => subscribeToWaveyardResume(() => {
    void refreshSessionFromOtherTab();
  }), [refreshSessionFromOtherTab]);

  // Background refresh: picks up finished separations and new library tracks.
  // A deck that is AUDIBLE keeps its source until the user switches.
  const sessionSeparationProgress = useMemo(() => {
    if (session === null) return [];
    return session.tracks.flatMap((item) => {
      if (item.playback?.kind !== "source") return [];
      const availability = library.find((track) => track.id === item.track.id)?.stemAvailability;
      if (availability?.status !== "processing") return [];
      return [{
        id: item.id,
        title: item.track.title,
        stage: availability.stage,
        progress: availability.progress,
      }];
    });
  }, [session, library]);
  const currentSourceAvailability = currentItem?.playback?.kind === "source"
    ? library.find((track) => track.id === currentItem.track.id)?.stemAvailability ?? null
    : null;
  useEffect(() => {
    if (session === null) return;
    let cancelled = false;
    let tickInFlight = false;
    const id = session.id;
    const tick = async () => {
      if (tickInFlight) return;
      tickInFlight = true;
      const requestId = ++sessionRequestVersion.current;
      try {
        const [sessionResponse, libraryResponse] = await Promise.all([
          fetch(`/api/library/sessions/${id}`, { cache: "no-store" }),
          fetch("/api/library/tracks", { cache: "no-store" }),
        ]);
        if (cancelled || sessionRef.current?.id !== id) return;
        if (libraryResponse.ok) {
          const tracks = ((await libraryResponse.json()).tracks ?? []) as LibraryTrackOption[];
          if (!cancelled) setLibrary(tracks);
        }
        if (!sessionResponse.ok) return;
        const fresh = (await sessionResponse.json()).session as SessionDetail;
        const prev = sessionRef.current;
        if (cancelled || requestId !== sessionRequestVersion.current || prev === null || prev.id !== id) return;
        const audible = new Set<string>();
        for (const [index, deck] of decksRef.current.entries()) {
          const deckItem = deckItems[index as 0 | 1];
          if (deck?.transport.playing && deckItem) audible.add(deckItem.id);
        }
        const held: Record<string, SessionTrackItem> = {};
        const readyFromSavedSource: Record<string, SessionTrackItem> = {};
        const merged = fresh.tracks.map((item) => {
          if (item.playbackPreference === "source" && item.playback?.kind === "source") {
            const target = stemsPlaybackTarget(item);
            if (target !== null) readyFromSavedSource[item.id] = target;
          }
          const old = prev.tracks.find((t) => t.id === item.id);
          const changed = old !== undefined && old.playback?.kind !== item.playback?.kind;
          if (changed && audible.has(item.id)) {
            held[item.id] = readyFromSavedSource[item.id] ?? item;
            return old;
          }
          return item;
        });
        // Only replace state when something actually changed.
        const before = JSON.stringify(prev.tracks.map((t) => [
          t.id,
          t.sourceAssetId,
          t.playback?.kind,
          t.playbackPreference,
          t.stems.map((stem) => stem.id),
          t.analysis?.bpm ?? null,
        ]));
        const after = JSON.stringify(merged.map((t) => [
          t.id,
          t.sourceAssetId,
          t.playback?.kind,
          t.playbackPreference,
          t.stems.map((stem) => stem.id),
          t.analysis?.bpm ?? null,
        ]));
        if (before !== after || prev.tracks.length !== merged.length) {
          const next = { ...prev, tracks: merged, swaps: fresh.swaps };
          sessionRef.current = next;
          setSession(next);
        }
        const switchTargets: Record<string, SessionTrackItem> = {};
        for (const item of merged) {
          if (item.playback?.kind !== "source") continue;
          const target = item.playbackPreference === "source"
            ? stemsPlaybackTarget(item)
            : held[item.id]?.playback?.kind === "stems"
              ? held[item.id]
              : null;
          if (target !== null) switchTargets[item.id] = target;
        }
        setStemsReady((current) => {
          const signature = (targets: Record<string, SessionTrackItem>) => JSON.stringify(
            Object.entries(targets)
              .map(([key, item]) => [key, item.playback?.kind, item.playback?.assetIds])
              .sort(([left], [right]) => String(left).localeCompare(String(right))),
          );
          return signature(current) === signature(switchTargets) ? current : switchTargets;
        });
      } catch {
        /* polling is opportunistic; the next tick retries */
      } finally {
        tickInFlight = false;
      }
    };
    // Track/library events normally refresh immediately. This short visible-
    // tab poll is the recovery path for missed broadcasts and external changes.
    void tick();
    const interval = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void tick();
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- interval per active session
  }, [session?.id]);

  const switchToStems = useCallback(async (itemId: string) => {
    const ready = stemsReady[itemId];
    const s = sessionRef.current;
    if (ready === undefined || s === null) return;
    const deckIndex = deckItems[0]?.id === itemId ? 0 : deckItems[1]?.id === itemId ? 1 : -1;
    const api = deckIndex >= 0 ? decksRef.current[deckIndex] : null;
    if (api === null) {
      setStatus("Load this track onto a deck before switching to stems.");
      return;
    }
    setStatus(`Preparing separated stems for “${ready.track.title}”…`);
    const levels = effectiveMix(ready, mixes[itemId] ?? ready.stemMix);
    const prepared = await api.prepareHandoff(ready, levels);
    if (prepared === null) {
      setStatus("The separated stems could not be prepared. The original track keeps playing.");
      return;
    }
    const selected: SessionTrackItem = { ...ready, playbackPreference: "stems" };
    const next = { ...s, tracks: s.tracks.map((t) => (t.id === itemId ? selected : t)) };
    sessionRef.current = next;
    setSession(next);
    setStemsReady((current) => {
      const copy = { ...current };
      delete copy[itemId];
      return copy;
    });
    try {
      const response = await fetch(`/api/library/sessions/${s.id}/tracks/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playbackPreference: "stems" }),
      });
      if (!response.ok) throw new Error("The playback choice could not be saved.");
      setStatus(`Switched “${ready.track.title}” to stems at ${formatClock(prepared.position)} without interrupting playback.`);
    } catch {
      setStatus(`Switched “${ready.track.title}” to stems, but the choice could not be saved. Try switching again when the session is online.`);
    }
  }, [stemsReady, deckItems, mixes]);

  // Preparation changes only this entry, never the server's whole session
  // snapshot: replacing that snapshot could reload an unrelated audible deck.
  const chooseUpcomingMode = useCallback(async (itemId: string, preference: "source" | "stems") => {
    const s = sessionRef.current;
    const item = s?.tracks.find((track) => track.id === itemId);
    if (!s || !item || !item.sourceAssetId || !stemsPlaybackTarget(item)
      || itemId === currentIdRef.current || fadeRef.current !== null) return;
    const key = `${s.id}:${itemId}`;
    if (modeSavesRef.current.has(key)) return;
    modeSavesRef.current.add(key);
    setModeSaves(new Set(modeSavesRef.current));
    try {
      const response = await fetch(`/api/library/sessions/${s.id}/tracks/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playbackPreference: preference }),
      });
      if (!response.ok) throw new Error("The playback choice could not be saved.");
      const detail = (await response.json()).session as SessionDetail;
      const saved = detail.tracks.find((track) => track.id === itemId);
      if (!saved || saved.playbackPreference !== preference) throw new Error("The playback choice was not confirmed.");
      publishWaveyardQueueChange([s.id]);
      const latest = sessionRef.current;
      if (!latest || latest.id !== s.id || !latest.tracks.some((track) => track.id === itemId)) return;
      const protectedEntry = itemId === currentIdRef.current || fadeRef.current !== null
        || decksRef.current.some((deck, index) => deck?.transport.playing && deckItems[index]?.id === itemId);
      const next = { ...latest, tracks: latest.tracks.map((track) => track.id !== itemId ? track : {
        ...track,
        playbackPreference: saved.playbackPreference,
        ...(protectedEntry ? {} : { playback: saved.playback }),
      }) };
      sessionRef.current = next;
      setSession(next);
      if (!protectedEntry) {
        setStemsReady((previous) => {
          const targets = { ...previous };
          delete targets[itemId];
          if (preference === "source") {
            const target = stemsPlaybackTarget(saved);
            if (target) targets[itemId] = target;
          }
          return targets;
        });
      }
      setStatus(`${preference === "source" ? "Full track" : "Stems"} saved for “${item.track.title}”${protectedEntry ? " for its next load; current playback is unchanged" : ""}.`);
    } catch {
      if (sessionRef.current?.id === s.id) setStatus(`Could not save the playback mode for “${item.track.title}”. Try again; playback is unchanged.`);
    } finally {
      modeSavesRef.current.delete(key);
      setModeSaves(new Set(modeSavesRef.current));
    }
  }, [deckItems]);

  const returnToFullTrack = useCallback(async (itemId: string) => {
    const s = sessionRef.current;
    const item = s?.tracks.find((track) => track.id === itemId);
    if (s === null || item === undefined || item.playback?.kind !== "stems" || item.sourceAssetId === null) return;
    const deckIndex = deckItems[0]?.id === itemId ? 0 : deckItems[1]?.id === itemId ? 1 : -1;
    const api = deckIndex >= 0 ? decksRef.current[deckIndex] : null;
    if (api === null) {
      setStatus("Load this track onto a deck before returning to the full track.");
      return;
    }
    const sourceItem: SessionTrackItem = {
      ...item,
      playback: { kind: "source", assetIds: [item.sourceAssetId] },
      playbackPreference: "source",
    };
    setStatus(`Preparing the full track for “${item.track.title}”…`);
    const prepared = await api.prepareHandoff(sourceItem, {});
    if (prepared === null) {
      setStatus("The full track could not be prepared. The current stem mix keeps playing.");
      return;
    }
    const next = { ...s, tracks: s.tracks.map((track) => track.id === itemId ? sourceItem : track) };
    sessionRef.current = next;
    setSession(next);
    setStemsReady((current) => ({ ...current, [itemId]: item }));
    try {
      const response = await fetch(`/api/library/sessions/${s.id}/tracks/${itemId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ playbackPreference: "source" }),
      });
      if (!response.ok) throw new Error("The playback choice could not be saved.");
      setStatus(`Returned to the full track at ${formatClock(prepared.position)} without interrupting playback.`);
    } catch {
      setStatus(`Returned to the full track at ${formatClock(prepared.position)}, but the choice could not be saved. Try switching again when the session is online.`);
    }
  }, [deckItems]);

  const attachOriginalAudio = useCallback(async (itemId: string, file: File) => {
    const activeSession = sessionRef.current;
    if (activeSession === null || restoringOriginalTrackId !== null) return;
    const item = activeSession.tracks.find((track) => track.id === itemId);
    if (item === undefined || item.sourceAssetId !== null || item.stems.length === 0) return;
    const form = new FormData();
    form.append("file", file);
    setRestoringOriginalTrackId(itemId);
    setStatus(`Attaching an original for “${item.track.title}”…`);
    try {
      const response = await fetch(`/api/library/sessions/${activeSession.id}/tracks/${itemId}/source`, {
        method: "POST",
        body: form,
      });
      const body = await response.json().catch(() => null) as {
        error?: unknown;
        session?: SessionDetail;
      } | null;
      if (!response.ok) {
        throw new Error(typeof body?.error === "string" ? body.error : "The original audio could not be attached.");
      }
      const restored = body?.session?.tracks.find((track) => track.id === itemId);
      if (restored?.sourceAssetId == null) throw new Error("The replacement was uploaded, but the session could not confirm it.");
      const latest = sessionRef.current;
      if (latest?.id === activeSession.id) {
        const next = {
          ...latest,
          tracks: latest.tracks.map((track) => track.id === itemId
            ? { ...track, sourceAssetId: restored.sourceAssetId, track:{...track.track,vocalPitchTarget:restored.track.vocalPitchTarget} }
            : track),
        };
        sessionRef.current = next;
        setSession(next);
      }
      setLibrary(prev=>prev.map(t=>t.id===restored.track.id?{...t,vocalPitchTarget:restored.track.vocalPitchTarget}:t));
      setStatus(`Original audio attached for “${item.track.title}”. The stem mix and session position are unchanged; use Return to full track when ready.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The original audio could not be attached.");
    } finally {
      setRestoringOriginalTrackId(null);
    }
  }, [restoringOriginalTrackId]);

  const compatibility = useMemo(() => {
    if (currentItem === null || nextItem === null) return null;
    const currentBpm = currentSwapSetup.tempoMasterBpm ?? currentItem.analysis?.bpm ?? null;
    const nextBpm = nextSwapSetup.tempoMasterBpm ?? nextItem.analysis?.bpm ?? null;
    const nextKey = nextSwapSetup.fullBedDonorTrackId !== null
      ? nextSwapSetup.keyReferenceKey
      : nextSwapSetup.hasInstrumentalSwap ? null : nextItem.analysis?.musicalKey ?? null;
    const nextKeyConfidence = nextSwapSetup.fullBedDonorTrackId !== null
      ? nextSwapSetup.keyReferenceConfidence
      : nextSwapSetup.hasInstrumentalSwap ? null : nextItem.analysis?.keyConfidence;
    const currentKey = currentSwapSetup.fullBedDonorTrackId !== null
      ? currentSwapSetup.keyReferenceKey
      : currentSwapSetup.hasInstrumentalSwap ? null : currentItem.analysis?.musicalKey ?? null;
    const currentKeyConfidence = currentSwapSetup.fullBedDonorTrackId !== null
      ? currentSwapSetup.keyReferenceConfidence
      : currentSwapSetup.hasInstrumentalSwap ? null : currentItem.analysis?.keyConfidence;
    const tempo = tempoCompatibility(currentBpm, nextBpm);
    const key = keyCompatibilityEvidence(
      currentKey,
      currentKeyConfidence,
      nextKey,
      nextKeyConfidence,
    );
    const mode = currentTransition?.mode ?? "manual";
    const currentAnalysis = currentItem.analysis
      ? { ...currentItem.analysis, bpm: currentBpm, musicalKey: currentKey, keyConfidence: currentKeyConfidence }
      : null;
    const nextAnalysis = nextItem.analysis
      ? { ...nextItem.analysis, bpm: nextBpm, musicalKey: nextKey, keyConfidence: nextKeyConfidence }
      : null;
    const evidence = compatibilityEvidence(currentAnalysis, nextAnalysis, mode);
    let alignment: { ok: boolean; reason: string } | null = null;
    if (mode === "beat" || mode === "bar") {
      const aligned = authoritativeTransitionStart(currentTransitionClock,nextTransitionClock,0,mode);
      alignment = { ok: aligned.ok, reason: aligned.reason };
      evidence.alignment={level:aligned.ok?"approximate":"unavailable",label:aligned.reason};
    }
    return { tempo, key, alignment, evidence };
  }, [currentItem, nextItem, currentTransition, currentSwapSetup, nextSwapSetup,currentTransitionClock,nextTransitionClock]);

  // Start the selected fade early enough to reach its transition cue and finish
  // before the current song ends. The same transition core powers manual mixes.
  useEffect(() => {
    const pending = pendingAutomaticTransitionRef.current;
    if (pending === null
      || (pending.trackId === currentItem?.id && pending.nextTrackId === nextItem?.id && pending.authority===automaticTransitionAuthority)) return;
    const standby = decksRef.current[pending.toDeck];
    standby?.transport.pause();
    standby?.transport.setMasterVolume(masterRef.current);
    pendingAutomaticTransitionRef.current = null;
  }, [currentItem?.id, nextItem?.id,automaticTransitionAuthority]);

  useEffect(() => {
    if (!autoCrossfadeEnabled || phase === "fading" || !playingByDeck[activeDeck] || currentItem === null) return;
    const pending = pendingAutomaticTransitionRef.current;
    if (pending !== null
      && (pending.trackId !== currentItem.id || pending.nextTrackId !== nextItem?.id)) {
      const standby = decksRef.current[pending.toDeck];
      standby?.transport.pause();
      standby?.transport.setMasterVolume(masterRef.current);
      pendingAutomaticTransitionRef.current = null;
    }
    if (nextItem === null) return;
    const fromApi = decksRef.current[activeDeck];
    const toDeck: 0 | 1 = activeDeck === 0 ? 1 : 0;
    const toApi = decksRef.current[toDeck];
    if (fromApi === null || toApi === null || toApi.itemId !== nextItem.id) return;

    const cfg = transitions[currentItem.id] ?? currentItem.transition;
    if (cfg.crossfadeSeconds <= 0) return;
    const currentPosition = fromApi.transport.currentPosition();
    const duration = currentItem.track.durationSeconds;
    const cue = authoritativeAutomaticTransitionCue(cfg,duration,currentTransitionRate,currentTransitionClock,nextTransitionClock);
    const triggerMs = cue.startInCurrentMs ?? Math.max(0,duration-cfg.crossfadeSeconds*(currentTransitionRate??1))*1000;
    const attempted = autoCrossfadeStartedForRef.current;
    if (attempted !== null && (attempted.trackId !== currentItem.id || attempted.nextTrackId !== nextItem.id)) {
      autoCrossfadeStartedForRef.current = null;
    }
    const currentAttempt = autoCrossfadeStartedForRef.current;
    if (currentAttempt?.trackId === currentItem.id && currentAttempt.nextTrackId === nextItem.id) {
      // Rearm only after a genuine rewind, not while the clock is still
      // approaching the fallback after a skipped cue. Changing settings must
      // not move this threshold and make forward playback look like a rewind.
      if (currentPosition * 1000 >= currentAttempt.cueMs - 1000) return;
      autoCrossfadeStartedForRef.current = null;
    }
    const timing = automaticCueTiming(currentPosition * 1000, triggerMs);
    if (timing === "wait") return;
    const requestId = ++automaticTransitionRequestIdRef.current;
    autoCrossfadeStartedForRef.current = { trackId: currentItem.id, nextTrackId: nextItem.id, cueMs: triggerMs, requestId };
    if (!cue.ok || cue.startInCurrentMs === null || cue.incomingOffsetMs === null) {
      setStatus(`${cue.reason} Automatic fade skipped; the next track will start at the end.`);
      return;
    }
    if (cfg.mode !== "manual" && timing === "missed") {
      setStatus("The verified automatic fade cue was missed; the next track will start at the end.");
      return;
    }
    void beginTransition({
      startInCurrentMs: cue.startInCurrentMs,
      incomingOffsetMs: cue.incomingOffsetMs,
      nextTrackId: nextItem.id,
      requestId,
      authority:automaticTransitionAuthority,
    });
  }, [
    autoCrossfadeEnabled, phase, playingByDeck, activeDeck, currentItem, nextItem,
    transitions, beginTransition, positions,currentTransitionRate,currentTransitionClock,nextTransitionClock,automaticTransitionAuthority,
  ]);

  // Use the same authoritative backing and tempo choices as the player.
  // Bus speed is shared by both decks, so compare pre-bus tempo references.
  // When pitch follows a non-unity native rate, do not advertise an integer
  // key label for the changed recording. A kept variable clock is a local
  // reference, not a guarantee about the entire performance.
  const leadKeyUsable = !leadProblem && (pitchPreserving || !!savedLead
    || Math.abs(normalizeSessionPlaybackRate(playbackRate * currentSwapSetup.tempoMasterRate) - 1) < .00001);
  const nextKeyUsable = pitchPreserving
    || Math.abs(normalizeSessionPlaybackRate(playbackRate * nextSwapSetup.tempoMasterRate) - 1) < .00001;
  const currentTempoConflict=useMemo(()=>nativeDeckDiscoveryConflict(currentItem,currentSwapSetup.hasInstrumentalSwap,currentSwapSetup.tempoMasterRate,!!savedClock||!!savedLead,currentItem!==null&&manualTempoCorrections[currentItem.track.id]!==undefined),
    [currentItem,currentSwapSetup.hasInstrumentalSwap,currentSwapSetup.tempoMasterRate,savedClock,savedLead,manualTempoCorrections]);
  const nextTempoConflict=useMemo(()=>nativeDeckDiscoveryConflict(nextItem,nextSwapSetup.hasInstrumentalSwap,nextSwapSetup.tempoMasterRate,!!nextItem?.transition.leadClock,nextItem!==null&&manualTempoCorrections[nextItem.track.id]!==undefined),
    [nextItem,nextSwapSetup.hasInstrumentalSwap,nextSwapSetup.tempoMasterRate,manualTempoCorrections]);
  // Texture character describes the actual selected full source role,
  // not the tempo master, a pending substitution or a fitted time slice.
  const [drumTextureOverrides,setDrumTextureOverrides]=useState<Record<string,NonNullable<DiscoveryEvidence["drumTexture"]>>>({});
  const [drumTextureBusy,setDrumTextureBusy]=useState<string|null>(null);
  const [drumTextureNotice,setDrumTextureNotice]=useState<{stemId:string;message:string}|null>(null);
  const currentDrumTextureReference = useMemo(() => {
    if(!currentItem||!session||savedClock||parkOriginal||currentItem.playback?.kind!=="stems"||
      pendingSwaps.some(p=>p.sessionTrackId===currentItem.id&&p.stemType==="drums"))return null;
    const selectedDrum=currentItem.stems.find(stem=>stem.stemType==="drums"&&currentItem.playback?.assetIds.includes(stem.id));
    const swaps=session.swaps.filter(s=>s.sessionTrackId===currentItem.id&&s.stemType==="drums"&&!cancelledSwapIds.has(s.id));
    if(!swaps.length){
      if(!selectedDrum)return null;
      const identity={sourceId:currentItem.sourceAssetId,stemChecksumSha256:selectedDrum.checksumSha256,separationJobId:selectedDrum.separationJobId,frames:selectedDrum.pcmGeometry?.frames};
      const profile=boundDiscoveryDrumTexture(currentItem.analysis?.drumTextureProfile,selectedDrum.id,identity)
        ??boundDiscoveryDrumTexture(drumTextureOverrides[selectedDrum.id],selectedDrum.id,identity);
      return {profile,title:currentItem.track.title,trackId:currentItem.track.id,stemId:selectedDrum.id,identity,
        canMeasure:(selectedDrum.engine==="mdx"||selectedDrum.engine==="demucs")&&!!identity.sourceId&&!!identity.stemChecksumSha256&&!!identity.separationJobId&&identity.frames!==undefined};
    }
    if(swaps.length!==1)return null;
    const swap=swaps[0]!;
    if(!swap.toStemAssetId||currentSwapSetup.swaps.drums!==swap.toStemAssetId||swap.atSeconds!==0||swap.passageShift!=null
      ||(swap.donorEntryOffsetMs!=null&&swap.donorEntryOffsetMs!==0))return null;
    const donor=session.tracks.find(t=>t.track.id===swap.toTrackId);
    const donorTrack=swap.donorTrack?.id===swap.toTrackId?swap.donorTrack:null;
    const stem=donor?.stems.find(s=>s.id===swap.toStemAssetId)??donorTrack?.stems.find(s=>s.id===swap.toStemAssetId);
    if(!stem||stem.stemType!=="drums"||stem.engine==="passthrough-unseparated")return null;
    const identity={sourceId:donor?.sourceAssetId,stemChecksumSha256:stem.checksumSha256,separationJobId:stem.separationJobId,frames:stem.pcmGeometry?.frames};
    const profile=boundDiscoveryDrumTexture(donor?.analysis?.drumTextureProfile,stem.id,identity)
      ??boundDiscoveryDrumTexture(donorTrack?.analysis?.drumTextureProfile,stem.id,identity)
      ??boundDiscoveryDrumTexture(library.find(track=>track.id===swap.toTrackId)?.analysis?.drumTextureProfile,stem.id,identity)
      ??boundDiscoveryDrumTexture(drumTextureOverrides[stem.id],stem.id,identity);
    return {profile,title:donor?.track.title??donorTrack?.title??library.find(track=>track.id===swap.toTrackId)?.title??"Selected donor",trackId:swap.toTrackId,stemId:stem.id,identity,
      canMeasure:(stem.engine==="mdx"||stem.engine==="demucs")&&!!identity.stemChecksumSha256&&!!identity.separationJobId&&identity.frames!==undefined};
  },[currentItem,session,savedClock,parkOriginal,pendingSwaps,cancelledSwapIds,currentSwapSetup.swaps,library,drumTextureOverrides]);
  const measureDrumTexture=async(selected:DiscoveryDrumTextureTarget)=>{
    if(drumTextureBusy)return;
    setDrumTextureBusy(selected.stemId);
    setDrumTextureNotice(null);
    try {
      // One explicit exact selected bank, never a scan of the library.
      const response=await fetch(`/api/library/tracks/${encodeURIComponent(selected.trackId)}/drum-texture`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({stemAssetId:selected.stemId})});
      if(!response.ok)throw new Error("The selected drum bank could not be analyzed. Try again when it is ready.");
      const result=await response.json();
      if(result.status!=="measured"||result.stemAssetId!==selected.stemId){
        setDrumTextureNotice({stemId:selected.stemId,message:"Drum character remains unverified for this selected bank."});return;
      }
      const measured=boundDiscoveryDrumTexture({...result.profile,stemAssetId:result.stemAssetId},selected.stemId,selected.identity);
      if(!measured)throw new Error("The measurement no longer matches the selected drum bank.");
      // Refetch only the track's measurement, without replacing the
      // session/queue, loading media or moving the playhead. Historical
      // selections may still use the exact POST receipt, not a newer bank.
      const freshResponse=await fetch(`/api/library/tracks/${encodeURIComponent(selected.trackId)}`,{cache:"no-store"}).catch(()=>null);
      const fresh=freshResponse?.ok?await freshResponse.json().catch(()=>null):null;
      if(selected.requireCurrentBank&&(!Array.isArray(fresh?.track?.playback?.assetIds)||!fresh.track.playback.assetIds.includes(selected.stemId))) {
        setDrumTextureNotice({stemId:selected.stemId,message:"The library's current drum bank changed; select its current analysis again."});return;
      }
      const refreshed=boundDiscoveryDrumTexture(fresh?.track?.analysis?.drumTextureProfile,selected.stemId,selected.identity);
      if(selected.requireCurrentBank){
        // Only adopt the freshly fetched durable current-bank receipt. A
        // later library refresh can revoke it; no cache by track ID or by a
        // mutable stem ID bypasses the service's checksum binding.
        if(!refreshed||refreshed.sourceChecksumSha256!==measured.sourceChecksumSha256||refreshed.stemChecksumSha256!==measured.stemChecksumSha256||refreshed.separationJobId!==measured.separationJobId){
          setDrumTextureNotice({stemId:selected.stemId,message:"The current drum measurement is not yet confirmed."});return;
        }
        setLibrary(prev=>prev.map(track=>track.id===selected.trackId&&track.analysis?.drumTextureTargetStemId===selected.stemId
          ?{...track,analysis:{...track.analysis,drumTextureProfile:refreshed}}:track));
      }else{
        setDrumTextureOverrides(prev=>({...prev,[selected.stemId]:refreshed??measured}));
      }
    }catch(error){
      setDrumTextureNotice({stemId:selected.stemId,message:error instanceof Error?error.message:"Drum character could not be analyzed."});
    }finally{setDrumTextureBusy(null);}
  };
  const currentDiscoveryEvidence = useMemo(() => ({
    key: leadKeyUsable ? leadEffectiveKey : null,
    keyConfidence: leadKeyUsable ? leadKeyConfidence : null,
    bpm: savedClock ? savedLead?.partnerBpm ?? null : currentSwapSetup.tempoMasterBpm,
    // The accepted alternate-lead map may vary over time. Do not rank it
    // as a verified single BPM merely because the original has that BPM.
    bpmConfidence: savedClock || currentTempoConflict ? null : currentSwapSetup.tempoMasterConfidence,
    ...(currentTempoConflict?{tempoConflict:currentTempoConflict}:{}),
    drumTexture:currentDrumTextureReference?.profile??null,
    manualTempo: !savedClock && currentItem !== null && currentSwapSetup.tempoMasterRate === 1
      && manualTempoCorrections[currentItem.track.id] !== undefined,
  }), [leadKeyUsable,leadEffectiveKey,leadKeyConfidence,savedClock,savedLead,currentSwapSetup,currentItem,manualTempoCorrections,currentTempoConflict,currentDrumTextureReference]);
  // This is a read-only explanation of the existing rank inputs, not a
  // new musical analysis. Do not imply that a source estimate proves the
  // actual mixture, or that an accepted variable clock is one fixed BPM.
  const discoveryLeadLabel = savedLead && pairTrack
    ? `${pairTrack.track.title} · kept blend with ${currentItem?.track.title}`
    : `${currentItem?.track.title ?? "No active track"}${savedClock ? " · kept lead unavailable" : Object.keys(currentSwapSetup.swaps).length ? " · stem-swapped mix" : ""}`;
  const tempoReference = currentSwapSetup.tempoMasterReference;
  const tempoBpm = currentDiscoveryEvidence.bpm;
  const tempoReferenceLabel = savedClock
    ? savedLead ? "Kept lead clock · fixed BPM unverified" : "Kept lead clock unavailable · tempo unverified"
    : currentTempoConflict
      ? "Current source and separated-drum tempo estimates disagree · rhythm unverified"
      : !tempoReference || !hasDiscoveryConfidence(currentDiscoveryEvidence.bpmConfidence)
        || typeof tempoBpm !== "number" || !Number.isFinite(tempoBpm) || tempoBpm < 40 || tempoBpm > 300
        ? "Tempo reference unverified"
        : tempoReference.source === "isolated-drums" && !tempoReference.selectedDrumBound
          ? `${tempoReference.title} · selected drum bank is not verified; tempo estimate unconfirmed`
          : `${Math.round(tempoBpm * 10) / 10} BPM · ${tempoReference.title} ${tempoReference.source === "manual"
            ? "(manually set, not measured)"
            : tempoReference.source === "isolated-drums" ? "· selected drum analysis"
            : tempoReference.donor ? "· source tempo estimate for replacement drums" : "· source tempo estimate"}`;
  const keyReferenceSupported = camelotCodeForKey(currentDiscoveryEvidence.key) !== null
    && hasDiscoveryConfidence(currentDiscoveryEvidence.keyConfidence);
  const keyReferenceLabel = savedClock
    ? "Kept blend key unverified"
    : !keyReferenceSupported
      ? currentSwapSetup.hasInstrumentalSwap
        ? "Whole backing key unverified"
        : "Key reference unverified"
      : `${currentDiscoveryEvidence.key} · ${currentSwapSetup.keyReferenceTitle ?? "selected backing"} ${currentSwapSetup.fullBedDonorTrackId !== null
        ? "complete backing estimate" : currentKeyShift !== 0 ? "source estimate with saved pitch shift" : "source key estimate"}`;
  const nextDiscoveryEvidence = useMemo(() => ({
    key: nextItem && nextKeyUsable && !nextItem.transition.leadClock
      ? nextSwapSetup.fullBedDonorTrackId !== null
        ? nextSwapSetup.keyReferenceKey
        : nextSwapSetup.hasInstrumentalSwap ? null : shiftMusicalKey(nextNativeDeckKey, nextKeyShift)
      : null,
    keyConfidence: nextItem && !nextItem.transition.leadClock && nextKeyUsable
      ? nextSwapSetup.fullBedDonorTrackId !== null
        ? nextSwapSetup.keyReferenceConfidence
        : nextSwapSetup.hasInstrumentalSwap ? null : nextNativeDeckKeyConfidence
      : null,
    bpm: nextItem?.transition.leadClock ? null : nextSwapSetup.tempoMasterBpm,
    bpmConfidence: nextItem?.transition.leadClock || nextTempoConflict ? null : nextSwapSetup.tempoMasterConfidence,
    ...(nextTempoConflict?{tempoConflict:nextTempoConflict}:{}),
  }), [nextItem,nextKeyUsable,nextSwapSetup,nextNativeDeckKey,nextKeyShift,nextNativeDeckKeyConfidence,nextTempoConflict]);
  const discoveryTracks = useMemo(() => {
    const backingChanges = new Set<string>(), drumChanges = new Set<string>(), vocalChanges=new Set<string>();
    for (const swap of session?.swaps ?? []) {
      if (cancelledSwapIds.has(swap.id)) continue;
      if(swap.stemType==="vocals"){vocalChanges.add(swap.sessionTrackId);continue;}
      backingChanges.add(swap.sessionTrackId);
      if (swap.stemType === "drums") drumChanges.add(swap.sessionTrackId);
    }
    return (session?.tracks ?? []).map(item => {
      const drum=item.playback?.kind==="stems"?item.stems.find(stem=>stem.stemType==="drums"&&item.playback?.assetIds.includes(stem.id)):null;
      const identity={sourceId:item.sourceAssetId,stemChecksumSha256:drum?.checksumSha256,separationJobId:drum?.separationJobId,frames:drum?.pcmGeometry?.frames};
      const eligible=!!drum&&!drumChanges.has(item.id)&&!item.transition.leadClock&&!pendingSwaps.some(p=>p.sessionTrackId===item.id&&p.stemType==="drums");
      const measured=eligible&&drum?(boundDiscoveryDrumTexture(item.analysis?.drumTextureProfile,drum.id,identity)??boundDiscoveryDrumTexture(drumTextureOverrides[drum.id],drum.id,identity)):null;
      const target:DiscoveryDrumTextureTarget|undefined=eligible&&!measured&&drum&&["mdx","demucs"].includes(drum.engine)&&!!identity.sourceId&&!!identity.stemChecksumSha256&&!!identity.separationJobId&&identity.frames!==undefined
        ?{trackId:item.track.id,stemId:drum.id,identity}:undefined;
      const voice=item.playback?.kind==="stems"?item.stems.find(stem=>stem.stemType==="vocals"&&item.playback?.assetIds.includes(stem.id)):null;
      const pitchIdentity=item.track.vocalPitchTarget;
      const vocalPitchTarget=voice&&pitchIdentity&&voice.id===pitchIdentity.stemAssetId&&voice.checksumSha256===pitchIdentity.stemChecksumSha256&&voice.separationJobId===pitchIdentity.separationJobId&&voice.pcmGeometry?.frames===pitchIdentity.frames&&restoringOriginalTrackId!==item.id&&!vocalChanges.has(item.id)&&!item.transition.leadClock&&!pendingSwaps.some(p=>p.sessionTrackId===item.id&&p.stemType==="vocals")?pitchIdentity:undefined;
      return {id:item.id,title:item.track.title,artist:item.track.artist,drumTextureTarget:target,vocalPitchTarget,
      contextualDrumTextureEligible:!!measured&&!!identity.sourceId&&!!identity.stemChecksumSha256&&!!identity.separationJobId&&identity.frames!==undefined,
      ...discoverySourceEvidence(item.analysis,{
        manualBpm:manualTempoCorrections[item.track.id],
        backingChanged:backingChanges.has(item.id),drumsChanged:drumChanges.has(item.id),
        keptClock:!!item.transition.leadClock,
        vocalsChanged:vocalChanges.has(item.id),
        selectedVocalStemId:item.playback?.kind==="stems"?item.stems.find(stem=>stem.stemType==="vocals"&&item.playback?.assetIds.includes(stem.id))?.id??null:null,
        selectedDrumStemId:item.playback?.kind==="stems"
          ?item.stems.find(stem=>stem.stemType==="drums"&&item.playback?.assetIds.includes(stem.id))?.id??null
          :null,
      }),
      drumTexture:measured};
    });
  }, [session?.tracks,session?.swaps,cancelledSwapIds,manualTempoCorrections,pendingSwaps,drumTextureOverrides,restoringOriginalTrackId]);
  const discoveryLibrary = useMemo(() => {
    const inSession = new Set((session?.tracks ?? []).map(item=>item.track.id));
    return library.filter(track=>!inSession.has(track.id)).map(track=>{
      const targetId=track.analysis?.drumTextureTargetStemId;
      const measured=boundDiscoveryDrumTexture(track.analysis?.drumTextureProfile,targetId);
      const target:DiscoveryDrumTextureTarget|undefined=targetId&&!measured?{trackId:track.id,stemId:targetId,identity:{},requireCurrentBank:true}:undefined;
      return {id:track.id,title:track.title,artist:track.artist,drumTextureTarget:target,vocalPitchTarget:track.vocalPitchTarget,
      contextualDrumTextureEligible:!!measured&&!!targetId,
      // Library summaries carry only the current canonical bank's
      // checksum-bound drum analysis (the service enforces that identity).
      ...discoverySourceEvidence(track.analysis,{manualBpm:manualTempoCorrections[track.id],
        selectedDrumStemId:track.analysis?.isolatedDrumTempo?.stemAssetId??null,selectedDrumTextureStemId:targetId??null,selectedVocalStemId:track.analysis?.vocalRoleCoverage?.stemAssetId??null}),
      drumTexture:measured};
    });
  }, [library,session?.tracks,manualTempoCorrections]);

  // ---------------------------------------------------------------- render
  if (loadError !== null && session === null) {
    if (variant === "compact") return null;
    return (
      <section className="wy-workspace wy-workspace-empty" aria-label="Session unavailable">
        <p className="sess-status" role="alert">{loadError}</p>
        <button type="button" className="button secondary" onClick={() => setReloadNonce((n) => n + 1)}>Retry</button>
      </section>
    );
  }
  if (session === null) {
    if (variant === "compact") return null;
    return (
      <section className="wy-workspace wy-workspace-empty" aria-label="Loading session">
        <div className="wy-skeleton" /><div className="wy-skeleton short" />
      </section>
    );
  }

  const remoteMatchesCurrent = remoteTransport?.sessionId === session.id
    && (remoteTransport.trackId === null || remoteTransport.trackId === currentItem?.id);
  const playing = remoteMatchesCurrent ? remoteTransport.playing : playingByDeck[activeDeck];
  const position = remoteMatchesCurrent ? remoteTransport.positionSeconds : positions[activeDeck];
  const duration = currentItem?.track.durationSeconds ?? 0;
  const transition = currentTransition;
  const keepSet = new Set(transition?.keepStems ?? []);

  const setLevel = (itemId: string) => (stemType: string, value: number) => {
    cancelPendingPerformance("Pending stem changes cancelled by fader movement.");
    endTemporaryIsolation();
    const item = session.tracks.find((track) => track.id === itemId);
    let levels = { ...(mixesRef.current[itemId] ?? item?.stemMix ?? {}), [stemType]: value };
    if (item !== undefined) {
      const performance = (transitionsRef.current[itemId] ?? item.transition).performance ?? defaultPerformance();
      if (performance.isolatedStem !== null) {
        levels = {
          ...performMix(
            mixesRef.current[itemId] ?? item.stemMix,
            performance,
            { kind: "restore" },
            item.stems.map((stem) => stem.stemType),
          ).mix,
          [stemType]: value,
        };
      }
    }
    const nextMixes = { ...mixesRef.current, [itemId]: levels };
    mixesRef.current = nextMixes;
    setMixes(nextMixes);
    if (item !== undefined) {
      const performance = (transitionsRef.current[itemId] ?? item.transition).performance;
      if (performance?.isolatedStem != null || performance?.beforeIsolation != null) {
        setPerformanceForItem(item, { isolatedStem: null, beforeIsolation: null });
      }
    }
  };
  const resetMix = (item: SessionTrackItem) => {
    cancelPendingPerformance();
    endTemporaryIsolation();
    const levels = Object.fromEntries(item.stems.map((stem) => [stem.stemType, 1]));
    const nextMixes = { ...mixesRef.current, [item.id]: levels };
    mixesRef.current = nextMixes;
    setMixes(nextMixes);
    setPerformanceForItem(item, { recall: {}, isolatedStem: null, beforeIsolation: null });
    const deckIndex = deckItems[0]?.id === item.id ? 0 : deckItems[1]?.id === item.id ? 1 : -1;
    if (deckIndex >= 0) decksRef.current[deckIndex as 0 | 1]?.applyStemVolumes(levels);
  };
  const actionForItem = (itemId: string, deckIndex: 0 | 1) => (action: PerformanceAction) =>
    requestPerformance(itemId, deckIndex, action);
  const updateSnap = (item: SessionTrackItem, snap: PerformanceSnap) => {
    cancelPendingPerformance();
    setPerformanceForItem(item, { snap });
  };
  const setTransition = (patch: Partial<TransitionConfig>) => {
    if (currentItem === null) return;
    const current = transitionsRef.current[currentItem.id] ?? currentItem.transition;
    const nextTransitions = { ...transitionsRef.current, [currentItem.id]: { ...current, ...patch } };
    transitionsRef.current = nextTransitions;
    setTransitions(nextTransitions);
  };
  const toggleKeep = (stemType: string) => {
    if (currentItem === null) return;
    const kept = new Set(keepSet);
    if (kept.has(stemType)) kept.delete(stemType);
    else kept.add(stemType);
    setTransition({ keepStems: [...kept] });
  };
  const seekCurrent = (value: number) => {
    setLaterInstrumentFit(null);
    cancelPendingPerformance("Pending stem changes cancelled by seek.");
    endTemporaryIsolation();
    const api = decksRef.current[activeDeck];
    const remote = remoteTransportRef.current;
    const usingRemoteState = remote?.sessionId === sessionId && !api?.transport.playing;
    const trackId = usingRemoteState ? remote.trackId : currentItem?.id ?? null;
    const shouldRemainPlaying = usingRemoteState ? remote.playing : (api?.transport.playing ?? false);
    api?.transport.seek(value);
    setPositions((prev) => activeDeck === 0 ? [value, prev[1]] : [prev[0], value]);
    setStatus(null);
    const published = publishTransport({
      trackId,
      positionSeconds: value,
      playing: shouldRemainPlaying,
      action: "seek",
    });
    if (usingRemoteState && published !== null) {
      remoteTransportRef.current = published;
      setRemoteTransport(published);
    } else {
      clearRemoteTransport();
    }
    if (!shouldRemainPlaying) void persistState({ id: trackId, position: value });
  };

  const handleLocalRemoteCommand = (command: LocalRemoteCommand) => {
    if (command.type === "toggle-play") {
      void togglePlay();
    } else if (command.type === "next") {
      if (phase === "fading") finishTransition();
      else if (nextItem !== null) jumpTo(nextItem.id, playingByDeck[activeDeck]);
    } else if (command.type === "previous") {
      if (previousItem !== null) jumpTo(previousItem.id, playingByDeck[activeDeck]);
    } else if (command.type === "select-track") {
      if (session?.tracks.some((item) => item.id === command.itemId)) {
        jumpTo(command.itemId, playingByDeck[activeDeck]);
      }
    } else if (command.type === "seek") {
      seekCurrent(Math.max(0, Math.min(duration, command.positionSeconds)));
    } else if (command.type === "set-stem-level") {
      if (currentItem?.stems.some((stem) => stem.stemType === command.stemType)) {
        setLevel(currentItem.id)(command.stemType, Math.max(0, Math.min(2, command.level)));
      }
    } else if (command.type === "isolate-stem") {
      if (currentItem?.stems.some((stem) => stem.stemType === command.stemType)) {
        requestPerformance(currentItem.id, activeDeck, { kind: "isolate", stem: command.stemType });
      }
    } else if (command.type === "restore-mix" && currentItem !== null) {
      requestPerformance(currentItem.id, activeDeck, { kind: "restore" });
    }
  };

  const startSessionTrackSeparation = async (trackId: string) => {
    const track = library.find((item) => item.id === trackId);
    if (track === undefined || preparingSeparationTrackIds.has(trackId) || track.stemAvailability.status === "processing") return;

    setPreparingSeparationTrackIds((previous) => new Set(previous).add(trackId));
    setStatus(null);
    const markProcessing = () => setLibrary((previous) => previous.map((item) => item.id === trackId
      ? {
          ...item,
          stemAvailability: {
            status: "processing",
            reason: "Stem separation is running — the current mix keeps playing until the stems are ready.",
          },
        }
      : item));
    publishWaveyardLibraryTrackChange([trackId]);
    const readBody = async (response: Response) =>
      await response.json().catch(() => ({})) as Record<string, unknown>;

    try {
      let response: Response;
      let body: Record<string, unknown>;
      if (track.stemAvailability.status === "failed" || track.stemAvailability.status === "rejected") {
        response = await fetch(`/api/jobs/${track.stemAvailability.retryJobId}/retry`, { method: "POST" });
        body = await readBody(response);
      } else {
        response = await fetch(`/api/library/tracks/${trackId}/separation`, { method: "POST" });
        body = await readBody(response);
        if (body.state === "previous-attempt" && typeof body.jobId === "string") {
          response = await fetch(`/api/jobs/${body.jobId}/retry`, { method: "POST" });
          body = await readBody(response);
        }
      }

      if (body.state === "separated") {
        const refresh = await fetch("/api/library/tracks", { cache: "no-store" });
        if (refresh.ok) {
          const latest = await refresh.json() as { tracks?: LibraryTrackOption[] };
          if (Array.isArray(latest.tracks)) setLibrary(latest.tracks);
        }
        publishWaveyardLibraryTrackChange([trackId]);
        setStatus(`${track.title}: stems are already available. Choose it from the ready sources.`);
        return;
      }
      if (response.ok || body.state === "queued" || body.state === "processing") {
        markProcessing();
        setStatus(`${track.title}: separation started. Keep listening; your current mix will not stop.`);
        return;
      }
      if (body.state === "failed" && typeof body.jobId === "string") {
        setLibrary((previous) => previous.map((item) => item.id === trackId
          ? {
              ...item,
              stemAvailability: {
                status: "rejected",
                reason: typeof body.error === "string" ? body.error : "The separation worker did not accept this job.",
                retryJobId: body.jobId as string,
              },
            }
          : item));
        publishWaveyardLibraryTrackChange([trackId]);
      }
      setStatus(`${track.title}: ${typeof body.error === "string" ? body.error : "Separation could not be started."}`);
    } catch {
      setStatus(`${track.title}: separation could not be started. Check the connection and try again.`);
      void fetch("/api/library/tracks", { cache: "no-store" }).then(async (refresh) => {
        if (!refresh.ok) return;
        const latest = await refresh.json() as { tracks?: LibraryTrackOption[] };
        if (Array.isArray(latest.tracks)) setLibrary(latest.tracks);
      }).catch(() => undefined);
      publishWaveyardLibraryTrackChange([trackId]);
    } finally {
      setPreparingSeparationTrackIds((previous) => {
        const next = new Set(previous);
        next.delete(trackId);
        return next;
      });
    }
  };

  const swapExtra = (stemType: string) => {
    if (currentItem === null) return null;
    const readChoiceAuthority=()=>{
      const deck=decksRef.current[activeDeck];
      if(activeDeckRef.current!==activeDeck||currentIdRef.current!==currentItem.id||deck?.itemId!==currentItem.id||deck.transport.starting||deck.transport.nativePcmStatus==="preparing")return null;
      const epoch=deck.transport.readChoiceAuthority();
      if(epoch.closed||epoch.recovering)return null;
      return epoch;
    };
    const beginPickerChoice=()=>{
      return capturePickerChoiceLease(readChoiceAuthority);
    };
    const rejectStalePickerChoice=()=>{setStatus("Original stem clock or cue changed. Choose the donor again.");return false;};

    const swap = session.swaps.filter((s) => s.sessionTrackId === currentItem.id && s.stemType === stemType).at(-1);
    const activeVocalSwap = session.swaps.filter((s) =>
      s.sessionTrackId === currentItem.id && s.stemType === "vocals" && !cancelledSwapIds.has(s.id),
    ).at(-1);
    const activeVocalDonorAnalysis = activeVocalSwap === undefined ? null
      : session.tracks.find((item) => item.track.id === activeVocalSwap.toTrackId)?.analysis
        ?? activeVocalSwap.donorTrack?.analysis
        ?? null;
    const pendingSwap = pendingSwaps.find((pending) => pending.sessionTrackId === currentItem.id && pending.stemType === stemType);
    const donors = session.tracks.filter((item) =>
      item.track.id !== currentItem.track.id && validateStemSwap(currentItem.stems, item.stems, stemType).ok,
    );
    const selectedDonorAnalysis = swap === undefined ? null
      : session.tracks.find((item) => item.track.id === swap.toTrackId)?.analysis
        ?? swap.donorTrack?.analysis
        ?? null;
    const recipientTempo = tempoForTrack(currentItem.track.id, currentItem.analysis, manualTempoCorrections);
    const selectedDonorTempo = swap === undefined ? null
      : tempoForTrack(swap.toTrackId, selectedDonorAnalysis, manualTempoCorrections);
    const selectedDonorBpm = selectedDonorTempo?.bpm ?? null;
    const tempoEvidence = {
      recipientBpmConfidence: recipientTempo.confidence,
      donorBpmConfidence: selectedDonorTempo?.confidence,
      recipientBeatConfidence: recipientTempo.beatConfidence,
      donorBeatConfidence: selectedDonorTempo?.beatConfidence,
    };
    const reliableTempoEvidence = hasReliableLiveStemTempoEvidence(tempoEvidence);
    const reliableBeatEvidence = hasReliableLiveStemBeatEvidence(tempoEvidence);
    const inSession = new Set(session.tracks.map((item) => item.track.id));
    const libraryDonors = library.filter((item) => !inSession.has(item.id) &&
      item.id !== currentItem.track.id &&
      item.stemAvailability?.status === "separated" &&
      item.stemAvailability.stemTypes.includes(stemType));
    const preparationCandidates: LiveStemPreparationOption[] = library.flatMap((item) => {
      if (item.id === currentItem.track.id) return [];
      const availability = item.stemAvailability;
      if (availability.status === "separated" || availability.status === "unavailable") return [];
      const progress = availability.status === "processing" ? availability.progress : undefined;
      const progressLabel = progress
        ? progress.phase && isMultiPassSeparationPhase(progress.phase)
          ? progress.phase
          : `${progress.percent}%`
        : undefined;
      return [{
        id: item.id,
        title: item.title,
        artist: item.artist,
        status: availability.status,
        ...(progressLabel !== undefined ? { progressLabel } : {}),
      }];
    });
    const candidates: LiveStemDonorOption[] = [
      ...donors.map((donor) => {
        const tempo = tempoForTrack(donor.track.id, donor.analysis, manualTempoCorrections);
        return {
          id: donor.track.id,
          title: donor.track.title,
          artist: donor.track.artist,
          bpm: tempo.bpm,
          bpmConfidence: tempo.confidence,
          automaticBpm: tempo.automaticBpm,
          tempoCorrected: tempo.corrected,
          beatConfidence: tempo.beatConfidence,
          musicalKey: donor.analysis?.musicalKey ?? null,
          keyConfidence: donor.analysis?.keyConfidence ?? null,
          durationSeconds: donor.track.durationSeconds,
          collection: "session" as const,
        };
      }),
      ...libraryDonors.map((donor) => {
        const tempo = tempoForTrack(donor.id, donor.analysis, manualTempoCorrections);
        return {
          id: donor.id,
          title: donor.title,
          artist: donor.artist,
          bpm: tempo.bpm,
          bpmConfidence: tempo.confidence,
          automaticBpm: tempo.automaticBpm,
          tempoCorrected: tempo.corrected,
          beatConfidence: tempo.beatConfidence,
          musicalKey: donor.analysis?.musicalKey ?? null,
          keyConfidence: donor.analysis?.keyConfidence ?? null,
          durationSeconds: donor.durationSeconds,
          collection: "library" as const,
        };
      }),
    ];
    const getEntryCandidates = async (donorId: string): Promise<LiveStemEntryReviewEvidence> => {
      const sessionDonor = session.tracks.find((item) => item.track.id === donorId);
      const swapDonor = session.swaps.find((item) => item.toTrackId === donorId)?.donorTrack;
      let donorAnalysis = sessionDonor?.analysis
        ?? swapDonor?.analysis
        ?? null;
      let donorStemDurationMs = measuredVocalStemDurationMs(sessionDonor?.stems)
        ?? measuredVocalStemDurationMs(swapDonor?.stems);
      // Library list summaries intentionally omit large checksum-bound window
      // evidence and exact separated-file durations. Load both only when a user
      // asks to compare one donor.
      if (needsDetailedDonorEntryAnalysis(donorAnalysis) || donorStemDurationMs === null) {
        let request = donorAnalysisRequestsRef.current.get(donorId);
        if (!request) {
          request = fetch(`/api/library/tracks/${encodeURIComponent(donorId)}?includeSessionAnalysis=true`, {
            cache: "no-store",
          }).then(async (response) => {
            if (!response.ok) throw new Error(`Donor analysis request failed (${response.status}).`);
            const body = await response.json() as {
              sessionAnalysis?: unknown;
              track?: { stems?: Array<{ stemType: string; durationSeconds: number }> };
            };
            return {
              analysis: body.sessionAnalysis && typeof body.sessionAnalysis === "object"
                ? body.sessionAnalysis as SessionTrackAnalysis
                : null,
              vocalStemDurationMs: measuredVocalStemDurationMs(body.track?.stems),
            };
          });
          donorAnalysisRequestsRef.current.set(donorId, request);
        }
        try {
          const loaded = await request;
          donorAnalysis = loaded.analysis ?? donorAnalysis;
          donorStemDurationMs ??= loaded.vocalStemDurationMs;
        } catch {
          if (donorAnalysis === null) throw new Error("Could not load current, source-verified donor analysis.");
        } finally {
          if (donorAnalysisRequestsRef.current.get(donorId) === request) {
            donorAnalysisRequestsRef.current.delete(donorId);
          }
        }
      }
      if (donorAnalysis === null) throw new Error("This donor has no current source-verified section analysis.");
      const currentPositionSeconds = Math.max(
        0,
        decksRef.current[activeDeck]?.transport.currentPosition()
          ?? decksRef.current[activeDeck]?.transport.position
          ?? positions[activeDeck],
      );
      const recipientVocalTiming = resolveLiveRecipientVocalTiming({
        currentPositionSeconds,
        originalEvidence: {
          vocalActivityStartsMs: currentItem.analysis?.vocalActivityStartsMs ?? null,
          vocalActivityIntervals: currentItem.analysis?.vocalActivityIntervals ?? null,
          voicedPhraseStartsMs: currentItem.analysis?.voicedPhraseStartsMs ?? null,
          voicedPhraseIntervals: currentItem.analysis?.voicedPhraseIntervals ?? null,
        },
        activeSwap: activeVocalSwap === undefined ? null : {
          atSeconds: activeVocalSwap.atSeconds,
          donorEntryOffsetMs: activeVocalSwap.donorEntryOffsetMs,
        },
        activeDonorEvidence: activeVocalDonorAnalysis === null ? null : {
          vocalActivityStartsMs: activeVocalDonorAnalysis.vocalActivityStartsMs,
          vocalActivityIntervals: activeVocalDonorAnalysis.vocalActivityIntervals,
          voicedPhraseStartsMs: activeVocalDonorAnalysis.voicedPhraseStartsMs,
          voicedPhraseIntervals: activeVocalDonorAnalysis.voicedPhraseIntervals,
        },
        stretchRatio: currentSwapSetup.tempoStretchRatios.vocals ?? 1,
      });
      const {
        vocalActivityStartsMs: recipientVocalActivityStartsMs,
        vocalActivityIntervals: recipientVocalActivityIntervals,
        voicedPhraseStartsMs: recipientVoicedPhraseStartsMs,
        voicedPhraseIntervals: recipientVoicedPhraseIntervals,
      } = recipientVocalTiming;
      const hasRecipientVocalTiming = [
        recipientVocalActivityStartsMs,
        recipientVocalActivityIntervals,
        recipientVoicedPhraseStartsMs,
        recipientVoicedPhraseIntervals,
      ].some((events) => Array.isArray(events) && events.length > 0);
      const vocalTimingNote = recipientVocalTiming.unavailableAfterSwap
        ? "The current vocal donor has no usable saved timing map, so the replaced source vocal is excluded. Ranking falls back to measured music-window evidence."
        : null;
      if (currentItem.analysis === null) return {
        candidates: [],
        donorStemDurationMs,
        suggestedManualEntryMs: donorStemDurationMs === null
          ? null
          : Math.min(donorStemDurationMs - 1, Math.round(currentPositionSeconds * 1_000)),
        vocalActivityStartsMs: donorAnalysis.vocalActivityStartsMs,
        voicedPhraseStartsMs: donorAnalysis.voicedPhraseStartsMs,
        sections: donorAnalysis.sections,
      };
      const donorTempo = tempoForTrack(donorId, donorAnalysis, manualTempoCorrections);
      const candidateRecipientKey = currentSwapSetup.fullBedDonorTrackId !== null
        ? currentSwapSetup.keyReferenceKey
        : currentSwapSetup.hasInstrumentalSwap
          ? null
          : shiftMusicalKey(currentItem.analysis.musicalKey, currentSwapSetup.sourceKeyShiftSemitones ?? 0);
      const candidateRecipientKeyConfidence = currentSwapSetup.fullBedDonorTrackId !== null
        ? currentSwapSetup.keyReferenceConfidence
        : currentSwapSetup.hasInstrumentalSwap
          ? null
          : currentItem.analysis.keyConfidence;
      const candidateTempoEvidence = {
        vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, donorTempo),
        recipientBpmConfidence: recipientTempo.confidence,
        donorBpmConfidence: donorTempo.confidence,
        recipientBeatConfidence: currentSwapSetup.sectionClock.beatConfidence,
        donorBeatConfidence: donorAnalysis.beatConfidence,
      };
      const stretchRatio = liveStemTempoStretchRatio(
        recipientTempo.bpm,
        donorTempo.bpm,
        candidateTempoEvidence,
      ) ?? 1;
      const suggestedManualEntryMs = donorStemDurationMs === null
        ? null
        : Math.min(
          donorStemDurationMs - 1,
          Math.max(0, Math.round((currentPositionSeconds * 1_000) / stretchRatio)),
        );
      const candidateEvidence = {
        ...candidateTempoEvidence,
        stemType,
        donorStemDurationMs,
        recipientBeatGridMs: currentSwapSetup.sectionClock.beatGridMs,
        donorBeatGridMs: donorAnalysis.sectionOrdinalClock?.beatsMs ?? null,
        donorBeatConfidence: donorAnalysis.sectionOrdinalClock?.confidence ?? null,
        recipientVocalActivityStartsMs,
        donorVocalActivityStartsMs: donorAnalysis.vocalActivityStartsMs,
        recipientVoicedPhraseStartsMs,
        donorVoicedPhraseStartsMs: donorAnalysis.voicedPhraseStartsMs,
        recipientVocalActivityIntervals,
        donorVocalActivityIntervals: donorAnalysis.vocalActivityIntervals,
        recipientVoicedPhraseIntervals,
        donorVoicedPhraseIntervals: donorAnalysis.voicedPhraseIntervals,
        recipientBpm: recipientTempo.bpm,
        donorBpm: donorTempo.bpm,
        recipientKey: candidateRecipientKey,
        donorKey: donorAnalysis.musicalKey,
        recipientKeyConfidence: candidateRecipientKeyConfidence,
        donorKeyConfidence: donorAnalysis.keyConfidence,
      };
      return {
        candidates: donorStemDurationMs === null ? [] : liveStemSectionAlignmentCandidates(
          currentSwapSetup.sectionClock.sections,
          donorAnalysis.sectionOrdinalClock ? donorAnalysis.sections : null,
          currentPositionSeconds,
          stretchRatio,
          candidateEvidence,
        ),
        donorStemDurationMs,
        suggestedManualEntryMs,
        vocalTimingNote,
        vocalActivityStartsMs: donorAnalysis.vocalActivityStartsMs,
        voicedPhraseStartsMs: donorAnalysis.voicedPhraseStartsMs,
        sections: donorAnalysis.sections,
      };
    };
    // The whole-mix matcher can legitimately abstain when the two leads
    // differ. Only use the accompaniment measurement for the unmodified
    // session pair, at the exact speed and pitch that were measured.
    const upcomingVocalEntry = async (donorId: string) => {
      const donor = donors.find((item) => item.track.id === donorId);
      const deck = decksRef.current[activeDeck];
      if (!donor?.analysis || !currentItem.analysis || !deck?.transport.playing
        || activeVocalSwap || currentSwapSetup.hasInstrumentalSwap || currentKeyShift !== 0
        || (keyMode !== "off" && keyMode !== "preserve") || playbackRate !== 1
        || recipientTempo.corrected || !donor.mixCorrectionAssetId) return null;
      const settings = transitions[currentItem.id]?.performance ?? currentItem.transition.performance ?? defaultPerformance();
      if (settings.snap !== "off" || !shouldEnableSessionMixCorrection({
        hasCorrectionAsset: currentItem.mixCorrectionAssetId !== null,
        isolatedStem: settings.isolatedStem,
        temporaryIsolationActive: temporaryIsolation?.itemId === currentItem.id,
        levels: currentAudioMix,
      })) return null;
      const donorTempo = tempoForTrack(donorId, donor.analysis, manualTempoCorrections);
      if (donorTempo.corrected || liveStemTempoStretchRatio(recipientTempo.bpm, donorTempo.bpm, {
        vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, donorTempo),
        recipientBpmConfidence: recipientTempo.confidence, donorBpmConfidence: donorTempo.confidence,
        recipientBeatConfidence: recipientTempo.beatConfidence, donorBeatConfidence: donorTempo.beatConfidence,
      }) !== 1) return null;
      const source = currentItem.stems.find((s) => s.stemType === "vocals");
      const voice = donor.stems.find((s) => s.stemType === "vocals");
      if (!voice || !source || !deck.hasStemChannels) return null;
      const clock = () => deck.transport.currentPosition() * 1000;
      const match = matchUpcomingVocalEntry(strictSectionAnalysis(currentItem.analysis), strictSectionAnalysis(donor.analysis), clock(), voice.durationSeconds * 1000);
      if (!match) return null;
      const sequence = pendingSwapRequestSequenceRef.current;
      const choice = vocalChoiceRef.current;
      // Native vocal replacements use decoded buffers too. Prepare before
      // committing, then map the moving clock inside the shared vocal rest.
      try {
        await deck.preloadStem(source.id, liveStemAssetId(voice.id), 1);
      } catch {
        return null;
      }
      const wait = match.fromMs - clock();
      if (wait > 0 && wait <= 2000) await new Promise((resolve) => setTimeout(resolve, wait + 25));
      const current = decksRef.current[activeDeck];
      if (choice !== vocalChoiceRef.current || sequence !== pendingSwapRequestSequenceRef.current
        || activeDeckRef.current !== activeDeck || current?.itemId !== currentItem.id
        || !current.transport.playing) return null;
      const now = current.transport.currentPosition() * 1000;
      return now >= match.fromMs && now < match.untilMs ? Math.round(now + match.offsetMs) : null;
    };
    const blendRoles = new Set([
      ...Object.keys(activeSwaps),
      ...pendingSwaps.filter((pending) => pending.sessionTrackId === currentItem.id).map((pending) => pending.stemType),
    ]);
    // Reconstruct only fitted routes whose current asset and playback
    // transform can be verified. A manual entry isn't harmonic evidence.
    const backing: FittedBacking[] = [];
    const canLayerAtCue = [...blendRoles].every((role) => {
      if (role === stemType || role === "drums" || stemType === "drums" || currentAudioMix[role] === 0) return true;
      if (role !== "bass" && role !== "other" && role !== "vocals") return false;
      const saved = session.swaps.find((s) => s.sessionTrackId === currentItem.id
        && s.stemType === role && !cancelledSwapIds.has(s.id));
      const source = session.tracks.find((s) => s.track.id === saved?.toTrackId);
      const stemAssetId = activeSwaps[role];
      const offset = currentSwapSetup.beatOffsets[role];
      const stretch = currentSwapSetup.tempoStretchRatios[role];
      const shift = currentSwapSetup.keyCorrections[role];
      if (!source?.analysis || !stemAssetId || !saved || saved.toStemAssetId !== stemAssetId
        || saved.passageShift == null || saved.donorEntryOffsetMs == null
        || offset == null || stretch == null || shift == null) return false;
      const clock = tempoForTrack(source.track.id, source.analysis, manualTempoCorrections);
      if (clock.corrected) return false;
      backing.push({
        role, part: strictSectionAnalysis(source.analysis), clock, stemAssetId, offsetMs: offset * 1000, stretch, shift,
        startsAtMs: role === "vocals" ? saved.atSeconds * 1000 : undefined,
        levelGain: currentSwapSetup.fittedGains[role],
      });
      return true;
    });
    const savedDrums = stemType === "vocals" && currentAudioMix.drums > 0
      ? session.swaps.find((s) => s.sessionTrackId === currentItem.id
        && s.stemType === "drums" && !cancelledSwapIds.has(s.id))
      : undefined;
    const drumDonor = savedDrums && session.tracks.find((s) => s.track.id === savedDrums.toTrackId);
    const originalDrums = currentItem.stems.find((s) => s.stemType === "drums");
    const drumOffset = currentSwapSetup.beatOffsets.drums;
    const drumStretch = currentSwapSetup.tempoStretchRatios.drums;
    const drumBacking = savedDrums && drumDonor?.analysis && originalDrums
      && activeSwaps.drums === savedDrums.toStemAssetId
      && savedDrums.passageShift === 0 && savedDrums.donorEntryOffsetMs != null
      && drumOffset != null && drumStretch != null
      ? {
        part: strictSectionAnalysis(drumDonor.analysis), originalAssetId: originalDrums.id, stemAssetId: savedDrums.toStemAssetId,
        offsetMs: drumOffset * 1000, stretch: drumStretch, startsAtMs: savedDrums.atSeconds * 1000,
      } : undefined;
    const noVocalOverDrumsStatus = "The selected drums go quiet under the matching vocal. Try a different drum passage. Your blend is unchanged.";
    const fitAvailable = ["vocals", "bass", "other", "drums"].includes(stemType)
      && canLayerAtCue
      && currentSwapSetup.tempoMasterRate === 1
      && playbackRate === 1 && currentKeyShift === 0 && !recipientTempo.corrected;
    const passageTempo = (donor: FitPassageDonor) => {
      const tempo = tempoForTrack(donor.track.id, donor.analysis, manualTempoCorrections);
      const ratio = liveStemTempoStretchRatio(recipientTempo.bpm, tempo.bpm, {
        vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, tempo),
        recipientBpmConfidence: recipientTempo.confidence, donorBpmConfidence: tempo.confidence,
        recipientBeatConfidence: recipientTempo.beatConfidence, donorBeatConfidence: tempo.beatConfidence,
      });
      return { tempo, ratio: tempo.corrected ? null : ratio };
    };
    const loadFitPassageDonor = async (donorId: string): Promise<FitPassageDonor> => {
      const sessionDonor = donors.find((item) => item.track.id === donorId);
      if (sessionDonor) return sessionDonor;
      const savedSwap = session.swaps.find((item) => item.toTrackId === donorId && item.stemType === stemType);
      const savedDonor = savedSwap?.donorTrack;

      let request = donorFitDetailsRef.current.get(donorId);
      if (!request) {
        request = fetch(`/api/library/tracks/${encodeURIComponent(donorId)}?includeSessionAnalysis=true`, {
          cache: "no-store",
        }).then(async (response): Promise<FitPassageDonor> => {
          if (!response.ok) throw new Error(`Could not load this donor's source-verified fit data (${response.status}).`);
          const body = await response.json() as {
            track?: {
              id: string;
              title: string;
              artist: string;
              durationSeconds: number;
              stems?: SessionTrackItem["stems"];
            };
            sessionAnalysis?: unknown;
          };
          const track = body.track;
          if (!track || track.id !== donorId || !Array.isArray(track.stems)
            || !Number.isFinite(track.durationSeconds) || track.durationSeconds <= 0
            || !track.stems.some((stem) => stem.stemType === stemType)) {
            throw new Error("This library track has no current selected stem for this role.");
          }
          return {
            track: { id: track.id, title: track.title, artist: track.artist, durationSeconds: track.durationSeconds },
            stems: track.stems,
            analysis: body.sessionAnalysis && typeof body.sessionAnalysis === "object"
              ? body.sessionAnalysis as SessionTrackAnalysis
              : null,
          };
        });
        donorFitDetailsRef.current.set(donorId, request);
      }
      try {
        const detail = await request;
        if (savedDonor) {
          const savedStem = savedDonor.stems.find((stem) => stem.stemType === stemType);
          const currentStem = detail.stems.find((stem) => stem.stemType === stemType);
          if (!savedStem || !currentStem || savedSwap?.toStemAssetId !== savedStem.id || currentStem.id !== savedStem.id) {
            throw new Error("The saved donor stem no longer matches the current selected asset. Your blend is unchanged.");
          }
          return {
            ...detail,
            stems: savedDonor.stems.map((stem) => ({ ...stem, engine: stem.engine ?? "unknown" })),
          };
        }
        return detail;
      } finally {
        if (donorFitDetailsRef.current.get(donorId) === request) donorFitDetailsRef.current.delete(donorId);
      }
    };
    const instrumentalWarmupDonor = ["drums", "bass", "other"].includes(stemType) && openSwapStem === stemType
      && fitAvailable && currentItem.analysis?.sections?.length
      ? donors.find((donor) => {
        const duration = donor.stems.find((stem) => stem.stemType === stemType)?.durationSeconds;
        // Long donors still work on demand; don't speculatively decode them on a phone.
        return donor.track.id !== swap?.toTrackId && donor.analysis?.sections?.length
          && duration !== undefined && duration > 0 && duration <= 180
          && passageTempo(donor).ratio !== null;
      })
      : undefined;
    const drumFitAt = (donor: FitPassageDonor, nowMs: number, priorOffsetMs?: number) => {
      const host = strictSectionAnalysis(currentItem.analysis);
      const guest = strictSectionAnalysis(donor.analysis);
      const donorDrums = donor.stems.find((stem) => stem.stemType === "drums");
      const leadDrums = currentItem.stems.find((stem) => stem.stemType === "drums");
      const { tempo, ratio } = passageTempo(donor);
      if (!host || !guest || !donorDrums || ratio === null) return undefined;
      return chooseLiveDrumPassage(
        findLivePassages(host, guest, recipientTempo, tempo, "drums", nowMs, ratio),
        nowMs,
        donorDrums.durationSeconds * 1000,
        priorOffsetMs,
        leadDrums ? {
          recipient: host, donor: guest, clock: recipientTempo,
          recipientAssetId: leadDrums.id, donorAssetId: donorDrums.id,
        } : undefined,
      );
    };
    const noDrumFitStatus = "No four-bar drum fit at this point. Your current drums are still playing.";
    const shifts = liveKeyMatchingAvailable && keyMode !== "preserve" ? [0, -1, 1, -2, 2, -3, 3, -4, 4] : [0];
    const prepareInstrumentalFit = (donorId: string) => {
      const deck = decksRef.current[activeDeck];
      const donor = instrumentalWarmupDonor;
      const host = strictSectionAnalysis(currentItem.analysis);
      const guest = strictSectionAnalysis(donor?.analysis);
      if (!donor || !host || !guest || donor.track.id !== donorId || deck?.itemId !== currentItem.id
        || !deck.transport.playing || !deck.hasStemChannels) return false;
      const source = currentItem.stems.find((stem) => stem.stemType === stemType);
      const incoming = donor.stems.find((stem) => stem.stemType === stemType);
      const { tempo, ratio } = passageTempo(donor);
      if (!source || !incoming || ratio === null) return false;
      const now = deck.transport.currentPosition() * 1000;
      const duration = incoming.durationSeconds * 1000;
      // Prepare only one donor with a measured fit close to the playhead.
      // This is not a choice: Fit reevaluates against the real clock on click.
      let shift = 0;
      const hasFit = [0, 4000, 8000].some((ahead) => {
        const at = now + ahead;
        if (stemType === "drums") return drumFitAt(donor, at) !== undefined;
        const match = findLivePassages(host, guest, recipientTempo, tempo, stemType, at, ratio, shifts, backing, false, currentAudioMix)
          .find((candidate) => {
            const entry = Math.round((at + candidate.offsetMs) / ratio);
            return entry >= 0 && entry < duration;
          });
        shift = match?.shift ?? 0;
        return match !== undefined;
      });
      if (hasFit) {
        const preparedRatio = stemType === "bass" ? fittedBassPreparationRatio(ratio, shift) : ratio;
        void deck.preloadStem(source.id, liveStemAssetId(incoming.id), preparedRatio, undefined,
          stemType !== "bass" && shift !== 0, stemType === "bass" && shift !== 0).catch(() => undefined);
      }
      return true;
    };
    // Fit the incoming role to the parts that will remain audible. Leave the
    // manual picker and deck key controls independent of this per-stem action.
    const fitPassage = async (
      donorId: string, alternative: boolean, searchLater = false, pitchOnly = false,
      goToCue?: NonNullable<typeof laterInstrumentFit>,
    ) => {
      const authority=beginPickerChoice();
      if(!authority)return rejectStalePickerChoice();
      setLaterInstrumentFit(null);
      const clickedAt = performance.now();
      const fitRequest = ++fitPassageRequestRef.current;
      let donor: FitPassageDonor;
      try {
        donor = await loadFitPassageDonor(donorId);
      } catch (error) {
        if (fitRequest === fitPassageRequestRef.current) {
          setStatus(error instanceof Error ? error.message : "Could not load current donor fit evidence.");
        }
        return false;
      }
      if(!authority())return rejectStalePickerChoice();
      if (fitRequest !== fitPassageRequestRef.current
        || activeDeckRef.current !== activeDeck
        || sessionRef.current?.id !== session.id
        || decksRef.current[activeDeck]?.itemId !== currentItem.id) return false;
      const deck = decksRef.current[activeDeck];
      const host = strictSectionAnalysis(currentItem.analysis);
      const guest = strictSectionAnalysis(donor.analysis);
      const incoming = donor.stems.find((s) => s.stemType === stemType);
      const source = currentItem.stems.find((s) => s.stemType === stemType);
      if (!host) {
        setStatus("The current lead has no source-verified passage evidence for this fit. Your blend is unchanged.");
        return false;
      }
      if (!guest) {
        setStatus("This donor has no current source-verified passage evidence. Your blend is unchanged.");
        return false;
      }
      if (deck?.itemId !== currentItem.id || !deck.hasStemChannels || !source || !incoming || !fitAvailable
        || (searchLater && (stemType !== "vocals" || deck.transport.playing))) return false;
      const { tempo: donorTempo, ratio } = passageTempo(donor);
      if (ratio === null) return false;
      const pinnedVoice = pitchOnly && stemType === "vocals" && swap?.toTrackId === donorId
        && swap.fromStemAssetId === source.id && swap.toStemAssetId === incoming.id
        && swap.donorEntryOffsetMs != null && swap.passageShift != null
        ? { entry: swap.donorEntryOffsetMs, anchor: swap.atSeconds * 1000, shift: swap.passageShift } : null;
      if (pitchOnly && (!pinnedVoice || deck.transport.playing)) return false;
      if(pinnedVoice && swap?.fittedStretchRatio!=null && Math.abs(ratio-swap.fittedStretchRatio)>1e-9){
        setStatus("The current analysis differs from this saved vocal timing. Keep the saved fit or explicitly fit a new passage.");
        return false;
      }
      if (pinnedVoice && deck.transport.currentPosition() * 1000 >= pinnedVoice.anchor) {
        setStatus("Pause before the saved vocal entry to check another pitch. Your blend is unchanged.");
        return false;
      }
      const prior = alternative ? currentSwapSetup.beatOffsets[stemType] : undefined;
      const priorMs = prior === undefined ? undefined : prior * 1000;

      let drumDropout = false;
      const fitAt = (now: number, lookAhead = searchLater) => {
        if (stemType === "drums") {
          const fit = drumFitAt(donor, now, priorMs);
          return fit ? { entry: fit.entryMs, anchor: now, shift: fit.match.shift } : undefined;
        }
        const matches = findLivePassages(host, guest, recipientTempo, donorTempo, stemType, now, ratio,
          shifts, backing, lookAhead || pitchOnly, currentAudioMix, drumBacking, () => { drumDropout = true; });
        if (stemType === "bass") {
          const fit = chooseLiveBassPassage(matches, now, incoming.durationSeconds * 1000, priorMs, {
            recipient: host, donor: guest, host: recipientTempo, guest: donorTempo,
            recipientAssetId: source.id, donorAssetId: incoming.id,
          });
          return fit ? { entry: fit.entryMs, anchor: now, shift: fit.match.shift } : undefined;
        }
        if (pinnedVoice) {
          const shift = sameVocalTakePitch(matches, now, pinnedVoice);
          return shift === null ? undefined : { ...pinnedVoice, shift };
        }
        for (const match of matches) {
          if (priorMs !== undefined && Math.abs(match.offsetMs - priorMs) <= 1000) continue;
          if (stemType === "vocals" && match.entryMs - now <= 800) continue;
          const anchor = stemType === "vocals" ? Math.max(now, match.fromMs + 15, match.entryMs - 200) : now;
          const entry = Math.round((anchor + match.offsetMs) / ratio);
          if (entry >= 0 && entry < incoming.durationSeconds * 1000) return { entry, anchor, shift: match.shift };
        }
        return undefined;
      };
      const saveFit = ({ entry, shift, anchor }: NonNullable<ReturnType<typeof fitAt>>) => {
        if(!authority())return Promise.resolve(false);
        if (stemType === "bass" && shift !== 0) {
          void deck.preloadStem(source.id, liveStemAssetId(incoming.id), fittedBassPreparationRatio(ratio, shift), undefined, false, true)
            .catch(() => undefined);
        }
        // Freeze the level decision at the same explicit Fit acceptance as
        // its cue, rate and pitch. A pitch-only refit of the same take does
        // not re-level it just because a newer analysis arrived.
        const previousTrim = swap?.fittedGain;
        const trim = pinnedVoice && validSavedFitGain(previousTrim) ? previousTrim
          : fittedLevelGain(host,guest,recipientTempo.beatGridMs ?? [],stemType,source.id,incoming.id,
            anchor,entry*ratio-anchor,ratio);
        return requestSwap(stemType, {
          id: donorId, title: donor.track.title, stems: donor.stems, analysis: guest,
          bpm: guest.bpm, bpmConfidence: guest.bpmConfidence, beatConfidence: guest.beatConfidence,
        }, entry, shift, anchor / 1000, clickedAt, ratio, trim);
      };

      if (goToCue) {
        const remote = remoteTransportRef.current;
        if (deck.transport.playing || (remote?.sessionId === sessionId && remote.playing)
          || activeDeckRef.current !== activeDeck || goToCue.trackId !== currentItem.id
          || goToCue.stemType !== stemType || goToCue.donorId !== donorId
          || Math.abs(deck.transport.currentPosition() * 1000 - goToCue.fromMs) > 30
          || !fitAt(goToCue.cueMs)) {
          setStatus("This suggestion changed. Refit at the current cue to check again.");
          return false;
        }
        seekCurrent(goToCue.cueMs / 1000);
        setStatus("Cue ready. Fit here to apply the donor. Your stem choices are unchanged.");
        return false; // Moving to a cue never saves or applies a stem.
      }
      if (!deck.transport.playing) {
        const cueMs = deck.transport.currentPosition() * 1000;
        const fit = fitAt(cueMs);
        if (!fit) {
          if (pinnedVoice) {
            setStatus("No other verified pitch for this vocal take over your current backing. Your blend is unchanged.");
            return false;
          }
          // Only offer the longer search when the same checks actually find
          // a later entry over the saved backing. Don't stage it implicitly.
          if (stemType === "vocals") {
            const later = !searchLater && fitAt(cueMs, true);
            setStatus(later
              ? "No vocal fit at this cue. Choose Fit vocal within next minute for a verified later entry."
              : drumDropout ? noVocalOverDrumsStatus
                : "No verified vocal fit in the next minute. Your blend is unchanged.");
          } else {
            const later = suggestLaterInstrumentCueMs(cueMs,
              currentItem.track.durationSeconds * 1000, recipientTempo.bpm, (cue) => !!fitAt(cue));
            if (later !== null) setLaterInstrumentFit({
              trackId: currentItem.id, stemType, donorId, alternative, fromMs: cueMs, cueMs: later,
            });
            setStatus(later === null
              ? "No verified four-bar fit at this cue. Try another source or section. Your blend is unchanged."
              : `No fit here. Try Fit at ${formatClock(later / 1000)} for this same donor. Your blend is unchanged.`);
          }
          return false;
        }
        // Finish expensive preparation before acknowledging a paused fit.
        // Play should not begin on the old part while the selected donor
        // downloads and renders in the background.
        if (stemType === "vocals" || stemType === "bass" || stemType === "other") {
          const choice = ++vocalChoiceRef.current;
          const sequence = pendingSwapRequestSequenceRef.current;
          const cue = deck.transport.currentPosition();
          const pitchedBass = stemType === "bass" && fit.shift !== 0;
          const preparedRatio = pitchedBass ? fittedBassPreparationRatio(ratio, fit.shift) : ratio;
          const warmPitch = stemType !== "bass" && fit.shift !== 0;
          const label = stemType === "other" ? "instrument layer" : stemType === "vocals" ? "vocal" : "bass";
          setStatus(`Preparing the ${label} at this cue…`);
          try {
            await deck.preloadStem(source.id, liveStemAssetId(incoming.id), preparedRatio, undefined, warmPitch, pitchedBass);
          } catch {
            if (choice === vocalChoiceRef.current && sequence === pendingSwapRequestSequenceRef.current) {
              setStatus(`Couldn't prepare this ${label}. Your current layer is unchanged.`);
            }
            return false;
          }
          if(!authority())return rejectStalePickerChoice();
          const current = decksRef.current[activeDeck];
          if (choice !== vocalChoiceRef.current || sequence !== pendingSwapRequestSequenceRef.current
            || activeDeckRef.current !== activeDeck || current?.itemId !== currentItem.id
            || current.transport.playing || Math.abs(current.transport.currentPosition() - cue) > 0.001) return false;
        }
        if(!authority())return rejectStalePickerChoice();
        void saveFit(fit);
        return true;
      }
      // Prefer the existing high-confidence, native accompaniment match.
      if (stemType === "vocals" && !alternative && ratio === 1 && backing.length === 0) {
        const choice = ++vocalChoiceRef.current;
        const entry = await upcomingVocalEntry(donorId);
        if(!authority())return rejectStalePickerChoice();
        if (choice !== vocalChoiceRef.current) return false;
        if (entry != null) {
          void requestSwap(stemType, {
            id: donorId, title: donor.track.title, stems: donor.stems, analysis: guest,
            bpm: guest.bpm, bpmConfidence: guest.bpmConfidence, beatConfidence: guest.beatConfidence,
          }, entry, null, undefined, clickedAt);
          return true;
        }
      }
      const sequence = pendingSwapRequestSequenceRef.current;
      const choice = ++vocalChoiceRef.current;
      if (stemType === "drums" && !drumFitAt(donor, deck.transport.currentPosition() * 1000, priorMs)) {
        setStatus(noDrumFitStatus);
        return false;
      }
      setStatus("Preparing the donor and checking the next four bars…");
      try {
        const bassFit = stemType === "bass" ? fitAt(deck.transport.currentPosition() * 1000) : undefined;
        const preparedRatio = bassFit ? fittedBassPreparationRatio(ratio, bassFit.shift) : ratio;
        await deck.preloadStem(source.id, liveStemAssetId(incoming.id), preparedRatio, undefined,
          stemType === "vocals" && shifts.length > 1, !!bassFit && bassFit.shift !== 0);
      } catch {
        setStatus("Couldn't prepare this stem. The current layer is still playing.");
        return false;
      }
      if(!authority())return rejectStalePickerChoice();
      const current = decksRef.current[activeDeck];
      if (choice !== vocalChoiceRef.current || sequence !== pendingSwapRequestSequenceRef.current
        || activeDeckRef.current !== activeDeck || current?.itemId !== currentItem.id
        || !current.transport.playing) return false;
      const now = current.transport.currentPosition() * 1000;
      // The lead kept playing while the buffer prepared; never apply the old entry.
      const fit = fitAt(now);
      if (!fit) {
        // A vocal onset alone isn't a recommendation. Look ahead with the
        // very same checks before suggesting where to try again.
        if (stemType === "vocals" && recipientTempo.bpm) {
          const step = 12000 * 60 / recipientTempo.bpm;
          for (let cursor = now + step; cursor < now + 60000; cursor += step) {
            const next = findLivePassages(host, guest, recipientTempo, donorTempo, stemType, cursor, ratio,
              shifts, backing, false, currentAudioMix, drumBacking)
              .find((m) => m.entryMs - cursor > 800 && (prior === undefined || Math.abs(m.offsetMs - prior * 1000) > 1000));
            if (!next) continue;
            setStatus(`Keep playing. Try Fit at ${formatClock(cursor / 1000)} for the phrase at ${formatClock(next.entryMs / 1000)}.`);
            return false;
          }
        }
        setStatus(stemType === "drums" ? noDrumFitStatus : drumDropout ? noVocalOverDrumsStatus
          : "No four-bar fit here. Try a different source or choose the entry yourself.");
        return false;
      }
      if(!authority())return rejectStalePickerChoice();
      void saveFit(fit);
      return true;
    };
    const selectedDonor = session.tracks.find((item) => item.track.id === swap?.toTrackId);
    const selectedDonorLibraryTrack = library.find((item) => item.id === swap?.toTrackId);
    const selectedDonorTitle = selectedDonor?.track.title
      ?? selectedDonorLibraryTrack?.title
      ?? swap?.donorTrack?.title
      ?? null;
    const selectedDonorVocalDurationMs = measuredVocalStemDurationMs(selectedDonor?.stems)
      ?? measuredVocalStemDurationMs(swap?.donorTrack?.stems);
    const selectedDonorDurationSeconds = selectedDonorVocalDurationMs === null
      ? null
      : selectedDonorVocalDurationMs / 1_000;
    const selectedDonorSwapChoice = swap && selectedDonorTitle ? {
      id: swap.toTrackId,
      title: selectedDonorTitle,
      stems: selectedDonor?.stems,
      bpm: selectedDonorTempo?.bpm ?? selectedDonorAnalysis?.bpm ?? null,
      bpmConfidence: selectedDonorTempo?.confidence ?? selectedDonorAnalysis?.bpmConfidence ?? null,
      beatConfidence: selectedDonorAnalysis?.beatConfidence ?? null,
    } : null;
    const recipientBpm = recipientTempo.bpm;
    const lowTempoConfidence = recipientBpm !== null && selectedDonorBpm !== null && !reliableTempoEvidence;
    const lowBeatConfidence = recipientBpm !== null && selectedDonorBpm !== null
      && reliableTempoEvidence && !reliableBeatEvidence;
    const activeTempoStretchRatio = activeSwapTempoStretchRatios[stemType];
    const halfDoubleTempo = reliableTempoEvidence && isHalfDoubleTempoPair(recipientBpm, selectedDonorBpm);
    const unsafeTempoGap = reliableTempoEvidence && recipientBpm !== null && selectedDonorBpm !== null
      && !halfDoubleTempo && liveStemTempoStretchRatio(recipientBpm, selectedDonorBpm) === null;
    const alignmentBasis = currentSwapSetup.alignmentBases[stemType];
    const grooveCorrectionMs = currentSwapSetup.grooveCorrectionsMs[stemType];
    const alignmentDescription = alignmentBasis === "rhythm-harmony-phrase"
      ? "rhythm + harmony matched"
      : alignmentBasis === "trusted-section-role"
        ? "section role matched"
        : alignmentBasis === "same-role-stem-groove"
          ? `same-role stem groove ${grooveCorrectionMs! > 0 ? "+" : ""}${grooveCorrectionMs} ms`
        : alignmentBasis === "downbeat-phase"
          ? "bar downbeat aligned"
        : "beat phase aligned";
    const tempoStatus = swap === undefined ? null
      : pendingSwap
        ? "Preparing live layer…"
        : swap.donorEntryOffsetMs !== null
          ? `Donor start ${formatClock(swap.donorEntryOffsetMs / 1000)} · ${activeTempoStretchRatio !== undefined
            ? `tempo ${activeTempoStretchRatio.toFixed(3)}×`
            : "native pace"}${lowTempoConfidence ? " · tempo uncertain" : ""}`
        : lowTempoConfidence
          ? "Low tempo confidence · native pace; no beat sync"
        : halfDoubleTempo
          ? `Half/double-time · donor pace retained${lowBeatConfidence ? " · no beat sync" : ""}`
          : unsafeTempoGap
            ? `Tempo gap too wide · native ${Math.round(selectedDonorBpm!)} BPM`
        : activeTempoStretchRatio !== undefined && Math.abs(activeTempoStretchRatio - 1) > 0.001
          ? currentSwapSetup.beatOffsets[stemType] !== undefined
            ? `Tempo matched · pitch preserved · ${alignmentDescription}`
            : "Tempo matched · pitch preserved · beat alignment unavailable"
        : lowBeatConfidence
          ? activeTempoStretchRatio !== undefined
            ? "Native tempo · beat alignment unavailable"
            : "Beat sync unavailable · analysis confidence is low"
        : activeTempoStretchRatio !== undefined
          ? currentSwapSetup.beatOffsets[stemType] !== undefined
            ? `Native tempo · ${alignmentDescription}`
            : "Native tempo · beat alignment unavailable"
        : selectedDonorBpm !== null
            ? `Native tempo · ${Math.round(selectedDonorBpm)} BPM`
            : "Tempo unavailable · native tempo";
    const keyMatchStatus = currentSwapSetup.keyMatchStatuses[stemType];
    const statusWithKey = tempoStatus === null ? null
      : keyMatchStatus ? `${tempoStatus} · ${keyMatchStatus}` : tempoStatus;
    const manualTempoUsed = recipientTempo.corrected || selectedDonorTempo?.corrected === true;
    const currentVocalHealth = recipientVocalHealth?.sessionTrackId === currentItem.id
      ? recipientVocalHealth.check
      : null;
    const vocalHealthMessage = currentVocalHealth === null
      ? "Clean vocal removal is unverified; source voice may remain in other stems."
      : recipientVocalLayerEnergyMessage(currentVocalHealth);
    const swapStatus = statusWithKey === null ? null
      : [
        manualTempoUsed ? `${statusWithKey} · manual BPM correction` : statusWithKey,
        stemType === "vocals" ? "vocal leakage unverified" : null,
      ].filter((part): part is string => part !== null).join(" · ");
    return (
      <LiveStemSwapPicker
        stemType={stemType}
        currentTrackId={currentItem.track.id}
        currentTrackTitle={currentItem.track.title}
        currentBpm={recipientTempo.bpm}
        mixMasterBpm={currentSwapSetup.tempoMasterBpm}
        currentAutomaticBpm={recipientTempo.automaticBpm}
        currentTempoCorrected={recipientTempo.corrected}
        currentBpmConfidence={recipientTempo.confidence}
        currentBeatConfidence={currentSwapSetup.sectionClock.beatConfidence}
        currentKey={currentSwapSetup.fullBedDonorTrackId !== null
          ? currentSwapSetup.keyReferenceKey
          : currentSwapSetup.hasInstrumentalSwap ? null : currentItem.analysis?.musicalKey ?? null}
        currentKeyConfidence={currentSwapSetup.fullBedDonorTrackId !== null
          ? currentSwapSetup.keyReferenceConfidence
          : currentSwapSetup.hasInstrumentalSwap ? null : currentItem.analysis?.keyConfidence ?? null}
        currentPositionSeconds={positions[activeDeck]}
        currentPlaying={playingByDeck[activeDeck]}
        selectionDeferred={startingByDeck[activeDeck]||decksRef.current[activeDeck]?.transport.nativePcmStatus==="preparing"}
        canChooseNow={()=>readChoiceAuthority()!==null}
        beginChoice={beginPickerChoice}
        sessionPlaybackRate={normalizeSessionPlaybackRate(playbackRate * currentSwapSetup.tempoMasterRate)}
        candidates={candidates}
        preparationCandidates={preparationCandidates}
        preparingTrackIds={preparingSeparationTrackIds}
        selectedDonorId={swap?.toTrackId ?? null}
        selectedDonorTitle={selectedDonorTitle}
        pendingDonorTitle={pendingSwap?.donorTitle ?? null}
        warmingDonorId={warmingLiveSwap?.sessionTrackId === currentItem.id && warmingLiveSwap.stemType === stemType
          ? warmingLiveSwap.donorId
          : null}
        swapStatus={swapStatus}
        vocalHealthMessage={stemType === "vocals" ? vocalHealthMessage : null}
        isOpen={openSwapStem === stemType}
        pending={pendingSwap !== undefined}
        busy={savingSwapKeys.has(`${currentItem.id}:${stemType}`)}
        onToggle={() => {
          fitPassageRequestRef.current++;
          setLaterInstrumentFit(null);
          vocalChoiceRef.current++;
          if (openSwapStem !== stemType && stemType === "vocals") {
            // A shared rest can be shorter than decode + time stretching.
            // Warm at most one measured, short session vocal. Recheck the
            // current clock and all matching evidence at selection time.
            const deck = decksRef.current[activeDeck];
            const source = currentItem.stems.find((s) => s.stemType === "vocals");
            const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
            if (!saveData && deck?.itemId === currentItem.id && deck.transport.playing && source && currentItem.analysis
              && !activeVocalSwap && fitAvailable) {
              const now = deck.transport.currentPosition() * 1000;
              const host = strictSectionAnalysis(currentItem.analysis);
              for (const donor of donors) {
                const voice = donor.stems.find((s) => s.stemType === "vocals");
                const guest = strictSectionAnalysis(donor.analysis);
                if (!voice || !guest || !voice.durationSeconds || voice.durationSeconds > 180) continue;
                const { tempo, ratio } = passageTempo(donor);
                if (ratio === null) continue;
                const native = ratio === 1 && !currentSwapSetup.hasInstrumentalSwap && donor.mixCorrectionAssetId
                  && [0, 1500, 3000, 4500, 6000].some((ahead) =>
                    matchUpcomingVocalEntry(host, guest, now + ahead, voice.durationSeconds * 1000));
                if (!native && !findLivePassages(host, guest, recipientTempo, tempo, "vocals", now, ratio, shifts, backing, false, currentAudioMix)
                  .some((m) => m.entryMs - now > 800)) continue;
                void deck.preloadStem(source.id, liveStemAssetId(voice.id), ratio, undefined, !native && shifts.length > 1).catch(() => undefined);
                break;
              }
            }
            setRecipientVocalHealth({
              sessionTrackId: currentItem.id,
              check: checkRecipientVocalLayer(currentItem, activeDeck),
            });
          }
          setOpenSwapStem((current) => current === stemType ? null : stemType);
        }}
        onClose={() => {
          vocalChoiceRef.current++;
          fitPassageRequestRef.current++;
          setOpenSwapStem(null);
        }}
        onWarm={(donorId) => {
          const tempo = candidates.find((candidate) => candidate.id === donorId);
          const donor = donors.find((item) => item.track.id === donorId);
          if (donor) {
            void warmLiveSwap(stemType, {
              id: donor.track.id,
              stems: donor.stems,
              bpm: tempo?.bpm ?? donor.analysis?.bpm ?? null,
              bpmConfidence: tempo?.bpmConfidence ?? donor.analysis?.bpmConfidence ?? null,
              beatConfidence: donor.analysis?.beatConfidence ?? null,
              analysis: donor.analysis,
            });
            return;
          }
          const source = libraryDonors.find((item) => item.id === donorId);
          if (source) void warmLiveSwap(stemType, {
            id: source.id,
            bpm: tempo?.bpm ?? source.analysis?.bpm ?? null,
            bpmConfidence: tempo?.bpmConfidence ?? source.analysis?.bpmConfidence ?? null,
            beatConfidence: source.analysis?.beatConfidence ?? null,
            analysis: source.analysis,
          });
        }}
        onFitPassage={fitAvailable ? fitPassage : undefined}
        suggestedFitCue={laterInstrumentFit && fitAvailable && openSwapStem === stemType
          && !playingByDeck[activeDeck] && currentItem.id === laterInstrumentFit.trackId
          && stemType === laterInstrumentFit.stemType
          && Math.abs(positions[activeDeck] * 1000 - laterInstrumentFit.fromMs) <= 30
          ? {
            label: formatClock(laterInstrumentFit.cueMs / 1000),
            donorId: laterInstrumentFit.donorId,
            go: () => void fitPassage(laterInstrumentFit.donorId, laterInstrumentFit.alternative, false, false, laterInstrumentFit),
          } : undefined}
        onFitSameVocalPitch={fitAvailable && stemType === "vocals" && swap?.passageShift != null
          && swap.donorEntryOffsetMs != null && shifts.length > 1
          ? donorId => fitPassage(donorId, false, false, true) : undefined}
        instrumentalFitWarmup={instrumentalWarmupDonor
          ? { donorId: instrumentalWarmupDonor.track.id, prepare: prepareInstrumentalFit }
          : undefined}
        passageDonors={candidates.map((candidate) => candidate.id)}
        onPrefetch={(donorId) => prefetchLiveSwapAsset(stemType, donorId)}
        onGetEntryCandidates={getEntryCandidates}
        onResolvePreviewAsset={resolveLiveSwapPreviewAsset}
        onPauseForEntryReview={() => decksRef.current[activeDeck]?.transport.pause()}
        onChoose={async (donorId, donorEntryOffsetMs = null, entryCandidate) => {
          const authority=beginPickerChoice();
          if(!authority)return rejectStalePickerChoice();
          const choice = ++vocalChoiceRef.current;
          let selectedEntryCandidate = entryCandidate;
          if (stemType === "vocals" && donorEntryOffsetMs === null && selectedEntryCandidate === undefined) {
            const review = await getEntryCandidates(donorId);
            if(!authority())return rejectStalePickerChoice();
            if (choice !== vocalChoiceRef.current) return false;
            const topCandidate = review.candidates[0];
            selectedEntryCandidate = (topCandidate
              ? liveStemAutomaticEntryChoice(
                review.candidates,
                decksRef.current[activeDeck]?.transport.currentPosition()
                  ?? decksRef.current[activeDeck]?.transport.position
                  ?? positions[activeDeck],
                topCandidate.stretchRatio,
              )
              : null) ?? undefined;
            if (!selectedEntryCandidate) {
              donorEntryOffsetMs = await upcomingVocalEntry(donorId);
              if(!authority())return rejectStalePickerChoice();
              if (choice !== vocalChoiceRef.current) return false;
            }
            if (!selectedEntryCandidate && donorEntryOffsetMs === null) {
              setStatus("No source-verified vocal entry match is available at this playhead. The current vocal stays active; compare measured windows or choose a manual start.");
              return false;
            }
          }
          if (selectedEntryCandidate) {
            const candidateTempo = candidates.find((candidate) => candidate.id === donorId);
            const donorAnalysis = donors.find((item) => item.track.id === donorId)?.analysis
              ?? libraryDonors.find((item) => item.id === donorId)?.analysis
              ?? (candidateTempo ? {
                bpm: candidateTempo.bpm,
                bpmConfidence: candidateTempo.bpmConfidence,
                beatConfidence: candidateTempo.beatConfidence,
              } : null);
            const selectedDonorTempo = tempoForTrack(donorId, donorAnalysis, manualTempoCorrections);
            const ratio = liveStemTempoStretchRatio(recipientTempo.bpm, selectedDonorTempo.bpm, {
              vocalPulseGrids: vocalPulseGrids(stemType, recipientTempo, selectedDonorTempo),
              recipientBpmConfidence: recipientTempo.confidence,
              donorBpmConfidence: selectedDonorTempo.confidence,
              recipientBeatConfidence: currentSwapSetup.sectionClock.beatConfidence,
              donorBeatConfidence: donorAnalysis?.beatConfidence,
            }) ?? 1;
            const exactEntryMs = liveStemCandidateDonorEntryMs(
              selectedEntryCandidate,
              decksRef.current[activeDeck]?.transport.currentPosition()
                ?? decksRef.current[activeDeck]?.transport.position
                ?? positions[activeDeck],
              ratio,
            );
            if (exactEntryMs === null) {
              setStatus("The reviewed entry window expired or its tempo changed. Refresh alternatives before applying.");
              return false;
            }
            donorEntryOffsetMs = exactEntryMs;
          }
          if(!authority())return rejectStalePickerChoice();
          if (stemType === "vocals") {
            setRecipientVocalHealth({
              sessionTrackId: currentItem.id,
              check: checkRecipientVocalLayer(currentItem, activeDeck),
            });
          }
          const tempo = candidates.find((candidate) => candidate.id === donorId);
          const donor = donors.find((item) => item.track.id === donorId);
          if (donor) {
            void requestSwap(stemType, {
              id: donor.track.id,
              title: donor.track.title,
              stems: donor.stems,
              bpm: tempo?.bpm ?? donor.analysis?.bpm ?? null,
              bpmConfidence: tempo?.bpmConfidence ?? donor.analysis?.bpmConfidence ?? null,
              beatConfidence: donor.analysis?.beatConfidence ?? null,
              analysis: donor.analysis,
            }, donorEntryOffsetMs);
            return true;
          }
          const source = libraryDonors.find((item) => item.id === donorId);
          if (source) {
            void requestSwap(stemType, {
              id: source.id,
              title: source.title,
              bpm: tempo?.bpm ?? source.analysis?.bpm ?? null,
              bpmConfidence: tempo?.bpmConfidence ?? source.analysis?.bpmConfidence ?? null,
              beatConfidence: source.analysis?.beatConfidence ?? null,
              analysis: source.analysis,
            }, donorEntryOffsetMs);
            return true;
          }
          return false;
        }}
        onTempoCorrection={correctTrackTempo}
        selectedDonorDurationSeconds={selectedDonorDurationSeconds}
        selectedDonorEntryOffsetMs={swap?.donorEntryOffsetMs ?? null}
        selectedDonorSections={selectedDonorAnalysis?.sections ?? null}
        selectedDonorVocalActivityStartsMs={selectedDonorAnalysis?.vocalActivityStartsMs ?? null}
        selectedDonorVoicedPhraseStartsMs={selectedDonorAnalysis?.voicedPhraseStartsMs ?? null}
        onApplyDonorEntryOffset={(offsetMs) => {
          if (stemType !== "vocals" || selectedDonorSwapChoice === null) return;
          const authority=beginPickerChoice();
          if(!authority||!authority()){rejectStalePickerChoice();return;}
          void requestSwap(stemType, selectedDonorSwapChoice, offsetMs);
        }}
        onPrepare={(trackId) => { void startSessionTrackSeparation(trackId); }}
        onRestore={() => {
          if (swap) void revertSwap(swap.id);
        }}
      />
    );
  };

  const saveComparison = async (preview: LeadPreview) => {
    if (!currentItem || !pairTrack || !session || !preview.witness) throw new Error("Preview the verified lead again first.");
    const response = await fetch("/api/library/sessions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: (pairTrack.track.title + " leads · " + session.name).slice(0, 160),
        leadCopy: {
          sessionId: session.id, itemId: currentItem.id,
          swapIds: session.swaps.filter(s => s.sessionTrackId === currentItem.id && !cancelledSwapIds.has(s.id)).map(s => s.id),
          stemMix: currentEffective, keyMatchMode: keyMode, keyShifts: validKeyShifts,
          transition: {
            ...(transitions[currentItem.id] ?? currentItem.transition),
            leadClock: { trackId: pairTrack.track.id, start: preview.start, ...preview.groove.pin, witness: preview.witness },
          },
        },
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.session?.id) throw new Error(result.error ?? "Could not save B. A is unchanged.");
    return result.session.id as string;
  };

  const deckProps = (deckIndex: 0 | 1) => {
    const item = deckItems[deckIndex];
    const isActive = deckIndex === activeDeck;
    const swapSetup = isActive ? currentSwapSetup : nextSwapSetup;
    const liveSwapFailures = failedLiveSwaps.filter((failure) => failure.sessionTrackId === item?.id);
    const itemPerformanceSettings = item
      ? transitions[item.id]?.performance ?? item.transition.performance ?? defaultPerformance()
      : defaultPerformance();
    const itemMix = item ? effectiveMix(item, mixes[item.id] ?? item.stemMix) : {};
    return {
      deckIndex,
      outputGroup: `session:${session.id}`,
      audioAssetPool,
      verifiedOriginalClock,
      onVerifiedOriginalClock:updateVerifiedOriginalClock,
      item,
      active: isActive,
      savedBlend: isActive ? savedLead : null,
      parked: isActive && parkOriginal,
      startAt: isActive && savedLead
        ? Math.max(savedLead.start, Math.min(startAtFor(deckIndex), savedLead.groove.endMs / 1000))
        : startAtFor(deckIndex),
      swaps: swapSetup.swaps,
      passageStarts: Object.fromEntries((session?.swaps ?? [])
        .filter((s) => s.sessionTrackId === item?.id && s.passageShift != null)
        .map((s) => [s.stemType, s.atSeconds])),
      swapSelectionTimes: item !== null && session !== null
        ? Object.fromEntries(item.stems.flatMap((stem) => {
          const pending = pendingLiveSwapRef.current.get(swapMutationKey({
            sessionId: session.id,
            sessionTrackId: item.id,
            stemType: stem.stemType,
          }));
          const savedSwap = session.swaps.find((swap) =>
            swap.sessionTrackId === item.id && swap.stemType === stem.stemType,
          );
          return pending && savedSwap?.toTrackId === pending.retryDonor.id
            ? [[stem.stemType, pending.selectedAt]]
            : [];
        }))
        : {},
      tempoStretchRatios: swapSetup.tempoStretchRatios,
      beatOffsets: swapSetup.beatOffsets,
      donorBeatGrids: swapSetup.donorBeatGrids,
      keyCorrections: swapSetup.keyCorrections,
      fittedGains: swapSetup.fittedGains,
      tempoMasterRate: swapSetup.tempoMasterRate,
      tempoMasterBpm: isActive && savedLead ? savedLead.partnerBpm : swapSetup.tempoMasterBpm,
      tempoMasterConfidence: swapSetup.tempoMasterConfidence,
      rhythmClockBeatGridMs: swapSetup.rhythmClockBeatGridMs,
      rhythmClockBeatConfidence: swapSetup.rhythmClockBeatConfidence,
      rhythmClockDownbeatGridMs: swapSetup.rhythmClockDownbeatGridMs,
      rhythmClockDownbeatConfidence: swapSetup.rhythmClockDownbeatConfidence,
      tempoMasterStatus: swapSetup.tempoMasterStatus,
      keyMasterStatus: swapSetup.keyMasterStatus,
      masterLevel,
      autoPlay: item !== null && autoPlayId === item.id && (isActive || resumeAt?.itemId === item.id),
      onAutoPlayed: () => {
        setAutoPlayId(null);
        setResumeAt(null);
      },
      levels: item ? mixes[item.id] ?? {} : {},
      onLevel: item ? setLevel(item.id) : () => undefined,
      performanceSettings: itemPerformanceSettings,
      mixCorrectionEnabled: shouldEnableSessionMixCorrection({
        hasCorrectionAsset: item?.mixCorrectionAssetId != null,
        isolatedStem: itemPerformanceSettings.isolatedStem,
        temporaryIsolationActive: temporaryIsolation?.itemId === item?.id,
        levels: itemMix,
      }),
      playbackRate,
      onPlaybackRateChange: changePlaybackRate,
      pitchModesAvailable,
      pitchPreserving: isActive && savedLead ? true : pitchPreserving,
      pitchLockBusy,
      pitchLockMessage: isActive ? pitchLockMessage : null,
      onPitchPreservingChange: changePitchPreserving,
      keyShiftSemitones: item?.id === currentItem?.id
        ? currentSwapSetup.sourceKeyShiftSemitones ?? currentKeyShift
        : item?.id === nextItem?.id
          ? nextSwapSetup.sourceKeyShiftSemitones ?? nextKeyShift
          : savedKeyShiftFor(item, keyShiftByTrack),
      onKeyShiftFailure: reportKeyShiftFailure,
      onPerformanceAction: item ? actionForItem(item.id, deckIndex) : () => undefined,
      onSnapChange: item ? (snap: PerformanceSnap) => updateSnap(item, snap) : () => undefined,
      onInstantRestoreChange: item
        ? (enabled: boolean) => setPerformanceForItem(item, { instantRestore: enabled })
        : () => undefined,
      onHoldStart: item && isActive
        ? (stemType: string) => beginTemporaryIsolation(item.id, stemType)
        : () => undefined,
      onHoldEnd: endTemporaryIsolation,
      heldStem: item !== null && temporaryIsolation?.itemId === item.id ? temporaryIsolation.stemType : null,
      pendingPerformanceLabel: item && pendingPerformance?.itemId === item.id && pendingPerformance.deckIndex === deckIndex
        ? `${pendingPerformance.actions.length} change${pendingPerformance.actions.length === 1 ? "" : "s"} queued · next ${pendingPerformance.snap}`
        : null,
      onCancelPendingPerformance: () => cancelPendingPerformance("Pending stem changes cancelled."),
      performanceDisabled: phase !== "idle",
      onReset: () => { if (item) resetMix(item); },
      stemExtra: isActive ? swapExtra : undefined,
      openSwapPickerStem: openSwapStem,
      onOpenSwapPicker: isActive ? (stemType: string) => {
        if (stemType === "vocals" && item) {
          setRecipientVocalHealth({
            sessionTrackId: item.id,
            check: checkRecipientVocalLayer(item, deckIndex),
          });
        }
        setOpenSwapStem(stemType);
      } : undefined,
      onLiveLayerReady: isActive ? markLiveLayerReady : undefined,
      onLiveLayerFailed: isActive ? markLiveLayerFailed : undefined,
      liveSwapFailure: isActive && liveSwapFailures.length > 0
        ? liveSwapFailures.map((failure) => failure.message).join(" ")
        : null,
      onRetryLiveSwap: isActive && item !== null && liveSwapFailures.length > 0
        ? () => { void retryFailedLiveSwaps(item.id); }
        : undefined,
      onReturnToSource: isActive && item?.playback?.kind === "stems" && item.sourceAssetId !== null
        ? () => void returnToFullTrack(item.id)
        : undefined,
      onAttachOriginalAudio: isActive && item?.playback?.kind === "stems" && item.sourceAssetId === null
        ? (file: File) => void attachOriginalAudio(item.id, file)
        : undefined,
      attachingOriginalAudio: item !== null && restoringOriginalTrackId === item.id,
      onApi: handleDeckApi,
      onPlaying: handleDeckPlaying,
      onStarting: handleDeckStarting,
      onProgress: handleDeckProgress,
      onEnded: handleDeckEnded,
    };
  };

  const localRemoteStems = currentItem === null
    ? []
    : (() => {
        const levels = effectiveMix(currentItem, mixes[currentItem.id] ?? currentItem.stemMix);
        const performance = transitions[currentItem.id]?.performance
          ?? currentItem.transition.performance
          ?? defaultPerformance();
        return currentItem.stems.map((stem) => ({
          stemType: stem.stemType,
          level: Math.max(0, Math.min(2, levels[stem.stemType] ?? 1)),
          isolated: performance.isolatedStem === stem.stemType,
        }));
      })();

  const onLead = (seconds: number) => savedLead ? savedLead.groove.leadAt(seconds * 1000) / 1000 : seconds;
  const leadStart = savedLead ? onLead(savedLead.start) : 0;
  const leadEnd = savedLead ? onLead(savedLead.groove.endMs / 1000) : duration;
  const seekLead = (seconds: number) => seekCurrent(savedLead ? savedLead.groove.mixAt(seconds * 1000) / 1000 : seconds);
  const saveLabel =
    saveState === "error" || mixSaveError ? "Not saved" : saveState === "saving" ? "Saving…" : "Saved";
  const compactStemItem = (variant === "compact" || expandedPlayer) && currentItem?.playback?.kind === "stems"
    ? currentItem
    : null;
  const compactPerformance = compactStemItem === null
    ? defaultPerformance()
    : transitions[compactStemItem.id]?.performance
      ?? compactStemItem.transition.performance
      ?? defaultPerformance();
  const compactStemLevels: Record<string, number> = compactStemItem === null
    ? {}
    : effectiveMix(compactStemItem, mixes[compactStemItem.id] ?? compactStemItem.stemMix);
  const currentNativeClock = decksRef.current[activeDeck]?.transport;

  return (
    <section className={`wy-workspace wy-${variant}${expandedPlayer ? ` wy-reference-expanded${expandedControls ? " wy-reference-controls" : ""}` : ""}`} aria-label={`Listening · ${session.name}`} data-testid="listening-workspace">
      {(
        <button type="button" className="wy-player-expand" aria-expanded={expandedPlayer}
          data-testid="session-expand-player" onClick={() => setExpandedPlayer(value => !value)}>
          {expandedPlayer ? "Collapse player" : "Expand player"}
        </button>
      )}
      {expandedPlayer && (
        <div className="wy-live-reference" aria-label="Expanded player">
          <div className="wy-live-source wy-live-source-a">
            <span>Current source</span><strong>{currentItem?.track.title ?? "Nothing loaded"}</strong>
            <small>{currentItem?.track.artist ?? ""}</small>
          </div>
          {compactStemItem ? (
            <div className="wy-live-disc-grid" role="group" aria-label="Expanded stem isolation">
              {["vocals", "bass", "other", "drums", "guitar", "piano"].filter(role => compactStemItem.stems.some(stem => stem.stemType === role)).map(role => {
                const selected = compactPerformance.isolatedStem === role;
                const donorId = activeSwaps[role];
                const swap = session.swaps.find(item => item.sessionTrackId === compactStemItem.id
                  && item.stemType === role && item.toStemAssetId === donorId && !cancelledSwapIds.has(item.id));
                const pending = pendingSwaps.find(item => item.sessionTrackId === compactStemItem.id && item.stemType === role);
                const failed = failedLiveSwaps.some(item => item.sessionTrackId === compactStemItem.id && item.stemType === role);
                const source = donorId
                  ? session.tracks.find(item => item.stems.some(stem => stem.id === donorId))?.track.title
                    ?? library.find(item => item.id === swap?.toTrackId)?.title
                    ?? swap?.donorTrack?.title ?? "Selected donor"
                  : compactStemItem.track.title;
                const name = role === "other" ? "Instruments" : role;
                return <div key={role} className={`wy-live-cell wy-live-${role}`}>
                  <button type="button" className="wy-live-disc"
                    aria-label={`Isolate ${name} in expanded player`}
                    aria-pressed={selected} disabled={phase !== "idle"}
                    data-testid={`expanded-isolate-${role}`}
                    onClick={() => requestPerformance(compactStemItem.id, activeDeck, selected ? { kind: "restore" } : { kind: "isolate", stem: role })}>
                    <strong>{name}</strong>
                    <small title={source}>{source}</small>
                    <span>{failed ? "Switch failed" : pending ? "Switch pending" : selected ? "Isolated" : "Isolate"}</span>
                  </button>
                  <button type="button" className="wy-live-source-choice"
                    aria-label={`Choose ${name} source`} aria-expanded={openSwapStem === role && expandedControls}
                    aria-controls={`live-swap-picker-${role}`} data-testid={`expanded-source-${role}`}
                    disabled={phase !== "idle" || !!leadProblem}
                    onClick={() => {
                      setExpandedControls(true);
                      deckProps(activeDeck).onOpenSwapPicker?.(role);
                      // Focus the one existing picker, not a second copy.
                      requestAnimationFrame(() => {
                        const picker = document.getElementById(`live-swap-picker-${role}`);
                        picker?.scrollIntoView({ block: "center", behavior: "auto" });
                        picker?.focus({ preventScroll: true });
                      });
                    }}>Change</button>
                </div>;
              })}
              <button className="wy-live-all" type="button" data-testid="expanded-restore-stems" disabled={phase !== "idle"}
                onClick={() => requestPerformance(compactStemItem.id, activeDeck, { kind: "restore" })}>All stems</button>
            </div>
          ) : <div className="wy-live-full-track">Full track</div>}
          <div className="wy-live-source wy-live-source-b">
            <span>{savedLead ? "Blend lead" : "Next source"}</span>
            <strong>{(savedLead ? pairTrack : nextItem)?.track.title ?? "No next track"}</strong>
            <small>{(savedLead ? pairTrack : nextItem)?.track.artist ?? ""}</small>
          </div>
        </div>
      )}
      {expandedPlayer && transition !== null && (
        <div className="wy-live-transition-bar" role="group" aria-label="Queue transition">
          <span className="wy-live-transition-label">Transition</span>
          <div className="wy-live-transition-presets" role="group" aria-label="Crossfade length">
            {([
              { id: "cut", label: "Cut", detail: "0s", seconds: 0 },
              { id: "balanced", label: "Balanced", detail: "6s", seconds: 6 },
              { id: "short", label: "Short", detail: "2s", seconds: 2 },
            ] as const).map(preset => (
              <button type="button" key={preset.id} data-testid={`expanded-transition-${preset.id}`}
                aria-pressed={transition.mode === "manual" && transition.crossfadeSeconds === preset.seconds}
                title={`Queue transition: ${preset.seconds === 0 ? "cut" : preset.seconds + "s crossfade"}; does not change currently playing audio.`}
                onClick={() => setTransition({ mode: "manual", crossfadeSeconds: preset.seconds })}>
                <strong>{preset.label}</strong><small>{preset.detail}</small>
              </button>
            ))}
          </div>
          <button type="button" className="wy-live-transition-auto" data-testid="expanded-auto-crossfade"
            aria-label="Auto-crossfade queued songs" aria-pressed={autoCrossfadeEnabled} onClick={() => setAutoCrossfadeEnabled(value => !value)}
            title="Automatically transition at the end of each queued song">
            {autoCrossfadeEnabled ? "Auto mix on" : "Full tracks"}
          </button>
          <small className="wy-live-transition-state" role="status">{phase === "fading"
            ? "Current transition keeps its starting settings."
            : transition.mode !== "manual" ? `${transition.mode === "beat" ? "Beat" : "Bar"}-aligned · ${transition.crossfadeSeconds}s`
              : ![0, 2, 6].includes(transition.crossfadeSeconds) ? `Custom · ${transition.crossfadeSeconds}s` : "Applies to the next transition"}</small>
        </div>
      )}
      {expandedPlayer && (
        <button type="button" className="wy-player-expand wy-player-controls-toggle" aria-expanded={expandedControls}
          data-testid="session-expanded-controls" onClick={() => setExpandedControls(value => !value)}>
          {expandedControls ? "Hide mixer controls" : "Mixer controls"}
        </button>
      )}
      <div className="wy-transport" role="group" aria-label="Transport">
        <div className="wy-now">
          <span className="eyebrow">{phase === "fading" ? "Mixing" : playing ? "Playing" : "Paused"} · {session.name}</span>
          <b>{savedLead ? pairTrack?.track.title : currentItem?.track.title ?? "Nothing loaded"}</b>
          <small>
            {savedLead ? "Blended with " + currentItem?.track.title : currentItem?.track.artist || (currentItem ? "Unknown artist" : "")}
            {!savedLead && nextItem ? ` · next: ${nextItem.track.title}` : ""}
          </small>
          {variant === "full" && onClose && (
            <button
              type="button"
              className="button secondary"
              data-testid="close-live-session"
              title="Close the live mixer; your saved session remains available."
              onClick={onClose}
            >
              Close live session
            </button>
          )}
        </div>
        <div className="wy-buttons">
          <button type="button" className="wy-icon" aria-label="Previous track" disabled={previousItem === null} onClick={() => previousItem && jumpTo(previousItem.id, playing)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
          </button>
          <button type="button" className="wy-play" aria-label={startingByDeck[activeDeck] ? "Cancel playback start" : playing ? "Pause" : "Play"} aria-pressed={playing} aria-busy={startingByDeck[activeDeck]} disabled={currentItem === null || !!leadProblem} onClick={() => void togglePlay()} data-testid="session-play">
            {playing ? (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>
            )}
          </button>
          {expandedPlayer && <button type="button" className="wy-icon" data-testid="expanded-skip-next"
            aria-label="Next track" disabled={nextItem === null || phase !== "idle"}
            title="Skip directly to the next track"
            onClick={() => nextItem && jumpTo(nextItem.id, playing)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
          </button>}
          {phase === "fading" ? (
            <button type="button" className="wy-mixbtn" onClick={finishTransition}>Finish</button>
          ) : (
            <button type="button" className="wy-mixbtn" disabled={nextItem === null} onClick={() => void beginTransition()} data-testid="session-transition" title={nextItem ? `Mix into “${nextItem.track.title}”` : "No next track"}>
              Mix next
            </button>
          )}
        </div>
        <div className="wy-seek">
          <span>{formatClock(Math.max(leadStart, Math.min(onLead(position), leadEnd)))}</span>
          <input type="range" aria-label="Seek current track" min={leadStart} max={Math.max(leadEnd, 1)} step={savedLead ? "any" : 0.5} value={Math.max(leadStart, Math.min(onLead(position), leadEnd))} disabled={currentItem === null} onChange={(event) => seekLead(Number(event.target.value))} onKeyDown={(event) => {
            if (event.key === "Home" || event.key === "End") {
              event.preventDefault();
              seekLead(event.key === "Home" ? leadStart : leadEnd);
            }
          }} />
          <span>{formatClock(leadEnd)}</span>
        </div>
        <div className="wy-master">
          <span>Master</span>
          <div className="wy-master-volume">
            {expandedPlayer && <button type="button" className="wy-icon wy-master-mute" data-testid="expanded-master-mute"
              aria-label="Mute master" aria-pressed={masterLevel === 0}
              title={masterLevel === 0 ? "Restore previous master volume" : "Mute master"}
              onClick={() => setMasterLevel(masterLevel === 0 ? lastNonzeroMasterRef.current : 0)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z" />
                {masterLevel === 0 ? <path d="m16 9 5 6m0-6-5 6" stroke="currentColor" strokeWidth="1.8" fill="none" />
                  : <path d="M16 8a6 6 0 0 1 0 8m2-10a9 9 0 0 1 0 12" stroke="currentColor" strokeWidth="1.8" fill="none" />}</svg>
            </button>}
            <input type="range" aria-label="Master volume" min={0} max={1} step={0.01} value={masterLevel} onChange={(event) => setMasterLevel(Number(event.target.value))} />
          </div>
        </div>
        {currentItem?.mixCorrectionAssetId && currentNativeClock && currentNativeClock.nativePcmStatus !== "idle" && (
          <span role="status" data-testid="session-native-pcm-clock" data-clock={currentNativeClock.nativePcmStatus} title={currentNativeClock.nativePcmNotice ?? undefined}>
            {currentNativeClock.nativePcmStatus === "shared" ? "Shared stem clock" : currentNativeClock.nativePcmStatus === "preparing" ? "Preparing stem clock" : "Source correction off"}
          </span>
        )}
        <span data-testid="session-peak-protection" title="Combined stereo output has a 0.98 sample-peak ceiling and 5 ms lookahead. Saved stem levels are unchanged.">
          Peak protection on
        </span>
        <button
          type="button"
          className={`wy-save ${saveLabel === "Not saved" ? "bad" : ""}`}
          onClick={() => { setMixSaveError(false); lastSentRef.current = {}; void saveQueueRef.current?.flush(true); void persistState(); }}
          title={saveLabel === "Not saved" ? "Saving failed — click to retry" : "Position and mixes are saved to this session"}
          data-testid="status-save"
        >
          {saveLabel === "Not saved" ? "Not saved · retry" : saveLabel}
        </button>
        <LocalSessionPairing
          key={session.id}
          snapshot={{
            sessionName: session.name.slice(0, 120),
            trackId: currentItem?.id ?? null,
            title: currentItem?.track.title.slice(0, 120) ?? "",
            artist: currentItem?.track.artist.slice(0, 80) ?? "",
            nextTitle: nextItem?.track.title.slice(0, 120) ?? null,
            previousTitle: previousItem?.track.title.slice(0, 120) ?? null,
            queue: session.tracks.slice(
              Math.max(0, currentIndex - 1),
              Math.min(session.tracks.length, currentIndex + 9),
            ).map((item) => ({
              id: item.id,
              title: item.track.title.slice(0, 120),
              artist: item.track.artist.slice(0, 80),
              durationSeconds: item.track.durationSeconds,
            })),
            stems: localRemoteStems,
            positionSeconds: position,
            durationSeconds: duration,
            playing,
          }}
          onCommand={handleLocalRemoteCommand}
        />
        {variant === "compact" && (
          <Link className="wy-open" href={`/waveyard/session/${session.id}`}>Open mixer</Link>
        )}
      </div>
      {leadProblem && <p role="alert">{leadProblem} This copy is paused. Refit or restore the affected part.</p>}
      {savedLead && pairTrack && currentItem && (
        <section className="wy-ab" aria-label="Saved blend" data-testid="saved-lead">
          <div><small>Lead · Pitch locked</small><strong>{pairTrack.track.title}</strong></div>
          <ul>{["vocals", "drums", "bass", "other"].map(role => <li key={role}>
            {role === "other" ? "Instruments" : role} <strong>{activeSwaps[role] ? pairTrack.track.title : currentItem.track.title}</strong>
          </li>)}</ul>
          <small>{savedLead.groove.limit} · {leadTime(leadEnd)}</small>
          <button type="button" className="button secondary" data-testid="restart-lead"
            onClick={() => seekCurrent(savedLead.start)}>Back to blend start</button>
        </section>
      )}
      {variant === "full" && !savedClock && pairTrack && currentItem && (
        <LeadComparison
          key={JSON.stringify([currentItem.id, pairTrack.id, session.swaps.map(s => s.id)])}
          original={currentItem.track.title} partner={pairTrack.track.title}
          disabled={playing || startingByDeck.some(Boolean) || phase !== "idle" || playingByDeck[standbyDeckIndex]}
          parts={["vocals", "drums", "bass", "other"].map(role => ({
            name: role === "other" ? "Instruments" : role[0]!.toUpperCase() + role.slice(1),
            fromPartner: pairTrack.stems.some(s => s.id === activeSwaps[role]),
          }))}
          plan={planComparison} save={saveComparison} onPark={setParkOriginal}
          onChoosePart={role => setOpenSwapStem(role)}
          earlierCue={session.swaps.filter(s => s.sessionTrackId === currentItem.id)
            .reduce((earliest, s) => Math.min(earliest, s.atSeconds), currentItem.track.durationSeconds)}
          renderDeck={preview => (
            <SessionDeck {...deckProps(activeDeck)} preview={preview} parked={false}
              startAt={preview.start} playbackRate={preview.speed} autoPlay={false} pitchPreserving={true}
              onApi={ignorePreviewEvent} onProgress={ignorePreviewEvent} onPlaying={ignorePreviewEvent}
              onStarting={ignorePreviewEvent} onEnded={ignorePreviewEvent}
              onLiveLayerReady={undefined} onLiveLayerFailed={undefined} onKeyShiftFailure={ignorePreviewEvent}
            />
          )}
        />
      )}
      {compactStemItem !== null && compactStemItem.stems.length > 0 && (
        <section className="wy-compact-stems" aria-label="Compact stem controls" data-testid="compact-stem-controls">
          {compactStemItem.sourceAssetId === null && (
            <p role="status" data-testid={`compact-full-track-unavailable-${compactStemItem.id}`}>
              Original audio unavailable · stem playback and controls remain available
            </p>
          )}
          <div className="wy-compact-stem-levels" role="group" aria-label="Stem volume controls">
            {compactStemItem.stems.map((stem) => {
              const level = Math.max(0, Math.min(2, compactStemLevels[stem.stemType] ?? 1));
              return (
                <label key={stem.id} className="wy-compact-stem-level">
                  <span>{stem.stemType}</span>
                  <output data-testid={`compact-level-value-${stem.stemType}`}>{level.toFixed(2)}</output>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.01}
                    value={level}
                    aria-label={`${stem.stemType} volume`}
                    aria-valuetext={`${Math.round(level * 100)} percent`}
                    data-testid={`compact-level-${stem.stemType}`}
                    disabled={phase !== "idle"}
                    onChange={(event) => setLevel(compactStemItem.id)(stem.stemType, Number(event.currentTarget.value))}
                  />
                </label>
              );
            })}
          </div>
          <div className="wy-compact-stem-actions" role="group" aria-label="Quick stem isolation">
            {compactStemItem.stems.map((stem) => (
              <button
                key={stem.id}
                type="button"
                aria-label={`Isolate ${stem.stemType}`}
                aria-pressed={compactPerformance.isolatedStem === stem.stemType}
                data-testid={`compact-isolate-${stem.stemType}`}
                disabled={phase !== "idle"}
                onClick={() => requestPerformance(compactStemItem.id, activeDeck, { kind: "isolate", stem: stem.stemType })}
              >
                {stem.stemType}
              </button>
            ))}
            <button
              type="button"
              aria-label="Restore all stems"
              data-testid="compact-restore-stems"
              disabled={phase !== "idle"}
              onClick={() => requestPerformance(compactStemItem.id, activeDeck, { kind: "restore" })}
            >
              Restore
            </button>
          </div>
        </section>
      )}

      {pendingSwaps.map((pending) => (
        <p key={pending.swapId} className="sess-status wy-ready" role="status" data-testid={`live-swap-pending-${pending.stemType}`}>
          {pending.failed
            ? `${pending.stemType} switch failed; the previous audio continues. Its saved source still needs restoring. `
            : pending.cancelRequested && pending.savePending
            ? `Stopping ${pending.stemType} switch to “${pending.donorTitle}”; current playback continues. `
            : pending.savePending
            ? `Saving ${pending.stemType} source from “${pending.donorTitle}”; current playback continues. `
            : cancelledSwapIds.has(pending.swapId)
            ? `${pending.stemType} switch stopped; current playback continues. `
            : `Preparing ${pending.stemType} from “${pending.donorTitle}”; current playback continues. `}
          <button
            type="button"
            className="button tiny"
            aria-label={pending.cancelRequested && pending.savePending
              ? `Wait for cancellation of ${pending.stemType} switch`
              : pending.failed
                ? `Retry saving previous ${pending.stemType} source`
                : cancelledSwapIds.has(pending.swapId)
                  ? `Retry removing ${pending.stemType} switch`
                  : `Cancel ${pending.stemType} switch to ${pending.donorTitle}`}
            data-testid={`cancel-live-stem-swap-${pending.swapId}`}
            disabled={pending.cancelRequested || (
              savingSwapKeys.has(`${pending.sessionTrackId}:${pending.stemType}`) && !pending.savePending
            )}
            onClick={() => void revertSwap(pending.swapId, `${pending.stemType} switch cancelled; the previous audio continues.`)}
          >
            {pending.cancelRequested && pending.savePending
              ? "Stopping…"
              : pending.savePending
                ? "Cancel switch"
                : savingSwapKeys.has(`${pending.sessionTrackId}:${pending.stemType}`)
              ? "Saving…"
              : pending.failed
                ? "Retry saving previous source"
                : cancelledSwapIds.has(pending.swapId)
                  ? "Retry removing switch"
                  : "Cancel switch"}
          </button>
        </p>
      ))}

      <div className="wy-full-only">
        {currentItem !== null &&
          (currentSourceAvailability?.status === "source-only" ||
            currentSourceAvailability?.status === "not-started" ||
            currentSourceAvailability?.status === "failed" ||
            currentSourceAvailability?.status === "rejected") && (
            <p className="sess-status wy-ready" role="status" data-testid={`session-separation-action-${currentItem.id}`}>
              {currentSourceAvailability.status === "failed" || currentSourceAvailability.status === "rejected"
                ? `Separation failed for “${currentItem.track.title}”. Retry here; playback keeps going.`
                : `“${currentItem.track.title}” is playing as full audio. Separate it here to unlock live stems.`}{" "}
              <button
                type="button"
                className="button tiny"
                aria-label={`${currentSourceAvailability.status === "failed" || currentSourceAvailability.status === "rejected" ? "Retry" : "Start"} separation for ${currentItem.track.title}`}
                data-testid={`button-start-session-separation-${currentItem.id}`}
                disabled={preparingSeparationTrackIds.has(currentItem.track.id)}
                onClick={() => void startSessionTrackSeparation(currentItem.track.id)}
              >
                {preparingSeparationTrackIds.has(currentItem.track.id)
                  ? "Starting…"
                  : currentSourceAvailability.status === "failed" || currentSourceAvailability.status === "rejected"
                    ? "Retry separation"
                    : "Separate stems"}
              </button>
            </p>
          )}
        {sessionSeparationProgress.map(({ id, title, stage, progress }) => {
          const progressDetail = progress
            ? progress.phase && isMultiPassSeparationPhase(progress.phase)
              ? ` · ${progress.phase}`
              : ` · ${progress.percent}%${progress.phase ? ` · ${progress.phase}` : ""}`
            : "";
          const label = progress
            ? `${stage === "finalizing" || progress.percent === 100 ? "Finishing" : "Separating"}${progressDetail}`
            : "Separating";
          return (
            <p key={id} className="sess-status" role="status" data-testid={`session-separation-progress-${id}`}>
              {label} “{title}”. The full source keeps playing while the stems finish.
            </p>
          );
        })}
        {Object.values(stemsReady).map((item) => (
          <p key={item.id} className="sess-status wy-ready" role="status">
            Stems are ready for “{item.track.title}”. It keeps playing the full source until you switch.{" "}
            <button type="button" className="button tiny" onClick={() => switchToStems(item.id)} data-testid={`button-switch-stems-${item.id}`}>Switch to stems</button>
          </p>
        ))}
        {status !== null && (
          <p className="sess-status" role="status" data-testid="session-status">
            {status}
            {currentItem?.playback?.kind === "stems"
              && currentItem.sourceAssetId !== null
              && /full track could not (?:load|be prepared)/i.test(status)
              && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="button tiny"
                    data-testid={`button-retry-full-track-${currentItem.id}`}
                    onClick={() => void returnToFullTrack(currentItem.id)}
                  >
                    Retry full track
                  </button>
                </>
              )}
            {status.startsWith("No selected session entry can be opened in Studio.")
              && (
                <>
                  {" "}
                  <Link href="/waveyard" data-testid="link-studio-handoff-recovery">
                    Open Library to restore or separate audio
                  </Link>
                </>
              )}
          </p>
        )}
        {loadError !== null && <p className="sess-status" role="alert">{loadError}</p>}
        {handoff !== null && (
          <p className="sess-handoff" role="status">
            Studio arrangement created with {handoff.remixTrackCount} remix track{handoff.remixTrackCount === 1 ? "" : "s"}
            {handoff.preservedSwapCount
              ? ` · ${handoff.preservedSwapCount} live stem swap${handoff.preservedSwapCount === 1 ? "" : "s"} carried over`
              : ""}
            {handoff.appliedTransforms
              ? ` · tempo ${handoff.appliedTransforms.tempoBpm !== null
                ? `${handoff.appliedTransforms.tempoBpm.toFixed(2)} BPM (${handoff.appliedTransforms.tempoSyncedClipCount} clips adapted)`
                : "unchanged"}`
              : ""}
            {handoff.appliedTransforms?.key
              ? ` · ${handoff.appliedTransforms.key} bed reference (${handoff.appliedTransforms.keySyncedClipCount} vocal clips adapted)`
              : ""}
            {handoff.preservedTransitionCount
              ? ` · ${handoff.preservedTransitionCount} session crossfade${handoff.preservedTransitionCount === 1 ? "" : "s"} carried over`
              : ""}
            {handoff.appliedTransforms ? ` — ${handoff.appliedTransforms.note}` : ""}
            {handoff.transitionWarnings && handoff.transitionWarnings.length > 0
              ? ` — transition notes: ${handoff.transitionWarnings.map((item) => `${item.fromTitle} → ${item.toTitle}: ${item.reason}`).join("; ")}`
              : ""}
            {handoff.fullSourceCount
              ? ` · ${handoff.fullSourceCount} full-source session ${handoff.fullSourceCount === 1 ? "entry" : "entries"} (not separated)`
              : ""}
            {handoff.refused && handoff.refused.length > 0
              ? ` — not included: ${handoff.refused.map((item) => `${item.title} (${item.reason})`).join("; ")}.`
              : "."}{" "}
            <Link
              href={`/waveyard/projects/${handoff.projectId}?view=studio`}
              data-testid="link-open-studio"
            >
              Open in Studio
            </Link>
          </p>
        )}
        <fieldset className="sess-studio-picker" disabled={sendingToStudio}>
          <legend>Tracks to send to Studio</legend>
          <div className="sess-studio-picker-header">
            <span data-testid="studio-track-selection-count">
              {selectedStudioTrackIds.length} selected of {studioSelectableTrackIds.length} selectable {studioSelectableTrackIds.length === 1 ? "track" : "tracks"}
            </span>
            <div className="sess-studio-picker-actions">
              <button
                type="button"
                className="button tiny"
                disabled={currentItem === null || (
                  !getStudioTrackReadiness(currentItem, library).ready
                  && !getStudioTrackReadiness(currentItem, library).canUseFullSource
                )}
                onClick={() => {
                  if (currentItem === null) return;
                  setStudioTrackSelection({ sessionId: session.id, trackIds: [currentItem.id] });
                  setHandoff(null);
                  setStatus(null);
                }}
              >
                Current only
              </button>
              <button
                type="button"
                className="button tiny"
                disabled={selectedStudioTrackIds.length === 0}
                onClick={() => {
                  setStudioTrackSelection({ sessionId: session.id, trackIds: [] });
                  setHandoff(null);
                  setStatus(null);
                }}
              >
                Clear selection
              </button>
              <button
                type="button"
                className="button tiny"
                disabled={selectedStudioTrackIds.length === studioReadyTrackIds.length}
                onClick={() => {
                  setStudioTrackSelection({ sessionId: session.id, trackIds: studioReadyTrackIds });
                  setHandoff(null);
                  setStatus(null);
                }}
              >
                Select all ready
              </button>
            </div>
          </div>
          {session.tracks.some((item) => !getStudioTrackReadiness(item, library).ready) && (
            <p className="sess-status" data-testid="studio-unready-note">
              Separated stems are used when ready. Select a “full source available” entry to add its original audio as one Studio track, or{" "}
              <Link href="/waveyard">start or retry separation in the Library</Link>. Full-source entries require a separation job to have started.
            </p>
          )}
          <div className="sess-studio-picker-list">
            {session.tracks.map((item, index) => {
              const readiness = getStudioTrackReadiness(item, library);
              return (
                <label className="sess-studio-picker-option" key={item.id}>
                  <input
                    type="checkbox"
                    checked={selectedStudioTrackIds.includes(item.id)}
                    disabled={!readiness.ready && !readiness.canUseFullSource}
                    aria-label={`Include session entry ${index + 1}, ${item.track.title} by ${item.track.artist}, in Studio`}
                    aria-describedby={`studio-readiness-${item.id}`}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setStudioTrackSelection((previous) => {
                        const currentIds = previous?.sessionId === session.id
                            ? previous.trackIds.filter((id) => studioSelectableTrackIds.includes(id))
                          : studioReadyTrackIds;
                        return {
                          sessionId: session.id,
                          trackIds: checked
                            ? [...new Set([...currentIds, item.id])]
                            : currentIds.filter((id) => id !== item.id),
                        };
                      });
                      setHandoff(null);
                      setStatus(null);
                    }}
                  />
                  <span>
                    Entry {index + 1}: {item.track.title}
                    <small id={`studio-readiness-${item.id}`}>{item.track.artist} · {readiness.label}</small>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="wy-drawer-actions sess-studio-action">
          <button
            type="button"
            className="button secondary"
            onClick={sendToStudio}
            disabled={selectedStudioTrackIds.length === 0 || sendingToStudio}
            data-testid="session-handoff"
          >
            {sendingToStudio
              ? "Creating Studio arrangement…"
              : `Create Studio arrangement with ${selectedStudioTrackIds.length} ${selectedStudioTrackIds.length === 1 ? "track" : "tracks"}`}
          </button>
        </div>

        <div className="wy-decks">
          <SessionDeck {...deckProps(0)} />
          <div className="sess-transition wy-transition" style={{ order: 2 }} aria-label="Transition">
            <span className="eyebrow">Transition</span>
            {transition !== null && (
              <>
                <div className="sess-transition-row">
                  <label htmlFor="sess-mode">Mode</label>
                  <select id="sess-mode" value={transition.mode} onChange={(event) => setTransition({ mode: event.target.value as TransitionMode })}>
                    <option value="manual">Crossfade</option>
                    <option value="beat">Beat-aligned</option>
                    <option value="bar">Bar-aligned</option>
                  </select>
                </div>
                <div className="sess-transition-row">
                  <label htmlFor="sess-fade">Length</label>
                  <input id="sess-fade" type="range" min={0} max={15} step={0.5} value={transition.crossfadeSeconds} onChange={(event) => setTransition({ crossfadeSeconds: Number(event.target.value) })} />
                  <span>{transition.crossfadeSeconds === 0 ? "cut" : `${transition.crossfadeSeconds.toFixed(1)}s`}</span>
                </div>
                {phase === "fading" && (
                  <small className="sess-transition-note" data-testid="session-fade-change-note" role="status">
                    This fade keeps its starting settings. Changes save with this track.
                  </small>
                )}
                <label className="sess-keep-option" title="Uses the selected transition mode and length at the end of each song.">
                  <input
                    type="checkbox"
                    data-testid="session-auto-crossfade"
                    checked={autoCrossfadeEnabled}
                    onChange={(event) => setAutoCrossfadeEnabled(event.target.checked)}
                  />
                  Auto-crossfade queued songs
                </label>
                {currentItem !== null && currentItem.stems.length > 0 && (
                  <fieldset className="sess-keep">
                    <legend>Keep from current</legend>
                    {currentItem.stems.map((stem) => (
                      <label key={stem.id} className="sess-keep-option">
                        <input type="checkbox" checked={keepSet.has(stem.stemType)} onChange={() => toggleKeep(stem.stemType)} />
                        {stem.stemType}
                      </label>
                    ))}
                  </fieldset>
                )}
                {phase === "fading" && (
                  <button type="button" className="button secondary" onClick={cancelTransition}>Freeze</button>
                )}
              </>
            )}
            {compatibility !== null && (
              <div className="sess-compat" data-testid="session-compat">
                <p className={compatibility.evidence.tempo.level === "real"
                  ? compatibility.tempo.compatible ? "sess-compat-ok" : "sess-compat-bad"
                  : compatibility.evidence.tempo.level === "approximate" ? "sess-compat-uncertain" : "sess-compat-bad"}>
                  <b className={`sess-evidence sess-evidence-${compatibility.evidence.tempo.level}`}>Tempo · {compatibility.evidence.tempo.level.toUpperCase()}</b>{" "}
                  {compatibility.evidence.tempo.level === "real" ? compatibility.tempo.reason : compatibility.evidence.tempo.label}
                </p>
                <p className={compatibility.evidence.key.level === "real"
                  ? compatibility.key.compatible ? "sess-compat-ok" : "sess-compat-bad"
                  : "sess-compat-uncertain"}>
                  <b className={`sess-evidence sess-evidence-${compatibility.evidence.key.level}`}>Key · {compatibility.evidence.key.level.toUpperCase()}</b>{" "}
                  {compatibility.evidence.key.level === "real" ? compatibility.key.reason : compatibility.evidence.key.label}
                </p>
                {compatibility.alignment !== null && compatibility.evidence.alignment !== null && (
                  <p className={compatibility.evidence.alignment.level === "real"
                    ? compatibility.alignment.ok ? "sess-compat-ok" : "sess-compat-bad"
                    : compatibility.evidence.alignment.level === "approximate" ? "sess-compat-uncertain" : "sess-compat-bad"}>
                    <b className={`sess-evidence sess-evidence-${compatibility.evidence.alignment.level}`}>Alignment · {compatibility.evidence.alignment.level.toUpperCase()}</b> {compatibility.alignment.reason}
                  </p>
                )}
              </div>
            )}
            {currentItem !== null && (
              <SessionKeyMatchingControls
                mode={keyMode}
                leadKey={leadEffectiveKey}
                complementKey={nextKeyMatch.sourceKey}
                match={nextKeyMatch}
                hasComplement={nextItem !== null}
                supported={liveKeyMatchingAvailable}
                busy={keyMatchBusy}
                error={keyMatchError}
                onChange={(mode) => { void changeKeyMatchingMode(mode); }}
              />
            )}
            {currentItem !== null && (
              <CamelotWheel
                key={currentItem.id}
                currentTrackId={currentItem.id}
                currentEvidence={currentDiscoveryEvidence}
                currentTasteLabels={currentItem.track.labels??[]}
                tasteExcludedTrackIds={session.tracks.map(item=>item.track.id)}
                contextualDrumTexture={!!currentDrumTextureReference?.profile&&!!currentDrumTextureReference.identity.sourceId&&!!currentDrumTextureReference.identity.stemChecksumSha256&&!!currentDrumTextureReference.identity.separationJobId&&currentDrumTextureReference.identity.frames!==undefined}
                currentContext={{ leadLabel: discoveryLeadLabel, tempoLabel: tempoReferenceLabel, keyLabel: keyReferenceLabel, drumTextureTitle:currentDrumTextureReference?.profile?currentDrumTextureReference.title:null }}
                onMeasureDrumTexture={currentDrumTextureReference?.canMeasure&&!currentDrumTextureReference.profile?()=>measureDrumTexture(currentDrumTextureReference):undefined}
                onMeasureCandidateDrumTexture={measureDrumTexture}
                drumTextureBusyStemId={drumTextureBusy}
                candidateDrumTextureNotice={drumTextureNotice}
                measuringDrumTexture={drumTextureBusy!==null}
                drumTextureNotice={drumTextureNotice?.stemId===currentDrumTextureReference?.stemId?drumTextureNotice?.message:null}
                nextTrackId={nextItem?.id ?? null}
                nextEvidence={nextDiscoveryEvidence}
                tracks={discoveryTracks}
                libraryTracks={discoveryLibrary}
                disabled={phase === "fading"}
                keyMode={keyMode}
                keyCorrectionAvailable={liveKeyMatchingAvailable}
                onSetNext={setSessionTrackAsNext}
                onAddNext={setLibraryTrackAsNext}
              />
            )}
            <p className="wy-fine">Mute or isolate to lock a stem; hold to audition it briefly. Restore all returns every layer to full volume.</p>
          </div>
          <SessionDeck {...deckProps(1)} />
        </div>

        <details className="wy-drawer">
          <summary>Session order · {session.tracks.length}</summary>
          <p className="wy-fine">Playlist-only entries move between session-only slots. Saved queue entries stay in place.</p>
          <ol className="sess-queue-list">
            {session.tracks.map((item, index) => (
              <li key={item.id} className={`sess-queue-item${item.id === currentItem?.id ? " current" : ""}${item.id === nextItem?.id ? " next" : ""}`}>
                <button type="button" className="sess-queue-jump" onClick={() => jumpTo(item.id, playing)}>
                  <span className="sess-queue-pos">{index + 1}</span>
                  <span>
                    {item.track.title}
                    <small>{item.track.artist || "Unknown artist"}{item.id === currentItem?.id ? " · current" : item.id === nextItem?.id ? " · next" : ""}{item.queueItemId === null ? " · session only" : " · saved queue"}</small>
                  </span>
                </button>
                <span className="sess-queue-actions">
                  {item.id !== currentItem?.id && item.sourceAssetId !== null && stemsPlaybackTarget(item) !== null && (
                    <label className="sess-queue-mode">
                      <span>Playback</span>
                      <select
                        aria-label={`Playback mode for ${item.track.title}, entry ${index + 1}`}
                        data-testid={`session-playback-mode-${item.id}`}
                        value={item.playbackPreference ?? item.playback?.kind ?? "stems"}
                        disabled={phase === "fading" || modeSaves.has(`${session.id}:${item.id}`)}
                        aria-busy={modeSaves.has(`${session.id}:${item.id}`)}
                        onChange={(event) => void chooseUpcomingMode(item.id, event.target.value as "source" | "stems")}
                      >
                        <option value="source">Full track</option>
                        <option value="stems">Stems</option>
                      </select>
                    </label>
                  )}
                  <button type="button" className="button tiny" aria-label={`Move ${item.track.title} earlier`} disabled={movingTrack || !session.tracks.slice(0, index).some((entry) => item.queueItemId !== null || entry.queueItemId === null)} onClick={() => void moveTrack(item.id, -1)}>Up</button>
                  <button type="button" className="button tiny" aria-label={`Move ${item.track.title} later`} disabled={movingTrack || !session.tracks.slice(index + 1).some((entry) => item.queueItemId !== null || entry.queueItemId === null)} onClick={() => void moveTrack(item.id, 1)}>Down</button>
                  <button type="button" className="button tiny" aria-label={`Remove ${item.track.title}`} onClick={() => removeTrack(item.id)}>Remove</button>
                </span>
              </li>
            ))}
          </ol>
          <div className="sess-queue-add-row">
            <label htmlFor="sess-add" className="visually-hidden">Add a track to the end</label>
            <select id="sess-add" value={addTrackId} onChange={(event) => setAddTrackId(event.target.value)}>
              <option value="">Add to end…</option>
              {library.map((option) => (
                <option key={option.id} value={option.id}>{option.title} — {option.artist || "Unknown artist"}</option>
              ))}
            </select>
            <button type="button" className="button" onClick={addTrack} disabled={addTrackId === ""} data-testid="session-add-track">Add</button>
          </div>
          <div className="wy-drawer-actions">
            <Link className="button secondary" href="/waveyard/sessions">All sessions</Link>
          </div>
        </details>

        <details className="wy-drawer">
          <summary>Output and hardware</summary>
          <Stem2Panel />
        </details>
      </div>
    </section>
  );
}
