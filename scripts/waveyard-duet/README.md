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
