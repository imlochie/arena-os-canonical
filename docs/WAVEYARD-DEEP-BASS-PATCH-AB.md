# Offline Deep-to-Standard Bass patch A/B

This is a one-passage, user-directed experiment on existing verified matched banks. The requested interval is explicit; exact-truth references do not select audio. Before constructing the patch, a bank-only gate asks whether Deep Bass has at least 3 dB more energy than Standard in the interval, whether it is strongly waveform-shared with Deep Drums/Other/Guitar/Piano, and whether Standard has nearby Bass at either join. It abstains on ambiguous Deep collateral content, no gain, or vulnerable neighboring Standard Bass.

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

It writes the candidate WAV and a neighboring `.report.json`; existing output paths are refused. The four generated controls cover: Deep cleanly recovers a missing note; Deep Bass matches same-pitch piano and must abstain; both banks miss the note and must abstain; and Standard already has a good Bass note at the proposed join, which is protected by abstention. Tests also verify click-free boundary values and bit-identical audio outside the splice. No real-bank A/B is claimed until run locally.
