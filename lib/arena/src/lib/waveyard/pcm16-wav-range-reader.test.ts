import assert from "node:assert/strict";
import test from "node:test";
import {
  openPcm16WavRangeReader,
  type Pcm16WavRangeReaderOptions,
} from "./pcm16-wav-range-reader";

function wavFixture(channels: 1 | 2, samples: number[]) {
  const dataBytes = samples.length * 2;
  const total = 44 + dataBytes;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, total - 8, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, 48_000, true);
  view.setUint32(28, 48_000 * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataBytes, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, sample, true));
  return { bytes, total };
}

function response(
  bytes: Uint8Array,
  start: number,
  end: number,
  total: number,
  status = 206,
): Response {
  return new Response(bytes, {
    status,
    headers: { "Content-Range": `bytes ${start}-${end}/${total}` },
  });
}

function makeFetcher(
  fixture: ReturnType<typeof wavFixture>,
  options: {
    headerResponse?: (range: string) => Response;
    dataResponse?: (range: string) => Response;
    onRequest?: (range: string, init?: RequestInit) => void;
  } = {},
): typeof fetch {
  return (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const range = new Headers(init?.headers).get("Range") ?? "";
    options.onRequest?.(range, init);
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    assert.ok(match, `expected bounded byte range, received ${range}`);
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start === 0 && end === 43) {
      if (options.headerResponse) return options.headerResponse(range);
      return response(fixture.bytes.slice(0, 44), 0, 43, fixture.total);
    }
    if (options.dataResponse) return options.dataResponse(range);
    return response(fixture.bytes.slice(start, end + 1), start, end, fixture.total);
  }) as typeof fetch;
}

function open(
  fixture: ReturnType<typeof wavFixture>,
  options: Omit<Pcm16WavRangeReaderOptions, "fetch"> = {},
) {
  return openPcm16WavRangeReader(
    "/audio.wav",
    { ...options, fetch: makeFetcher(fixture) },
  );
}

test("reads only the 44-byte header, validates it, and decodes interleaved stereo planes", async () => {
  const fixture = wavFixture(2, [-32768, 32767, 16384, -16384]);
  const requested: string[] = [];
  const reader = await openPcm16WavRangeReader("/audio.wav", {
    fetch: makeFetcher(fixture, { onRequest: (range) => requested.push(range) }),
  });

  assert.equal(reader.header.channels, 2);
  assert.equal(reader.header.sampleRate, 48_000);
  assert.deepEqual(requested, ["bytes=0-43"]);
  const decoded = await reader.readFrames({ startFrame: 1, frameCount: 1 });
  assert.deepEqual(requested, ["bytes=0-43", "bytes=48-51"]);
  assert.equal(decoded.channels, 2);
  assert.equal(decoded.planes.length, 2);
  assert.equal(decoded.planes[0][0], Math.fround(16384 / 32767));
  assert.equal(decoded.planes[1][0], -16384 / 32768);
});

test("mono ranges return exactly one plane (no implicit stereo duplication)", async () => {
  const fixture = wavFixture(1, [-32768, 0, 32767]);
  const reader = await open(fixture);
  const decoded = await reader.readFrames({ startFrame: 0, frameCount: 3 });
  assert.equal(decoded.planes.length, 1);
  assert.deepEqual([...decoded.planes[0]], [-1, 0, 1]);
});

test("rejects invalid header status, Content-Range metadata, and inconsistent RIFF size", async () => {
  const fixture = wavFixture(1, [1, 2]);
  await assert.rejects(
    openPcm16WavRangeReader("/audio.wav", {
      fetch: makeFetcher(fixture, {
        headerResponse: () => response(fixture.bytes.slice(0, 43), 0, 43, fixture.total),
      }),
    }),
    /truncated/,
  );
  await assert.rejects(
    openPcm16WavRangeReader("/audio.wav", {
      fetch: makeFetcher(fixture, {
        headerResponse: (range) => response(fixture.bytes.slice(0, 44), 0, 43, fixture.total, 200),
      }),
    }),
    /expected HTTP 206/,
  );
  await assert.rejects(
    openPcm16WavRangeReader("/audio.wav", {
      fetch: makeFetcher(fixture, {
        headerResponse: () => response(fixture.bytes.slice(0, 44), 0, 43, fixture.total + 1),
      }),
    }),
    /invalid PCM16 WAV header/,
  );
  const malformed = fixture.bytes.slice();
  new DataView(malformed.buffer).setUint32(4, fixture.total, true);
  await assert.rejects(
    openPcm16WavRangeReader("/audio.wav", {
      fetch: makeFetcher({ ...fixture, bytes: malformed }),
    }),
    /invalid PCM16 WAV header/,
  );
  const compressed = fixture.bytes.slice();
  new DataView(compressed.buffer).setUint16(20, 3, true);
  await assert.rejects(
    openPcm16WavRangeReader("/audio.wav", {
      fetch: makeFetcher({ ...fixture, bytes: compressed }),
    }),
    /invalid PCM16 WAV header/,
  );
});

