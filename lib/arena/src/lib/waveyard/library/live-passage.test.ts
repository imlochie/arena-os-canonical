import assert from "node:assert/strict";
import test from "node:test";
import { chooseLiveBassPassage, chooseLiveDrumPassage, findLivePassages, fittedLevelGain, sameVocalTakePitch, suggestLaterInstrumentCueMs, type FittedBacking, type LivePassage } from "./live-passage";
import type { SourceSection } from "../types/source-sections";

const clock = (period: number, beats = 45) => ({
  beatGridMs: Array.from({ length: beats }, (_, i) => i * period),
  confidence: 0.9,
  beatConfidence: 0.9,
  bpm: 60000 / period,
});
function song(period: number, start: number, defect = "", beats = 45) {
  const grid = clock(period, beats).beatGridMs;
  const section = { sourceChecksumSha256: "a".repeat(64), startBeatIndex: 0, endBeatIndex: beats - 1 };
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
test("level match uses the selected four bars, ignores missing measurements and caps gain", () => {
  const a = song(500, 8), b = song(600, 16);
  function voice(part: typeof a, id: string, db: number) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing measurements");
    const stem = activity.value.find(s => s.stemType === "vocals")!;
    stem.stemAssetId = id;
    for (const row of stem.beatTones!) if (row) row[0] = db;
  }
  const gain = (offset = 4000) => fittedLevelGain(a,b,a.beatGridMs,"vocals","lead","guest",4000,offset,5/6);
  voice(a,"lead",-22);
  voice(b,"guest",-14);
  assert.equal(gain(), 10 ** (-4/20));
  // Structure was measured before an independent transport pulse was chosen.
  const alternateGrid=b.beatGridMs.map(ms=>ms+12000);
  const witnessed={...b,beatGridMs:alternateGrid,sectionOrdinalClock:{beatsMs:b.beatGridMs,confidence:.9}};
  assert.equal(fittedLevelGain(a,witnessed,a.beatGridMs,"vocals","lead","guest",4000,4000,5/6),10**(-4/20));
  assert.equal(fittedLevelGain(a,{...witnessed,sectionOrdinalClock:null},a.beatGridMs,"vocals","lead","guest",4000,4000,5/6),1);
  assert.equal(gain(0), 1);
  voice(b,"guest",-30);
  assert.equal(gain(), 10 ** (2/20));
  voice(b,"guest",-23);
  assert.equal(gain(), 1);
  voice(b,"stale",-15);
  assert.equal(gain(), 1);
});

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
test("an explicit longer vocal search finds later phrases without relaxing the fit", () => {
  const lead = clock(500, 165), donor = clock(600, 165);
  const b = song(600, 16, "", 165);
  const search = (at: number, wide: boolean, defect = "") =>
    findLivePassages(song(500, at, defect, 165), b, lead, donor, "vocals", 1000, 5/6, [0], [], wide);
  assert.deepEqual(search(12, false), search(12, true));
  assert.deepEqual(search(32, false), []);
  assert.equal(search(32, true)[0]?.entryMs, 16000);
  assert.deepEqual(search(32, true, "quiet"), []);
  assert.deepEqual(search(124, true), [], "the 60-second horizon is a hard bound");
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
test("paired syncopated vocal pickups keep their signed position against the lead beat", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  a.voicedPhraseIntervals[0]!.startMs += 150;
  b.voicedPhraseIntervals[0]!.startMs += 180;
  const fit = (clock = guest) => findLivePassages(a, b, host, clock, "vocals", 2300, 5/6);
  const match = fit()[0]!;
  assert.equal(match.entryMs, 4150);
  assert.equal(match.donorMs, 9780);
  assert.equal(match.offsetMs, 4000);
  const warped = { ...guest, beatGridMs: guest.beatGridMs.map((ms,i) => i === 16 ? ms + 55 : ms) };
  assert.deepEqual(fit(warped), [], "mapped onsets still have to agree after local beat drift");
  b.voicedPhraseIntervals[0]!.startMs -= 360;
  assert.deepEqual(fit(), [], "opposite sides of the beat are not the same pickup");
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

test("vocal fit hears the saved bass at its own offset and transposition, never the muted original", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  const bass = song(600, 16);
  const activity = bass.sections[0]!.passageFingerprint!.stemActivity;
  assert.equal(activity.status, "measured");
  if (activity.status !== "measured") return;
  const stem = activity.value.find(s => s.stemType === "bass")!;
  stem.stemAssetId = "replacement";
  const layer = {
    role: "bass" as const, part: bass, clock: clock(600), stemAssetId: stem.stemAssetId,
    stretch: 5/6, shift: 0, offsetMs: 4000,
  };
  const fit = (change: Partial<typeof layer> = {}) =>
    findLivePassages(a, b, clock(500), clock(600), "vocals", 2300, 5/6, [0], [{...layer, ...change}]);
  assert.equal(fit()[0]?.donorMs, 9600);
  // An E against the new Eb bass is a held semitone despite the unchanged C pad.
  assert.deepEqual(fit({ shift: 3 }), []);
  assert.deepEqual(fit({ offsetMs: 4200 }), []);
  assert.deepEqual(fit({ stemAssetId: "stale" }), []);
  assert.deepEqual(fit({ clock: {...clock(600), confidence: .2} }), []);
  assert.deepEqual(fit({ offsetMs: 0 }), [], "no backing support during the first half");
  // A late change of bass must still be audible to the matcher.
  for (const row of stem.beatTones!.slice(24,32)) {
    if (row) row.splice(1, 12, ...row.slice(-3), ...row.slice(1,-3));
  }
  assert.deepEqual(fit(), []);
});

test("bass and instruments fit the selected counterpart, not the muted lead stem", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  for (const [incoming, selected] of [["bass", "other"], ["other", "bass"]] as const) {
    const selectedPart = song(600, 16);
    const activity = selectedPart.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("no activity");
    activity.value.find(s => s.stemType === selected)!.stemAssetId = "selected";
    const layer = {
      role: selected, part: selectedPart, clock: guest, stemAssetId: "selected",
      offsetMs: 4000, stretch: 5/6, shift: 1,
    };
    const fit = (layers: (typeof layer)[], shifts = [0, 1]) =>
      findLivePassages(a, b, host, guest, incoming, 4000, 5/6, shifts, layers);
    assert.equal(fit([])[0]?.shift, 0);
    assert.equal(fit([layer])[0]?.shift, 1);
    assert.deepEqual(fit([layer], [0]), [], "unshifted notes clash with the selected stem");
    assert.deepEqual(fit([{ ...layer, stemAssetId: "stale" }]), [], "no evidence for that asset");
  }
});

test("instrument fit uses the original vocal before a queued handoff", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  const activity = b.sections[0]!.passageFingerprint!.stemActivity;
  if (activity.status !== "measured") throw new Error("no activity");
  activity.value.find(s => s.stemType === "vocals")!.stemAssetId = "next-voice";
  const voice = { role: "vocals" as const, part: b, clock: guest, stemAssetId: "next-voice",
    offsetMs: 4000, stretch: 5/6, shift: -3 };
  const fit = (startsAtMs: number) =>
    findLivePassages(a, b, host, guest, "bass", 4000, 5/6, [0], [{...voice, startsAtMs}]);
  assert.ok(fit(12000).length, "later vocal is not yet audible during the checked bars");
  assert.deepEqual(fit(6500), [], "clashing vocal is now audible within the checked bars");
});

