/**
 * Generated, non-musical voice fixtures for the vocal fidelity comparator (report-only validation).
 * Analytic harmonic voices with note leaps, rapid glides, vibrato, missing fundamental, onset timing
 * jitter, breath leakage and known injected defects. Every fixture carries its ground truth.
 * No external or private audio is used.
 */
export const FS = 48000;
const TAU = 2 * Math.PI;

export type Injection =
  | { kind: "step"; startS: number; endS: number; cents: number }
  | { kind: "octave"; startS: number; endS: number };

export type Note = { a: number; b: number; midi: number; glideS: number; vibCents: number; vibHz: number; breath: boolean };

export type FixtureSpec = {
  seed: number;
  durationS: number;
  ratio: number;
  missingFundamental: boolean;
  jitterMs: number;
  leapRepeats: boolean;
  breathLeakDb: number | null; // output rest noise level (dBFS); null = none
  injections: Injection[];
  /** Optional delivery envelope: slow swell of this depth (dB) applied to voiced material. Default: none. */
  swellDb?: number;
  /** Optional: sustained notes of 1.2–2.2 s (default: 0.35–0.95 s). */
  longNotes?: boolean;
  /** Optional: even harmonics raised by this many dB relative to odd ones (strong even dominance). */
  evenBoostDb?: number;
};

export type Fixture = { source: Float32Array; output: Float32Array; notes: Note[]; truth: Injection[]; spec: FixtureSpec };

// Deterministic PRNG (mulberry32).
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds a note list: repeated leaps, rapid glides, rests with breath, vibrato on long notes. */
export function buildNotes(seed: number, durationS: number, leapRepeats: boolean, longNotes = false): Note[] {
  const r = rng(seed);
  const notes: Note[] = [];
  let t = 0.3;
  let midi = 57;
  let lastLeap = 7;
  while (t < durationS - 1) {
    if (r() < 0.14) {
      const d = 0.2 + r() * 0.2;
      notes.push({ a: t, b: t + d, midi, glideS: 0, vibCents: 0, vibHz: 0, breath: true });
      t += d;
      continue;
    }
    const d = longNotes ? 1.2 + r() * 1.0 : 0.35 + r() * 0.6;
    let leap: number;
    if (leapRepeats && r() < 0.45) leap = lastLeap;
    else {
      const choices = [0, 2, -2, 3, -3, 5, -5, 7, -7];
      leap = choices[Math.floor(r() * choices.length)]!;
      lastLeap = leap;
    }
    let next = midi + leap;
    if (next < 50 || next > 67) next = midi - leap;
    const glideS = Math.abs(next - midi) >= 3 ? 0.12 + r() * 0.1 : 0;
    const vib = d > 0.5 && r() < 0.7;
    notes.push({ a: t, b: t + d, midi: next, glideS, vibCents: vib ? 25 + r() * 15 : 0, vibHz: 5 + r() * 1.5, breath: false });
    midi = next;
    t += d;
  }
  return notes;
}

/** Index of the note containing tau (binary search; notes are sorted and non-overlapping), or -1. */
function noteAt(notes: Note[], tau: number): number {
  let lo = 0;
  let hi = notes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (notes[mid]!.a <= tau) lo = mid;
    else hi = mid - 1;
  }
  return notes.length && notes[lo]!.a <= tau && tau < notes[lo]!.b ? lo : -1;
}

/** Source pitch in cents relative to 440 Hz at source time tau, plus whether it is voiced. */
function sourceCents(notes: Note[], tau: number): { c: number; voiced: boolean; idx: number } {
  // Binary search for the note containing tau.
  let lo = 0;
  let hi = notes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (notes[mid]!.a <= tau) lo = mid;
    else hi = mid - 1;
  }
  const n = notes[lo]!;
  if (tau < n.a || tau >= n.b || n.breath) return { c: 0, voiced: false, idx: lo };
  const prev = lo > 0 && !notes[lo - 1]!.breath ? notes[lo - 1]!.midi : n.midi;
  let m = n.midi;
  if (n.glideS > 0 && tau < n.a + n.glideS) {
    const x = (tau - n.a) / n.glideS;
    m = prev + (n.midi - prev) * 0.5 * (1 - Math.cos(Math.PI * x));
  }
  let vib = 0;
  if (n.vibCents > 0 && tau > n.a + 0.15) {
    const fade = Math.min(1, (tau - n.a - 0.15) / 0.2);
    vib = n.vibCents * fade * Math.sin(TAU * n.vibHz * (tau - n.a - 0.15));
  }
  return { c: 100 * (m - 69) + vib, voiced: true, idx: lo }; // cents relative to 440 Hz (MIDI 69)
}

