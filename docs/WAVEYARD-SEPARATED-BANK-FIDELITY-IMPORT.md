# Import local Standard/Deep separation outputs

The importer prepares an existing local mix, original Bass/Drums stems, and existing Standard/Deep output folders for the verified fidelity comparator. It does not run either separator and does not upload audio. The inputs are decoded as stereo PCM and must have identical sample rates and lengths. The Standard and Deep source-mix files must decode sample-for-sample equal to `--mix`; this binds both runs to the same master. The original Bass/Drums stems and both Bass outputs must have an unshifted correlation peak against that mix. The tool rejects mismatches, unequal lengths, and detected shifts; it never pads or auto-aligns.

Every input must refer to the same excerpt. `--source-offset-seconds` is mandatory, including `0` for files beginning at the source start. For excerpts, supply their common source-timeline start in seconds; do not enter an estimated offset if inputs were cut at different positions. The generated manifests preserve the offset and decoded source-mix identity. Model/checkpoint provenance is marked `unverified` unless supplied; supplied text is still labeled user-supplied/unverified.

Standard and Deep directories must contain lowercase stereo `.wav` files named `vocals.wav`, `drums.wav`, `bass.wav`, and `other.wav`. Deep may additionally contain both `guitar.wav` and `piano.wav`. The importer emits `corpus/`, `standard/`, and `deep/` verified directories consumed by the comparator.

Replace the paths and excerpt offset, then run this import-and-compare sequence locally:

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-separated-bank-fidelity-import.ts import \
  --mix /local/path/excerpt-mix.wav \
  --source-bass /local/path/excerpt-original-bass.wav \
  --source-drums /local/path/excerpt-original-drums.wav \
  --standard-source-mix /local/path/standard-input-mix.wav \
  --deep-source-mix /local/path/deep-input-mix.wav \
  --standard-dir /local/path/standard-output-stems \
  --deep-dir /local/path/deep-output-stems \
  --source-offset-seconds 42.5 \
  --out /local/path/waveyard-imported-benchmark \
&& npm exec --yes --package tsx -- tsx scripts/waveyard-separated-bank-fidelity.ts compare \
  --corpus /local/path/waveyard-imported-benchmark/corpus \
  --standard /local/path/waveyard-imported-benchmark/standard \
  --deep /local/path/waveyard-imported-benchmark/deep \
  --out /local/path/waveyard-imported-benchmark/report
```

Use `--source-offset-seconds 0` only when the supplied files begin at source time zero. The report keeps active-bass fidelity, missed-note intervals, and Bass level during reference-Drums-active Bass rests separate. A reduction in rest bleed cannot hide a dropped Bass note.

Tests exercise a generated valid import followed by the comparator, a wrong-source-master rejection, a shifted-stem rejection, explicit-offset enforcement, and a length mismatch. No private recording is included in the repository.