test("vocal fit prefers a phrase that sits at the original balance over a louder fitted bass", () => {
  const a = song(500, 8, "", 85);
  const b = song(600, 16, "", 85);
  const bass = song(600, 16, "", 85);
  const rows = (part: typeof a, role: string) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("no activity");
    return activity.value.find(s => s.stemType === role)!;
  };
  const vocal = rows(b, "vocals").beatTones!;
  b.voicedPhraseIntervals.push({ startMs: 28800, endMs: 37800, confidence: .95 });
  const lowEnd = rows(bass, "bass");
  lowEnd.stemAssetId = "fitted-bass";
  for (let k = 0; k < 16; k++) {
    vocal[48 + k] = [-12, ...vocal[16 + k]!.slice(1)];
    lowEnd.beatTones![16 + k]![0] = -10;
  }
  const lead = clock(500, 85), donor = clock(600, 85);
  const layer = { role: "bass" as const, part: bass, clock: donor, stemAssetId: "fitted-bass",
    offsetMs: 4000, stretch: 5/6, shift: 0 };
  const fit = (backing: FittedBacking[], faders = {}) =>
    findLivePassages(a, b, lead, donor, "vocals", 2300, 5/6, [0], backing, false, faders);
  assert.equal(fit([])[0]?.donorMs, 9600);
  const withBass = fit([layer]);
  assert.equal(withBass.length, 2);
  assert.equal(withBass[0]?.donorMs, 28800);
  assert.ok(withBass[0]!.vocalBalanceFit! > withBass[1]!.vocalBalanceFit!);
  const bassTrimmed = fit([{ ...layer, levelGain: 10 ** (-4/20) }]);
  const bassLowered = fit([layer], { bass: .25 });
  assert.equal(bassTrimmed.length, 2, "trim changes balance, not the harmony gate");
  assert.equal(bassLowered[0]?.donorMs, 9600, "prefer the softer phrase when bass is low in the mix");
  assert.ok(bassTrimmed.find(p => p.donorMs === 9600)!.vocalBalanceFit! > withBass[1]!.vocalBalanceFit!);
  assert.equal(fit([{ ...layer, stemAssetId: "unavailable" }], { bass: 0 })[0]?.donorMs, 9600,
    "an inaudible route does not require donor measurements");
  rows(a, "other").beatTones = undefined;
  assert.equal(fit([layer])[0]?.donorMs, 9600, "no ranking without a measured reference bed");
});