test("rejects data-range Content-Range total mismatches and truncated response bodies", async () => {
  const fixture = wavFixture(1, [10, 20, 30]);
  const mismatchedTotal = await openPcm16WavRangeReader("/audio.wav", {
    fetch: makeFetcher(fixture, {
      dataResponse: (range) => {
        const match = /^bytes=(\d+)-(\d+)$/.exec(range)!;
        const start = Number(match[1]);
        const end = Number(match[2]);
        return response(fixture.bytes.slice(start, end + 1), start, end, fixture.total + 1);
      },
    }),
  });
  await assert.rejects(mismatchedTotal.readFrames({ startFrame: 0, frameCount: 1 }), /Content-Range/);

  const truncated = await openPcm16WavRangeReader("/audio.wav", {
    fetch: makeFetcher(fixture, {
      dataResponse: (range) => {
        const match = /^bytes=(\d+)-(\d+)$/.exec(range)!;
        const start = Number(match[1]);
        const end = Number(match[2]);
        return response(fixture.bytes.slice(start, end), start, end, fixture.total);
      },
    }),
  });
  await assert.rejects(truncated.readFrames({ startFrame: 0, frameCount: 1 }), /truncated/);
});

test("enforces the configurable chunk cap before issuing a data request", async () => {
  const fixture = wavFixture(2, [1, 2, 3, 4]);
  const requested: string[] = [];
  const reader = await openPcm16WavRangeReader("/audio.wav", {
    maxChunkBytes: 4,
    fetch: makeFetcher(fixture, { onRequest: (range) => requested.push(range) }),
  });
  await assert.rejects(reader.readFrames({ startFrame: 0, frameCount: 2 }), /exceeds the 4-byte limit/);
  assert.deepEqual(requested, ["bytes=0-43"]);
});

test("passes AbortSignal and rejects cancellation without returning partial samples", async () => {
  const fixture = wavFixture(1, [1, 2]);
  const controller = new AbortController();
  let observedSignal: AbortSignal | undefined;
  const abortingReader = await openPcm16WavRangeReader("/audio.wav", {
    fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const range = new Headers(init?.headers).get("Range");
      if (range === "bytes=0-43") {
        return response(fixture.bytes.slice(0, 44), 0, 43, fixture.total);
      }
      observedSignal = init?.signal as AbortSignal;
      return new Promise<Response>((_resolve, reject) => {
        observedSignal?.addEventListener(
          "abort",
          () => reject(new DOMException("cancelled", "AbortError")),
          { once: true },
        );
      });
    }) as typeof fetch,
  });
  const pending = abortingReader.readFrames({ startFrame: 0, frameCount: 1 }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(observedSignal, controller.signal);
});

test("canceled range cleanup handles a rejected stream cancellation", async () => {
  const fixture = wavFixture(1, [1]);
  const controller = new AbortController();
  let cancelCalled = false;
  let markReadStarted!: () => void;
  const readStarted = new Promise<void>((resolve) => { markReadStarted = resolve; });
  const reader = await openPcm16WavRangeReader("/audio.wav", {
    fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const range = new Headers(init?.headers).get("Range") ?? "";
      if (range === "bytes=0-43") return response(fixture.bytes.slice(0, 44), 0, 43, fixture.total);
      const pending = response(new Uint8Array(), 44, 45, fixture.total);
      Object.defineProperty(pending, "body", {
        configurable: true,
        value: {
          getReader: () => ({
            read: () => {
              markReadStarted();
              return new Promise<ReadableStreamReadResult<Uint8Array>>(() => {});
            },
            cancel: () => {
              cancelCalled = true;
              return Promise.reject(new DOMException("stream cleanup rejected", "AbortError"));
            },
            releaseLock: () => {},
          }),
        },
      });
      return pending;
    }) as typeof fetch,
  });

  const pending = reader.readFrames({ startFrame: 0, frameCount: 1 }, { signal: controller.signal });
  await readStarted;
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(cancelCalled, true);
});

test("rejects oversized bodies and never performs a whole-file/unbounded read", async () => {
  const fixture = wavFixture(1, [1, 2, 3, 4]);
  const requests: string[] = [];
  const reader = await openPcm16WavRangeReader("/audio.wav", {
    maxChunkBytes: 2,
    fetch: makeFetcher(fixture, {
      onRequest: (range) => requests.push(range),
      dataResponse: (range) => {
        const match = /^bytes=(\d+)-(\d+)$/.exec(range)!;
        const start = Number(match[1]);
        const end = Number(match[2]);
        return response(fixture.bytes.slice(start, end + 2), start, end, fixture.total);
      },
    }),
  });
  await assert.rejects(reader.readFrames({ startFrame: 0, frameCount: 1 }), /more bytes than requested/);
  assert.deepEqual(requests, ["bytes=0-43", "bytes=44-45"]);
});
