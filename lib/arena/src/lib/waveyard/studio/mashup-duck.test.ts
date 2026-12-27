/**
 * The mashup duck — the bed's answer to the vocal.
 *
 * The behaviour under test is a real-audio finding: the bed used to duck
 * across the whole planned vocal segment, so it was scooped out of every
 * rest, breath and count-in inside a segment. The duck now follows the
 * vocal's own level.
 *
 * The fixtures here are synthetic on purpose and the reason is stated in
 * each test: they pin the arithmetic of the envelope (a known level at a
 * known time must produce a known depth), not a listening claim. The
 * real-audio evidence lives in scripts/waveyard-real-audio-duck-ab.ts and
 * in generated-artifacts/real-audio-fidelity/duck-ab/manifest.json.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMashupDuckCurve,
  duckDepthAt,
  MASHUP_DUCK_FLOOR_DB,
  MASHUP_DUCK_FULL_DB,
  type MashupDuckSegment,
} from "./mashup-duck";

const RATE = 44_100;

function tone(frames: number, level: number): Float32Array {
  const pcm = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    pcm[frame * 2] = level;
    pcm[frame * 2 + 1] = level;
  }
  return pcm;
}

test("the duck is silent where the vocal is silent and full where the vocal sings", () => {
  const half = RATE;
  const pcm = new Float32Array(half * 2 * 2);
  pcm.set(tone(half, 0.5), half * 2);
  const curve = buildMashupDuckCurve(
    [{ startFrame: 0, pcm, gainAt: () => 1 }],
    RATE * 2,
    RATE,
  );
  // The release is 160 ms, so a depth is only read after the smoothing has
  // settled; a point in the middle of each half is unambiguous.
  const quiet = duckDepthAt(curve, Math.round(RATE * 0.5));
  const loud = duckDepthAt(curve, Math.round(RATE * 1.5));
  assert.ok(quiet < 0.01, `a silent vocal must not duck the bed, got ${quiet}`);
  assert.ok(loud > 0.99, `a singing vocal must duck the bed fully, got ${loud}`);
});

test("the duck depth is relative to the segment's own peak, not an absolute level", () => {
  const segment = (level: number): MashupDuckSegment => ({
    startFrame: 0,
    pcm: tone(RATE, level),
    gainAt: () => 1,
  });
  const loud = buildMashupDuckCurve([segment(0.5)], RATE, RATE);
  const soft = buildMashupDuckCurve([segment(0.01)], RATE, RATE);
  assert.ok(Math.abs(duckDepthAt(loud, RATE / 2) - duckDepthAt(soft, RATE / 2)) < 0.02,
    "a quiet take must duck just as much as a loud one");
});

test("the depth ramps linearly between the floor and the full-depth point", () => {
  const peak = 0.5;
  const peakFrames = Math.round(RATE * 0.25);
  const totalFrames = RATE * 2;
  const build = (belowPeakDb: number): Float32Array => {
    const pcm = tone(totalFrames, 0);
    pcm.set(tone(peakFrames, peak), 0);
    const level = peak * 10 ** (belowPeakDb / -20);
    for (let frame = peakFrames; frame < totalFrames; frame += 1) {
      pcm[frame * 2] = level;
      pcm[frame * 2 + 1] = level;
    }
    return pcm;
  };
  const span = MASHUP_DUCK_FLOOR_DB - MASHUP_DUCK_FULL_DB;
  // Read well after the level change so the 160 ms release has settled.
  const at = (belowPeakDb: number): number => duckDepthAt(
    buildMashupDuckCurve([{ startFrame: 0, pcm: build(belowPeakDb), gainAt: () => 1 }], totalFrames, RATE),
    Math.round(RATE * 1.9),
  );
  // At the full-depth distance the duck is complete.
  assert.ok(at(MASHUP_DUCK_FULL_DB) > 0.99, `full depth at ${MASHUP_DUCK_FULL_DB} dB below the peak`);
  // Halfway between the floor and the full-depth point the duck is halfway.
  const halfway = MASHUP_DUCK_FULL_DB + span / 2;
  assert.ok(Math.abs(at(halfway) - 0.5) < 0.03, `half depth at ${halfway.toFixed(1)} dB, got ${at(halfway)}`);
  // At the floor the bed is left alone.
  assert.ok(at(MASHUP_DUCK_FLOOR_DB) < 0.01, `no duck at the floor, got ${at(MASHUP_DUCK_FLOOR_DB)}`);
  // Below the floor there is nothing to duck under.
  assert.ok(at(MASHUP_DUCK_FLOOR_DB + 10) < 0.01, "below the floor the bed is left alone");
});

test("a segment that fades out releases the bed instead of holding it down", () => {
  const totalFrames = RATE * 2;
  const curve = buildMashupDuckCurve(
    [{
      startFrame: 0,
      pcm: tone(totalFrames, 0.5),
      gainAt: (frame) => (frame < RATE / 2 ? 1 : Math.max(0, 1 - (frame - RATE / 2) / (RATE / 4))),
    }],
    totalFrames,
    RATE,
  );
  assert.ok(duckDepthAt(curve, Math.round(RATE * 0.4)) > 0.9, "the bed ducks while the vocal is present");
  // The fade ends at 0.75 s; the release then takes the bed back over its
  // 160 ms time constant, so a second later the duck is nearly gone.
  assert.ok(duckDepthAt(curve, Math.round(RATE * 1.9)) < 0.02, "the bed comes back when the vocal fades");
});

test("a silent segment never ducks the bed", () => {
  const curve = buildMashupDuckCurve(
    [{ startFrame: 0, pcm: new Float32Array(RATE * 2), gainAt: () => 1 }],
    RATE,
    RATE,
  );
  assert.equal(duckDepthAt(curve, RATE / 2), 0);
});
