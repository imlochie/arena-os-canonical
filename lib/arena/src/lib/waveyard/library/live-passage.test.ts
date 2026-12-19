import assert from "node:assert/strict";
import test from "node:test";
import { chooseLiveDrumPassage, findLivePassages } from "./live-passage";
import type { SourceSection } from "../types/source-sections";

const clock = (period: number) => ({
  beatGridMs: Array.from({ length: 45 }, (_, i) => i * period),
  confidence: 0.9,
  beatConfidence: 0.9,
  bpm: 60000 / period,
});
function song(period: number, start: number, defect = "") {
  const grid = clock(period).beatGridMs;
  const section = { sourceChecksumSha256: "a".repeat(64), startBeatIndex: 0, endBeatIndex: 44 };
  const stemActivity = ["bass", "other", "vocals", "drums"].map((stemType) => ({
    stemType,
    beatTones: grid.slice(0, -1).map((_, i) => {
      const k = i - start;
      if (k < 0 || k >= 16 || (defect === "missing" && k >= 8)) return null;
      const note =
        ([0, 5, 9, 7][k >> 2]! +
          (stemType === "vocals" ? 4 : 0) +
          (defect === "clash" && k >= 8 ? 2 : defect === "transpose" ? 1 : 0)) %
        12;
      return [
        defect === "quiet" ? -55 : -20,
        ...Array.from({ length: 12 }, (_, p) => (p === note ? 255 : 0)),
      ];
    }),
  }));
  const startMs = grid[start]! + (defect === "late" ? period * 0.33 : 0);
  return {
    beatGridMs: grid,
    sections: [
      {
        ...section,
        passageFingerprint: {
          ...section,
          sourceChecksumSha256: (defect === "stale" ? "b" : "a").repeat(64),
          stemActivity: { status: "measured", value: stemActivity },
        },
      } as unknown as SourceSection,
    ],
    voicedPhraseIntervals: [
      { startMs, endMs: startMs + period * 15, confidence: defect === "weak" ? 0.4 : 0.95 },
    ],
  };
}
const host = clock(500),
  guest = clock(600);
const fit = (defect = "", shifts = [0], g = guest) =>
  findLivePassages(song(500, 8), song(600, 16, defect), host, g, "vocals", 2300, 5 / 6, shifts);
test("matches a later donor phrase to the upcoming vocal over 16 beats at playback speed", () => {
  const m = fit()[0]!;
  assert.equal(m.offsetMs, 4000);
  assert.equal(m.entryMs, 4000);
  assert.equal(m.donorMs, 9600);
  assert.equal(m.activeBeats, 16);
  assert.equal(m.maxDriftMs, 0);
  assert.equal(fit("transpose", [-1])[0]?.shift, -1);
});
test("abstains on local drift, out of phase, quiet, partial, stale and low confidence passages", () => {
  for (const defect of ["clash", "late", "missing", "quiet", "weak", "stale"])
    assert.deepEqual(fit(defect), [], defect);
  assert.deepEqual(fit("", [0], { ...guest, confidence: 0.3 }), []);
  assert.deepEqual(
    fit("", [0], { ...guest, beatGridMs: guest.beatGridMs.map((b, i) => (i === 26 ? b + 110 : b)) }),
    [],
  );
  assert.deepEqual(fit("", [0], clock(625)), []);
});
test("pitched stems require supporting notes, percussion has no pitch shift", () => {
  const a = song(500, 8),
    b = song(600, 16);
  for (const role of ["bass", "other", "drums"]) {
    const m = findLivePassages(a, b, host, guest, role, 4000, 5 / 6, [0, 1])[0]!;
    assert.equal(m.shift, 0);
    assert.equal(m.offsetMs, 4000);
  }
});

test("drum fit prefers the same accent pattern over a phase-inverted candidate at the same level", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  const hostDrums = a.sections[0]!.passageFingerprint!.stemActivity;
  const guestDrums = b.sections[0]!.passageFingerprint!.stemActivity;
  assert.equal(hostDrums.status, "measured");
  assert.equal(guestDrums.status, "measured");
  if (hostDrums.status !== "measured" || guestDrums.status !== "measured") return;
  const h = hostDrums.value.find((stem) => stem.stemType === "drums")!.beatTones!;
  const g = guestDrums.value.find((stem) => stem.stemType === "drums")!.beatTones!;
  const accents = [-12, -23, -19, -27, -13, -21, -18, -29, -12, -24, -16, -25, -14, -22, -17, -28];
  accents.forEach((gain, i) => {
    h[8 + i] = [gain];
    g[12 + i] = [accents[i ^ 1]!];
    g[28 + i] = [gain - 3];
  });
  const matches = findLivePassages(a, b, host, guest, "drums", 4000, 5 / 6);
  const rival = matches.find((m) => m.donorMs === 12 * 600);
  assert.ok(rival, "a full but phase-inverted rival remains eligible");
  assert.ok((rival.drumAccentFit ?? 0) < -0.5);
  assert.equal(matches[0]?.donorMs, 28 * 600);
  assert.ok((matches[0]?.drumAccentFit ?? 0) > 0.99, "uniform gain difference does not change the contour");
});

test("a late host cannot fit four bars; keep the original drums", () => {
  assert.deepEqual(findLivePassages(song(500, 8), song(600, 16), host, guest, "drums", 20000, 5 / 6), []);
  assert.equal(chooseLiveDrumPassage([], 20000, 24000), undefined);
});

test("drum selection skips an out-of-range entry and the already-playing passage", () => {
  const fit = findLivePassages(song(500, 8), song(600, 16), host, guest, "drums", 4000, 5 / 6)[0]!;
  const beyond = { ...fit, offsetMs: 32000 };
  const nearby = { ...fit, offsetMs: fit.offsetMs + 300 };
  const alternative = { ...fit, offsetMs: fit.offsetMs + 1700 };
  assert.equal(chooseLiveDrumPassage([beyond, fit], 4000, 24000)?.match, fit);
  assert.equal(chooseLiveDrumPassage([fit, nearby, beyond, alternative], 4000, 24000, fit.offsetMs)?.match, alternative);
  assert.equal(chooseLiveDrumPassage([beyond], 4000, 24000), undefined);
});

test("drum fit rejects an unplanned bar of silence but preserves a shared break", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  const drumBeats = (part: ReturnType<typeof song>) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    assert.equal(activity.status, "measured");
    if (activity.status !== "measured") throw new Error("Missing test measurements.");
    return activity.value.find((stem) => stem.stemType === "drums")!.beatTones!;
  };
  const guestDrums = drumBeats(b);
  const hostDrums = drumBeats(a);
  const fit = () => findLivePassages(a, b, host, guest, "drums", 4000, 5 / 6)
    .find((match) => match.donorMs === 9600);
  assert.equal(fit()?.activeBeats, 16);
  for (let beat = 5; beat < 8; beat++) guestDrums[16 + beat] = null;
  assert.equal(fit()?.activeBeats, 13, "insufficient evidence of a full-bar dropout");
  guestDrums[24] = null;
  assert.equal(fit(), undefined, "four consecutive missing beats must not replace the active groove");
  for (let beat = 5; beat < 9; beat++) hostDrums[8 + beat] = null;
  assert.equal(fit()?.activeBeats, 12, "a deliberate rest in both tracks is not a dropout");
});
