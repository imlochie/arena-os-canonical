import {validOrdinaryRecoveryBank,recoveryBindingKey,type OrdinaryRecoveryBank} from "./native-poisoned-bank-recovery";
import { openPcm16WavRangeReader, type Pcm16WavRangeReader } from "./pcm16-wav-range-reader";

/** Frame-bounded native playback for eligible, verified correction banks.
 * Every lane shares one exact PCM frame cursor, context origin and deadline.
 * Never skip a late native lane: stop the entire bank at the shared playhead. */
export type NativePcmLane = { id: string; url: string; input: AudioNode };
export type NativePcmClockStart = { contextTime: number; startFrame: number; totalFrames: number; sampleRate: number };
type PreparedWindow = { startFrame: number; frameCount: number; source: AudioBufferSourceNode };
const SOURCE_RATE = 44100;
const WINDOW_FRAMES = SOURCE_RATE * 2;
const LOOKAHEAD_FRAMES = WINDOW_FRAMES * 2;
const START_LEAD = .08;
function cancelled() { return new DOMException("Native PCM bank was superseded.", "AbortError"); }

export class NativePcmBankClock {
  private generation = 0;
  private controller: AbortController | null = null;
  private readers: Pcm16WavRangeReader[] = [];
  private lanes: NativePcmLane[] = [];
  private sources = new Set<AudioBufferSourceNode>();
  private splitter: ChannelSplitterNode | null = null;
  private mergers: ChannelMergerNode[] = [];
  private origin: NativePcmClockStart | null = null;
  private nextFrame = 0;
  private heldFrame = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private preparing = false;
  constructor(private readonly audio: AudioContext, private readonly onFault: (error: unknown, frame: number) => void, private readonly onEnd: () => void, private readonly fetcher: typeof fetch = fetch) {}

  get active() { return this.origin !== null; }
  get contextStartTime() { return this.origin?.contextTime ?? null; }
  get totalFrames() { return this.origin?.totalFrames ?? null; }
  positionAtContextTime(time: number): number {
    const origin = this.origin;
    if (!origin) return this.heldFrame / SOURCE_RATE;
    return Math.min(origin.totalFrames / SOURCE_RATE, origin.startFrame / SOURCE_RATE + Math.max(0, time - origin.contextTime));
  }
  contextTimeAtPosition(seconds: number): number | null {
    const origin = this.origin;
    if (!origin || !Number.isFinite(seconds) || seconds < this.positionSeconds() || seconds > origin.totalFrames / SOURCE_RATE) return null;
    return origin.contextTime + seconds - origin.startFrame / SOURCE_RATE;
  }
  get scheduledSourceCount() { return this.sources.size; }
  get scheduledThroughFrame() { return this.nextFrame; }
  currentFrame() {
    const start = this.origin;
    return start ? Math.min(this.nextFrame, start.totalFrames, start.startFrame + Math.max(0, Math.floor((this.audio.currentTime - start.contextTime) * start.sampleRate))) : this.heldFrame;
  }
  positionSeconds() { return this.currentFrame() / SOURCE_RATE; }

  stop() {
    const frame = this.currentFrame();
    this.heldFrame = frame;
    this.generation++;
    this.controller?.abort();
    this.controller = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.origin = null;
    this.preparing = false;
    for (const source of [...this.sources]) {
      try { source.stop(); } catch { /* not started or already ended */ }
      this.release(source);
    }
    this.splitter?.disconnect();
    this.splitter = null;
    for (const merger of this.mergers) merger.disconnect();
    this.mergers = [];
    this.readers = [];
    this.lanes = [];
    this.nextFrame = frame;
    return frame;
  }
  private release(source: AudioBufferSourceNode) {
    this.sources.delete(source);
    source.onended = null;
    source.disconnect();
    try { source.buffer = null; } catch { /* already started; disconnect releases graph */ }
  }
  private requireGeneration(generation: number) {
    if (generation !== this.generation || this.controller?.signal.aborted) throw cancelled();
    return this.controller!.signal;
  }

