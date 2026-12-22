/**
 * Generated controls for the phrasing module.
 *
 * These are **synthetic**: a drum pattern and a voice-like tone line with
 * known ground truth, so the module's judgement can be checked against
 * what was actually put in. They are controls, not a substitute for real
 * audio — the point of each one is a specific question the module has to
 * get right.
 *
 * Every control is generated from a written score, so the truth is the
 * score, not a re-reading of the module's own output.
 */

import type { PhraseFitInput } from "./types.ts";

/** The sample rate every control is rendered at. */
export const CONTROL_SAMPLE_RATE = 22_050;

/** One generated control, with the truth it was built to test. */
export type PhrasingControl = {
  id: string;
  /** What question the control asks. */
  question: string;
  backing: Float32Array;
  vocal: Float32Array;
  sampleRate: number;
  durationMs: number;
  truth: {
    /** Phrase indices that must be reported as misplaced. */
    misplacedPhrases: number[];
    /** Phrase indices that must be reported as rhythmic intent or aligned. */
    intentPhrases: number[];
    /** Phrase indices that must be reported as crowded. */
    crowdedPhrases: number[];
    /** Phrase indices that must be reported as rushed. */
    rushedPhrases: number[];
    /** Whether the module should be able to judge against a grid at all. */
    gridUsable: boolean;
    /** Notes that must not be flagged at all. */
    quietPhrases: number[];
  };
};

/** A note in the generated score. */
type ScoreNote = {
  startMs: number;
  durationMs: number;
  /** The pitch of the note, Hz. */
  frequency: number;
  /** 0..1 */
  amplitude: number;
  /** How fast the note decays, dB per 100 ms. */
  decayDbPer100Ms: number;
  /** A gentle vibrato, Hz of pitch deviation. */
  vibratoHz?: number;
};

function secondsToSamples(ms: number, sampleRate: number): number {
  return Math.round((ms / 1000) * sampleRate);
}

/**
 * Render a note into a mono buffer.
 *
 * The envelope is an instant attack with an exponential decay, which is
 * what a sung note does: the level falls away rather than being gated off.
 */
function renderNote(buffer: Float32Array, sampleRate: number, note: ScoreNote): void {
  const start = secondsToSamples(note.startMs, sampleRate);
  const length = secondsToSamples(note.durationMs, sampleRate);
  for (let index = 0; index < length; index += 1) {
    const position = start + index;
    if (position < 0 || position >= buffer.length) continue;
    const timeMs = (index / sampleRate) * 1000;
    // decayDbPer100Ms is in dB per 100 ms.
    const decay = 10 ** (-(note.decayDbPer100Ms * (timeMs / 100)) / 20);
    const vibrato = note.vibratoHz === undefined
      ? 0
      : note.vibratoHz * Math.sin((2 * Math.PI * 5.2 * timeMs) / 1000);
    const phase = (2 * Math.PI * (note.frequency + vibrato) * (index / sampleRate));
    buffer[position] = (buffer[position] ?? 0) + note.amplitude * decay * Math.sin(phase);
  }
}

/**
 * Render a drum click into a mono buffer.
 *
 * A short noise burst with a pitched body: enough spectral content for the
 * onset detector to find, and a clear downbeat to weigh.
 */
function renderClick(
  buffer: Float32Array,
  sampleRate: number,
  timeMs: number,
  amplitude: number,
  frequency: number,
): void {
  const start = secondsToSamples(timeMs, sampleRate);
  const length = Math.round(sampleRate * 0.06);
  let seed = Math.max(1, Math.round(timeMs * 7 + 13));
  for (let index = 0; index < length; index += 1) {
    const position = start + index;
    if (position < 0 || position >= buffer.length) continue;
    seed = (seed * 1_103_515_245 + 12_345) >>> 0;
    const noise = (seed / 0x1_0000_0000 - 0.5) * 2;
    const time = index / sampleRate;
    const body = Math.sin(2 * Math.PI * frequency * time) * Math.exp(-time * 55);
    buffer[position] = (buffer[position] ?? 0) + amplitude * (noise * 0.5 + body * 0.5);
  }
}

