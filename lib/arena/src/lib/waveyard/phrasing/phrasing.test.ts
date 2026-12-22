/**
 * The phrasing module's own tests.
 *
 * The controls are generated from a written score, so the truth is the
 * score: each test says what was put in and what the module has to say
 * about it.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { analyseVocal } from "./analysis.ts";
import { buildControls, controlById, controlToInput } from "./controls.ts";
import { fitPhraseToBacking } from "./fit.ts";
import type { PhraseVerdict } from "./types.ts";

/** The verdict the module gave a phrase. */
function verdictOf(
  report: ReturnType<typeof fitPhraseToBacking>,
  phraseIndex: number,
): PhraseVerdict {
  return report.phrases[phraseIndex]?.verdict ?? "insufficient-evidence";
}

test("controls: the generated set covers the five required styles", () => {
  const controls = buildControls();
  const ids = controls.map((control) => control.id);
  assert.ok(ids.includes("rap-syncopation"), "rap syncopation");
  assert.ok(ids.includes("variable-tempo-funk"), "variable-tempo funk");
  assert.ok(ids.includes("sustained-singing"), "sustained singing");
  assert.ok(ids.includes("dense-verse"), "dense verses");
  assert.ok(ids.includes("sparse-backing"), "sparse backing");
  assert.ok(controls.length >= 7, "the misplacement and crowding controls are there too");
});

test("on-grid: a vocal on the backing's beats is aligned and nothing is recommended", () => {
  const control = controlById("on-grid");
  const report = fitPhraseToBacking(controlToInput(control));
  assert.ok(report.diagnostics.gridUsable, "the backing has a grid");
  assert.equal(report.phrases.length, 2, "two phrases");
  for (const entry of report.phrases) {
    assert.equal(entry.verdict, "aligned", `phrase ${entry.phrase.index} is aligned`);
    assert.ok(
      Math.abs(entry.evidence.medianDeviationMs) < 30,
      `phrase ${entry.phrase.index} deviation ${entry.evidence.medianDeviationMs}`,
    );
  }
  assert.deepEqual(report.recommendations, [], "nothing to recommend");
});

test("rap-syncopation: a consistent offbeat is intent, not a fault", () => {
  const control = controlById("rap-syncopation");
  const report = fitPhraseToBacking(controlToInput(control));
  assert.ok(report.diagnostics.gridUsable);
  for (const entry of report.phrases) {
    assert.equal(
      entry.verdict,
      "rhythmic-intent",
      `phrase ${entry.phrase.index} is intent, got ${entry.verdict}`,
    );
    assert.ok(entry.evidence.metricOffset, "the offset is a subdivision of the metre");
    assert.ok(
      Math.abs(entry.evidence.medianDeviationMs - 250) < 40,
      `the offbeat is half a beat, measured ${entry.evidence.medianDeviationMs}`,
    );
  }
  // The whole point: a syncopated delivery must not be "fixed".
  assert.deepEqual(report.recommendations, [], "a deliberate offbeat is left alone");
});

test("misplaced-phrase: one phrase placed off the metre is found, and its neighbours are not", () => {
  const control = controlById("misplaced-phrase");
  const report = fitPhraseToBacking(controlToInput(control));
  assert.ok(report.diagnostics.gridUsable);
  assert.equal(report.phrases.length, 3, "three phrases");

  assert.equal(verdictOf(report, 1), "misplaced", "the shifted phrase is misplaced");
  assert.notEqual(verdictOf(report, 0), "misplaced", "the first phrase is not");
  assert.notEqual(verdictOf(report, 2), "misplaced", "the third phrase is not");

  const misplaced = report.phrases[1];
  assert.ok(
    Math.abs((misplaced?.evidence.medianDeviationMs ?? 0) - 205) < 45,
    `the shift is measured, got ${misplaced?.evidence.medianDeviationMs}`,
  );
  assert.ok(
    !misplaced?.evidence.metricOffset,
    "205 ms is not on a subdivision of a 500 ms beat",
  );
  assert.ok(
    Math.abs(misplaced?.evidence.neighbourPhaseDeltaMs ?? 0) > 100,
    "the phrase is isolated from its neighbours",
  );
});

