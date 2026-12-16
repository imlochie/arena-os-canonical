import assert from "node:assert/strict";
import test from "node:test";

import { measureUnexplainedPitchedContent } from "../lib/arena/src/lib/waveyard/mixer/pitched-artifacts.ts";
import { generateWaveyardMusicalFixture } from "./waveyard-musical-fixtures.ts";

function sumStems(fixture: ReturnType<typeof generateWaveyardMusicalFixture>): Float32Array {
  const mix = new Float32Array(fixture.stems.vocals.length);
  for (const stem of Object.values(fixture.stems)) {
    for (let index = 0; index < mix.length; index += 1) mix[index] += stem[index]!;
  }
  return mix;
}

function truthEvents(fixture: ReturnType<typeof generateWaveyardMusicalFixture>) {
  return fixture.expectedEvents
    .filter((event) => event.midi !== undefined)
    .map((event) => ({
      startMs: event.startMs,
      endMs: event.startMs + event.durationMs,
      midi: event.midi!,
      confidence: 1,
    }));
}

function findUnexplainedFrequency(events: ReturnType<typeof truthEvents>, startMs: number, endMs: number): number {
  const frameCenters: number[] = [];
  const windowMs = (4096 / 22_050) * 1000;
  const hopMs = (2048 / 22_050) * 1000;
  for (let center = startMs + windowMs / 2; center < endMs - windowMs / 2; center += hopMs) frameCenters.push(center);
  for (let frequencyHz = 300; frequencyHz <= 5_000; frequencyHz += 0.5) {
    const unexplainedEverywhere = frameCenters.every((centerMs) => {
      const active = events.filter((event) => event.startMs <= centerMs && centerMs <= event.endMs);
      return active.every((event) => {
        const fundamental = 440 * 2 ** ((event.midi - 69) / 12);
        return Array.from({ length: 8 }, (_, index) => fundamental * (index + 1))
          .every((harmonic) => Math.abs(1200 * Math.log2(frequencyHz / harmonic)) > 38);
      });
    });
    if (unexplainedEverywhere) return frequencyHz;
  }
  throw new Error("Could not find a frequency outside the active construction-truth harmonic series.");
}

test("exact-truth coherent multistem mix passes the sustained pitched-artifact check", () => {
  const fixture = generateWaveyardMusicalFixture(659);
  const result = measureUnexplainedPitchedContent(sumStems(fixture), fixture.sampleRate, truthEvents(fixture));
  assert.equal(result.status, "pass", JSON.stringify(result.suspiciousSegments));
  assert.ok(result.analyzedWindows > 0);
  assert.ok(result.confidence !== null && result.confidence >= 0.8);
});

test("a sustained unexplained sine in rendered PCM fails with its time and pitch", () => {
  const fixture = generateWaveyardMusicalFixture(659);
  const mix = sumStems(fixture);
  const sampleRate = fixture.sampleRate;
  const startMs = 6_000;
  const endMs = 8_000;
  const events = truthEvents(fixture);
  const frequencyHz = findUnexplainedFrequency(events, startMs, endMs);
  for (let frame = Math.round((startMs / 1000) * sampleRate); frame < Math.round((endMs / 1000) * sampleRate); frame += 1) {
    const tone = Math.sin((2 * Math.PI * frequencyHz * frame) / sampleRate) * 0.35;
    mix[frame * 2] += tone;
    mix[frame * 2 + 1] += tone;
  }

  const result = measureUnexplainedPitchedContent(mix, sampleRate, events);
  assert.equal(result.status, "fail", JSON.stringify(result));
  assert.ok(result.suspiciousSegments.some((segment) =>
    segment.startMs < endMs && segment.endMs > startMs && Math.abs(segment.frequencyHz - frequencyHz) < 25,
  ), JSON.stringify(result.suspiciousSegments));
});

