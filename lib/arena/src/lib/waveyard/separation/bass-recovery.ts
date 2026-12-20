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

type Biquad = { b: number; a1: number; a2: number };

function lowPassCoefficients(rate: number, frequency = LOW_FREQUENCY, q = Math.SQRT1_2): Biquad {
  const omega = 2 * Math.PI * frequency / rate;
  const alpha = Math.sin(omega) / (2 * q);
  const cos = Math.cos(omega), a0 = 1 + alpha;
  return { b: (1 - cos) / (2 * a0), a1: -2 * cos / a0, a2: (1 - alpha) / a0 };
}

function smoothLowBand(samples: Float32Array, { b, a1, a2 }: Biquad) {
  // Forward and backward passes preserve the timing of the measured band.
  const n = samples.length;
  for (const direction of [1, -1]) {
    let z1 = 0, z2 = 0;
    for (let k = 0; k < n; k++) {
      const i = direction === 1 ? k : n - k - 1;
      const x = samples[i]!, y = b * x + z1;
      z1 = 2 * b * x - a1 * y + z2;
      z2 = b * x - a2 * y;
      samples[i] = y;
    }
  }
}

// An ordinary two-pole low pass is enough to keep most real bass safe,
// but a loud harmonic above the cutoff can read as bass in the mix.
function sharpLowBand(samples: Float32Array, rate: number, frequency: number) {
  for (const q of [.5176380902, Math.SQRT1_2, 1.9318516526]) {
    smoothLowBand(samples, lowPassCoefficients(rate, frequency, q));
  }
}

function decimatedLowBand(stem: Stem, frames: number, frequency = LOW_FREQUENCY) {
  const samples = new Float32Array(Math.floor(frames / STRIDE));
  const l = stem.channels[0]!, r = stem.channels[1]!;
  for (let j = 0; j < samples.length; j++) {
    let mid = 0;
    for (let i = j * STRIDE; i < (j + 1) * STRIDE; i++) mid += l[i]! + r[i]!;
    samples[j] = mid / (2 * STRIDE);
  }
  smoothLowBand(samples, lowPassCoefficients(FRAME_RATE / STRIDE, frequency));
  return samples;
}

function alreadyInAnotherStem(mid: Float32Array, competitors: readonly Float32Array[], start: number, end: number) {
  const lo = Math.ceil(start / STRIDE), hi = Math.min(Math.floor(end / STRIDE), competitors[0]!.length);
  return competitors.some(stem => {
    let residualPower = 0, stemPower = 0, dot = 0;
    for (let j = lo; j < hi; j++) {
      const residual = mid[j * STRIDE + (STRIDE >> 1)]!, part = stem[j]!;
      residualPower += residual * residual;
      stemPower += part * part;
      dot += residual * part;
    }
    // Coherent residual can be an under- or over-estimate of a kick,
    // low synth or voice already owned by another stem, not new bass.
    return residualPower > 0 && stemPower >= .0324 * residualPower
      && Math.abs(dot) >= .7 * Math.sqrt(residualPower * stemPower);
  });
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
  const coeffs = lowPassCoefficients(FRAME_RATE);
  for (let c = 0; c < 2; c++) {
    const low = lows[c]!;
    for (let i = 0; i < frames; i++) {
      let residual = source[2*i+c]!;
      for (const stem of stems) residual -= stem.channels[c]![i]!;
      low[i] = residual;
    }
    smoothLowBand(low, coeffs);
  }
  const windows = Math.floor(frames / WINDOW);
  const keep = new Float32Array(windows);
  const competitors = stems.filter(stem => stem !== bass).map(stem => decimatedLowBand(stem, frames));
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
      && !alreadyInAnotherStem(mid, competitors, start, end)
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
      // Confidence was measured on the common signal. Never transfer
      // unverified stereo-side material based on a center-only decision.
      const addition = mid[start+k]! * scale;
      for (const output of bass.channels) output[start+k] = output[start+k]! + addition;
    }
  }
  return recovered;
}

