import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CORRECTION_GATE_RAMP_SECONDS as RAMP,
  connectChannelInput,
  correctionBankKey,
  CorrectionBankGate,
  resolveCorrectionBank,
} from "./correction-bank";
import type { NativeGainEvent } from "./live-stem-layers";

// Mock-clock harness. It is NOT browser or real WebAudio evidence.
// cancelAndHoldAtTime drops automation at or after the hold time, as the browser does for scheduled values.
type Auto = { type: "set" | "ramp"; value: number; time: number };
function mockParam() {
  const events: Auto[] = [];
  const log: string[] = [];
  const param = {
    value: 1,
    events,
    log,
    cancelAndHoldAtTime(time: number) {
      const held = valueAt(events, time);
      for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].time >= time) events.splice(i, 1);
      events.push({ type: "set", value: held, time });
      log.push(`hold@${time}`);
    },
    cancelScheduledValues(time: number) {
      for (let i = events.length - 1; i >= 0; i -= 1) if (events[i].time >= time) events.splice(i, 1);
    },
    setValueAtTime(value: number, time: number) {
      param.value = value;
      events.push({ type: "set", value, time });
      log.push(`set ${value}@${time}`);
    },
    linearRampToValueAtTime(value: number, time: number) {
      param.value = value;
      events.push({ type: "ramp", value, time });
      log.push(`ramp ${value}@${time}`);
    },
  };
  return param;
}

// Audible gain of an AudioParam at time t, from its recorded automation (linear ramps between points).
function valueAt(events: readonly Auto[], t: number): number {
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

// Minimal deterministic graph: nodes with a gain param and recorded edges. Audible level = product of gains on the path.
function mockGraph() {
  const nodes: Array<{ name: string; gain: ReturnType<typeof mockParam>; outs: unknown[] }> = [];
  const node = (name: string, gain = mockParam()) => {
    const n = { name, gain, outs: [] as unknown[], connect(dest: unknown) { n.outs.push(dest); return dest; } };
    nodes.push(n);
    return n;
  };
  return { node, nodes };
}

const ROLES = ["vocals-id", "drums-id", "bass-id", "other-id"];
const CORRECTION = "correction-id";

function bankFixture() {
  const { node } = mockGraph();
  const output = node("master");
  // Production routing: ordinary native = inputGain → gain; correction = inputGain → gate → gain (via the shared helper).
  const channels = new Map<string, { inputGain: ReturnType<typeof node>; gain: ReturnType<typeof node>; gate: ReturnType<typeof node> | null }>();
  for (const id of ROLES) {
    const inputGain = node(`${id}.input`);
    const gain = node(`${id}.base`);
    connectChannelInput(() => node(`${id}.gate`), inputGain, gain, false);
    gain.connect(output);
    channels.set(id, { inputGain, gain, gate: null });
  }
  const inputGain = node("correction.input");
  const gain = node("correction.base");
  const gate = connectChannelInput(() => node("correction.gate"), inputGain, gain, true);
  gain.connect(output);
  channels.set(CORRECTION, { inputGain, gain, gate });
  const donor = node("donor.input");
  donor.connect(channels.get("vocals-id")!.gain); // donors enter at the base gain, after the native-only path
  const controller = new CorrectionBankGate(gate!.gain, ROLES, correctionBankKey({ correctionAssetId: CORRECTION, nativeAssetIds: ROLES }));
  return { channels, controller, gate: gate!, donor, output };
}

// Audible contribution of the correction at time t = its base gain × its gate, as the production path multiplies them.
const correctionLevel = (f: ReturnType<typeof bankFixture>, t: number) =>
  valueAt(f.channels.get(CORRECTION)!.gain.gain.events, t) * valueAt(f.gate.gain.events, t);

// `now` is the actual audio time the live layer reported the event; `generation` is its operation's generation.
const remove = (id: string, at: number, now = at, generation = 1): NativeGainEvent => ({ id, kind: "remove", at, now, generation });
const restore = (id: string, at: number, now = at, generation = 1): NativeGainEvent => ({ id, kind: "restore", at, now, generation });
const cancel = (id: string, at: number, held: number, now = at, generation = 1): NativeGainEvent => ({ id, kind: "cancel", at, now, generation, held });

test("mock-clock: resolveCorrectionBank accepts only an exact four-role bank with its correction", () => {
  const four = ROLES.map((id, i) => ({ id, stemType: ["vocals", "drums", "bass", "other"][i] }));
  assert.deepEqual(resolveCorrectionBank({ correctionAssetId: CORRECTION, nativeStems: four })?.correctionAssetId, CORRECTION);
  assert.equal(resolveCorrectionBank({ correctionAssetId: null, nativeStems: four }), null);
  assert.equal(resolveCorrectionBank({ correctionAssetId: CORRECTION, nativeStems: four.slice(0, 3) }), null, "partial bank unsupported");
  assert.equal(resolveCorrectionBank({ correctionAssetId: CORRECTION, nativeStems: [...four.slice(0, 3), { id: "x", stemType: "vocals" }] }), null, "duplicate role unsupported");
  assert.equal(resolveCorrectionBank({ correctionAssetId: "vocals-id", nativeStems: four }), null, "correction inside natives unsupported");
});

test("mock-clock: ordinary native paths carry no gate, and the correction gate sits only on the correction channel", () => {
  const f = bankFixture();
  for (const id of ROLES) {
    const ch = f.channels.get(id)!;
    assert.equal(ch.inputGain.outs.length, 1);
    assert.equal(ch.inputGain.outs[0], ch.gain, "native input goes straight to base gain");
  }
  const corr = f.channels.get(CORRECTION)!;
  assert.equal(corr.inputGain.outs[0], f.gate, "correction input goes through the gate");
  assert.equal(f.gate.outs[0], corr.gain);
});

test("mock-clock: future cue does not mute the correction before its removal ramp starts", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10, 7)); // reported at 7 for a cue at 10
  assert.equal(valueAt(f.gate.gain.events, 9.99), 1, "nothing before the scheduled cue");
  assert.equal(valueAt(f.gate.gain.events, 10), 1);
  assert.equal(valueAt(f.gate.gain.events, 10 + RAMP), 0);
});

