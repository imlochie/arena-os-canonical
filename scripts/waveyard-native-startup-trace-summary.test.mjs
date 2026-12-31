import assert from "node:assert/strict";
import test from "node:test";
import { summarizeGeneratedNativeStartup } from "./waveyard-native-startup-trace-summary.mjs";

const types = ["vocals", "drums", "bass", "other", "guitar", "piano"];
function row(i, overrides = {}) {
  return { at: 1000 + i * 40, kind: "poll", pressed: "true", status: "private-string", alerts: ["private source path", "clocks no longer agree"],
    marks: types.map((role, lane) => ({ id: `a-${role}`, lane, dom: i * .04 + .8, t: lane === 1 ? null : i * .04 + .8,
      rms: lane === 1 ? 0 : .043, context: i * .04 + .1, play: { context: .1 }, rate: 44100,
      ready: 4, paused: false, seeking: false, ended: false, gate: 1, privateField: "must not leak" })), ...overrides };
}
function input() {
  const initialNative = Array.from({length: 40}, (_, i) => row(i));
  const fetch = row(41, { kind: "exact-fetch", pressed: "false", status: "shared", marks: row(41).marks.map(m => ({...m, paused: true, gate: 0})) });
  return { trace: { click: 1000, rows: [...initialNative, fetch], requests: [{ at: fetch.at, id: "private-url", row: fetch }] },
    requestedCue: 0, types, firstNativeDispatch: 1010, firstPause: {at: 2600}, firstStop: null, firstFetch: fetch.at,
    initialNative, full: [], fullBad: [], partialBad: initialNative, bad: initialNative, good: [], reportedImpossible: [] };
}
test("generated noncoverage evidence preserves independent counts and first/last windows without passing the gate", () => {
  const summary = summarizeGeneratedNativeStartup(input());
  assert.deepEqual(summary.counts, {native: 40, full: 0, fullBad: 0, partialBad: 40, disjointBad: 40, good: 0, reportedImpossible: 0});
  assert.equal(summary.sampledBad, 12);
  assert.ok(summary.rows.length <= 24);
  assert.ok(summary.rows.some(r => r.labels.includes("disjoint-bad-1")));
  assert.ok(summary.rows.some(r => r.labels.includes("disjoint-bad-40")));
  const first = summary.rows.find(r => r.labels.includes("first-partial-bad"));
  assert.equal(first.roles[1].pcm, null);
  assert.equal(first.roles[1].rms, 0);
  const fetch = summary.rows.find(r => r.labels.includes("first-exact-fetch"));
  assert.equal(fetch.pressed, false);
  assert.ok(fetch.roles.every(r => r.paused && r.gate === 0));
  assert.equal(summary.firstPauseMs, 1600);
  assert.equal(summary.firstFetchMs, 1640);
  assert.ok(!("passed" in summary));
});
test("summary excludes arbitrary strings/IDs, bounds roles and does not invent unobserved values", () => {
  const i = input();
  i.initialNative[0].kind = "secret-custom-kind";
  i.initialNative[0].marks[0].id = "private-url";
  i.initialNative[0].marks[1].context = null;
  i.initialNative[0].marks[1].play.context = null;
  const summary = summarizeGeneratedNativeStartup(i);
  const first = summary.rows[0];
  assert.equal(first.kind, "other");
  assert.deepEqual(first.roles[0], {role:"vocals", observed:false});
  assert.equal(first.roles[1].sinceNativePlay, null);
  assert.equal(first.roles.length, 6);
  assert.equal(summary.firstStopMs, null);
  const encoded = JSON.stringify(summary);
  assert.doesNotMatch(encoded, /private|string|secret-custom|privateField/i);
  assert.ok(Buffer.byteLength(encoded) < 60_000);
});
