import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import {
  assessRecipientVocalLayerEnergy,
  buildLiveStemBeatTimeMap,
  createStemTransportClosedGate,
  estimateDecodedWavPcmBytes,
  fittedBassPreparationRatio,
  LIVE_STEM_MIN_DONOR_RMS_DBFS,
  LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES,
  LIVE_STEM_SWITCH_TIMEOUT_MS,
  LiveStemSwitchTimeoutError,
  LiveStemLayers,
  recipientVocalLayerEnergyMessage,
} from "./live-stem-layers";
import { SessionAudioAssetPool } from "./session-audio-asset-pool";
import { CorrectionBankGate, correctionBankKey } from "./correction-bank";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

test("a quiet recipient vocal layer under an active backing produces a cautious leakage warning", () => {
  const check = assessRecipientVocalLayerEnergy(0.0002, 0.08);
  assert.equal(check.state, "quiet-over-active-bed");
  assert.match(recipientVocalLayerEnergyMessage(check), /voice may remain/i);
});

test("opt-in native-tempo PCM16 streaming validates a bounded range and never decodes the donor", async () => {
  const audio = fakeAudioElement();
  const restoreDocument = installFakeAudioDocument(audio);
  const f = fixture(undefined, timing => timings.push(timing));
  const timings: Array<{ source?: string; downloadMs: number | null; decodeMs: number | null; transferBytes: number | null }> = [];
  const ranges: Array<string | null> = [];
  globalThis.fetch = rangedFetcher(range => ranges.push(range)) as typeof fetch;
  try {
    await f.layers.replace("vocals", "/stream.wav", 1, undefined, 0.25, 0, {
      progressiveLiveDonor: true,
    });
    assert.deepEqual(ranges, ["bytes=0-43"], "preflight transfers only the bounded WAV header");
    assert.equal(f.decodeCount, 0, "the successful media stream never calls decodeAudioData");
    assert.equal(f.sources.length, 0, "the streaming donor does not create an AudioBufferSourceNode");
    assert.equal(f.mediaSources.length, 1);
    assert.equal(f.mediaSources[0]!.element, audio);
    assert.equal(f.mediaSources[0]!.connectedTo, f.gains.at(-1));
    assert.equal(audio.currentTime, 1.25, "the stream aligns its media element to recipient time plus donor beat offset");
    assert.equal(audio.paused, false);
    assert.deepEqual(audio.mutedAtPlay, [true, false], "the readiness probe is silent before graph connection");
    assert.deepEqual(timings[0], {
      assetUrl: "/stream.wav",
      selectionToAudibleMs: timings[0]!.selectionToAudibleMs,
      source: "stream",
      downloadMs: null,
      decodeMs: null,
      tempoMatchMs: null,
      tempoStretchRatio: 1,
      reusedPreparedBuffer: false,
      beatOffsetSeconds: 0.25,
      transferBytes: null,
    });
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("fitted trim rides on the donor input, updates without a new source, and restores unity", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/fitted.wav", 1, undefined, 0, 0, { fittedGain: 0.1 });
    const input = f.gains.at(-1)!;
    assert.equal(input.automation.at(-1)?.value, 10 ** (-4 / 20));
    assert.equal(f.channel.inputGain.gain.value, 0);
    await f.layers.replace("vocals", "/fitted.wav", 1, undefined, 0, 0, { fittedGain: 1.12 });
    assert.equal(f.sources.length, 1, "trim alone does not restart or re-decode the performance");
    assert.equal(input.automation.at(-1)?.value, 1.12);
    await f.layers.replace("vocals", null);
    assert.equal(input.automation.at(-1)?.value, 0);
    assert.equal(f.channel.inputGain.gain.value, 1);
  } finally {
    f.layers.dispose();
  }
});

test("mock-clock: the native fade edges reach the observer as removal start and native return", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  const events: Array<{ id: string; kind: string; at: number; now: number }> = [];
  f.layers.nativeGainObserver = event => events.push(event as { id: string; kind: string; at: number; now: number });
  try {
    const now = f.context.currentTime;
    await f.layers.replace("vocals", "/fitted.wav", 1, undefined, 0, 0, { fittedGain: 0.1 });
    assert.equal(events.at(-1)!.id, "vocals");
    assert.equal(events.at(-1)!.kind, "remove");
    assert.equal(events.at(-1)!.at, now);
    await f.layers.replace("vocals", null);
    assert.equal(events.at(-1)!.kind, "restore");
    assert.equal(events.at(-1)!.at, now + 0.04);
    assert.equal(events.at(-1)!.now, now, "each event carries the actual audio time it was reported");
    // The native gain's own ramp is 0.04 s, so the restore reports the moment it is fully back.
    assert.equal(f.channel.inputGain.gain.value, 1);
  } finally {
    f.layers.dispose();
  }
});

