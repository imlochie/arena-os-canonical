import assert from "node:assert/strict";
import test from "node:test";
import { resolveSessionPersistenceCue } from "./session-persistence-cue";

const a = { sessionId: "s", itemId: "a", position: 10.191927437641723 };
const b = { sessionId: "s", itemId: "b", position: 0 };
const outgoing = { itemId: "a", readPersistenceCue: () => { throw Error("must not read outgoing deck"); } };
const input = { sessionId: "s", currentItemId: "b", deck: outgoing, previous: a, saved: a };
test("paused Next saves B zero and background state never borrows outgoing A cue", () => {
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, explicit: { itemId: "b", position: 0 } }), b);
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, previous: b }), b);
  assert.equal(resolveSessionPersistenceCue(input), null);
});
test("matching item with pending transport binding preserves only its own explicit cue", () => {
  const deck = { itemId: "b", readPersistenceCue: () => null };
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, previous: b, deck }), b);
  assert.equal(resolveSessionPersistenceCue({ ...input, deck }), null);
});
test("authoritative matching deck uses accepted source cue instead of stale snapshot", () => {
  const deck = { itemId: "b", readPersistenceCue: () => 0, position: a.position };
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, deck }), b);
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, previous: b, deck: { ...deck, readPersistenceCue: () => 4.5 } }), { ...b, position: 4.5 });
});
test("explicit same item seek and pause preserve exact cue, stale commands cannot change identity", () => {
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, explicit: { itemId: "b", position: 2.25 } }), { ...b, position: 2.25 });
  assert.equal(resolveSessionPersistenceCue({ ...input, explicit: { itemId: "a", position: a.position } }), null);
  assert.equal(resolveSessionPersistenceCue({ ...input, explicit: { itemId: undefined, position: 5 } }), null);
});
test("fallback never crosses a session or item; saved own cue remains valid during cold load", () => {
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, previous: { ...b, sessionId: "old" }, saved: { ...b, position: 3 } }), { ...b, position: 3 });
  assert.equal(resolveSessionPersistenceCue({ ...input, previous: { ...b, sessionId: "old" } }), null);
});
test("transition next deck keeps incoming live cue; no active item saves zero", () => {
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, deck: { itemId: "b", readPersistenceCue: () => 1.25 } }), { ...b, position: 1.25 });
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, currentItemId: null }), { sessionId: "s", itemId: null, position: 0 });
});
test("nonfinite and invalid source coordinates do not overwrite a valid matching cue", () => {
  assert.deepEqual(resolveSessionPersistenceCue({ ...input, previous: b, deck: { itemId: "b", readPersistenceCue: () => NaN } }), b);
  assert.equal(resolveSessionPersistenceCue({ ...input, explicit: { itemId: "b", position: -1 } }), null);
});