/** A backing built from a list of beat times. */
function buildBacking(
  sampleRate: number,
  durationMs: number,
  beats: number[],
  options?: { downbeatEvery?: number; clickAmplitude?: number },
): Float32Array {
  const buffer = new Float32Array(secondsToSamples(durationMs, sampleRate));
  const downbeatEvery = options?.downbeatEvery ?? 4;
  const amplitude = options?.clickAmplitude ?? 0.55;
  beats.forEach((time, index) => {
    const isDownbeat = index % downbeatEvery === 0;
    renderClick(buffer, sampleRate, time, isDownbeat ? amplitude : amplitude * 0.62, isDownbeat ? 90 : 150);
  });
  return buffer;
}

/** A vocal built from a list of notes. */
function buildVocal(
  sampleRate: number,
  durationMs: number,
  notes: ScoreNote[],
): Float32Array {
  const buffer = new Float32Array(secondsToSamples(durationMs, sampleRate));
  for (const note of notes) renderNote(buffer, sampleRate, note);
  return buffer;
}

/** Evenly spaced beats. */
function evenBeats(count: number, periodMs: number, firstMs = 0): number[] {
  return Array.from({ length: count }, (_, index) => firstMs + index * periodMs);
}

/**
 * A backing whose tempo drifts.
 *
 * The beats are placed on a smooth ramp, which is what "variable tempo"
 * means musically: the band pushes and the grid has to follow.
 */
function driftingBeats(count: number, firstPeriodMs: number, lastPeriodMs: number): number[] {
  const beats: number[] = [];
  let time = 0;
  for (let index = 0; index < count; index += 1) {
    beats.push(time);
    const ratio = count <= 1 ? 0 : index / (count - 1);
    const period = firstPeriodMs + (lastPeriodMs - firstPeriodMs) * ratio;
    time += period;
  }
  return beats;
}

/** A default note at a pitch. */
function note(
  startMs: number,
  durationMs: number,
  frequency = 220,
  amplitude = 0.6,
  decayDbPer100Ms = 14,
  vibratoHz?: number,
): ScoreNote {
  return { startMs, durationMs, frequency, amplitude, decayDbPer100Ms, ...(vibratoHz === undefined ? {} : { vibratoHz }) };
}

/**
 * The controls.
 *
 * Each one is a question with an answer the score already knows.
 */
export function buildControls(): PhrasingControl[] {
  return [
    onGridControl(),
    rapSyncopationControl(),
    misplacedPhraseControl(),
    variableTempoFunkControl(),
    sustainedSingingControl(),
    denseVerseControl(),
    sparseBackingControl(),
    crowdedPhraseControl(),
    pickupControl(),
    harmonicChangeControl(),
    subdividedBackingControl(),
  ];
}

/**
 * A vocal with a pickup: a short note that anticipates the downbeat.
 *
 * The pickup is a note of its own, so it has to be told apart from an
 * ordinary note — and it has to stay attached to the group it leads into,
 * because moving one without the other would break the delivery.
 */
function pickupControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(24, periodMs);
  const durationMs = 12_000;
  const notes: ScoreNote[] = [];
  // Each phrase: a pickup 250 ms before the downbeat, then three notes on
  // the beat.
  for (const phraseStart of [2000, 5000]) {
    notes.push(note(phraseStart - 250, 120, 300, 0.5, 20));
    for (let index = 0; index < 3; index += 1) {
      notes.push(note(phraseStart + index * periodMs, 300, 220 + index * 12, 0.6, 14));
    }
  }
  return {
    id: "pickup",
    question: "A short note that anticipates the downbeat is a pickup: it must be labelled as one, attached to the group it leads into, and never left behind.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 1],
    },
  };
}

