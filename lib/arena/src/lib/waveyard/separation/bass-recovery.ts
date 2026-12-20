import type { MixCorrectionStem } from "./mix-correction";

type Stem = MixCorrectionStem & { stemType: string };

const FRAME_RATE = 44_100;
const WINDOW = FRAME_RATE / 4;
const STRIDE = 32;
const MAX_TRANSFER = .25;
const LOW_FREQUENCY = 110;

function toneConfidence(samples: Float32Array, start: number, end: number) {
  const step = FRAME_RATE / STRIDE;
  let peak = 0;
  // Require support over two periods. A single attack or a run of silence
  // cannot provide a candidate merely because the residual is loud.
  for (let lag = Math.ceil(step / 105); lag <= Math.floor(step / 40); lag++) {
    let score = 1;
    for (const periods of [1, 2]) {
      const shift = periods * lag * STRIDE;
      let dot = 0, x2 = 0, y2 = 0;
      for (let i = start + shift; i < end; i += STRIDE) {
        const x = samples[i]!, y = samples[i - shift]!;
        dot += x * y; x2 += x * x; y2 += y * y;
      }
      score = Math.min(score, dot / Math.max(1e-12, Math.sqrt(x2 * y2)));
    }
    peak = Math.max(peak, score);
  }
  return peak;
}

/**
 * Experimental post-processing for the local four-model recipe only. Move
 * a small portion of a sustained, tonal sub-band out of the reconstruction
 * residual when the model bass is exceptionally weak. Never add raw mix.
 * Call before generating the residual so the untouched mix still sums back
 * to the same source. Returns the number of accepted windows.
 */
export function recoverWeakMdxBass(source: Float32Array, stems: readonly Stem[]): number {
  const frames = source.length / 2;
  const bass = stems.find(stem => stem.stemType === "bass");
  if (frames < WINDOW * 2 || !Number.isInteger(frames) || !bass || stems.length !== 4
    || new Set(stems.map(stem => stem.stemType)).size !== 4
    || !["vocals", "drums", "other"].every(role => stems.some(stem => stem.stemType === role))
    || stems.some(stem => stem.sampleCount !== frames || stem.channels.length !== 2
      || stem.channels.some(channel => channel.length !== frames))) return 0;
  let sourcePower = 0, bassPower = 0;
  for (let i = 0; i < frames; i += 17) {
    sourcePower += source[2*i]! ** 2 + source[2*i+1]! ** 2;
    bassPower += bass.channels[0]![i]! ** 2 + bass.channels[1]![i]! ** 2;
  }
  // Do not modify a normal bass estimate. Defer invalid values to the
  // existing stem validator, which owns the publication error.
  if (!(sourcePower > 0 && bassPower < sourcePower * .032)) return 0;
  const lows = [new Float32Array(frames), new Float32Array(frames)];
  const omega = 2 * Math.PI * LOW_FREQUENCY / FRAME_RATE;
  const alpha = Math.sin(omega) / Math.SQRT2;
  const cos = Math.cos(omega), a0 = 1 + alpha;
  const b = (1 - cos) / (2 * a0), a1 = -2 * cos / a0, a2 = (1 - alpha) / a0;
  for (let c = 0; c < 2; c++) {
    const low = lows[c]!;
    for (let i = 0; i < frames; i++) {
      let residual = source[2*i+c]!;
      for (const stem of stems) residual -= stem.channels[c]![i]!;
      low[i] = residual;
    }
    // Forward and backward passes preserve low-end timing.
    for (const direction of [1, -1]) {
      let z1 = 0, z2 = 0;
      for (let k = 0; k < frames; k++) {
        const i = direction === 1 ? k : frames - k - 1;
        const x = low[i]!, y = b * x + z1;
        z1 = 2 * b * x - a1 * y + z2;
        z2 = b * x - a2 * y;
        low[i] = y;
      }
    }
  }
  const windows = Math.floor(frames / WINDOW);
  const keep = new Float32Array(windows);
  const mid = new Float32Array(frames);
  for (let i = 0; i < frames; i++) mid[i] = (lows[0]![i]! + lows[1]![i]!) * .5;
  for (let w = 0; w < windows; w++) {
    const start = WINDOW * w, end = start + WINDOW;
    let lowPower = 0, estimatePower = 0;
    for (let i = start; i < end; i += STRIDE) {
      lowPower += mid[i]! ** 2;
      estimatePower += (bass.channels[0]![i]! ** 2 + bass.channels[1]![i]! ** 2) * .5;
    }
    if (lowPower > .000016 * Math.ceil(WINDOW / STRIDE) && estimatePower < lowPower * .063
      && toneConfidence(mid, start, end) >= .72) keep[w] = 1;
  }
  let recovered = 0;
  for (let w = 0; w < windows; w++) {
    // Require adjacent agreement. Crossfade window boundaries so the
    // reassignment itself cannot produce steps or shift the beat.
    if (!keep[w] || (!keep[w-1] && !keep[w+1])) continue;
    recovered++;
    const start = w * WINDOW;
    const edge = FRAME_RATE / 100;
    for (let k = 0; k < WINDOW; k++) {
      const scale = MAX_TRANSFER * Math.min(1, keep[w-1] ? 1 : k / edge,
        keep[w+1] ? 1 : (WINDOW - k - 1) / edge);
      for (let c = 0; c < 2; c++) {
        const output = bass.channels[c]!;
        output[start+k] = output[start+k]! + lows[c]![start+k]! * scale;
      }
    }
  }
  return recovered;
}