test("mock-clock: a repeated or no-op removal does not extend the running fade", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  const before = [...f.gate.gain.events];
  assert.equal(f.controller.apply(remove("vocals-id", 10.02)), false);
  assert.equal(f.controller.apply(remove("drums-id", 10.02)), false, "a second role leaves the bank muted: no automation change");
  const afterSecond = f.gate.gain.events.length;
  assert.equal(f.controller.apply(remove("vocals-id", 10.03)), false, "repeat is a no-op");
  assert.equal(f.gate.gain.events.length, afterSecond);
  assert.deepEqual(before.slice(0, 1), f.gate.gain.events.slice(0, 1));
});

test("mock-clock: correction stays muted across a two-role overlap and resumes only after the LAST restore", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(remove("drums-id", 11));
  f.controller.apply(restore("vocals-id", 12));
  assert.equal(correctionLevel(f, 12.5), 0, "drums still out: correction stays muted");
  assert.equal(correctionLevel(f, 20), 0);
  f.controller.apply(restore("drums-id", 14));
  assert.equal(correctionLevel(f, 13), 0);
  assert.equal(correctionLevel(f, 14 + RAMP), 1, "restores after the last native returns");
  assert.equal(correctionLevel(f, 14 - 0.001), 0);
});

test("mock-clock: a cancelled pending restore does not survive, and the next valid restore reopens", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(restore("vocals-id", 20));
  // The live layer withdraws the scheduled return at 15, holding the native at zero.
  f.controller.apply(cancel("vocals-id", 15, 0));
  assert.equal(correctionLevel(f, 20.5), 0, "the withdrawn restore never reopens the correction");
  assert.equal(correctionLevel(f, 25), 0);
  // The reviewer's sequence: 10 remove, 20 restore scheduled, 15 cancel, 25 restore.
  f.controller.apply(restore("vocals-id", 25));
  assert.equal(correctionLevel(f, 24.99), 0);
  assert.equal(correctionLevel(f, 25 + RAMP), 1);
  // The withdrawn restore (ramp 1@20.04) was cancelled by the hold at 15 and is absent from the effective automation.
  assert.deepEqual(f.gate.gain.events.filter(e => e.type === "ramp").map(e => `${e.value}@${e.time}`), ["0@10.04", "1@25.04"]);
});

test("mock-clock: a cancel with the native holding above zero does NOT reopen; only a real restore does", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(cancel("vocals-id", 12, 0.5));
  assert.equal(correctionLevel(f, 30), 0, "a partly held native is not fully back");
  f.controller.apply(restore("vocals-id", 31));
  assert.equal(correctionLevel(f, 31 + RAMP), 1);
});

test("mock-clock: a stale same-bank event from another role or a stale restore cannot open a still-removed bank", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(remove("drums-id", 10.5));
  f.controller.apply(restore("bass-id", 11)); // never removed: no-op
  f.controller.apply({ id: "unknown-old-bank-id", kind: "restore", at: 11, now: 11, generation: 1 }); // outside the bank: ignored
  f.controller.apply(restore("vocals-id", 11));
  assert.equal(correctionLevel(f, 12), 0, "drums is still out");
});

test("mock-clock: seek replay (cancel then remove later) yields one clean removal ramp and no residual", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(restore("vocals-id", 12));
  // Seek at 11: the pending return is withdrawn and the native holds mid-fade. The correction stays muted until a real restore.
  f.controller.apply(cancel("vocals-id", 11, 0.5));
  f.controller.apply(remove("vocals-id", 13));
  f.controller.apply(restore("vocals-id", 16));
  assert.equal(correctionLevel(f, 12.5), 0, "removal from 11 onward holds the correction muted");
  assert.equal(correctionLevel(f, 13 + RAMP), 0);
  assert.equal(correctionLevel(f, 16 + RAMP), 1, "no residual after the final return");
});

