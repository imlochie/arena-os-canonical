# Full-length same-source backing pocket

Base: `waveyard/moses-archived-integration-20261228` at
`cf2982a9dadf8059d4f492ea058a72d6ae3f5df3`.

The legacy full-length role-composition route loads all selected donor backing
lanes from one separated source/job, but previously gave each lane an automatic
translation based on independent same-role comparisons. Even the drum/bass
conflict guard accepted unequal translations when they differed by at most
12 ms; no corresponding guard covered Bass/Other. This changed the original
performance's relative attacks and carried the difference into every repeat.

The actual route now explicitly declares the same-source backing group. The
planner tests one common candidate against each role's original evidence and
its existing minimum coverage, confidence, improvement and residual gates.
It preserves the group at its original entry when measurements conflict, a
member is unsupported, or the source extents do not agree. For long affine
performances, each quarter must also support that common shift; mapped timing
retains its full-quarter requirement. Selected role identity, source offset,
ratio, pitch, and the separately chosen vocal entry are unchanged. Deliberate
independent placement supplied outside this automatic route remains supported.

Generated diagnostic controls (not music and not a listening verdict):

* Separately proposed Bass and Other translations of -20 and -26 ms previously
  moved aligned markers 48 frames apart at 8 kHz on both passes. The verified
  common -23 ms candidate preserves their separation at zero frames, with 3 ms
  same-role observed residual per lane; actual full renderer and saved pass
  geometry agree at 477 ms and 12,477 ms, source offset zero. The vocal entry
  stays 500 ms and output is exactly 16 seconds.
* Conflicting, absent, different-extent, and unmeasured Deep guitar/piano
  evidence prevents partial changes to the source performance.
* A 128-beat control with late-only drift passes the old global evidence gate
  but the group correction is withheld because its final quarter disagrees.

Focused verification: from `scripts/`, run:

```sh
node --import tsx --test ../lib/arena/src/lib/waveyard/studio/{full-length-role-entry,local-tempo-map,native-lead-role-clock,native-lead-role-render,native-coherent-rhythm-group,backing-role-entry-cues}.test.ts
```

39 passed, 0 failed. `pnpm --filter @workspace/api-server run typecheck` passed.
The broader isolated PostgreSQL route suite also passed (1 encompassing test,
0 failures/skips; render, save, reopen and export completed, mid-clip preview
to download correlation 1 on its existing timing-map control). No authorized
real source bank was available in this environment. This does not establish
listening quality or Stem.fm parity. The next timing-quality investigation is
independent per-lane WSOLA overlap choices under non-unity stretch; the existing
`waveyard-stretch-coherence.ts` reports those differences, but a shared guide
candidate must also preserve pitch, audible attacks and the editable saved
render before being enabled.

### Follow-up stretch control

From `scripts/`, `node --import tsx waveyard-coherent-stretch-probe.ts`.
At 1.13x duration, independent WSOLA selected substantially different source
windows (prior trace P90 30.09 ms, max 39.09 ms). Of 15 identical source
markers over two different diagnostic carrier signals, only 12 survived above
threshold in both lanes; those had 16.83 ms mean and 38.30 ms maximum relative
error. Replaying a single summed-guide overlap schedule preserved all 15 and
zero relative error in this controlled experiment. It is not activated in the
production engine. Actual harmonic and transient fidelity must also pass on
held-out controls and authorized complete performances, with persisted shared
render decisions verified through reopen and export.
