/**
 * Elastic audio tests — WSOLA time stretch, sinc resampling, pitch shift.
 * Real processing, no mocks: length contracts, frequency invariance under
 * stretch, pitch ratios, and determinism.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { pitchShift, resampleBuffer, timeStretch, timeStretchPlanar } from "./elastic";
import { liveStemTempoStretchRatio, liveStemBeatOffsetSeconds } from "./library/session-logic";
import type { StereoBuffer } from "./mixer/dsp";

const FS = 48000;

test("fitted bass keeps a steady low note steady between successive overlaps", () => {
  // A whole-phrase FFT can hide pitch wobble. Measure each complete cycle
  // between rising zero crossings, excluding the onset and tail.
  for (const hz of [31, 41, 55]) {
    const note = Float32Array.from({ length: 2 * FS }, (_, i) => 0.2 * Math.sin(2 * Math.PI * hz * i / FS));
    for (const ratio of [0.67, 0.825, 1.25, 1.45]) {
      const [audio] = timeStretchPlanar(note, null, ratio, FS, undefined, "bass");
      const errors: number[] = [];
      let previous = 0;
      for (let i = FS / 10; i < audio.length - FS / 10; i++) {
        const a = audio[i - 1]!;
        const b = audio[i]!;
        if (a >= 0 || b < 0) continue;
        const crossing = i - b / (b - a);
        if (previous) errors.push(Math.abs(1200 * Math.log2((crossing - previous) * hz / FS)));
        previous = crossing;
      }
      assert.ok(errors.length >= Math.floor((audio.length / FS - 0.2) * hz) - 1);
      errors.sort((a, b) => a - b);
      const p95 = errors[Math.floor(errors.length * 0.95)]!;
      assert.ok(p95 < 2, `${hz} Hz at ${ratio}x varies by ${p95} cents`);
    }
  }
});

test("fitted bass preserves note centres through compression and expansion", () => {
  // Eight identical low notes with symmetric attacks and decays. Changing
  // duration should scale each energy centroid by exactly the stretch ratio.
  const bass = Float32Array.from({ length: 4 * FS }, (_, i) => {
    const t = i / FS;
    const offset = t % 0.5 - 0.25;
    return Math.exp(-0.5 * (offset / 0.045) ** 2) * Math.sin(2 * Math.PI * 55 * t);
  });
  for (const ratio of [0.67, 0.8, 1.25, 1.45]) {
    const [audio] = timeStretchPlanar(bass, null, ratio, FS, undefined, "bass");
    const step = FS * ratio / 2;
    for (let note = 0; note < 8; note++) {
      let energy = 0;
      let moment = 0;
      for (let i = Math.round(note * step); i < Math.round((note + 1) * step); i++) {
        const power = audio[i]! ** 2;
        energy += power;
        moment += power * i;
      }
      const errorMs = 1000 * (moment / energy - (note + 0.5) * step) / FS;
      assert.ok(Math.abs(errorMs) < 5, `ratio ${ratio}, note ${note}, shift ${errorMs} ms`);
    }
  }
});

for (const [sourceBpm, targetBpm] of [[101, 126], [126, 101]]) {
test(`a ${sourceBpm} BPM drum donor is stretched onto ${targetBpm} BPM without pitching its tone`, () => {
  const sourceBeatSeconds = 60 / sourceBpm;
  const targetBeatSeconds = 60 / targetBpm;
  const donorFirstBeat = 0.25;
  const leadFirstBeat = 0.1;
  const source = new Float32Array(FS * 8 * 2);
  for (let frame = 0; frame < source.length / 2; frame++) {
    const time = frame / FS;
    const sinceBeat = time < donorFirstBeat ? Infinity : (time - donorFirstBeat) % sourceBeatSeconds;
    source[frame * 2] = sinceBeat < 0.008 ? 0.9 * Math.exp(-sinceBeat * 500) : 0;
    source[frame * 2 + 1] = 0.2 * Math.sin(2 * Math.PI * 440 * time);
  }
  const ratio = liveStemTempoStretchRatio(targetBpm, sourceBpm);
  assert.notEqual(ratio, null, "this pair used to fall back to unsynchronised native-tempo playback");
  const offset = liveStemBeatOffsetSeconds(
    [100, 100 + Math.round(60_000 / targetBpm), 100 + Math.round(120_000 / targetBpm)],
    [250, 250 + Math.round(60_000 / sourceBpm), 250 + Math.round(120_000 / sourceBpm)],
    ratio!,
  )!;
  const output = timeStretch(source, ratio!, FS);
  assert.equal(output.length, Math.round(source.length / 2 * ratio!) * 2);
  let maximumErrorMs = 0;
  for (let beat = 1; beat <= 10; beat++) {
    const expected = (leadFirstBeat + beat * targetBeatSeconds + offset) * FS;
    let peak = 0;
    let peakFrame = 0;
    for (let frame = Math.floor(expected - FS * 0.08); frame < expected + FS * 0.08; frame++) {
      const amplitude = Math.abs(output[frame * 2]);
      if (amplitude > peak) { peak = amplitude; peakFrame = frame; }
    }
    assert.ok(peak > 0.15, `beat ${beat} retains a drum transient`);
    maximumErrorMs = Math.max(maximumErrorMs, Math.abs(peakFrame - expected) / FS * 1000);
  }
  // The right channel is the independent tonal reference.
  const toneChannel = new Float32Array(output.length);
  for (let frame = 0; frame < output.length / 2; frame++) {
    toneChannel[frame * 2] = toneChannel[frame * 2 + 1] = output[frame * 2 + 1];
  }
  assert.ok(Math.abs(dominantHz(toneChannel, FS) - 440) < 5, "tempo matching preserves pitch");
  assert.ok(maximumErrorMs < 35, `drum onset timing error ${maximumErrorMs.toFixed(2)}ms must remain bounded`);
  console.log(`WAVEYARD_DISTANT_TEMPO ${JSON.stringify({ sourceBpm, targetBpm, maximumErrorMs })}`);
});
}

function sine(seconds: number, freqHz: number, amplitude: number): StereoBuffer {
  const frames = Math.round(seconds * FS);
  const buffer = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const v = Math.sin((2 * Math.PI * freqHz * i) / FS) * amplitude;
    buffer[i * 2] = v;
    buffer[i * 2 + 1] = v;
  }
  return buffer;
}

/** Dominant frequency via positive-going zero crossings over the middle. */
function dominantHz(buffer: StereoBuffer, sampleRate: number, fromFrac = 0.25, toFrac = 0.75): number {
  const frames = buffer.length / 2;
  const from = Math.floor(frames * fromFrac);
  const to = Math.floor(frames * toFrac);
  let crossings = 0;
  let prev = buffer[from * 2];
  for (let i = from + 1; i < to; i += 1) {
    const v = buffer[i * 2];
    if (prev <= 0 && v > 0) crossings += 1;
    prev = v;
  }
  const seconds = (to - from) / sampleRate;
  return crossings / seconds;
}