test("a muted original bass does not veto vocals; an audible bass clash still does", () => {
  const a = song(500, 8);
  const b = song(600, 16);
  const stems = a.sections[0]!.passageFingerprint!.stemActivity;
  if (stems.status !== "measured") throw new Error("missing fixture stems");
  const bass = stems.value.find(stem => stem.stemType === "bass")!;
  for (let k = 0; k < 16; k++) {
    const note = ([0, 5, 9, 7][k >> 2]! + 3) % 12;
    bass.beatTones![8 + k] = [-20, ...Array.from({ length: 12 }, (_, p) => p === note ? 255 : 0)];
  }
  const fit = (faders: Record<string, number>) =>
    findLivePassages(a, b, clock(500), clock(600), "vocals", 2300, 5/6, [0], [], false, faders);
  assert.deepEqual(fit({}), []);
  assert.equal(fit({ bass: 0 })[0]?.donorMs, 9600);
  assert.deepEqual(fit({ bass: 0, other: 0 }), [], "not enough audible harmony to verify the fit");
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

test("drum fit prefers a groove that continues after the first four bars", () => {
  const a = song(500, 8, "", 85);
  const b = song(600, 16, "", 85);
  const rows = (part: typeof a) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("no activity");
    return activity.value.find(s => s.stemType === "drums")!.beatTones!;
  };
  const h = rows(a), g = rows(b);
  const contour = [-12, -22, -19, -27, -14, -21, -16, -30];
  for (let k = 0; k < 32; k++) {
    const level = [contour[k % contour.length]!];
    h[8 + k] = level;
    g[48 + k] = level;
    if (k < 16) g[16 + k] = level;
  }
  const fit = () => findLivePassages(a, b, clock(500, 85), clock(600, 85), "drums", 4000, 5 / 6);
  assert.equal(fit().find(m => m.donorMs === 9600)?.drumContinuationDropout, true);
  assert.equal(fit()[0]?.donorMs, 28800);
  for (let i = 32; i < 48; i += 4) delete g[i];
  assert.equal(fit().find(m => m.donorMs === 9600)?.drumContinuationDropout, undefined, "missing evidence");
  g.fill(null, 32, 48);
  h.fill(null, 24, 40);
  assert.equal(fit().find(m => m.donorMs === 9600)?.drumContinuationDropout, undefined, "shared break");
});

test("prefer a fitted instrumental phrase that stays consonant after the opening bars", () => {
  const a = song(500, 8, "", 90), b = song(600, 16, "", 90);
  const tones = (part: typeof a, role: string) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("no activity");
    return activity.value.find(s => s.stemType === role)!.beatTones!;
  };
  const note = (pitch: number) => [-20, ...Array.from({ length: 12 }, (_, n) => n === pitch ? 255 : 0)];
  const incoming = tones(b, "other");
  for (let k = 0; k < 32; k++) {
    tones(a, "bass")[8 + k] = note(k < 16 ? 0 : 7);
    tones(a, "other")[8 + k] = note(0);
    tones(a, "vocals")[8 + k] = note(0);
    incoming[16 + k] = note(k < 16 ? 0 : 6); // F# against G after the chord change
    incoming[52 + k] = note(0); // C remains compatible with G
  }
  const fit = (faders = {}, donorClock = clock(600, 90)) =>
    findLivePassages(a, b, clock(500, 90), donorClock, "other", 4000, 5/6, [0], [], false, faders);
  const suspect = () => fit().find(m => m.donorMs === 9600);
  assert.equal(suspect()?.tonalContinuationClash, true, "good entry stays eligible");
  assert.equal(fit()[0]?.donorMs, 31200);
  assert.equal(fit({ bass: 0, vocals: 0 }).length, 0, "no audible harmonic evidence");
  assert.equal(fit({ bass: 0 }).find(m => m.donorMs === 9600)?.tonalContinuationClash, true,
    "the actual vocal can independently clash with the same donor");
  const drift = clock(600, 90);
  for (let k = 35; k < drift.beatGridMs.length; k++) drift.beatGridMs[k]! += 110;
  assert.equal(fit({}, drift).find(m => m.donorMs === 9600)?.tonalContinuationClash, undefined, "unreliable tail mapping");
  incoming.fill(null, 32, 48);
  assert.ok(suspect(), "a musical rest does not change entry eligibility");
  assert.equal(suspect()?.tonalContinuationClash, undefined, "quiet or unmeasured tails are neutral");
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

test("bass fit follows the local bass movement when both donor passages are consonant", () => {
  const a = song(500, 8);
  const b = song(600, 4);
  const tones = (part: ReturnType<typeof song>, stemType: string) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing test measurements.");
    return activity.value.find((stem) => stem.stemType === stemType)!.beatTones!;
  };
  const note = (pitch: number, runnerUp = -1) =>
    [-20, ...Array.from({ length: 12 }, (_, n) => n === pitch ? 255 : n === runnerUp ? 220 : 0)];
  const hostBass = tones(a, "bass");
  const donorBass = tones(b, "bass");
  const verse = [0, 7, 0, 7], chorus = [7, 0, 7, 0];
  for (let i = 0; i < 16; i++) {
    const bar = i >> 2;
    hostBass[8 + i] = note(verse[bar]!);
    hostBass[24 + i] = note(chorus[bar]!);
    donorBass[4 + i] = note(chorus[bar]!);
    donorBass[24 + i] = note(verse[bar]!);
    // C and G are both consonant against the unchanged accompaniment.
    for (const role of ["other", "vocals"]) {
      tones(a, role)[8 + i] = note(0);
      tones(a, role)[24 + i] = note(0);
    }
  }
  const fit = (at: number) => findLivePassages(a, b, host, guest, "bass", at, 5 / 6);
  for (const [at, expected] of [[4000, 14400], [12000, 2400]] as const) {
    const matches = fit(at);
    const rivals = [2400, 14400].map((ms) => matches.find((m) => m.donorMs === ms));
    assert.ok(rivals.every((m) => m?.consonance === 1 && m.clash === 0), "both donor phrases pass harmony");
    assert.equal(matches[0]?.donorMs, expected);
  }
  for (let i = 0; i < 16; i++) {
    const pick = verse[i >> 2]!;
    hostBass[8 + i] = note(pick, pick === 0 ? 7 : 0);
  }
  assert.ok(fit(4000).length > 0, "ambiguous original bass is not a veto");
  assert.ok(fit(4000).every((m) => m.bassMovementFit === null), "ambiguous notes are not movement evidence");
});

test("bass fit verifies the beat containing an offbeat cue without moving playback", () => {
  const matches = findLivePassages(song(500, 8), song(600, 16), host, guest, "bass", 4320, 5/6);
  assert.equal(matches[0]?.entryMs, 4000);
  assert.equal(matches[0]?.fromMs, 4320);
  assert.equal(matches[0]?.offsetMs, 4000);
  assert.equal(Math.round((4320 + matches[0]!.offsetMs) / matches[0]!.stretch), 9984);
});

test("bass fit avoids a measured empty bar, not an intended break or missing analysis", () => {
  const a = song(500, 8, "", 96), b = song(600, 16, "", 96);
  function stem(part: typeof a, role: string) {
    const evidence = part.sections[0]!.passageFingerprint!.stemActivity;
    if (evidence.status !== "measured") throw new Error("missing fixture");
    return evidence.value.find(row => row.stemType === role)!;
  }
  const original = stem(a, "bass");
  const incoming = stem(b, "bass");
  const note = [-24, 255, ...Array(11).fill(0)];
  for (let i = 0; i < 32; i++) {
    for (const role of ["bass", "vocals", "other"]) stem(a, role).beatTones![8 + i] = note;
    incoming.beatTones![16 + i] = note;
    incoming.beatTones![56 + i] = note;
  }
  original.bassBeatRmsDb = original.beatTones!.map(row => row?.[0] ?? null);
  incoming.bassBeatRmsDb = incoming.beatTones!.map(row => row?.[0] ?? null);
  const fit = (donorClock = clock(600, 96)) =>
    findLivePassages(a, b, clock(500, 96), donorClock, "bass", 4000, 5/6);
  const first = () => fit().find(match => match.donorMs === 9600);
  incoming.beatTones!.fill(null, 20, 24);
  incoming.bassBeatRmsDb.fill(null, 20, 24);
  assert.ok(first(), "absent pitch and level measurements are not evidence of silence");
  incoming.bassBeatRmsDb.fill(-80, 20, 24);
  assert.equal(first(), undefined, "a measured empty bar cannot start a fit over active bass");
  original.bassBeatRmsDb.fill(-80, 12, 16);
  original.beatTones!.fill(null, 12, 16);
  assert.ok(first(), "a matching rest is musical");
  incoming.beatTones!.fill(null, 32, 36);
  incoming.bassBeatRmsDb.fill(-80, 32, 36);
  assert.equal(first()?.bassContinuationDropout, true, "clean entry, bass disappears in the next phrase");
  const clean = fit().find(match => match.donorMs === 33600)!;
  assert.ok(clean && fit().indexOf(clean) < fit().findIndex(match => match.donorMs === 9600));
  const drifting = clock(600, 96);
  for (let i = 34; i < drifting.beatGridMs.length; i++) drifting.beatGridMs[i]! += 110;
  assert.equal(fit(drifting).find(match => match.donorMs === 9600)?.bassContinuationDropout, undefined,
    "no continuation claim when the later beat mapping is unreliable");
});



test("bass Fit avoids a proven quiet loop without changing pitch or filling shared rests", () => {
  const a = song(500, 8, "", 120), b = song(600, 16, "", 120);
  const levels = (part: typeof a) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing fixture");
    const row = activity.value.find(x => x.stemType === "bass")!;
    row.bassBeatRmsDb = Array.from({length:120}, () => -22);
    return row;
  };
  const original = levels(a), donor = levels(b);
  donor.bassBeatRmsDb!.fill(-80, 0, 12);
  const runway = { recipient: a, donor: b, host: clock(500, 120), guest: clock(600, 120),
    recipientAssetId: original.stemAssetId, donorAssetId: donor.stemAssetId };
  const entry = (at: number, shift = -2): LivePassage => ({
    fromMs: 4000, entryMs: 4000, donorMs: at, offsetMs: at * (5/6) - 4000,
    stretch: 5/6, shift, maxDriftMs: 0, activeBeats: 16, consonance: .9, clash: 0,
    rhythm: 1, drumAccentFit: null, bassMovementFit: null,
  });
  const first = entry(53160), longer = entry(12000);
  const choose = (fits = [first, longer], context = runway) =>
    chooseLiveBassPassage(fits, 4000, 66000, undefined, context)?.entryMs;
  assert.equal(choose(), 12000);
  assert.equal(choose([first, entry(12000, 0)]), 53160, "do not change the pitch to avoid a wrap");
  assert.equal(choose([first, {...longer, bassContinuationDropout: true}]), 53160);
  assert.equal(choose([first, longer], {...runway, donorAssetId:"stale-donor"}), 53160);
  original.bassBeatRmsDb!.fill(-80, 29, 31);
  assert.equal(choose(), 53160, "do not fill the measured shared break");
  original.bassBeatRmsDb!.fill(-22, 29, 31);
  donor.bassBeatRmsDb!.fill(-22, 0, 12);
  assert.equal(choose(), 53160, "a loop with active bass does not trigger the preference");
});