/**
 * A backing that changes chord half way through.
 *
 * The chord change has to be found from the audio, because the caller did
 * not supply a harmony timeline.
 */
function harmonicChangeControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(24, periodMs);
  const durationMs = 12_000;
  const backing = buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats, { clickAmplitude: 0.45 });
  // C major for the first half, F major for the second.
  const triads = [
    { untilMs: 6000, frequencies: [261.63, 329.63, 392.0] },
    { untilMs: durationMs, frequencies: [174.61, 220.0, 261.63] },
  ];
  for (const triad of triads) {
    for (const frequency of triad.frequencies) {
      const length = Math.round((triad.untilMs / 1000) * CONTROL_SAMPLE_RATE);
      for (let index = 0; index < length; index += 1) {
        const time = index / CONTROL_SAMPLE_RATE;
        const amplitude = 0.14 * Math.min(1, time * 8) * Math.min(1, (length - index) / (CONTROL_SAMPLE_RATE * 0.05));
        backing[index] = (backing[index] ?? 0) + amplitude * Math.sin(2 * Math.PI * frequency * time);
      }
    }
  }
  const notes: ScoreNote[] = [];
  for (const phraseStart of [0, 2500, 5000, 7500]) {
    for (let index = 0; index < 4; index += 1) {
      notes.push(note(phraseStart + index * periodMs, 300, 220 + index * 12, 0.6, 16));
    }
  }
  return {
    id: "harmonic-change",
    question: "A backing that changes chord has to be measured as a harmonic change, and a phrase that crosses it has to say so.",
    backing,
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 1],
    },
  };
}

/** The baseline: a vocal that sits exactly on the backing's beats. */
function onGridControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(24, periodMs);
  const durationMs = 12_000;
  const notes: ScoreNote[] = [];
  // Two phrases, each four notes on the beat, with a bar of rest between.
  for (const phraseStart of [0, 2500]) {
    for (let index = 0; index < 4; index += 1) {
      notes.push(note(phraseStart + index * periodMs, 300, 220 + index * 12, 0.6, 16));
    }
  }
  return {
    id: "on-grid",
    question: "A vocal that lands exactly on the backing's beats must be reported as aligned, with nothing to change.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [],
    },
  };
}

/**
 * A backing whose fastest pulse is not its beat.
 *
 * A kick and a snare on the beat, with eighth-note hats on top of them.
 * The hats are the most *numerous* events, and a grid that fits them
 * instead of the beat is a grid on the wrong metrical level: every vocal
 * phrase then reads as displaced from a metre nobody is singing against.
 *
 * This control exists because a real recording showed exactly that
 * failure — a local grid refinement that searched around the previous
 * window's period kept shrinking it, and a 627 ms beat became a 241 ms
 * grid inside a minute. The grid must stay on the beat.
 */
function subdividedBackingControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(24, periodMs);
  const durationMs = 12_000;
  const backing = buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats);
  // Eighth-note hats, quieter than the beat they sit between.
  for (let index = 0; index < beats.length; index += 1) {
    renderClick(backing, CONTROL_SAMPLE_RATE, (beats[index] ?? 0) + periodMs / 2, 0.2, 6000);
  }
  const notes: ScoreNote[] = [];
  for (const phraseStart of [0, 2500]) {
    for (let index = 0; index < 4; index += 1) {
      notes.push(note(phraseStart + index * periodMs, 300, 220 + index * 12, 0.6, 16));
    }
  }
  return {
    id: "subdivided-backing",
    question: "A backing with eighth-note hats over the beat must still give a grid on the beat, and a vocal on that beat must be reported as aligned.",
    backing,
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [],
    },
  };
}

/**
 * Rap syncopation: every syllable lands on the "and" of the beat.
 *
 * The offset is exactly half a beat — a subdivision of the metre — and the
 * same in every phrase. Quantising it would destroy the delivery, so the
 * module must report intent and change nothing.
 */
function rapSyncopationControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(24, periodMs);
  const durationMs = 12_000;
  const notes: ScoreNote[] = [];
  for (const phraseStart of [0, 2500]) {
    for (let index = 0; index < 4; index += 1) {
      notes.push(note(phraseStart + index * periodMs + periodMs / 2, 200, 180 + index * 10, 0.62, 15));
    }
  }
  return {
    id: "rap-syncopation",
    question: "A vocal that sits consistently on the offbeat is deliberate syncopation, not a fault. It must be reported as intent and left alone.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 1],
    },
  };
}

/**
 * One phrase placed 205 ms late.
 *
 * 205 ms is not a subdivision of a 500 ms beat — the nearest are a quarter
 * (125 ms) and a third (167 ms) — and the phrases around it sit on the
 * beat. This is the control that separates "misplaced" from "intent".
 */
function misplacedPhraseControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(28, periodMs);
  const durationMs = 14_000;
  const notes: ScoreNote[] = [];
  for (let index = 0; index < 4; index += 1) {
    notes.push(note(index * periodMs, 300, 220 + index * 12, 0.6, 16));
  }
  for (let index = 0; index < 4; index += 1) {
    notes.push(note(2705 + index * periodMs, 300, 240 + index * 12, 0.6, 16));
  }
  for (let index = 0; index < 4; index += 1) {
    notes.push(note(5000 + index * periodMs, 300, 200 + index * 12, 0.6, 16));
  }
  return {
    id: "misplaced-phrase",
    question: "One phrase placed 205 ms late, with its neighbours on the beat, must be reported as misplaced and given a bounded move — while the neighbours are left alone.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [1],
      intentPhrases: [0, 2],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 2],
    },
  };
}

/**
 * Variable-tempo funk: the band speeds up, and the vocal follows it.
 *
 * The vocal is exactly on the backing's beats for the whole phrase, so
 * anything the module reports here is a false positive.
 */
function variableTempoFunkControl(): PhrasingControl {
  const beats = driftingBeats(24, 520, 440);
  const durationMs = 12_000;
  const notes: ScoreNote[] = [];
  for (let index = 0; index < 4; index += 1) {
    notes.push(note(beats[index] ?? 0, 300, 220 + index * 12, 0.6, 16));
  }
  for (let index = 8; index < 12; index += 1) {
    notes.push(note(beats[index] ?? 0, 300, 220 + (index - 8) * 12, 0.6, 16));
  }
  return {
    id: "variable-tempo-funk",
    question: "A backing whose tempo drifts under a vocal that follows it must not produce a single false positive: the grid has to be tracked locally.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 1],
    },
  };
}

/**
 * Sustained singing: long held notes with a slow decay.
 *
 * The notes must be recognised as sustained delivery, must not be split,
 * and must not be reported as rushed or crowded.
 */
function sustainedSingingControl(): PhrasingControl {
  const periodMs = 800;
  const beats = evenBeats(20, periodMs);
  const durationMs = 16_000;
  const notes: ScoreNote[] = [];
  for (const phraseStart of [0, 6400]) {
    for (let index = 0; index < 3; index += 1) {
      notes.push(note(phraseStart + index * 1600, 1300, 220 + index * 8, 0.6, 1.5, 2.5));
    }
  }
  return {
    id: "sustained-singing",
    question: "Held notes must be recognised as sustained delivery, protected from being disturbed, and never reported as rushed or crowded.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats, { downbeatEvery: 4 }),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 1],
    },
  };
}

/**
 * A dense verse: eighth notes all the way through.
 *
 * Tight, dense phrasing is the style, not a fault. The module must not
 * call it rushed, and must not recommend relaxing it.
 */
