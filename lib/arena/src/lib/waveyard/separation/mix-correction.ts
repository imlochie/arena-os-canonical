import { open } from "node:fs/promises";

export type MixCorrectionStem = {
  channels: Float32Array[];
  sampleCount: number;
};

const WAV_HEADER_BYTES = 44;
const WAV_SAMPLE_RATE = 44_100;
const WAV_CHANNELS = 2;
const WAV_BLOCK_ALIGN = WAV_CHANNELS * 2;
const FRAMES_PER_WRITE = 32_768;

/**
 * Choose one common gain for the model stems and their source residual. The
 * same gain preserves their relative balance and keeps every saved WAV from
 * clipping when encoded as 16-bit PCM.
 */
export function mixCorrectionHeadroomGain(
  sourcePcm: Float32Array,
  stems: readonly MixCorrectionStem[],
  ceiling = 0.99,
): number | null {
  if (
    sourcePcm.length === 0
    || sourcePcm.length % 2 !== 0
    || stems.length === 0
    || !Number.isFinite(ceiling)
    || ceiling <= 0
    || ceiling > 1
  ) return null;

  const frames = sourcePcm.length / 2;
  if (stems.some((stem) =>
    stem.sampleCount !== frames
    || stem.channels.length !== 2
    || stem.channels.some((channel) => channel.length !== frames),
  )) return null;

  let peak = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    const sourceLeft = sourcePcm[frame * 2]!;
    const sourceRight = sourcePcm[frame * 2 + 1]!;
    if (!Number.isFinite(sourceLeft) || !Number.isFinite(sourceRight)) {
      throw new Error("The source contains non-finite audio samples; mix correction was not published.");
    }
    let sumLeft = 0;
    let sumRight = 0;
    peak = Math.max(peak, Math.abs(sourceLeft), Math.abs(sourceRight));
    for (const stem of stems) {
      const left = stem.channels[0]![frame]!;
      const right = stem.channels[1]![frame]!;
      if (!Number.isFinite(left) || !Number.isFinite(right)) {
        throw new Error("A separated stem contains non-finite audio samples; mix correction was not published.");
      }
      peak = Math.max(peak, Math.abs(left), Math.abs(right));
      sumLeft += left;
      sumRight += right;
    }
    peak = Math.max(peak, Math.abs(sourceLeft - sumLeft), Math.abs(sourceRight - sumRight));
  }
  return peak > ceiling ? ceiling / peak : 1;
}

function wavHeader(frames: number): Buffer {
  const dataBytes = frames * WAV_BLOCK_ALIGN;
  if (!Number.isSafeInteger(dataBytes) || dataBytes > 0xffff_ffff - 36) {
    throw new Error("The mix-correction WAV is too large for RIFF.");
  }
  const header = Buffer.alloc(WAV_HEADER_BYTES);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(WAV_CHANNELS, 22);
  header.writeUInt32LE(WAV_SAMPLE_RATE, 24);
  header.writeUInt32LE(WAV_SAMPLE_RATE * WAV_BLOCK_ALIGN, 28);
  header.writeUInt16LE(WAV_BLOCK_ALIGN, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

async function writeAll(file: Awaited<ReturnType<typeof open>>, bytes: Buffer, position: number) {
  let offset = 0;
  while (offset < bytes.length) {
    const result = await file.write(bytes, offset, bytes.length - offset, position + offset);
    if (result.bytesWritten <= 0) throw new Error("The mix-correction WAV could not be written.");
    offset += result.bytesWritten;
  }
}

/**
 * Stream a hidden correction WAV to disk without allocating a second
 * full-length PCM buffer. It is the source minus every primary stem, with the
 * same common headroom gain applied to both the correction and model outputs.
 */
export async function writeMixCorrectionWav(
  path: string,
  sourcePcm: Float32Array,
  stems: readonly MixCorrectionStem[],
  commonGain: number,
): Promise<number> {
  const frames = sourcePcm.length / 2;
  const verifiedGain = mixCorrectionHeadroomGain(sourcePcm, stems);
  if (
    verifiedGain === null
    || !Number.isFinite(commonGain)
    || commonGain <= 0
    || commonGain > verifiedGain + 1e-9
  ) throw new Error("The source and separated stems are not aligned for mix correction.");

  const file = await open(path, "w");
  try {
    await writeAll(file, wavHeader(frames), 0);
    let position = WAV_HEADER_BYTES;
    for (let start = 0; start < frames; start += FRAMES_PER_WRITE) {
      const count = Math.min(FRAMES_PER_WRITE, frames - start);
      const chunk = Buffer.allocUnsafe(count * WAV_BLOCK_ALIGN);
      let offset = 0;
      for (let frame = start; frame < start + count; frame += 1) {
        let left = sourcePcm[frame * 2]!;
        let right = sourcePcm[frame * 2 + 1]!;
        for (const stem of stems) {
          left -= stem.channels[0]![frame]!;
          right -= stem.channels[1]![frame]!;
        }
        const leftSample = Math.round(Math.max(-1, Math.min(1, left * commonGain)) * 32_767);
        const rightSample = Math.round(Math.max(-1, Math.min(1, right * commonGain)) * 32_767);
        chunk.writeInt16LE(leftSample, offset);
        chunk.writeInt16LE(rightSample, offset + 2);
        offset += WAV_BLOCK_ALIGN;
      }
      await writeAll(file, chunk, position);
      position += chunk.length;
    }
  } finally {
    await file.close();
  }
  return WAV_HEADER_BYTES + frames * WAV_BLOCK_ALIGN;
}
