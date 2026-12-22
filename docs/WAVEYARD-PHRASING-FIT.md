# Phrase-level analysis and fit

**Branch** `arena/02f23ba6-arena-os-canonical` ·
**Module** `lib/arena/src/lib/waveyard/phrasing/` ·
**Public entry point** `fitPhraseToBacking(input, options) → PhraseFitReport`.

## What it is for

The goal is vocal phrasing that sounds natural over a *different*
instrumental. The module answers one question about a vocal and a backing:

> Is this vocal phrase sitting where the singer meant it to sit against this
> backing, and if not, what bounded move would put it there?

It measures, classifies and recommends. **It never returns modified audio**
and it never touches the Instant Mashups planner, the mix bus, the Studio
renderer or a route. The caller owns the musical decision.

## The hard part: misplaced, or intentional?

Measuring a phrase's distance from the backing's beat is easy. Telling a
**misplaced phrase** apart from **genuine rhythmic intent** is the work, and
it is the difference between a tool that helps and a tool that destroys a
performance.

Two things separate them:

| | metricity | locality |
|---|---|---|
| **Intent** (a rap verse on the offbeat) | the offset is a **subdivision** of the metre — the singer is still on the beat, just on the "and" | the **neighbouring phrases do the same thing** |
| **Misplacement** (a phrase pasted in 205 ms late) | the offset is **nowhere musical** — not a subdivision at all | **only this phrase** is different; the phrases around it sit on the beat |

So the module measures three things per phrase and combines them:

- **the phase** — where the phrase sits against the grid, in ms. The
  distances are *unwrapped* (each moved by whole beats until it sits next
  to the previous one), because a note exactly between two beats flips the
  sign of its raw distance and a syncopated delivery would otherwise
  cancel itself out;
- **metricity** — whether the phase lands on a subdivision of the beat
  (half beat, triplet, eighth, and their complements). A sixteenth is a
  drag, not a place, and is deliberately excluded;
- **isolation** — how far the phrase's phase is from its neighbours'.

| verdict | meaning |
|---|---|
| `aligned` | the phrase sits where the singer put it |
| `rhythmic-intent` | deliberately off the beat but still on the metre |
| `misplaced` | off the grid in a way that does not belong to the style |
| `timing-scatter` | the attacks inside the phrase have no stable place |
| `rushed` | the phrase is being squeezed against the metre |
| `crowded` | the vocal covers the backing's downbeats without landing on them |
| `insufficient-evidence` | the backing has no measurable metre |

**A phrase that is metric is never given a move.** Quantising a deliberate
offbeat is the one thing this module must not do, so a syncopated delivery
comes back as `rhythmic-intent` with no recommendation at all.

## What it distinguishes

The requirement was to tell these apart, and each has its own measurement:

| | how it is measured |
|---|---|
| **vocal pickups** | a short group that anticipates the group it leads into, where that group lands on the metre and the pickup lands before it. A pickup is excluded from the phrase's phase — it is off the grid on purpose — and is marked `articulationProtected` so it is never separated from what it leads into. |
| **sustained delivery** | a long run with no internal re-attack whose level stays within 12 dB of its own peak. Sustained groups are `articulationProtected`. |
| **genuine rests** | the silences between runs are sorted into `breath` (too short to be a rest), `pause` (a break inside the phrase) and `rest` (the phrase ends here). Only a rest ends a phrase. |
| **phrase endings** | the last group before a rest. |
| **instrumental accents** | the backing's attacks, with their strength and whether they carry the downbeat. |
| **harmonic changes** | supplied by the caller, or detected from the audio: whitened chroma per beat, compared with the beat before and the beat two before. A phrase that crosses one says so. |

## The backing's grid is tracked locally

A global grid is wrong on a backing whose tempo moves: on a tempo ramp a
global fit is hundreds of milliseconds out by the end, and every vocal
attack after that would look misplaced.

So the grid is estimated globally, then **re-timed in one-second windows**.
Each window searches for the phase and period that put the backing's own
attacks where the grid says they should be; the windows are turned into one
continuous track and the grid is walked forward using the local period at
each point. Beats are then snapped onto the attack they sit on, because a
drum hit *is* the beat.

The **variable-tempo funk control** exists to prove this: its backing drifts
from 520 ms to 440 ms a beat while the vocal follows the real beats, and
the module reports nothing at all.

