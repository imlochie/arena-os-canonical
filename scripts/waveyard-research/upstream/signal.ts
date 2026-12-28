/**
 * Signal primitives for the phrasing module.
 *
 * Deliberately self-contained: no node built-ins, no engine-specific
 * analysis-rate assumptions, no dependency on the Instant Mashups planner
 * or the Studio renderer. The module has to run in the desktop worker, in
 * the cloud worker and in a test, on the same code.
 */

/** A downsampled envelope with the time base it was measured on. */
export type Envelope = {
  /** One value per frame. */
  values: Float32Array;
  /** Milliseconds between frames. */
  frameMs: number;
  /** Milliseconds at the centre of frame 0. */
  originMs: number;
};

/** Linear interpolation of an envelope at a time in ms. */
export function envelopeAt(envelope: Envelope, timeMs: number): number {
  const { values, frameMs, originMs } = envelope;
  if (values.length === 0) return 0;
  const position = (timeMs - originMs) / frameMs;
  if (position <= 0) return values[0] ?? 0;
  if (position >= values.length - 1) return values[values.length - 1] ?? 0;
  const low = Math.floor(position);
  const high = low + 1;
  const fraction = position - low;
  return (values[low] ?? 0) * (1 - fraction) + (values[high] ?? 0) * fraction;
}

/** The frame index nearest a time in ms. */
export function frameIndexAt(envelope: Envelope, timeMs: number): number {
  if (envelope.values.length === 0) return 0;
  const index = Math.round((timeMs - envelope.originMs) / envelope.frameMs);
  return Math.min(envelope.values.length - 1, Math.max(0, index));
}

/** The time in ms of a frame's centre. */
export function frameTimeMs(envelope: Envelope, index: number): number {
  return envelope.originMs + index * envelope.frameMs;
}

/**
 * Root-mean-square envelope.
 *
 * `hopMs` of 10 ms is the module's time resolution: fine enough to place a
 * 60 ms syncopated attack, coarse enough that a five-minute song costs
 * 30 000 frames.
 */
export function rmsEnvelope(pcm: Float32Array, sampleRate: number, hopMs = 10, windowMs = 30): Envelope {
  const hopSamples = Math.max(1, Math.round((hopMs / 1000) * sampleRate));
  const windowSamples = Math.max(hopSamples, Math.round((windowMs / 1000) * sampleRate));
  const frameCount = Math.max(0, Math.floor((pcm.length - windowSamples) / hopSamples) + 1);
  const values = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hopSamples;
    let sum = 0;
    for (let index = 0; index < windowSamples; index += 1) {
      const sample = pcm[start + index] ?? 0;
      sum += sample * sample;
    }
    values[frame] = Math.sqrt(sum / windowSamples);
  }
  return {
    values,
    frameMs: (hopSamples / sampleRate) * 1000,
    originMs: (windowSamples / 2 / sampleRate) * 1000,
  };
}

/** The peak value of an envelope. */
export function envelopePeak(envelope: Envelope): number {
  let peak = 0;
  for (const value of envelope.values) if (value > peak) peak = value;
  return peak;
}

/** The value at a given percentile, 0..1. */
export function envelopePercentile(envelope: Envelope, percentile: number): number {
  if (envelope.values.length === 0) return 0;
  const sorted = Float32Array.from(envelope.values).sort();
  const position = Math.min(sorted.length - 1, Math.max(0, Math.round((percentile / 100) * (sorted.length - 1))));
  return sorted[position] ?? 0;
}

/** The mean of an envelope. */
export function envelopeMean(envelope: Envelope): number {
  if (envelope.values.length === 0) return 0;
  let sum = 0;
  for (const value of envelope.values) sum += value;
  return sum / envelope.values.length;
}

/** A value in dB, floored so silence does not become -Infinity. */
export function toDb(amplitude: number): number {
  if (amplitude <= 1e-7) return -140;
  return 20 * Math.log10(amplitude);
}

/**
 * Onset strength from positive spectral flux.
 *
 * A small radix-2 FFT over Hann windows. The flux is what separates a
 * transient from a loud sustained tone: RMS alone cannot tell a snare hit
 * from the pad underneath it, and a backing's accent map has to.
 */
export function spectralFluxEnvelope(
  pcm: Float32Array,
  sampleRate: number,
  hopMs = 11.6,
  windowSize = 1024,
): Envelope {
  const hopSamples = Math.max(1, Math.round((hopMs / 1000) * sampleRate));
  const frameCount = Math.max(0, Math.floor((pcm.length - windowSize) / hopSamples) + 1);
  const values = new Float32Array(frameCount);
  if (frameCount === 0) return { values, frameMs: (hopSamples / sampleRate) * 1000, originMs: 0 };

  const window = new Float64Array(windowSize);
  for (let index = 0; index < windowSize; index += 1) {
    window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (windowSize - 1));
  }
  const real = new Float64Array(windowSize);
  const imaginary = new Float64Array(windowSize);
  const previous = new Float64Array(windowSize / 2 + 1);

  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * hopSamples;
    for (let index = 0; index < windowSize; index += 1) {
      real[index] = (pcm[start + index] ?? 0) * (window[index] ?? 0);
      imaginary[index] = 0;
    }
    fftInPlace(real, imaginary);
    let flux = 0;
    for (let bin = 1; bin < windowSize / 2; bin += 1) {
      const magnitude = Math.hypot(real[bin] ?? 0, imaginary[bin] ?? 0);
      flux += Math.max(0, magnitude - (previous[bin] ?? 0));
      previous[bin] = magnitude;
    }
    values[frame] = flux;
  }
  return {
    values,
    frameMs: (hopSamples / sampleRate) * 1000,
    originMs: ((windowSize / 2) / sampleRate) * 1000,
  };
}