test("a quieter wrong tone is caught under a louder construction-truth melody", () => {
  const sampleRate = 22_050;
  const frames = sampleRate * 4;
  const mix = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    const time = frame / sampleRate;
    const valid = Math.sin(2 * Math.PI * 440 * time) * 0.75;
    const wrong = Math.sin(2 * Math.PI * 777 * time) * 0.22;
    mix[frame * 2] = valid + wrong;
    mix[frame * 2 + 1] = valid + wrong;
  }
  const result = measureUnexplainedPitchedContent(mix, sampleRate, [
    { startMs: 0, endMs: 4_000, midi: 69, confidence: 1 },
  ]);
  assert.equal(result.status, "fail", JSON.stringify(result));
  assert.ok(result.suspiciousSegments.some((segment) => Math.abs(segment.frequencyHz - 777) < 10));
});

test("unexplained sub-bass and bass pitches are inside the detector band", () => {
  const sampleRate = 22_050;
  const frames = sampleRate * 5;
  const mix = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    const time = frame / sampleRate;
    const valid = Math.sin(2 * Math.PI * 440 * time) * 0.7;
    const wrongBass = Math.sin(2 * Math.PI * 55 * time) * 0.35;
    mix[frame * 2] = valid + wrongBass;
    mix[frame * 2 + 1] = valid + wrongBass;
  }
  const result = measureUnexplainedPitchedContent(mix, sampleRate, [
    { startMs: 0, endMs: 5_000, midi: 69, confidence: 1 },
  ]);
  assert.equal(result.status, "fail", JSON.stringify(result));
  assert.ok(result.suspiciousSegments.some((segment) => Math.abs(segment.frequencyHz - 55) < 3));
});

test("an unexplained 27.5 Hz sub-bass tone is not hidden below the bass range", () => {
  const sampleRate = 22_050;
  const frames = sampleRate * 6;
  const mix = new Float32Array(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    const time = frame / sampleRate;
    const valid = Math.sin(2 * Math.PI * 440 * time) * 0.72;
    const wrong = Math.sin(2 * Math.PI * 27.5 * time) * 0.38;
    mix[frame * 2] = valid + wrong;
    mix[frame * 2 + 1] = valid + wrong;
  }
  const result = measureUnexplainedPitchedContent(mix, sampleRate, [
    { startMs: 0, endMs: 6_000, midi: 69, confidence: 1 },
  ]);
  assert.equal(result.status, "fail", JSON.stringify(result));
  assert.ok(result.suspiciousSegments.some((segment) => Math.abs(segment.frequencyHz - 27.5) < 2));
});

test("missing or low-confidence note truth abstains instead of passing", () => {
  const fixture = generateWaveyardMusicalFixture(659);
  const mix = sumStems(fixture);
  assert.equal(measureUnexplainedPitchedContent(mix, fixture.sampleRate, null).status, "unavailable");
  const uncertain = truthEvents(fixture).map((event) => ({ ...event, confidence: 0.4 }));
  assert.equal(measureUnexplainedPitchedContent(mix, fixture.sampleRate, uncertain).status, "unavailable");
  const overconfident = truthEvents(fixture).map((event) => ({ ...event, confidence: 1.1 }));
  assert.equal(measureUnexplainedPitchedContent(mix, fixture.sampleRate, overconfident).status, "unavailable");
});

test("reported confidence follows the supplied note-truth confidence", () => {
  const sampleRate = 22_050;
  const mix = new Float32Array(sampleRate * 4 * 2);
  for (let frame = 0; frame < sampleRate * 4; frame += 1) {
    const value = Math.sin(2 * Math.PI * 440 * frame / sampleRate) * 0.5;
    mix[frame * 2] = value;
    mix[frame * 2 + 1] = value;
  }
  const result = measureUnexplainedPitchedContent(mix, sampleRate, [
    { startMs: 0, endMs: 4_000, midi: 69, confidence: 0.87 },
  ]);
  assert.equal(result.status, "pass");
  assert.equal(result.confidence, 0.87);
});
