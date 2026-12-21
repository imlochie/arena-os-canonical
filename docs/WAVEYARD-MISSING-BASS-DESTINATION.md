# Missing-Bass destination analysis

The verified Standard/Deep fidelity report now inspects each 100 ms window where exact-reference Bass is active but the output Bass is down by at least 12 dB. It checks whether the reference-Bass waveform is present in separated Drums, Vocals, or the Instruments target (`other`) for Standard. Deep output lanes are scored independently: Drums, Vocals, `other`, `guitar`, and `piano`; no Deep-layer aggregation is used.

The report includes exact interval timestamps, lost-Bass level, per-lane waveform similarity/output level, best destination when clear, and a confidence value. It compares Bass truth to other available exact-reference parts first. If another reference part (for example keys in `other` or kick in `drums`) contains a similar signal, attribution is marked `ambiguous`. If required reference parts are unavailable, a matching output lane is labeled `reference-overlap-unavailable`, not guessed. If no output lane carries a detectable matching signal, it reports `none-detected`.

Run against existing verified local inputs:

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-separated-bank-fidelity.ts compare \
  --corpus PATH_TO_VERIFIED_CORPUS \
  --standard PATH_TO_VERIFIED_STANDARD_BANK \
  --deep PATH_TO_VERIFIED_DEEP_BANK \
  --out PATH_TO_NEW_REPORT_DIRECTORY
```

Exact-truth stems are used only to score and detect competing reference overlap; they are not separator inputs. The generated controls cover a high Bass note moved to Standard Instruments, a genuinely lost note, and keys carrying the same note while Bass is missing. They are intentionally short and synthetic. This analysis is report-only; it does not change any audio or production behavior.
