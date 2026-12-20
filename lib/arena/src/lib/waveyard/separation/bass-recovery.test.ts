import assert from "node:assert/strict";
import test from "node:test";
import { recoverWeakMdxBass, trimBassMidrangeBleed } from "./bass-recovery";

const rate = 44100;
function fixture(content: "sub" | "quiet" | "kick", existing = 0) {
  const frames = rate;
  const source = new Float32Array(frames * 2);
  const stems = ["bass", "vocals", "drums", "other"]
    .map(stemType => ({ stemType, sampleCount: frames, channels: [new Float32Array(frames), new Float32Array(frames)] }));
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const tone = Math.sin(t * Math.PI * 2 * 65);
    const hit = t < .035 ? Math.sin(t * Math.PI * 2 * 80) * Math.exp(-t * 100) : 0;
    const value = content === "sub" ? tone * .1 : content === "kick" ? hit * .1 : 0;
    for (let c = 0; c < 2; c++) {
      source[i * 2 + c] = value;
      stems[0]!.channels[c]![i] = existing * tone;
    }
  }
  return { source, stems };
}
test("an eligible sustained sub is recovered into a severely underfilled bass without dragging in the original mix", () => {
  const { source, stems } = fixture("sub");
  assert.ok(recoverWeakMdxBass(source, stems) >= 3);
  for (const name of ["drums", "other", "vocals"]) assert.ok(stems.find(s => s.stemType === name)!.channels.every(s => !s.some(Boolean)));
  const clip = stems[0]!.channels[0]!;
  const i = 7500;
  assert.equal(Math.sign(clip[i]!), Math.sign(source[2*i]!));
  const peak = clip.slice(5000, 15000).reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  assert.ok(peak > .01 && peak < .026, String(peak));
  const sum = clip[i]! + (source[2*i]! - clip[i]!);
  assert.equal(sum, source[2*i]!, "rebuilt residual and corrected bass sum to the same source");
});
test("silence, an isolated kick, normal bass, and a mismatched timeline are not reassigned", () => {
  for (const f of [fixture("quiet"), fixture("kick"), fixture("sub", .06)]) {
    const before = f.stems[0]!.channels[0]!.slice();
    assert.equal(recoverWeakMdxBass(f.source, f.stems), 0);
    assert.deepEqual(f.stems[0]!.channels[0], before);
  }
  const f = fixture("sub");
  f.stems[1]!.sampleCount--;
  assert.equal(recoverWeakMdxBass(f.source, f.stems), 0);
});


test("a sustained low note already owned by another isolated role is not recast as bass", () => {
  for (const role of ["drums", "other", "vocals"]) {
    const f = fixture("sub");
    const competitor = f.stems.find(stem => stem.stemType === role)!;
    for (let i = 0; i < competitor.sampleCount; i++) {
      competitor.channels[0]![i] = f.source[2*i]! * .4;
      competitor.channels[1]![i] = f.source[2*i+1]! * .4;
    }
    assert.equal(recoverWeakMdxBass(f.source, f.stems), 0, role);
    assert.ok(f.stems[0]!.channels.every(samples => !samples.some(Boolean)));
  }
});


test("center evidence does not authorize transferring unrelated stereo side material", () => {
  const f = fixture("sub");
  for (let i = 0; i < rate; i++) {
    const side = .045 * Math.sin(i * Math.PI * 2 * 80 / rate);
    f.source[2*i] += side;
    f.source[2*i+1] -= side;
  }
  assert.ok(recoverWeakMdxBass(f.source, f.stems) > 0);
  assert.deepEqual(f.stems[0]!.channels[0], f.stems[0]!.channels[1]);
});

test("cleanup turns down an unsupported midrange burst without changing other stems", () => {
  const f = fixture("quiet");
  for (let i = 0; i < rate; i++) {
    const other = .13 * Math.sin(i * Math.PI * 2 * 360 / rate);
    for (let c = 0; c < 2; c++) {
      f.source[i*2+c] = other;
      f.stems[0]!.channels[c]![i] = other * .1;
      f.stems[3]!.channels[c]![i] = other;
    }
  }
  const baseline = f.stems[0]!.channels[0]!.slice();
  const other = f.stems[3]!.channels[0]!.slice();
  assert.ok(trimBassMidrangeBleed(f.source,f.stems) >= 3);
  const i = 15_000;
  assert.ok(Math.abs(f.stems[0]!.channels[0]![i]!) < Math.abs(baseline[i]!) * .2);
  assert.deepEqual(f.stems[3]!.channels[0], other);
});