function denseVerseControl(): PhrasingControl {
  const periodMs = 600;
  const beats = evenBeats(24, periodMs);
  const durationMs = 14_400;
  const notes: ScoreNote[] = [];
  for (let index = 0; index < 8; index += 1) {
    notes.push(note(index * 300, 120, 200 + index * 8, 0.58, 22));
  }
  for (let index = 0; index < 8; index += 1) {
    notes.push(note(4800 + index * 300, 120, 200 + index * 8, 0.58, 22));
  }
  return {
    id: "dense-verse",
    question: "Eighth-note phrasing must not be mistaken for rushing, and the module must not propose to relax a passage that is deliberately tight.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [0, 1],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [0, 1],
    },
  };
}

/**
 * A sparse backing: a pad, with no percussion to find a grid on.
 *
 * The honest answer is that there is not enough evidence. The module must
 * say so rather than invent a metre and then judge the vocal against it.
 */
function sparseBackingControl(): PhrasingControl {
  const periodMs = 500;
  const durationMs = 12_000;
  const backing = new Float32Array(secondsToSamples(durationMs, CONTROL_SAMPLE_RATE));
  // A slow pad: a low drone with a gentle tremolo and no attacks at all.
  for (let index = 0; index < backing.length; index += 1) {
    const time = index / CONTROL_SAMPLE_RATE;
    const tremolo = 1 + 0.08 * Math.sin(2 * Math.PI * 0.7 * time);
    backing[index] = 0.32 * tremolo * (Math.sin(2 * Math.PI * 110 * time) + 0.5 * Math.sin(2 * Math.PI * 165 * time));
  }
  const notes: ScoreNote[] = [];
  for (const phraseStart of [0, 2500]) {
    for (let index = 0; index < 4; index += 1) {
      notes.push(note(phraseStart + index * periodMs, 300, 220 + index * 12, 0.6, 16));
    }
  }
  return {
    id: "sparse-backing",
    question: "A backing with no percussion has no measurable metre; the module must report insufficient evidence instead of inventing one.",
    backing,
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [],
      crowdedPhrases: [],
      rushedPhrases: [],
      gridUsable: false,
      quietPhrases: [0, 1],
    },
  };
}

/**
 * A phrase that covers the backing's downbeat without landing on it.
 *
 * The vocal holds a note straight through the accent, so the accent has no
 * room: that is what crowding is.
 */
function crowdedPhraseControl(): PhrasingControl {
  const periodMs = 500;
  const beats = evenBeats(24, periodMs);
  const durationMs = 12_000;
  const notes: ScoreNote[] = [];
  // Three short notes on the beat, then one long note held across the
  // downbeat at 4000 ms.
  notes.push(note(0, 200, 220, 0.6, 18));
  notes.push(note(500, 200, 230, 0.6, 18));
  notes.push(note(1000, 200, 240, 0.6, 18));
  notes.push(note(1500, 2600, 250, 0.62, 2, 2));
  return {
    id: "crowded-phrase",
    question: "A note held across the backing's downbeat crowds it, and the module must say so rather than call the phrase aligned.",
    backing: buildBacking(CONTROL_SAMPLE_RATE, durationMs, beats),
    vocal: buildVocal(CONTROL_SAMPLE_RATE, durationMs, notes),
    sampleRate: CONTROL_SAMPLE_RATE,
    durationMs,
    truth: {
      misplacedPhrases: [],
      intentPhrases: [],
      crowdedPhrases: [0],
      rushedPhrases: [],
      gridUsable: true,
      quietPhrases: [],
    },
  };
}

/** The fit input for a control. */
export function controlToInput(control: PhrasingControl): PhraseFitInput {
  return {
    vocal: control.vocal,
    backing: control.backing,
    sampleRate: control.sampleRate,
  };
}

/** The controls, by id. */
export function controlById(id: string): PhrasingControl {
  const control = buildControls().find((candidate) => candidate.id === id);
  if (!control) throw new Error(`unknown phrasing control: ${id}`);
  return control;
}