test("the previously audible layer remains until a stream candidate reaches canplay", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  await f.layers.replace("vocals", "/existing");
  const existing = f.sources[0]!;
  const audio = fakeAudioElement(false);
  const restoreDocument = installFakeAudioDocument(audio);
  globalThis.fetch = rangedFetcher() as typeof fetch;
  try {
    const pending = f.layers.replace("vocals", "/slow-stream.wav", 1, undefined, 0.25, 0, {
      progressiveLiveDonor: true,
    });
    for (let i = 0; i < 30 && !audio.src; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(audio.src, "/slow-stream.wav");
    assert.equal(existing.stopped, false, "the current donor remains running during media readiness");
    assert.equal(f.channel.inputGain.gain.value, 0, "the original stays muted behind the current donor");
    assert.equal(f.mediaSources.length, 0, "no replacement source is installed before canplay");
    audio.readyState = 3;
    audio.dispatchEvent(new Event("canplay"));
    await pending;
    assert.equal(existing.stopped, false, "the old donor is only retired after stream readiness and activation");
    assert.equal(f.mediaSources.length, 1);
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("rejected range preflight falls back to the unchanged full-buffer donor path", async () => {
  const audio = fakeAudioElement();
  const restoreDocument = installFakeAudioDocument(audio);
  const f = fixture();
  const requests: Array<string | null> = [];
  globalThis.fetch = async (_url, init) => {
    const range = new Headers(init?.headers).get("Range");
    requests.push(range);
    return range ? new Response(new Uint8Array(44), { status: 200 }) : response();
  };
  try {
    await f.layers.replace("vocals", "/range-unsupported.wav", 1, undefined, 0, 0, {
      progressiveLiveDonor: true,
    });
    assert.deepEqual(requests, ["bytes=0-43", null]);
    assert.equal(f.decodeCount, 1);
    assert.equal(f.sources.length, 1);
    assert.equal(f.mediaSources.length, 0);
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("streaming stays opt-in and ratios outside the native-tempo window keep full-buffer preparation", async () => {
  const f = fixture(async (_context, buffer) => buffer);
  const requests: Array<string | null> = [];
  globalThis.fetch = async (_url, init) => {
    requests.push(new Headers(init?.headers).get("Range"));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/default-buffer.wav");
    await f.layers.replace("vocals", "/tempo-matched-buffer.wav", 1.0011, undefined, 0, 0, {
      progressiveLiveDonor: true,
    });
    assert.deepEqual(requests, [null, null], "neither default behavior nor tempo-matched donors issue a Range preflight");
    assert.equal(f.decodeCount, 2);
    assert.equal(f.mediaSources.length, 0);
    assert.equal(f.sources.length, 2);
  } finally { f.layers.dispose(); }
});

test("a valid range header followed by media failure falls back before replacing the old layer", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  await f.layers.replace("vocals", "/old-audible-layer");
  const old = f.sources[0]!;
  const audio = fakeAudioElement(false);
  const restoreDocument = installFakeAudioDocument(audio);
  globalThis.fetch = rangedFetcher() as typeof fetch;
  try {
    const pending = f.layers.replace("vocals", "/unplayable-stream.wav", 1, undefined, 0, 0, {
      progressiveLiveDonor: true,
    });
    for (let i = 0; i < 30 && !audio.src; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
    audio.dispatchEvent(new Event("error"));
    await pending;
    assert.equal(old.stopped, false, "the old donor remains through the fallback crossfade");
    assert.equal(f.decodeCount, 2, "both the prior donor and fallback candidate use the full-buffer decoder");
    assert.equal(f.sources.length, 2);
    assert.equal(f.mediaSources.length, 0);
    assert.equal(audio.src, "");
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("stream layers preserve seek, pause/resume, and playback-rate resynchronization", async () => {
  const audio = fakeAudioElement();
  const restoreDocument = installFakeAudioDocument(audio);
  const f = fixture();
  globalThis.fetch = rangedFetcher() as typeof fetch;
  try {
    await f.layers.replace("vocals", "/transport-stream.wav", 1, undefined, 0.25, 0, {
      progressiveLiveDonor: true,
    });
    f.layers.setPlaybackRate(1.1);
    assert.equal(audio.playbackRate, 1.1);
    f.layers.pause();
    assert.equal(audio.paused, true);
    assert.equal(f.mediaSources[0]!.connectedTo, f.gains.at(-1), "pause keeps the media source attached for resume");
    f.media.currentTime = 7;
    f.layers.sync(["vocals"]);
    await Promise.resolve();
    assert.equal(audio.currentTime, 1.25, "seek resynchronizes using the donor beat offset");
    assert.equal(audio.paused, false);
    assert.equal(audio.playbackRate, 1.1);
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("stream swaps retain beat-snap activation and recalculate alignment after a reschedule", async () => {
  const audio = fakeAudioElement();
  const restoreDocument = installFakeAudioDocument(audio);
  const f = fixture();
  globalThis.fetch = rangedFetcher() as typeof fetch;
  f.media.currentTime = 7.25;
  let resolutions = 0;
  try {
    const pending = f.layers.replace("vocals", "/snapped-stream.wav", 1, undefined, 0.25, 0, {
      progressiveLiveDonor: true,
      snapRequested: true,
      resolveActivationTime: () => (++resolutions === 1 ? 7 : 9),
    });
    for (let i = 0; i < 30 && f.mediaSources.length === 0; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(audio.currentTime, 1.5, "the media clock starts at the live recipient position, not a future offset");
    assert.ok(f.channel.inputGain.automation.some(event => event.type === "ramp" && event.value === 0 && event.time === 7.04),
      "the original path is only scheduled to fade at the snap boundary");
    f.media.currentTime = 4.5;
    f.layers.setPlaybackRate(1.05);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(resolutions, 2);
    assert.equal(audio.currentTime, 0.75, "a seek/speed reschedule recalculates donor phase from the current recipient position");
    assert.ok(f.gains.at(-1)!.automation.some(event => event.type === "ramp" && event.time === 9.04));
    f.context.currentTime = 9;
    await new Promise(resolve => setTimeout(resolve, 25));
    const result = await pending;
    assert.deepEqual(result, { installed: true, snap: "scheduled" });
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("cancelling or disposing a stream still waiting for media readiness leaves the old layer intact", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  await f.layers.replace("vocals", "/retained-before-stream");
  const old = f.sources[0]!;
  const audio = fakeAudioElement(false);
  const restoreDocument = installFakeAudioDocument(audio);
  globalThis.fetch = rangedFetcher() as typeof fetch;
  try {
    const pending = f.layers.replace("vocals", "/cancelled-stream.wav", 1, undefined, 0, 0, {
      progressiveLiveDonor: true,
    });
    for (let i = 0; i < 30 && !audio.src; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
    f.layers.cancelPending("vocals");
    assert.equal(await pending, false);
    assert.equal(old.stopped, false);
    assert.equal(f.channel.inputGain.gain.value, 0);
    assert.equal(audio.src, "", "cancellation releases the unfinished media resource");

    const disposeAudio = fakeAudioElement(false);
    restoreDocument();
    const restoreDisposeDocument = installFakeAudioDocument(disposeAudio);
    const disposing = f.layers.replace("vocals", "/disposed-stream.wav", 1, undefined, 0, 0, {
      progressiveLiveDonor: true,
    });
    for (let i = 0; i < 30 && !disposeAudio.src; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
    f.layers.dispose();
    assert.equal(await disposing, false);
    assert.equal(old.stopped, true, "disposal releases the retained layer");
    assert.equal(disposeAudio.src, "");
    restoreDisposeDocument();
  } finally {
    f.layers.dispose();
    restoreDocument();
  }
});

test("stream range preflight timeout keeps LiveStemSwitchTimeoutError and the old donor", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  globalThis.fetch = async () => response();
  await f.layers.replace("vocals", "/timeout-retained");
  const old = f.sources[0]!;
  let rangeSignal: AbortSignal | undefined;
  globalThis.fetch = (_url, init) => {
    rangeSignal = init?.signal as AbortSignal;
    return new Promise<Response>(() => {});
  };
  try {
    const pending = f.layers.replace("vocals", "/timeout-stream.wav", 1, undefined, 0, 0, {
      progressiveLiveDonor: true,
    });
    const rejected = assert.rejects(pending, error => error instanceof LiveStemSwitchTimeoutError);
    mock.timers.tick(LIVE_STEM_SWITCH_TIMEOUT_MS);
    await rejected;
    assert.equal(rangeSignal?.aborted, true);
    assert.equal(old.stopped, false);
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("sparse or instrumental moments stay inconclusive instead of being called failed separation", () => {
  const check = assessRecipientVocalLayerEnergy(0.0002, 0.004);
  assert.equal(check.state, "no-vocal-activity");
  assert.match(recipientVocalLayerEnergyMessage(check), /sparse or instrumental/i);
  assert.match(recipientVocalLayerEnergyMessage(check), /cannot be assessed/i);
});

test("audible recipient vocals are not treated as proof that other stems are clean", () => {
  const check = assessRecipientVocalLayerEnergy(0.04, 0.08);
  assert.equal(check.state, "audible");
  assert.match(recipientVocalLayerEnergyMessage(check), /cannot prove other stems/i);
});

test("unavailable vocal measurements stay nonblocking and do not claim a clean replacement", () => {
  const check = assessRecipientVocalLayerEnergy(undefined, 0.08);
  assert.equal(check.state, "unavailable");
  assert.match(recipientVocalLayerEnergyMessage(check), /not assured/i);
});

type DecodedAudioFixture = {
  duration: number;
  length: number;
  numberOfChannels: number;
  sampleRate?: number;
  getChannelData?: (channel: number) => Float32Array;
};

function fixture(
  stretchBuffer?: ConstructorParameters<typeof LiveStemLayers>[2],
  onTiming?: ConstructorParameters<typeof LiveStemLayers>[3],
  decodedAudio:
    | DecodedAudioFixture
    | (() => DecodedAudioFixture) = {
      duration: 3,
      length: 144_000,
      numberOfChannels: 2,
    },
  channelIds = ["vocals"],
  assetPool?: SessionAudioAssetPool,
) {
  const sources: Array<{
    when: number;
    offset: number;
    stopped: boolean;
    loop: boolean;
    buffer: AudioBuffer | null;
    connectedTo: unknown;
    playbackRate: { value: number; setValueAtTime(value: number, time: number): void };
  }> = [];
  const mediaSources: Array<{ element: HTMLAudioElement; connectedTo: unknown; connect(destination: unknown): void; disconnect(): void }> = [];
  const gains: Array<{ automation: Array<{ type: string; value?: number; time: number }>; connectedTo: unknown }> = [];
  let decodeCount = 0;
  const context = {
    currentTime: 5,
    sampleRate: 48_000,
    decodeAudioData: async () => {
      decodeCount += 1;
      return (typeof decodedAudio === "function" ? decodedAudio() : decodedAudio) as AudioBuffer;
    },
    createBufferSource() {
      const source = {
        when: -1, offset: -1, stopped: false, loop: false, buffer: null, connectedTo: null as unknown,
        playbackRate: {
          value: 1,
          setValueAtTime(value: number) { this.value = value; },
        },
        connect(destination: unknown) { this.connectedTo = destination; }, disconnect() {},
        start(when: number, offset: number) { this.when = when; this.offset = offset; },
        stop() { this.stopped = true; },
      };
      sources.push(source);
      return source;
    },
    createMediaElementSource(element: HTMLAudioElement) {
      const source = {
        element,
        connectedTo: null as unknown,
        connect(destination: unknown) { this.connectedTo = destination; },
        disconnect() { this.connectedTo = null; },
      };
      mediaSources.push(source);
      return source;
    },
    createGain() {
      const automation: Array<{ type: string; value?: number; time: number }> = [];
      const node = {
        context, automation, connectedTo: null as unknown,
        connect(destination: unknown) { this.connectedTo = destination; }, disconnect() {},
        gain: {
          value: 1,
          cancelScheduledValues(time: number) { automation.push({ type: "cancel", time }); },
          cancelAndHoldAtTime(time: number) { automation.push({ type: "hold", time }); },
          setValueAtTime(value: number, time: number) {
            this.value = value;
            automation.push({ type: "set", value, time });
          },
          linearRampToValueAtTime(value: number, time: number) {
            this.value = value;
            automation.push({ type: "ramp", value, time });
          },
        },
      };
      gains.push(node);
      return node;
    },
  };
  const channels = new Map(channelIds.map(id => {
    const media = Object.assign(new EventTarget(), { currentTime: 7, playbackRate: 1, paused: false, ended: false });
    return [id, {
      source: { mediaElement: media },
      inputGain: context.createGain(),
      gain: context.createGain(),
    }];
  }));
  const channel = channels.get("vocals")!;
  const layers = new LiveStemLayers(
    () => context as unknown as AudioContext,
    id => (channels.get(id) ?? null) as unknown as ReturnType<ConstructorParameters<typeof LiveStemLayers>[1]>,
    stretchBuffer,
    onTiming,
    "/test/live-stem-worklet.js",
    assetPool,
  );
  return {
    layers,
    channel,
    channels,
    media: channel.source.mediaElement,
    sources,
    mediaSources,
    gains,
    context,
    get decodeCount() { return decodeCount; },
  };
}

test("a sustained quiet recipient drum interval ducks only the donor and resumes on the next attack", async () => {
  const f = fixture(undefined, undefined, undefined, ["vocals", "drums"]);
  const drumMedia = f.channels.get("drums")!.source.mediaElement as unknown as { currentTime: number };
  globalThis.fetch = mock.fn(async () => response()) as unknown as typeof fetch;
  const channel = f.channels.get("drums")! as unknown as {
    sourceAnalyser: { fftSize: number; getFloatTimeDomainData(samples: Float32Array): void };
  };
  let rms = 0.1;
  channel.sourceAnalyser = {
    fftSize: 2048,
    getFloatTimeDomainData(samples) { samples.fill(rms); },
  };

  await f.layers.replace("drums", "/donor-drums", 1, undefined, 0, 0, {
    preserveRecipientDrumRests: true,
  });
  const activityGate = f.gains.at(-1)!;
  f.layers.updateRecipientDrumRests();
  assert.equal(activityGate.gain.value, 1, "the donor stays full level while the recipient has drum activity");

  rms = 0.0001;
  f.context.currentTime += 0.2;
  drumMedia.currentTime += 0.2;
  f.layers.updateRecipientDrumRests();
  f.context.currentTime += 0.3;
  drumMedia.currentTime += 0.3;
  f.layers.updateRecipientDrumRests();
  assert.equal(activityGate.gain.value, 1, "short gaps do not stutter the donor");

  f.context.currentTime += 0.2;
  drumMedia.currentTime += 0.2;
  f.layers.updateRecipientDrumRests();
  assert.equal(activityGate.gain.value, 0, "a sustained drum break ducks the donor");

  // Browser AudioParam.value can keep exposing its intrinsic value (1) while
  // automation has ramped the effective gain to zero.
  Object.defineProperty(activityGate.gain, "value", {
    configurable: true,
    get: () => 1,
    set: () => undefined,
  });
  const resumeAutomationStart = activityGate.automation.length;
  rms = 0.1;
  f.context.currentTime += 0.02;
  drumMedia.currentTime += 0.02;
  f.layers.updateRecipientDrumRests();
  assert.ok(activityGate.automation.slice(resumeAutomationStart).some(
    event => event.type === "ramp" && event.value === 1,
  ), "the donor resumes even when AudioParam.value does not reflect the prior automation");
  assert.equal(activityGate.gain.value, 1, "the donor returns when recipient drum activity resumes");
});

function response(ok = true) {
  return { ok, status: ok ? 200 : 503, arrayBuffer: async () => new ArrayBuffer(4) } as Response;
}

type FakeAudioElement = HTMLAudioElement & {
  readyState: number;
  duration: number;
  paused: boolean;
  playbackRate: number;
  currentTime: number;
  src: string;
  played: number;
  muted: boolean;
  mutedAtPlay: boolean[];
};

function fakeAudioElement(ready = true): FakeAudioElement {
  const element = Object.assign(new EventTarget(), {
    readyState: ready ? 3 : 0,
    duration: 2,
    paused: true,
    playbackRate: 1,
    currentTime: 0,
    src: "",
    played: 0,
    muted: false,
    mutedAtPlay: [] as boolean[],
    loop: false,
    preload: "",
    play() {
      this.played += 1;
      this.mutedAtPlay.push(this.muted);
      this.paused = false;
      return Promise.resolve();
    },
    pause() { this.paused = true; },
    removeAttribute(name: string) { if (name === "src") this.src = ""; },
    load() {},
  });
  return element as unknown as FakeAudioElement;
}

function installFakeAudioDocument(element: FakeAudioElement) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: (tag: string) => {
      assert.equal(tag, "audio");
      return element;
    } },
  });
  return () => {
    if (descriptor) Object.defineProperty(globalThis, "document", descriptor);
    else delete (globalThis as unknown as { document?: unknown }).document;
  };
}

function pcm16WavHeaderResponse() {
  const dataBytes = 384_000;
  const total = 44 + dataBytes;
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const writeFourCc = (offset: number, value: string) => {
    for (let i = 0; i < 4; i += 1) header[offset + i] = value.charCodeAt(i);
  };
  writeFourCc(0, "RIFF");
  view.setUint32(4, total - 8, true);
  writeFourCc(8, "WAVE");
  writeFourCc(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, 48_000, true);
  view.setUint32(28, 192_000, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeFourCc(36, "data");
  view.setUint32(40, dataBytes, true);
  return new Response(header, {
    status: 206,
    headers: { "Content-Range": `bytes 0-43/${total}` },
  });
}

function rangedFetcher(onRequest?: (range: string | null) => void) {
  return async (_url: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    const range = headers.get("Range");
    onRequest?.(range);
    return range ? pcm16WavHeaderResponse() : response();
  };
}

test("a nearly silent donor is rejected without interrupting the audible layer", async () => {
  const loudSamples = new Float32Array(144_000).fill(0.1);
  const quietSamples = new Float32Array(144_000).fill(0.0001);
  let decodeCount = 0;
  const f = fixture(undefined, undefined, () => {
    decodeCount += 1;
    const samples = decodeCount === 1 ? loudSamples : quietSamples;
    return {
      duration: 3,
      length: samples.length,
      numberOfChannels: 2,
      sampleRate: 48_000,
      getChannelData: () => samples,
    };
  });
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/audible-donor");
    const activeDonor = f.sources.at(-1);
    assert.ok(activeDonor);
    const sourceCount = f.sources.length;
    assert.equal(f.channel.inputGain.gain.value, 0, "the original is muted only after the audible donor takes over");

    await assert.rejects(
      f.layers.replace("vocals", "/nearly-silent-donor"),
      new RegExp(`nearly silent \\(-80\\.0 dBFS\\).*separation may have failed`),
    );

    assert.equal(LIVE_STEM_MIN_DONOR_RMS_DBFS, -55);
    assert.equal(activeDonor.stopped, false, "the previously installed donor keeps playing");
    assert.equal(f.sources.length, sourceCount, "a quiet replacement never creates or starts a new source");
    assert.equal(f.channel.inputGain.gain.value, 0, "a failed replacement does not unmute or interrupt the retained layer");
  } finally {
    f.layers.dispose();
  }
});

test("donor harmonic correction is connected before takeover, changes independently, and is released on restore", async () => {
  const globals = globalThis as unknown as { AudioWorkletNode?: unknown };
  const original = globals.AudioWorkletNode;
  const nodes: Array<{
    messages: Array<{ type: string; semitones?: number }>;
    ready(): void;
    connected: unknown;
    closed: boolean;
  }> = [];
  globals.AudioWorkletNode = class {
    messages: Array<{ type: string; semitones?: number }> = [];
    connected: unknown = null;
    closed = false;
    port = {
      onmessage: null as ((event: unknown) => void) | null,
      postMessage: (message: { type: string; semitones?: number }) => { this.messages.push(message); },
      close: () => { this.closed = true; },
    };
    constructor(_context: unknown, name: string) {
      assert.equal(name, "waveyard-key-shift");
      nodes.push(this);
    }
    ready() { this.port.onmessage?.({ data: { type: "key-ready" } }); }
    connect(destination: unknown) { this.connected = destination; }
    disconnect() { this.connected = null; }
  };
  const f = fixture();
  (f.context as unknown as { audioWorklet: unknown }).audioWorklet = { addModule: async () => {} };
  globalThis.fetch = async () => response();
  const nextNode = async (count: number) => {
    for (let i = 0; i < 30 && nodes.length < count; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(nodes.length, count);
    return nodes[count - 1];
  };
  try {
    const first = f.layers.replace("vocals", "/harmonic-donor", 1, undefined, 0, -2);
    const a = await nextNode(1);
    assert.equal(f.channel.inputGain.gain.value, 1, "preparing pitch must not mute the current stem");
    a.ready();
    await first;
    assert.equal(a.connected, f.channel.gain);
    assert.equal(f.gains.at(-1)!.connectedTo, a);
    assert.ok(a.messages.some(message => message.type === "key-shift" && message.semitones === -2));
    const changed = f.layers.replace("vocals", "/harmonic-donor", 1, undefined, 0, 3);
    const b = await nextNode(2);
    assert.equal(a.closed, false, "keep the old corrected donor until the new correction is ready");
    b.ready();
    await changed;
    assert.equal(f.decodeCount, 1, "changing key does not download or decode another full-song copy");
    await f.layers.replace("vocals", null);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(f.channel.inputGain.gain.value, 1);
    assert.equal(a.closed, true);
    assert.equal(b.closed, true);
  } finally {
    f.layers.dispose();
    if (original === undefined) delete globals.AudioWorkletNode;
    else globals.AudioWorkletNode = original;
  }
});

test("cancelling donor harmonic preparation keeps the original audible and releases its processor", async () => {
  const f = fixture();
  (f.context as unknown as { audioWorklet: unknown }).audioWorklet = { addModule: async () => {} };
  const globals = globalThis as unknown as { AudioWorkletNode?: unknown };
  const original = globals.AudioWorkletNode;
  let closed = false;
  let constructed = false;
  globals.AudioWorkletNode = class {
    constructor() { constructed = true; }
    port = { onmessage: null, postMessage() {}, close() { closed = true; } };
    disconnect() {}
  };
  globalThis.fetch = async () => response();
  try {
    const pending = f.layers.replace("vocals", "/cancelled-harmonic-donor", 1, undefined, 0, 2);
    for (let i = 0; i < 30 && !constructed; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(constructed, true);
    f.layers.cancelPending("vocals");
    assert.equal(await pending, false);
    assert.equal(closed, true);
    assert.equal(f.channel.inputGain.gain.value, 1);
    assert.equal(f.sources.length, 0);
  } finally {
    f.layers.dispose();
    if (original === undefined) delete globals.AudioWorkletNode;
    else globals.AudioWorkletNode = original;
  }
});

test("live donors retain measured beat phase through replacement and seek, including negative offsets", async () => {
  globalThis.fetch = async () => response();
  const f = fixture();
  f.media.currentTime = 1;
  await f.layers.replace("vocals", "/donor", 1, undefined, 0.25);
  assert.equal(f.sources.at(-1)!.offset, 1.25);
  // A changed alignment is not mistaken for the already installed donor.
  await f.layers.replace("vocals", "/donor", 1, undefined, -1.25);
  assert.equal(f.sources.at(-1)!.offset, 2.75);
  f.media.currentTime = 2;
  f.layers.sync(["vocals"]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(f.sources.at(-1)!.offset, 0.75);
  f.layers.dispose();
});

test("a rejected pooled donor downloads fresh bytes on retry without revoking the standby deck", async () => {
  let fetches = 0;
  globalThis.fetch = async () => {
    fetches += 1;
    return new Response(new Uint8Array([fetches]));
  };
  const pool = new SessionAudioAssetPool();
  const replacements: string[] = [];
  pool.subscribeToReplacement(url => replacements.push(url));
  let rejects = true;
  const f = fixture(undefined, undefined, () => {
    if (rejects) throw new Error("Corrupt donor");
    return { duration: 3, length: 144_000, numberOfChannels: 2 };
  });
  f.layers.setAssetPool(pool);
  const lease = await pool.acquireMediaUrl("/donor", new AbortController().signal);
  try {
    await assert.rejects(f.layers.replace("vocals", "/donor"), /Corrupt donor/);
    assert.equal(fetches, 1, "the standby download was reused for the initial swap");
    assert.equal((await (await originalFetch(lease.src)).arrayBuffer()).byteLength, 1,
      "invalidating donor bytes must not revoke the standby deck's existing media URL");
    rejects = false;
    await f.layers.replace("vocals", "/donor");
    assert.equal(fetches, 2, "retry fetches fresh audio instead of decoding the corrupt cached response");
    assert.deepEqual(replacements, ["/donor"], "fresh bytes notify standby decks exactly once");
    assert.equal(f.sources.length, 1);
    lease.release();
    await pool.readBytes("/donor", new AbortController().signal);
    assert.equal(fetches, 2, "releasing the retired deck lease must not remove the replacement cache entry");
  } finally {
    lease.release();
    f.layers.dispose();
    pool.dispose();
  }
});

function lifecycleState(layers: LiveStemLayers) {
  return layers as unknown as {
    layers: Map<string, unknown>;
    pending: Map<string, unknown>;
    prepared: Map<string, unknown>;
    recent: Map<string, unknown>;
    prefetchedAssets: Map<string, unknown>;
    prefetchedAssetBytes: number;
    retired: Set<unknown>;
  };
}

test("a stalled switch times out without muting or resetting the original, and a late response stays silent", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  let release!: (response: Response) => void;
  let signal: AbortSignal | undefined;
  globalThis.fetch = (_url, init) => {
    signal = init?.signal as AbortSignal;
    // Deliberately ignore abort, as a decoder or a buffered response can.
    return new Promise<Response>(resolve => { release = resolve; });
  };
  try {
    const pending = f.layers.replace("vocals", "/stalled");
    const rejected = assert.rejects(pending, /timed out after 15 seconds/);
    mock.timers.tick(LIVE_STEM_SWITCH_TIMEOUT_MS);
    await rejected;
    assert.equal(signal?.aborted, true);
    assert.equal(f.channel.inputGain.gain.value, 1);
    assert.equal(f.media.paused, false);
    assert.equal(f.media.currentTime, 7);
    release(response());
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(f.sources.length, 0);
    globalThis.fetch = async () => response();
    f.media.currentTime = 11;
    await f.layers.replace("vocals", "/retry");
    assert.equal(f.sources[0]?.offset, 11 % 3, "retry aligns to the live clock, not the timed-out selection");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("cancelling preparation preserves an already audible donor even when its replacement ignores abort", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/audible");
    let release!: (response: Response) => void;
    globalThis.fetch = () => new Promise<Response>(resolve => { release = resolve; });
    const pending = f.layers.replace("vocals", "/stalled");
    f.layers.cancelPending("vocals");
    await pending;
    assert.equal(f.sources[0]?.stopped, false);
    assert.equal(f.channel.inputGain.gain.value, 0, "the existing donor, not the original, stays selected");
    release(response());
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(f.sources.length, 1);
  } finally { f.layers.dispose(); }
});

test("preparation leaves original audible; ready donor joins the unchanged recipient clock", async () => {
  const f = fixture();
  let ready!: (value: Response) => void;
  globalThis.fetch = () => new Promise<Response>((resolve) => { ready = resolve; });
  try {
    const preparing = f.layers.replace("vocals", "/donor");
    assert.equal(f.channel.inputGain.gain.value, 1);
    assert.equal(f.sources.length, 0);
    ready(response());
    await preparing;
    assert.equal(f.media.currentTime, 7, "never change the original clock");
    assert.equal(f.channel.inputGain.gain.value, 0);
    assert.equal(f.sources[0].offset, 1, "short donor wraps to recipient time modulo donor length");
    assert.equal(f.sources[0].loop, true);
    const originalFade = f.channel.inputGain.automation.find(event => event.type === "ramp");
    const donorFade = f.gains[2].automation.find(event => event.type === "ramp");
    assert.deepEqual(originalFade, { type: "ramp", value: 0, time: 5.04 });
    assert.deepEqual(donorFade, { type: "ramp", value: 1, time: 5.04 });
  } finally { f.layers.dispose(); }
});

test("varispeed updates an audible donor and carries into later live layers", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    f.layers.setPlaybackRate(1.1);
    await f.layers.replace("vocals", "/first");
    assert.equal(f.sources[0]?.playbackRate.value, 1.1);

    f.layers.setPlaybackRate(0.9);
    assert.equal(f.sources[0]?.playbackRate.value, 0.9);

    await f.layers.replace("vocals", null);
    await f.layers.replace("vocals", "/second");
    assert.equal(f.sources[1]?.playbackRate.value, 0.9);
  } finally { f.layers.dispose(); }
});

test("pause/resume and seek resynchronize buffer playback without replacing the media element", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/donor");
    f.layers.pause();
    assert.equal(f.sources[0].stopped, true);
    f.media.currentTime = 11;
    f.layers.sync(["vocals"]);
    assert.equal(f.sources[1].offset, 2);
    assert.equal(f.media.currentTime, 11);
    f.media.paused = true;
    f.layers.sync(["vocals"]);
    assert.equal(f.sources[1].stopped, true);
    assert.equal(f.sources.length, 2);
  } finally { f.layers.dispose(); }
});

test("failed donor selection preserves the existing layer and reports the failure", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/good");
    const active = f.sources[0];
    globalThis.fetch = async () => response(false);
    await assert.rejects(f.layers.replace("vocals", "/missing"), /503/);
    assert.equal(active.stopped, false);
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally { f.layers.dispose(); }
});

test("a corrupt shared download is evicted so retry fetches fresh bytes without interrupting the original", async () => {
  const pool = new SessionAudioAssetPool();
  let decodeFails = true;
  let fetches = 0;
  const f = fixture(undefined, undefined, () => {
    if (decodeFails) throw new Error("Unable to decode audio data");
    return { duration: 3, length: 144_000, numberOfChannels: 2 };
  }, ["vocals"], pool);
  globalThis.fetch = async () => {
    fetches += 1;
    return new Response(new Uint8Array([fetches]), { status: 200 });
  };
  try {
    await pool.preload("/donor");
    await assert.rejects(f.layers.replace("vocals", "/donor"), /Unable to decode/);
    assert.equal(fetches, 1, "the decoder consumes the prefetched response");
    assert.equal(f.channel.inputGain.gain.value, 1);
    assert.equal(f.media.paused, false);
    assert.equal(f.media.currentTime, 7);
    decodeFails = false;
    await f.layers.replace("vocals", "/donor");
    assert.equal(fetches, 2, "retry downloads the same URL again instead of decoding cached corruption");
    assert.equal(f.sources.length, 1);
    assert.equal(f.channel.inputGain.gain.value, 0);
    assert.equal(f.media.currentTime, 7);
  } finally {
    f.layers.dispose();
    pool.dispose();
  }
});

test("invalidating rejected bytes preserves media leases and late failures cannot evict a newer download", async () => {
  const pool = new SessionAudioAssetPool();
  const signal = new AbortController().signal;
  let fetches = 0;
  globalThis.fetch = async () => new Response(new Uint8Array([++fetches]), { status: 200 });
  try {
    const lease = await pool.acquireMediaUrl("/donor", signal);
    const oldBytes = await pool.readBytes("/donor", signal);
    pool.invalidateBytes("/donor", oldBytes);
    assert.deepEqual([...new Uint8Array(await (await originalFetch(lease.src)).arrayBuffer())], [1],
      "existing playback retains its object URL until its lease is released");
    const newBytes = await pool.readBytes("/donor", signal);
    assert.deepEqual([...new Uint8Array(newBytes)], [2]);
    pool.invalidateBytes("/donor", oldBytes);
    assert.deepEqual([...new Uint8Array(await pool.readBytes("/donor", signal))], [2]);
    assert.equal(fetches, 2, "late rejection of the first response leaves the new cache intact");
    lease.release();
    await assert.rejects(originalFetch(lease.src), /fetch failed/);
  } finally { pool.dispose(); }
});

test("a late download cannot override a newer selection", async () => {
  const f = fixture();
  let first!: (value: Response) => void;
  globalThis.fetch = async (url) => url === "/late"
    ? new Promise<Response>((resolve) => { first = resolve; })
    : response();
  try {
    const late = f.layers.replace("vocals", "/late");
    await f.layers.replace("vocals", "/latest");
    first(response());
    await late;
    assert.equal(f.sources.length, 1);
    assert.equal(f.sources[0].stopped, false);
  } finally { f.layers.dispose(); }
});

test("duplicate in-flight selections share the same download and playback", async () => {
  const f = fixture();
  let responseDonor!: (value: Response) => void;
  let fetchCount = 0;
  globalThis.fetch = () => {
    fetchCount += 1;
    return new Promise<Response>(resolve => { responseDonor = resolve; });
  };
  try {
    const first = f.layers.replace("vocals", "/same-donor");
    const duplicate = f.layers.replace("vocals", "/same-donor");
    assert.equal(fetchCount, 1, "a rerendered selection does not start another donor download");
    responseDonor(response());
    await Promise.all([first, duplicate]);
    assert.equal(f.sources.length, 1, "only one audible layer is installed for the shared selection");
  } finally {
    f.layers.dispose();
  }
});

for (const [firstId, secondId] of [["vocals", "drums"], ["drums", "vocals"]] as const) {
  test(`pending ${firstId} and ${secondId} donors finish independently in reverse selection order`, async () => {
    const firstBuffer = { duration: 17, length: 816_000, numberOfChannels: 2 } as AudioBuffer;
    const secondBuffer = { duration: 11, length: 528_000, numberOfChannels: 2 } as AudioBuffer;
    // Decodes occur in completion order, not selection order.
    const buffers = [secondBuffer, firstBuffer];
    const f = fixture(undefined, undefined, () => buffers.shift()!, ["vocals", "drums"]);
    const downloads = new Map<string, { resolve: (value: Response) => void; signal: AbortSignal | undefined }>();
    globalThis.fetch = (url, init) => new Promise<Response>(resolve => {
      downloads.set(String(url), { resolve, signal: init?.signal ?? undefined });
    });
    try {
      const firstChannel = f.channels.get(firstId)!;
      const secondChannel = f.channels.get(secondId)!;
      firstChannel.source.mediaElement.currentTime = 8.75;
      secondChannel.source.mediaElement.currentTime = 23.5;
      const first = f.layers.replace(firstId, "/first-channel-donor");
      const second = f.layers.replace(secondId, "/second-channel-donor");
      assert.equal(downloads.size, 2, "both channels start their own pending download");
      assert.equal(downloads.get("/first-channel-donor")!.signal?.aborted, false,
        "selecting a donor for another channel does not cancel the earlier request");
      assert.equal(firstChannel.inputGain.gain.value, 1);
      assert.equal(secondChannel.inputGain.gain.value, 1);
      assert.equal(f.sources.length, 0, "originals remain audible while both donors load");

      downloads.get("/second-channel-donor")!.resolve(response());
      await second;
      assert.equal(f.sources.length, 1);
      const secondSource = f.sources[0];
      const secondInput = f.gains.at(-1)!;
      assert.equal(secondSource.buffer, secondBuffer, "the later selection uses its own decoded donor");
      assert.equal(secondSource.connectedTo, secondInput);
      assert.equal(secondInput.connectedTo, secondChannel.gain, "the donor routes to its selected channel");
      assert.equal(secondSource.offset, 1.5, "the donor aligns to its channel's unchanged clock");
      assert.equal(secondChannel.inputGain.gain.value, 0);
      assert.equal(firstChannel.inputGain.gain.value, 1, "the other original stays audible while waiting");
      assert.equal(downloads.get("/first-channel-donor")!.signal?.aborted, false,
        "finishing one channel does not cancel the other pending operation");

      downloads.get("/first-channel-donor")!.resolve(response());
      await first;
      assert.equal(f.sources.length, 2, "both selected donors install exactly once");
      const firstSource = f.sources[1];
      const firstInput = f.gains.at(-1)!;
      assert.equal(firstSource.buffer, firstBuffer, "the slow selection retains its own donor identity");
      assert.equal(firstSource.connectedTo, firstInput);
      assert.equal(firstInput.connectedTo, firstChannel.gain);
      assert.equal(firstSource.offset, 8.75);
      assert.equal(firstChannel.inputGain.gain.value, 0);
      assert.equal(secondChannel.inputGain.gain.value, 0);
      assert.equal(firstSource.stopped, false);
      assert.equal(secondSource.stopped, false, "the slow completion does not retire the other donor");
      assert.equal(firstChannel.source.mediaElement.currentTime, 8.75);
      assert.equal(secondChannel.source.mediaElement.currentTime, 23.5);
      assert.equal(firstChannel.source.mediaElement.paused, false);
      assert.equal(secondChannel.source.mediaElement.paused, false);
      assert.equal(f.decodeCount, 2);
    } finally { f.layers.dispose(); }
  });
}

const allStemIds = ["vocals", "drums", "bass", "other"] as const;
const stemPairs = allStemIds.flatMap(failedId =>
  allStemIds.filter(successId => successId !== failedId).map(successId => [failedId, successId] as const),
);

test("parallel donor failures preserve every other stem across cancel, reject, and timeout", async t => {
  for (const failure of ["cancel", "reject", "timeout"] as const) {
    for (const [failedId, successId] of stemPairs) {
      for (const retainedMode of ["original", "donor"] as const) {
        await t.test(`${failure} ${failedId} while ${successId} succeeds, retaining ${retainedMode}`, async () => {
          const retainedBuffer = { duration: 17, length: 816_000, numberOfChannels: 2 } as AudioBuffer;
          const successBuffer = { duration: 11, length: 528_000, numberOfChannels: 2 } as AudioBuffer;
          const buffers = retainedMode === "donor" ? [retainedBuffer, successBuffer] : [successBuffer];
          const f = fixture(undefined, undefined, () => buffers.shift()!, allStemIds);
          const failedChannel = f.channels.get(failedId)!;
          const successChannel = f.channels.get(successId)!;
          failedChannel.source.mediaElement.currentTime = 8.75;
          successChannel.source.mediaElement.currentTime = 23.5;

          let retainedLayer: unknown;
          let retainedSource: (typeof f.sources)[number] | undefined;
          if (retainedMode === "donor") {
            globalThis.fetch = async () => response();
            await f.layers.replace(failedId, "/retained-failed-channel-donor");
            retainedLayer = lifecycleState(f.layers).layers.get(failedId);
            retainedSource = f.sources.at(-1);
            assert.ok(retainedLayer && retainedSource);
          }

          const failedUrl = "/pending-failed-channel-donor";
          const successUrl = "/pending-success-channel-donor";
          const downloads = new Map<string, {
            resolve: (value: Response) => void;
            reject: (reason: Error) => void;
            signal: AbortSignal | undefined;
          }>();
          globalThis.fetch = (url, init) => new Promise<Response>((resolve, reject) => {
            downloads.set(String(url), { resolve, reject, signal: init?.signal ?? undefined });
          });
          if (failure === "timeout") mock.timers.enable({ apis: ["setTimeout"] });

          try {
            const sourceCountBefore = f.sources.length;
            const failing = f.layers.replace(failedId, failedUrl);
            // Give this operation a one-second head start so the second
            // channel is still pending when only the first deadline expires.
            if (failure === "timeout") mock.timers.tick(LIVE_STEM_SWITCH_TIMEOUT_MS - 1_000);
            const succeeding = f.layers.replace(successId, successUrl);
            assert.equal(downloads.size, 2, "both independent stem IDs are preparing");
            assert.equal(lifecycleState(f.layers).pending.size, 2);

            if (failure === "cancel") {
              f.layers.cancelPending(failedId);
              assert.equal(await failing, false);
              assert.equal(downloads.get(failedUrl)!.signal?.aborted, true);
            } else if (failure === "reject") {
              downloads.get(failedUrl)!.reject(new Error("Donor network reset."));
              await assert.rejects(failing, /Donor network reset/);
              assert.equal(downloads.get(failedUrl)!.signal?.aborted, false,
                "a rejected download is distinct from an operation cancelled by its peer");
            } else {
              const timedOut = assert.rejects(failing, /timed out after 15 seconds/);
              mock.timers.tick(1_000);
              await timedOut;
              assert.equal(downloads.get(failedUrl)!.signal?.aborted, true);
            }

            assert.equal(lifecycleState(f.layers).pending.has(failedId), false,
              "the failed channel clears only its own operation identity");
            assert.equal(lifecycleState(f.layers).pending.has(successId), true,
              "the successful channel remains pending and independently owned");
            assert.equal(downloads.get(successUrl)!.signal?.aborted, false,
              "failure on one stem never aborts the other download");

            downloads.get(successUrl)!.resolve(response());
            await succeeding;
            assert.equal(lifecycleState(f.layers).pending.size, 0,
              "both per-channel operation identities are cleared after their independent outcomes settle");
            const successSource = f.sources.at(-1)!;
            const successInput = f.gains.at(-1)!;
            assert.equal(f.sources.length, sourceCountBefore + 1,
              "only the successful donor installs; a failed donor never creates a source");
            assert.equal(successSource.buffer, successBuffer,
              "the successful channel installs its own decoded donor");
            assert.equal(successSource.connectedTo, successInput);
            assert.equal(successInput.connectedTo, successChannel.gain,
              "the surviving donor routes only to its own stem ID");
            assert.equal(successSource.offset, 23.5 % successBuffer.duration,
              "the successful donor follows its peer channel's independent clock");
            assert.equal(successChannel.inputGain.gain.value, 0);
            assert.equal(successSource.stopped, false,
              "the successful donor stays installed after the other channel fails");
            assert.equal(downloads.get(successUrl)!.signal?.aborted, false);
            assert.equal(successChannel.source.mediaElement.currentTime, 23.5);
            assert.equal(successChannel.source.mediaElement.paused, false);

            assert.equal(lifecycleState(f.layers).layers.get(failedId), retainedLayer,
              "the failed operation preserves the exact previously audible layer identity");
            assert.equal(failedChannel.source.mediaElement.currentTime, 8.75);
            assert.equal(failedChannel.source.mediaElement.paused, false);
            if (retainedMode === "original") {
              assert.equal(failedChannel.inputGain.gain.value, 1,
                "the still-audible original retains its gain while its replacement fails");
            } else {
              assert.equal(retainedSource?.stopped, false,
                "the prior donor is not retired when its replacement on this channel fails");
              assert.equal(retainedSource?.buffer, retainedBuffer,
                "the exact previously audible donor identity remains selected");
              assert.equal(retainedSource?.offset, 8.75 % retainedBuffer.duration,
                "the retained donor keeps its own channel's clock alignment");
              assert.equal(failedChannel.inputGain.gain.value, 0,
                "the previous donor remains selected instead of falling back to the original");
            }

            if (failure !== "reject") {
              const sourcesBeforeLateResponse = f.sources.length;
              downloads.get(failedUrl)!.resolve(response());
              await new Promise<void>(resolve => setImmediate(resolve));
              assert.equal(f.sources.length, sourcesBeforeLateResponse,
                "a response that ignores abort cannot install on the failed channel");
              assert.equal(lifecycleState(f.layers).layers.get(failedId), retainedLayer);
              assert.equal(successSource.stopped, false,
                "the late stale response cannot retire or replace the successful peer");
            }
          } finally {
            f.layers.dispose();
            if (failure === "timeout") mock.timers.reset();
          }
        });
      }
    }
  }
});

test("a tempo-match rejection preserves its exact prior layer while another stem becomes audible", async () => {
  const retainedBuffer = { duration: 17, length: 816_000, numberOfChannels: 2 } as AudioBuffer;
  const failedDecodeBuffer = { duration: 6, length: 288_000, numberOfChannels: 2 } as AudioBuffer;
  const successBuffer = { duration: 11, length: 528_000, numberOfChannels: 2 } as AudioBuffer;
  const decodedBuffers = [retainedBuffer, failedDecodeBuffer, successBuffer];
  let releaseTempoMatch!: (error: Error) => void;
  let notifyTempoMatchStarted!: () => void;
  const tempoMatchStarted = new Promise<void>(resolve => { notifyTempoMatchStarted = resolve; });
  const f = fixture(
    (_context, _buffer, ratio) => ratio === 0.8
      ? new Promise<AudioBuffer>((_resolve, reject) => {
        releaseTempoMatch = reject;
        notifyTempoMatchStarted();
      })
      : Promise.resolve({ duration: 3 } as AudioBuffer),
    undefined,
    () => decodedBuffers.shift()!,
    ["vocals", "drums"],
  );
  const failedChannel = f.channels.get("vocals")!;
  const successChannel = f.channels.get("drums")!;
  failedChannel.source.mediaElement.currentTime = 8.75;
  successChannel.source.mediaElement.currentTime = 23.5;
  globalThis.fetch = async () => response();

  try {
    await f.layers.replace("vocals", "/retained-vocal-donor");
    const retainedLayer = lifecycleState(f.layers).layers.get("vocals");
    const retainedSource = f.sources[0];
    assert.ok(retainedLayer);
    assert.equal(retainedSource.offset, 8.75 % retainedBuffer.duration);

    const failingTempoSwap = f.layers.replace("vocals", "/tempo-match-fails", 0.8);
    const failure = assert.rejects(failingTempoSwap, /Tempo matching failed/);
    await tempoMatchStarted;
    assert.equal(lifecycleState(f.layers).pending.has("vocals"), true,
      "the vocal selection remains pending inside its separate tempo preparation");

    await f.layers.replace("drums", "/new-drum-donor");
    const successSource = f.sources.at(-1)!;
    const successInput = f.gains.at(-1)!;
    assert.equal(successSource.buffer, successBuffer);
    assert.equal(successSource.connectedTo, successInput);
    assert.equal(successInput.connectedTo, successChannel.gain,
      "the completed donor routes only to the drum channel");
    assert.equal(successSource.offset, 23.5 % successBuffer.duration,
      "the completed donor follows the peer's independent playback clock");
    assert.equal(successChannel.inputGain.gain.value, 0,
      "the successful donor is audible after the original drum layer fades");
    assert.equal(successSource.stopped, false);

    releaseTempoMatch(new Error("Tempo matching failed."));
    await failure;

    assert.equal(lifecycleState(f.layers).layers.get("vocals"), retainedLayer,
      "tempo rejection leaves the exact prior vocal layer selected");
    assert.equal(retainedSource.stopped, false,
      "tempo rejection does not retire the previously audible vocal donor");
    assert.equal(retainedSource.offset, 8.75 % retainedBuffer.duration);
    assert.equal(failedChannel.inputGain.gain.value, 0,
      "the retained vocal donor remains routed instead of unmuting/replacing it");
    assert.equal(failedChannel.source.mediaElement.currentTime, 8.75,
      "the failed channel's playback clock is unchanged");
    assert.equal(failedChannel.source.mediaElement.paused, false);
    assert.equal(successSource.stopped, false,
      "failure on vocals does not retire the newly installed drum donor");
    assert.equal(successChannel.source.mediaElement.currentTime, 23.5);
    assert.equal(successChannel.source.mediaElement.paused, false);
    assert.equal(f.sources.length, 2,
      "the rejected tempo output never creates a source; only the retained and successful donors exist");
    assert.equal(lifecycleState(f.layers).pending.size, 0);
  } finally {
    f.layers.dispose();
  }
});

test("tempo-matched donor audio is prepared before the original layer fades out", async () => {
  const ratios: number[] = [];
  const f = fixture(async (_context, _buffer, ratio, signal) => {
    ratios.push(ratio);
    assert.equal(signal.aborted, false);
    return { duration: 6 } as AudioBuffer;
  });
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/donor", 0.8);
    assert.deepEqual(ratios, [0.8]);
    assert.equal(f.sources[0].offset, 1, "the stretched donor follows the recipient clock modulo its new duration");
    assert.equal(f.channel.inputGain.gain.value, 0, "the original fades only after matching finishes");
  } finally { f.layers.dispose(); }
});

test("preloading decodes and tempo-matches a chosen donor before replacement without making it audible", async () => {
  const ratios: number[] = [];
  const f = fixture(async (_context, _buffer, ratio) => {
    ratios.push(ratio);
    return { duration: 6 } as AudioBuffer;
  });
  let fetchCount = 0;
  globalThis.fetch = async () => { fetchCount += 1; return response(); };
  try {
    await f.layers.preload("/donor", 0.8);
    assert.equal(fetchCount, 1);
    assert.equal(f.decodeCount, 1);
    assert.deepEqual(ratios, [0.8]);
    assert.equal(f.sources.length, 0, "preparing a donor never starts playback");
    assert.equal(f.channel.inputGain.gain.value, 1, "preparing a donor never changes the current layer");

    await f.layers.replace("vocals", "/donor", 0.8);
    assert.equal(fetchCount, 1, "the live swap consumes the warmed donor instead of downloading it again");
    assert.equal(f.decodeCount, 1, "the warmed donor is not decoded a second time");
    assert.equal(f.sources.length, 1);
    assert.equal(f.channel.inputGain.gain.value, 0, "the original fades only when the warmed donor is ready");
  } finally { f.layers.dispose(); }
});

test("overlapping live and compressed requests share one transfer and a cancelled swap can retry from it", async () => {
  const f = fixture();
  let fetchCount = 0;
  let fetchSignal: AbortSignal | undefined;
  let releaseResponse!: (value: Response) => void;
  globalThis.fetch = (_url, init) => {
    fetchCount += 1;
    fetchSignal = init?.signal as AbortSignal;
    return new Promise<Response>((resolve) => { releaseResponse = resolve; });
  };
  try {
    const cancelledSwap = f.layers.replace("vocals", "/shared-donor");
    const prefetch = f.layers.preloadAsset("/shared-donor");
    assert.equal(fetchCount, 1, "the compressed prefetch joins the live transfer already in progress");

    f.layers.cancelPending("vocals");
    assert.equal(fetchSignal?.aborted, false,
      "cancelling the live swap does not abort a transfer still needed by the prefetch");
    releaseResponse(response());
    assert.equal(await cancelledSwap, false, "the cancelled selection never becomes audible");
    await prefetch;

    await f.layers.replace("vocals", "/shared-donor");
    assert.equal(fetchCount, 1, "retry consumes the cached bytes instead of transferring the stem again");
    assert.equal(f.sources.length, 1, "the retry installs the selected donor");
    assert.equal(f.channel.inputGain.gain.value, 0, "the donor is audible after it is ready");
  } finally {
    f.layers.dispose();
  }
});

test("coalesced decoding cannot detach the bytes retained for another stem channel", async () => {
  const f = fixture(undefined, undefined, undefined, ["vocals", "drums"]);
  const decodedByteLengths: number[] = [];
  f.context.decodeAudioData = async (input: ArrayBuffer) => {
    decodedByteLengths.push(input.byteLength);
    structuredClone(input, { transfer: [input] });
    return { duration: 3, length: 144_000, numberOfChannels: 2 } as AudioBuffer;
  };
  let fetchCount = 0;
  let releaseResponse!: (value: Response) => void;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Promise<Response>((resolve) => { releaseResponse = resolve; });
  };
  try {
    const vocals = f.layers.replace("vocals", "/shared-donor");
    const prefetch = f.layers.preloadAsset("/shared-donor");
    assert.equal(fetchCount, 1, "the prefetch and live replacement share the transfer");
    releaseResponse(response());
    await Promise.all([vocals, prefetch]);

    await f.layers.replace("drums", "/shared-donor");
    assert.deepEqual(decodedByteLengths, [4, 4],
      "each decoder receives intact bytes despite detaching its private input");
    assert.equal(fetchCount, 1, "the second channel reuses the retained compressed asset");
    assert.equal(f.sources.length, 2, "both channels install the shared donor independently");
  } finally {
    f.layers.dispose();
  }
});

test("idle compressed donor bytes expire after reuse without affecting another active stem", async () => {
  const f = fixture(async (_context, buffer) => buffer, undefined, undefined, ["vocals", "drums"]);
  const fetches: string[] = [];
  globalThis.fetch = async url => {
    fetches.push(String(url));
    return new Response(new Uint8Array([1, 2, 3, 4, 5, 6]));
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.preloadAsset("/compressed-donor");
    assert.equal(lifecycleState(f.layers).prefetchedAssetBytes, 6);

    await f.layers.preload("/compressed-donor", 0.8);
    await f.layers.preload("/compressed-donor", 1.2);
    await f.layers.replace("vocals", "/active-stem");
    const activeStem = f.sources[0];

    mock.timers.tick(20_000);
    await f.layers.preloadAsset("/compressed-donor");
    await f.layers.preload("/compressed-donor", 1.1);
    assert.equal(
      fetches.filter(url => url === "/compressed-donor").length,
      1,
      "compressed bytes are reused by repeated reads before the original expiry",
    );
    assert.equal(lifecycleState(f.layers).prefetchedAssetBytes, 6,
      "re-reading the asset does not double-count its bytes");

    mock.timers.tick(10_000);
    assert.equal(lifecycleState(f.layers).prefetchedAssets.has("/compressed-donor"), false,
      "the compressed entry is released at its original expiry");
    assert.equal(lifecycleState(f.layers).prefetchedAssetBytes, 0,
      "expiry returns the compressed bytes to the cache budget");
    assert.equal(activeStem.stopped, false, "expiring an idle prefetch does not stop another active stem");

    await f.layers.preloadAsset("/compressed-donor");
    assert.equal(fetches.filter(url => url === "/compressed-donor").length, 2,
      "a later preload fetches fresh bytes after expiry");
    assert.equal(activeStem.stopped, false, "refetching the expired asset leaves playback running");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("a warmed donor's audible timing starts when the user selects it, not when warming began", async () => {
  const f = fixture(undefined, timing => timings.push(timing));
  const timings: Array<{
    assetUrl: string;
    selectionToAudibleMs: number;
    reusedPreparedBuffer: boolean;
  }> = [];
  globalThis.fetch = async () => response();
  try {
    await f.layers.preload("/donor");
    await new Promise(resolve => setTimeout(resolve, 40));
    const selectedAt = performance.now();
    await f.layers.replace("vocals", "/donor", 1, selectedAt);
    assert.equal(timings.length, 1);
    assert.equal(timings[0].assetUrl, "/donor");
    assert.equal(timings[0].reusedPreparedBuffer, true);
    assert.ok(
      timings[0].selectionToAudibleMs <= performance.now() - selectedAt + 10,
      "pre-selection warm time must not inflate the selection-to-audible measurement",
    );
  } finally { f.layers.dispose(); }
});

test("snap-off donor replacement retains immediate activation", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/immediate-donor");
    assert.equal(f.sources[0]?.when, 0);
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally { f.layers.dispose(); }
});

test("a prepared donor starts and crossfades on the scheduled AudioContext beat", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/current-donor");
    const current = f.sources[0]!;
    const pending = f.layers.replace(
      "vocals",
      "/beat-donor",
      1,
      undefined,
      0,
      0,
      { snapRequested: true, activationTime: 5.5 },
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    const donor = f.sources.at(-1)!;
    assert.equal(donor.when, 5.5, "the AudioBufferSource is scheduled against the context clock");
    assert.equal(current.stopped, false, "the current layer keeps running before the beat");
    assert.equal(f.channel.inputGain.gain.value, 0, "the retained mix is not faded early");
    assert.deepEqual(f.gains.at(-1)?.automation.slice(-1), [
      { type: "ramp", value: 1, time: 5.54 },
    ]);
    assert.deepEqual(f.gains[2]?.automation.slice(-1), [
      { type: "ramp", value: 0, time: 5.54 },
    ]);

    f.context.currentTime = 5.5;
    await new Promise(resolve => setTimeout(resolve, 20));
    const result = await pending;
    assert.deepEqual(result, { installed: true, snap: "scheduled" });
    assert.equal(current.stopped, false, "the old layer remains available through the crossfade tail");
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally { f.layers.dispose(); }
});

test("refreshing the same saved vocal at its handoff does not cancel scheduled audio", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    const entry = 5.5;
    const scheduled = f.layers.replace("vocals", "/saved-voice.wav", 1, undefined, 0, 0, {
      snapRequested: true,
      resolveActivationTime: () => entry,
      savedPassageStartSeconds: 34.5,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    const armed = f.sources.at(-1)!;
    assert.equal(armed.when, entry);
    // The media element has reached the cue, but the scheduled install's
    // AudioContext poll has not completed. A render rebuilds the options.
    f.context.currentTime = entry;
    const refresh = f.layers.replace("vocals", "/saved-voice.wav", 1, undefined, 0, 0, {
      snapRequested: false,
      savedPassageStartSeconds: 34.5,
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await scheduled, { installed: true, snap: "scheduled" });
    assert.deepEqual(await refresh, { installed: true, snap: "scheduled" });
    assert.equal(armed.stopped, false, "the buffer already entering the mix must stay connected");
    assert.equal(f.sources.length, 1, "the same saved part is not prepared or started again");
  } finally { f.layers.dispose(); }
});

test("replaying a saved vocal restores the lead until the cue, even after changing speed", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/saved", 1, undefined, 0.25, 0,
      { savedPassageStartSeconds: 4, fittedGain: 0.8 });
    const initial = f.sources.at(-1)!;
    f.media.currentTime = 1;
    f.layers.sync(["vocals"]);
    const replay = f.sources.at(-1)!;
    assert.ok(initial.stopped);
    assert.equal(replay.when, 8);
    assert.equal(replay.offset, 1.25, "donor starts from the saved offset at four seconds");
    assert.ok(f.channel.inputGain.automation.some(e => e.type === "set" && e.value === 1 && e.time === 5));
    assert.ok(f.channel.inputGain.automation.some(e => e.type === "ramp" && e.value === 0 && e.time === 8.04));

    f.media.playbackRate = 1.2;
    f.layers.setPlaybackRate(1.2);
    assert.ok(replay.stopped);
    assert.equal(f.sources.at(-1)!.when, 7.5);
    assert.equal(f.sources.at(-1)!.offset, 1.25);
    f.media.currentTime = 5;
    f.layers.sync(["vocals"]);
    assert.equal(f.sources.at(-1)!.when, 0);
    assert.equal(f.channel.inputGain.gain.value, 0);
    assert.equal(f.decodeCount, 1);
  } finally { f.layers.dispose(); }
});

test("paused rewind and Bass restore leave the saved vocal scheduled exactly once", async () => {
  const f = fixture(undefined, undefined, undefined, ["vocals", "bass"]);
  globalThis.fetch = async () => response();
  try {
    const saved = { savedPassageStartSeconds: 4 };
    await f.layers.replace("vocals", "/saved", 1, undefined, 0, 0, saved);
    await f.layers.replace("bass", "/bass");
    f.media.paused = true;
    f.layers.pause();
    f.media.currentTime = 0;
    f.layers.sync(["vocals"]);
    assert.equal(f.channel.inputGain.gain.value, 1);
    f.media.paused = false;
    f.layers.sync(["vocals"]);
    const replay = f.sources.at(-1)!;
    assert.equal(replay.when, 9);
    await f.layers.replace("bass", null);
    await f.layers.replace("vocals", "/saved", 1, undefined, 0, 0, saved);
    assert.equal(f.sources.at(-1), replay);
    assert.equal(replay.stopped, false);
    await f.layers.replace("vocals", null);
    assert.equal(f.channel.inputGain.gain.value, 1);
  } finally { f.layers.dispose(); }
});

test("a seek past an already armed entry joins the donor at the new lead time", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    const pending = f.layers.replace("vocals", "/saved", 1, undefined, 0.25, 0, {
      savedPassageStartSeconds: 9,
      snapRequested: true,
      resolveActivationTime: () => {
        if (f.media.currentTime >= 9) throw new Error("entry passed");
        return 7;
      },
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    f.media.currentTime = 10;
    f.layers.sync(["vocals"]);
    await pending;
    assert.ok(f.sources[0]!.stopped);
    assert.equal(f.sources.at(-1)!.when, 0);
    assert.equal(f.sources.at(-1)!.offset, 1.25);
    assert.equal(f.decodeCount, 1);
    await assert.rejects(f.layers.replace("vocals", "/different", 1, undefined, 0, 0, {
      savedPassageStartSeconds: 9,
      snapRequested: true,
      resolveActivationTime: () => { throw new Error("entry passed during preparation"); },
    }), /entry passed during preparation/);
  } finally { f.layers.dispose(); }
});

test("pausing before a saved handoff keeps its decoded vocal for resume", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    const pending = f.layers.replace("vocals", "/saved", 1, undefined, 0, 0, {
      savedPassageStartSeconds: 9,
      snapRequested: true,
      resolveActivationTime: () => {
        if (f.media.paused) throw new Error("no running clock");
        return 7;
      },
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    f.media.paused = true;
    f.layers.pause();
    // The paused deck can request preload before the pending handoff
    // finishes moving its ready layer into the installed set.
    const warm = f.layers.preload("/saved", 1, undefined, false, "vocals");
    assert.deepEqual(await pending, { installed: true, snap: "paused" });
    await warm;
    await f.layers.preload("/saved", 1, undefined, false, "vocals");
    assert.equal(f.decodeCount, 1);
    f.media.paused = false;
    f.layers.sync(["vocals"]);
    assert.equal(f.sources.at(-1)!.when, 7);
    await f.layers.preload("/saved", 1, undefined, false, "other");
    assert.equal(f.decodeCount, 2, "a different recipient still needs its own preparation");
  } finally { f.layers.dispose(); }
});

test("choosing a different saved handoff still replaces the pending schedule", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    const original = f.layers.replace("vocals", "/saved-voice.wav", 1, undefined, 0, 0, {
      snapRequested: true,
      resolveActivationTime: () => 5.5,
      savedPassageStartSeconds: 34.5,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    const old = f.sources.at(-1)!;
    const changed = f.layers.replace("vocals", "/saved-voice.wav", 1, undefined, 0, 0, {
      snapRequested: true,
      resolveActivationTime: () => 6.5,
      savedPassageStartSeconds: 35.5,
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(await original, false);
    assert.equal(old.stopped, true);
    assert.equal(f.sources.at(-1)?.when, 6.5);
    f.context.currentTime = 6.5;
    assert.deepEqual(await changed, { installed: true, snap: "scheduled" });
  } finally { f.layers.dispose(); }
});

test("a prepared vocal can wait beyond the loading deadline for its scheduled phrase", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const entry = f.context.currentTime + 29.4;
    const pending = f.layers.replace("vocals", "/future-phrase", 1, undefined, 0, 0, {
      snapRequested: true,
      activationTime: entry,
    });
    let settled = false;
    const result = pending.then(value => { settled = true; return value; },
      error => { settled = true; return error; });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(f.sources.at(-1)?.when, entry, "audio is prepared and its future time is already armed");
    mock.timers.tick(LIVE_STEM_SWITCH_TIMEOUT_MS + 1_000);
    f.context.currentTime += 16;
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(settled, false, "the loading deadline must not undo a prepared phrase");
    assert.deepEqual(f.channel.inputGain.automation.filter(event => event.type === "ramp" && event.value === 0), [
      { type: "ramp", value: 0, time: entry + .04 },
    ], "only schedule the original fade at the handoff");
    f.context.currentTime = entry + .01;
    mock.timers.tick(20);
    assert.deepEqual(await result, { installed: true, snap: "scheduled" });
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("pitch-preserving donor worklet receives the same scheduled beat frame", async () => {
  const pcm = new Float32Array(144_000).fill(0.1);
  const f = fixture(undefined, undefined, {
    duration: 3,
    length: pcm.length,
    numberOfChannels: 2,
    sampleRate: 48_000,
    getChannelData: () => pcm,
  });
  const globals = globalThis as unknown as { AudioWorkletNode?: unknown };
  const originalAudioWorkletNode = globals.AudioWorkletNode;
  const loadMessages: Array<{ activationFrame?: number; playing?: boolean }> = [];
  (f.context as unknown as { audioWorklet: { addModule(url: string): Promise<void> } }).audioWorklet = {
    addModule: async () => undefined,
  };
  globals.AudioWorkletNode = class {
    readonly port = {
      onmessage: null as ((event: MessageEvent<{ type?: string }>) => void) | null,
      postMessage: (message: { type?: string; activationFrame?: number; playing?: boolean }) => {
        if (message.type === "load") {
          loadMessages.push({ activationFrame: message.activationFrame, playing: message.playing });
          queueMicrotask(() => this.port.onmessage?.({ data: { type: "ready" } } as MessageEvent<{ type?: string }>));
        }
      },
      close() {},
    };
    connect(_destination: unknown) {}
    disconnect() {}
  };
  globalThis.fetch = async () => response();
  try {
    await f.layers.setPitchPreserving(true);
    const pending = f.layers.replace(
      "vocals",
      "/pitch-locked-beat-donor",
      1,
      undefined,
      0,
      0,
      { snapRequested: true, activationTime: 5.5 },
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(loadMessages, [{ playing: false, activationFrame: 264_000 }],
      "the worklet waits for the corresponding AudioContext frame instead of starting on the main thread");
    f.context.currentTime = 5.5;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await pending, { installed: true, snap: "scheduled" });
  } finally {
    f.layers.dispose();
    if (originalAudioWorkletNode === undefined) delete globals.AudioWorkletNode;
    else globals.AudioWorkletNode = originalAudioWorkletNode;
  }
});

test("a donor that misses its beat during preparation switches immediately and reports the miss", async () => {
  let f!: ReturnType<typeof fixture>;
  f = fixture(async (_context, buffer) => {
    f.context.currentTime = 5.6;
    return buffer;
  });
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/current-donor");
    const current = f.sources[0]!;
    const result = await f.layers.replace(
      "vocals",
      "/late-beat-donor",
      0.8,
      undefined,
      0,
      0,
      { snapRequested: true, activationTime: 5.5 },
    );
    assert.deepEqual(result, { installed: true, snap: "missed" });
    assert.equal(f.sources.at(-1)?.when, 0, "a missed target falls back to the normal immediate source start");
    assert.equal(current.stopped, false, "the previous layer is not stopped before the ready donor takes over");
    assert.equal(f.channel.inputGain.gain.value, 0, "the replacement completes without claiming a late snap");
  } finally { f.layers.dispose(); }
});

test("cancelling before the beat keeps the old donor audible and a later retry can recover", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/retained-donor");
    const current = f.sources[0]!;
    const pending = f.layers.replace(
      "vocals",
      "/cancelled-beat-donor",
      1,
      undefined,
      0,
      0,
      { snapRequested: true, activationTime: 5.5 },
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    const scheduled = f.sources.at(-1)!;
    assert.equal(scheduled.when, 5.5);
    f.layers.cancelPending("vocals");
    assert.equal(await pending, false);
    assert.equal(scheduled.stopped, true, "the scheduled future source is stopped on cancellation");
    assert.equal(current.stopped, false, "the previously audible donor is retained");
    assert.equal(f.channel.inputGain.gain.value, 0, "the original track remains muted under the retained donor");

    await f.layers.replace("vocals", "/recovered-donor");
    assert.equal(f.sources.at(-1)?.when, 0,
      "the recovered donor starts immediately rather than inheriting the cancelled target");
    assert.equal(f.sources.at(-1)?.stopped, false);
    assert.equal(f.channel.inputGain.gain.value, 0);
  } finally { f.layers.dispose(); }
});

test("dynamic resolveActivationTime plans the beat AFTER slow preparation instead of missing it", async () => {
  let f!: ReturnType<typeof fixture>;
  let resolveCalls = 0;
  f = fixture(async (_context, buffer) => {
    // Simulate 3 seconds of WSOLA tempo-matching while the track keeps playing.
    f.context.currentTime = 8.0;
    f.media.currentTime = 10.0;
    return buffer;
  });
  globalThis.fetch = async () => response();
  try {
    const pending = f.layers.replace(
      "vocals",
      "/slow-beat-donor",
      0.8,
      undefined,
      0,
      0,
      {
        snapRequested: true,
        resolveActivationTime: () => {
          resolveCalls += 1;
          return f.context.currentTime + 0.5;
        },
      },
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(resolveCalls, 1, "boundary is resolved once preparation finishes, not before");
    const scheduled = f.sources.at(-1)!;
    assert.equal(scheduled.when, 8.5, "schedules on the next beat after preparation");
    assert.equal(scheduled.offset, (10.0 + 0.5) % 3, "offset matches the future playhead at the post-prep beat");

    f.context.currentTime = 8.5;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await pending, { installed: true, snap: "scheduled" });
  } finally { f.layers.dispose(); }
});

test("seeking or changing speed while a snapped swap is pending reschedules it to the live clock", async () => {
  const f = fixture();
  let nextBoundary = 5.5;
  globalThis.fetch = async () => response();
  try {
    const pending = f.layers.replace(
      "vocals",
      "/rescheduled-donor",
      1,
      undefined,
      0,
      0,
      { snapRequested: true, resolveActivationTime: () => nextBoundary },
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    const first = f.sources[0]!;
    assert.equal(first.when, 5.5);
    assert.equal(first.offset, (7 + 0.5) % 3);

    // User seeks before the beat arrives.
    f.media.currentTime = 12.2;
    nextBoundary = 5.8;
    f.layers.sync(["vocals"]);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(first.stopped, true, "stale future source is stopped after seek");
    const afterSeek = f.sources[1]!;
    assert.equal(afterSeek.when, 5.8);
    assert.ok(Math.abs(afterSeek.offset - ((12.2 + 0.8) % 3)) < 1e-6);

    // User changes playback speed before the rescheduled beat arrives.
    (f.media as unknown as { playbackRate: number }).playbackRate = 1.15;
    nextBoundary = 5.6;
    f.layers.setPlaybackRate(1.15);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(afterSeek.stopped, true, "stale future source is stopped after speed change");
    const afterSpeed = f.sources[2]!;
    assert.equal(afterSpeed.when, 5.6);
    assert.equal(afterSpeed.playbackRate.value, 1.15);
    assert.ok(Math.abs(afterSpeed.offset - ((12.2 + 0.6 * 1.15) % 3)) < 1e-6);

    f.context.currentTime = 5.6;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await pending, { installed: true, snap: "scheduled" });
  } finally { f.layers.dispose(); }
});

test("pausing while a snapped swap is waiting installs it paused instead of hanging", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    const pending = f.layers.replace(
      "vocals",
      "/paused-during-wait-donor",
      1,
      undefined,
      0,
      0,
      { snapRequested: true, resolveActivationTime: () => f.context.currentTime + 0.5 },
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    const scheduled = f.sources[0]!;
    assert.equal(scheduled.when, 5.5);

    f.media.paused = true;
    f.layers.pause();
    const result = await pending;
    assert.deepEqual(result, { installed: true, snap: "paused" });
    assert.equal(scheduled.stopped, true);
  } finally { f.layers.dispose(); }
});

test("pitch-preserving worklet reschedules in place on seek and speed change without reloading PCM", async () => {
  const pcm = new Float32Array(144_000).fill(0.1);
  const f = fixture(undefined, undefined, {
    duration: 3,
    length: pcm.length,
    numberOfChannels: 2,
    sampleRate: 48_000,
    getChannelData: () => pcm,
  });
  const globals = globalThis as unknown as { AudioWorkletNode?: unknown };
  const originalAudioWorkletNode = globals.AudioWorkletNode;
  const messages: Array<{ type?: string; frame?: number; activationFrame?: number | null; rate?: number }> = [];
  (f.context as unknown as { audioWorklet: { addModule(url: string): Promise<void> } }).audioWorklet = {
    addModule: async () => undefined,
  };
  globals.AudioWorkletNode = class {
    readonly port = {
      onmessage: null as ((event: MessageEvent<{ type?: string }>) => void) | null,
      postMessage: (message: { type?: string; frame?: number; activationFrame?: number | null; rate?: number }) => {
        messages.push(message);
        if (message.type === "load") {
          queueMicrotask(() => this.port.onmessage?.({ data: { type: "ready" } } as MessageEvent<{ type?: string }>));
        }
      },
      close() {},
    };
    connect(_destination: unknown) {}
    disconnect() {}
  };
  globalThis.fetch = async () => response();
  let nextBoundary = 5.5;
  try {
    await f.layers.setPitchPreserving(true);
    const pending = f.layers.replace(
      "vocals",
      "/pitch-locked-reschedule-donor",
      1,
      undefined,
      0,
      0,
      { snapRequested: true, resolveActivationTime: () => nextBoundary },
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(messages.filter((m) => m.type === "load").length, 1);

    f.media.currentTime = 10.0;
    (f.media as unknown as { playbackRate: number }).playbackRate = 1.2;
    nextBoundary = 5.75;
    f.layers.setPlaybackRate(1.2);
    await new Promise(resolve => setTimeout(resolve, 10));

    assert.equal(messages.filter((m) => m.type === "load").length, 1, "worklet PCM is not reloaded on reschedule");
    const schedule = messages.find((m) => m.type === "schedule");
    assert.ok(schedule, "worklet receives an in-place schedule update");
    assert.equal(schedule.activationFrame, Math.round(5.75 * 48_000));
    assert.equal(schedule.rate, 1.2);
    assert.ok(Math.abs((schedule.frame ?? 0) - (((10.0 + 0.75 * 1.2) % 3) * 48_000)) < 1);

    f.context.currentTime = 5.75;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await pending, { installed: true, snap: "scheduled" });
  } finally {
    f.layers.dispose();
    if (originalAudioWorkletNode === undefined) delete globals.AudioWorkletNode;
    else globals.AudioWorkletNode = originalAudioWorkletNode;
  }
});

test("restoring to Original with snapRequested waits for the beat, reschedules on seek, and restores cleanly", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/donor-before-restore");
    const donorSource = f.sources[0]!;
    assert.equal(donorSource.stopped, false);

    let nextBoundary = 5.4;
    const restoring = f.layers.replace(
      "vocals",
      null,
      1,
      undefined,
      0,
      0,
      { snapRequested: true, resolveActivationTime: () => nextBoundary },
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(donorSource.stopped, false, "donor stays audible until the scheduled return beat");
    assert.ok(
      f.channel.inputGain.automation.some((r) => r.type === "ramp" && r.value === 1 && Math.abs(r.time - 5.44) < 1e-6),
      "original stem gain ramps back in at the beat",
    );

    // Seek before the beat arrives: reschedule to the new boundary.
    f.media.currentTime = 14.0;
    nextBoundary = 5.9;
    f.layers.sync(["vocals"]);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(
      f.channel.inputGain.automation.some((r) => r.type === "ramp" && r.value === 1 && Math.abs(r.time - 5.94) < 1e-6),
      "return ramp reschedules to the new beat after seek",
    );

    // Reach the rescheduled boundary.
    f.context.currentTime = 5.9;
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await restoring, { installed: true, snap: "scheduled" });

    // Wait for retire timer to stop the old donor.
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(f.sources[f.sources.length - 1]!.stopped, true);
  } finally { f.layers.dispose(); }
});

test("seeking mid-crossfade stops the retiring donor immediately so old audio cannot bleed", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/donor-one");
    const firstSource = f.sources[0]!;
    await f.layers.replace("vocals", "/donor-two");
    const secondSource = f.sources[1]!;
    // Immediately after swap, donor-one is still in its 80ms retiring fade.
    assert.equal(firstSource.stopped, false, "donor-one is still retiring during crossfade");
    assert.equal(secondSource.stopped, false);

    // User seeks mid-crossfade.
    f.media.currentTime = 15.5;
    f.layers.sync(["vocals"]);
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(firstSource.stopped, true, "retiring donor stops immediately on mid-fade seek");
    assert.equal(secondSource.stopped, true, "old buffer source of active donor is replaced at the new position");
    const resynced = f.sources[2]!;
    assert.ok(Math.abs(resynced.offset - (15.5 % 3)) < 1e-6, "active donor resumes at the sought position");
  } finally { f.layers.dispose(); }
});

test("oversized WAV donor is rejected against the pitch-lock budget before decodeAudioData runs", async () => {
  // Build a tiny 44-byte RIFF/WAVE header declaring a 16-bit stereo 48 kHz WAV
  // whose data chunk represents ~200 MiB of decoded float32 PCM (which triples
  // with migration copy + retain to >512 MiB).
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  view.setUint32(0, 0x52494646, false); // "RIFF"
  view.setUint32(4, 36 + 100 * 1024 * 1024, true);
  view.setUint32(8, 0x57415645, false); // "WAVE"
  view.setUint32(12, 0x666d7420, false); // "fmt "
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, 48_000, true); // 48 kHz
  view.setUint32(28, 48_000 * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true); // 16-bit
  view.setUint32(36, 0x64617461, false); // "data"
  view.setUint32(40, 100 * 1024 * 1024, true); // 100 MiB 16-bit -> 200 MiB float32 PCM

  assert.equal(estimateDecodedWavPcmBytes(header, 48_000, 1), 200 * 1024 * 1024);

  const f = fixture();
  globalThis.fetch = async () => new Response(header.slice(0), { status: 200 });
  try {
    await f.layers.setPitchPreserving(true);
    await assert.rejects(
      f.layers.replace("vocals", "/huge-wav-donor"),
      /Pitch lock needs about .* above the 512 MiB session limit/,
    );
    assert.equal(f.decodeCount, 0, "decodeAudioData is never called for an over-budget WAV donor");
  } finally { f.layers.dispose(); }
});

test("live swap timings separate download, decode, and tempo matching for native and matched donors", async () => {
  const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
  const nativeTimings: Array<{ selectionToAudibleMs: number; downloadMs: number; decodeMs: number; tempoMatchMs: number; tempoStretchRatio: number; transferBytes: number }> = [];
  const native = fixture(undefined, timing => nativeTimings.push(timing));
  native.context.decodeAudioData = async () => {
    await wait(8);
    return { duration: 3 } as AudioBuffer;
  };
  globalThis.fetch = async () => {
    await wait(8);
    return response();
  };
  try {
    const selectedAt = performance.now();
    await native.layers.preload("/native", 1, selectedAt);
    await native.layers.replace("vocals", "/native", 1);
    assert.equal(nativeTimings.length, 1);
    assert.equal(nativeTimings[0].tempoStretchRatio, 1);
    assert.equal(nativeTimings[0].beatOffsetSeconds, 0);
    assert.equal(nativeTimings[0].tempoMatchMs, 0, "native-tempo donors skip the tempo-matching stage");
    assert.ok(nativeTimings[0].downloadMs >= 0);
    assert.ok(nativeTimings[0].decodeMs >= 0);
    assert.ok(nativeTimings[0].selectionToAudibleMs >= 0,
      "selection-to-audible is measured from replacement, independently of work completed during prewarming");
    assert.equal(nativeTimings[0].transferBytes, 4);
  } finally {
    native.layers.dispose();
  }

  const matchedTimings: Array<{ selectionToAudibleMs: number; downloadMs: number; decodeMs: number; tempoMatchMs: number; tempoStretchRatio: number; transferBytes: number }> = [];
  const matched = fixture(async (_context, _buffer, _ratio) => {
    await wait(8);
    return { duration: 6 } as AudioBuffer;
  }, timing => matchedTimings.push(timing));
  matched.context.decodeAudioData = async () => {
    await wait(8);
    return { duration: 3 } as AudioBuffer;
  };
  try {
    const selectedAt = performance.now();
    await matched.layers.preload("/matched", 0.8, selectedAt);
    await matched.layers.replace("vocals", "/matched", 0.8, undefined, 0.125);
    assert.equal(matchedTimings.length, 1);
    assert.equal(matchedTimings[0].tempoStretchRatio, 0.8);
    assert.equal(matchedTimings[0].beatOffsetSeconds, 0.125,
      "the audible timing report includes the same beat phase supplied to the audio graph");
    assert.ok(matchedTimings[0].downloadMs >= 0);
    assert.ok(matchedTimings[0].decodeMs >= 0);
    assert.ok(matchedTimings[0].tempoMatchMs > 0);
    assert.ok(matchedTimings[0].selectionToAudibleMs >= 0,
      "completed tempo preparation is not counted again as post-selection latency");
  } finally {
    matched.layers.dispose();
  }
});

test("a failed warm-up is discarded so the real swap can retry the donor request", async () => {
  const f = fixture();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return response(fetchCount > 1);
  };
  try {
    await assert.rejects(f.layers.preload("/donor"), /503/);
    await f.layers.replace("vocals", "/donor");
    assert.equal(fetchCount, 2, "a rejected prefetch is not retained as a poisoned cache entry");
    assert.equal(f.sources.length, 1);
  } finally { f.layers.dispose(); }
});

test("a newer donor cancels stale tempo preparation before it can take over", async () => {
  let started!: () => void;
  let firstSignal: AbortSignal | null = null;
  const workerStarted = new Promise<void>((resolve) => { started = resolve; });
  const f = fixture((_context, _buffer, ratio, signal) => {
    if (ratio !== 0.8) return Promise.resolve({ duration: 3 } as AudioBuffer);
    firstSignal = signal;
    started();
    return new Promise<AudioBuffer>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("Preparation cancelled.")), { once: true });
    });
  });
  globalThis.fetch = async () => response();
  try {
    const stale = f.layers.replace("vocals", "/slow-donor", 0.8);
    await workerStarted;
    await f.layers.replace("vocals", "/latest-donor");
    await stale;
    assert.equal(firstSignal?.aborted, true);
    assert.equal(f.sources.length, 1, "only the latest selection starts audio");
    assert.equal(f.channel.inputGain.gain.value, 0, "the original fades only for the latest ready donor");
  } finally { f.layers.dispose(); }
});

test("a rapid donor change holds the in-progress crossfade before starting the next one", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/first");
    f.context.currentTime = 5.02;
    await f.layers.replace("vocals", "/second");

    const firstDonorAutomation = f.gains[2].automation;
    assert.deepEqual(firstDonorAutomation.slice(-2), [
      { type: "hold", time: 5.02 },
      { type: "ramp", value: 0, time: 5.06 },
    ]);
    assert.deepEqual(f.gains[3].automation.slice(-2), [
      { type: "hold", time: 5.02 },
      { type: "ramp", value: 1, time: 5.06 },
    ]);
  } finally { f.layers.dispose(); }
});