test("misplaced-phrase: the recommendation is ranked, bounded and explains itself", () => {
  const control = controlById("misplaced-phrase");
  const report = fitPhraseToBacking(controlToInput(control));

  assert.equal(report.recommendations.length, 1, "exactly one thing to change");
  const recommendation = report.recommendations[0];
  assert.ok(recommendation);
  assert.equal(recommendation.rank, 1);
  assert.equal(recommendation.verdict, "misplaced");
  assert.ok(recommendation.confidence > 0.5, `confidence ${recommendation.confidence}`);
  assert.ok(recommendation.reason.length > 20, "the reason explains itself");
  assert.ok(recommendation.evidence.length >= 3, "the evidence is listed");

  // The move is bounded, and it moves the phrase earlier.
  assert.ok(recommendation.shiftMs < 0, "the phrase moves earlier");
  assert.ok(
    Math.abs(recommendation.shiftMs) <= 120,
    `the move is inside the bound, got ${recommendation.shiftMs}`,
  );
  assert.equal(recommendation.bounds.minShiftMs, -120);
  assert.equal(recommendation.bounds.maxShiftMs, 120);

  // The bounds are real: source and target describe the same phrase.
  const phrase = report.phrases[1]?.phrase;
  assert.ok(phrase);
  assert.equal(recommendation.source.startMs, phrase.startMs);
  assert.equal(recommendation.source.endMs, phrase.endMs);
  assert.equal(
    Math.round(recommendation.target.startMs - recommendation.source.startMs),
    Math.round(recommendation.shiftMs),
    "the target is the source moved by the shift",
  );
  assert.equal(
    Math.round(recommendation.target.endMs - recommendation.source.endMs),
    Math.round(recommendation.shiftMs),
    "the phrase keeps its length",
  );

  // Nothing is inserted and nothing is split.
  assert.match(recommendation.preserves.articulation, /no syllable is re-quantised/);
  assert.match(recommendation.preserves.pauses, /nothing is inserted/);
});

test("variable-tempo-funk: a drifting backing produces no false positives", () => {
  const control = controlById("variable-tempo-funk");
  const report = fitPhraseToBacking(controlToInput(control));
  assert.ok(report.diagnostics.gridUsable, "the drifting backing still has a grid");
  assert.ok(
    report.backing.grid?.variableTempo === true,
    "the module can see that the tempo moved",
  );
  for (const entry of report.phrases) {
    assert.notEqual(
      entry.verdict,
      "misplaced",
      `phrase ${entry.phrase.index} must not be called misplaced`,
    );
    assert.notEqual(entry.verdict, "timing-scatter", `phrase ${entry.phrase.index}`);
    assert.ok(
      Math.abs(entry.evidence.medianDeviationMs) < 45,
      `the deviation stays small, got ${entry.evidence.medianDeviationMs}`,
    );
  }
  assert.deepEqual(report.recommendations, [], "nothing to recommend");
});

test("sustained-singing: held notes are recognised, protected and left alone", () => {
  const control = controlById("sustained-singing");
  const report = fitPhraseToBacking(controlToInput(control));
  const analysis = report.vocal;

  const sustained = analysis.groups.filter((group) => group.kind === "sustained");
  assert.ok(sustained.length >= 4, `held notes are recognised, got ${sustained.length}`);
  for (const group of sustained) {
    assert.ok(group.sustainScore > 0.5, `group ${group.index} reads as sustained`);
    assert.ok(group.articulationProtected, "a held note must not be disturbed");
  }
  for (const entry of report.phrases) {
    assert.notEqual(entry.verdict, "rushed", `phrase ${entry.phrase.index} is not rushed`);
    assert.notEqual(entry.verdict, "crowded", `phrase ${entry.phrase.index} is not crowded`);
    assert.notEqual(entry.verdict, "misplaced", `phrase ${entry.phrase.index}`);
  }
  assert.deepEqual(report.recommendations, [], "nothing to recommend");
});

test("dense-verse: eighth notes are not mistaken for rushing", () => {
  const control = controlById("dense-verse");
  const report = fitPhraseToBacking(controlToInput(control));
  for (const entry of report.phrases) {
    assert.notEqual(entry.verdict, "rushed", `phrase ${entry.phrase.index} is not rushed`);
    assert.notEqual(entry.verdict, "timing-scatter", `phrase ${entry.phrase.index}`);
    assert.ok(
      entry.evidence.compressionRatio === null || entry.evidence.compressionRatio > 0.93,
      `the phrase fills the metre, got ${entry.evidence.compressionRatio}`,
    );
  }
  assert.deepEqual(report.recommendations, [], "nothing to recommend");
});