test("timeStretch produces exactly round(frames × ratio) frames", () => {
  const input = sine(1, 440, 0.3);
  for (const ratio of [0.5, 1.5, 2]) {
    const out = timeStretch(input, ratio, FS);
    assert.equal(out.length, Math.round((input.length / 2) * ratio) * 2, `ratio ${ratio}`);
  }
});

test("timeStretch ratio 1 is an identity copy", () => {
  const input = sine(0.5, 440, 0.3);
  const out = timeStretch(input, 1, FS);
  let identityDiff = 0;
  for (let i = 0; i < input.length; i += 1) {
    identityDiff = Math.max(identityDiff, Math.abs(out[i] - input[i]));
  }
  assert.ok(identityDiff === 0, `ratio 1 must copy exactly (${identityDiff})`);
});

test("planar live WSOLA matches elastic.ts output for stereo and duplicated mono at unity and tempo ratios", () => {
  const frames = Math.round(0.18 * FS);
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    left[i] = Math.sin(2 * Math.PI * 330 * i / FS) * 0.3 + (i % 1800 < 48 ? 0.2 : 0);
    right[i] = Math.cos(2 * Math.PI * 510 * i / FS) * 0.2;
  }
  for (const ratio of [1, 0.82, 1.17]) {
    for (const mono of [false, true]) {
      const sourceRight = mono ? null : right;
      const interleaved = new Float32Array(frames * 2);
      for (let i = 0; i < frames; i += 1) {
        interleaved[i * 2] = left[i]!;
        interleaved[i * 2 + 1] = (sourceRight ?? left)[i]!;
      }
      const expected = timeStretch(interleaved, ratio, FS, undefined, "fast");
      const [actualLeft, actualRight] = timeStretchPlanar(left, sourceRight, ratio, FS, undefined, "fast");
      assert.equal(actualLeft.length, expected.length / 2);
      assert.equal(actualRight.length, expected.length / 2);
      for (let i = 0; i < actualLeft.length; i += 1) {
        assert.equal(actualLeft[i], expected[i * 2], `left ratio=${ratio} mono=${mono} frame=${i}`);
        assert.equal(actualRight[i], expected[i * 2 + 1], `right ratio=${ratio} mono=${mono} frame=${i}`);
      }
    }
  }
});

