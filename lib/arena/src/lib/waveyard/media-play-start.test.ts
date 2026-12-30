import assert from "node:assert/strict";
import { test } from "node:test";

import { awaitPausedBankReopen, PAUSED_BANK_REOPEN_TIMEOUT_MS, awaitStemPreroll, canStartPreparedLayers, seekMediaForStart, MEDIA_START_TIMEOUT_MS, startMediaWithin, StemPlayReadiness } from "./media-play-start";

test("preroll waits for the last seek, releases on timeout and never stalls active media", async () => {
  const stem = (seeking: boolean) => Object.assign(new EventTarget(), {
    error: null, paused: true, readyState: 4, seeking,
  }) as unknown as HTMLMediaElement;
  const last = stem(true);
  let released = false;
  const waiting = awaitStemPreroll([stem(false), last], 500).then(() => { released = true; });
  last.dispatchEvent(new Event("canplay"));
  await Promise.resolve();
  assert.equal(released, false);
  Object.assign(last, { seeking: false });
  last.dispatchEvent(new Event("seeked"));
  await waiting;
  assert.equal(released, true);
  await awaitStemPreroll([stem(false), stem(true)], 5);
  const running = Object.assign(stem(true), { paused: false });
  let immediate = false;
  void awaitStemPreroll([running, last]).then(() => { immediate = true; });
  await Promise.resolve();
  assert.equal(immediate, true);
});

// Regression test for the WebKit live-stem session-control failure.
//
// WebKit left `element.play()` pending forever while the media was audibly
// playing: every stem was unpaused, the clock advanced past twelve seconds, no
// play() rejected, and the context was "running" -- yet
// `Promise.allSettled(elements.map((element) => element.play()))` never
// settled. play() therefore never reached `setStarting(false)`, so the control
// stayed aria-busy "Cancel playback start" with every stem already sounding.
// The fix bounds the wait and decides from the media element's own state.

function fakeElement(overrides: Partial<Record<"paused" | "error" | "readyState", unknown>> = {}) {
  return {
    paused: false,
    error: null,
    readyState: 4,
    ...overrides,
  } as unknown as HTMLMediaElement;
}

test("prepared layers can start with the lead before playing events settle", async () => {
  let finish!: () => void;
  const media = Object.assign(fakeElement({ paused: true }), {
    play() {
      Object.assign(this, { paused: false });
      return new Promise<void>((resolve) => { finish = resolve; });
    },
  });
  assert.equal(canStartPreparedLayers([media]), false);
  const started = startMediaWithin(media);
  assert.equal(canStartPreparedLayers([media, fakeElement()]), true);
  for (const state of [{ seeking: true }, { ended: true }, { paused: true }, { readyState: 2 }, { error: { code: 4 } }]) {
    assert.equal(canStartPreparedLayers([media, Object.assign(fakeElement(), state)]), false);
  }
  finish();
  assert.deepEqual(await started, { status: "started" });
});

test("a play() that never settles releases playback when the media is audible", async () => {
  const element = fakeElement();
  const wedged = Object.assign(element, {
    play() { return new Promise<void>(() => { /* never settles, as WebKit does */ }); },
  });

  const startedAt = Date.now();
  const outcome = await startMediaWithin(wedged, 120);
  const elapsed = Date.now() - startedAt;

  assert.deepEqual(outcome, { status: "started" });
  assert.ok(elapsed >= 100, `the bound must actually wait: ${elapsed}ms`);
  assert.ok(elapsed < 2000, `the bound must release playback promptly: ${elapsed}ms`);
});

test("a wedged play() with no audible media is reported as stalled, not started", async () => {
  const element = fakeElement({ paused: true });
  const wedged = Object.assign(element, {
    play() { return new Promise<void>(() => { /* never settles */ }); },
  });

  assert.deepEqual(await startMediaWithin(wedged, 80), { status: "stalled" });
});

test("media that is unpaused but has no current data is not claimed as playing", async () => {
  // readyState 1 (HAVE_METADATA) means nothing is decoded to play yet.
  const element = fakeElement({ readyState: 1 });
  const wedged = Object.assign(element, {
    play() { return new Promise<void>(() => { /* never settles */ }); },
  });

  assert.deepEqual(await startMediaWithin(wedged, 80), { status: "stalled" });
});

test("a decodable error is stalled, never reported as started", async () => {
  const element = fakeElement({ error: { code: 4 } });
  const wedged = Object.assign(element, {
    play() { return new Promise<void>(() => { /* never settles */ }); },
  });

  assert.deepEqual(await startMediaWithin(wedged, 80), { status: "stalled" });
});

test("a working element does not pay the bound", async () => {
  const element = fakeElement();
  const working = Object.assign(element, { play() { return Promise.resolve(); } });

  const startedAt = Date.now();
  assert.deepEqual(await startMediaWithin(working, MEDIA_START_TIMEOUT_MS), { status: "started" });
  assert.ok(Date.now() - startedAt < 500, "a working element must resolve immediately");
});

