# Live vocal duet

On Windows from the repository root run `./scripts/waveyard-duet/run.ps1` in PowerShell.
This reuses the two original WAVs and clean stems in `generated-artifacts/waveyard-duet/{A,B}`.
For a fresh checkout, install workspace and desktop dependencies, make ffmpeg and ffprobe
available on PATH, and use `./scripts/waveyard-duet/run.ps1 -Compose` once. Composition uses
the local Microsoft David and Zira voices with WORLD pitch and duration resynthesis.
Tested with Node 24, Python 3.12, numpy 2.5.5, scipy 1.18.1 and pyworld 0.3.5.
The verifier needs only numpy and scipy. Chrome defaults to the standard Windows install
and can be set with CHROME_PATH.

Paper Lanterns has syncopated bass and electric piano. River Glass has a brushed beat,
sustained bass, plucked strings and pads. Both are 100 BPM. See score.json for the notes
and compose.py for the arrangement. The player sees no score or answer file. The session
starts at 12 s. The browser chooses River Glass from the vocal menu at 17.45 s, restores
at 24.6 s and captures through 30.6 s. No manual entry or Studio actions.

Each replay starts fresh embedded PostgreSQL, private storage, Express API, Vite and
Chrome on loopback. Both songs go through the library upload API. Clean authored stems
and a computed residual replace the separation job in the disposable database.
The test runs the local vocal, source and section analysis handlers, sets up a session
using the service and drives the live UI. No model inference, hardware listening or
external audio service is involved.

Each run saves the build hashes, analysis rows, live request log, graph telemetry and
five-channel PCM under a timestamp in the demo folder. verify.py reads expected.json
after playback, locates the backing clock by normalized correlation, matches every
donor beat, checks the return of the original and compares the sum with the recorded
master before, during and after. Read result.json and full-mix.wav in that folder.
A missing swap, failed assertion or failed audio check exits nonzero. This checks
the authored passage in context, including continuity and routing. It cannot grade taste.

## Held-out layered browser captures

Run the real player on a song pair that was not used to tune a change. Choose
the lead and the roles independently, fit before Play, and identify a full
vocal phrase and any expected drum fills or rests from the source evidence
before inspecting the rendered mix. Do not substitute a synthetic positive
or force a swap the matcher refused.

For the private layered runner's nine-channel float32 capture use:

    python scripts/waveyard-duet/verify-layered-capture.py CAPTURE.json MIX.pcm --phrase 66.4:72.1 --drum-fill 66.4:67.16 --drum-rest 67.9:68.35 --require-restore

Times refer to the lead track. Use the actual annotated times for each case,
not those examples. When reusing annotations from a reference browser capture
at the same lead cue, add `--clock-reference REFERENCE.json`. This compares
the first contiguous worklet frame stamps and the immediate donor's lead
clock, reports the recorder-origin correction, and never adjusts the saved
vocal schedule or fits the capture to the audio waveform.
The command checks the saved vocal handoff, duplicate
original-vocal leakage, sample clipping, audible bass and vocal, annotated
drum activity, and whether Bass Restore saved without replacing the other
swaps. It returns a nonzero exit on a failed engineering check. Run
`python scripts/waveyard-duet/test_verify_layered_capture.py` to repeat the
small verifier regression.

Record source identity, separator, exact cue, lead direction and verified
phrase duration so another agent can repeat the check. Keep private input
and render audio outside Git. A technical pass is necessary, not sufficient:
a listening review still needs to judge groove, timbre, vocal intelligibility
and harmony, preferably on a level-matched comparison. Record it separately
from the verifier result.


## Level-matched local audition (11-lane player captures)

Install NumPy and SciPy in the local Python environment and have FFmpeg on PATH.
Keep both captures and audition files off Git. Use the same masters, role assets
and lead cue. Give the expected changed role so a comparison does not confuse
a different arrangement with a pitch or sound-quality change:

```sh
python scripts/waveyard-duet/compare-phrase-audibility.py A.json A.pcm B.json B.pcm --phrase 81.805:87.505 --changed-role vocals --local-audition PRIVATE_NEW_FOLDER
```

The folder is optional and must not exist. X/Y are randomized; open the reveal
only after listening. Add --inspect START:END to read one exact suspected
window at the same overall loudness. Short quiet regions can be musical rests;
use source evidence before classifying them. The report does not certify sound
quality, source identity across different disposable databases, or parity.

## Portable Instruments Fit A/B regression (synthetic, no downloads)

The regression generator uses only Python's standard library. It writes temporary 11-lane
float32 captures synthesized from tones and silence; do not commit its WAV/PCM output.
The positive case models the same lead cue and saved bass with Instruments restored from a
quiet old passage into the active section, while an annotated shared break remains empty.
Negative controls cover filling that break, dropping drums in a named interval, and changing
the saved bass source.

```sh
python scripts/waveyard-duet/test_instruments_fit_regression.py
out=$(mktemp -d)
python scripts/waveyard-duet/instruments-fit-regression.py generate "$out"
python scripts/waveyard-duet/instruments-fit-regression.py check \\
  "$out/before.json" "$out/before.pcm" "$out/after.json" "$out/after.pcm"
rm -rf "$out"
```

Interval checks map lead time through the capture's audio-clock origin derived from worklet
frame stamps and the immediate donor event, not file start. This is a portable routing/continuity
regression, not a real-song listening result or a replacement for the actual-player A/B.

## Finished-remix reference (local stereo files)

Use the public upload to identify the intended edit; if playback is blocked, an authorized
local export is useful, but do not assume it is the same master. Keep all media and JSON off Git.
Run this with the same Python dependencies and FFmpeg as the player capture comparator:

    python scripts/waveyard-duet/profile-reference-mix.py PRIVATE_EXPORT.mp4 --window 15

This reports section RMS and mono fold-down in full-band audio and 45?140 Hz. A null
mono result means the band was too quiet to judge. Look for bass that stays present as the
rest of the mix gets wider, and for intentionally quiet sections rather than forcing all
sections toward one level. These are diagnostics, not mastering targets or a quality score.

Use Stem.fm's normal player for the dry reference: lock the same lead, swap one chosen
stem, keep the other three in place, and compare one sustained phrase and a restore.
Use the finished remix separately to check what Studio should let the user make with
layering and effects. Do not treat differences between the two stages as swap defects.