test("timeStretch clamps hostile ratios instead of failing", () => {
  const input = sine(0.5, 440, 0.3);
  const tooBig = timeStretch(input, 1e9, FS);
  assert.equal(tooBig.length, (input.length / 2) * 10 * 2, "clamped to 10×");
  const nan = timeStretch(input, Number.NaN, FS);
  let nanDiff = 0;
  for (let i = 0; i < input.length; i += 1) {
    nanDiff = Math.max(nanDiff, Math.abs(nan[i] - input[i]));
  }
  assert.ok(nanDiff === 0, `NaN ratio must be identity (${nanDiff})`);
});

test("timeStretch preserves pitch: a 440 Hz sine stays 440 Hz", () => {
  const input = sine(2, 440, 0.3);
  for (const ratio of [0.6, 1.4]) {
    const out = timeStretch(input, ratio, FS);
    const hz = dominantHz(out, FS);
    assert.ok(Math.abs(hz - 440) < 8, `ratio ${ratio}: measured ${hz} Hz`);
  }
});

test("timeStretch preserves sub-bass pitch through a modest tempo change", () => {
  const input = sine(3, 32.7, 0.3);
  for (const ratio of [0.9259, 1.08]) {
    const out = timeStretch(input, ratio, FS);
    const hz = dominantHz(out, FS);
    assert.ok(Math.abs(hz - 32.7) < 1, `ratio ${ratio}: measured ${hz} Hz`);
  }
});

test("fast live timeStretch keeps tone and beat-map frame bounds", () => {
  const input = sine(2, 440, 0.3);
  const outputFrames = Math.round(2.02 * FS);
  const output = timeStretch(input, outputFrames / (input.length / 2), FS, [
    { outputFrame: 0, inputFrame: 0 },
    { outputFrame: FS, inputFrame: Math.round(0.99 * FS) },
    { outputFrame: outputFrames, inputFrame: input.length / 2 },
  ], "fast");
  assert.equal(output.length, outputFrames * 2);
  assert.ok(Math.abs(dominantHz(output, FS) - 440) < 8);
});

test("timeStretch follows a validated local tempo map while preserving pitch and duration endpoints", () => {
  const input = sine(2, 440, 0.3);
  const outputFrames = Math.round(2.02 * FS);
  const output = timeStretch(input, outputFrames / (input.length / 2), FS, [
    { outputFrame: 0, inputFrame: 0 },
    { outputFrame: FS, inputFrame: Math.round(0.99 * FS) },
    { outputFrame: outputFrames, inputFrame: input.length / 2 },
  ]);
  assert.equal(output.length, outputFrames * 2);
  assert.ok(Math.abs(dominantHz(output, FS) - 440) < 8);
  assert.throws(() => timeStretch(input, outputFrames / (input.length / 2), FS, [
    { outputFrame: 0, inputFrame: 0 },
    { outputFrame: FS, inputFrame: Math.round(2.01 * FS) },
    { outputFrame: outputFrames, inputFrame: input.length / 2 },
  ]), /fit the audio buffers/);
});