test("switching A to B and back reuses A's prepared audio", async () => {
  const f = fixture();
  const fetches: string[] = [];
  globalThis.fetch = async (url) => {
    fetches.push(String(url));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/donor-a");
    const firstDonorBuffer = f.sources[0].buffer;
    await f.layers.replace("vocals", "/donor-b");
    await f.layers.replace("vocals", "/donor-a");

    assert.deepEqual(fetches, ["/donor-a", "/donor-b"], "returning to A does not download it again");
    assert.equal(f.decodeCount, 2, "returning to A does not decode it again");
    assert.equal(f.sources[2].buffer, firstDonorBuffer, "the new playback source uses A's retained buffer");
    assert.equal(f.sources[2].stopped, false);
  } finally { f.layers.dispose(); }
});

test("recent donor eviction leaves playback running and evicted donors prepare again", async () => {
  const f = fixture();
  const fetches: string[] = [];
  globalThis.fetch = async (url) => {
    fetches.push(String(url));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/donor-a");
    await f.layers.replace("vocals", "/donor-b");
    await f.layers.replace("vocals", "/donor-c");
    await f.layers.replace("vocals", "/donor-d");

    const activeDonor = f.sources[3];
    assert.equal(activeDonor.stopped, false, "evicting A does not stop the currently audible donor");
    assert.deepEqual(fetches, ["/donor-a", "/donor-b", "/donor-c", "/donor-d"]);

    await f.layers.replace("vocals", "/donor-a");
    assert.equal(fetches.at(-1), "/donor-a", "an evicted donor is downloaded again");
    assert.equal(f.sources.length, 5);
    assert.equal(activeDonor.stopped, false, "the active donor continues through preparation and crossfade start");
  } finally { f.layers.dispose(); }
});

