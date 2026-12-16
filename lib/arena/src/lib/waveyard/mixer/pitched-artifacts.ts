/**
 * Detect sustained, prominent spectral tones that have no note-truth
 * explanation in a rendered passage. Without sufficiently confident note
 * truth this check abstains; a clean score is never inferred from silence or
 * from a global key estimate.
 */

export type PitchedTruthEvent = {
  startMs: number;
  endMs: number;
  midi: number;
  confidence: number;
};

export type PitchedArtifactResult = {
  status: "pass" | "fail" | "unavailable";
  reason: string;
  analyzedWindows: number;
  confidence: number | null;
  suspiciousSegments: Array<{
    startMs: number;
    endMs: number;
    frequencyHz: number;
    nearestMidi: number;
    peakShare: number;
    prominenceDb: number;
  }>;
};

const FFT_SIZE = 8192;
const HOP_SIZE = FFT_SIZE / 2;
const MIN_FREQUENCY_HZ = 20;
const MAX_FREQUENCY_HZ = 6_000;
const MIN_PEAK_SHARE = 0.01;
const MIN_PROMINENCE_DB = 6;
const MIN_SUSTAINED_WINDOWS = 4;
const MIN_TRUTH_CONFIDENCE = 0.8;

function fft(real: Float64Array, imaginary: Float64Array): void {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j]!, real[i]!];
      [imaginary[i], imaginary[j]] = [imaginary[j]!, imaginary[i]!];
    }
  }

  for (let span = 2; span <= size; span <<= 1) {
    const angle = (-2 * Math.PI) / span;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let start = 0; start < size; start += span) {
      let twiddleReal = 1;
      let twiddleImaginary = 0;
      const half = span >> 1;
      for (let offset = 0; offset < half; offset += 1) {
        const even = start + offset;
        const odd = even + half;
        const oddReal = real[odd]! * twiddleReal - imaginary[odd]! * twiddleImaginary;
        const oddImaginary = real[odd]! * twiddleImaginary + imaginary[odd]! * twiddleReal;
        real[odd] = real[even]! - oddReal;
        imaginary[odd] = imaginary[even]! - oddImaginary;
        real[even] = real[even]! + oddReal;
        imaginary[even] = imaginary[even]! + oddImaginary;
        const nextReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary;
        twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal;
        twiddleReal = nextReal;
      }
    }
  }
}

function isExplainedByTruth(frequencyHz: number, truth: readonly PitchedTruthEvent[]): boolean {
  for (const event of truth) {
    const fundamental = 440 * 2 ** ((event.midi - 69) / 12);
    // Accept the note and ordinary harmonic partials. This avoids flagging
    // bright instruments simply because a partial is stronger than a sine-like
    // fundamental.
    for (let harmonic = 1; harmonic <= 8; harmonic += 1) {
      const expectedHz = fundamental * harmonic;
      const cents = Math.abs(1200 * Math.log2(frequencyHz / expectedHz));
      if (cents <= 38) return true;
    }
  }
  return false;
}

function analyzeWindow(
  interleaved: Float32Array,
  frameStart: number,
  sampleRate: number,
  truth: readonly PitchedTruthEvent[],
): Array<{ frequencyHz: number; nearestMidi: number; peakShare: number; prominenceDb: number }> {
  const real = new Float64Array(FFT_SIZE);
  const imaginary = new Float64Array(FFT_SIZE);
  let timeEnergy = 0;
  for (let i = 0; i < FFT_SIZE; i += 1) {
    const frame = frameStart + i;
    const mono = (interleaved[frame * 2]! + interleaved[frame * 2 + 1]!) * 0.5;
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
    const sample = mono * window;
    real[i] = sample;
    timeEnergy += sample * sample;
  }
  if (timeEnergy < 1e-12) return [];
  fft(real, imaginary);

  const half = FFT_SIZE >> 1;
  let totalPower = 0;
  const power = new Float64Array(half + 1);
  for (let bin = 1; bin < half; bin += 1) {
    const value = real[bin]! * real[bin]! + imaginary[bin]! * imaginary[bin]!;
    power[bin] = value;
    totalPower += value;
  }
  if (totalPower <= 1e-12) return [];

  const minBin = Math.max(2, Math.ceil((MIN_FREQUENCY_HZ * FFT_SIZE) / sampleRate));
  const maxBin = Math.min(half - 2, Math.floor((MAX_FREQUENCY_HZ * FFT_SIZE) / sampleRate));
  const peaks: Array<{ bin: number; value: number; share: number; prominenceDb: number }> = [];
  for (let bin = minBin; bin <= maxBin; bin += 1) {
    const value = power[bin]!;
    if (value < power[bin - 1]! || value < power[bin + 1]!) continue;
    const neighbor = Math.max(power[bin - 3]!, power[bin + 3]!, 1e-20);
    const prominenceDb = 10 * Math.log10(value / neighbor);
    const share = value / totalPower;
    if (share < MIN_PEAK_SHARE || prominenceDb < MIN_PROMINENCE_DB) continue;
    peaks.push({ bin, value, share, prominenceDb });
  }
  return peaks
    .sort((a, b) => b.value - a.value)
    .map((peak) => {
      const left = Math.log(Math.max(power[peak.bin - 1]!, 1e-20));
      const center = Math.log(Math.max(power[peak.bin]!, 1e-20));
      const right = Math.log(Math.max(power[peak.bin + 1]!, 1e-20));
      const curvature = left - 2 * center + right;
      const binOffset = Math.abs(curvature) > 1e-12 ? 0.5 * (left - right) / curvature : 0;
      const frequencyHz = ((peak.bin + Math.max(-0.5, Math.min(0.5, binOffset))) * sampleRate) / FFT_SIZE;
      return {
        frequencyHz,
        nearestMidi: Math.round(69 + 12 * Math.log2(frequencyHz / 440)),
        peakShare: peak.share,
        prominenceDb: peak.prominenceDb,
      };
    })
    .filter((peak) => !isExplainedByTruth(peak.frequencyHz, truth));
}