test("mock-clock: base fader/solo level multiplies the gate and is never overwritten by the gate", () => {
  const f = bankFixture();
  f.channels.get(CORRECTION)!.gain.gain.setValueAtTime(0.5, 0); // applyMix writes the base gain only
  f.controller.apply(remove("vocals-id", 10));
  assert.equal(correctionLevel(f, 10 + RAMP), 0);
  f.controller.apply(restore("vocals-id", 20));
  assert.equal(correctionLevel(f, 20 + RAMP), 0.5, "the base level returns with the gate");
  assert.equal(valueAt(f.channels.get(CORRECTION)!.gain.gain.events, 15), 0.5, "fader automation untouched by the gate");
});

test("mock-clock: donors and native stems are unaffected by the correction gate during a swap", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  assert.equal(valueAt(f.channels.get("vocals-id")!.inputGain.gain.events, 11), 1, "native input never gated here");
  assert.equal(f.channels.get("vocals-id")!.gain.outs.length, 1, "donor path still feeds base gain");
  assert.equal(correctionLevel(f, 11), 0);
});

// ---- Round 4: history, future cue, overlap, rapid swaps, same-role generations ----

test("mock-clock: a completed removal stays in history when a new independent removal is scheduled", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(restore("vocals-id", 12));
  f.controller.apply(remove("vocals-id", 20, 12.5));
  assert.equal(correctionLevel(f, 9.99), 1);
  assert.equal(correctionLevel(f, 11), 0, "the completed 10–12 removal is not rewritten");
  assert.equal(correctionLevel(f, 12 + RAMP + 0.01), 1, "the correction returns between the two removals");
  assert.equal(correctionLevel(f, 20 + RAMP), 0);
  // The only hold at 10 is the install of the first removal. The later removal must not hold back to 10.
  assert.equal(f.gate.gain.log.filter(l => l === "hold@10").length, 1, "no reschedule back to the old removal start");
  assert.ok(f.gate.gain.log.indexOf("hold@20") > f.gate.gain.log.indexOf("ramp 1@12.04"), "the new removal is scheduled after history");
});

test("mock-clock: a future cue reported early does not mute an overlapping role before its own start", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(restore("vocals-id", 11));
  f.controller.apply(remove("drums-id", 30, 12)); // cue 30, reported at 12
  assert.equal(correctionLevel(f, 12.5), 1, "the future cue does not mute before 30");
  assert.equal(correctionLevel(f, 29.99), 1);
  assert.equal(correctionLevel(f, 30 + RAMP), 0);
});

test("mock-clock: rapid same-role swaps each produce their own removal and restore", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10));
  f.controller.apply(restore("vocals-id", 10.5, 10.1));
  f.controller.apply(remove("vocals-id", 11, 10.6));
  f.controller.apply(restore("vocals-id", 11.5, 11.1));
  f.controller.apply(remove("vocals-id", 12, 11.6));
  assert.equal(correctionLevel(f, 10.2), 0);
  assert.equal(correctionLevel(f, 10.6), 1);
  assert.equal(correctionLevel(f, 11.2), 0);
  assert.equal(correctionLevel(f, 11.6), 1);
  assert.equal(correctionLevel(f, 12.2), 0);
});

test("mock-clock: a superseded operation's removal arriving after a newer restore is ignored", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10, 9, 1));
  f.controller.apply(restore("vocals-id", 12, 12, 2)); // newer operation returns the native
  assert.equal(f.controller.apply(remove("vocals-id", 20, 13, 1)), false, "stale generation 1 removal ignored");
  assert.equal(correctionLevel(f, 21), 1);
  f.controller.apply(remove("vocals-id", 22, 13, 2)); // the current operation's removal is honoured
  assert.equal(correctionLevel(f, 22 + RAMP), 0);
});

test("mock-clock: a superseded operation's restore cannot reopen a removal the newer operation started", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 10, 9, 1));
  f.controller.apply(restore("vocals-id", 12, 11, 2));
  f.controller.apply(remove("vocals-id", 20, 13, 2)); // newer operation removes again
  assert.equal(f.controller.apply(restore("vocals-id", 14, 13.5, 1)), false, "stale generation 1 restore ignored");
  assert.equal(correctionLevel(f, 21), 0, "the newer removal still mutes the correction");
});

test("mock-clock: a cancel from an older operation still mirrors the native AudioParam cancellation", () => {
  const f = bankFixture();
  f.controller.apply(remove("vocals-id", 20, 9, 2));
  f.controller.apply(cancel("vocals-id", 11, 0, 11, 1));
  assert.equal(correctionLevel(f, 21), 1, "the cancelled future removal is withdrawn");
});