// Some vocal bleed appears as an almost identical upper-bass tone in the
// estimate. Measure that shared band without assuming every high bass note
// belongs to the singer. Keep stereo channels separate through measurement.
function upperBassForOwnership(stem: Stem, channel: number, count: number) {
  const upper = new Float32Array(count);
  const audio = stem.channels[channel]!;
  for (let j = 0; j < count; j++) {
    let sum = 0;
    for (let i = j * STRIDE; i < (j + 1) * STRIDE; i++) sum += audio[i]!;
    upper[j] = sum / STRIDE;
  }
  const low = upper.slice();
  smoothLowBand(upper, lowPassCoefficients(FRAME_RATE / STRIDE, 295));
  smoothLowBand(low, lowPassCoefficients(FRAME_RATE / STRIDE, 155));
  for (let j = 0; j < count; j++) upper[j] -= low[j]!;
  return upper;
}

function vocalOwnsBassSpill(bass: Float32Array[], voice: Float32Array[], lo: number, hi: number) {
  const evidence = bass.map((channel, c) => {
    let energy = 0, voiceEnergy = 0, dot = 0;
    for (let j = lo; j < hi; j++) {
      const a = channel[j]!, b = voice[c]![j]!;
      energy += a * a;
      voiceEnergy += b * b;
      dot += a * b;
    }
    return { energy, voiceEnergy, dot };
  });
  const total = evidence[0]!.energy + evidence[1]!.energy;
  return total > 0 && evidence.every(({ energy, voiceEnergy, dot }) =>
    energy < total * .15 || (voiceEnergy >= .25 * energy
      && dot >= .90 * Math.sqrt(energy * voiceEnergy)));
}

/**
 * Experimental companion to bass recovery: attenuate an isolated bass
 * estimate dominated by midrange in a section with little evidence of bass
 * in the source. Leave a low-frequency cue, ambiguous sections and brief
 * gaps alone. The worker rebuilds its source residual after this operation.
 */