test("expired recent donors are fetched again instead of served from cache", async () => {
  const f = fixture();
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return response();
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.replace("vocals", "/expired-donor");
    await f.layers.replace("vocals", "/current-donor");
    assert.equal(fetchCount, 2);

    mock.timers.tick(30_000);
    await f.layers.replace("vocals", "/expired-donor");

    assert.equal(fetchCount, 3, "the expired donor must be downloaded and decoded again");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("idle tempo-matched donors expire without interrupting a different active replacement", async () => {
  let stretchCount = 0;
  const f = fixture(async (_context, buffer) => {
    stretchCount += 1;
    return buffer;
  });
  const fetches: string[] = [];
  globalThis.fetch = async url => {
    fetches.push(String(url));
    return response();
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.replace("vocals", "/tempo-donor", 0.8);
    const firstBuffer = f.sources[0].buffer;
    await f.layers.replace("vocals", "/active-replacement");

    await f.layers.replace("vocals", "/tempo-donor", 0.8);
    assert.equal(fetches.filter(url => url === "/tempo-donor").length, 1,
      "a tempo-matched donor is initially reused from the recent cache");
    assert.equal(stretchCount, 1, "reusing the cached donor skips tempo preparation");
    assert.equal(f.sources[2].buffer, firstBuffer);

    await f.layers.replace("vocals", "/active-replacement");
    const activeReplacement = f.sources.at(-1)!;
    mock.timers.tick(30_000);

    assert.equal(activeReplacement.stopped, false, "cache expiry does not stop another active layer");
    await f.layers.replace("vocals", "/tempo-donor", 0.8);
    assert.equal(fetches.filter(url => url === "/tempo-donor").length, 2,
      "the expired tempo-matched donor is downloaded again");
    assert.equal(stretchCount, 2, "the expired donor is tempo-matched again");
    assert.equal(activeReplacement.stopped, false, "preparing the expired donor leaves playback running");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("an older donor expiry does not remove a newer copy before its own expiry", async () => {
  const f = fixture(undefined, undefined, undefined, ["vocals", "drums"]);
  const fetches: string[] = [];
  globalThis.fetch = async url => {
    fetches.push(String(url));
    return response();
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.replace("vocals", "/same-donor");
    await f.layers.replace("vocals", "/first-replacement");
    mock.timers.tick(15_000);

    await f.layers.replace("vocals", "/same-donor");
    await f.layers.replace("vocals", "/second-replacement");
    mock.timers.tick(15_000);

    await f.layers.replace("drums", "/same-donor");
    assert.equal(fetches.filter(url => url === "/same-donor").length, 1,
      "the renewed entry remains reusable after the original entry's expiry deadline");
    const activeSecondReplacement = f.sources[3];
    assert.equal(activeSecondReplacement.stopped, false);

    mock.timers.tick(15_000);
    await f.layers.replace("vocals", "/same-donor");
    assert.equal(fetches.filter(url => url === "/same-donor").length, 2,
      "the newer retained copy is prepared again after its own expiry");
    assert.equal(f.sources[4].stopped, false, "expiry and re-preparation do not stop the other channel");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("disposing a live layer owner releases retained donors and stops playback immediately", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.replace("vocals", "/retained-donor");
    await f.layers.replace("vocals", "/active-donor");
    mock.timers.tick(80);
    const activeSource = f.sources[1];
    const recent = (f.layers as unknown as { recent: Map<string, unknown> }).recent;
    assert.equal(recent.size, 1, "the replaced donor is retained before session close");
    assert.equal(activeSource.stopped, false);

    f.layers.dispose();

    assert.equal(recent.size, 0, "disposal releases retained donor buffers immediately");
    assert.equal(activeSource.stopped, true, "disposal stops the active playback source");
    mock.timers.tick(30_000);
    assert.equal(recent.size, 0, "advancing beyond the former expiry does not restore retained audio");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("disposal during a donor crossfade stops both the active and retiring layers", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.replace("vocals", "/first-donor");
    await f.layers.replace("vocals", "/crossfading-donor");
    const retiring = f.sources[0];
    const active = f.sources[1];
    const state = lifecycleState(f.layers);
    assert.equal(state.retired.size, 1, "the old source remains owned during the crossfade");
    assert.equal(retiring.stopped, false);
    assert.equal(active.stopped, false);

    f.layers.dispose();
    assert.equal(retiring.stopped, true, "session close stops the source whose fade timer was pending");
    assert.equal(active.stopped, true, "session close also stops the current donor");
    assert.equal(state.retired.size, 0);
    mock.timers.tick(80);
    assert.equal(retiring.stopped, true, "cleared fade timers cannot resurrect retired audio");
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("disposal aborts donor and compressed preloads, and ignored late downloads cannot be retained", async () => {
  const f = fixture();
  const requests = new Map<string, { signal: AbortSignal; resolve(response: Response): void }>();
  globalThis.fetch = (url, init) => new Promise<Response>(resolve => {
    requests.set(String(url), { signal: init?.signal as AbortSignal, resolve });
  });
  try {
    const replacement = f.layers.replace("vocals", "/pending-donor");
    const preload = f.layers.preloadAsset("/pending-prefetch");
    const rejectedPreload = assert.rejects(preload, { name: "AbortError" });
    assert.equal(requests.size, 2, "the live donor and the compressed preload both started");

    f.layers.dispose();
    assert.equal(requests.get("/pending-donor")?.signal.aborted, true,
      "closing the session aborts the active donor download");
    assert.equal(requests.get("/pending-prefetch")?.signal.aborted, true,
      "closing the session aborts the compressed preload");
    assert.equal(await replacement, false, "a closed session does not install the pending selection");

    requests.get("/pending-donor")!.resolve(response());
    requests.get("/pending-prefetch")!.resolve(response());
    await rejectedPreload;
    await Promise.resolve();
    await Promise.resolve();

    const state = lifecycleState(f.layers);
    assert.equal(state.layers.size, 0);
    assert.equal(state.pending.size, 0);
    assert.equal(state.prepared.size, 0);
    assert.equal(state.recent.size, 0);
    assert.equal(state.prefetchedAssets.size, 0, "late response bytes do not repopulate the prefetch cache");
    assert.equal(state.prefetchedAssetBytes, 0);
    assert.equal(f.sources.length, 0, "late donor bytes never become audible");

    assert.equal(await f.layers.replace("vocals", "/after-close"), false);
    await f.layers.preload("/after-close");
    await f.layers.preloadAsset("/after-close");
    assert.equal(requests.size, 2, "a disposed layer owner cannot start new network work");
  } finally { f.layers.dispose(); }
});

test("a closed transport cannot create graphs or start late replace and preload work", async () => {
  const gate = createStemTransportClosedGate();
  const graphs = new Map<string, object>();
  const requests: string[] = [];
  const ensureGraph = (id: string) => {
    if (gate.isClosed()) return null;
    const graph = {};
    graphs.set(id, graph);
    return graph;
  };
  const replace = (id: string, url: string) => gate.run(Promise.resolve(false), () => {
    ensureGraph(id);
    requests.push(url);
    return Promise.resolve(true);
  });
  const preload = (id: string, url: string) => gate.run(Promise.resolve(), () => {
    ensureGraph(id);
    requests.push(url);
    return Promise.resolve();
  });

  assert.ok(ensureGraph("vocals"));
  assert.equal(graphs.size, 1, "an open transport can own a channel graph");
  gate.close();
  graphs.clear();
  assert.equal(gate.isClosed(), true);
  assert.equal(await replace("vocals", "/late-donor"), false);
  await preload("drums", "/late-preload");
  assert.equal(ensureGraph("bass"), null);
  assert.equal(graphs.size, 0, "no graph becomes owned after teardown");
  assert.deepEqual(requests, [], "late callbacks do not start network work");
});

test("a decoder that finishes after disposal cannot install or retain its donor", async () => {
  const f = fixture();
  let releaseDecode!: (buffer: AudioBuffer) => void;
  let markDecodeStarted!: () => void;
  const decodeStarted = new Promise<void>(resolve => { markDecodeStarted = resolve; });
  f.context.decodeAudioData = () => {
    markDecodeStarted();
    return new Promise<AudioBuffer>(resolve => { releaseDecode = resolve; });
  };
  globalThis.fetch = async () => response();
  try {
    const replacement = f.layers.replace("vocals", "/late-decoder");
    await decodeStarted;
    f.layers.dispose();
    assert.equal(await replacement, false, "the session close settles the pending swap without waiting for decoding");

    releaseDecode({ duration: 3, length: 144_000, numberOfChannels: 2 } as AudioBuffer);
    await new Promise<void>(resolve => setImmediate(resolve));
    const state = lifecycleState(f.layers);
    assert.equal(f.sources.length, 0, "a decoder result arriving after close never starts playback");
    assert.equal(state.layers.size, 0);
    assert.equal(state.prepared.size, 0);
    assert.equal(state.recent.size, 0);
  } finally { f.layers.dispose(); }
});

test("disposal aborts pending tempo preparation when the worker honors its signal", async () => {
  let signal: AbortSignal | undefined;
  let markStarted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const f = fixture((_context, _buffer, _ratio, abortSignal) => new Promise<AudioBuffer>((_resolve, reject) => {
    signal = abortSignal;
    markStarted();
    abortSignal.addEventListener("abort", () => reject(new DOMException("Cancelled.", "AbortError")), { once: true });
  }));
  globalThis.fetch = async () => response();
  try {
    const replacement = f.layers.replace("vocals", "/tempo-worker", 0.8);
    await started;
    f.layers.dispose();
    assert.equal(signal?.aborted, true, "session disposal reaches the tempo worker's cancellation signal");
    assert.equal(await replacement, false);
    assert.equal(f.sources.length, 0);
    assert.equal(lifecycleState(f.layers).layers.size, 0);
  } finally { f.layers.dispose(); }
});

test("an uncancellable late tempo result cannot repopulate the prepared cache", async () => {
  let releaseStretch!: (buffer: AudioBuffer) => void;
  let signal: AbortSignal | undefined;
  let markStarted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const f = fixture((_context, _buffer, _ratio, abortSignal) => {
    signal = abortSignal;
    markStarted();
    return new Promise<AudioBuffer>(resolve => { releaseStretch = resolve; });
  });
  globalThis.fetch = async () => response();
  try {
    const warmup = f.layers.preload("/late-tempo", 0.8);
    const rejectedWarmup = assert.rejects(warmup, { name: "AbortError" });
    await started;
    f.layers.dispose();
    assert.equal(signal?.aborted, true, "disposal signals cancellation even to a worker that cannot stop immediately");
    releaseStretch({ duration: 6, length: 288_000, numberOfChannels: 2 } as AudioBuffer);
    await rejectedWarmup;
    const state = lifecycleState(f.layers);
    assert.equal(state.prepared.size, 0);
    assert.equal(state.recent.size, 0, "a late tempo result is not promoted to retained audio");
    assert.equal(state.layers.size, 0);
  } finally { f.layers.dispose(); }
});

test("a late worklet-module completion cannot start a donor after session disposal", async () => {
  const f = fixture();
  const globals = globalThis as unknown as { AudioWorkletNode?: unknown };
  const originalAudioWorkletNode = globals.AudioWorkletNode;
  let workletNodeCount = 0;
  globals.AudioWorkletNode = class {
    readonly port = {
      onmessage: null as ((event: MessageEvent<{ type?: string }>) => void) | null,
      postMessage: (message: { type?: string }) => {
        if (message.type === "load") {
          queueMicrotask(() => this.port.onmessage?.({ data: { type: "ready" } } as MessageEvent<{ type?: string }>));
        }
      },
      close() {},
    };
    constructor() { workletNodeCount += 1; }
    connect(_destination: unknown) {}
    disconnect() {}
  };
  let releaseModule!: () => void;
  let markModuleStarted!: () => void;
  const moduleStarted = new Promise<void>(resolve => { markModuleStarted = resolve; });
  (f.context as unknown as { audioWorklet: { addModule(url: string): Promise<void> } }).audioWorklet = {
    addModule: async () => {
      markModuleStarted();
      await new Promise<void>(resolve => { releaseModule = resolve; });
    },
  };
  await f.layers.setPitchPreserving(true);
  globalThis.fetch = async () => response();
  try {
    const replacement = f.layers.replace("vocals", "/late-worklet");
    await moduleStarted;
    f.layers.dispose();
    releaseModule();
    assert.equal(await replacement, false);
    assert.equal(f.sources.length, 0);
    assert.equal(workletNodeCount, 0, "the completed module load cannot create a processor after disposal");
    assert.equal(lifecycleState(f.layers).layers.size, 0);
  } finally {
    f.layers.dispose();
    if (originalAudioWorkletNode === undefined) delete globals.AudioWorkletNode;
    else globals.AudioWorkletNode = originalAudioWorkletNode;
  }
});

test("disposal during pitch-lock migration releases the worklet when it becomes ready", async () => {
  const workletBuffer = {
    duration: 3,
    length: 144_000,
    numberOfChannels: 2,
    getChannelData: () => new Float32Array(144_000).fill(0.1),
  } as unknown as AudioBuffer;
  const f = fixture(undefined, undefined, workletBuffer);
  const globals = globalThis as unknown as { AudioWorkletNode?: unknown };
  const originalAudioWorkletNode = globals.AudioWorkletNode;
  const messages: string[] = [];
  let workletPortClosed = false;
  let releaseReady!: () => void;
  let markLoadStarted!: () => void;
  let markPlaying!: () => void;
  const loadStarted = new Promise<void>(resolve => { markLoadStarted = resolve; });
  const playingStarted = new Promise<void>(resolve => { markPlaying = resolve; });
  (f.context as unknown as { audioWorklet: { addModule(url: string): Promise<void> } }).audioWorklet = {
    addModule: async () => undefined,
  };
  globals.AudioWorkletNode = class {
    readonly port = {
      onmessage: null as ((event: MessageEvent<{ type?: string }>) => void) | null,
      postMessage: (message: { type?: string }) => {
        messages.push(message.type ?? "");
        if (message.type === "play") markPlaying();
        if (message.type === "load") {
          markLoadStarted();
          releaseReady = () => this.port.onmessage?.({ data: { type: "ready" } } as MessageEvent<{ type?: string }>);
        }
      },
      close: () => { workletPortClosed = true; },
    };
    connect(_destination: unknown) {}
    disconnect() {}
  };
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/before-migration");
    const activeSource = f.sources[0];
    const migration = f.layers.setPitchPreserving(true);
    await loadStarted;
    releaseReady();
    await playingStarted;
    f.layers.dispose();
    assert.equal(activeSource.stopped, true, "closing the session stops its original live layer");
    await migration;
    assert.equal(messages.includes("dispose"), true, "the late worklet is disposed rather than installed");
    assert.equal(workletPortClosed, true);
    assert.equal(lifecycleState(f.layers).layers.size, 0);
  } finally {
    f.layers.dispose();
    if (originalAudioWorkletNode === undefined) delete globals.AudioWorkletNode;
    else globals.AudioWorkletNode = originalAudioWorkletNode;
  }
});

test("an over-budget pitch-lock request leaves all four live donors audible", async () => {
  const donorIds = ["vocals", "drums", "bass", "other"];
  const fourMinuteStereoBuffer = {
    duration: 240,
    length: 48_000 * 240,
    numberOfChannels: 2,
    sampleRate: 48_000,
  };
  const f = fixture(undefined, undefined, fourMinuteStereoBuffer, donorIds);
  globalThis.fetch = async () => response();
  try {
    for (const id of donorIds) await f.layers.replace(id, `/over-budget-${id}`);
    const originalSources = [...f.sources];
    assert.equal(originalSources.length, donorIds.length);
    assert.ok(originalSources.every(source => !source.stopped && source.buffer === fourMinuteStereoBuffer));

    await assert.rejects(f.layers.setPitchPreserving(true), error => {
      assert.equal((error as Error).name, "LiveStemPitchMemoryBudgetError");
      assert.match((error as Error).message, /above the 512 MiB session limit/);
      assert.match((error as Error).message, /current mix is unchanged/);
      return true;
    });

    assert.ok(
      originalSources.every(source => !source.stopped && source.buffer === fourMinuteStereoBuffer),
      "the existing audio-buffer sources stay active and retain their audio",
    );
    assert.equal(
      (f.context as unknown as { audioWorklet?: unknown }).audioWorklet,
      undefined,
      "the budget rejection happens before worklet migration begins",
    );
    assert.ok(
      6 * 240 * 48_000 * 2 * Float32Array.BYTES_PER_ELEMENT
        > LIVE_STEM_PITCH_LOCK_SESSION_BUDGET_BYTES,
      "four four-minute stereo donors plus migration overlap exceed the configured cap",
    );
  } finally {
    f.layers.dispose();
  }
});

test("a live pitch-locked session rejects a donor that would exceed its aggregate cap", async () => {
  const f = fixture(undefined, undefined, {
    duration: 600,
    length: 48_000 * 600,
    numberOfChannels: 2,
    sampleRate: 48_000,
  });
  globalThis.fetch = async () => response();
  try {
    await f.layers.setPitchPreserving(true);
    await assert.rejects(f.layers.replace("vocals", "/too-large-for-pitch-lock"), error => {
      assert.equal((error as Error).name, "LiveStemPitchMemoryBudgetError");
      assert.match((error as Error).message, /above the 512 MiB session limit/);
      return true;
    });
    assert.equal(f.sources.length, 0, "an over-budget donor never replaces the active original audio");
    assert.equal(f.channel.inputGain.gain.value, 1, "the current original mix remains unmuted");
  } finally {
    f.layers.dispose();
  }
});

test("both decks sharing a session audio context share one pitch-lock memory cap", async () => {
  const donorIds = ["vocals", "drums", "bass", "other"];
  const threeMinuteStereoBuffer = {
    duration: 180,
    length: 48_000 * 180,
    numberOfChannels: 2,
    sampleRate: 48_000,
  };
  const f = fixture(undefined, undefined, threeMinuteStereoBuffer, donorIds);
  const nextDeck = new LiveStemLayers(
    () => f.context as unknown as AudioContext,
    id => (f.channels.get(id) ?? null) as unknown as ReturnType<ConstructorParameters<typeof LiveStemLayers>[1]>,
    undefined,
    undefined,
    "/test/live-stem-worklet.js",
  );
  globalThis.fetch = async () => response();
  try {
    for (const id of donorIds) {
      await f.layers.replace(id, `/current-${id}`);
      await nextDeck.replace(id, `/next-${id}`);
    }
    const originalSources = [...f.sources];
    assert.equal(originalSources.length, donorIds.length * 2);

    await assert.rejects(f.layers.setPitchPreserving(true), error => {
      assert.equal((error as Error).name, "LiveStemPitchMemoryBudgetError");
      assert.match((error as Error).message, /above the 512 MiB session limit/);
      return true;
    });

    assert.ok(
      originalSources.every(source => !source.stopped && source.buffer === threeMinuteStereoBuffer),
      "the current and next deck layers remain audible when their combined donors exceed the cap",
    );
  } finally {
    f.layers.dispose();
    nextDeck.dispose();
  }
});

test("expiration releases byte accounting so later donors within budget remain reusable", async () => {
  const decodedBuffers = [
    { duration: 4_194_304 / 48_000, length: 4_194_304, numberOfChannels: 2 }, // 32 MiB
    { duration: 5_242_880 / 48_000, length: 5_242_880, numberOfChannels: 2 }, // 40 MiB
    { duration: 3_145_728 / 48_000, length: 3_145_728, numberOfChannels: 2 }, // 24 MiB
    { duration: 1 / 48_000, length: 1, numberOfChannels: 1 },
  ];
  const f = fixture(undefined, undefined, () => decodedBuffers.shift() ?? {
    duration: 1 / 48_000,
    length: 1,
    numberOfChannels: 1,
  });
  const fetches: string[] = [];
  globalThis.fetch = async url => {
    fetches.push(String(url));
    return response();
  };
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await f.layers.replace("vocals", "/expiring-32-mib");
    await f.layers.replace("vocals", "/retained-40-mib");
    mock.timers.tick(30_000);

    await f.layers.replace("vocals", "/later-24-mib");
    await f.layers.replace("vocals", "/small-donor");
    await f.layers.replace("vocals", "/retained-40-mib");

    assert.equal(
      fetches.filter(url => url === "/retained-40-mib").length,
      1,
      "the 40 MiB donor remains reusable beside the 24 MiB donor after the expired 32 MiB is released",
    );
  } finally {
    f.layers.dispose();
    mock.timers.reset();
  }
});

test("recent-cache pressure across stem channels preserves playback and each channel's retained donor", async () => {
  const f = fixture(undefined, undefined, undefined, ["vocals", "drums"]);
  const fetches: string[] = [];
  globalThis.fetch = async (url) => {
    fetches.push(String(url));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/vocal-a");
    await f.layers.replace("drums", "/drum-a");
    await f.layers.replace("vocals", "/vocal-b");
    await f.layers.replace("drums", "/drum-b");
    await f.layers.replace("vocals", "/vocal-c");
    await f.layers.replace("drums", "/drum-c");

    const activeVocals = f.sources[4];
    const activeDrums = f.sources[5];
    assert.equal(activeVocals.stopped, false);
    assert.equal(activeDrums.stopped, false, "vocal cache pressure cannot stop the active drum layer");

    await f.layers.replace("vocals", "/vocal-a");
    assert.equal(fetches.filter(url => url === "/vocal-a").length, 2, "the oldest donor was evicted and must be prepared again");
    const drumsAfterVocalSwap = f.sources[5];
    assert.equal(drumsAfterVocalSwap.stopped, false, "reloading an evicted vocal donor leaves drums playing");

    const fetchCountBeforeVocalReturn = fetches.length;
    await f.layers.replace("vocals", "/vocal-c");
    assert.equal(fetches.length, fetchCountBeforeVocalReturn, "vocals can return to their own retained recent donor");
    const activeVocalsAfterReturn = f.sources.at(-1)!;
    assert.equal(activeVocalsAfterReturn.stopped, false);
    assert.equal(drumsAfterVocalSwap.stopped, false, "the vocal return does not interrupt drums");

    await f.layers.replace("drums", "/drum-d");
    await f.layers.replace("drums", "/drum-e");
    const fetchCountBeforeDrumReturn = fetches.length;
    await f.layers.replace("drums", "/drum-d");
    assert.equal(fetches.length, fetchCountBeforeDrumReturn, "drums can return to their own retained recent donor");
    assert.equal(f.sources.at(-1)!.stopped, false);
    assert.equal(activeVocalsAfterReturn.stopped, false, "drum swaps and cache eviction leave vocals playing");
  } finally { f.layers.dispose(); }
});

test("a donor larger than the recent-cache budget is not retained or interrupted", async () => {
  const f = fixture(undefined, undefined, {
    duration: 8_500_000 / 48_000,
    length: 8_500_000,
    numberOfChannels: 2,
  });
  const fetches: string[] = [];
  globalThis.fetch = async (url) => {
    fetches.push(String(url));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/oversized");
    await f.layers.replace("vocals", "/other");
    const activeDonor = f.sources[1];

    await f.layers.replace("vocals", "/oversized");

    assert.deepEqual(fetches, ["/oversized", "/other", "/oversized"]);
    assert.equal(activeDonor.stopped, false, "skipping an oversized cached copy does not stop active playback");
    assert.equal(f.sources[2].stopped, false);
  } finally { f.layers.dispose(); }
});

test("an expanded tempo-matched output is sized by its samples and does not stop the active replacement", async () => {
  const outputSamples = 8_500_000;
  const f = fixture(async (_context, input) => {
    assert.equal(input.length, 144_000, "the decoded input is much smaller than the tempo output");
    return {
      duration: outputSamples / 48_000,
      length: outputSamples,
      numberOfChannels: 2,
    } as AudioBuffer;
  }, undefined, {
    duration: 3,
    length: 144_000,
    numberOfChannels: 2,
  });
  const fetches: string[] = [];
  globalThis.fetch = async url => {
    fetches.push(String(url));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/expanded", 0.8);
    await f.layers.replace("vocals", "/replacement");
    const activeReplacement = f.sources[1];

    await f.layers.replace("vocals", "/expanded", 0.8);

    assert.deepEqual(fetches, ["/expanded", "/replacement", "/expanded"],
      "the 8.5-million-sample stereo output exceeds the 64 MiB cache and must be prepared again");
    assert.equal(activeReplacement.stopped, false,
      "skipping the oversized tempo-matched cache entry does not stop active playback");
    assert.equal(f.sources[2].stopped, false, "the new tempo-matched replacement starts playing");
  } finally { f.layers.dispose(); }
});

test("the aggregate recent-cache budget counts samples across every channel", async () => {
  const decodedBuffers = [
    { duration: 9_000_000 / 48_000, length: 9_000_000, numberOfChannels: 1 },
    { duration: 4_500_000 / 48_000, length: 4_500_000, numberOfChannels: 2 },
    { duration: 1_000 / 48_000, length: 1_000, numberOfChannels: 1 },
    { duration: 9_000_000 / 48_000, length: 9_000_000, numberOfChannels: 1 },
  ];
  const f = fixture(undefined, undefined, () => decodedBuffers.shift() ?? {
    duration: 1_000 / 48_000,
    length: 1_000,
    numberOfChannels: 1,
  });
  const fetches: string[] = [];
  globalThis.fetch = async (url) => {
    fetches.push(String(url));
    return response();
  };
  try {
    await f.layers.replace("vocals", "/mono");
    await f.layers.replace("vocals", "/stereo");
    await f.layers.replace("vocals", "/small");

    const activeDonor = f.sources[2];
    await f.layers.replace("vocals", "/mono");

    assert.deepEqual(fetches, ["/mono", "/stereo", "/small", "/mono"]);
    assert.equal(activeDonor.stopped, false, "eviction of retained buffers leaves live playback running");
  } finally { f.layers.dispose(); }
});

test("Original crossfades back and releases donor playback", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  try {
    await f.layers.replace("vocals", "/donor");
    await f.layers.replace("vocals", null);
    assert.equal(f.channel.inputGain.gain.value, 1);
    const originalFadeBack = f.channel.inputGain.automation.filter(event => event.type === "ramp").at(-1);
    const donorFadeOut = f.gains[2].automation.filter(event => event.type === "ramp").at(-1);
    assert.deepEqual(originalFadeBack, { type: "ramp", value: 1, time: 5.04 });
    assert.deepEqual(donorFadeOut, { type: "ramp", value: 0, time: 5.04 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(f.sources[0].stopped, true);
    f.layers.sync(["vocals"]);
    assert.equal(f.sources.length, 1, "restoring Original must not restart a donor");
  } finally { f.layers.dispose(); }
});

test("buildLiveStemBeatTimeMap creates a monotonic outlier-guarded beat map and falls back when grids are sparse", () => {
  const sr = 44_100;
  const donorFrames = sr * 12;
  const ratio = 110 / 126;
  const donorGrid = Array.from({ length: 20 }, (_, i) => i * (60_000 / 110) + (i % 3) * 8);
  const recipientGrid = Array.from({ length: 20 }, (_, i) => i * (60_000 / 126) - (i % 2) * 5);

  const map = buildLiveStemBeatTimeMap({
    donorBeatGridMs: donorGrid,
    recipientBeatGridMs: recipientGrid,
    donorFrames,
    sampleRate: sr,
    nominalRatio: ratio,
  });
  assert.ok(map && map.length >= 10, "valid grids produce multi-beat interior anchors");
  assert.deepEqual(map![0], { outputFrame: 0, inputFrame: 0 });
  assert.deepEqual(map![map!.length - 1], { outputFrame: Math.round(donorFrames * ratio), inputFrame: donorFrames });
  for (let i = 1; i < map!.length; i += 1) {
    assert.ok(map![i]!.inputFrame > map![i - 1]!.inputFrame, "inputFrame strictly increases");
    assert.ok(map![i]!.outputFrame > map![i - 1]!.outputFrame, "outputFrame strictly increases");
  }

  assert.equal(
    buildLiveStemBeatTimeMap({
      donorBeatGridMs: [0, 500, 1000],
      recipientBeatGridMs: [0, 500, 1000],
      donorFrames,
      sampleRate: sr,
      nominalRatio: ratio,
    }),
    null,
    "grids with fewer than 4 beats fall back to constant ratio",
  );
});

test("LiveStemLayers.replace forwards a beat-locked timeMap to the tempo stretcher when both beat grids are reliable", async () => {
  let receivedTimeMap: readonly { outputFrame: number; inputFrame: number }[] | undefined;
  const stretch = async (
    _ctx: AudioContext,
    buffer: AudioBuffer,
    ratio: number,
    _signal: AbortSignal,
    timeMap?: readonly { outputFrame: number; inputFrame: number }[],
  ) => {
    receivedTimeMap = timeMap;
    return {
      ...buffer,
      duration: buffer.duration * ratio,
      length: Math.round(buffer.length * ratio),
    } as AudioBuffer;
  };
  const decoded = { duration: 12, length: 44_100 * 12, numberOfChannels: 2, sampleRate: 44_100 };
  const f = fixture(stretch as unknown as ConstructorParameters<typeof LiveStemLayers>[2], undefined, decoded);
  globalThis.fetch = async () => response();
  try {
    const donorGrid = Array.from({ length: 16 }, (_, i) => i * (60_000 / 110));
    const recipientGrid = Array.from({ length: 16 }, (_, i) => i * (60_000 / 126));
    await f.layers.replace("vocals", "/donor-beat-mapped", 110 / 126, 0, 0, 0, {
      donorBeatGridMs: donorGrid,
      recipientBeatGridMs: recipientGrid,
    });
    assert.ok(receivedTimeMap && receivedTimeMap.length >= 10, "beat-mapped timeMap is passed into stretchBuffer");
  } finally {
    f.layers.dispose();
  }
});

test("fitted bass reuses the combined pitch and tempo preparation without shifting its playback cue", async () => {
  const ratios: number[] = [];
  const timings: Array<{ reusedPreparedBuffer: boolean }> = [];
  const tempo = 0.92, shift = 3, sampleRate = 48_000, frames = 144_000;
  const f = fixture(async (_ctx, input, ratio, _signal, _map, fittedBass) => {
    assert.equal(fittedBass, true);
    ratios.push(ratio);
    const length = Math.round(input.length * ratio);
    return { ...input, length, duration: length / sampleRate } as AudioBuffer;
  }, timing => timings.push(timing), {
    duration: frames / sampleRate, length: frames, sampleRate, numberOfChannels: 2,
  });
  const original = Object.getOwnPropertyDescriptor(globalThis, "OfflineAudioContext");
  class FakeOfflineContext {
    readonly destination = {};
    constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {}
    createBufferSource() { return { buffer: null, playbackRate: { value: 1 }, connect() {}, start() {} }; }
    async startRendering() {
      return { length: this.length, duration: this.length / this.sampleRate, numberOfChannels: this.numberOfChannels, sampleRate: this.sampleRate };
    }
  }
  Object.defineProperty(globalThis, "OfflineAudioContext", { configurable: true, value: FakeOfflineContext });
  let requests = 0;
  globalThis.fetch = async () => { requests++; return response(); };
  try {
    const expectedRatio = tempo * 2 ** (shift / 12);
    await f.layers.preload("/bass", fittedBassPreparationRatio(tempo, shift), undefined, true);
    assert.equal(f.sources.length, 0, "preload stays silent");
    await f.layers.replace("vocals", "/bass", tempo, undefined, 0.25, shift, { fitBassPitch: true });
    assert.equal(requests, 1);
    assert.equal(f.decodeCount, 1);
    assert.deepEqual(ratios, [expectedRatio]);
    assert.equal(timings[0]?.reusedPreparedBuffer, true);
    assert.ok(Math.abs(f.sources[0]!.buffer!.length - frames * tempo) <= 1);
    const outputDuration = f.sources[0]!.buffer!.duration;
    assert.ok(Math.abs(f.sources[0]!.offset - ((f.media.currentTime + 0.25) % outputDuration)) < 1e-9);
    f.context.currentTime = 20;
    await f.layers.replace("vocals", null);
    assert.deepEqual(f.channel.inputGain.automation.slice(-2), [
      { type: "set", time: 20, value: 0 },
      { type: "ramp", time: 20.04, value: 1 },
    ], "Restore starts at zero after a long hold");
  } finally {
    f.layers.dispose();
    if (original) Object.defineProperty(globalThis, "OfflineAudioContext", original);
    else Reflect.deleteProperty(globalThis, "OfflineAudioContext");
  }
});

test("measured drum rests follow the lead playhead without hiding quieter active beats", async () => {
  const f = fixture(undefined, undefined, undefined, ["vocals", "drums"]);
  globalThis.fetch = mock.fn(async () => response()) as unknown as typeof fetch;
  const drumMedia = f.channels.get("drums")!.source.mediaElement;
  await f.layers.replace("drums", "/donor-drums", 1, undefined, 0, 0, {
    preserveRecipientDrumRests: true,
    recipientDrumRests: [{ startMs: 8000, endMs: 9500 }],
  });
  const gate = f.gains.at(-1)!;
  drumMedia.currentTime = 8.4;
  f.layers.updateRecipientDrumRests();
  assert.equal(gate.gain.value, 0);
  drumMedia.currentTime = 9.5;
  f.layers.updateRecipientDrumRests();
  assert.equal(gate.gain.value, 1, "a measured rest ends at its own boundary, not an amplitude threshold");
  drumMedia.currentTime = 8.9;
  f.layers.updateRecipientDrumRests();
  assert.equal(gate.gain.value, 0, "seeking reevaluates the exact lead timeline");
  await f.layers.replace("drums", "/donor-drums", 1, undefined, 0, 0, {
    preserveRecipientDrumRests: true, recipientDrumRests: [],
  });
  f.layers.updateRecipientDrumRests();
  assert.equal(gate.gain.value, 1, "refreshed evidence updates the gate without swapping the stem again");
  f.layers.dispose();
});

// Mock-clock integration of the live layer's saved-passage seek with the real CorrectionBankGate. The correction
// AudioParam records automation exactly as the transport would drive it. It is NOT browser or real WebAudio evidence.
function gateParam() {
  const events: Array<{ type: "set" | "ramp"; value: number; time: number }> = [];
  const param = {
    value: 1,
    events,
    cancelAndHoldAtTime(time: number) {
      const held = levelAt(events, time);
      for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].time >= time) events.splice(i, 1);
      events.push({ type: "set", value: held, time });
    },
    cancelScheduledValues(time: number) {
      for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].time >= time) events.splice(i, 1);
    },
    setValueAtTime(value: number, time: number) { param.value = value; events.push({ type: "set", value, time }); },
    linearRampToValueAtTime(value: number, time: number) { param.value = value; events.push({ type: "ramp", value, time }); },
  };
  return param;
}

function levelAt(events: ReadonlyArray<{ type: "set" | "ramp"; value: number; time: number }>, t: number): number {
  let time = -Infinity;
  let value = 1;
  for (const e of events) {
    if (e.type === "set") {
      if (e.time > t) return value;
      time = e.time;
      value = e.value;
    } else {
      if (e.time >= t) {
        if (e.time === time) return e.value;
        return value + (e.value - value) * Math.min(1, Math.max(0, (t - time) / (e.time - time)));
      }
      time = e.time;
      value = e.value;
    }
  }
  return value;
}

test("mock-clock: saved-passage seek backward (playing and paused) and forward again keeps the correction true to the native", async () => {
  const f = fixture();
  globalThis.fetch = async () => response();
  const correction = gateParam();
  const gate = new CorrectionBankGate(correction, ["vocals"], correctionBankKey({ correctionAssetId: "mix", nativeAssetIds: ["vocals"] }));
  f.layers.nativeGainObserver = event => gate.apply(event);
  try {
    // The cue (4 s) has passed and the layer is installed playing: the native is removed at 10.
    f.context.currentTime = 10;
    f.media.currentTime = 7;
    await f.layers.replace("vocals", "/saved", 1, undefined, 0, 0, { savedPassageStartSeconds: 4, fittedGain: 1 });
    assert.equal(levelAt(correction.events, 10.5), 0, "removed while the donor plays");

    // Seek backward to 1 s while playing: the native is restored at 15, and its removal is scheduled for the cue at 19.
    f.context.currentTime = 15;
    f.media.currentTime = 1;
    f.layers.sync(["vocals"]);
    assert.equal(levelAt(correction.events, 15.5), 1, "the restored native makes the correction present again");
    assert.equal(levelAt(correction.events, 17), 1, "no early mute before the future cue");
    assert.equal(levelAt(correction.events, 19 + 0.04), 0, "muted once the scheduled removal ramp runs");

    // Pause during the wait at 20: the native holds at full, so the correction stays present.
    f.context.currentTime = 20;
    f.media.paused = true;
    f.layers.sync(["vocals"]);
    assert.equal(levelAt(correction.events, 21), 1, "paused before the cue: the native is full and the correction present");

    // Resume at 22 with the cue still ahead: the removal is re-planned for 25.
    f.context.currentTime = 22;
    f.media.paused = false;
    f.layers.sync(["vocals"]);
    assert.equal(levelAt(correction.events, 23), 1);
    assert.equal(levelAt(correction.events, 25 + 0.04), 0);

    // Forward past the cue at 26: the removal takes effect now and the correction stays muted with no residual.
    f.context.currentTime = 26;
    f.media.currentTime = 6;
    f.layers.sync(["vocals"]);
    assert.equal(levelAt(correction.events, 26.5), 0);
    assert.equal(levelAt(correction.events, 40), 0, "no residual after the removal");
  } finally {
    f.layers.dispose();
  }
});