export function measureUnexplainedPitchedContent(
  interleavedStereo: Float32Array,
  sampleRate: number,
  truth: readonly PitchedTruthEvent[] | null,
): PitchedArtifactResult {
  if (!truth || truth.some((event) => !Number.isFinite(event.confidence)
    || event.confidence < MIN_TRUTH_CONFIDENCE || event.confidence > 1)) {
    return {
      status: "unavailable",
      reason: `Confident note-level truth (>= ${MIN_TRUTH_CONFIDENCE}) is required; no clean result is inferred.`,
      analyzedWindows: 0,
      confidence: null,
      suspiciousSegments: [],
    };
  }
  if (!Number.isInteger(sampleRate) || sampleRate <= 0 || interleavedStereo.length % 2 !== 0) {
    return { status: "unavailable", reason: "Stereo PCM or sample rate is malformed.", analyzedWindows: 0, confidence: null, suspiciousSegments: [] };
  }
  const frames = interleavedStereo.length / 2;
  if (frames < FFT_SIZE) {
    return { status: "unavailable", reason: "The rendered passage is shorter than one spectral window.", analyzedWindows: 0, confidence: null, suspiciousSegments: [] };
  }
  const suspiciousSegments: PitchedArtifactResult["suspiciousSegments"] = [];
  const runs = new Map<number, Array<{ frameStart: number; peak: ReturnType<typeof analyzeWindow>[number] }>>();
  let analyzedWindows = 0;

  const flushRun = (midi: number) => {
    const run = runs.get(midi) ?? [];
    if (run.length >= MIN_SUSTAINED_WINDOWS) {
      const peaks = run.map((item) => item.peak);
      const strongest = peaks.reduce((best, item) => item.peakShare > best.peakShare ? item : best);
      suspiciousSegments.push({
        startMs: (run[0]!.frameStart / sampleRate) * 1000,
        endMs: ((run[run.length - 1]!.frameStart + FFT_SIZE) / sampleRate) * 1000,
        frequencyHz: +strongest.frequencyHz.toFixed(1),
        nearestMidi: strongest.nearestMidi,
        peakShare: +strongest.peakShare.toFixed(4),
        prominenceDb: +strongest.prominenceDb.toFixed(1),
      });
    }
    runs.delete(midi);
  };

  for (let start = 0; start + FFT_SIZE <= frames; start += HOP_SIZE) {
    analyzedWindows += 1;
    const windowStartMs = (start / sampleRate) * 1000;
    const windowEndMs = ((start + FFT_SIZE) / sampleRate) * 1000;
    // A spectral frame contains samples from the entire window. Note truth
    // must use that same interval; checking only the frame center falsely
    // labels legitimate release energy as an unexplained pitch.
    const activeTruth = truth.filter((event) => event.startMs <= windowEndMs && windowStartMs <= event.endMs);
    const peaksByMidi = new Map<number, ReturnType<typeof analyzeWindow>[number]>();
    for (const peak of analyzeWindow(interleavedStereo, start, sampleRate, activeTruth)) {
      const existing = peaksByMidi.get(peak.nearestMidi);
      if (!existing || peak.peakShare > existing.peakShare) peaksByMidi.set(peak.nearestMidi, peak);
    }
    const activeMidis = new Set(peaksByMidi.keys());
    for (const midi of runs.keys()) if (!activeMidis.has(midi)) flushRun(midi);
    for (const peak of peaksByMidi.values()) {
      const run = runs.get(peak.nearestMidi) ?? [];
      const prior = run.at(-1)?.peak;
      const sameTone = prior && Math.abs(1200 * Math.log2(peak.frequencyHz / prior.frequencyHz)) <= 90;
      if (run.length > 0 && !sameTone) flushRun(peak.nearestMidi);
      runs.set(peak.nearestMidi, [...(runs.get(peak.nearestMidi) ?? []), { frameStart: start, peak }]);
    }
  }
  for (const midi of runs.keys()) flushRun(midi);

  // Report the confidence of the supplied note truth, not a value inflated by
  // merely analyzing more FFT windows.
  const confidence = truth.length === 0 ? 0.95 : Math.min(...truth.map((event) => event.confidence));
  const status = suspiciousSegments.length > 0 ? "fail" : "pass";
  return {
    status,
    reason: suspiciousSegments.length > 0
      ? "A sustained prominent tonal peak has no active construction-truth note or harmonic explanation."
      : "No sustained prominent tonal peak outside the active note-truth harmonic series was found.",
    analyzedWindows,
    confidence: +confidence.toFixed(3),
    suspiciousSegments,
  };
}
