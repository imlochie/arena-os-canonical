# Offline Deep-to-Standard Bass patch A/B

This is a one-passage, user-directed experiment on existing verified matched banks. The requested interval is explicit; exact-truth references do not select audio. Before constructing the patch, a bank-only gate asks whether Deep Bass has at least 3 dB more energy than Standard in the interval, whether it is strongly waveform-shared with Deep Drums/Other/Guitar/Piano, and whether Standard has nearby Bass at either join. A 50 ms envelope guard also abstains if Deep candidate energy occupies under 60% of bins or its final-quarter RMS is under 25% of its first-quarter RMS. This catches held-out short/decaying low-end events and a decaying piano leak even when piano is absent from every other Deep output lane. It abstains on ambiguous Deep collateral content, no gain, non-sustained candidates, or vulnerable neighboring Standard Bass.

When the gate allows a candidate, only the selected Standard Bass interval is replaced from Deep Bass, using 35 ms smoothstep joins by default. All other Standard stems and all audio outside that interval remain unchanged. The candidate WAV is report-only output and is never copied into a bank or production path. If the gate abstains, the WAV is an unchanged Standard Bass copy and the report explains why.

After the bank-only choice and candidate construction, the existing exact-reference scorer separately reports recovered active-Bass windows, Bass level in reference-Drums-active Bass rests, and neighboring good-note level/fidelity changes. The reference stems do not influence candidate selection.

Run against existing verified local banks (choose the suspicious passage and its time interval based on the bank-only tracer/report):

```sh
npm exec --yes --package tsx -- tsx scripts/waveyard-deep-bass-patch-ab.ts patch \
  --corpus PATH_TO_VERIFIED_CORPUS \
  --standard PATH_TO_VERIFIED_STANDARD_BANK \
  --deep PATH_TO_VERIFIED_DEEP_BANK \
  --passage PASSAGE_ID \
  --start START_SECONDS \
  --end END_SECONDS \
  --join-ms 35 \
  --out /local/path/deep-bass-patch-candidate.wav
```

It writes the candidate WAV and a neighboring `.report.json`; existing output paths are refused. Generated controls include: Deep cleanly recovers a missing note; same-pitch piano is also in a Deep lane; both banks miss; and Standard already has good Bass at the join. Held-out controls vary pitch and envelope: a decaying piano leak confined to Deep Bass (Deep Piano/Other empty), a brief 43.5 Hz kick burst with extra sub energy, and a genuine 110 Hz Standard note sustained through the join. The clean 146.8 Hz rescued note still passes the bank-only gate; the hidden decaying piano and brief kick abstain on envelope shape; the sustained Standard neighbor abstains at the join. These are small synthetic controls, not a universal timbre classifier: a sustained piano waveform that is indistinguishable from a sustained Bass waveform in every bank lane remains fundamentally ambiguous and must not be asserted as a rescue without additional evidence. Tests verify click-free boundary values and bit-identical audio outside the splice. No real-bank A/B is claimed until run locally.