test("sparse-backing: no grid means no claim", () => {
  const control = controlById("sparse-backing");
  const report = fitPhraseToBacking(controlToInput(control));
  assert.equal(report.diagnostics.gridUsable, false, "there is no metre to measure against");
  assert.ok(report.diagnostics.gridReason, "the module says why");
  for (const entry of report.phrases) {
    assert.equal(entry.verdict, "insufficient-evidence");
  }
  assert.deepEqual(report.recommendations, [], "nothing is invented");
});

test("crowded-phrase: a note held across the downbeat crowds it", () => {
  const control = controlById("crowded-phrase");
  const report = fitPhraseToBacking(controlToInput(control));
  const entry = report.phrases[0];
  assert.equal(entry?.verdict, "crowded", `got ${entry?.verdict}`);
  assert.ok((entry?.evidence.maskedDownbeats ?? 0) >= 1, "the downbeat is covered");
  assert.ok((entry?.evidence.downbeatsInPhrase ?? 0) >= 1, "the phrase contains a downbeat");
});

test("the module separates a misplaced phrase from rhythmic intent", () => {
  const intent = fitPhraseToBacking(controlToInput(controlById("rap-syncopation")));
  const misplaced = fitPhraseToBacking(controlToInput(controlById("misplaced-phrase")));

  const intentEvidence = intent.phrases[0]?.evidence;
  const misplacedEvidence = misplaced.phrases[1]?.evidence;
  assert.ok(intentEvidence && misplacedEvidence);

  // Both are off the grid by a similar amount. What separates them is
  // whether the offset is a subdivision and whether the neighbours agree.
  assert.ok(
    Math.abs(Math.abs(intentEvidence.medianDeviationMs) - Math.abs(misplacedEvidence.medianDeviationMs)) < 90,
    "the two are off the grid by a comparable amount",
  );
  assert.equal(intentEvidence.metricOffset, true, "the offbeat is on the metre");
  assert.equal(misplacedEvidence.metricOffset, false, "the misplaced phrase is not");
  assert.equal(intent.recommendations.length, 0, "intent is left alone");
  assert.equal(misplaced.recommendations.length, 1, "the misplacement is reported");
});

test("the module reports the shape of the vocal it was given", () => {
  const control = controlById("on-grid");
  const analysis = analyseVocal(control.vocal, control.sampleRate);
  // Each note is its own run of sound; the rests between them are pauses,
  // so the notes stay in one phrase.
  assert.equal(analysis.groups.length, 8, "eight runs of sound");
  assert.equal(analysis.phrases.length, 2, "two phrases");
  assert.ok(analysis.attackCount >= 8, `the attacks are counted, got ${analysis.attackCount}`);
  const kinds = new Set(analysis.groups.map((group) => group.kind));
  assert.ok(kinds.has("phrase-ending"), "the last group of a phrase is its ending");
  assert.ok(analysis.voicedRatio > 0.05 && analysis.voicedRatio < 0.6, "the voiced ratio is measured");
  for (const gap of analysis.gaps) {
    assert.ok(["breath", "pause", "rest"].includes(gap.kind));
  }
});

test("pickup: a short note that anticipates the downbeat is labelled as one", () => {
  const control = controlById("pickup");
  const report = fitPhraseToBacking(controlToInput(control));
  const pickups = report.vocal.groups.filter((group) => group.kind === "pickup");
  assert.equal(pickups.length, 2, `both pickups are found, got ${pickups.length}`);
  for (const pickup of pickups) {
    assert.ok(pickup.pickupScore > 0.5, `the pickup is confident, got ${pickup.pickupScore}`);
    assert.ok(pickup.articulationProtected, "a pickup is never split from its group");
    assert.ok(pickup.durationMs < 250, "a pickup is short");
  }
  // The pickup sits before the beat and is not on it.
  const first = pickups[0];
  assert.ok(first);
  assert.ok(first.startMs < 2000, `the pickup anticipates the downbeat, got ${first.startMs}`);
  // A pickup is off the grid on purpose, so it does not drag the phrase's
  // own phase away from the metre.
  for (const entry of report.phrases) {
    assert.equal(entry.verdict, "aligned", `phrase ${entry.phrase.index} is aligned`);
  }
  assert.deepEqual(report.recommendations, [], "nothing to recommend");
});

