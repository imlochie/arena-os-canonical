// Test-only bounded diagnostic. Database snapshots bracket a timer gap; they
// do NOT establish which stage occupied the interval. CPU is this Node process
// (including its threads), not the runner or any separate child process.
export type TimerSample = { wallMs: number; monotonicMs: number; userUs: number; systemUs: number };
const STAGES = ["queued", "preparing", "separating", "validating", "complete", "failed", "cancelled", "queue-unavailable"];
const STATUSES = ["queued", "preparing", "processing", "finalizing", "complete", "failed", "cancelled"];
const PHASES = ["1/4", "2/4", "3/4", "4/4"];
const KINDS = ["model-pass", "chunk"];
const finiteBoundedInt = (value: unknown, max: number) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;
const member = (value: unknown, allowed: readonly string[]) =>
  typeof value === "string" && allowed.includes(value) ? value : null;

type ProgressObservation = {
  readStartedWallMs: number;
  observedWallMs: number;
  stage: string | null;
  status: string | null;
  phase: string | null;
  model: string | null;
  kind: string | null;
  done: number | null;
  total: number | null;
  percent: number | null;
};

function interval(previous: TimerSample, next: TimerSample) {
  return {
    startWallMs: previous.wallMs,
    endWallMs: next.wallMs,
    wallGapMs: next.wallMs - previous.wallMs,
    monotonicGapMs: next.monotonicMs - previous.monotonicMs,
    processUserCpuMs: (next.userUs - previous.userUs) / 1000,
    processSystemCpuMs: (next.systemUs - previous.systemUs) / 1000,
  };
}
export function createTimerGapDiagnostic(initial: TimerSample, pinnedModelIds: readonly string[]) {
  let last = initial;
  let mostRecentProgress: ProgressObservation | null = null;
  let progressAtLastTick: ProgressObservation | null = null;
  let worst: (ReturnType<typeof interval> & {
    progressBefore: ProgressObservation | null;
    progressAfter: ProgressObservation | null;
  }) | null = null;
  let ticks = 0;
  return {
    observeProgress(readStartedWallMs: number, observedWallMs: number, stage: unknown, status: unknown, progress: unknown) {
      const p = progress && typeof progress === "object" ? progress as Record<string, unknown> : {};
      const observation: ProgressObservation = {
        readStartedWallMs, observedWallMs,
        stage: member(stage, STAGES), status: member(status, STATUSES),
        phase: member(p.phase, PHASES), model: member(p.model, pinnedModelIds),
        kind: member(p.kind, KINDS), done: finiteBoundedInt(p.done, 1_000_000),
        total: finiteBoundedInt(p.total, 1_000_000), percent: finiteBoundedInt(p.percent, 100),
      };
      // A DB query started inside the gap is not proof of post-gap state.
      if (worst && !worst.progressAfter && readStartedWallMs >= worst.endWallMs) {
        worst.progressAfter = observation;
      }
      mostRecentProgress = observation;
    },
    tick(next: TimerSample) {
      const gap = next.wallMs - last.wallMs;
      if (gap > (worst?.wallGapMs ?? 0)) {
        worst = {
          ...interval(last, next),
          progressBefore: progressAtLastTick,
          progressAfter: null,
        };
      }
      last = next;
      progressAtLastTick = mostRecentProgress && mostRecentProgress.observedWallMs <= next.wallMs
        ? mostRecentProgress : null;
      ticks += 1;
    },
    finish(drainFinished: TimerSample) {
      return {
        schemaVersion: 1,
        ticks,
        worst,
        monitoredInterval: interval(initial, drainFinished),
        // Last partial interval does not count as a tick or change the gate.
        unsampledTail: interval(last, drainFinished),
        interpretation: "Worst observed Date.now() timer gap; monotonic time and process CPU are corroborating diagnostics only. Progress is a sampled DB bracket, not proof of a specific blocking operation. Process CPU excludes separate child processes.",
      };
    },
  };
}
