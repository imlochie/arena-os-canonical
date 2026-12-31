import {
  parseHttpContentRange,
  parsePcm16WavHeader,
  type Pcm16WavHeader,
} from "./arrangement-preview-segments";

const WAV_HEADER_BYTES = 44;
export const DEFAULT_PCM16_WAV_MAX_CHUNK_BYTES = 1_048_576;

export type Pcm16WavFrameRange = {
  /** Zero-based frame index in the WAV data. */
  startFrame: number;
  /** Exact number of interleaved source frames to read; ranges are not clamped. */
  frameCount: number;
};

export type Pcm16WavPlanes = {
  sampleRate: number;
  channels: number;
  startFrame: number;
  frameCount: number;
  /** One Float32Array per source channel. Mono WAVs produce one plane, not duplicated stereo. */
  planes: Float32Array[];
};

export type Pcm16WavRangeReaderOptions = {
  /** Maximum encoded PCM bytes accepted for any one frame-range request. Defaults to 1 MiB. */
  maxChunkBytes?: number;
  /** Required only for checksum-bound explicit bank recovery. */
  nativeRecoveryBinding?:string;
  /** Injectable fetch implementation, primarily for tests. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
};

export type Pcm16WavRangeReader = {
  readonly header: Pcm16WavHeader;
  readFrames(
    range: Pcm16WavFrameRange,
    options?: { signal?: AbortSignal },
  ): Promise<Pcm16WavPlanes>;
};

function abortError() {
  return new DOMException("PCM16 WAV range read was cancelled.", "AbortError");
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw abortError();
}

function discardResponseBody(response: Response) {
  const cancellation = response.body?.cancel();
  if (cancellation) void cancellation.catch(() => {});
}

function awaitWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  throwIfAborted(signal);
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (signal.aborted) reject(abortError());
        else resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(signal.aborted ? abortError() : error);
      },
    );
  });
}

async function readExactBody(
  response: Response,
  expectedBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  throwIfAborted(signal);
  const reader = response.body?.getReader();
  if (!reader) throw new Error("PCM16 WAV range response has no readable body.");

  // The cap and expected length are checked by the caller before this bounded allocation.
  const bytes = new Uint8Array(expectedBytes);
  let offset = 0;
  try {
    while (true) {
      throwIfAborted(signal);
      const result = await awaitWithAbort(reader.read(), signal);
      throwIfAborted(signal);
      if (result.done) break;
      const chunk = result.value;
      if (!chunk || chunk.byteLength === 0) continue;
      if (chunk.byteLength > expectedBytes - offset) {
        void reader.cancel();
        throw new Error("PCM16 WAV range response contains more bytes than requested.");
      }
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } catch (error) {
    void reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (offset !== expectedBytes) {
    throw new Error(`PCM16 WAV range response was truncated (${offset}/${expectedBytes} bytes).`);
  }
  return bytes;
}

async function fetchRange(
  fetcher: typeof fetch,
  url: string,
  start: number,
  end: number,
  totalExpected: number | null,
  signal?: AbortSignal,
  nativeRecoveryBinding?:string,
): Promise<{ bytes: Uint8Array; total: number }> {
  throwIfAborted(signal);
  const response = await awaitWithAbort(
    fetcher(url, { headers: { Range: `bytes=${start}-${end}` }, signal }),
    signal,
  );
  throwIfAborted(signal);
  if (response.status !== 206) {
    discardResponseBody(response);
    throw new Error(`PCM16 WAV range request expected HTTP 206, received ${response.status}.`);
  }
  if(nativeRecoveryBinding!==undefined&&response.headers.get("X-Waveyard-Native-Recovery")!==nativeRecoveryBinding){discardResponseBody(response);throw new Error("Native recovery source identity changed.");}
  const contentRange = parseHttpContentRange(response.headers.get("Content-Range"));
  if (
    !contentRange ||
    contentRange.start !== start ||
    contentRange.end !== end ||
    (totalExpected !== null && contentRange.total !== totalExpected)
  ) {
    discardResponseBody(response);
    throw new Error("PCM16 WAV range response has inconsistent Content-Range metadata.");
  }
  return {
    bytes: await readExactBody(response, end - start + 1, signal),
    total: contentRange.total,
  };
}

/**
 * Opens a bounded PCM16 WAV reader. It first requests only bytes 0–43, then each
 * readFrames call requests only the explicitly specified source-frame interval.
 * This primitive reads bounded source data; it does not implement streaming playback.
 */
export async function openPcm16WavRangeReader(
  url: string,
  options: Pcm16WavRangeReaderOptions = {},
): Promise<Pcm16WavRangeReader> {
  const maxChunkBytes = options.maxChunkBytes ?? DEFAULT_PCM16_WAV_MAX_CHUNK_BYTES;
  if (!Number.isSafeInteger(maxChunkBytes) || maxChunkBytes <= 0) {
    throw new RangeError("maxChunkBytes must be a positive safe integer.");
  }
  const fetcher = options.fetch ?? fetch;
  const headerResponse = await fetchRange(fetcher, url, 0, WAV_HEADER_BYTES - 1, null, options.signal,options.nativeRecoveryBinding);
  const headerBytes = headerResponse.bytes;
  const headerBuffer = new ArrayBuffer(headerBytes.byteLength);
  new Uint8Array(headerBuffer).set(headerBytes);
  const header = parsePcm16WavHeader(headerBuffer, headerResponse.total);
  const headerView = new DataView(headerBuffer);
  if (
    !header ||
    header.dataOffsetBytes !== WAV_HEADER_BYTES ||
    headerView.getUint16(20, true) !== 1 ||
    headerView.getUint32(28, true) !== header.sampleRate * header.blockAlign ||
    headerView.getUint32(4, true) + 8 !== headerResponse.total ||
    header.dataBytes % header.blockAlign !== 0
  ) {
    throw new Error("Unsupported or invalid PCM16 WAV header.");
  }
  return createReader(url, header, fetcher, maxChunkBytes, options.signal,options.nativeRecoveryBinding);
}

function createReader(
  url: string,
  header: Pcm16WavHeader,
  fetcher: typeof fetch,
  maxChunkBytes: number,
  defaultSignal?: AbortSignal,
  nativeRecoveryBinding?:string,
): Pcm16WavRangeReader {
  return {
    header,
    async readFrames(range, readOptions = {}) {
      const signal = readOptions.signal ?? defaultSignal;
      throwIfAborted(signal);
      const { startFrame, frameCount } = range;
      if (
        !Number.isSafeInteger(startFrame) ||
        !Number.isSafeInteger(frameCount) ||
        startFrame < 0 ||
        frameCount <= 0
      ) {
        throw new RangeError("Frame range must contain a non-negative startFrame and positive frameCount.");
      }
      const totalFrames = header.dataBytes / header.blockAlign;
      if (startFrame + frameCount > totalFrames) {
        throw new RangeError("Requested PCM16 WAV frame range is outside the data chunk.");
      }
      const byteLength = frameCount * header.blockAlign;
      if (!Number.isSafeInteger(byteLength) || byteLength > maxChunkBytes) {
        throw new RangeError(`Requested PCM16 WAV chunk exceeds the ${maxChunkBytes}-byte limit.`);
      }

      const byteStart = header.dataOffsetBytes + startFrame * header.blockAlign;
      const byteEnd = byteStart + byteLength - 1;
      const { bytes } = await fetchRange(fetcher, url, byteStart, byteEnd, header.fileSizeBytes, signal,nativeRecoveryBinding);
      throwIfAborted(signal);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const planes = Array.from({ length: header.channels }, () => new Float32Array(frameCount));
      for (let frame = 0; frame < frameCount; frame += 1) {
        for (let channel = 0; channel < header.channels; channel += 1) {
          const sample = view.getInt16((frame * header.channels + channel) * 2, true);
          planes[channel][frame] = sample < 0 ? sample / 32768 : sample / 32767;
        }
      }
      return {
        sampleRate: header.sampleRate,
        channels: header.channels,
        startFrame,
        frameCount,
        planes,
      };
    },
  };
}
