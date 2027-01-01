"use client";

import Link from "@/routing/Link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  hasReliableLiveStemTempoEvidence,
  hasReliableLiveStemBeatEvidence,
  isHalfDoubleTempoPair,
  keyCompatibilityEvidence,
  liveStemCandidateDonorEntryMs,
  liveStemTempoStretchRatio,
  nearestEntryEvidenceMs,
  normalizeManualTempoBpm,
  type LiveStemSectionAlignmentCandidate,
} from "@workspace/arena/lib/waveyard/library/session-logic";
import { displaySourceSectionLabel, type SourceSection } from "@workspace/arena/lib/waveyard/types/source-sections";

export interface LiveStemDonorOption {
  id: string;
  title: string;
  artist: string;
  bpm: number | null;
  bpmConfidence: number | null;
  automaticBpm: number | null;
  tempoCorrected: boolean;
  beatConfidence: number | null;
  musicalKey: string | null;
  keyConfidence: number | null;
  durationSeconds: number | null;
  collection: "session" | "library";
}

export interface LiveStemPreparationOption {
  id: string;
  title: string;
  artist: string;
  status: "source-only" | "not-started" | "processing" | "failed" | "rejected";
  progressLabel?: string;
}

export interface LiveStemEntryReviewEvidence {
  candidates: LiveStemSectionAlignmentCandidate[];
  donorStemDurationMs: number | null;
  suggestedManualEntryMs?: number | null;
  vocalActivityStartsMs: { startMs: number; confidence: number }[] | null;
  voicedPhraseStartsMs: { startMs: number; confidence: number }[] | null;
  vocalTimingNote?: string | null;
  sections: Pick<SourceSection, "sectionIndex" | "startMs" | "label" | "labelConfidence">[] | null;
}

interface LiveStemSwapPickerProps {
  stemType: string;
  currentTrackId: string;
  currentTrackTitle: string;
  currentBpm: number | null;
  mixMasterBpm: number | null;
  currentAutomaticBpm: number | null;
  currentTempoCorrected: boolean;
  currentBpmConfidence: number | null;
  currentBeatConfidence: number | null;
  currentKey: string | null;
  currentKeyConfidence: number | null;
  currentPositionSeconds: number;
  currentPlaying: boolean;
  selectionDeferred: boolean;
  canChooseNow: () => boolean;
  beginChoice: () => (() => boolean) | null;
  sessionPlaybackRate: number;
  candidates: LiveStemDonorOption[];
  preparationCandidates: LiveStemPreparationOption[];
  preparingTrackIds: ReadonlySet<string>;
  selectedDonorId: string | null;
  selectedDonorTitle: string | null;
  pendingDonorTitle: string | null;
  warmingDonorId: string | null;
  swapStatus: string | null;
  vocalHealthMessage: string | null;
  isOpen: boolean;
  pending: boolean;
  busy: boolean;
  onToggle: () => void;
  onClose: () => void;
  onFitPassage?: (donorId: string, alternative: boolean, searchLater?: boolean) => Promise<boolean>;
  onFitSameVocalPitch?: (donorId: string) => Promise<boolean>;
  instrumentalFitWarmup?: { donorId: string; prepare: (donorId: string) => boolean };
  passageDonors?: string[];
  suggestedFitCue?: { label: string; donorId: string; go: () => void };
  onChoose: (
    donorId: string,
    donorEntryOffsetMs?: number | null,
    candidate?: LiveStemSectionAlignmentCandidate,
  ) => boolean | void | Promise<boolean | void>;
  onPauseForEntryReview: () => void;
  onGetEntryCandidates: (donorId: string) => LiveStemEntryReviewEvidence | Promise<LiveStemEntryReviewEvidence>;
  onResolvePreviewAsset: (donorId: string, stemType: string) => Promise<string | null>;
  onWarm: (donorId: string) => void;
  onPrefetch: (donorId: string) => void;
  onPrepare: (trackId: string) => void;
  onTempoCorrection: (trackId: string, bpm: number | null) => void;
  selectedDonorDurationSeconds: number | null;
  selectedDonorEntryOffsetMs: number | null;
  selectedDonorSections: Pick<SourceSection, "sectionIndex" | "startMs" | "label" | "labelConfidence">[] | null;
  selectedDonorVocalActivityStartsMs: { startMs: number; confidence: number }[] | null;
  selectedDonorVoicedPhraseStartsMs: { startMs: number; confidence: number }[] | null;
  onApplyDonorEntryOffset: (offsetMs: number | null) => void;
  onRestore: () => void;
}

function TempoCorrectionControl({
  trackId,
  trackTitle,
  automaticBpm,
  correctedBpm,
  confidence,
  onApply,
}: {
  trackId: string;
  trackTitle: string;
  automaticBpm: number | null;
  correctedBpm: number | null;
  confidence: number | null;
  onApply: (trackId: string, bpm: number | null) => void;
}) {
  const [draft, setDraft] = useState(correctedBpm?.toString() ?? automaticBpm?.toString() ?? "");
  const uncertain = confidence === null || confidence < 0.5;
  const hasManualTempo = correctedBpm !== null;

  useEffect(() => {
    setDraft(correctedBpm?.toString() ?? automaticBpm?.toString() ?? "");
  }, [automaticBpm, correctedBpm]);

  const normalizedDraft = normalizeManualTempoBpm(draft);
  return (
    <details
      className="wy-tempo-correction"
      open={hasManualTempo}
      data-testid={`tempo-correction-${trackId}`}
    >
      <summary>
        {hasManualTempo
          ? `Manual BPM · ${correctedBpm} · edit`
          : `${trackTitle} · ${uncertain ? "tempo uncertain" : "correct BPM"}`}
      </summary>
      <div className="wy-tempo-correction-controls">
        <label>
          <span>{trackTitle} BPM</span>
          <input
            type="number"
            min="40"
            max="300"
            step="0.1"
            inputMode="decimal"
            value={draft}
            aria-label={`Confirmed tempo for ${trackTitle} in BPM`}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={normalizedDraft === null || (hasManualTempo && normalizedDraft === correctedBpm)}
          onClick={() => {
            if (normalizedDraft === null) return;
            setDraft(String(normalizedDraft));
            onApply(trackId, normalizedDraft);
          }}
        >
          Apply
        </button>
        {hasManualTempo && (
          <button
            type="button"
            onClick={() => {
              setDraft(automaticBpm?.toString() ?? "");
              onApply(trackId, null);
            }}
          >
            Use analysis
          </button>
        )}
        <small>
          {hasManualTempo
            ? "This local correction can enable tempo matching. Beat alignment still needs a confident analyzed grid."
            : automaticBpm === null
              ? "No BPM was measured. Enter a tempo from 40–300; beat alignment remains unavailable."
              : `Measured ${Math.round(automaticBpm)} BPM${uncertain ? " · low confidence" : ""}. A correction is local to this session and device.`}
        </small>
      </div>
    </details>
  );
}

function matchLabel(label: string, known: boolean, compatible: boolean) {
  if (!known) return `${label} unknown`;
  return compatible ? `${label} match` : `${label} differs`;
}

function usesCompactPickerViewport() {
  return window.matchMedia(
    "(max-width: 640px), (max-width: 1000px) and (max-height: 520px) and (orientation: landscape)",
  ).matches;
}

function formatEntryTime(ms: number): string {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatEvidencePercent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "unavailable" : `${Math.round(value * 100)}%`;
}

