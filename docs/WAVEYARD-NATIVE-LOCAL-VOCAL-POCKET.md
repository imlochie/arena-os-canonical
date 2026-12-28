# Native local vocal pocket

The native complete-voice path used one source-rate transform and one entry
for the whole performance. Even a correct BPM and entry can leave a locally
displaced phrase. This fit is deliberately different from vocal
time-stretch or global entry correction: it makes **one frame-exact
rotation** within two independently quiet source/prepared boundaries,
moving a complete acoustic passage by a small offset and transferring an
equal quantity of neighboring quiet frames. No source samples are removed,
invented, resampled again, or repitched. The lead clock and all physical
backing roles are unchanged.

Fresh Standard native vocal-only plans with a single complete untransposed
voice, intact native backing, no competing specialized fit, and no measured
harmony decision may qualify. Source-selected rest boundaries propose
a bounded set of candidates. The original mix and its isolated drums are
independent witnesses on each song's actual local grid. To avoid choosing a
drum decay as a second beat, clock evidence suppresses only a distinctly
weaker transient within 85 ms of a stronger event; equally strong nearby
events remain. Training beat anchors choose a 15–120 ms translation.
Withheld beats, original-relative vocal attacks, the actual prepared
vocal attacks, and independently redetected output attacks must improve
in both halves. Every previously matched outside event must remain
matched on its existing clock. Re-prove both source and prepared quiet
regions and inspect the newly adjacent stereo samples to prevent a click.

The exact source- and stem-bound proof is separate from the original
source time map. Persist the validated rotation with the whole prepared
role extent; include it in the native range binding and preview/export
cache keys. Reconstruct the frame permutation from the verified original
bytes in playback, Studio and export. Existing manual exact prepared
slices/cuts and bounded translations retain parent rotation identity;
automated draft source-clock projection abstains from assuming a
monotone map for a rotated clip. No changes to previously saved fits.

## Verification

A 60-second generated nonmusical diagnostic has a repeated, voice-like
envelope with two acoustic gaps surrounding a 24-second passage. The direct
production fit with independently detected source/drum waveforms recovered
a 50 ms translation: 44 actual attacks' phase P90 fell from 50 to 8 ms,
and all 66 matched outside events stayed on their clock. The waveform
was sample-identical within the shifted active passage, and all native
backing tracks were sample-identical. An already aligned source or raw
and isolated-drum disagreement abstains.

The actual PostgreSQL/API test used independently analysed 60-second
source banks, not a supplied phase override. It selected a 2073-frame
(~47 ms) rotation, with no change to original entry, duration, tempo,
pitch or native backing. The two halves' actual attack phase means
49.09/50.64 ms became 3.05/4.27 ms; P90 58 ms became 11 ms.
All 44 local and 66 outside observations matched. Three independently
requested cold Studio Float32 ranges reproduced the prepared role exactly.
Fingerprint-bound render/save, cold reopen, unchanged edit save, version
save and actual WAV worker export passed. The 2,646,000-frame WAV had
0.4810659146209888 of one 16-bit sample level RMS error against the
initial preview. No real recording or subjective listening claim is made.

Replay from the repository root:

```sh
cd scripts
node --import tsx --test ../lib/arena/src/lib/waveyard/studio/native-local-vocal-fit.test.ts
node --import tsx --test --test-name-pattern='verified native local vocal pocket' ../lib/arena/src/lib/waveyard/library/service.test.ts
```

The second command requires the repository's test PostgreSQL binaries.
Comparisons on diverse authorized full-length real recordings and
listening judgements remain necessary for musical parity.
