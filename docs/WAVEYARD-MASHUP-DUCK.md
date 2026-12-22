# The mashup duck: the bed follows the vocal, not the plan

**Branch** `arena/02f23ba6-arena-os-canonical` · **base** `88ebc44` ·
**scope** the mashup renderer's mix bus.

## The defect

The mix bus ducks the instrumental bed under the vocal. The renderer's own
comment said the bed is *"ducked by a smoothed trapezoid under active
vocals"*, but the trapezoid it used was the **plan's segment window** — a
time range, not an activity measurement.

Those are not the same thing. A real vocal is not continuously loud across a
segment: it has count-in silence, breaths, rests between phrases and a
decaying tail. A plan-driven duck holds the bed down through all of it.

Measured on real material (MTG Turkish-makam vocal, CC BY 4.0, over the
CC0 Holizna bed `dangerous-voyage`): the bed sat at the **full −2.85 dB
duck depth in 266 of the 423 measured 400 ms windows** of the vocal
segment — every window in which the vocal was silent. The instrumental was
scooped out for more than a minute of a three-minute render where nobody
was singing.

This is a rendering defect, not a separation defect: nothing was separated
wrongly, nothing was stretched wrongly. The mix stage simply did not know
the vocal had stopped.

## The fix

`lib/arena/src/lib/waveyard/studio/mashup-duck.ts` (new) builds the duck
curve from the vocal itself:

1. the vocal is reconstructed exactly as the mix will play it (the
   segment's stretched/pitched PCM, the segment's fade);
2. a short-window level follower measures that signal;
3. the level maps to a duck depth **relative to the segment's own peak** —
   45 dB below the peak is silence (no duck), 12 dB below is ordinary
   singing (full duck), with a linear ramp between;
4. the depth is smoothed with a 5 ms attack and a 160 ms release, so the
   bed steps down under a phrase and comes back afterwards.

The mapping is relative on purpose: a quiet take must still duck, and a
loud take must still release between phrases. Nothing here decides *what*
to mix — the plan still owns the arrangement.

`mashup.ts` uses the curve instead of the plan trapezoid. The previous
behaviour is still reachable through `mix.duck: "plan"` so a controlled A/B
render can reproduce it exactly; that switch is the only reason the old
path still exists.

## Measured, on real audio

`scripts/waveyard-real-audio-duck-ab.ts` renders both variants from the
same plan, the same real vocal and the same real bed, and measures the
bed's level in the render against the same source bed at the same
timestamp, per 400 ms window, split by the vocal's own level in that
window. The reported figure is the bed's duck depth (the mix bus's static
attenuation added back), so 0 dB is an untouched bed and −2.85 dB is the
full duck.

| real pair (vocal / bed) | silent windows | duck before | duck after | active-window change |
|---|---|---|---|---|
| `Sakin--Gec--Kalma` / `dangerous-voyage` | 266 | −2.85 dB | **0.00 dB** | +0.05 dB |
| `goekhan 02_Kimseye` / `mushrooms` | 157 | −2.85 dB | **0.00 dB** | +0.24 dB |
| `goekhan 02_Hicran_Part1_T1` / `busking-in-the-sunlight` | 13 | −2.86 dB | **−0.02 dB** | +0.10 dB |
| `barbaros 02_Koklasam_3_zemin` / `dangerous-voyage` | 1 | −2.85 dB | **−0.09 dB** | 0.00 dB |

In every pair the bed is released where the vocal is silent, and the duck
under the singing is unchanged (≤ 0.24 dB). Four different real vocals
(three performers) over three different real beds — not one song pair.

### Renders

Matched before/after pairs, same plan, same sources:

```
generated-artifacts/real-audio-fidelity/duck-ab/pair-idil-dangerous/
  01-duck-plan.wav      before — the bed ducks across the whole segment
  02-duck-vocal.wav     after  — the bed ducks only under the singing
  manifest.json
generated-artifacts/real-audio-fidelity/duck-ab/pair-kimseye-mushrooms/
generated-artifacts/real-audio-fidelity/duck-ab/pair-hicran-busking/
generated-artifacts/real-audio-fidelity/duck-ab/pair-koklasam-dangerous/
```

`generated-artifacts/` is git-ignored, so the renders are workspace
artifacts; the manifests record the measurements and the plan.

## What this is not

- **No listening claim.** These are measurements of rendered PCM. N = 0
  listeners. The manifest and this document say so; a reviewer with ears
  should still play `01-duck-plan.wav` against `02-duck-vocal.wav`.
- **No separation claim.** No separation model ran. The defect was in the
  mix stage and the fix is in the mix stage.
- **No change to the planner.** The plan, the clock, swap selection and the
  route are untouched. The duck is a property of the mix, and it now
  answers to the vocal.

## Regression results

- `mashup-duck.test.ts` — 5/5 (the envelope arithmetic: silence does not
  duck, singing ducks fully, the ramp is linear between the documented
  floor and full-depth points, a fade releases the bed, a silent segment
  never ducks).
- `mashup.test.ts` — 61/61. The render test that asserted the old
  plan-driven duck was rewritten to assert the behaviour its own name
  claims: the bed ducks under an **active** vocal and is left alone where
  the vocal is silent.
- Studio mashup glob — 120 passed, 1 known environment failure
  (`mashup-db-acceptance.test.ts` needs `DATABASE_URL`, unrelated).
- `tsc --build` (workspace) and `tsc -p scripts/tsconfig.json --noEmit`
  clean.

## Integration

`mashup.ts` changed in one place: the bed's gain inside the mix loop. The
route that calls `renderMashupWithBus` needs no change and gets the new
behaviour by default. Anyone who needs the old behaviour for a comparison
can pass `mix: { duck: "plan" }`.