function VocalEntryTimeControl({
  donorId,
  donorTitle,
  durationSeconds,
  entryOffsetMs,
  sections,
  vocalActivityStartsMs,
  voicedPhraseStartsMs,
  disabled,
  selectionDeferred,
  onApply,
}: {
  donorId: string;
  donorTitle: string;
  durationSeconds: number | null;
  entryOffsetMs: number | null;
  sections: Pick<SourceSection, "sectionIndex" | "startMs" | "label" | "labelConfidence">[] | null;
  vocalActivityStartsMs: { startMs: number; confidence: number }[] | null;
  voicedPhraseStartsMs: { startMs: number; confidence: number }[] | null;
  disabled: boolean;
  selectionDeferred: boolean;
  onApply: (offsetMs: number | null) => void;
}) {
  const durationMs = durationSeconds !== null && Number.isFinite(durationSeconds) && durationSeconds > 0
    ? Math.max(1, Math.floor(durationSeconds * 1000) - 1)
    : null;
  const [draftMs, setDraftMs] = useState(entryOffsetMs ?? 0);
  const [snapMessage, setSnapMessage] = useState("");

  useEffect(() => {
    setDraftMs(entryOffsetMs ?? 0);
    setSnapMessage("");
  }, [donorId, donorTitle, entryOffsetMs]);

  const snapTo = (points: readonly { startMs: number }[] | null | undefined, description: string) => {
    const validPoints = durationMs === null ? [] : (points ?? []).filter((point) =>
      Number.isSafeInteger(point.startMs) && point.startMs >= 0 && point.startMs < durationMs,
    );
    const nearest = nearestEntryEvidenceMs(draftMs, validPoints);
    if (nearest === null) {
      setSnapMessage(`No measured ${description.toLowerCase()} is available.`);
      return;
    }
    setDraftMs(nearest);
    setSnapMessage(`Snapped to ${description.toLowerCase()} at ${formatEntryTime(nearest)}.`);
  };

  const withinDonorStem = <T extends { startMs: number },>(points: readonly T[] | null) =>
    durationMs === null ? [] : (points ?? []).filter((point) =>
      Number.isSafeInteger(point.startMs) && point.startMs >= 0 && point.startMs < durationMs,
    );
  const activityPoints = withinDonorStem(vocalActivityStartsMs);
  const phrasePoints = withinDonorStem(voicedPhraseStartsMs);
  const sectionPoints = withinDonorStem(sections);
  const boundedDraftMs = durationMs === null ? Math.max(0, Math.round(draftMs))
    : Math.min(durationMs, Math.max(0, Math.round(draftMs)));
  const canApply = durationMs !== null && !disabled && entryOffsetMs !== boundedDraftMs;
  const exactSection = sections?.find((section) => section.startMs === boundedDraftMs);

  return (
    <section className="wy-vocal-entry-control" aria-label={`Vocal entry timing for ${donorTitle}`} data-testid="vocal-entry-timing">
      <div className="wy-vocal-entry-heading">
        <strong>Vocal start in {donorTitle}</strong>
        <span>{entryOffsetMs === null ? "Automatic alignment" : `Manual · ${formatEntryTime(entryOffsetMs)}`}</span>
      </div>
      {durationMs !== null ? (
        <>
          <label className="wy-vocal-entry-time">
            <span>Choose donor start</span>
            <input
              type="range"
              min={0}
              max={durationMs}
              step={50}
              value={boundedDraftMs}
              disabled={disabled}
              aria-label={`Donor vocal start time for ${donorTitle}`}
              data-testid="vocal-entry-time-slider"
              onChange={(event) => setDraftMs(Number(event.target.value))}
            />
            <output data-testid="text-vocal-entry-time">{formatEntryTime(boundedDraftMs)}</output>
          </label>
          <div className="wy-vocal-entry-snaps" aria-label="Snap donor start to analyzed evidence">
            <button type="button" disabled={disabled || activityPoints.length === 0}
              data-testid="button-snap-vocal-activity"
              onClick={() => snapTo(activityPoints, "vocal activity")}>
              Snap to vocal activity
            </button>
            <button type="button" disabled={disabled || phrasePoints.length === 0}
              data-testid="button-snap-voiced-phrase"
              onClick={() => snapTo(phrasePoints, "voiced phrase candidate")}>
              Snap to voiced phrase
            </button>
            <button type="button" disabled={disabled || sectionPoints.length === 0}
              data-testid="button-snap-donor-section"
              onClick={() => snapTo(sectionPoints, "detected section boundary")}>
              Snap to section
            </button>
          </div>
          <div className="wy-vocal-entry-actions">
            <button type="button" disabled={!canApply} data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid="button-apply-vocal-entry" onClick={() => onApply(boundedDraftMs)}>
              Apply entry
            </button>
            <button type="button" disabled={disabled || entryOffsetMs === null} data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid="button-auto-vocal-entry" onClick={() => onApply(null)}>
              Automatic alignment
            </button>
          </div>
          <small className="wy-vocal-entry-evidence" role="note" data-testid="text-vocal-entry-limitations">
            Vocal activity is not lyric transcription. Pitch-phrase starts can miss unvoiced consonants; section labels are not guaranteed to mean verse or chorus.
          </small>
          {exactSection && (
            <small className="wy-vocal-entry-section" data-testid="text-vocal-entry-section">
              At {displaySourceSectionLabel(exactSection)}
            </small>
          )}
          {snapMessage && <small className="wy-vocal-entry-snap-status" role="status" data-testid="status-vocal-entry-snap">{snapMessage}</small>}
        </>
      ) : (
        <small className="wy-vocal-entry-evidence" role="note" data-testid="text-vocal-entry-limitations">
          Donor duration is unavailable, so manual entry timing cannot be applied.
        </small>
      )}
    </section>
  );
}

