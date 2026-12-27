import assert from "node:assert/strict";
import { test } from "node:test";

import { NativeCorrectionGate, NATIVE_GATE_RAMP_SECONDS } from "./native-correction-gate";

// Mock AudioParam that records scheduled automation, like the live-layer harness. Mock-clock only, not browser evidence.
function mockParam() {
  const automation: Array<{ type: string; value?: number; time: number }> = [];
  const param = {
    value: 1,
    automation,
    cancelAndHoldAtTime(time: number) { automation.push({ type: "hold", time }); },
    cancelScheduledValues(time: number) { automation.push({ type: "cancel", time }); },
    setValueAtTime(value: number, time: number) { this.value = value; automation.push({ type: "set", value, time }); },
    linearRampToValueAtTime(value: number, time: number) { this.value = value; automation.push({ type: "ramp", value, time }); },
  };
  return param;
}

const ramps = (p: ReturnType<typeof mockParam>) => p.automation.filter(event => event.type === "ramp");

test("mock-clock: a future cue does not mute the native before its removal ramp starts", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 10 });
  // Nothing scheduled before 10 changes the gate value; the first event is the hold anchored at 10.
  assert.ok(p.automation.every(event => event.time >= 10));
  assert.deepEqual(ramps(p), [{ type: "ramp", value: 0, time: 10 + NATIVE_GATE_RAMP_SECONDS }]);
  assert.equal(gate.isRemoved, true);
});

test("mock-clock: a repeated or no-op removal never stretches the running fade", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 10 });
  const before = p.automation.length;
  gate.apply({ id: "vocals", kind: "remove", at: 10.02 });
  gate.apply({ id: "vocals", kind: "remove", at: 10 });
  assert.equal(p.automation.length, before, "second removal adds no automation");
  assert.equal(ramps(p).length, 1);
});

test("mock-clock: restore waits for the native return, and no residual remains after the fade ends", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 10 });
  gate.apply({ id: "vocals", kind: "restore", at: 12 });
  assert.deepEqual(ramps(p).map(event => [event.value, event.time]), [
    [0, 10 + NATIVE_GATE_RAMP_SECONDS],
    [1, 12 + NATIVE_GATE_RAMP_SECONDS],
  ]);
  // The restore ramp's start is the native's return time, not the removal start.
  assert.equal(p.automation.find(e => e.type === "hold" && e.time === 12)?.type, "hold");
  assert.equal(gate.isRemoved, false);
  // A stale restore while open is a no-op.
  const count = p.automation.length;
  gate.apply({ id: "vocals", kind: "restore", at: 13 });
  assert.equal(p.automation.length, count);
});

test("mock-clock: restore overlapping a swap reopens the gate from the native return and leaves no residual", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 10 });
  gate.apply({ id: "vocals", kind: "restore", at: 10.5 });
  const last = ramps(p).at(-1)!;
  assert.equal(last.value, 1);
  assert.equal(last.time, 10.5 + NATIVE_GATE_RAMP_SECONDS);
  // The gate's removal events are never replayed after the restore's hold.
  const holdAt10_5 = p.automation.findIndex(e => e.type === "hold" && e.time === 10.5);
  assert.ok(holdAt10_5 > p.automation.findIndex(e => e.type === "ramp" && e.value === 0));
});

test("mock-clock: a cancelled, never-started removal leaves the gate open", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 10 });
  gate.apply({ id: "vocals", kind: "cancel", at: 8, held: 1 });
  assert.equal(gate.isRemoved, false);
  assert.equal(p.value, 1);
  assert.equal(p.automation.at(-1)?.type, "set");
  assert.equal(p.automation.at(-1)?.value, 1);
});

test("mock-clock: a cancel while the native still holds above zero restores the gate from the cancel", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 7 });
  gate.apply({ id: "vocals", kind: "cancel", at: 7.02, held: 0.5 });
  assert.equal(gate.isRemoved, false);
  assert.deepEqual(ramps(p).at(-1), { type: "ramp", value: 1, time: 7.02 + NATIVE_GATE_RAMP_SECONDS });
});

test("mock-clock: a cancel with the native held at zero keeps the gate removed", () => {
  const p = mockParam();
  const gate = new NativeCorrectionGate(p);
  gate.apply({ id: "vocals", kind: "remove", at: 7 });
  gate.apply({ id: "vocals", kind: "cancel", at: 7.5, held: 0 });
  assert.equal(gate.isRemoved, true);
  assert.equal(ramps(p).length, 1, "no reopen ramp when the native is still silent");
});
