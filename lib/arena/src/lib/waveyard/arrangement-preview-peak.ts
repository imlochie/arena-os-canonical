import { OutputPeakLimiter } from "./output-peak-limiter";

const readiness = new WeakMap<AudioContext, Promise<void>>();

export function ensureArrangementPeakWorklet(context: AudioContext, url: string): Promise<void> {
  if (!context.audioWorklet || typeof AudioWorkletNode === "undefined" || typeof context.createStereoPanner !== "function") {
    return Promise.reject(new Error("Protected Studio playback requires AudioWorklet and stereo panning. Use a current browser and retry."));
  }
  const existing = readiness.get(context);
  if (existing) return existing;
  const loading = context.audioWorklet.addModule(url).catch(() => {
    if (readiness.get(context) === loading) readiness.delete(context);
    throw new Error("Protected Studio output could not be loaded. Playback was not started. Retry Preview arrangement.");
  });
  readiness.set(context, loading);
  return loading;
}

export function createArrangementPeakOutput(context: AudioContext, input: GainNode, failed: () => void) {
  input.channelCount = 2;
  input.channelCountMode = "explicit";
  const output = new AudioWorkletNode(context, "waveyard-output-peak", {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
  });
  output.onprocessorerror = failed;
  try {
    input.connect(output);
    output.connect(context.destination);
  } catch (error) {
    input.disconnect();
    output.disconnect();
    throw error;
  }
  return output;
}

export function arrangementPeakDelayMs(sampleRate: number): number {
  return new OutputPeakLimiter(sampleRate).delayFrames * 1000 / sampleRate;
}

/** The programme cursor is delayed by the actual linked-peak processor. */
export function arrangementAudiblePositionMs(originMs: number, elapsedMs: number, delayMs: number, endMs = Infinity) {
  return Math.min(endMs, originMs + Math.max(0, elapsedMs - delayMs));
}
