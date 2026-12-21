# Offline selective kick-bleed experiment

This is an opt-in, offline A/B tool for an already-separated bank. It does not alter production cleanup, defaults, playback, Studio, or model selection. The reducer receives only aligned Bass and Drums WAVs from the selected Standard bank. Exact-truth corpus stems are opened only after each cleanup decision, for scoring.

The prototype subtracts the least-squares Drums projection from Bass only where the Bass/Drums waveform coherence is at least 0.985 for adjacent 0.5-second windows. It abstains on other windows with active Bass and Drums evidence and on isolated, short matching events. This is deliberately conservative and cannot identify a Bass note that is waveform-identical to a kick; that case must remain untreated.

Run the generated controls and reducer tests with this exact command from the repository root:

```sh
npm exec --yes --package tsx -- tsx --test scripts/waveyard-selective-bass-bleed.test.ts
```

For either real bank type, with its matching verified corpus, run (select `Standard` or `Deep` to match the bank):

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-selective-bass-bleed.ts clean --type Deep --corpus PATH_TO_VERIFIED_CORPUS --bank PATH_TO_DEEP_BANK --out PATH_TO_NEW_OUTPUT_DIRECTORY
```

The tool enforces engine identity (`mdx-stems_4` for Standard, `demucs-deep_6s` for Deep) and the bank's proper required stem set.

The output contains before/after Bass WAVs and a JSON report with window-level exact-truth scoring plus a non-destructive repeating-kick-like-event diagnostic. The diagnostic always abstains: a repeated onset/pitch/envelope pattern inside Bass alone cannot establish whether the source is kick bleed or a genuine bass note. The extra evidence needed is an independent kick/onset detector or a Drum stem with demonstrable kick content, plus arrangement/MIDI note-on evidence establishing no Bass note at those events. Output must be a new directory. Do not interpret synthetic-control success as model validation.

## Original-mix evidence comparison (report only)

Run the additional comparison against the verified source mix and either already-verified bank (no inference or downloads):

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-kick-mix-evidence.ts compare --type Deep --corpus PATH_TO_VERIFIED_CORPUS --bank PATH_TO_DEEP_BANK --out PATH_TO_NEW_REPORT_DIRECTORY
```

Choose `--type Standard` with the Standard bank as appropriate. The bank Bass-only baseline proposes repeated onset candidates; a separate moving-average high-pass detector finds repeatable transients in the original mix and reports temporal coincidences. Truth stems are opened only after these decisions, for a scoring-only level measurement. This is **corroboration of a transient, not kick identity**; no samples are changed and no candidate is ever authorized for deletion.

Generated-control outcomes (seven repeated Bass candidates each):

| Control | Upper-transient coincidence | Interpretation |
|---|---:|---|
| Missing Drums, audible kick in mix | 7/7 | Corroborated transient; still no deletion permission |
| Genuine same-pitch/onset Bass, no kick | 0/7 | Abstain |
| Kick and Bass hit together | 7/7 | Kick presence corroborated, Bass attribution remains ambiguous; abstain from deletion |
| Low-only kick, no distinct upper transient | 0/7 | Abstain |
| Coincident repeated non-kick click | 7/7 | Deliberate false positive: detector cannot label a transient as a kick |

The false positive and simultaneous-hit control are why mix evidence remains report-only. Ten selective cleanup and mix-evidence control tests pass together. The real Standard/Deep bank reports are not produced here; use the command above locally to inspect their candidate timings and coincidences. The motivating real-bank 2–4 second rest measured approximately −17.4 dBFS (Standard) and −17.0 dBFS (Deep); this prototype has not yet been run against those separated banks, so it makes no claim about their reduction or active-bass preservation.