test("vocal Fit catches a verified future drum dropout on the selected route only", () => {
  const a = song(500, 8, "", 80), b = song(600, 16, "", 80), drum = song(600, 0, "", 80);
  function levels(part: typeof a, id: string, db: number) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing measurements");
    const stem = activity.value.find(s => s.stemType === "drums")!;
    stem.stemAssetId = id;
    return stem.drumBeatRmsDb = Array<number | null>(part.beatGridMs.length - 1).fill(db);
  }
  const leadRms = levels(a, "lead-drums", -24), drumRms = levels(drum, "saved-drums", -20);
  const route = { part: drum, originalAssetId: "lead-drums", stemAssetId: "saved-drums",
    offsetMs: 2000, stretch: 5/6, startsAtMs: 1000 };
  const h = clock(500, 80), g = clock(600, 80);
  let rejected = 0;
  const fit = (current = route, faders = {}) =>
    findLivePassages(a, b, h, g, "vocals", 2300, 5/6, [0], [], true, faders, current,
      () => { rejected++; });
  assert.equal(fit()[0]?.entryMs, 4000);
  drumRms.fill(-83, 15, 19);
  assert.deepEqual(fit(), []);
  assert.equal(rejected, 1);
  assert.equal(fit(route, { drums: 0 })[0]?.entryMs, 4000, "a deliberate mute remains the user's choice");
  assert.equal(fit({ ...route, stemAssetId: "old-stem" })[0]?.entryMs, 4000, "unverified stale asset is not silence");
  assert.equal(fit({ ...route, startsAtMs: 8000 })[0]?.entryMs, 4000, "not routed yet");
  leadRms.fill(-83, 11, 15);
  assert.equal(fit()[0]?.entryMs, 4000, "a verified shared break is musical");
  leadRms.fill(-24, 11, 15);
  drumRms[17] = null;
  assert.equal(fit()[0]?.entryMs, 4000, "missing data does not extend a measured dropout");
  drumRms[17] = -83;
  const activity = a.sections[0]!.passageFingerprint!.stemActivity;
  if (activity.status !== "measured") throw new Error("Missing measurements");
  for (const stem of activity.value) stem.beatTones?.copyWithin(32, 8, 24);
  a.voicedPhraseIntervals.push({ startMs: 16000, endMs: 23500, confidence: .95 });
  assert.equal(fit()[0]?.entryMs, 16000, "another qualifying phrase can keep the selected drums");
  assert.equal(route.offsetMs, 2000, "drum routing is not changed by vocal Fit");
});

