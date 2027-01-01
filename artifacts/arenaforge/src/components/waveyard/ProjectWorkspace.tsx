"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { StudioCore } from "./StudioCore";
import { SourceAnalysisSummary } from "./studio/SourceAnalysisSummary";
import { SourceSectionSummary } from "./studio/SourceSectionSummary";
import { VocalAnalysisSummary } from "./studio/VocalAnalysisSummary";
import type { Source, SourceAnalysis, SourceSectionAnalysis, Stem } from "./studio/types";
import { prepareStemEngine } from "@workspace/arena/lib/waveyard/separation/client";
import { separationTargetOptions } from "@workspace/arena/lib/waveyard/separation/modes";
import { PublicationPanel } from "./PublicationPanel";
import { WaveyardHandoffPanel } from "./WaveyardHandoffPanel";
import { evaluateAutomaticBuildFinalization } from "@workspace/arena/lib/waveyard/automatic-build-finalization";
import {
  formatSeparationProgressPhase,
  isMultiPassSeparationPhase,
} from "@workspace/arena/lib/waveyard/library/model";
import { separationDeviceHint, separationDeviceLabel } from "@workspace/arena/lib/waveyard/separation/device-status";

type ProjectData = {
  project: {
    title: string;
    description: string;
    licenseCode: string;
    visibility: string;
    publicationStatus: string;
    moderationStatus: string;
  };
  role: "viewer" | "contributor" | "editor" | "owner";
  build?: { id: string; status: "processing" | "complete" | "failed"; stage: string; requestedSourceCount: number; acceptedSourceCount: number; failedSourceCount: number; remixSessionId: string | null; errorMessage: string | null } | null;
  stems: Stem[];
  studioSources?: Source[];
  waveforms: any[];
  waveformJobs: Array<{
    id: string;
    status: string;
    stage: string;
    errorCode?: string | null;
    errorMessage: string | null;
  }>;
  jobs: Array<{
    id: string;
    sourceAssetId: string;
    status: string;
    stage: string;
    errorMessage: string | null;
    errorCode: string | null;
    metadata: string | null;
    model: string;
    requestedDevice: string;
    resolvedDevice: string | null;
  }>;
  sources: Source[];
};

const AUDIO_ACCEPT = "audio/wav,audio/mpeg,audio/flac,audio/mp4,audio/aac,audio/ogg,.wav,.mp3,.flac,.m4a,.aac,.ogg";

/** Separation pass or chunk progress, when the engine has reported it. */
function parseJobProgress(metadata: string | null): {
  done: number;
  total: number;
  percent: number;
  phase?: string;
  kind?: "model-pass" | "chunk";
  multiPass?: boolean;
} | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as {
      progress?: { done?: unknown; total?: unknown; percent?: unknown; phase?: unknown; kind?: unknown; model?: unknown };
    };
    const progress = parsed?.progress;
    if (
      progress === null || typeof progress !== "object" ||
      typeof progress.done !== "number" || typeof progress.total !== "number" ||
      typeof progress.percent !== "number" || progress.total <= 0
    ) {
      return null;
    }
    return {
      done: progress.done,
      total: progress.total,
      percent: Math.min(100, Math.max(0, progress.percent)),
      ...(typeof progress.phase === "string"
        ? { phase: formatSeparationProgressPhase(progress.phase, progress.model) ?? progress.phase }
        : {}),
      ...(progress.kind === "model-pass" || progress.kind === "chunk" ? { kind: progress.kind } : {}),
      ...(isMultiPassSeparationPhase(progress.phase) ? { multiPass: true } : {}),
    };
  } catch {
    return null;
  }
}