test("cleanup does not turn down a bass cue, even when it is only present on one side", () => {
  for (const fundamental of [63, 140]) {
    const f = fixture("quiet");
    for (let i = 0; i < rate; i++) {
      const bass = .05 * Math.sin(i * Math.PI * 2 * fundamental / rate);
      const harmonic = .1 * Math.sin(i * Math.PI * 2 * 430 / rate);
      f.source[2*i] = bass + harmonic;
      f.source[2*i+1] = harmonic;
      f.stems[0]!.channels[0]![i] = bass + harmonic * .3;
      f.stems[0]!.channels[1]![i] = harmonic * .3;
    }
    const before=f.stems[0]!.channels[0]!.slice();
    assert.equal(trimBassMidrangeBleed(f.source,f.stems),0);
    assert.deepEqual(f.stems[0]!.channels[0],before);
  }
});

test("matching vocal spill gets a deeper fade, unlike unrelated or opposite-side notes", () => {
  const at = rate / 2 + 19;
  for (const match of ["both", "brief", "unrelated", "left-only"]) {
    const f = fixture("quiet");
    for (let i = 0; i < rate; i++) {
      const leak = .035 * Math.sin(i * Math.PI * 2 * 260 / rate);
      const unrelated = .07 * Math.sin(i * Math.PI * 2 * 315 / rate);
      const bed = .19 * Math.sin(i * Math.PI * 2 * 510 / rate);
      for (let c = 0; c < 2; c++) {
        const vocal = match === "both" || (match === "left-only" && !c)
          || (match === "brief" && i >= rate / 2 && i < .75 * rate) ? leak * 2 : unrelated;
        f.source[i * 2 + c] = bed + vocal;
        f.stems[0]!.channels[c]![i] = leak;
        f.stems[1]!.channels[c]![i] = vocal;
      }
    }
    const before = f.stems[0]!.channels[0]![at]!;
    assert.ok(trimBassMidrangeBleed(f.source, f.stems) >= 3, match);
    const ratio = f.stems[0]!.channels[0]![at]! / before;
    assert.ok(Math.abs(ratio - 10 ** ((match === "both" ? -30 : -15) / 20)) < 1e-6, match);
  }
});

test("a sharp low-band check cleans a false bass cue without removing a quiet sub", () => {
  const frames = 2 * rate;
  const from = Math.round(rate * .85), to = Math.round(rate * .95);
  for (const hasBassNote of [false, true]) {
    const source = new Float32Array(frames * 2);
    const stems = ["bass", "vocals", "drums", "other"].map(stemType =>
      ({ stemType, sampleCount: frames, channels: [new Float32Array(frames), new Float32Array(frames)] }));
    for (let i = 0; i < frames; i++) {
      const t = 2 * Math.PI * i / rate;
      const bright = Math.sin(t * 260);
      const sub = .00010 * Math.sin(t * 70);
      const upperBass = hasBassNote ? .012 * Math.sin(t * 177) : 0;
      for (let c = 0; c < 2; c++) {
        source[2*i+c] = .32 * Math.sin(t * 570) + (i < rate * 1.25 ? .16 : .043) * bright + sub + (!c ? upperBass : 0);
        stems[0]!.channels[c]![i] = .007 * bright + sub + (!c ? upperBass : 0);
      }
    }
    const before = stems[0]!.channels[0]!.slice();
    trimBassMidrangeBleed(source,stems);
    const after = stems[0]!.channels[0]!;
    // Integer cycles of both tones, so the bright harmonic doesn't
    // contaminate the 70 Hz measurement.
    const project = (hz: number, samples: Float32Array) => {
      let dot = 0;
      for (let i = from; i < to; i++) dot += Math.sin(2 * Math.PI * i * hz / rate) * samples[i]!;
      return dot;
    };
    if (hasBassNote) assert.deepEqual(after.slice(from,to), before.slice(from,to));
    else {
      assert.ok(project(260, after) < .33 * project(260, before));
      assert.ok(Math.abs(project(70, after) - project(70, before)) < .15 * Math.abs(project(70, before)));
    }
  }
});