test("drum Fit chooses an already-qualified route that can support a later vocal", () => {
  const a = song(500, 24, "", 85), b = song(600, 16, "", 85);
  function levels(part: typeof a, id: string) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing measured drums");
    const stem = activity.value.find(s => s.stemType === "drums")!;
    stem.stemAssetId = id;
    return stem.drumBeatRmsDb = Array<number | null>(part.beatGridMs.length - 1).fill(-22);
  }
  const leadRms = levels(a,"lead"), donorRms = levels(b,"guest");
  const base = findLivePassages(song(500, 8), song(600, 16), host, guest, "drums", 4000, 5/6)[0]!;
  assert.ok(base);
  const routes = [24_000, 11_400, 1_200].map(ms => ({ ...base, offsetMs: ms * base.stretch - 1000 }));
  const runway = { recipient: a, donor: b, clock: clock(500,85), recipientAssetId: "lead", donorAssetId: "guest" };
  donorRms.fill(-83,62,67);
  donorRms.fill(null,41,60);
  const fit = (r = runway) => chooseLiveDrumPassage(routes,1000,50_400,undefined,r)?.entryMs;
  assert.equal(fit(),1200, "positive runway beats a dropout and an unmeasured alternate");
  assert.equal(fit({ ...runway, donorAssetId: "stale" }),24000, "no evidence cannot change the choice");
  leadRms.fill(-80,24,40);
  assert.equal(fit(),24000, "do not fix a shared or deliberate musical break");
  leadRms.fill(-22,24,40);
  assert.equal(chooseLiveDrumPassage(routes.slice(0,2),1000,50_400,undefined,runway)?.entryMs,24000,
    "preserve ordinary Fit if there is no verified better option");
});

