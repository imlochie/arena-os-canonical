/**
 * Bounded media start.
 *
 * Why this is not a bare `await element.play()`: WebKit can leave that promise
 * pending forever even though the media actually started. It is the same class
 * of browser bug `resumeWithin` documents for AudioContext.resume().
 *
 * Observed in the WebKit browser-timing leg: after the Play control was
 * activated, every stem was unpaused, the audio clock advanced past twelve
 * seconds, the context was "running", and no play() had rejected -- yet the
 * `Promise.allSettled(elements.map((element) => element.play()))` await never
 * settled. `play()` had already been entered and the audio was audible, so the
 * transport sat in `starting` with no playback error and the control stayed
 * aria-busy "Cancel playback start" indefinitely.
 *
 * The bound releases the caller rather than deciding for it, mirroring
 * `resumeWithin`. On expiry the outcome is derived from the media element's own
 * observable state: the element is genuinely producing audio only if it is not
 * paused, has no error, and has decoded data for the current position. A stem
 * that is still paused, or has no current data, is reported as stalled so
 * callers surface an accurate error instead of claiming playback.
 */
export const MEDIA_START_TIMEOUT_MS = 4000;
/** Explicit bank reopen after a retired decoder. Reopening four full-length
 * sources can take longer than ordinary preroll (observed WebKit decoders
 * reached readyState 4 after the old 1.5-second deadline). Use the same bounded
 * readiness budget as media start, never play an incomplete bank, and stop
 * waiting if Pause/Seek or a replacement supersedes this particular request. */
export const PAUSED_BANK_REOPEN_TIMEOUT_MS = MEDIA_START_TIMEOUT_MS;
export async function awaitPausedBankReopen(
  elements: readonly HTMLMediaElement[],
  isCurrent: () => boolean,
  timeoutMs = PAUSED_BANK_REOPEN_TIMEOUT_MS,
): Promise<"ready"|"cancelled"|"stalled"> {
  if (!elements.length || !Number.isFinite(timeoutMs) || timeoutMs<0) return "stalled";
  const deadline=performance.now()+timeoutMs;
  while(true){
    if(!isCurrent())return "cancelled";
    if(elements.some(element=>element.error||!element.paused))return "stalled";
    if(elements.every(element=>element.readyState>=2))return "ready";
    if(performance.now()>=deadline)return "stalled";
    await new Promise<void>(resolve=>setTimeout(resolve,Math.min(12,Math.max(1,deadline-performance.now()))));
  }
}


type StemPreparation = Promise<PromiseSettledResult<unknown>[] | null>;

/** Only the selected, paused deck belongs here. A live swap may deliberately
 * wait for a future beat and must never hold its own playback clock. */
export class StemPlayReadiness {
  private current: StemPreparation | null = null;

  get hasSelection() { return this.current !== null; }

  track(batch: Promise<PromiseSettledResult<unknown>[]>) {
    // A new selection or Restore can supersede a still-downloading stem.
    let release!: () => void;
    const replaced = new Promise<null>((resolve) => { release = () => resolve(null); });
    const pending = Promise.race([batch, replaced]);
    this.current = pending;
    return () => {
      if (this.current === pending) this.current = null;
      release();
    };
  }

  async wait(timeoutMs: number): Promise<void> {
    if (!this.current) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The selected stems are still preparing. Try Play again.")), timeoutMs);
    });
    try {
      while (this.current) {
        const pending: StemPreparation = this.current;
        const results = await Promise.race([pending, timeout]);
        if (pending !== this.current || results === null) continue;
        for (const result of results) {
          if (result.status === "rejected") throw result.reason;
          if (result.value === false) throw new Error("Stem preparation was cancelled. Retry the selected stem.");
        }
        return;
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

export type MediaStartOutcome =
  /** `play()` settled, or the bound expired with audible media. */
  | { status: "started" }
  /** `play()` rejected; the caller classifies the reason. */
  | { status: "blocked"; reason: unknown }
  /** The bound expired with no evidence that this element is producing audio. */
  | { status: "stalled" };

const HAVE_CURRENT_DATA = 2;

function isAudiblyRunning(element: HTMLMediaElement): boolean {
  return !element.paused && element.error === null && element.readyState >= HAVE_CURRENT_DATA;
}

/** play() can unpause a buffered element a full attack before its promise
 * resolves. Only start the fitted buffers in that same turn if every lead
 * channel has accepted Play and can advance without another seek or load. */
export function canStartPreparedLayers(elements: HTMLMediaElement[]): boolean {
  return elements.length > 0 && elements.every(element =>
    isAudiblyRunning(element) && !element.seeking && !element.ended && element.readyState >= 3);
}

/** Do not ask an already positioned HTML decoder to seek to its own clock.
 * WebKit may discard its buffered chunk even for currentTime = currentTime;
 * a real user cue still seeks when its source position materially differs. */
export function seekMediaForStart(element:Pick<HTMLMediaElement,"currentTime"|"seeking">,positionSeconds:number):boolean{
 if(!Number.isFinite(positionSeconds)||positionSeconds<0)return false;
 if(Number.isFinite(element.currentTime)&&Math.abs(element.currentTime-positionSeconds)<=.015)return false;
 element.currentTime=positionSeconds;return true;
}

// Starting five paused HTML media elements before their independent seeks
// complete can leave a permanent offset. Wait once at startup, never on swap.
// Some mobile browsers won't buffer before play(), so retain a bounded fallback.
export function awaitStemPreroll(elements: HTMLMediaElement[], timeoutMs = 1200): Promise<void> {
  const ready = () => elements.every(element =>
    element.error || (!element.seeking && element.readyState >= 3));
  if (elements.length < 2 || ready() || elements.some(element => !element.paused)) return Promise.resolve();
  return new Promise(resolve => {
    const events = ["seeked", "canplay", "error"];
    const finish = () => {
      clearTimeout(timer);
      for (const element of elements) {
        for (const event of events) element.removeEventListener(event, check);
      }
      resolve();
    };
    const check = () => { if (ready()) finish(); };
    const timer = setTimeout(finish, timeoutMs);
    for (const element of elements) {
      for (const event of events) element.addEventListener(event, check);
    }
    check();
  });
}

export function startMediaWithin(
  element: HTMLMediaElement,
  timeoutMs: number = MEDIA_START_TIMEOUT_MS,
): Promise<MediaStartOutcome> {
  return new Promise<MediaStartOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: MediaStartOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      finish(isAudiblyRunning(element) ? { status: "started" } : { status: "stalled" });
    }, timeoutMs);
    let started: Promise<void>;
    try {
      started = element.play();
    } catch (error) {
      // Older engines throw synchronously instead of rejecting.
      finish({ status: "blocked", reason: error });
      return;
    }
    void started.then(
      () => finish({ status: "started" }),
      (reason: unknown) => finish({ status: "blocked", reason }),
    );
  });
}