test("rests: the module tells a rest from a pause and from a breath", () => {
  const control = controlById("pickup");
  const report = fitPhraseToBacking(controlToInput(control));
  const kinds = report.vocal.gaps.map((gap) => gap.kind);
  assert.ok(kinds.includes("breath"), "the gap inside a pickup is a breath");
  assert.ok(kinds.includes("pause"), "the gap between notes is a pause");
  assert.ok(kinds.includes("rest"), "the gap between phrases is a rest");
  // A rest is a real break; a breath is not.
  for (const gap of report.vocal.gaps) {
    if (gap.kind === "rest") assert.ok(gap.durationMs >= 400, "a rest is at least the phrase gap");
    if (gap.kind === "breath") assert.ok(gap.durationMs < 250, "a breath is short");
  }
});

test("accents: the backing's structural accents are found, and the downbeats are marked", () => {
  const control = controlById("on-grid");
  const report = fitPhraseToBacking(controlToInput(control));
  const accents = report.backing.accents;
  assert.ok(accents.length >= 4, `the accents are found, got ${accents.length}`);
  assert.ok(accents.some((accent) => accent.onDownbeat), "the downbeats are marked");
  for (const accent of accents) {
    assert.ok(accent.strength > 0 && accent.strength <= 1, "the accent strength is normalised");
  }
});

test("harmonic changes: a chord change is measured from the audio", () => {
  const control = controlById("harmonic-change");
  const report = fitPhraseToBacking(controlToInput(control));
  const changes = report.backing.harmonicChanges;
  assert.equal(changes.length, 1, `one chord change is found, got ${changes.length}`);
  assert.equal(changes[0]?.source, "detected");
  assert.ok((changes[0]?.timeMs ?? 0) > 5000 && (changes[0]?.timeMs ?? 0) < 7000, "the change is where it happens");
  assert.ok(
    report.vocal.phrases.some((phrase) => phrase.crossesHarmonicChange),
    "the phrase that crosses the change says so",
  );
});

test("harmonic changes: a supplied timeline is used as given", () => {
  const control = controlById("on-grid");
  const report = fitPhraseToBacking({
    ...controlToInput(control),
    harmonyEvents: [
      { startMs: 1500, label: "F" },
      { startMs: 6000, label: "G" },
    ],
  });
  const changes = report.backing.harmonicChanges;
  assert.equal(changes.length, 2);
  assert.equal(changes[0]?.source, "supplied");
  assert.equal(changes[0]?.label, "F");
  assert.equal(changes[1]?.timeMs, 6000);
});

test("subdivided backing: the grid stays on the beat, not on the hats", () => {
  const control = controlById("subdivided-backing");
  const report = fitPhraseToBacking(controlToInput(control));
  const periodMs = report.backing.grid?.beatPeriodMs ?? 0;
  // The beat is 500 ms and the hats are at 250 ms. A grid that falls onto
  // the hats is on the wrong metrical level, and every phrase would read
  // as displaced from a metre nobody is singing against.
  assert.ok(
    Math.abs(periodMs - 500) < 50,
    `the grid stays on the 500 ms beat, got ${periodMs.toFixed(1)} ms`,
  );
  for (const entry of report.phrases) {
    assert.equal(entry.verdict, "aligned", `phrase ${entry.phrase.index} is aligned`);
  }
  assert.deepEqual(report.recommendations, [], "nothing to recommend");
});

test("the module is fast enough for a complete song", () => {
  const control = controlById("dense-verse");
  const scale = 20;
  const vocal = new Float32Array(control.vocal.length * scale);
  const backing = new Float32Array(control.backing.length * scale);
  for (let index = 0; index < scale; index += 1) {
    vocal.set(control.vocal, index * control.vocal.length);
    backing.set(control.backing, index * control.backing.length);
  }
  const started = Date.now();
  const report = fitPhraseToBacking({
    vocal,
    backing,
    sampleRate: control.sampleRate,
  });
  const elapsed = Date.now() - started;
  const minutes = vocal.length / control.sampleRate / 60;
  assert.ok(report.phrases.length > 0, "it analysed the whole thing");
  assert.ok(
    elapsed < 10_000,
    `a ${minutes.toFixed(1)}-minute song took ${elapsed} ms`,
  );
  assert.ok(report.diagnostics.durationMs <= elapsed + 50, "the module reports its own cost");
});

test("the module never returns modified audio", () => {
  const control = controlById("misplaced-phrase");
  const report = fitPhraseToBacking(controlToInput(control));
  const serialised = JSON.stringify(report);
  assert.ok(!serialised.includes("pcm"), "no audio is attached to the report");
  assert.ok(
    !("audio" in report) && !("render" in report) && !("output" in report),
    "the report is measurements and recommendations only",
  );
});