## Recommendations

A recommendation is a **bounded move of a whole phrase**:

```ts
{
  id, rank, kind: "shift-phrase" | "relax-phrase",
  verdict, confidence, severity,
  reason,          // one line a human can act on
  evidence: [],    // the measurements it rests on
  source: { startMs, endMs },   // the vocal span that would move
  target: { startMs, endMs },   // where it should sit
  shiftMs,                      // signed, bounded
  bounds: { minShiftMs, maxShiftMs },
  preserves: { articulation, pauses },
}
```

What the module will not do:

- **quantise a syllable.** The unit of adjustment is the phrase. No note is
  split, no syllable is moved on its own, and a pickup stays attached to the
  group it leads into.
- **insert or remove silence.** Every rest and pause inside the phrase
  travels with it.
- **move more than the bound.** The default bound is **±120 ms**, and never
  more than a quarter of the phrase's own length.
- **recommend a move for a phrase it is not sure about.** A metric offset
  produces no recommendation at all, however large it is.

`rushed` and `crowded` are reported as **diagnoses without a move**, and the
report says why: a phrase that is being squeezed needs the time-stretch that
produced it changed, and a phrase that covers a downbeat needs a note-level
decision, not a phrase-level one. Neither is fixed by sliding the phrase.

## The controls

`lib/arena/src/lib/waveyard/phrasing/controls.ts` generates them from a
written score, so the truth is the score and not a re-reading of the
module's own output. Each control asks one question.

| control | the question | the answer the module must give |
|---|---|---|
| `on-grid` | a vocal exactly on the beats | `aligned`, nothing recommended |
| `rap-syncopation` | a consistent offbeat | `rhythmic-intent`, **nothing** recommended |
| `misplaced-phrase` | one phrase 205 ms late, neighbours on the beat | `misplaced` on that phrase only, a bounded move, neighbours untouched |
| `variable-tempo-funk` | a backing that drifts under a vocal that follows it | no false positives at all |
| `sustained-singing` | held notes with vibrato | recognised as sustained, protected, never rushed or crowded |
| `dense-verse` | eighth notes all the way through | not mistaken for rushing |
| `sparse-backing` | a pad with no percussion | `insufficient-evidence` — no metre, no claim |
| `crowded-phrase` | a note held across the downbeat | `crowded` |
| `pickup` | a short note that anticipates the downbeat | labelled a pickup, and the phrase stays aligned |
| `harmonic-change` | a backing that changes chord | the change is measured, and the phrase that crosses it says so |

**205 ms** is not a subdivision of a 500 ms beat — the nearest are a quarter
(125 ms) and a triplet (167 ms) — and the phrases around it sit on the beat.
That is what makes the misplacement control different from the rap control:
both are off the grid by a comparable amount, and only two of the three
signals (metricity, locality) tell them apart.

## Cost

A 4.8-minute song is analysed in **2.7 s** on one core (40 phrases, 2,698 ms). Every pass is
linear in the number of samples; the grid search is per-second-window; the
grid lookups are binary searches.

## Using it

```ts
import { fitPhraseToBacking } from "@workspace/arena/lib/waveyard/phrasing";

const report = fitPhraseToBacking({
  vocal,            // mono, or set `channels: 2` for interleaved stereo
  backing,
  sampleRate,
  // optional, and worth passing when the caller already has them:
  beatGridMs: source.beatGridMs ?? null,
  bpm: source.bpm ?? null,
  harmonyEvents: source.harmonyEvents ?? null,
});

for (const { phrase, verdict, evidence, advice } of report.phrases) { … }
for (const recommendation of report.recommendations) { … }
```

Both buffers are mono by default. `channels: 2` downmixes interleaved
stereo first.

## What it is not

- **It does not modify audio.** The report is measurements, verdicts and
  recommendations. `source` and `target` are bounds, not a rendered result.
- **It is not a planner.** It knows nothing about sections, arrangement or
  stems. It has no opinion about where a phrase should go in a song.
- **It does not judge the recording.** It judges the *placement* of a vocal
  against a backing.
- **The controls are synthetic.** They are controls: generated so that a
  question has a known answer. They are not a claim about how the module
  behaves on commercial music — that is what Mote's real tracks are for.
