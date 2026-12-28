# Native vocal source intensity clock

The protected spectral backing renderer is not directly a safe vocal
renderer. On fast, changing, nonmusical voice-like diagnostic signals it
recovered some missing attacks and improved nominal timing, but a source
level comparison found local errors of approximately 3 dB or more. The
correct answer is not to accept the timing win at the expense of original
delivery intensity.

The versioned renderer uses the previously phase-continuous stretch followed by
a bounded, common stereo gain measured against the input's own intensity
envelope on the exact established source clock. The candidate cannot
transpose, trim, change entry, alter backing, or introduce new rhythm
decisions. Gains never exceed ±3 dB and do not try to recover absent output
energy. The eligibility gate checks actual per-channel source-selected
stable spectral and level windows (densely sampled independently from the
candidate), an independent original/actual voiced pitch-contour comparison,
every previously verified natural pause, and each source-selected vocal
articulation. It requires a material timing improvement in at least two
quarters without losing a prior verified event, pause, or pitch comparison.

Native proof binds the exact vocal source/stem checksums, complete source
frame count, rate and prepared extent to `vocal-intensity-clock-v1`.
The first candidate is deliberately narrow: 45–300 seconds, 0.85–1.2x,
zero pitch shift, one complete incoming vocal pass, intact native four- or
six-role backing, and no conflicting special timing/pitch/balance or ending
proof. Strong/unsupported existing renditions remain unchanged. Fixed mode
is consumed by the exact native role renderer, saved prepared clip, range
cache key/validation, Studio slice editor and local WAV worker.

## Generated controls

The direct selection test uses a complete 48-second generated changing
harmonic/noise envelope, not a copyrighted recording, actual or simulated
lyrics, or a musical quality listening test. It verifies unchanged native
backing PCM and the exact reopened full prepared clip plus late range.
An independent 96-second source diagnostic confirms the same timing/shape
improvement.

The actual native API planner, using source and isolated-drum measurements
rather than a supplied BPM override, independently selected the mode at
1.1395291507457168x on complete generated 96/108-second banks. Before:
193/196 matched attacks/releases, P90 20.05/20.05/20.05/15.03 ms;
after: 196/196, P90 5.01/5.01/10.02/5.01 ms. All 142 measured natural
gaps survived, with no previously preserved gap lost; all 162 source-selected
voiced pitch observations matched. Candidate P90 pitch contour error was
0.195/0.138/0.203/0.155 semitones. Stereo active level P90 errors were
0.261–0.558 dB; stable spectral cosine P10 0.9519–0.9864. The complete
arrangement's original native backing roles retained their clocks, including
their necessary repeat prefix.

Run:

```sh
cd scripts
node --import tsx --test ../lib/arena/src/lib/waveyard/studio/native-vocal-intensity-fit.test.ts
node --import tsx --test --test-name-pattern='protected native vocal intensity clock' ../lib/arena/src/lib/waveyard/library/service.test.ts
```

The second command needs the repository test PostgreSQL binaries. It
passed with no skip, including real native API render, fingerprint-bound
save, cold Studio GET, two independent requested Float32 ranges that
matched exactly, unchanged-version save and actual WAV worker export.
The 4,824,311-frame WAV reproduced the native preview with
0.5501721921738916 of a 16-bit sample level RMS error. The final API and
frontend typechecks passed. Thirteen native preparation/slice checks and
six persistence checks passed; the latter needed a dummy local
DATABASE_URL solely for module initialization. Real authorized multi-genre
listening is a separate acceptance requirement; no generated diagnostic
establishes Stem.fm parity.