test("drum Fit can avoid a short measured donor rest over a driving vocal section", () => {
  const lead = song(500, 24, "", 85), donor = song(600, 16, "", 85);
  function drums(part: typeof lead, id: string) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing measured drums");
    const stem = activity.value.find(s => s.stemType === "drums")!;
    stem.stemAssetId = id;
    stem.drumBeatRmsDb = Array<number | null>(part.beatGridMs.length - 1).fill(-22);
    return stem;
  }
  const a = drums(lead, "lead"), b = drums(donor, "donor");
  const fine = Array.from({length: 84}, () => Array<number>(12).fill(-22) as number[] | null);
  // The coarse beat is loud, but its middle is a measured half-beat rest.
  fine[62]!.fill(-75, 2, 11);
  b.drumSubBeatRmsDb = fine;
  const base = findLivePassages(song(500, 8), song(600, 16), host, guest, "drums", 4000, 5/6)[0]!;
  const routes = [24_000, 1_200].map(offset => ({ ...base, offsetMs: offset * base.stretch - 1000 }));
  const runway = { recipient: lead, donor, clock: clock(500, 85), recipientAssetId: "lead", donorAssetId: "donor" };
  const fit = () => chooseLiveDrumPassage(routes, 1000, 50_400, undefined, runway)?.entryMs;
  assert.equal(fit(), 1_200);
  fine[24] = null;
  assert.equal(fit(), 24_000, "do not substitute unmeasured detail");
  fine[24] = Array<number>(12).fill(-22);
  a.drumBeatRmsDb!.fill(-80, 24, 40);
  assert.equal(fit(), 24_000, "honor the lead's own break");
  a.drumBeatRmsDb!.fill(-22);
  delete b.drumSubBeatRmsDb;
  assert.equal(fit(), 24_000, "preserve picks on older analysis");
});