  private async prepareWindow(startFrame: number, frameCount: number, generation: number): Promise<PreparedWindow> {
    const signal = this.requireGeneration(generation);
    const readers = [...this.readers];
    const blocks = await Promise.all(readers.map(reader => reader.readFrames({ startFrame, frameCount }, { signal })));
    this.requireGeneration(generation);
    // One multichannel buffer source for the entire native bank. All role
    // pairs occupy discrete channels, then are split into their stereo inputs.
    // A single source.start() makes an inter-lane partial dispatch impossible.
    const buffer = this.audio.createBuffer(blocks.length * 2, frameCount, SOURCE_RATE);
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i]!;
      if (block.startFrame !== startFrame || block.frameCount !== frameCount || block.channels !== 2 || block.sampleRate !== SOURCE_RATE) throw new Error("Native PCM window geometry changed.");
      for (let channel = 0; channel < 2; channel++) buffer.getChannelData(i * 2 + channel).set(block.planes[channel]!);
    }
    const source = this.audio.createBufferSource();
    this.sources.add(source);
    try {
      source.buffer = buffer;
      source.connect(this.splitter!);
      source.onended = () => this.release(source);
      return { startFrame, frameCount, source };
    } catch (error) {
      this.release(source);
      throw error;
    }
  }
  private schedule(window: PreparedWindow, origin: NativePcmClockStart, generation: number) {
    this.requireGeneration(generation);
    const at = origin.contextTime + (window.startFrame - origin.startFrame) / SOURCE_RATE;
    if (this.audio.currentTime + .035 >= at) throw new Error("A native PCM window missed the shared audio-clock deadline.");
    window.source.start(at);
    this.nextFrame = window.startFrame + window.frameCount;
  }

  async start(lanes: readonly NativePcmLane[], positionSeconds: number,ordinaryRecovery?:OrdinaryRecoveryBank): Promise<NativePcmClockStart> {
    this.stop();
    const generation = this.generation;
    this.controller = new AbortController();
    const controller = this.controller;
    const deadline = setTimeout(() => controller.abort(), 10_000);
    try {
      if ((ordinaryRecovery ? !validOrdinaryRecoveryBank(ordinaryRecovery)||JSON.stringify(lanes.map(l=>l.id).sort())!==JSON.stringify(ordinaryRecovery.stems.map(b=>b.id).sort()) : ![5,7].includes(lanes.length)) || new Set(lanes.map(lane => lane.id)).size !== lanes.length || new Set(lanes.map(lane => lane.url)).size !== lanes.length
        || lanes.some(lane => lane.input.context !== this.audio)) throw new Error("A complete distinct native PCM bank is required.");
      if (!Number.isFinite(positionSeconds) || positionSeconds < 0 || this.audio.state !== "running") throw new Error("Native PCM playback needs a running audio context and valid position.");
      this.lanes = [...lanes];
      const readers = await Promise.all(lanes.map(lane => {
        const binding=ordinaryRecovery?.stems.find(b=>b.id===lane.id);
        if(ordinaryRecovery&&(!binding||lane.url!=="/api/assets/"+encodeURIComponent(binding.id)))throw new Error("Native recovery asset identity changed.");
        const key=binding?recoveryBindingKey(binding):undefined;
        return openPcm16WavRangeReader(key?lane.url+"?nativeRecovery="+encodeURIComponent(key):lane.url,{fetch:this.fetcher,signal:this.requireGeneration(generation),nativeRecoveryBinding:key});
      }));
      this.requireGeneration(generation);
      const frames = readers[0]!.header.dataBytes / readers[0]!.header.blockAlign;
      if (!Number.isSafeInteger(frames) || frames <= 0 || ordinaryRecovery&&frames!==ordinaryRecovery.stems[0]!.frames || readers.some(({header:h}) => h.sampleRate !== SOURCE_RATE || h.channels !== 2 || h.blockAlign !== 4 || h.dataBytes / h.blockAlign !== frames)) throw new Error("Native PCM bank frame geometry disagrees.");
      this.readers = readers;
      const splitter = this.audio.createChannelSplitter(lanes.length * 2);
      this.splitter = splitter;
      for (let i = 0; i < lanes.length; i++) {
        const merger = this.audio.createChannelMerger(2);
        this.mergers.push(merger);
        splitter.connect(merger, i * 2, 0);
        splitter.connect(merger, i * 2 + 1, 1);
        merger.connect(lanes[i]!.input);
      }
      const startFrame = Math.min(frames - 1, Math.round(positionSeconds * SOURCE_RATE));
      this.heldFrame = startFrame;
      const first = await this.prepareWindow(startFrame, Math.min(WINDOW_FRAMES, frames - startFrame), generation);
      let second: PreparedWindow | null = null;
      const next = startFrame + first.frameCount;
      if (next < frames) second = await this.prepareWindow(next, Math.min(WINDOW_FRAMES, frames - next), generation);
      this.requireGeneration(generation);
      // The initial graph of every lane and both lookahead windows already exists.
      const origin = { contextTime: this.audio.currentTime + START_LEAD, startFrame, totalFrames: frames, sampleRate: SOURCE_RATE };
      this.nextFrame = startFrame;
      this.origin = origin;
      this.schedule(first, origin, generation);
      if (second) this.schedule(second, origin, generation);
      this.timer = setInterval(() => this.tick(generation), 80);
      return origin;
    } catch (error) {
      if (generation === this.generation) this.stop();
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }
  private tick(generation: number) {
    const origin = this.origin;
    if (!origin || generation !== this.generation) return;
    const frame = this.currentFrame();
    if (frame >= origin.totalFrames) { this.stop(); this.onEnd(); return; }
    if (frame >= this.nextFrame && this.nextFrame < origin.totalFrames) {
      const failedFrame = this.stop();
      this.onFault(new Error("Native PCM bank reached an unprepared sample window."), failedFrame);
      return;
    }
    if (this.nextFrame >= origin.totalFrames || this.preparing || this.nextFrame - frame > LOOKAHEAD_FRAMES) return;
    const startFrame = this.nextFrame;
    const frameCount = Math.min(WINDOW_FRAMES, origin.totalFrames - startFrame);
    this.preparing = true;
    void this.prepareWindow(startFrame, frameCount, generation).then(window => {
      if (generation !== this.generation) return;
      this.schedule(window, origin, generation);
      this.preparing = false;
    }).catch(error => {
      if (generation !== this.generation) return;
      const failedFrame = this.stop();
      this.onFault(error, failedFrame);
    });
  }
}
