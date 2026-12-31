import { open, unlink, type FileHandle } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { OutputPeakLimiter } from "../output-peak-limiter";

const BYTES_PER_FRAME = 8;
const DEFAULT_CHUNK_FRAMES = 4096;
const MAX_CHUNK_FRAMES = 16384;

/** Render a known-length stereo interleaved f32le premaster through the same
 * linked peak limiter as live playback. Output is f32le, with no normalization,
 * integer quantization or dither. The caller owns the final encode/publication.
 * OutputPath must be a new private scratch path; failed renders remove it.
 */
export async function renderOfflineStereoPeak(input: {
  inputPath: string;
  outputPath: string;
  frames: number;
  sampleRate: number;
  ceiling?: number;
  signal?: AbortSignal;
  chunkFrames?: number;
}): Promise<{ frames: number; sampleRate: number; delayFrames: number; ceiling: number }> {
  const { frames, sampleRate, signal, inputPath, outputPath } = input;
  const ceiling = input.ceiling ?? 0.98;
  const chunkFrames = input.chunkFrames ?? DEFAULT_CHUNK_FRAMES;
  if (!Number.isSafeInteger(frames) || frames < 0 || frames > Math.floor(Number.MAX_SAFE_INTEGER / BYTES_PER_FRAME) ||
    !Number.isInteger(sampleRate) || sampleRate <= 0 || sampleRate > 384000 ||
    !Number.isFinite(ceiling) || ceiling <= 0 || ceiling >= 1 ||
    !Number.isInteger(chunkFrames) || chunkFrames < 1 || chunkFrames > MAX_CHUNK_FRAMES) {
    throw new Error("Invalid offline stereo peak render geometry.");
  }
  signal?.throwIfAborted();
  const limiter = new OutputPeakLimiter(sampleRate, ceiling);
  const delayFrames = limiter.delayFrames;
  const byteLength = frames * BYTES_PER_FRAME;
  const source = await open(inputPath, "r");
  let output: FileHandle | undefined;
  let createdOutput = false;
  let completed = false;
  try {
    const geometry = await source.stat();
    if (!geometry.isFile() || geometry.size !== byteLength) throw new Error("Invalid offline stereo premaster length.");
    output = await open(outputPath, "wx", 0o600);
    createdOutput = true;
    const raw = Buffer.alloc(chunkFrames * BYTES_PER_FRAME);
    const left = new Float32Array(chunkFrames);
    const right = new Float32Array(chunkFrames);
    const outLeft = new Float32Array(chunkFrames);
    const outRight = new Float32Array(chunkFrames);
    let processedFrames = 0;
    let writtenFrames = 0;

    async function processChunk(count: number) {
      limiter.process([left.subarray(0, count), right.subarray(0, count)],
        [outLeft.subarray(0, count), outRight.subarray(0, count)]);
      const start = Math.min(count, Math.max(0, delayFrames - processedFrames));
      for (let i = start; i < count; i += 1) {
        const l = outLeft[i]!, r = outRight[i]!;
        if (!Number.isFinite(l) || !Number.isFinite(r) || Math.abs(l) >= 1 || Math.abs(r) >= 1) {
          throw new Error("Invalid offline stereo peak limiter output.");
        }
        const at = (i - start) * BYTES_PER_FRAME;
        raw.writeFloatLE(l, at);
        raw.writeFloatLE(r, at + 4);
      }
      const bytes = (count - start) * BYTES_PER_FRAME;
      let offset = 0;
      while (offset < bytes) {
        const result = await output!.write(raw, offset, bytes - offset, writtenFrames * BYTES_PER_FRAME + offset);
        if (result.bytesWritten <= 0) throw new Error("Offline stereo peak write made no progress.");
        offset += result.bytesWritten;
      }
      processedFrames += count;
      writtenFrames += count - start;
      // A bounded batch also yields when the filesystem resolves immediately.
      await setImmediate(undefined, { signal });
    }

    while (processedFrames < frames) {
      signal?.throwIfAborted();
      const count = Math.min(chunkFrames, frames - processedFrames);
      const bytes = count * BYTES_PER_FRAME;
      let offset = 0;
      while (offset < bytes) {
        const result = await source.read(raw, offset, bytes - offset, processedFrames * BYTES_PER_FRAME + offset);
        if (result.bytesRead <= 0) throw new Error("Truncated offline stereo premaster.");
        offset += result.bytesRead;
      }
      for (let i = 0; i < count; i += 1) {
        const l = raw.readFloatLE(i * BYTES_PER_FRAME), r = raw.readFloatLE(i * BYTES_PER_FRAME + 4);
        if (!Number.isFinite(l) || !Number.isFinite(r)) throw new Error("Nonfinite offline stereo premaster sample.");
        left[i] = l;
        right[i] = r;
      }
      await processChunk(count);
    }
    left.fill(0);
    right.fill(0);
    // Padding is processing-only: discard exactly the leading delay and drain
    // exactly that delay even for a source shorter than the lookahead.
    for (let remaining = delayFrames; remaining > 0;) {
      signal?.throwIfAborted();
      const count = Math.min(chunkFrames, remaining);
      await processChunk(count);
      remaining -= count;
    }
    if (writtenFrames !== frames || (await source.stat()).size !== byteLength || (await output.stat()).size !== byteLength) {
      throw new Error("Offline stereo peak render length changed.");
    }
    signal?.throwIfAborted();
    await output.close();
    output = undefined;
    completed = true;
    return { frames, sampleRate, delayFrames, ceiling };
  } finally {
    try {
      await output?.close();
    } finally {
      try { await source.close(); }
      finally { if (createdOutput && !completed) await unlink(outputPath); }
    }
  }
}