test("timeStretch keeps a tone burst localised (transient preservation)", () => {
  // A 30 ms 1 kHz burst at 250 ms — a real transient with waveform to match,
  // unlike a single-sample impulse (degenerate for waveform similarity).
  const input = new Float32Array(FS); // 0.5 s
  const start = Math.round(0.25 * FS);
  const end = start + Math.round(0.03 * FS);
  for (let i = start; i < end; i += 1) {
    const v = Math.sin((2 * Math.PI * 1000 * i) / FS) * 0.5;
    input[i * 2] = v;
    input[i * 2 + 1] = v;
  }
  const out = timeStretch(input, 1.5, FS);
  const frames = out.length / 2;
  let inside = 0;
  let total = 0;
  const centre = Math.round(0.25 * FS * 1.5);
  const window = Math.round(0.08 * FS); // generous: burst + WSOLA frame smear
  for (let i = 0; i < frames; i += 1) {
    const e = out[i * 2] * out[i * 2] + out[i * 2 + 1] * out[i * 2 + 1];
    total += e;
    if (i >= centre - window && i <= centre + window) inside += e;
  }
  assert.ok(total > 0);
  assert.ok(inside / total > 0.5, `burst energy must stay localised (${(inside / total).toFixed(2)} inside)`);
});

test("timeStretch keeps identical channels identical (shared segment choices)", () => {
  const input = sine(1, 440, 0.3); // L === R
  const out = timeStretch(input, 1.7, FS);
  for (let i = 0; i < out.length / 2; i += 1) {
    assert.ok(Math.abs(out[i * 2] - out[i * 2 + 1]) < 1e-9, `frame ${i}`);
  }
});

test("resampleBuffer changes length by the rate ratio and keeps the tone", () => {
  const input = sine(1, 1000, 0.3);
  const up = resampleBuffer(input, 48000, 96000);
  assert.equal(up.length, input.length * 2);
  const hz = dominantHz(up, 96000);
  assert.ok(Math.abs(hz - 1000) < 15, `resampled tone ${hz} Hz`);
  const down = resampleBuffer(up, 96000, 48000);
  assert.equal(down.length, input.length);
});

test("resampleBuffer anti-aliases: 15 kHz at 48k decimated to 8k loses the tone", () => {
  const input = sine(1, 15000, 0.3);
  const out = resampleBuffer(input, 48000, 8000);
  // 15 kHz is above the 4 kHz target Nyquist; it must not alias back strongly.
  let rms = 0;
  for (let i = Math.floor(out.length * 0.25); i < Math.floor(out.length * 0.75); i += 1) {
    rms += out[i] * out[i];
  }
  rms = Math.sqrt(rms / (out.length / 2));
  assert.ok(rms < 0.02, `aliased energy must be tiny (rms=${rms})`);
});

test("pitchShift preserves length and shifts a sine by the exact ratio", () => {
  const input = sine(1.5, 440, 0.3);
  const up = pitchShift(input, 12, FS);
  assert.equal(up.length, input.length, "length preserved");
  const hzUp = dominantHz(up, FS);
  assert.ok(Math.abs(hzUp - 880) < 12, `octave up measured ${hzUp} Hz`);
  const down = pitchShift(input, -12, FS);
  const hzDown = dominantHz(down, FS);
  assert.ok(Math.abs(hzDown - 220) < 8, `octave down measured ${hzDown} Hz`);
});

test("pitchShift of 0 semitones is a copy; extreme shifts stay finite", () => {
  const input = sine(0.5, 440, 0.3);
  const zero = pitchShift(input, 0, FS);
  let zeroDiff = 0;
  for (let i = 0; i < input.length; i += 1) {
    zeroDiff = Math.max(zeroDiff, Math.abs(zero[i] - input[i]));
  }
  assert.ok(zeroDiff === 0, `0 semitones must copy exactly (${zeroDiff})`);
  for (const st of [-48, 48, Number.NaN]) {
    const out = pitchShift(input, st, FS);
    for (let i = 0; i < out.length; i += 1) {
      assert.ok(Number.isFinite(out[i]), `st=${st} sample ${i}`);
    }
  }
});

test("elastic processing is deterministic", () => {
  const input = sine(1, 440, 0.3);
  const a = timeStretch(input, 1.3, FS);
  const b = timeStretch(input, 1.3, FS);
  let detDiff = 0;
  for (let i = 0; i < a.length; i += 1) detDiff = Math.max(detDiff, Math.abs(a[i] - b[i]));
  assert.ok(detDiff === 0, `renders must be identical (maxDiff=${detDiff})`);
});