test("drum Fit prefers verified runway over a donor that ends during the lead groove", () => {
  const lead = song(500, 8, "", 85), donor = song(600, 16, "", 85);
  function levels(part: typeof lead, id: string, db: number) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing measured drums");
    const stem = activity.value.find(s => s.stemType === "drums")!;
    stem.stemAssetId = id;
    return stem.drumBeatRmsDb = Array<number | null>(part.beatGridMs.length - 1).fill(db);
  }
  const leadLevels = levels(lead, "lead", -22);
  const donorLevels = levels(donor, "donor", -24);
  const base = findLivePassages(song(500, 8), song(600, 16), host, guest, "drums", 4000, 5/6)[0]!;
  const routes = [36_000, 600].map(offset => ({ ...base, offsetMs: offset * base.stretch - 1000 }));
  const runway = { recipient: lead, donor, clock: clock(500, 85), recipientAssetId: "lead", donorAssetId: "donor" };
  const fit = (sourceLength = 49_200) => chooseLiveDrumPassage(routes, 1000, sourceLength, undefined, runway)?.entryMs;
  assert.equal(fit(), 600, "choose already-eligible drums with measured activity past the first donor's end");
  assert.equal(fit(60_000), 36_000, "do not reorder when the ordinary choice lasts");
  donorLevels.fill(null, 24, 34);
  assert.equal(fit(), 36_000, "unknown alternate drums are not evidence");
  donorLevels.fill(-24);
  leadLevels.fill(-67, 24, 35);
  assert.equal(fit(), 36_000, "a quiet lead tail does not require more drums");
});

test("drum Fit preserves recurring fills separated by quiet beats", () => {
  const lead = song(500, 8, "", 85), donor = song(600, 16, "", 85);
  function levels(part: typeof lead, id: string, db: number) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("Missing measured drums");
    const stem = activity.value.find(s => s.stemType === "drums")!;
    stem.stemAssetId = id;
    return stem.drumBeatRmsDb = Array<number | null>(part.beatGridMs.length - 1).fill(db);
  }
  const leadLevels = levels(lead,"lead",-60), donorLevels = levels(donor,"donor",-24);
  const base = findLivePassages(song(500, 8), song(600, 16), host, guest, "drums", 4000, 5/6)[0]!;
  const routes = [12_000, 600].map(offset => ({ ...base, offsetMs: offset * base.stretch - 1000 }));
  const runway = { recipient: lead, donor, clock: clock(500,85), recipientAssetId: "lead", donorAssetId: "donor" };
  // Lead hits at beats 21 and 25. The first route drops the second.
  leadLevels[21] = leadLevels[25] = -32;
  donorLevels[43] = -56;
  const fit = () => chooseLiveDrumPassage(routes,1000,50_400,undefined,runway)?.entryMs;
  assert.equal(fit(),600);
  donorLevels[24] = null;
  assert.equal(fit(),12_000, "no verified replacement for both accents");
  donorLevels[24] = -24;
  donorLevels[43] = null;
  assert.equal(fit(),12_000, "missing evidence is not a dropped hit");
  donorLevels[43] = -56;
  leadLevels[25] = -60;
  assert.equal(fit(),12_000, "a single hit is not a repeating sparse pattern");
});

test("instrument Fit favors evidence through the next phrase without calling unknown notes silence", () => {
  const a = song(500, 8, "", 100), b = song(600, 16, "", 100);
  const notes = (part: typeof a, role: string) => {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw new Error("no activity");
    return activity.value.find(s => s.stemType === role)!.beatTones!;
  };
  const tonic = [-20, 255, ...Array(11).fill(0)];
  for (const role of ["bass", "vocals", "other"]) notes(a, role).fill(tonic, 8, 40);
  const donor = notes(b, "other");
  donor.fill(tonic, 16, 32);  // good opening but unmeasured next phrase
  donor.fill(tonic, 48, 80);  // two measured phrases
  donor.fill(tonic, 83, 99);  // good opening near the end of the grid
  const fit = (r = clock(600, 100)) =>
    findLivePassages(a, b, clock(500, 100), r, "other", 4000, 5/6);
  const at = (beat: number, matches = fit()) => matches.find(m => m.donorMs === beat * 600);
  assert.ok(at(16), "a short or unmeasured ending remains an option");
  assert.ok(at(83), "a short donor can still serve as a deliberate short blend");
  assert.equal(at(16)?.instrumentContinuationVerified, undefined);
  assert.equal(at(83)?.instrumentContinuationVerified, undefined);
  assert.equal(at(48)?.instrumentContinuationVerified, true);
  const r = fit();
  assert.ok(r.indexOf(at(48,r)!) < r.indexOf(at(16,r)!));
  assert.ok(r.indexOf(at(48,r)!) < r.indexOf(at(83,r)!));
  notes(a,"other").fill(null, 24, 40);
  assert.equal(at(48)?.instrumentContinuationVerified, undefined, "a lead break does not call for more instrumentation");
});

