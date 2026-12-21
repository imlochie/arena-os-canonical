# Offline selective kick-bleed experiment

This is an opt-in, offline A/B tool for an already-separated bank. It does not alter production cleanup, defaults, playback, Studio, or model selection. The reducer receives only aligned Bass and Drums WAVs from the selected Standard bank. Exact-truth corpus stems are opened only after each cleanup decision, for scoring.

The prototype subtracts the least-squares Drums projection from Bass only where the Bass/Drums waveform coherence is at least 0.985 for adjacent 0.5-second windows. It abstains on other windows with active Bass and Drums evidence and on isolated, short matching events. This is deliberately conservative and cannot identify a Bass note that is waveform-identical to a kick; that case must remain untreated.

Run the generated controls and reducer tests with this exact command from the repository root:

```sh
npm exec --yes --package tsx -- tsx --test scripts/waveyard-selective-bass-bleed.test.ts
```

For a real separated bank and its matching verified corpus, run:

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-selective-bass-bleed.ts clean --corpus PATH_TO_VERIFIED_CORPUS --bank PATH_TO_SEPARATED_BANK --out PATH_TO_NEW_OUTPUT_DIRECTORY
```

The output contains before/after Bass WAVs and a JSON report with window-level exact-truth scoring. Output must be a new directory. Do not interpret synthetic-control success as model validation. The motivating real-bank 2–4 second rest measured approximately −17.4 dBFS (Standard) and −17.0 dBFS (Deep); this prototype has not yet been run against those separated banks, so it makes no claim about their reduction or active-bass preservation.