export default function LiveStemSwapPicker({
  stemType,
  currentTrackId,
  currentTrackTitle,
  currentBpm,
  mixMasterBpm,
  currentAutomaticBpm,
  currentTempoCorrected,
  currentBpmConfidence,
  currentBeatConfidence,
  currentKey,
  currentKeyConfidence,
  currentPositionSeconds,
  currentPlaying,
  selectionDeferred,
  canChooseNow,
  beginChoice,
  sessionPlaybackRate,
  candidates,
  preparationCandidates,
  preparingTrackIds,
  selectedDonorId,
  selectedDonorTitle,
  pendingDonorTitle,
  warmingDonorId,
  swapStatus,
  vocalHealthMessage,
  isOpen,
  pending,
  busy,
  onToggle,
  onClose,
  onChoose,
  onFitPassage,
  onFitSameVocalPitch,
  instrumentalFitWarmup,
  passageDonors,
  suggestedFitCue,
  onPauseForEntryReview,
  onGetEntryCandidates,
  onResolvePreviewAsset,
  onWarm,
  onPrefetch,
  onPrepare,
  onTempoCorrection,
  selectedDonorDurationSeconds,
  selectedDonorEntryOffsetMs,
  selectedDonorSections,
  selectedDonorVocalActivityStartsMs,
  selectedDonorVoicedPhraseStartsMs,
  onApplyDonorEntryOffset,
  onRestore,
}: LiveStemSwapPickerProps) {
  const [query, setQuery] = useState("");
  const gesture=useRef<{button:HTMLButtonElement;invalid:boolean;lease:(()=>boolean)|null}|null>(null);
  const [chooseAgain,setChooseAgain]=useState(false);
  const selectionAction=(target:EventTarget|null)=>{
    const button=target instanceof Element?target.closest<HTMLButtonElement>("button[data-stem-choice]"):null;
    return button;
  };
  // Recovery can change geometry or authority between a physical down/up.
  // Never replay a click; invalidate only this picker gesture and require
  // another explicit action once the current source clock is usable.
  useLayoutEffect(()=>{
    if(selectionDeferred&&gesture.current)gesture.current.invalid=true;
  },[selectionDeferred]);
  const canSelect=()=>!selectionDeferred&&canChooseNow();
  const deferNotice=()=>{setChooseAgain(true);};

  const pickerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const firstCandidateRef = useRef<HTMLButtonElement>(null);
  const firstPreparationRef = useRef<HTMLButtonElement>(null);
  const entryReviewRef = useRef<HTMLElement>(null);
  const hoverWarmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetchedCandidateKeyRef = useRef<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewResolveSequenceRef = useRef(0);
  const previewPlaySequenceRef = useRef(0);
  const previewStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [entryDonorId, setEntryDonorId] = useState<string | null>(null);
  const [entryCandidates, setEntryCandidates] = useState<LiveStemSectionAlignmentCandidate[]>([]);
  const [entryDonorStemDurationMs, setEntryDonorStemDurationMs] = useState<number | null>(null);
  const [suggestedManualEntryMs, setSuggestedManualEntryMs] = useState<number | null>(null);
  const [entryVocalActivityStartsMs, setEntryVocalActivityStartsMs] = useState<{ startMs: number; confidence: number }[] | null>(null);
  const [entryVoicedPhraseStartsMs, setEntryVoicedPhraseStartsMs] = useState<{ startMs: number; confidence: number }[] | null>(null);
  const [entryVocalTimingNote, setEntryVocalTimingNote] = useState<string | null>(null);
  const [entrySections, setEntrySections] = useState<LiveStemEntryReviewEvidence["sections"]>(null);
  const [entryCandidatesLoading, setEntryCandidatesLoading] = useState(false);
  const [fittingPassageDonorId, setFittingPassageDonorId] = useState<string | null>(null);
  const [entryCandidatesError, setEntryCandidatesError] = useState<string | null>(null);
  const [selectedEntryIndex, setSelectedEntryIndex] = useState(0);
  const [manualEntryMs, setManualEntryMs] = useState(0);
  const [previewAssetUrl, setPreviewAssetUrl] = useState<string | null>(null);
  const [previewAssetState, setPreviewAssetState] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
  const [previewAudioReady, setPreviewAudioReady] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewMessage, setPreviewMessage] = useState("");
  const pickerId = `live-swap-picker-${stemType}`;
  const instrumentalFitWarmedOnOpen = useRef<string | null>(null);
  const prefetchCandidateId = instrumentalFitWarmup ? null : candidates.slice(1).find((candidate) => candidate.id !== selectedDonorId)?.id ?? null;
  const stopEntryPreview = useCallback(() => {
    previewPlaySequenceRef.current += 1;
    if (previewStopTimerRef.current !== null) clearTimeout(previewStopTimerRef.current);
    previewStopTimerRef.current = null;
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.onended = null;
      audio.ontimeupdate = null;
    }
    setPreviewing(false);
  }, []);
  const stageDonorForEntry = useCallback((donorId: string, preserveManualEntry = false) => {
    const preservedManualEntryMs = manualEntryMs;
    stopEntryPreview();
    const sequence = ++previewResolveSequenceRef.current;
    setEntryDonorId(donorId);
    setEntryCandidates([]);
    setEntryDonorStemDurationMs(null);
    setSuggestedManualEntryMs(null);
    setEntryVocalActivityStartsMs(null);
    setEntryVoicedPhraseStartsMs(null);
    setEntryVocalTimingNote(null);
    setEntrySections(null);
    setEntryCandidatesLoading(stemType === "vocals");
    setEntryCandidatesError(null);
    setSelectedEntryIndex(0);
    setManualEntryMs(preserveManualEntry ? preservedManualEntryMs : 0);
    setPreviewAssetUrl(null);
    setPreviewAudioReady(false);
    setPreviewAssetState("loading");
    setPreviewMessage("");
    void Promise.allSettled([
      stemType === "vocals" ? onGetEntryCandidates(donorId) : Promise.resolve({
        candidates: [],
        donorStemDurationMs: null,
        suggestedManualEntryMs: null,
        vocalActivityStartsMs: null,
        voicedPhraseStartsMs: null,
        vocalTimingNote: null,
        sections: null,
      }),
      onResolvePreviewAsset(donorId, stemType).catch(() => null),
    ]).then(([reviewResult, previewResult]) => {
      if (previewResolveSequenceRef.current !== sequence) return;
      setEntryCandidatesLoading(false);
      if (reviewResult.status === "fulfilled") {
        const review = reviewResult.value;
        setEntryCandidates(review.candidates);
        setEntryDonorStemDurationMs(review.donorStemDurationMs);
        setSuggestedManualEntryMs(review.suggestedManualEntryMs ?? null);
        setEntryVocalActivityStartsMs(review.vocalActivityStartsMs);
        setEntryVoicedPhraseStartsMs(review.voicedPhraseStartsMs);
        setEntryVocalTimingNote(review.vocalTimingNote ?? null);
        setEntrySections(review.sections);
        setManualEntryMs(preserveManualEntry
          ? preservedManualEntryMs
          : review.candidates[0]?.donorEntryMs ?? review.suggestedManualEntryMs ?? 0);
        setEntryCandidatesError(null);
      } else {
        setEntryCandidatesError("Detailed donor evidence could not be loaded. The saved swap is unchanged.");
      }
      if (previewResult.status === "fulfilled") {
        setPreviewAssetUrl(previewResult.value);
        setPreviewAssetState(previewResult.value === null ? "unavailable" : "ready");
      } else {
        setPreviewAssetUrl(null);
        setPreviewAssetState("unavailable");
      }
      if (reviewResult.status === "fulfilled" && stemType === "vocals" && reviewResult.value.candidates.length === 0) {
        setPreviewMessage("No verified entry match is available. Choose a manual start or snap to measured donor evidence.");
      }
    });
  }, [manualEntryMs, onGetEntryCandidates, onResolvePreviewAsset, stemType, stopEntryPreview]);

  const selectedAlignmentCandidate = entryCandidates[selectedEntryIndex] ?? null;
  const reviewSuggestedEntryAvailable = suggestedManualEntryMs !== null;
  const stagedDonor = candidates.find((candidate) => candidate.id === entryDonorId) ?? null;
  const donorStemDurationSeconds = entryDonorStemDurationMs === null
    ? null
    : entryDonorStemDurationMs / 1_000;
  const manualEntryLimitMs = donorStemDurationSeconds !== null && Number.isFinite(donorStemDurationSeconds)
    && donorStemDurationSeconds > 0 ? Math.max(0, Math.floor(donorStemDurationSeconds * 1000) - 1) : null;
  const entryPointsWithinStem = <T extends { startMs: number },>(points: readonly T[] | null | undefined) =>
    entryDonorStemDurationMs === null ? [] : (points ?? []).filter((point) =>
      Number.isSafeInteger(point.startMs) && point.startMs >= 0 && point.startMs < entryDonorStemDurationMs,
    );
  const boundedManualEntryMs = Number.isFinite(manualEntryMs)
    ? Math.min(manualEntryLimitMs ?? 0, Math.max(0, Math.round(manualEntryMs))) : 0;
  const entryTempoEvidence = stagedDonor === null ? null : {
    recipientBpmConfidence: currentBpmConfidence,
    donorBpmConfidence: stagedDonor.bpmConfidence,
    recipientBeatConfidence: currentBeatConfidence,
    donorBeatConfidence: stagedDonor.beatConfidence,
  };
  const entryStretchRatio = stagedDonor === null || entryTempoEvidence === null
    ? 1
    : liveStemTempoStretchRatio(currentBpm, stagedDonor.bpm, entryTempoEvidence) ?? 1;
  const selectedAlignmentIsStale = selectedAlignmentCandidate !== null
    && liveStemCandidateDonorEntryMs(selectedAlignmentCandidate, currentPositionSeconds, entryStretchRatio) === null;

  useEffect(() => {
    const audio = previewAudioRef.current;
    if (!isOpen || !previewAssetUrl) {
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      previewAudioRef.current = null;
      setPreviewAudioReady(false);
      setPreviewing(false);
      return;
    }
    const audition = new Audio(previewAssetUrl);
    audition.preload = "auto";
    audition.volume = 0.5;
    const onLoadedMetadata = () => {
      setPreviewAudioReady(true);
      const actualDurationMs = Math.round(audition.duration * 1_000);
      if (Number.isFinite(actualDurationMs) && actualDurationMs > 0) {
        setEntryDonorStemDurationMs((knownDuration) =>
          knownDuration === null ? actualDurationMs : Math.min(knownDuration, actualDurationMs),
        );
      }
    };
    const onAudioError = () => {
      setPreviewAudioReady(false);
      setPreviewAssetState("unavailable");
    };
    audition.addEventListener("loadedmetadata", onLoadedMetadata);
    audition.addEventListener("error", onAudioError);
    audition.load();
    previewAudioRef.current = audition;
    return () => {
      audition.removeEventListener("loadedmetadata", onLoadedMetadata);
      audition.removeEventListener("error", onAudioError);
      audition.pause();
      audition.removeAttribute("src");
      audition.load();
      if (previewAudioRef.current === audition) previewAudioRef.current = null;
    };
  }, [isOpen, previewAssetUrl]);

  useEffect(() => {
    if (isOpen) return;
    previewResolveSequenceRef.current += 1;
    stopEntryPreview();
    setEntryDonorId(null);
    setEntryCandidates([]);
    setEntryVocalActivityStartsMs(null);
    setEntryVoicedPhraseStartsMs(null);
    setEntryVocalTimingNote(null);
    setEntrySections(null);
    setEntryCandidatesLoading(false);
    setEntryCandidatesError(null);
    setPreviewAssetUrl(null);
    setPreviewAudioReady(false);
    setPreviewAssetState("idle");
    setPreviewMessage("");
  }, [isOpen, stopEntryPreview]);

  useEffect(() => {
    if (entryDonorId === null) return;
    const frame = requestAnimationFrame(() => {
      entryReviewRef.current?.focus({ preventScroll: true });
      entryReviewRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [entryDonorId]);

  useEffect(() => () => {
    previewResolveSequenceRef.current += 1;
    previewPlaySequenceRef.current += 1;
    if (previewStopTimerRef.current !== null) clearTimeout(previewStopTimerRef.current);
    previewAudioRef.current?.pause();
  }, []);

  const refreshEntryCandidates = (preserveManualEntry = true) => {
    if (entryDonorId !== null) stageDonorForEntry(entryDonorId, preserveManualEntry);
  };

  const previewSelectedEntry = async () => {
    const audio = previewAudioRef.current;
    const candidate = selectedAlignmentCandidate;
    const currentMs = currentPositionSeconds * 1000;
    if (!audio || !candidate || previewAssetState !== "ready" || !previewAudioReady) {
      setPreviewMessage("The donor audio is not ready to audition yet.");
      return;
    }
    if (currentMs < candidate.recipientWindowStartMs || currentMs >= candidate.recipientWindowEndMs) {
      setPreviewMessage("The playhead moved outside this matched window. Refresh alternatives before auditioning.");
      return;
    }
    const donorStartMs = liveStemCandidateDonorEntryMs(candidate, currentPositionSeconds, entryStretchRatio);
    if (donorStartMs === null) {
      setPreviewMessage("This candidate no longer maps to a valid donor time. Refresh alternatives.");
      return;
    }
    stopEntryPreview();
    const playSequence = previewPlaySequenceRef.current;
    const media = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    audio.currentTime = donorStartMs / 1000;
    audio.playbackRate = sessionPlaybackRate / entryStretchRatio;
    if ("preservesPitch" in media) media.preservesPitch = true;
    if ("webkitPreservesPitch" in media) media.webkitPreservesPitch = true;
    if ("mozPreservesPitch" in media) media.mozPreservesPitch = true;
    const donorRemainingMs = candidate.donorWindowEndMs - donorStartMs;
    const recipientRemainingMs = candidate.recipientWindowEndMs - currentMs;
    const previewSourceSpanMs = Math.min(12_000 * sessionPlaybackRate, donorRemainingMs * entryStretchRatio, recipientRemainingMs);
    const previewDurationMs = previewSourceSpanMs / sessionPlaybackRate;
    const stopAtSeconds = donorStartMs / 1000 + previewSourceSpanMs / entryStretchRatio / 1000;
    audio.ontimeupdate = () => {
      if (audio.currentTime >= stopAtSeconds) stopEntryPreview();
    };
    audio.onended = () => {
      setPreviewing(false);
      if (previewStopTimerRef.current !== null) clearTimeout(previewStopTimerRef.current);
      previewStopTimerRef.current = null;
    };
    try {
      await audio.play();
      if (previewPlaySequenceRef.current !== playSequence || previewAudioRef.current !== audio) {
        if (previewAudioRef.current !== audio) audio.pause();
        return;
      }
      setPreviewing(true);
      setPreviewMessage("Donor-only audition at half volume; not a rendered mashup or part of the recording. Browser pitch/time processing may differ from the applied mix.");
      previewStopTimerRef.current = setTimeout(stopEntryPreview, Math.max(250, previewDurationMs + 200));
    } catch {
      if (previewPlaySequenceRef.current === playSequence && previewAudioRef.current === audio) {
        setPreviewing(false);
        setPreviewMessage("The browser blocked playback. Press audition again to retry.");
      }
    }
  };
  const previewManualEntry = async () => {
    const audio = previewAudioRef.current;
    if (currentPlaying) {
      setPreviewMessage("Pause the mix before auditioning a manual donor start.");
      return;
    }
    if (!audio || previewAssetState !== "ready" || !previewAudioReady) {
      setPreviewMessage("The donor audio is not ready to audition yet.");
      return;
    }
    const donorStartMs = boundedManualEntryMs;
    const ratio = entryStretchRatio;
    const donorRemainingMs = Math.max(0, audio.duration * 1_000 - donorStartMs);
    const previewSourceSpanMs = Math.min(12_000 * sessionPlaybackRate, donorRemainingMs * ratio);
    if (!Number.isFinite(ratio) || ratio <= 0 || previewSourceSpanMs <= 0) {
      setPreviewMessage("The manual donor start is outside the available audio.");
      return;
    }
    stopEntryPreview();
    const playSequence = previewPlaySequenceRef.current;
    const media = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    audio.currentTime = donorStartMs / 1_000;
    audio.playbackRate = sessionPlaybackRate / ratio;
    if ("preservesPitch" in media) media.preservesPitch = true;
    if ("webkitPreservesPitch" in media) media.webkitPreservesPitch = true;
    if ("mozPreservesPitch" in media) media.mozPreservesPitch = true;
    const previewDurationMs = previewSourceSpanMs / sessionPlaybackRate;
    const stopAtSeconds = donorStartMs / 1_000 + previewSourceSpanMs / ratio / 1_000;
    audio.ontimeupdate = () => {
      if (audio.currentTime >= stopAtSeconds) stopEntryPreview();
    };
    audio.onended = () => {
      setPreviewing(false);
      if (previewStopTimerRef.current !== null) clearTimeout(previewStopTimerRef.current);
      previewStopTimerRef.current = null;
    };
    try {
      await audio.play();
      if (previewPlaySequenceRef.current !== playSequence || previewAudioRef.current !== audio) {
        if (previewAudioRef.current !== audio) audio.pause();
        return;
      }
      setPreviewing(true);
      setPreviewMessage(
        `Manual donor-only audition from ${formatEntryTime(donorStartMs)} at the current tempo ratio. This is not a rendered mashup.`,
      );
      previewStopTimerRef.current = setTimeout(stopEntryPreview, Math.max(250, previewDurationMs + 200));
    } catch {
      if (previewPlaySequenceRef.current === playSequence && previewAudioRef.current === audio) {
        setPreviewing(false);
        setPreviewMessage("The browser blocked playback. Press audition again to retry.");
      }
    }
  };
  const focusSwapTrigger = useCallback(() => {
    const quickTrigger = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-live-swap-anchor]"))
      .find((candidate) =>
        candidate.dataset.liveSwapAnchor === stemType && candidate.getClientRects().length > 0,
      );
    (quickTrigger ?? triggerRef.current)?.focus();
  }, [stemType]);

  const filteredCandidates = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (normalizedQuery === "") return candidates;
    return candidates.filter((candidate) =>
      `${candidate.title} ${candidate.artist}`.toLocaleLowerCase().includes(normalizedQuery),
    );
  }, [candidates, query]);
  const filteredPreparationCandidates = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (normalizedQuery === "") return preparationCandidates;
    return preparationCandidates.filter((candidate) =>
      `${candidate.title} ${candidate.artist}`.toLocaleLowerCase().includes(normalizedQuery),
    );
  }, [preparationCandidates, query]);
  const sourceCount = candidates.length + preparationCandidates.length;
  const clearHoverWarm = useCallback(() => {
    if (hoverWarmTimerRef.current !== null) clearTimeout(hoverWarmTimerRef.current);
    hoverWarmTimerRef.current = null;
  }, []);
  const scheduleHoverWarm = useCallback((donorId: string) => {
    clearHoverWarm();
    hoverWarmTimerRef.current = setTimeout(() => {
      hoverWarmTimerRef.current = null;
      onWarm(donorId);
    }, 140);
  }, [clearHoverWarm, onWarm]);

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      prefetchedCandidateKeyRef.current = null;
      return;
    }
    if (usesCompactPickerViewport()) pickerRef.current?.focus({ preventScroll: true });
    else if (sourceCount > 4) searchRef.current?.focus();
    else if (candidates.length > 0) firstCandidateRef.current?.focus();
    else firstPreparationRef.current?.focus();
  }, [candidates.length, isOpen, sourceCount]);

  useEffect(() => {
    if (!isOpen || !usesCompactPickerViewport()) return;
    const picker = pickerRef.current;
    if (picker === null) return;

    const visualViewport = window.visualViewport;
    const updateViewportBounds = () => {
      const visualHeight = visualViewport?.height ?? window.innerHeight;
      const visualTop = visualViewport?.offsetTop ?? 0;
      const layoutHeight = Math.max(document.documentElement.clientHeight, window.innerHeight);
      const keyboardInset = Math.max(0, layoutHeight - visualTop - visualHeight);
      picker.style.setProperty("--wy-swap-visual-height", `${Math.round(visualHeight)}px`);
      picker.style.setProperty("--wy-swap-keyboard-inset", `${Math.round(keyboardInset)}px`);
    };

    updateViewportBounds();
    visualViewport?.addEventListener("resize", updateViewportBounds);
    visualViewport?.addEventListener("scroll", updateViewportBounds);
    window.addEventListener("resize", updateViewportBounds);
    return () => {
      visualViewport?.removeEventListener("resize", updateViewportBounds);
      visualViewport?.removeEventListener("scroll", updateViewportBounds);
      window.removeEventListener("resize", updateViewportBounds);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      instrumentalFitWarmedOnOpen.current = null;
      return;
    }
    if (!currentPlaying || !instrumentalFitWarmup || instrumentalFitWarmedOnOpen.current === currentTrackId) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    if (instrumentalFitWarmup.prepare(instrumentalFitWarmup.donorId)) {
      instrumentalFitWarmedOnOpen.current = currentTrackId;
    }
  }, [currentPlaying, currentTrackId, instrumentalFitWarmup, isOpen]);

  useEffect(() => {
    if (!isOpen || prefetchCandidateId === null) return;
    const key = `${stemType}:${prefetchCandidateId}`;
    if (prefetchedCandidateKeyRef.current === key) return;
    prefetchedCandidateKeyRef.current = key;
    onPrefetch(prefetchCandidateId);
  }, [isOpen, onPrefetch, prefetchCandidateId, stemType]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        focusSwapTrigger();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [focusSwapTrigger, isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) clearHoverWarm();
  }, [clearHoverWarm, isOpen]);

  useEffect(() => () => clearHoverWarm(), [clearHoverWarm]);

  const closeAndReturnFocus = () => {
    onClose();
    focusSwapTrigger();
  };
  const checkAndFitPassage = async (donorId: string, alternative: boolean, searchLater = false) => {
    if (!onFitPassage || fittingPassageDonorId !== null) return;
    const authority=beginChoice();if(!authority){deferNotice();return;}
    stopEntryPreview();
    setFittingPassageDonorId(donorId);
    try {
      if (await onFitPassage(donorId, alternative, searchLater)) closeAndReturnFocus();
      else if(!authority())deferNotice();
    } finally {
      setFittingPassageDonorId(null);
    }
  };
  const snapStagedDonorEntry = (
    points: readonly { startMs: number }[] | null | undefined,
    description: string,
  ) => {
    const nearest = nearestEntryEvidenceMs(boundedManualEntryMs, entryPointsWithinStem(points));
    if (nearest === null) {
      setPreviewMessage(`No measured ${description.toLowerCase()} is available.`);
      return;
    }
    stopEntryPreview();
    setManualEntryMs(nearest);
    setPreviewMessage(`Snapped to ${description.toLowerCase()} at ${formatEntryTime(nearest)}.`);
  };
  const sessionCandidates = filteredCandidates.filter((candidate) => candidate.collection === "session");
  const libraryCandidates = filteredCandidates.filter((candidate) => candidate.collection === "library");
  const visiblePreparationCandidates = filteredPreparationCandidates.slice(0, 12);

  const renderCandidate = (candidate: LiveStemDonorOption, index: number) => {
    const tempoEvidence = {
      recipientBpmConfidence: currentBpmConfidence,
      donorBpmConfidence: candidate.bpmConfidence,
      recipientBeatConfidence: currentBeatConfidence,
      donorBeatConfidence: candidate.beatConfidence,
    };
    const reliableTempoEvidence = hasReliableLiveStemTempoEvidence(tempoEvidence);
    const reliableBeatEvidence = hasReliableLiveStemBeatEvidence(tempoEvidence);
    const stretchRatio = liveStemTempoStretchRatio(currentBpm, candidate.bpm, tempoEvidence);
    const key = keyCompatibilityEvidence(
      currentKey,
      currentKeyConfidence,
      candidate.musicalKey,
      candidate.keyConfidence,
    );
    const tempoKnown = currentBpm !== null && candidate.bpm !== null
      && Number.isFinite(currentBpm) && Number.isFinite(candidate.bpm)
      && currentBpm > 0 && candidate.bpm > 0;
    const halfDoubleTempo = tempoKnown && reliableTempoEvidence && isHalfDoubleTempoPair(currentBpm, candidate.bpm);
    const lowTempoConfidence = tempoKnown && !reliableTempoEvidence;
    const lowBeatConfidence = tempoKnown && !reliableBeatEvidence;
    const tempoMatchUnavailable = tempoKnown && !lowTempoConfidence && stretchRatio === null && !halfDoubleTempo;
    const keyKnown = currentKey !== null && candidate.musicalKey !== null;
    const tempoLabel = !tempoKnown ? "BPM unknown"
      : lowTempoConfidence ? "Low confidence · native pace"
      : halfDoubleTempo ? "Half/double-time · no stretch"
      : stretchRatio === null ? "Outside tempo-match range"
      : Math.abs(stretchRatio - 1) < 0.001 ? "Same tempo"
      : `Match ${candidate.bpm} → ${currentBpm} BPM`;
    const keyLabel = !keyKnown ? "Key unknown"
      : key.confidenceLevel === "confident" ? matchLabel("Key", true, key.compatible)
      : key.confidenceLevel === "tentative"
        ? `Tentative key · possible ${key.compatible ? "fit" : "clash"}`
        : "Key confidence unavailable";
    const selected = candidate.id === selectedDonorId;
    const isWarming = candidate.id === warmingDonorId;
    const warmStatus = tempoKnown && stretchRatio !== null && Math.abs(stretchRatio - 1) > 0.001
      ? "Preparing tempo match…"
      : "Preparing stem audio…";
    return (
      <div className="wy-swap-candidate-card" key={candidate.id}>
        <button
          ref={index === 0 ? firstCandidateRef : undefined}
          className={`wy-swap-candidate${selected ? " selected" : ""}`}
          type="button"
          disabled={tempoMatchUnavailable}
          aria-disabled={selectionDeferred||undefined}
          data-stem-choice=""
          title={tempoMatchUnavailable ? "Live swap is disabled because matching would require an extreme tempo change." : undefined}
          aria-pressed={selected}
          aria-busy={isWarming}
          aria-label={`${tempoMatchUnavailable ? "Unavailable; " : `Use ${candidate.title} for ${stemType}; `}${tempoMatchUnavailable ? "tempo change too large for a safe live match" : tempoLabel}; ${keyLabel}${lowBeatConfidence ? "; beat sync unavailable because analysis confidence is low" : ""}${isWarming ? `; ${warmStatus}` : ""}`}
          data-testid={`live-swap-candidate-${stemType}-${candidate.id}`}
          onFocus={() => { clearHoverWarm(); onWarm(candidate.id); }}
          onPointerEnter={() => scheduleHoverWarm(candidate.id)}
          onPointerLeave={clearHoverWarm}
          onPointerDown={() => { clearHoverWarm(); onWarm(candidate.id); }}
          onClick={async () => {
            const authority=beginChoice();
            if(!canSelect()||!authority){deferNotice();return;}
            stopEntryPreview();
            let applied: boolean | void;
            try {
              applied = await onChoose(candidate.id);
            } catch {
              if(!authority()){deferNotice();return;}
              if (stemType !== "vocals") {
                setPreviewMessage("The swap could not be prepared. The current layer is unchanged.");
                return;
              }
              stageDonorForEntry(candidate.id);
              return;
            }
            if (applied === false && stemType === "vocals") {
              if(!authority()){deferNotice();return;}
              stageDonorForEntry(candidate.id);
              return;
            }
            if (applied === false) return;
            closeAndReturnFocus();
          }}
        >
          <span className="wy-swap-candidate-copy">
            <strong>{candidate.title}{stemType === "vocals" && candidate.id === selectedDonorId ? " · current donor" : ""}</strong>
            <small>
              {candidate.artist || "Unknown artist"}
              {candidate.tempoCorrected
                ? ` · Manual ${Math.round(candidate.bpm ?? 0)} BPM`
                : candidate.bpm !== null
                  ? candidate.bpmConfidence === null || candidate.bpmConfidence < 0.5
                    ? ` · ~${Math.round(candidate.bpm)} BPM (uncertain)`
                    : ` · ${Math.round(candidate.bpm)} BPM`
                  : " · BPM unavailable"}
              {candidate.musicalKey ? ` · ${candidate.musicalKey}` : " · key unavailable"}
            </small>
          </span>
          <span className="wy-swap-fit">
            <span className={`wy-swap-fit-chip ${!tempoKnown || lowTempoConfidence ? "unknown" : (stretchRatio !== null ? "match" : "different")}`}>
              {tempoLabel}
            </span>
            <span className={`wy-swap-fit-chip ${keyKnown ? (key.compatible ? "match" : "different") : "unknown"}`}>
              {keyLabel}
            </span>
            {lowBeatConfidence && (
              <span className="wy-swap-fit-chip unknown">Beat sync unavailable</span>
            )}
            {isWarming && <span className="wy-swap-fit-chip unknown" role="status">{warmStatus}</span>}
          </span>
        </button>
        {onFitPassage && passageDonors?.includes(candidate.id) && (
          <button type="button" className="wy-vocal-entry-compare"
            disabled={tempoMatchUnavailable || busy || pending || fittingPassageDonorId !== null}
            aria-busy={fittingPassageDonorId === candidate.id}
            data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid={`fit-passage-${stemType}-${candidate.id}`}
            onClick={() => void checkAndFitPassage(candidate.id, selected)}>
            {fittingPassageDonorId === candidate.id ? "Checking source fit…" : selected ? "Try another passage" : !currentPlaying ? "Fit at this cue" : stemType === "drums" ? "Fit drum groove" : "Fit passage + pitch"}
          </button>
        )}
        {suggestedFitCue?.donorId === candidate.id && !currentPlaying && (
          <button type="button" className="wy-vocal-entry-compare" disabled={busy || pending}
            data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid={'go-to-fit-cue-' + stemType + '-' + candidate.id}
            onClick={() => { stopEntryPreview(); suggestedFitCue.go(); }}>
            Go to {suggestedFitCue.label}
          </button>
        )}
        {stemType === "vocals" && !currentPlaying && onFitPassage && passageDonors?.includes(candidate.id) && (
          <button type="button" className="wy-vocal-entry-compare"
            disabled={tempoMatchUnavailable || busy || pending || fittingPassageDonorId !== null}
            data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid={`fit-next-vocal-${candidate.id}`}
            onClick={() => void checkAndFitPassage(candidate.id, selected, true)}>
            Fit vocal within next minute
          </button>
        )}
        {selected && !currentPlaying && onFitSameVocalPitch && passageDonors?.includes(candidate.id) && (
          <button type="button" className="wy-vocal-entry-compare"
            disabled={tempoMatchUnavailable || busy}
            data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid="fit-same-vocal-pitch"
            onClick={async () => {
              stopEntryPreview();
              if (await onFitSameVocalPitch(candidate.id)) closeAndReturnFocus();
            }}>
            Try another pitch, same take
          </button>
        )}
        {stemType === "vocals" && (
          <button
            type="button"
            className="wy-vocal-entry-compare"
            disabled={tempoMatchUnavailable || busy || pending}
            aria-pressed={entryDonorId === candidate.id}
            onClick={() => {
              // Comparing a tempo-matched donor already expresses interest.
              // Prepare its existing decoded/stretch cache while the user
              // reviews the entry. It must never install or save a route.
              const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
              if (!saveData && stretchRatio !== null && Math.abs(stretchRatio - 1) > 0.001) {
                onWarm(candidate.id);
              }
              stageDonorForEntry(candidate.id);
            }}
            data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid={`compare-vocal-entries-${candidate.id}`}
          >
            Compare entry windows
          </button>
        )}
        <TempoCorrectionControl
          trackId={candidate.id}
          trackTitle={candidate.title}
          automaticBpm={candidate.automaticBpm}
          correctedBpm={candidate.tempoCorrected ? candidate.bpm : null}
          confidence={candidate.tempoCorrected ? 1 : candidate.bpmConfidence}
          onApply={onTempoCorrection}
        />
      </div>
    );
  };

  const sourceTitle = pendingDonorTitle ?? (selectedDonorId ? selectedDonorTitle ?? "Donor track" : currentTrackTitle);
  const sourceState = pending
    ? busy ? "Saving donor" : currentPlaying ? "Preparing donor" : "Selected for Play"
    : selectedDonorId ? "Donor stem" : "Original stem";

  return (
    <div className="wy-stem-source-control">
      <span className="wy-swap-label">Source</span>
      <div className="wy-swap-actions">
        <button
          ref={triggerRef}
          type="button"
          className={`wy-swap-trigger${selectedDonorId ? " active" : ""}`}
          aria-label={`Swap ${stemType}`}
          aria-expanded={isOpen}
          aria-describedby={pickerId + "-source"}
          aria-controls={pickerId}
          data-testid={`open-live-swap-${stemType}`}
          onClick={onToggle}
        >
          <span className="wy-swap-trigger-icon" aria-hidden="true">⇄</span>
          <span className="wy-swap-trigger-copy" id={pickerId + "-source"}>
            <strong title={sourceTitle}>{sourceTitle}</strong>
            <small>{sourceState}</small>
          </span>
          <span className="wy-swap-trigger-chevron" aria-hidden="true">{isOpen ? "−" : "+"}</span>
        </button>
        {selectedDonorId && (
          <button
            type="button"
            className="wy-swap-original"
            aria-label={`Restore original ${stemType}`}
            data-testid={`restore-live-swap-${stemType}`}
            disabled={pending || busy}
            onClick={onRestore}
          >
            Original
          </button>
        )}
      </div>
      {isOpen && (
        <section
          ref={pickerRef}
          id={pickerId}
          className="wy-swap-picker"
          role="region"
          tabIndex={-1}
          aria-labelledby={`${pickerId}-title`}
          data-testid={`live-swap-picker-${stemType}`}
          onPointerDownCapture={event=>{
            const button=selectionAction(event.target);
            gesture.current=button&&event.isPrimary?{button,invalid:!canSelect(),lease:beginChoice()}:null;
            if(gesture.current?.invalid)deferNotice();
          }}
          onPointerCancelCapture={()=>{gesture.current=null;}}
          onClickCapture={event=>{
            const button=selectionAction(event.target),held=gesture.current;
            gesture.current=null;
            const invalidGesture=event.detail>0&&held&&(held.invalid||!held.lease?.()||held.button!==button);
            if(invalidGesture||button&&!canSelect()){
              event.preventDefault();event.stopPropagation();deferNotice();return;
            }
            if(button)setChooseAgain(false);
          }}
        >
          <header className="wy-swap-picker-head">
            <div>
              <strong id={`${pickerId}-title`}>Swap {stemType}</strong>
              <small
                className={stemType === "vocals" ? "wy-vocal-health-note" : undefined}
                role={stemType === "vocals" ? "note" : undefined}
                data-testid={stemType === "vocals" ? "live-vocal-health-warning" : undefined}
              >
                {stemType === "vocals"
                  ? vocalHealthMessage ?? "Clean vocal removal is unverified; source voice may remain in other stems."
                  : "Playback keeps running while the new layer loads."}
              </small>
            </div>
            <button type="button" className="wy-swap-close" aria-label="Close source picker" onClick={closeAndReturnFocus}>×</button>
          </header>
          <small className="wy-swap-clock-choice-status" role="status" data-testid="live-swap-clock-choice-status">
            {selectionDeferred?"Original stem clock is preparing. Wait to choose a donor.":chooseAgain?"Source clock or target changed. Choose the donor again.":"Choose a donor or review an entry."}
          </small>
          <TempoCorrectionControl
            trackId={currentTrackId}
            trackTitle={`Current track · ${currentTrackTitle}`}
            automaticBpm={currentAutomaticBpm}
            correctedBpm={currentTempoCorrected ? currentBpm : null}
            confidence={currentTempoCorrected ? 1 : currentBpmConfidence}
            onApply={onTempoCorrection}
          />
          {mixMasterBpm !== null && currentBpm !== null && Math.abs(mixMasterBpm - currentBpm) > 0.5 && (
            <p className="wy-swap-tempo-master-note" data-testid="live-swap-tempo-master-note">
              Drum master: {Math.round(mixMasterBpm)} BPM. Incoming layers align to the track clock
              ({Math.round(currentBpm)} BPM), then the whole mix follows the drum tempo.
            </p>
          )}
          {sourceCount > 4 && (
            <label className="wy-swap-search">
              <span className="visually-hidden">Search separated sources</span>
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder={`Search ${stemType} sources…`}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          )}
          {sessionCandidates.length > 0 && (
            <div className="wy-swap-group">
              <span className="wy-swap-group-label">In this session</span>
              <div className="wy-swap-candidates">
                {sessionCandidates.map((candidate, index) => renderCandidate(candidate, index))}
              </div>
            </div>
          )}
          {libraryCandidates.length > 0 && (
            <div className="wy-swap-group">
              <span className="wy-swap-group-label">Separated library tracks</span>
              <div className="wy-swap-candidates">
                {libraryCandidates.map((candidate, index) =>
                  renderCandidate(candidate, index + sessionCandidates.length),
                )}
              </div>
            </div>
          )}
          {stemType === "vocals" && entryDonorId !== null && stagedDonor && (
            <section
              ref={entryReviewRef}
              className="wy-vocal-entry-alternatives"
              tabIndex={-1}
              aria-label={`Entry alternatives from ${stagedDonor.title}`}
              data-testid="vocal-entry-alternatives"
            >
              <header>
                <div>
                  <strong>Compare vocal entry windows</strong>
                  <small>{stagedDonor.title} · selection is staged; the current swap stays unchanged until applied</small>
                </div>
                <button type="button" onClick={() => refreshEntryCandidates()} disabled={busy || pending || entryCandidatesLoading}>
                  Refresh
                </button>
              </header>
              <p className="wy-vocal-entry-evidence">
                These are measured rolling audio windows, not lyric phrases or verified verse/chorus labels. When both sides have current vocal evidence, beat-relative phrase entry ranks first and voiced-run duration/rest coverage refines the ranking. Saved donor entries are mapped back to the live session clock; unmappable vocal evidence is excluded rather than replaced by stale source timing.
              </p>
              {entryVocalTimingNote && (
                <p className="wy-vocal-entry-no-candidates" role="status">{entryVocalTimingNote}</p>
              )}
              {currentPlaying ? (
                <button type="button" className="wy-vocal-entry-compare" onClick={() => {
                  stopEntryPreview();
                  onPauseForEntryReview();
                  refreshEntryCandidates(false);
                }} data-testid="button-pause-entry-review">
                  Pause mix to compare entries
                </button>
              ) : <small>Mix paused · audition the donor separately without moving the playhead.</small>}
              {entryCandidatesLoading ? (
                <p className="wy-vocal-entry-no-candidates" role="status">
                  Loading this donor’s source-verified section and vocal evidence…
                </p>
              ) : entryCandidatesError !== null ? (
                <p className="wy-vocal-entry-no-candidates" role="status">
                  {entryCandidatesError} Choose a manual donor start or retry comparison.
                </p>
              ) : entryCandidates.length > 0 ? (
                <div className="wy-vocal-entry-candidate-list" role="radiogroup" aria-label="Measured donor entry alternatives">
                  {entryCandidates.every((candidate) => !candidate.automaticEligible) && (
                    <p className="wy-vocal-entry-no-candidates" role="status">
                      No high-confidence music match was found. These vocal timing leads are audition-only: rhythm, harmony, or duration evidence does not meet the verified-match threshold. They are never selected automatically, and no automatic pitch correction is applied.
                    </p>
                  )}
                  {entryCandidates.map((candidate, index) => (
                    <button
                      key={`${candidate.donorSectionIndex}-${candidate.donorWindowStartMs}-${index}`}
                      className={`wy-vocal-entry-candidate${selectedEntryIndex === index ? " selected" : ""}`}
                      type="button"
                      role="radio"
                      aria-checked={selectedEntryIndex === index}
                      data-testid={`vocal-entry-candidate-${index}`}
                      onClick={() => {
                        setSelectedEntryIndex(index);
                        setManualEntryMs(candidate.donorEntryMs);
                        stopEntryPreview();
                        setPreviewMessage("");
                      }}
                    >
                      <strong>Alternative {index + 1} · donor entry {formatEntryTime(candidate.donorEntryMs)}</strong>
                      <small>
                        {candidate.automaticEligible
                          ? "Measured music match · eligible for automatic entry"
                          : `Audition only · ${candidate.auditionOnlyReason ?? "music fit is not verified"} · not auto-selected`}
                      </small>
                      <small>
                        {candidate.basis === "rhythm-harmony-phrase"
                          ? `Matched ${formatEntryTime(candidate.donorWindowStartMs)}–${formatEntryTime(candidate.donorWindowEndMs)} rolling audio window`
                          : "Trusted section-role match; waveform similarity is unavailable"}
                      </small>
                      <span>
                        Rhythm similarity {formatEvidencePercent(candidate.rhythmSimilarity)}
                        {" · "}measurement {formatEvidencePercent(candidate.rhythmMeasurementConfidence)}
                      </span>
                      <span>
                        Harmony similarity {formatEvidencePercent(candidate.harmonySimilarity)}
                        {" · "}measurement {formatEvidencePercent(candidate.harmonyMeasurementConfidence)}
                      </span>
                      {candidate.vocalTimingSimilarity !== null && (
                        <span title={stemType === "vocals"
                          ? "Confidence-weighted voiced-run timing is the primary vocal-entry rank after the candidate passes measured music, duration, beat and harmony checks. This is not lyric transcription."
                          : "Confidence-weighted vocal timing is contextual evidence for this non-vocal layer; it does not override that stem's own music and activity match."}>
                          Vocal {candidate.vocalTimingBasis === "voiced-phrase" ? "phrase" : "activity"} timing agreement (confidence-weighted){" "}
                          {formatEvidencePercent(candidate.vocalTimingSimilarity)}
                          {" · "}{candidate.vocalTimingMatchedEvents} aligned of{" "}
                          {candidate.vocalTimingRecipientEventCount} recipient /{" "}
                          {candidate.vocalTimingDonorEventCount} donor onsets
                        </span>
                      )}
                      {candidate.vocalPhraseShapeSimilarity !== null && (
                        <span title="Confidence-weighted overlap of checksum-current voiced-run or activity intervals after tempo mapping. It compares vocal occupancy and rests; it does not identify words or lyrics.">
                          Vocal {candidate.vocalPhraseShapeBasis === "voiced-run" ? "voiced-run" : "activity"} coverage{" "}
                          {formatEvidencePercent(candidate.vocalPhraseShapeSimilarity)}
                        </span>
                      )}
                      {candidate.roleActivitySimilarity !== null && candidate.roleActivityType !== null && (
                        <span title="Compared isolated-stem per-beat RMS shape. This is structural activity evidence, not a perceptual quality score.">
                          Same-role {candidate.roleActivityType} activity shape{" "}
                          {formatEvidencePercent(candidate.roleActivitySimilarity)}
                        </span>
                      )}
                      <span>
                        Duration fit {formatEvidencePercent(candidate.durationSimilarity)}
                        {" · "}boundary evidence {formatEvidencePercent(candidate.recipientBoundaryConfidence)}
                        {" / "}{formatEvidencePercent(candidate.donorBoundaryConfidence)}
                      </span>
                      <span>
                        Beat-grid evidence {formatEvidencePercent(candidate.recipientBeatConfidence)}
                        {" / "}{formatEvidencePercent(candidate.donorBeatConfidence)}
                        {candidate.transpositionSemitones !== null && candidate.transpositionSemitones !== 0
                          ? ` · chroma shift ${candidate.transpositionSemitones > 0 ? "+" : ""}${candidate.transpositionSemitones} semitones`
                          : ""}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="wy-vocal-entry-no-candidates" role="status">
                  No automatic vocal entry is available at this playhead. That does not prove no usable passage exists;
                  choose and audition a manual start instead of applying an unverified automatic entry.
                </p>
              )}
              {selectedAlignmentCandidate && (
                <div className="wy-vocal-entry-preview">
                  <span>
                    {previewAssetState === "loading" ? "Loading donor audio…"
                      : previewAssetState === "unavailable" ? "Donor audio is unavailable for audition."
                        : previewAudioReady ? "Donor audio ready"
                          : "Preparing donor audio…"}
                  </span>
                  {previewing ? (
                    <button type="button" onClick={stopEntryPreview} data-testid="button-stop-entry-preview">
                      Stop audition
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!previewAudioReady || selectedAlignmentIsStale || currentPlaying || busy || pending}
                      onClick={() => { void previewSelectedEntry(); }}
                      data-testid="button-preview-entry-candidate"
                    >
                      Audition this window
                    </button>
                  )}
                </div>
              )}
              {selectedAlignmentIsStale && (
                <small className="wy-vocal-entry-stale" role="status">
                  The playhead left this matched window. Refresh alternatives before applying a match.
                </small>
              )}
              {previewMessage && <small className="wy-vocal-entry-snap-status" role="status">{previewMessage}</small>}
              {manualEntryLimitMs !== null ? (
                <>
                  <label className="wy-vocal-entry-time">
                    <span>Manual donor start or override</span>
                    <input
                      type="range"
                      min={0}
                      max={manualEntryLimitMs}
                      step={50}
                      value={boundedManualEntryMs}
                      onChange={(event) => {
                        stopEntryPreview();
                        setManualEntryMs(Number(event.target.value));
                      }}
                      aria-label={`Manual donor start time for ${stagedDonor.title}`}
                      data-testid="staged-donor-entry-slider"
                    />
                    <output>{formatEntryTime(boundedManualEntryMs)}</output>
                  </label>
                  {selectedAlignmentCandidate === null && reviewSuggestedEntryAvailable && (
                    <small className="wy-vocal-entry-evidence" role="note">
                      Starting point maps the current playhead into donor time; it is not a verified musical match.
                      Snap to a measured phrase and audition before applying.
                    </small>
                  )}
                  <div className="wy-vocal-entry-actions">
                    <button
                      type="button"
                      disabled={!previewAudioReady || currentPlaying || busy || pending}
                      onClick={() => { void previewManualEntry(); }}
                      data-testid="button-preview-manual-vocal-entry"
                    >
                      Audition manual start
                    </button>
                  </div>
                  <div className="wy-vocal-entry-snaps" aria-label="Snap manual donor start to measured evidence">
                    <button type="button" disabled={entryPointsWithinStem(entryVocalActivityStartsMs).length === 0}
                      onClick={() => snapStagedDonorEntry(entryVocalActivityStartsMs, "vocal activity")}>
                      Snap to vocal activity
                    </button>
                    <button type="button" disabled={entryPointsWithinStem(entryVoicedPhraseStartsMs).length === 0}
                      onClick={() => snapStagedDonorEntry(entryVoicedPhraseStartsMs, "voiced phrase candidate")}>
                      Snap to voiced phrase
                    </button>
                    <button type="button" disabled={entryPointsWithinStem(entrySections).length === 0}
                      onClick={() => snapStagedDonorEntry(entrySections, "detected section boundary")}>
                      Snap to section
                    </button>
                  </div>
                  <small className="wy-vocal-entry-evidence" role="note">
                    Phrase starts are pitch-continuity candidates, not lyric or word boundaries; section labels may be provisional.
                  </small>
                </>
              ) : !entryCandidatesLoading && entryCandidatesError === null ? (
                <p className="wy-vocal-entry-no-candidates" role="status">
                  {previewAssetState === "unavailable"
                    ? "The separated vocal file length could not be verified, so entry offsets remain unavailable."
                    : "Verifying the exact separated vocal length before enabling entry offsets."}
                </p>
              ) : null}
              <div className="wy-vocal-entry-actions">
                <button
                  type="button"
                  disabled={busy || pending || selectedAlignmentCandidate === null || selectedAlignmentIsStale}
                  onClick={async () => {
                    if (!selectedAlignmentCandidate || selectedAlignmentIsStale) return;
                    const authority=beginChoice();if(!authority){deferNotice();return;}
                    stopEntryPreview();
                    let applied: boolean | void;
                    try {
                      applied = await onChoose(entryDonorId, null, selectedAlignmentCandidate);
                    } catch {
                      setPreviewMessage("The swap could not be prepared. The current layer is unchanged.");
                      return;
                    }
                    if (applied === false) {
                      if(!authority()){deferNotice();return;}
                      setPreviewMessage("The live playhead or tempo changed. Refresh alternatives before applying.");
                      return;
                    }
                    closeAndReturnFocus();
                  }}
                  data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid="button-apply-entry-candidate"
                >
                  Apply selected match
                </button>
                <button
                  type="button"
                  disabled={busy || pending || manualEntryLimitMs === null}
                  onClick={async () => {
                    const authority=beginChoice();if(!authority){deferNotice();return;}
                    stopEntryPreview();
                    try {
                      const applied = await onChoose(entryDonorId, boundedManualEntryMs);
                      if (applied === false) {if(!authority())deferNotice();return;}
                    } catch {
                      setPreviewMessage("The swap could not be prepared. The current layer is unchanged.");
                      return;
                    }
                    closeAndReturnFocus();
                  }}
                  data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid="button-apply-manual-entry"
                >
                  Apply manual start
                </button>
                <button
                  type="button"
                  disabled={busy || pending || entryCandidates.length === 0}
                  onClick={async () => {
                    const authority=beginChoice();if(!authority){deferNotice();return;}
                    stopEntryPreview();
                    try {
                      const applied = await onChoose(entryDonorId, null);
                      if (applied === false) {if(!authority())deferNotice();return;}
                    } catch {
                      setPreviewMessage("The swap could not be prepared. The current layer is unchanged.");
                      return;
                    }
                    closeAndReturnFocus();
                  }}
                  data-stem-choice="" aria-disabled={selectionDeferred||undefined} data-testid="button-apply-automatic-entry"
                >
                  Use automatic safe alignment
                </button>
              </div>
            </section>
          )}
          {selectedDonorId && (
            <>
              <div className="wy-swap-original-row">
                <span>Using {selectedDonorTitle ?? "another source"}</span>
                <button type="button" disabled={busy} onClick={() => { onRestore(); closeAndReturnFocus(); }}>
                  Restore original
                </button>
              </div>
              {stemType === "vocals" && (
                <VocalEntryTimeControl
                  donorId={selectedDonorId}
                  donorTitle={selectedDonorTitle ?? "another source"}
                  durationSeconds={selectedDonorDurationSeconds}
                  entryOffsetMs={selectedDonorEntryOffsetMs}
                  sections={selectedDonorSections}
                  vocalActivityStartsMs={selectedDonorVocalActivityStartsMs}
                  voicedPhraseStartsMs={selectedDonorVoicedPhraseStartsMs}
                  disabled={busy || pending}
                  selectionDeferred={selectionDeferred}
                  onApply={offset=>{if(!canSelect()){deferNotice();return;}onApplyDonorEntryOffset(offset);}}
                />
              )}
            </>
          )}
          {visiblePreparationCandidates.length > 0 && (
            <div className="wy-swap-group">
              <span className="wy-swap-group-label">Separate before swapping</span>
              <div className="wy-swap-prepare-list">
                {visiblePreparationCandidates.map((candidate, index) => {
                  const isProcessing = candidate.status === "processing";
                  const needsRetry = candidate.status === "failed" || candidate.status === "rejected";
                  const starting = preparingTrackIds.has(candidate.id);
                  return (
                    <div className="wy-swap-prepare-row" key={candidate.id}>
                      <span className="wy-swap-prepare-copy">
                        <strong>{candidate.title}</strong>
                        <small>
                          {candidate.artist || "Unknown artist"}
                          {isProcessing
                            ? ` · Separating${candidate.progressLabel === undefined ? "…" : ` · ${candidate.progressLabel}`}`
                            : needsRetry ? " · Previous separation failed" : " · Stems not ready"}
                        </small>
                      </span>
                      {isProcessing ? (
                        <span
                          className="wy-swap-prepare-progress"
                          role="status"
                          data-testid={`live-swap-preparing-${stemType}-${candidate.id}`}
                        >
                          {candidate.progressLabel ?? "Separating…"}
                        </span>
                      ) : (
                        <button
                          ref={index === 0 ? firstPreparationRef : undefined}
                          type="button"
                          className="wy-swap-prepare-action"
                          aria-label={`${needsRetry ? "Retry separation for" : "Separate"} ${candidate.title} for ${stemType}`}
                          data-testid={`prepare-live-swap-${stemType}-${candidate.id}`}
                          disabled={busy || starting}
                          onClick={() => onPrepare(candidate.id)}
                        >
                          {starting ? "Starting…" : needsRetry ? "Retry" : "Separate"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {filteredPreparationCandidates.length > visiblePreparationCandidates.length && (
                <small className="wy-swap-prepare-more">Search to narrow the remaining tracks.</small>
              )}
            </div>
          )}
          {filteredCandidates.length === 0 && filteredPreparationCandidates.length === 0 && (
            <div className="wy-swap-empty">
              <strong>{sourceCount > 0 ? "No matches" : `No ${stemType} sources ready`}</strong>
              <small>
                {sourceCount > 0
                  ? "Try a shorter search."
                  : "Add a track, then separate its stems. Your current mix keeps playing."}
              </small>
              {sourceCount === 0 && <Link href="/waveyard">Open music library</Link>}
            </div>
          )}
          <p className="wy-swap-footnote">BPM and key are compatibility hints, not a similarity or sound-quality score.</p>
        </section>
      )}
      {swapStatus !== null && (
        <small className="wy-swap-status" role="status" data-testid={`live-stem-tempo-${stemType}`}>
          {swapStatus}
        </small>
      )}
    </div>
  );
}
