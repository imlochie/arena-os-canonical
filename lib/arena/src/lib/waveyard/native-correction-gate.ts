import type { NativeGainEvent } from "./live-stem-layers";

/**
 * Gain on the native-only path of one deck channel (source → inputGain → gate → base gain). The live layer
 * reports the native role's own fades; this gate follows them so the correction is removed as the native
 * starts to leave and returns only after the native gain is back.
 *
 * Semantics (all times are audio-clock seconds):
 * - remove(at): ramp to 0 starting at `at`. No-op when already removed, so a repeated removal never
 *   stretches a running fade.
 * - restore(at): ramp to 1 starting at `at`, where `at` is the moment the native gain is fully back.
 *   No-op when already open (stale or duplicate restore).
 * - cancel(at, held): withdraw future gate events from `at`. A removal that has not started yet is
 *   dropped. A removal whose native gain still holds above zero is restored at `at`. A native that
 *   holds at zero keeps the gate removed.
 *
 * The gate never touches the base (fader/solo) gain, which stays on a separate node.
 */
export const NATIVE_GATE_RAMP_SECONDS = 0.04;

export type GateParam = {
  value: number;
  cancelAndHoldAtTime?(time: number): void;
  cancelScheduledValues(time: number): void;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
};

export class NativeCorrectionGate {
  private open = true;
  private removeStart: number | null = null;

  constructor(private readonly param: GateParam) {}

  get isRemoved(): boolean {
    return !this.open;
  }

  /** Feed one native-gain event for this channel. */
  apply(event: NativeGainEvent) {
    if (event.kind === "cancel") this.cancel(event.at, event.held);
    else if (event.kind === "remove") this.remove(event.at);
    else this.restore(event.at);
  }

  private remove(at: number) {
    if (!this.open && this.removeStart !== null) return;
    this.open = false;
    this.removeStart = at;
    this.schedule(0, at);
  }

  private restore(at: number) {
    if (this.open) return;
    this.open = true;
    this.removeStart = null;
    this.schedule(1, at);
  }

  private cancel(at: number, held: number) {
    this.hold(at);
    if (this.open) return;
    if (this.removeStart !== null && this.removeStart > at) {
      // The native removal never started: nothing was removed, so the gate reopens at its current value.
      this.open = true;
      this.removeStart = null;
      this.param.setValueAtTime(1, at);
      return;
    }
    if (held > 0) {
      // The native holds above zero, so its residue is back: reopen the gate from `at`.
      this.open = true;
      this.removeStart = null;
      this.schedule(1, at);
    }
  }

  private hold(at: number) {
    const p = this.param;
    if (typeof p.cancelAndHoldAtTime === "function") {
      p.cancelAndHoldAtTime(at);
      return;
    }
    const current = p.value;
    p.cancelScheduledValues(at);
    p.setValueAtTime(current, at);
  }

  private schedule(target: number, at: number) {
    this.hold(at);
    this.param.linearRampToValueAtTime(target, at + NATIVE_GATE_RAMP_SECONDS);
  }
}
