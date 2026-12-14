import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { decodeWav16 } from "@workspace/arena/lib/waveyard/mixer/synth";
import {
  mixCorrectionHeadroomGain,
  writeMixCorrectionWav,
} from "./mix-correction";

test("mix correction plus encoded stems reconstructs the source within PCM rounding", async () => {
  const source = new Float32Array([
    0.25, -0.125,
    0.75, 0.5,
    -0.5, 0.125,
    0.0625, -0.25,
  ]);
  const stems = [
    { sampleCount: 4, channels: [new Float32Array([0.125, 0.25, -0.25, 0.0625]), new Float32Array([-0.0625, 0.125, 0.0625, -0.125])] },
    { sampleCount: 4, channels: [new Float32Array([0.0625, 0.25, -0.125, 0]), new Float32Array([-0.03125, 0.125, 0.03125, -0.0625])] },
  ];
  const gain = mixCorrectionHeadroomGain(source, stems);
  assert.equal(gain, 1);

  const directory = await mkdtemp(join(tmpdir(), "waveyard-mix-correction-"));
  const correctionPath = join(directory, "mix-correction.wav");
  try {
    const fileSize = await writeMixCorrectionWav(correctionPath, source, stems, gain!);
    const correction = decodeWav16(new Uint8Array(await readFile(correctionPath)));
    assert.ok(correction);
    assert.equal(correction.frames, 4);
    assert.equal(fileSize, 44 + 4 * 4);
    for (let sample = 0; sample < source.length; sample += 1) {
      const stemIndex = Math.floor(sample / 2);
      const channelIndex = sample % 2;
      const reconstructed = stems.reduce(
        (sum, stem) => sum + Math.round(stem.channels[channelIndex]![stemIndex]! * 32_767) / 32_767,
        correction.samples[sample]!,
      );
      const sourcePcm = Math.round(source[sample]! * 32_767) / 32_767;
      assert.ok(Math.abs(reconstructed - sourcePcm) <= 2 / 32_767);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("mix correction applies one headroom gain to every component", () => {
  const source = new Float32Array([0.9, -0.9, 0.1, -0.1]);
  const stems = [{
    sampleCount: 2,
    channels: [new Float32Array([0.8, 0]), new Float32Array([0, 0])],
  }];
  const gain = mixCorrectionHeadroomGain(source, stems);
  assert.ok(gain !== null && gain < 1);
  assert.ok(Math.abs((0.9 - 0.8) * gain) <= 0.99);
  assert.equal(mixCorrectionHeadroomGain(source, [{ ...stems[0]!, sampleCount: 1 }]), null);
});