test("instrument Fit prefers measured level through the next phrase, not just chroma", () => {
  const a = song(500, 8, "", 110), b = song(600, 16, "", 110);
  const tone = (db: number) => [db, 255, ...Array(11).fill(0)];
  function notes(part: typeof a, role: string) {
    const activity = part.sections[0]!.passageFingerprint!.stemActivity;
    if (activity.status !== "measured") throw Error("Missing measurement");
    return activity.value.find(stem => stem.stemType === role)!.beatTones!;
  }
  for (const role of ["bass", "vocals", "other"]) notes(a, role).fill(tone(-28), 8, 40);
  const donor = notes(b, "other");
  donor.fill(tone(-28), 16, 49);
  donor.fill(tone(-29), 60, 100);
  const fit = () => findLivePassages(a, b, clock(500, 110), clock(600, 110), "other", 4000, 5/6);
  assert.equal(fit()[0]?.donorMs, 9600);
  donor.fill(tone(-46), 32, 45);
  const ranked = fit(), first = ranked[0];
  assert.ok(first && first.donorMs >= 35000, "audible measured alternative outranks the thin passage");
  assert.ok(ranked.some(m => m.donorMs === 9600), "the original remains an option");
  donor.fill(null, 32, 36);
  donor.fill(tone(-28), 36, 45);
  assert.equal(fit()[0]?.donorMs, 9600, "unknown rows do not trigger the quiet-run rule");
  const activity = b.sections[0]!.passageFingerprint!.stemActivity;
  if (activity.status !== "measured") throw Error("Missing donor measurement");
  const measured = activity.value.find(stem => stem.stemType === "other")!;
  // Typical analyzer output: digital silence has RMS but no tonal vector.
  donor[35] = tone(-28);
  const isolatedLevels = donor.map(row => row?.[0] ?? null);
  measured.otherBeatRmsDb = isolatedLevels;
  isolatedLevels.fill(-120, 32, 35);
  assert.ok(fit()[0]!.donorMs >= 35000, "measured silence without chroma must not beat a sustained donor");
  // An alternate should not fill a deliberate rest just to repair that gap.
  notes(a, "other").fill(tone(-56), 37, 38);
  donor[45] = null;
  isolatedLevels[45] = -120;
  assert.equal(fit()[0]?.donorMs, 9600, "a measured rest should stay quiet");
  notes(a, "other").fill(tone(-28), 37, 38);
  delete measured.otherBeatRmsDb;
  donor.fill(tone(-46), 32, 45);
  notes(a, "other").fill(tone(-56), 24, 40);
  assert.equal(fit()[0]?.donorMs, 9600, "a quiet lead does not require extra instrumentation");
});

test("a failed paused fit suggests only a verified later cue on the same clock", () => {
  const seen: number[] = [];
  const found = suggestLaterInstrumentCueMs(2_600, 90_000, 120, cue => {
    seen.push(cue);
    return cue === 7_000;
  });
  assert.equal(found, 7_000);
  assert.deepEqual(seen, [3_000, 5_000, 7_000]);
  seen.length = 0;
  assert.equal(suggestLaterInstrumentCueMs(0, 200_000, 300, cue => { seen.push(cue); return false; }), null);
  assert.equal(seen.length, 30);
  assert.equal(seen.at(-1), 59_000);
  assert.equal(suggestLaterInstrumentCueMs(0, 6_900, 120, cue => cue === 7_000), null);
  assert.equal(suggestLaterInstrumentCueMs(0, 30_000, null, () => true), null);
});

test("pitch-only vocal fit keeps the exact saved entry and source offset", () => {
  const candidates = findLivePassages(song(500,8), song(600,16),
    host,guest,"vocals",2300,5/6,[0,-1,1,-2,2,-3,3,-4,4]);
  const first = candidates.find(m => m.entryMs > 3100)!;
  assert.ok(first);
  const anchor = Math.max(2300, first.fromMs+15, first.entryMs-200);
  const saved = { anchor, entry:Math.round((anchor+first.offsetMs)/first.stretch),shift:first.shift };
  const variant = first.shift === -4 ? -2 : -4;
  assert.equal(sameVocalTakePitch([first,{...first,shift:variant}],2300,saved),variant);
  assert.equal(sameVocalTakePitch([first,{...first,shift:variant,offsetMs:first.offsetMs+50}],2300,saved),null);
  assert.equal(sameVocalTakePitch([first,{...first,shift:variant,entryMs:first.entryMs+150}],2300,saved),null);
});