/**
 * In-place radix-2 FFT.
 *
 * `real` and `imaginary` must be the same power-of-two length.
 */
export function fftInPlace(real: Float64Array, imaginary: Float64Array): void {
  const size = real.length;
  if (size !== imaginary.length) return;
  if (size <= 1) return;
  if ((size & (size - 1)) !== 0) return;

  // Bit-reversal permutation.
  for (let index = 1, reversed = 0; index < size; index += 1) {
    let bit = size >> 1;
    for (; reversed & bit; bit >>= 1) reversed ^= bit;
    reversed ^= bit;
    if (index < reversed) {
      const swapReal = real[index] ?? 0;
      real[index] = real[reversed] ?? 0;
      real[reversed] = swapReal;
      const swapImaginary = imaginary[index] ?? 0;
      imaginary[index] = imaginary[reversed] ?? 0;
      imaginary[reversed] = swapImaginary;
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let start = 0; start < size; start += length) {
      let twiddleReal = 1;
      let twiddleImaginary = 0;
      const half = length >> 1;
      for (let offset = 0; offset < half; offset += 1) {
        const even = start + offset;
        const odd = even + half;
        const oddReal = (real[odd] ?? 0) * twiddleReal - (imaginary[odd] ?? 0) * twiddleImaginary;
        const oddImaginary = (real[odd] ?? 0) * twiddleImaginary + (imaginary[odd] ?? 0) * twiddleReal;
        real[odd] = (real[even] ?? 0) - oddReal;
        imaginary[odd] = (imaginary[even] ?? 0) - oddImaginary;
        real[even] = (real[even] ?? 0) + oddReal;
        imaginary[even] = (imaginary[even] ?? 0) + oddImaginary;
        const nextReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary;
        twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal;
        twiddleReal = nextReal;
      }
    }
  }
}

/**
 * Pin an attack to the moment the level actually starts climbing.
 *
 * A flux peak says that something happened inside a 46 ms analysis window,
 * so it is late by up to half a window. A short level envelope shows where
 * the sound actually begins: the attack time is where the level first
 * reaches a quarter of the level it goes on to reach.
 */
export function refineAttackTime(attackLevel: Envelope, fluxTimeMs: number): number {
  const windowMs = 60;
  const fromMs = fluxTimeMs - windowMs;
  const toMs = fluxTimeMs + windowMs;
  const first = Math.max(0, Math.round((fromMs - attackLevel.originMs) / attackLevel.frameMs));
  const last = Math.min(
    attackLevel.values.length - 1,
    Math.round((toMs - attackLevel.originMs) / attackLevel.frameMs),
  );
  if (last <= first) return fluxTimeMs;
  let peak = 0;
  for (let index = first; index <= last; index += 1) {
    peak = Math.max(peak, attackLevel.values[index] ?? 0);
  }
  if (peak <= 1e-9) return fluxTimeMs;
  const threshold = peak * 0.25;
  let peakIndex = first;
  for (let index = first; index <= last; index += 1) {
    if ((attackLevel.values[index] ?? 0) > (attackLevel.values[peakIndex] ?? 0)) peakIndex = index;
  }
  // Walk back from the peak to where the level first crossed the threshold:
  // that is where the sound began.
  let start = peakIndex;
  while (start - 1 >= first && (attackLevel.values[start - 1] ?? 0) >= threshold) start -= 1;
  return frameTimeMs(attackLevel, start);
}

/**
 * Downmix an interleaved stereo buffer to mono.
 *
 * The module measures level and timing; a mono sum is enough for both and
 * halves the work. The module's own buffers are mono, so this is only
 * called when the caller hands over stereo.
 */
export function stereoToMono(samples: Float32Array): Float32Array {
  if (samples.length % 2 !== 0) return samples;
  const frames = samples.length / 2;
  const mono = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    mono[frame] = ((samples[frame * 2] ?? 0) + (samples[frame * 2 + 1] ?? 0)) / 2;
  }
  return mono;
}

/**
 * Bring a buffer to mono according to its channel count.
 *
 * One channel means the buffer is already mono and is returned untouched.
 */
export function asMono(samples: Float32Array, channels: number): Float32Array {
  return channels === 2 ? stereoToMono(samples) : samples;
}

/**
 * Linear resample to a target rate.
 *
 * Used to bring the backing and the vocal onto one time base so their
 * envelopes can be compared sample for sample.
 */
export function resampleTo(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || samples.length === 0) return samples;
  const ratio = toRate / fromRate;
  const outLength = Math.max(1, Math.round(samples.length * ratio));
  const out = new Float32Array(outLength);
  for (let index = 0; index < outLength; index += 1) {
    const position = index / ratio;
    const low = Math.floor(position);
    const high = Math.min(samples.length - 1, low + 1);
    const fraction = position - low;
    out[index] = (samples[low] ?? 0) * (1 - fraction) + (samples[high] ?? 0) * fraction;
  }
  return out;
}