test("a rejection is surfaced with its reason so the caller can classify it", async () => {
  const blocked = new DOMException("interrupted", "NotAllowedError");
  const element = fakeElement({ paused: true });
  const rejecting = Object.assign(element, { play() { return Promise.reject(blocked); } });

  assert.deepEqual(await startMediaWithin(rejecting, MEDIA_START_TIMEOUT_MS), {
    status: "blocked",
    reason: blocked,
  });
});

test("an engine that throws synchronously is treated as blocked", async () => {
  const element = fakeElement({ paused: true });
  const throwing = Object.assign(element, {
    play(): Promise<void> { throw new Error("legacy engine"); },
  });

  const outcome = await startMediaWithin(throwing, MEDIA_START_TIMEOUT_MS);
  assert.equal(outcome.status, "blocked");
});

test("a play() that settles after the bound fired does not resolve twice", async () => {
  let release: (() => void) | undefined;
  const element = fakeElement();
  const late = Object.assign(element, {
    play() { return new Promise<void>((resolve) => { release = resolve; }); },
  });

  assert.deepEqual(await startMediaWithin(late, 50), { status: "started" });
  release?.();
  // A double resolve or an unhandled rejection would fail the test process.
  await new Promise((resolve) => setTimeout(resolve, 20));
});

test("cold Play waits for every selected preparation, independent of completion order", async () => {
  const gate = new StemPlayReadiness();
  const parts = ["drums", "bass", "other", "vocal preload"].map(() => {
    let finish!: () => void;
    const ready = new Promise<void>((resolve) => { finish = resolve; });
    return { ready, finish };
  });
  gate.track(Promise.allSettled(parts.map((part) => part.ready)));
  let started = false;
  const play = gate.wait(1000).then(() => { started = true; });
  for (const index of [2, 0, 3]) parts[index]!.finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(started, false, "lead must not escape before bass");
  parts[1]!.finish();
  await play;
  assert.equal(started, true, "no audio clock is needed for the later vocal");
});

test("Restore releases a stale preparation and Play follows the new selection", async () => {
  const gate = new StemPlayReadiness();
  assert.equal(gate.hasSelection, false);
  const restore = gate.track(Promise.allSettled([new Promise<void>(() => {})]));
  assert.equal(gate.hasSelection, true);
  const playing = gate.wait(1000);
  restore();
  const retry = gate.track(Promise.allSettled([Promise.reject(new Error("failed to decode bass"))]));
  await assert.rejects(playing, /failed to decode bass/);
  await assert.rejects(gate.wait(1000), /failed to decode bass/);
  retry();
  assert.equal(gate.hasSelection, false);
  await gate.wait(1000);
});

test("cancelled and stuck preparations do not launch a partial blend", async () => {
  const gate = new StemPlayReadiness();
  const cancel = gate.track(Promise.allSettled([Promise.resolve(false)]));
  await assert.rejects(gate.wait(1000), /cancelled/);
  cancel();
  let finish!: () => void;
  gate.track(Promise.allSettled([new Promise<void>((resolve) => { finish = resolve; })]));
  await assert.rejects(gate.wait(10), /still preparing/);
  finish();
  await gate.wait(1000);
});

test("native start preserves an already positioned decoder but executes a real cue",()=>{
 let clock=0,writes=0;const element={seeking:false,get currentTime(){return clock;},set currentTime(v){writes++;clock=v;}};
 assert.equal(seekMediaForStart(element,0),false);assert.equal(writes,0);
 assert.equal(seekMediaForStart(element,12.3),true);assert.equal(writes,1);
 assert.equal(seekMediaForStart(element,12.3),false);assert.equal(writes,1);
 assert.equal(seekMediaForStart(element,NaN),false);
});

test("paused reopen waits for every decoder, not a short preroll deadline",async()=>{
 const rows=[{paused:true,error:null,readyState:1},{paused:true,error:null,readyState:0}];
 const elements=rows as unknown as HTMLMediaElement[];
 setTimeout(()=>{rows[0]!.readyState=4;},25);
 setTimeout(()=>{rows[1]!.readyState=2;},70);
 assert.equal(await awaitPausedBankReopen(elements,()=>true,250),"ready");
 assert.equal(PAUSED_BANK_REOPEN_TIMEOUT_MS,MEDIA_START_TIMEOUT_MS);
});
test("paused reopen cannot claim a stalled, interrupted or superseded bank",async()=>{
 const pending={paused:true,error:null,readyState:1};
 const elements=[pending] as unknown as HTMLMediaElement[];
 assert.equal(await awaitPausedBankReopen(elements,()=>true,30),"stalled");
 let current=true;setTimeout(()=>{current=false;},25);
 assert.equal(await awaitPausedBankReopen(elements,()=>current,250),"cancelled");
 assert.equal(await awaitPausedBankReopen([{paused:false,error:null,readyState:4}] as unknown as HTMLMediaElement[],()=>true,30),"stalled");
 assert.equal(await awaitPausedBankReopen([{paused:true,error:{code:4},readyState:4}] as unknown as HTMLMediaElement[],()=>true,30),"stalled");
});