export function ProjectWorkspace({
  projectId,
  initialView,
}: {
  projectId: string;
  initialView?: "studio";
}) {
  const [data, setData] = useState<ProjectData | null>(null);
  const [openStudio, setOpenStudio] = useState(initialView === "studio");
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [addingSource, setAddingSource] = useState(false);
  const [selectedSourceName, setSelectedSourceName] = useState("");
  const [sourceMessage, setSourceMessage] = useState<string | null>(null);
  const [passthroughBusy, setPassthroughBusy] = useState(false);
  const [preparingEngine, setPreparingEngine] = useState(false);
  const [processorNotice, setProcessorNotice] = useState<string | null>(null);
  const processorChecked = useRef(false);
  const studioFocusHandled = useRef(false);

  useEffect(() => {
    if (initialView === "studio" || new URLSearchParams(window.location.search).get("view") === "studio") {
      setOpenStudio(true);
    }
  }, [initialView]);

  useEffect(() => {
    if (!openStudio || !data?.stems.length || studioFocusHandled.current) return;
    const frame = window.requestAnimationFrame(() => {
      const editor = document.getElementById("studio-editor");
      if (!editor) return;
      editor.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
      editor.focus({ preventScroll: true });
      studioFocusHandled.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [data?.stems.length, openStudio]);

  const finalizingBuild = useRef<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let retryDelay = 2_500;
    const retry = () => {
      if (disposed) return;
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, 30_000);
      timer = setTimeout(() => void load(), delay);
    };
    const load = async () => {
      let response: Response;
      try {
        response = await fetch(`/api/waveyard/projects/${projectId}`, {
          cache: "no-store",
        });
      } catch {
        if (disposed) return;
        setError("Project status could not be refreshed. Retrying automatically…");
        retry();
        return;
      }
      if (disposed) return;
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(json.error ?? "Project could not be opened.");
        if (response.status === 429 || response.status >= 500) retry();
        return;
      }
      setError(null);
      retryDelay = 2_500;
      setData(json);
      const sourcesAwaitingSectionLifecycle = (json.sources ?? []).some(
        (source: { analysis?: { status?: string } | null; sectionAnalysis?: { status?: string } | null }) =>
          source.analysis?.status === "complete" && !source.sectionAnalysis,
      );
      const active = sourcesAwaitingSectionLifecycle || [
        ...(json.jobs ?? []),
        ...(json.waveformJobs ?? []),
        ...(json.sources ?? [])
          .flatMap((source: { analysis?: { status?: string } | null; sectionAnalysis?: { status?: string } | null; eventAnalysis?: { status?: string } | null; harmonyAnalysis?: { status?: string } | null }) => [source.analysis, source.sectionAnalysis, source.eventAnalysis, source.harmonyAnalysis])
          .filter(Boolean),
        ...(json.stems ?? []).flatMap((stem: { drumAnalysis?: { status?: string } | null; vocalAnalysis?: { status?: string } | null }) => [stem.drumAnalysis, stem.vocalAnalysis]).filter(Boolean),
      ].some(
        (job: { status: string }) =>
          ["queued", "preparing", "processing", "finalizing"].includes(
            job.status,
          ),
      );
      if (active) timer = setTimeout(() => void load(), 2_500);
      if (active && !processorChecked.current) {
        processorChecked.current = true;
        void (async () => {
          try {
            const response = await fetch("/api/waveyard/processing-status", { cache: "no-store" });
            const body = await response.json();
            if (response.ok && (body.mode === "none" || (body.mode === "in-process" && body.localWorker === null))) {
              setProcessorNotice(body.explanation ?? "Processing is waiting — no processor is running.");
            } else {
              setProcessorNotice(null);
            }
          } catch {
            setProcessorNotice(null); // the status endpoint itself is unavailable — not our claim to make
          }
        })();
      }
    };
    void load();
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
    };
  }, [projectId, refresh]);

  useEffect(() => {
    const build = data?.build;
    if (!data || !build || build.status !== "processing" || finalizingBuild.current === build.id) return;
    const processing = data.jobs.some((job) => ["queued", "preparing", "processing", "finalizing"].includes(job.status));
    const finalization = evaluateAutomaticBuildFinalization({
      acceptedSourceCount: build.acceptedSourceCount,
      persistedFailedSourceCount: build.failedSourceCount,
      processing,
      failedJobSourceIds: data.jobs
        .filter((job) => job.status === "failed")
        .map((job) => job.sourceAssetId),
      sources: data.sources.map((source) => ({
        id: source.id,
        analysisStatus: source.analysis?.status,
        sectionStatus: source.sectionAnalysis?.status,
        hasRealStems: data.stems.some((stem) => stem.sourceAssetId === source.id),
      })),
    });
    if (finalization.stage !== build.stage || finalization.failedSourceCount !== build.failedSourceCount || finalization.reportedAcceptedSourceCount !== build.acceptedSourceCount) void fetch(`/api/waveyard/projects/${projectId}/builds`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ buildId: build.id, status: finalization.expectedReadySourceCount ? "processing" : "failed", stage: finalization.expectedReadySourceCount ? finalization.stage : "failed", acceptedSourceCount: finalization.reportedAcceptedSourceCount, failedSourceCount: finalization.failedSourceCount, errorMessage: finalization.expectedReadySourceCount ? null : "No source completed the build pipeline." }) });
    if (!finalization.canBuildAutomaticRemix) return;
    finalizingBuild.current = build.id;
    void (async () => {
      const automatic = await fetch(`/api/waveyard/projects/${projectId}/automatic-remixes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ variant: "original" }) });
      const body = await automatic.json().catch(() => ({}));
      await fetch(`/api/waveyard/projects/${projectId}/builds`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ buildId: build.id, status: automatic.ok ? "complete" : "failed", stage: automatic.ok ? "ready" : "failed", acceptedSourceCount: build.acceptedSourceCount, failedSourceCount: build.failedSourceCount, remixSessionId: automatic.ok ? body.remix?.id : null, errorMessage: automatic.ok ? null : body.error ?? "Waveyard could not build the initial arrangement." }) });
      setRefresh((value) => value + 1);
    })();
  }, [data, projectId]);

    async function arrangeUnseparatedSource(sourceAssetId: string) {
    setPassthroughBusy(true);
    try {
      const response = await fetch("/api/stems/passthrough", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceAssetId }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) setSourceMessage(body.error ?? "Unseparated source track could not be created.");
      else setSourceMessage("Queued the full unseparated source as one track (engine: passthrough-unseparated).");
    } catch {
      setSourceMessage("The source could not reach the server. Your original audio is unchanged; try again when connected.");
    } finally {
      setPassthroughBusy(false);
      setRefresh((value) => value + 1);
    }
  }

async function prepareEngine(model: string, jobId: string) {
    setPreparingEngine(true);
    setError(null);
    try {
      const result = await prepareStemEngine(model);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // The seed already re-enqueued the failed separations it could fix;
      // fall back to an explicit retry when it found none.
      if (result.requeued > 0) setRefresh((value) => value + 1);
      else await retry(jobId);
    } catch {
      setError("The stem engine could not be prepared. Check your connection and try again.");
    } finally {
      setPreparingEngine(false);
    }
  }

  async function postRetry(path: string, fallbackError: string, networkError: string): Promise<{ ok: boolean; message?: string }> {
    setRetrying(true);
    setError(null);
    try {
      const response = await fetch(path, { method: "POST" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = json.error ?? fallbackError;
        setError(message);
        return { ok: false, message };
      }
      setRefresh((value) => value + 1);
      return { ok: true };
    } catch {
      setError(networkError);
      return { ok: false, message: networkError };
    } finally {
      setRetrying(false);
    }
  }

  async function retry(jobId: string) {
    await postRetry(
      `/api/jobs/${jobId}/retry`,
      "Retry could not be started.",
      "Separation retry could not reach the server. Your source audio remains available; check your connection and try again.",
    );
  }

  async function retryWaveform(jobId: string) {
    const result = await postRetry(
      `/api/waveform-jobs/${jobId}/retry`,
      "Waveform retry could not be started.",
      "Waveform retry could not reach the server. Audio remains available; check your connection and try again.",
    );
    if (!result.ok && /Waveform retry could not be (started|queued)\./.test(result.message ?? "")) {
      const message = "Waveform processing is still unavailable. Audio playback remains available; try again later.";
      setError(message);
      return { ok: false, message };
    }
    return result;
  }

  async function retryAnalysis(analysis: SourceAnalysis) {
    await postRetry(
      `/api/source-analyses/${analysis.id}/retry`,
      "Analysis retry could not be started.",
      "Analysis retry could not reach the server. Try again when connected.",
    );
  }

  async function retrySectionAnalysis(analysis: SourceSectionAnalysis) {
    await postRetry(
      `/api/source-section-analyses/${analysis.id}/retry`,
      "Structural analysis retry could not be started.",
      "Structural analysis retry could not reach the server. Try again when connected.",
    );
  }

  async function requestVocalAnalysis(stemId: string) {
    try {
      const response = await fetch(`/api/stems/${stemId}/vocal-analysis`, { method: "POST" });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) return json.error ?? "Could not queue isolated-vocal analysis.";
      setRefresh((value) => value + 1);
      return null;
    } catch {
      return "Vocal analysis could not reach the server. Try again when connected.";
    }
  }

  async function addSource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const selected = new FormData(form).get("file");
    if (!(selected instanceof File) || selected.size <= 0) {
      setSourceMessage("Choose an audio file to add to this private project.");
      return;
    }
    setAddingSource(true);
    setSourceMessage(null);
    const payload = new FormData();
    payload.set("projectId", projectId);
    payload.set("file", selected);
    payload.set("device", "auto");
    const target = new FormData(form).get("separationTarget");
    if (target !== null && String(target) !== "") payload.set("model", String(target)); // empty = machine default
    try {
      const response = await fetch("/api/uploads", { method: "POST", body: payload });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setSourceMessage(body.error ?? "The additional source could not be queued.");
        return;
      }
      form.reset();
      setSelectedSourceName("");
      setSourceMessage(`Queued ${selected.name}. It separates into stems on this machine — you can keep this page open or come back later.`);
      setRefresh((value) => value + 1);
    } catch (error) {
      setSourceMessage(error instanceof Error
        ? `Could not queue ${selected.name}: ${error.message}. Your selected file is still available to retry.`
        : `Could not queue ${selected.name}. Your selected file is still available to retry.`);
    } finally {
      setAddingSource(false);
    }
  }

  if (!data) {
    return error
      ? <p className="error" role="alert">{error}</p>
      : <p className="notice">Opening private studio…</p>;
  }

  const latest = data.jobs.at(-1);
  const editable = data.role === "owner" || data.role === "editor";
  return (
    <>
      {error && <p className="error" role="alert" data-testid="project-workspace-error">{error}</p>}
      <header className="project-header">
        <div>
          <span className="eyebrow">Private project</span>
          <h1>{data.project.title}</h1>
          <p>{data.project.description || "No description yet."}</p>
        </div>
        {latest && (
          <div className="stage" data-testid="job-stage">
            {latest.status.toUpperCase()} · {latest.stage}
            {latest.resolvedDevice && (
              <span
                data-testid="job-device-status"
                aria-label={separationDeviceLabel(latest.requestedDevice, latest.resolvedDevice) ?? undefined}
                title={separationDeviceHint(latest.requestedDevice, latest.resolvedDevice) ?? undefined}
              >
                {" · "}{separationDeviceLabel(latest.requestedDevice, latest.resolvedDevice)}
              </span>
            )}
          </div>
        )}
      </header>
      <WaveyardHandoffPanel
        waveyardProjectId={projectId}
        projectTitle={data.project.title}
        projectDescription={data.project.description}
        editable={editable}
      />
      {processorNotice && (
        <section className="build-progress failed processor-notice" role="alert" data-testid="processor-notice">
          <span className="eyebrow">Processing is waiting — honestly</span>
          <h2>No processor is running for this deployment</h2>
          <p>{processorNotice}</p>
        </section>
      )}
      {data.build && <section className={`build-progress ${data.build.status}`} aria-label="Build progress" data-testid="build-progress"><span className="eyebrow">Waveyard build</span><h2>{({ "resolving-sources": "Resolving sources", separating: "Separating", understanding: "Understanding", "finding-structure": "Finding structure", building: "Building", ready: "Ready", failed: "Build needs attention" } as Record<string, string>)[data.build.stage] ?? "Building"}</h2><p>{data.build.status === "complete" ? "Your automatic starting arrangement is ready in Play." : data.build.status === "failed" ? data.build.errorMessage ?? "No sources could complete the build." : `${data.build.acceptedSourceCount} source${data.build.acceptedSourceCount === 1 ? "" : "s"} accepted${data.build.failedSourceCount ? ` · ${data.build.failedSourceCount} source failure${data.build.failedSourceCount === 1 ? "" : "s"}` : ""}`}</p><div className="build-progress-steps"><span className={data.build.stage === "resolving-sources" ? "active" : ""}>Sources</span><span className={["separating", "understanding", "finding-structure", "building", "ready"].includes(data.build.stage) ? "active" : ""}>Stems</span><span className={["understanding", "finding-structure", "building", "ready"].includes(data.build.stage) ? "active" : ""}>Structure</span><span className={["building", "ready"].includes(data.build.stage) ? "active" : ""}>Build</span><span className={data.build.stage === "ready" ? "active" : ""}>Play</span></div></section>}
      {editable && data.build?.status !== "complete" && (
        <section className="add-source-panel" aria-label="Add source audio">
          <div>
            <span className="eyebrow">Two-source workflow</span>
            <h2>Add source audio</h2>
            <p>Queue another private song in this project. It uses the same validated local separation pipeline and never replaces an existing source.</p>
          </div>
          <form className="add-source-form" onSubmit={(event) => void addSource(event)}>
            <label>Separate into
              <select name="separationTarget" aria-label="Separation target" defaultValue="">
                {separationTargetOptions().map((target) => (
                  <option key={target.id} value={target.id}>{target.label}</option>
                ))}
              </select>
            </label>
            <label>
              Add source audio
              <input
                aria-label="Add source audio"
                name="file"
                type="file"
                accept={AUDIO_ACCEPT}
                disabled={addingSource}
                onChange={(event: ChangeEvent<HTMLInputElement>) => setSelectedSourceName(event.target.files?.[0]?.name ?? "")}
              />
            </label>
            {selectedSourceName && <small>Selected: {selectedSourceName}</small>}
            <button className="button" disabled={addingSource}>
              {addingSource ? "Queuing source…" : "Separate added source"}
            </button>
          </form>
          {sourceMessage && <p className={sourceMessage.startsWith("Queued") ? "notice" : "error"} role="status">{sourceMessage}</p>}
        </section>
      )}
      {data.build?.status !== "complete" && <section className="project-sources" aria-label="Project sources">
        <div className="panel-title"><h2>Sources</h2><span>{data.sources.length} private source{data.sources.length === 1 ? "" : "s"}</span></div>
        {data.sources.map((source, index) => {
          const sourceStems = data.stems.filter(
            (stem: { sourceAssetId: string }) => stem.sourceAssetId === source.id,
          );
          return (
            <article className="project-source" data-testid={`project-source-${source.id}`} key={source.id}>
              <div className="project-source-head">
                <span>Source {index + 1}</span>
                <b>{source.originalFilename}</b>
                <small>Stems: {sourceStems.length ? sourceStems.map((stem: { stemType: string }) => `${stem.stemType[0].toUpperCase()}${stem.stemType.slice(1)}`).join(" · ") : "Pending validation"}</small>
                {!sourceStems.length && editable && (
                  <button
                    className="button secondary"
                    disabled={passthroughBusy}
                    onClick={() => void arrangeUnseparatedSource(source.id)}
                    title="Arrangement tracks bind to stems; you can also arrange the full, unseparated source right away — it is labeled as such."
                  >
                    {passthroughBusy ? "Adding…" : "Use unseparated source"}
                  </button>
                )}
              </div>
              <SourceAnalysisSummary
                source={source}
                sourceStems={sourceStems}
                corroborationOwner={data.role==="owner"}
                onRetry={editable ? (analysis) => void retryAnalysis(analysis) : undefined}
              />
              <SourceSectionSummary
                source={source}
                onRetry={editable ? (analysis) => void retrySectionAnalysis(analysis) : undefined}
              />
              {sourceStems.filter((stem): stem is Stem => stem.stemType === "vocals").map((stem) => <VocalAnalysisSummary key={stem.id} stem={stem} editable={editable} onRequestAnalysis={() => requestVocalAnalysis(stem.id)} />)}
            </article>
          );
        })}
      </section>}
      {latest?.status === "failed" && (
        <div>
          <p className="error" role="alert">
            Separation failed:{" "}
            {latest.errorMessage || "No safe error detail was recorded."} Source
            audio remains stored; no stems were marked complete.
          </p>
          {editable && latest.errorCode === "separation_unavailable" && (
            <button
              className="button"
              disabled={preparingEngine}
              onClick={() => void prepareEngine(latest.model, latest.id)}
            >
              {preparingEngine ? "Preparing stem engine…" : "Prepare stem engine (one-time download)"}
            </button>
          )}
          {editable && latest.errorCode !== "separation_unavailable" && (
            <button
              className="button"
              disabled={retrying}
              onClick={() => void retry(latest.id)}
            >
              {retrying ? "Retrying…" : "Retry separation"}
            </button>
          )}
        </div>
      )}
      {latest && latest.status !== "complete" && latest.status !== "failed" && (
        <p className="notice">
          {(() => {
            const progress = parseJobProgress(latest.metadata);
            if (latest.stage === "separating" && progress) {
              if (progress.kind === "model-pass" && progress.phase) {
                return progress.multiPass
                  ? `${progress.phase} starting. Each stem pass takes a different amount of time.`
                  : `${progress.phase} in progress · ${progress.percent}%. Keep this page open or return later.`;
              }
              if (progress.kind === "chunk") {
                return progress.multiPass
                  ? `Separating · ${progress.phase ?? "current pass"} · chunk ${progress.done} of ${progress.total}. Pass times vary.`
                  : `Separating — ${progress.percent}% · ${progress.phase ?? "in progress"} · chunk ${progress.done} of ${progress.total}. Keep this page open or return later.`;
              }
              return `Separating — ${progress.percent}% (part ${progress.done} of ${progress.total}). Keep this page open or return later.`;
            }
            return `Separation is at the “${latest.stage}” stage. Keep this page open or return later.`;
          })()}
        </p>
      )}
      <PublicationPanel
        projectId={projectId}
        editable={data.role === "owner" || data.role === "editor"}
      />
      {data.stems.length ? (
        <StudioCore
          editorId="studio-editor"
          projectId={projectId}
          remixSessionId={data.build?.remixSessionId}
          stems={data.stems}
          sources={data.studioSources ?? data.sources}
          initialPresentation={openStudio ? "studio" : undefined}
          onDerivedAnalysisRequested={() => setRefresh((value) => value + 1)}
          onRetryWaveformJob={retryWaveform}
        />
      ) : (
        <div className="hero-card">
          <h2>Stems will appear here only after validation.</h2>
          <p>
            The source is never replaced. Waveyard waits for real Demucs output,
            decodability, and signal checks before exposing Studio controls.
          </p>
        </div>
      )}
      {data.waveformJobs?.some(
        (job) => job.status !== "complete" && job.status !== "failed",
      ) && (
        <p className="notice">
          Waveforms are still being generated. Studio renders peaks only
          after a real decoded waveform artifact is stored and validated.
        </p>
      )}
      {data.waveformJobs
        ?.filter((job) => job.status === "failed")
        .map((job) => (
          <div key={job.id}>
            <p className="error" role="alert">
              {job.errorCode === "queue_unavailable" || job.stage === "queue-unavailable"
                ? "Waveform generation could not be queued because processing is unavailable. Audio playback and downloads remain available; no substitute peaks are drawn."
                : <>Waveform generation failed at {job.stage}:{" "}
                  {job.errorMessage || "No safe error detail was recorded."} Audio
                  playback/download remains available; no substitute peaks are
                  drawn.</>}
            </p>
            {editable && <button
              type="button"
              className="button secondary"
              disabled={retrying}
              onClick={() => void retryWaveform(job.id)}
            >
              {retrying ? "Retrying…" : "Retry waveform"}
            </button>}
          </div>
        ))}
      <p className="notice" style={{ marginTop: 22 }}>
        License: {data.project.licenseCode} · Visibility:{" "}
        {data.project.visibility} · original stems remain private and
        non-destructive.
      </p>
    </>
  );
}
