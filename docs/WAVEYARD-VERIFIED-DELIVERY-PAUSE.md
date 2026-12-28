# Verified vocal pickup / breathing-room correction

The previous automatic full-length delivery fit ranked compressed quiet gaps
from vocal attack density and excess instrumental density. That could add
space at a plausible pause while moving the rest of the performance off the
groove. It also shortened the two original outer fades when splitting a
segment; a two-point rebased affine map could fail Studio's map parser.

This implementation uses the same full-length planner and existing editable
vocal clips. No additional stem is selected or moved. Fresh automatic pause
edits require an intact retained backing, a bounded untransposed local map,
a complete 45–300 second vocal source, no backing loop, a genuinely quiet
stereo boundary, and exact source/drum provenance. The route performs the
harmony decision before the delivery decision so a later automatic pitch
shift or joint placement cannot invalidate the audition. Density still
proposes space and can independently produce the established Instruments-only
gain envelope. Without phase and render proof, no pause is inserted.

## Evidence and decisions

- Verify the donor and lead grids against independently measured, checksum
  matched isolated-drum attacks across training and held-out quarters.
- Establish one integer beat correspondence using the preceding 16-second
  source region and keep the singer's original fractional beat positions.
  A beat-ordinal jump, missing/doubled grid, unsupported clock, or conflicting
  later phrase abstains. Do not snap vocal syllables to nearby beats.
- Choose a 10–70 ms pause extension from training beat errors, bounded by the
  measured pause compression and delivery budget. The immediate pickup and
  all later quarters must hold up on the same original beats and vocal
  attacks, including withheld quarters. The first few pickups have individual
  guards, not only aggregate scores.
- Actually render the proposed split and the baseline through the production
  vocal preparation function. Check original acoustic attack/release
  correspondences, the actual post-cut beat-phase error, and every previously
  preserved natural gap. A source-selected articulation cannot disappear.
  Measure each stereo channel's dynamics and stable spectral peak
  concentration; a louder channel cannot conceal a quieter channel's loss
  or changed pitch material. This is spectral evidence, not transcription or
  subjective vocal quality.
- Reconstruct each exact split map through the same complete-map and WAV
  worker preparation functions. Both source spans remain editable and all
  source samples are represented in order. Preserve the original first/last
  fades; only the internal quiet split gets a short seam fade. Add an
  interpolated midpoint when the split's affine tail requires three map
  points. Persist per-clip fades on the normal Studio track.

## Generated diagnostic and replay

Run from the repository root:

```sh
cd scripts
node --import tsx --test ../lib/arena/src/lib/waveyard/studio/delivery-pause-{phase,render,tone}.test.ts
node --import tsx --test ../lib/arena/src/lib/waveyard/studio/{phrase-pause,delivery-fit,delivery-space,local-tempo-map,native-vocal-source-timing,native-vocal-pause-proof}.test.ts
```

The 96-second nonmusical measurement source has repeated changing vocal-like
envelopes and stereo carriers, natural quiet gaps, and separate drum-clock
observations. The complete generated planner test selects a 45 ms rest
extension at an actual detected quiet source position (47.4 s) rather than
a hardcoded cue. Rendered post-rest attack phase P90 falls from about
45.0 ms to 0.03–5.11 ms across all four later quarters. The independent
explicit-cut render matches all 318 selected acoustic events and preserves
all 159 measured original quiet gaps; the measured chosen gap grows by
40 ms (20 ms measurement resolution). The candidate's stable stereo
spectral cosine P10 exceeds 0.9989 on each channel in every quarter.
Both reconstructed clip PCM streams match the original production preparation
exactly. Tests include wrong beat ordinal, half-time alias, late recovery,
inadequate drums, already aligned performance, a stereo-only phrase, an
isolated consonant, and changed/missing quiet-channel tonal information.

This is bounded fresh legacy Full Length automation, not a change to already
saved mixes, the native role planner, or all cross-genre material. Real
authorized full-song listening, actual browser audition and a diverse
matched comparison with Stem.fm are still required for musical parity.
No copyrighted recordings, stems, or media are included in these tests.
