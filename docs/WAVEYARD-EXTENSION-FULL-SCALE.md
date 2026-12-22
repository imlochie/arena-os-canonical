# The song extension no longer hard-clips the original recording

**Branch** `arena/02f23ba6-arena-os-canonical` · **base** `88ebc44` ·
**scope** `renderSongExtension` in the mashup renderer.

## The defect

`renderSongExtension` sums the original passage with the fading-in loop and
then **clamped** the result per sample to `[-1, 1]`.

A clamp is a hard clip. It is the exact thing the mashup mix bus was built
to remove — `mashup-mix-bus.ts` states it plainly: *"Every overload became
a hard clip… This module fixes exactly those two things"* — and the
extension renderer never got that treatment.

The clipping was not hypothetical. A lossy decode of a loud master
routinely overshoots full scale, and **two of the three real CC0 tracks in
the corpus already peak above 1.0 before anything is done to them**:

| real recording | decoded peak | samples over full scale |
|---|---|---|
| `busking-in-the-sunlight.mp3` | **+0.08 dBFS** | 1 528 |
| `mushrooms.mp3` | **+0.16 dBFS** | 298 |
| `dangerous-voyage.mp3` | −3.63 dBFS | 0 |

Every one of those over-full samples came from the **recording itself**,
not from the extension's sum. So the extension was distorting the original
audio — the one thing the feature promises not to do: its own rationale
says *"the original audio is untouched — the extension is additive"*.

The "extend" route writes this render straight to a WAV
(`renderSongExtension(...)` → `encodeWav16(...)`), so nothing downstream
could undo it. The mashup route uses the same render as its bed, so the
distortion was baked into the bed there too.

### Why the recording is the only over-full path

The extension's own sum can never exceed the source's peak:

- the original pass and the fading-in loop use **complementary gains** —
  `originalGain = 1 - t` while `fadeIn = t` — so during the crossfade they
  sum to exactly one;
- consecutive loops **never overlap**: loop *i* ends exactly where loop
  *i+1* starts, and each loop's gain is `min(fadeIn, fadeOut) ≤ 1`;
- therefore `|out| ≤ peak(source)` at every sample.

That bound is now a regression test (*"the render never exceeds the
source's own peak"*), because the static attenuation depends on it. It
also corrects a tempting but wrong story: the crossfade sum is **not** a
second source of clipping. The recording is the only one.

## The fix

The clamp is gone. The sum is measured and, only if it genuinely exceeds
the ceiling, the whole extension is attenuated **once** by exactly as much
as the true peak needs — the same policy the mashup mix bus already uses
(a static attenuation, never a clamp; the ceiling is the same
`MASHUP_LIMITER_CEILING` of 0.98).

Nothing is distorted, and the level cost is the overshoot itself.

## Measured, on real audio

`scripts/waveyard-real-audio-extension-ab.ts` renders both variants from
the same real recording with the same extension plan and counts the
samples pinned at full scale — a hard clip's signature — and the clipped
regions.

| real recording | before (clamp) | after (attenuate) | level cost |
|---|---|---|---|
| `busking-in-the-sunlight.mp3` | 1 528 pinned samples, 2 611 clipped regions (0.140 s) | **0 / 0** | −0.23 dB |
| `mushrooms.mp3` | 298 pinned samples, 462 clipped regions (0.014 s) | **0 / 0** | −0.56 dB |
| `dangerous-voyage.mp3` | 0 / 0 | 0 / 0 | 0.00 dB |

### Renders

```
generated-artifacts/real-audio-fidelity/extension-ab/busking-in-the-sunlight/
  01-extension-clamped.wav    before — the original recording is clipped
  02-extension-limited.wav    after  — attenuated, nothing clipped
  manifest.json
generated-artifacts/real-audio-fidelity/extension-ab/mushrooms/
generated-artifacts/real-audio-fidelity/extension-ab/dangerous-voyage/
```

`generated-artifacts/` is git-ignored, so the renders are workspace
artifacts and the manifests carry the measurements.

## What this is not

- **No listening claim.** The numbers are measurements of rendered PCM:
  samples pinned at full scale, clipped regions and true peak. N = 0
  listeners.
- **No level change to the mix.** The extension is only attenuated when it
  would have clipped, and by no more than the overshoot. In the mashup
  path the balance stage re-measures the bed, so the mix is unchanged.

## Regression results

- `mashup.test.ts` — the extension tests, including the new one: a source
  that peaks above 1.0 must come out attenuated with **no sample pinned at
  full scale**, and the material must still be there.
- The Studio mashup glob — see the handoff.
- `tsc --build` (workspace) and `tsc -p scripts/tsconfig.json --noEmit`
  clean.

## Integration

`renderSongExtension` changed in one place: the clamp became a static
attenuation. The route needs no change. A caller that relied on the clamp
to keep the output inside ±1 still gets that — the attenuation is exactly
as strong as the clamp would have been, and never stronger.
