import { open, writeFile } from "node:fs/promises";

/**
 * Demucs v4 subtracts a single mean across both channels, then adds it to
 * EVERY output stem. A nonzero input mean is therefore duplicated by the
 * number of stems. Supply the same quantized AC input with common DC removed
 * once, before Demucs' own normalization, without clipping or changing gain.
 * This is temporary model input only; the original source/PCM stays intact.
 */
export type DeepInputPreparation = {
  mode: "pcm16-unchanged" | "float32-dc-centered";
  frames: number;
  originalCommonMean: number;
  centeredCommonMean: number;
};

const HEADER = 44, FLOAT_HEADER = 56, SAMPLE_RATE = 44100;
const tag = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

function inspectCanonicalPcm16(bytes: Uint8Array) {
  if (bytes.byteLength < HEADER) throw new Error("Deep input requires canonical stereo PCM16 WAV.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dataBytes = view.getUint32(40, true);
  if (tag(bytes, 0) !== "RIFF" || tag(bytes, 8) !== "WAVE" ||
      tag(bytes, 12) !== "fmt " || tag(bytes, 36) !== "data" ||
      view.getUint32(4, true) !== bytes.byteLength - 8 ||
      view.getUint32(16, true) !== 16 || view.getUint16(20, true) !== 1 ||
      view.getUint16(22, true) !== 2 || view.getUint32(24, true) !== SAMPLE_RATE ||
      view.getUint32(28, true) !== SAMPLE_RATE * 4 ||
      view.getUint16(32, true) !== 4 || view.getUint16(34, true) !== 16 ||
      dataBytes === 0 || dataBytes % 4 || dataBytes !== bytes.byteLength - HEADER) {
    throw new Error("Deep input requires canonical stereo PCM16 at 44100 Hz.");
  }
  const frames = dataBytes / 4, samples = frames * 2;
  let sum = 0, square = 0;
  for(let offset = HEADER; offset < bytes.byteLength; offset += 2) {
    const x = view.getInt16(offset, true);
    sum += x;
    square += x * x;
  }
  const meanUnits = sum / samples;
  const varianceUnits = Math.max(0, square / samples - meanUnits * meanUnits);
  return {view, frames, samples, meanUnits, varianceUnits};
}

function floatHeader(frames: number) {
  const dataBytes = frames * 8;
  if (!Number.isSafeInteger(dataBytes) || dataBytes + FLOAT_HEADER - 8 > 0xffffffff) {
    throw new Error("Centered Deep input exceeds the RIFF size limit.");
  }
  const h = Buffer.alloc(FLOAT_HEADER);
  h.write("RIFF", 0);
  h.writeUInt32LE(dataBytes + FLOAT_HEADER - 8, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20); // IEEE 754 float, not integer PCM
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(SAMPLE_RATE, 24);
  h.writeUInt32LE(SAMPLE_RATE * 8, 28);
  h.writeUInt16LE(8, 32);
  h.writeUInt16LE(32, 34);
  h.write("fact", 36);
  h.writeUInt32LE(4, 40);
  h.writeUInt32LE(frames, 44);
  h.write("data", 48);
  h.writeUInt32LE(dataBytes, 52);
  return h;
}

/** Write the canonical WAV unchanged if no meaningful common DC exists.
 * Otherwise write a bounded-memory IEEE-float WAV to retain samples above
 * unity after centering (rounding/clipping these would distort music). */
export async function writeDeepSeparationInput(path: string, pcm16: Uint8Array): Promise<DeepInputPreparation> {
  const {view,frames,samples,meanUnits,varianceUnits} = inspectCanonicalPcm16(pcm16);
  const mean = meanUnits / 32768;
  // One integer quantization unit is enough to distinguish meaningful DC
  // from rounding noise. A constant/near-flat recording retains the old
  // engine path rather than introducing a silent normalization input.
  if (Math.abs(meanUnits) < 1 || varianceUnits <= 1) {
    await writeFile(path, pcm16);
    return {mode:"pcm16-unchanged",frames,originalCommonMean:mean,centeredCommonMean:mean};
  }
  const header = floatHeader(frames);
  const f = await open(path, "w");
  let position = 0, writtenSum = 0;
  const writeAll = async (bytes: Buffer) => {
    let offset = 0;
    while(offset < bytes.length) {
      const result = await f.write(bytes, offset, bytes.length - offset, position);
      if(!result.bytesWritten) throw new Error("Could not write centered Deep input.");
      offset += result.bytesWritten;
      position += result.bytesWritten;
    }
  };
  try {
    await writeAll(header);
    const chunk = Buffer.alloc(65536 * 4);
    for(let start=0; start<samples; start+=65536) {
      const count = Math.min(65536, samples-start);
      for(let i=0;i<count;i++) {
        const sample = Math.fround((view.getInt16(HEADER+(start+i)*2,true)-meanUnits)/32768);
        chunk.writeFloatLE(sample,i*4);
        writtenSum += sample;
      }
      await writeAll(chunk.subarray(0,count*4));
    }
    if(position!==FLOAT_HEADER+samples*4) throw new Error("Centered Deep input frame count changed.");
  } finally {
    await f.close();
  }
  return {mode:"float32-dc-centered",frames,originalCommonMean:mean,centeredCommonMean:writtenSum/samples};
}