export function trimBassMidrangeBleed(source: Float32Array, stems: readonly Stem[]): number {
  const frames = source.length / 2;
  const bass = stems.find(stem => stem.stemType === "bass");
  if (!bass || !Number.isInteger(frames) || frames < WINDOW * 2
    || bass.sampleCount !== frames || bass.channels.length !== 2
    || bass.channels.some(c => c.length !== frames)) return 0;

  const sourceLows = [new Float32Array(Math.floor(frames / STRIDE)), new Float32Array(Math.floor(frames / STRIDE))];
  const bassLows = [new Float32Array(sourceLows[0]!.length), new Float32Array(sourceLows[0]!.length)];
  const sourceCore: Float32Array[] = [];
  const bassGuard: Float32Array[] = [];
  // Measure each side separately. A bass note panned or in opposite phase
  // is still evidence against cleanup, even when it vanishes in mono.
  for (let c = 0; c < 2; c++) {
    for (let j = 0; j < sourceLows[c]!.length; j++) {
      let fromMix = 0, fromBass = 0;
      for (let i = j * STRIDE; i < (j + 1) * STRIDE; i++) {
        fromMix += source[2*i+c]!;
        fromBass += bass.channels[c]![i]!;
      }
      sourceLows[c]![j] = fromMix / STRIDE;
      bassLows[c]![j] = fromBass / STRIDE;
    }
    sourceCore.push(sourceLows[c]!.slice());
    bassGuard.push(bassLows[c]!.slice());
    sharpLowBand(sourceCore[c]!, FRAME_RATE / STRIDE, 125);
    sharpLowBand(bassGuard[c]!, FRAME_RATE / STRIDE, 190);
    smoothLowBand(sourceLows[c]!, lowPassCoefficients(FRAME_RATE / STRIDE, 125));
    smoothLowBand(bassLows[c]!, lowPassCoefficients(FRAME_RATE / STRIDE, 155));
  }
  const wanted = new Uint8Array(Math.floor(frames / WINDOW));
  const vocalSpill = new Uint8Array(wanted.length);
  const highOnly = new Uint8Array(wanted.length);
  const vocal = stems.find(stem => stem.stemType === "vocals");
  // Compute the ownership band only when a sparse window actually needs it.
  let upper: { bass: Float32Array[]; vocal: Float32Array[] } | undefined;
  for (let w = 0; w < wanted.length; w++) {
    const start = w * WINDOW, end = start + WINDOW;
    let src = 0, est = 0, count = 0;
    for (let i = start; i < end; i += 7) {
      src += (source[2*i]! ** 2 + source[2*i+1]! ** 2) * .5;
      est += (bass.channels[0]![i]! ** 2 + bass.channels[1]![i]! ** 2) * .5;
      count++;
    }
    const lo = Math.ceil(start / STRIDE), hi = Math.min(Math.floor(end / STRIDE), sourceLows[0]!.length);
    let srcLow = 0, estLow = 0, corePower = 0, guardPower = 0;
    for (let j = lo; j < hi; j++) {
      srcLow += (sourceLows[0]![j]! ** 2 + sourceLows[1]![j]! ** 2) * .5;
      estLow += (bassLows[0]![j]! ** 2 + bassLows[1]![j]! ** 2) * .5;
      // Keep the most energetic side; mono averages can hide panned notes.
      corePower += Math.max(sourceCore[0]![j]! ** 2, sourceCore[1]![j]! ** 2);
      guardPower += Math.max(bassGuard[0]![j]! ** 2, bassGuard[1]![j]! ** 2);
    }
    srcLow /= hi - lo; estLow /= hi - lo;
    corePower /= hi - lo; guardPower /= hi - lo;
    src /= count; est /= count;
    if (est > 4e-7 && srcLow < .000012 && srcLow < src * .0025
      && estLow < .000012 && estLow < est * .02) {
      wanted[w] = 1;
      if (vocal?.sampleCount === frames && vocal.channels.length === 2
        && vocal.channels.every(c => c.length === frames)) {
        const n = sourceLows[0]!.length;
        upper ??= {
          bass: [0, 1].map(c => upperBassForOwnership(bass, c, n)),
          vocal: [0, 1].map(c => upperBassForOwnership(vocal, c, n)),
        };
        if (vocalOwnsBassSpill(upper.bass, upper.vocal, lo, hi)) vocalSpill[w] = 1;
      }
    } else if (est > 4e-7 && estLow < est * .02 && srcLow < src * .001
      && corePower < 9e-6 && guardPower < 1.25e-7) {
      // The first low-band meter may have caught the skirt of a much
      // louder midrange component. In this narrower-evidence case never
      // turn down the full stem; apply attenuation only above the guard.
      highOnly[w] = 1;
    }
  }
  // Use a neighboring clear window on each side of the boundary: the
  // cleanup can fade out before a real bass entry rather than through it.
  const keep = wanted.map((flag, w) => flag && (wanted[w-1] || wanted[w+1]) ? 1 : 0);
  const owned = vocalSpill.map((flag, w) => flag && (vocalSpill[w-1] || vocalSpill[w+1]) ? 1 : 0);
  const minimum = 10 ** (-15 / 20);
  let trimmed = 0;
  for (let w = 0; w < keep.length; w++) {
    if (!keep[w]) continue;
    trimmed++;
    const edge = FRAME_RATE * .03;
    for (let k = 0; k < WINDOW; k++) {
      const depth = Math.min(1, keep[w-1] ? 1 : k / edge, keep[w+1] ? 1 : (WINDOW-k-1) / edge);
      const i = w * WINDOW + k;
      const ownedDepth = owned[w] ? Math.min(1, owned[w-1] ? 1 : k / edge,
        owned[w+1] ? 1 : (WINDOW-k-1) / edge) : 0;
      const gain = (1 - (1 - minimum) * depth) * (1 - (1 - minimum) * ownedDepth);
      for (const output of bass.channels) output[i] = output[i]! * gain;
    }
  }
  // Extend a confirmed sparse run by at most half a second. Don't turn
  // a nearby false low-band measurement into a long unsupported edit.
  const extensions = highOnly.map((flag, w) => flag && (
    keep[w-1] || keep[w+1] || (highOnly[w-1] && keep[w-2]) || (highOnly[w+1] && keep[w+2])
  ) ? 1 : 0);
  // Work on short padded runs to keep filtering artifacts outside the edit.
  for (let start = 0; start < extensions.length; start++) {
    if (!extensions[start]) continue;
    let end = start + 1;
    while (extensions[end]) end++;
    const lo = start * WINDOW, hi = end * WINDOW;
    const pad = FRAME_RATE / 10;
    const from = Math.max(0, lo - pad), to = Math.min(frames, hi + pad);
    for (const audio of bass.channels) {
      const low = audio.slice(from, to);
      sharpLowBand(low, FRAME_RATE, 170);
      for (let i = lo; i < hi; i++) {
        const fade = Math.min(1, (i - lo) / (FRAME_RATE * .03), (hi - i - 1) / (FRAME_RATE * .03));
        audio[i] = audio[i]! - (audio[i]! - low[i-from]!) * (1 - minimum) * fade;
      }
    }
    trimmed += end - start;
    start = end - 1;
  }
  return trimmed;
}