/** Renders source (linear time) and output (time-stretched by ratio, with jitter, injections and leakage). */
export function renderFixture(spec: FixtureSpec): Fixture {
  // Delivery envelope, a function of SOURCE time (the output uses its planned source time).
  const swell = (tau: number) => (spec.swellDb ? Math.pow(10, (spec.swellDb * Math.sin(TAU * 0.6 * tau + spec.seed)) / 20) : 1);
  const notes = buildNotes(spec.seed, spec.durationS, spec.leapRepeats, spec.longNotes === true);
  const r = rng(spec.seed * 7919 + 1);
  const jitter = notes.map(() => (r() * 2 - 1) * spec.jitterMs / 1000);
  const srcLen = Math.round(spec.durationS * FS);
  const outLen = Math.round(srcLen * spec.ratio);
  const harmonic = (ph: number, hz: number, mf: boolean) => {
    let s = 0;
    for (let k = mf ? 2 : 1; k <= 14; k++) {
      const evenGain = spec.evenBoostDb && k % 2 === 0 ? Math.pow(10, spec.evenBoostDb / 20) : 1;
      const env = (1 / Math.pow(k, 1.1)) * (1 + 2.5 * Math.exp(-Math.pow((hz * k - 800) / 300, 2))) * evenGain;
      s += env * Math.sin(k * ph);
    }
    return s;
  };
  const source = new Float32Array(srcLen);
  let ph = 0;
  const srcBreath = rng(spec.seed + 13);
  for (let i = 0; i < srcLen; i++) {
    const tau = i / FS;
    const { c, voiced } = sourceCents(notes, tau);
    if (!voiced) {
      const k = noteAt(notes, tau);
      const inRest = k >= 0 && notes[k]!.breath;
      source[i] = inRest ? 0.01 * (srcBreath() * 2 - 1) : 0;
      continue;
    }
    const hz = 440 * Math.pow(2, c / 1200);
    ph += (TAU * hz) / FS;
    const k0 = noteAt(notes, tau);
    const fade = Math.min(1, (tau - (k0 >= 0 ? notes[k0]!.a : tau)) / 0.01);
    source[i] = 0.12 * harmonic(ph, hz, spec.missingFundamental) * fade * swell(tau);
  }
  const output = new Float32Array(outLen);
  ph = 0;
  const outBreath = rng(spec.seed + 29);
  for (let i = 0; i < outLen; i++) {
    const t = i / FS;
    const tauRaw = t / spec.ratio;
    const idx = noteAt(notes, tauRaw);
    const tau = tauRaw + (idx >= 0 ? jitter[idx]! : 0);
    const { c, voiced } = sourceCents(notes, tau);
    let inj = 0;
    let oct = 0;
    for (const e of spec.injections) {
      if (t >= e.startS && t < e.endS) {
        if (e.kind === "step") inj += e.cents;
        else oct += 1200;
      }
    }
    if (!voiced) {
      const kr = noteAt(notes, tau);
      const inRest = kr >= 0 && notes[kr]!.breath;
      const leak = spec.breathLeakDb !== null && inRest ? Math.pow(10, spec.breathLeakDb / 20) * (outBreath() * 2 - 1) : 0;
      output[i] = leak;
      continue;
    }
    const cents = c + inj + oct;
    const hz = 440 * Math.pow(2, cents / 1200);
    ph += (TAU * hz) / FS;
    output[i] = 0.12 * harmonic(ph, hz, spec.missingFundamental) * swell(tauRaw);
  }
  return { source, output, notes, truth: spec.injections, spec };
}
