# Offline Standard/Deep Bass fidelity benchmark

This local report-only tool measures separated Bass fidelity against verified original Bass and Drum references. It validates manifest hashes, shared corpus identity, engine identity, stereo PCM sample rate, frame count, and expected stem sets. No signal is modified and no inference or upload occurs.

The corpus directory must contain its `manifest.json`, passage `mix.wav`, and exact `reference/bass.wav` / `reference/drums.wav` files. The Standard and Deep directories must be their matching verified bank outputs for that same corpus.

Run from the repository root:

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-separated-bank-fidelity.ts compare --corpus PATH_TO_VERIFIED_CORPUS --standard PATH_TO_VERIFIED_STANDARD_BANK --deep PATH_TO_VERIFIED_DEEP_BANK --out PATH_TO_NEW_REPORT_DIRECTORY
```

The JSON report splits 100 ms windows into active Bass, Bass rest with active reference Drums, and Bass rest without active Drums. It reports exact window timestamps, counts, active-Bass fidelity SNR and level delta, missed-note windows, and separated Bass levels during genuine rests. A quiet Bass rest is not a win if active Bass is missing: the report keeps note-drop counts and intervals explicit and never combines them into a single score.

Tests include generated controls for kick leakage in Bass during rests and for a cleaner that removes that leakage but also drops a genuine bass note. No real/private recording is included; supply local verified directories to run against private recordings.
